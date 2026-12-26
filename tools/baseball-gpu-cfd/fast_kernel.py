"""One fused GPU kernel per time step (NVIDIA Warp) for baseball_lbm_gpu.py.

The PyTorch loop runs about a hundred separate whole-grid operations per step, and each one
reads and writes GPU memory again. Here streaming, collision and boundaries happen in a single
pass over the grid, and a second small kernel handles only the cells around the ball.
With `nu_wall` = 0 the physics is the same as in the PyTorch loop, term by term.

`nu_wall` > 0 adds a wall model. At 150 km/h the layer of slowed-down air on the ball is about half a
millimetre thick, far thinner than one cell, so the grid cannot see where it lets go of the ball.
Instead the speed 2.5 cells outside the surface goes into the law of the wall, which gives the friction.
That friction sets (a) the eddy viscosity k*y*u_tau in the first three cells and (b) the speed given to
the cells of the ball itself. tools/baseball-airflow/lbm.c (-wm) does the same on a CPU.
"""

from __future__ import annotations

import math

import numpy as np
import warp as wp

wp.config.quiet = True
wp.set_module_options({"enable_backward": False})


@wp.struct
class Flow:
    nx: wp.int32
    ny: wp.int32
    nz: wp.int32
    u0: wp.float32
    tau0: wp.float32
    smag: wp.float32   # 18 * sqrt(2) * C^2
    vcap: wp.float32   # speed^2 above which extra viscosity is added


@wp.struct
class Ball:
    radius: wp.float32
    height: wp.float32
    omega: wp.float32
    nlat: wp.int32
    nlon: wp.int32
    idx: wp.array(dtype=wp.int32)
    r: wp.array(dtype=wp.float32)
    wall: wp.array(dtype=wp.vec3)
    lon: wp.array(dtype=wp.float32)
    lat: wp.array(dtype=wp.int32)
    bump: wp.array2d(dtype=wp.float32)
    centre: wp.vec3
    nu_wall: wp.float32   # real viscosity in grid units; 0 = no wall model


vec19 = wp.types.vector(length=19, dtype=wp.float32)


@wp.func
def equilibrium(w: wp.float32, cu: wp.float32, rho: wp.float32, u2: wp.float32):
    return w * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * u2)


@wp.func
def equilibrium19(rho: wp.float32, u: wp.vec3):
    x, y, z = u[0], u[1], u[2]
    u2 = wp.dot(u, u)
    a, b = 1.0 / 18.0, 1.0 / 36.0
    return vec19(
        equilibrium(1.0 / 3.0, 0.0, rho, u2),
        equilibrium(a, x, rho, u2), equilibrium(a, -x, rho, u2),
        equilibrium(a, y, rho, u2), equilibrium(a, -y, rho, u2),
        equilibrium(a, z, rho, u2), equilibrium(a, -z, rho, u2),
        equilibrium(b, x + y, rho, u2), equilibrium(b, -x - y, rho, u2),
        equilibrium(b, x - y, rho, u2), equilibrium(b, y - x, rho, u2),
        equilibrium(b, x + z, rho, u2), equilibrium(b, -x - z, rho, u2),
        equilibrium(b, x - z, rho, u2), equilibrium(b, z - x, rho, u2),
        equilibrium(b, y + z, rho, u2), equilibrium(b, -y - z, rho, u2),
        equilibrium(b, y - z, rho, u2), equilibrium(b, z - y, rho, u2))


@wp.func
def momentum(f: vec19):
    return wp.vec3(
        f[1] - f[2] + f[7] - f[8] + f[9] - f[10] + f[11] - f[12] + f[13] - f[14],
        f[3] - f[4] + f[7] - f[8] - f[9] + f[10] + f[15] - f[16] + f[17] - f[18],
        f[5] - f[6] + f[11] - f[12] - f[13] + f[14] + f[15] - f[16] - f[17] + f[18])


@wp.func
def density(f: vec19):
    return (f[0] + f[1] + f[2] + f[3] + f[4] + f[5] + f[6] + f[7] + f[8] + f[9]
            + f[10] + f[11] + f[12] + f[13] + f[14] + f[15] + f[16] + f[17] + f[18])


@wp.func
def gather(f: wp.array2d(dtype=wp.float32), g: Flow, first: wp.int32, i0: wp.int32, j: wp.int32, k: wp.int32):
    """Populations arriving at a cell: uniform inflow at x = 0, zero gradient at the last x."""
    if first == 1:
        n = (i0 * g.ny + j) * g.nz + k
        return vec19(f[0, n], f[1, n], f[2, n], f[3, n], f[4, n], f[5, n], f[6, n], f[7, n], f[8, n], f[9, n],
                     f[10, n], f[11, n], f[12, n], f[13, n], f[14, n], f[15, n], f[16, n], f[17, n], f[18, n])
    if i0 == 0:
        return equilibrium19(1.0, wp.vec3(g.u0, 0.0, 0.0))
    i = wp.min(i0, g.nx - 2)
    sx = g.ny * g.nz
    x = i * sx
    xm, xp = x - sx, x + sx
    y = j * g.nz
    ym = wp.where(j > 0, y - g.nz, sx - g.nz)
    yp = wp.where(j < g.ny - 1, y + g.nz, 0)
    km = wp.where(k > 0, k - 1, g.nz - 1)
    kp = wp.where(k < g.nz - 1, k + 1, 0)
    return vec19(
        f[0, x + y + k],
        f[1, xm + y + k], f[2, xp + y + k],
        f[3, x + ym + k], f[4, x + yp + k],
        f[5, x + y + km], f[6, x + y + kp],
        f[7, xm + ym + k], f[8, xp + yp + k], f[9, xm + yp + k], f[10, xp + ym + k],
        f[11, xm + y + km], f[12, xp + y + kp], f[13, xm + y + kp], f[14, xp + y + km],
        f[15, x + ym + km], f[16, x + yp + kp], f[17, x + ym + kp], f[18, x + yp + km])


@wp.kernel
def step_fluid(g: Flow, first: wp.int32, src: wp.array2d(dtype=wp.float32), nut: wp.array(dtype=wp.float32),
               dst: wp.array2d(dtype=wp.float32)):
    i, j, k = wp.tid()
    f = gather(src, g, first, i, j, k)
    rho = density(f)
    inv = 1.0 / wp.max(rho, 0.2)
    u = momentum(f) * inv
    ux, uy, uz = u[0], u[1], u[2]
    third = 1.0 / 3.0

    dxy, dxz, dyz = f[7] + f[8], f[11] + f[12], f[15] + f[16]
    exy, exz, eyz = f[9] + f[10], f[13] + f[14], f[17] + f[18]
    xx = f[1] + f[2] + dxy + exy + dxz + exz - rho * (ux * ux + third)
    yy = f[3] + f[4] + dxy + exy + dyz + eyz - rho * (uy * uy + third)
    zz = f[5] + f[6] + dxz + exz + dyz + eyz - rho * (uz * uz + third)
    xy = dxy - exy - rho * ux * uy
    xz = dxz - exz - rho * ux * uz
    yz = dyz - eyz - rho * uy * uz

    # Smagorinsky eddy viscosity, plus a more viscous zone before the outlet
    q = wp.sqrt(xx * xx + yy * yy + zz * zz + 2.0 * (xy * xy + xz * xz + yz * yz))
    ramp = wp.max((float(i) - 0.88 * float(g.nx)) / (0.12 * float(g.nx)), 0.0)
    tb = g.tau0 + 0.12 * ramp * ramp
    speed2 = ux * ux + uy * uy + uz * uz
    tau = 0.5 * (tb + wp.sqrt(tb * tb + g.smag * q * inv)) + 6.0 * wp.max(speed2 - g.vcap, 0.0)
    n = (i * g.ny + j) * g.nz + k
    tau = tau + 3.0 * nut[n]
    keep = 1.0 - 1.0 / tau

    # Recursive regularised collision (Jacob, Malaspinas & Sagaut 2018)
    trace = (xx + yy + zz) * third
    axxy = rho * ux * ux * uy + keep * (2.0 * ux * xy + uy * xx)
    axyy = rho * ux * uy * uy + keep * (2.0 * uy * xy + ux * yy)
    axxz = rho * ux * ux * uz + keep * (2.0 * ux * xz + uz * xx)
    axzz = rho * ux * uz * uz + keep * (2.0 * uz * xz + ux * zz)
    ayyz = rho * uy * uy * uz + keep * (2.0 * uy * yz + uz * yy)
    ayzz = rho * uy * uz * uz + keep * (2.0 * uz * yz + uy * zz)
    base = 1.0 - 1.5 * speed2
    a, b = 1.0 / 18.0, 1.0 / 36.0
    dst[0, n] = rho * base * third - 4.5 * keep * trace * third
    pair(dst, n, 1, 2, rho, base, keep, trace, ux, xx, a, -(axyy + axzz))
    pair(dst, n, 3, 4, rho, base, keep, trace, uy, yy, a, -(axxy + ayzz))
    pair(dst, n, 5, 6, rho, base, keep, trace, uz, zz, a, -(axxz + ayyz))
    pair(dst, n, 7, 8, rho, base, keep, trace, ux + uy, xx + yy + 2.0 * xy, b, axxy + axyy)
    pair(dst, n, 9, 10, rho, base, keep, trace, ux - uy, xx + yy - 2.0 * xy, b, axyy - axxy)
    pair(dst, n, 11, 12, rho, base, keep, trace, ux + uz, xx + zz + 2.0 * xz, b, axzz + axxz)
    pair(dst, n, 13, 14, rho, base, keep, trace, ux - uz, xx + zz - 2.0 * xz, b, axzz - axxz)
    pair(dst, n, 15, 16, rho, base, keep, trace, uy + uz, yy + zz + 2.0 * yz, b, ayzz + ayyz)
    pair(dst, n, 17, 18, rho, base, keep, trace, uy - uz, yy + zz - 2.0 * yz, b, ayzz - ayyz)


@wp.func
def pair(dst: wp.array2d(dtype=wp.float32), n: wp.int32, p: wp.int32, m: wp.int32, rho: wp.float32,
         base: wp.float32, keep: wp.float32, trace: wp.float32, cu: wp.float32, stress: wp.float32,
         weight: wp.float32, cubic: wp.float32):
    even = weight * (rho * (base + 4.5 * cu * cu) + 4.5 * keep * (stress - trace))
    odd = weight * (3.0 * rho * cu + 9.0 * cubic)
    dst[p, n] = even + odd
    dst[m, n] = even - odd


SAMPLE = 2.5   # cells outside the surface where the speed is read
BAND = 3.0     # cells over which the near-wall eddy viscosity fades out


@wp.func
def speed_at(src: wp.array2d(dtype=wp.float32), g: Flow, first: wp.int32, i: wp.int32, j: wp.int32, k: wp.int32):
    f = gather(src, g, first, i, j, k)
    return momentum(f) * (1.0 / wp.max(density(f), 0.2))


@wp.func
def sample(src: wp.array2d(dtype=wp.float32), g: Flow, first: wp.int32, p: wp.vec3):
    i, j, k = int(p[0]), int(p[1]), int(p[2])
    a, b, c = p[0] - float(i), p[1] - float(j), p[2] - float(k)
    lo = (1.0 - b) * ((1.0 - c) * speed_at(src, g, first, i, j, k) + c * speed_at(src, g, first, i, j, k + 1)) \
        + b * ((1.0 - c) * speed_at(src, g, first, i, j + 1, k) + c * speed_at(src, g, first, i, j + 1, k + 1))
    hi = (1.0 - b) * ((1.0 - c) * speed_at(src, g, first, i + 1, j, k) + c * speed_at(src, g, first, i + 1, j, k + 1)) \
        + b * ((1.0 - c) * speed_at(src, g, first, i + 1, j + 1, k) + c * speed_at(src, g, first, i + 1, j + 1, k + 1))
    return (1.0 - a) * lo + a * hi


@wp.kernel
def step_ball(g: Flow, ball: Ball, first: wp.int32, step: wp.int32, src: wp.array2d(dtype=wp.float32),
              nut: wp.array(dtype=wp.float32), dst: wp.array2d(dtype=wp.float32), force: wp.array(dtype=wp.vec3)):
    c = wp.tid()
    n = ball.idx[c]
    top = ball.radius
    if ball.height > 0.0:
        turn = ball.lon[c] - wp.mod(ball.omega * float(step), wp.TAU)
        col = int(wp.rint(turn * float(ball.nlon) / wp.TAU))
        col = ((col % ball.nlon) + ball.nlon) % ball.nlon
        top = ball.radius * (1.0 + ball.height * ball.bump[ball.lat[c], col])
    y = ball.r[c] - top   # distance outside the surface
    wall = ball.wall[c]
    if ball.nu_wall > 0.0 and y > -2.5:
        sx0 = g.ny * g.nz
        i0 = n // sx0
        j0 = (n - i0 * sx0) // g.nz
        out = (wp.vec3(float(i0), float(j0), float(n - i0 * sx0 - j0 * g.nz)) - ball.centre) * (1.0 / ball.r[c])
        slip = sample(src, g, first, ball.centre + out * (top + SAMPLE)) - wall * (top / ball.r[c])
        slip = slip - out * wp.dot(slip, out)
        ut = wp.length(slip) + 1.0e-9
        us = 0.05 * ut
        for _ in range(12):
            us = 0.5 * (us + ut / (2.44 * wp.log(1.0 + SAMPLE * 8.1 * us / ball.nu_wall)))
        nut[n] = 0.41 * us * wp.max(y, 0.5) * wp.clamp(1.0 - y / BAND, 0.0, 1.0)
        near = ut - 2.44 * us * wp.log(SAMPLE / wp.max(y, 0.5)) + wp.min(y - 0.5, 0.0) * 4.88 * us
        wall = wall + slip * (wp.max(near, 0.0) / ut)
    eps = wp.clamp(top - ball.r[c] - 0.3, 0.0, 1.0)
    if eps <= 0.0:
        force[c] = wp.vec3(0.0, 0.0, 0.0)
        return
    sx = g.ny * g.nz
    i = n // sx
    j = (n - i * sx) // g.nz
    k = n - i * sx - j * g.nz
    f = gather(src, g, first, i, j, k)
    rho = density(f)
    u = momentum(f) * (1.0 / wp.max(rho, 0.2))
    eq_u = equilibrium19(rho, u)
    eq_w = equilibrium19(rho, wall)
    change = vec19()
    for q in range(19):
        o = q
        if q > 0:
            o = q + 1 - 2 * ((q + 1) % 2)   # opposite direction: 1<->2, 3<->4, ...
        solid = eq_w[q]
        if eps < 1.0:                       # fully solid cells keep no stress
            solid = solid + f[o] - eq_u[o]
        dst[q, n] = (1.0 - eps) * dst[q, n] + eps * solid
        change[q] = eps * (solid - f[q])
    force[c] = -momentum(change)


@wp.kernel
def velocity(g: Flow, first: wp.int32, src: wp.array2d(dtype=wp.float32), out: wp.array3d(dtype=wp.vec3)):
    i, j, k = wp.tid()
    f = gather(src, g, first, i, j, k)
    out[i, j, k] = momentum(f) * (1.0 / wp.max(density(f), 0.2))


@wp.kernel
def add_velocity(g: Flow, src: wp.array2d(dtype=wp.float32), total: wp.array3d(dtype=wp.vec3)):
    i, j, k = wp.tid()
    f = gather(src, g, 0, i, j, k)
    total[i, j, k] = total[i, j, k] + momentum(f) * (1.0 / wp.max(density(f), 0.2))


@wp.kernel
def start(g: Flow, solid: wp.array3d(dtype=wp.bool), dst: wp.array2d(dtype=wp.float32)):
    i, j, k = wp.tid()
    speed = g.u0
    if solid[i, j, k]:
        speed = 0.0
    f = equilibrium19(1.0, wp.vec3(speed, 0.0, 0.0))
    n = (i * g.ny + j) * g.nz + k
    for q in range(19):
        dst[q, n] = f[q]


class FastSolver:
    """Same time stepping as the PyTorch loop. `ball` is a BallShell, `solid` its mask."""

    def __init__(self, shape, u0, tau0, c_smag, ball, solid, device, nu_wall=0.0):
        self.device = wp.get_device(device)
        self.shape, self.steps = shape, 0
        self.total, self.added = None, 0
        nx, ny, nz = shape
        g = Flow()
        g.nx, g.ny, g.nz, g.u0, g.tau0 = nx, ny, nz, u0, tau0
        g.smag = 18.0 * math.sqrt(2.0) * c_smag ** 2
        g.vcap = 0.048 * (u0 / 0.1) ** 2
        self.g = g

        def put(t, dtype):
            return wp.array(t.detach().cpu().numpy(), dtype=dtype, device=self.device)
        b = Ball()
        b.radius, b.height, b.omega = ball.radius, ball.height, ball.omega
        b.nlat, b.nlon = ball.LAT, ball.LON
        b.idx = wp.array(ball.idx.cpu().numpy().astype(np.int32), dtype=wp.int32, device=self.device)
        b.r = put(ball.r, wp.float32)
        b.wall = wp.array(ball.wall.cpu().numpy().T.astype(np.float32), dtype=wp.vec3, device=self.device)
        if ball.height > 0.0:
            b.lon = put(ball.lon, wp.float32)
            b.lat = wp.array(ball.lat.cpu().numpy().astype(np.int32), dtype=wp.int32, device=self.device)
            b.bump = put(ball.bump, wp.float32)
        b.centre, b.nu_wall = wp.vec3(*ball.centre), nu_wall
        self.ball = b
        self.nut = wp.zeros(nx * ny * nz, dtype=wp.float32, device=self.device)
        self.cells = b.idx.shape[0]
        self.force = wp.zeros(self.cells, dtype=wp.vec3, device=self.device)
        self.src = wp.empty((19, nx * ny * nz), dtype=wp.float32, device=self.device)
        self.dst = wp.empty_like(self.src)
        wp.launch(start, dim=shape, inputs=[g, put(solid, wp.bool)], outputs=[self.src], device=self.device)

    def step(self) -> None:
        first = 1 if self.steps == 0 else 0
        self.steps += 1
        wp.launch(step_fluid, dim=self.shape, inputs=[self.g, first, self.src, self.nut], outputs=[self.dst], device=self.device)
        wp.launch(step_ball, dim=self.cells, inputs=[self.g, self.ball, first, self.steps, self.src, self.nut],
                  outputs=[self.dst, self.force], device=self.device)
        self.src, self.dst, self.first = self.dst, self.src, first

    def total_force(self) -> list[float]:
        return [float(v) for v in self.force.numpy().astype(np.float64).sum(0)]

    def velocity_field(self) -> np.ndarray:
        """Velocity (nx, ny, nz, 3) at the start of the last step, as in the PyTorch loop."""
        out = wp.empty(self.shape, dtype=wp.vec3, device=self.device)
        wp.launch(velocity, dim=self.shape, inputs=[self.g, self.first, self.dst], outputs=[out], device=self.device)
        return out.numpy()

    def add_to_mean(self) -> None:
        """Adds the current velocity to a running mean; call it every few steps."""
        if self.total is None:
            self.total = wp.zeros(self.shape, dtype=wp.vec3, device=self.device)
        wp.launch(add_velocity, dim=self.shape, inputs=[self.g, self.src], outputs=[self.total], device=self.device)
        self.added += 1

    def mean_velocity_field(self) -> np.ndarray:
        return self.total.numpy() / self.added

    def wait(self) -> None:
        wp.synchronize_device(self.device)
