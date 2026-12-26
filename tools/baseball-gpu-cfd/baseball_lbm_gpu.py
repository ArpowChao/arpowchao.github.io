"""
RTX 5070 Ti 3D 棒球氣流 GPU 求解器（D3Q19 LBM + Smagorinsky LES + 立體旋轉縫線）
================================================================================
物理模型：
- 3D D3Q19 格子波茲曼法（Lattice Boltzmann Method）+ Smagorinsky 次網格紊流模型（LES）
- 遞迴正則化碰撞，低黏性時球前面的來流仍然平順
- 球面以「每格被球佔據的比例」處理，球體自轉（含轉軸時鐘 tilt 與陀螺角 gyro）、縫線跟著轉
- 支援真實 3D 棒球縫線幾何凸起（four-seam / two-seam / smooth 光滑球對照）
- 由球對空氣造成的動量變化，逐時間步積分 3D 氣動力 (Fx, Fy, Fz)
- 輸出阻力係數 C_D、升力/側向力係數 C_L / C_S、切面速度與渦度場圖、以及 summary.json

使用方式（先安裝：pip install torch numpy matplotlib warp-lang，顯示卡驅動程式需 580 版以上）：
  python baseball_lbm_gpu.py --speed-kph 150 --rpm 2300 --tilt 12 --gyro 0 --grip four
  python baseball_lbm_gpu.py --speed-kph 92.8 --rpm 1299 --tilt 0.75 --gyro 38.7 --grip two --nx 256 --ny 128 --nz 128
"""

from __future__ import annotations

import argparse
import json
import math
import time
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch


# D3Q19 離散速度集合 (19, 3) 與權重 (19,)
C_NP = np.array([
    [0, 0, 0],
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1],
    [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0],
    [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1],
    [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1],
], dtype=np.int64)

W_NP = np.array(
    [1.0 / 3.0]
    + [1.0 / 18.0] * 6
    + [1.0 / 36.0] * 12,
    dtype=np.float32,
)

OPP_NP = np.array([
    0,
    2, 1, 4, 3, 6, 5,
    8, 7, 10, 9,
    12, 11, 14, 13,
    16, 15, 18, 17,
], dtype=np.int64)


def rodrigues_rotate_points(pts: np.ndarray, axis: np.ndarray, angle_rad: float) -> np.ndarray:
    """以 Rodrigues 公式將 (N, 3) 縫線點繞單位軸 axis 旋轉 angle_rad。"""
    n = np.linalg.norm(axis)
    if n < 1e-12 or abs(angle_rad) < 1e-12:
        return pts.copy()
    k = axis / n
    c = math.cos(angle_rad)
    s = math.sin(angle_rad)
    # v_rot = v*cos + (k x v)*sin + k*(k.v)*(1-cos)
    k_cross_v = np.cross(k, pts)
    k_dot_v = np.sum(pts * k, axis=1, keepdims=True)
    return pts * c + k_cross_v * s + k * k_dot_v * (1.0 - c)


def build_baseball_mask_and_velocity(
    nx: int,
    ny: int,
    nz: int,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    omega_vec: np.ndarray,
    grip: str,
    seam_height_ratio: float,
    device: torch.device,
    phase_angle_rad: float = 0.0,
) -> tuple[torch.Tensor, torch.Tensor]:
    """
    建立 3D 球體（含立體縫線凸起）固體遮罩與每個固體格點的表面旋轉線速度 u_wall = omega × r。
    支援 phase_angle_rad 讓縫線隨時間繞 omega_vec 真實轉動。
    """
    gx = np.arange(nx, dtype=np.float32) - cx
    gy = np.arange(ny, dtype=np.float32) - cy
    gz = np.arange(nz, dtype=np.float32) - cz
    X, Y, Z = np.meshgrid(gx, gy, gz, indexing="ij")
    R2 = X * X + Y * Y + Z * Z
    R = np.sqrt(R2)

    solid = R <= radius

    if grip in ("four", "two"):
        shell = (R > radius * 0.92) & (R <= radius * (1.0 + seam_height_ratio * 1.4))
        if np.any(shell):
            t_vals = np.linspace(0.0, 2.0 * np.pi, 360, endpoint=False, dtype=np.float32)
            p = 3.0
            ct, st = np.cos(t_vals), np.sin(t_vals)
            z2 = np.maximum(0.0, 1.0 - np.abs(ct) ** (2 * p) - np.abs(st) ** (2 * p))
            u = np.sign(ct) * (np.abs(ct) ** p)
            v = np.sign(st) * (np.abs(st) ** p)
            w = np.sign(np.sin(2.0 * t_vals)) * np.sqrt(z2)

            # 依真實旋轉軸建立正交基底 (e1, e2, e3)，e3 = 旋轉軸單位向量
            # four (四縫線)：w 對齊 e3 → 每轉一圈赤道穿越 4 道縫線
            # two  (二縫線)：u 對齊 e3 → 每轉一圈赤道僅穿越 2 道縫線（平行雙軌）
            w_norm = float(np.linalg.norm(omega_vec))
            e3 = (omega_vec / w_norm) if w_norm > 1e-9 else np.array([0.0, 1.0, 0.0], dtype=np.float64)
            ref = np.array([1.0, 0.0, 0.0], dtype=np.float64) if abs(e3[0]) < 0.9 else np.array([0.0, 1.0, 0.0], dtype=np.float64)
            e1 = np.cross(ref, e3)
            e1 = e1 / np.linalg.norm(e1)
            e2 = np.cross(e3, e1)

            if grip == "two":
                seam_pts = (v[:, None] * e1 + w[:, None] * e2 + u[:, None] * e3) * radius
            else:
                seam_pts = (u[:, None] * e1 + v[:, None] * e2 + w[:, None] * e3) * radius

            if abs(phase_angle_rad) > 1e-9:
                seam_pts = rodrigues_rotate_points(seam_pts, omega_vec.astype(np.float64), phase_angle_rad)

            pts = np.stack([X[shell], Y[shell], Z[shell]], axis=1)
            pts_t = torch.from_numpy(pts).to(device)
            seam_t = torch.from_numpy(seam_pts.astype(np.float32)).to(device)
            min_d = torch.cdist(pts_t, seam_t).min(dim=1).values.cpu().numpy()

            seam_width = max(1.1, radius * 0.085)
            seam_bump = radius * seam_height_ratio * np.exp(-0.5 * (min_d / seam_width) ** 2)
            r_shell = R[shell]
            solid_shell = r_shell <= (radius + seam_bump)
            solid[shell] |= solid_shell

    wx, wy, wz = omega_vec.astype(np.float32)
    ux_w = wy * Z - wz * Y
    uy_w = wz * X - wx * Z
    uz_w = wx * Y - wy * X

    solid_t = torch.from_numpy(solid).to(device)
    u_wall = torch.stack([
        torch.from_numpy(ux_w),
        torch.from_numpy(uy_w),
        torch.from_numpy(uz_w),
    ], dim=0).to(device) * solid_t.unsqueeze(0)

    return solid_t, u_wall


def build_dynamic_seam_tables(
    nx: int,
    ny: int,
    nz: int,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    omega_vec: np.ndarray,
    grip: str,
    seam_height_ratio: float,
    device: torch.device,
    n_phases: int = 16,
) -> list[tuple[torch.Tensor, torch.Tensor, torch.Tensor]]:
    """
    預先建立 n_phases 個旋轉相位的 (solid, link_to_solid, wall_mom_link) 查表。
    若為 smooth 無縫線球或零轉速，只建 1 組節省時間與記憶體。
    """
    omega_mag = float(np.linalg.norm(omega_vec))
    effective_phases = n_phases if (grip in ("four", "two") and omega_mag > 1e-7) else 1
    shifts = [tuple(int(x) for x in row) for row in C_NP]
    tables = []
    for k in range(effective_phases):
        ang = 2.0 * math.pi * k / effective_phases
        solid, u_wall = build_baseball_mask_and_velocity(
            nx, ny, nz, cx, cy, cz, radius, omega_vec, grip, seam_height_ratio, device, phase_angle_rad=ang
        )
        fluid = ~solid
        link_to_solid = torch.zeros((19, nx, ny, nz), device=device, dtype=torch.bool)
        wall_mom_link = torch.zeros((19, nx, ny, nz), device=device, dtype=torch.float32)
        for q in range(1, 19):
            sx, sy, sz = shifts[q]
            mask_q = fluid & torch.roll(solid, shifts=(-sx, -sy, -sz), dims=(0, 1, 2))
            link_to_solid[q] = mask_q
            ux_s = torch.roll(u_wall[0], shifts=(-sx, -sy, -sz), dims=(0, 1, 2))
            uy_s = torch.roll(u_wall[1], shifts=(-sx, -sy, -sz), dims=(0, 1, 2))
            uz_s = torch.roll(u_wall[2], shifts=(-sx, -sy, -sz), dims=(0, 1, 2))
            cu_w = C_NP[q, 0] * ux_s + C_NP[q, 1] * uy_s + C_NP[q, 2] * uz_s
            wall_mom_link[q] = (6.0 * float(W_NP[q]) * cu_w) * mask_q
        tables.append((solid, link_to_solid, wall_mom_link))
    return tables


def compute_omega_lattice(
    speed_kph: float,
    rpm: float,
    tilt_clock: float,
    gyro_deg: float,
    u0_lat: float,
    radius_lat: float,
) -> tuple[np.ndarray, float]:
    """
    將真實物理參數（球速、轉速、時鐘轉軸、陀螺角）換算成無因次自旋比 S = r*omega / V
    以及格子單位下的角速度向量 omega_lat。
    風洞座標系：來流 +x（相當於球往 -x 飛），+z 朝上，+y 朝右（投手視角右側 = 三壘側）。
    """
    v_phys = max(1.0, speed_kph / 3.6)
    ball_r_phys = 0.0366  # 標準棒球半徑 36.6 mm
    omega_phys = rpm * 2.0 * math.pi / 60.0
    S_total = ball_r_phys * omega_phys / v_phys

    # 時鐘方向（12:00 = 往上 +z 馬格努斯力；3:00 = 往 +y 馬格努斯力）
    th = tilt_clock * 30.0 * math.pi / 180.0
    m_dir = np.array([0.0, math.sin(th), math.cos(th)], dtype=np.float64)
    # 氣流方向 +x（球相對空氣往 -x），馬格努斯力方向 ~ omega × (-x) = (0, -wz, +wy)
    # 欲使 (0, -wz, +wy) // (0, sin(th), cos(th)) => wy = cos(th), wz = -sin(th)
    axis_trans = np.array([0.0, math.cos(th), -math.sin(th)], dtype=np.float64)
    axis_gyro = np.array([1.0, 0.0, 0.0], dtype=np.float64)

    eff = math.cos(gyro_deg * math.pi / 180.0)
    gyro_frac = math.sin(gyro_deg * math.pi / 180.0)
    omega_unit = axis_trans * eff + axis_gyro * gyro_frac
    omega_mag_lat = S_total * u0_lat / radius_lat

    return omega_unit * omega_mag_lat, S_total * eff


class BallShell:
    """旋轉的棒球：以每一格被球佔據的比例（0～1）處理球面，縫線每一步都轉到正確的位置。"""

    LON, LAT = 720, 361

    def __init__(self, nx, ny, nz, cx, cy, cz, radius, omega_vec, grip, seam_height_ratio, device):
        self.shape, self.device, self.radius = (nx, ny, nz), device, radius
        self.height = 0.0 if grip == "smooth" else seam_height_ratio
        x, y, z = (torch.arange(n, dtype=torch.float32) for n in (nx, ny, nz))
        X, Y, Z = torch.meshgrid(x - cx, y - cy, z - cz, indexing="ij")
        r = torch.sqrt(X * X + Y * Y + Z * Z)
        self.centre = (float(cx), float(cy), float(cz))
        # 球面外多留 4 格，給表面薄層的公式用
        idx = torch.nonzero((r < radius * (1.0 + self.height) + 4.0).reshape(-1)).squeeze(1)
        px, py, pz, r = (t.reshape(-1)[idx] for t in (X, Y, Z, r))
        self.idx, self.r = idx.to(device), r.to(device)
        wx, wy, wz = (float(v) for v in omega_vec)
        self.wall = torch.stack([wy * pz - wz * py, wz * px - wx * pz, wx * py - wy * px]).to(device)
        self.c = torch.from_numpy(C_NP).to(device=device, dtype=torch.float32)
        self.w = torch.from_numpy(W_NP).to(device=device, dtype=torch.float32).view(19, 1)
        self.opp = torch.from_numpy(OPP_NP).to(device=device, dtype=torch.long)
        self.omega = math.sqrt(wx * wx + wy * wy + wz * wz)
        if self.height > 0.0:
            e3 = np.array([wx, wy, wz]) / self.omega if self.omega > 1e-9 else np.array([0.0, 1.0, 0.0])
            ref = np.array([1.0, 0.0, 0.0]) if abs(e3[0]) < 0.9 else np.array([0.0, 1.0, 0.0])
            e1 = np.cross(ref, e3)
            e1 /= np.linalg.norm(e1)
            e2 = np.cross(e3, e1)
            unit = np.stack([px.numpy(), py.numpy(), pz.numpy()], 1) / np.maximum(r.numpy(), 1e-6)[:, None]
            self.lon = torch.from_numpy(np.arctan2(unit @ e2, unit @ e1).astype(np.float32)).to(device)
            self.lat = torch.from_numpy(np.clip(np.rint((unit @ e3 + 1) * 0.5 * (self.LAT - 1)), 0, self.LAT - 1).astype(np.int64)).to(device)
            self.bump = torch.from_numpy(self._seam_map(grip)).to(device)

    def _seam_map(self, grip):
        """球面上每個方向的縫線高度（0～1），只需要算一次。"""
        t = np.linspace(0.0, 2.0 * np.pi, 720, endpoint=False)
        u, v, w = 0.75 * np.cos(t) + 0.25 * np.cos(3 * t), 0.75 * np.sin(t) - 0.25 * np.sin(3 * t), 2 * math.sqrt(0.1875) * np.sin(2 * t)
        seam = np.stack([v, w, u] if grip == "two" else [u, v, w], 1)  # 第三軸 = 旋轉軸
        seam /= np.linalg.norm(seam, axis=1, keepdims=True)
        cz = np.linspace(-1.0, 1.0, self.LAT)
        s = np.sqrt(np.maximum(0.0, 1.0 - cz * cz))
        a = 2.0 * np.pi * np.arange(self.LON) / self.LON
        grid = np.stack([s[:, None] * np.cos(a), s[:, None] * np.sin(a), np.repeat(cz[:, None], self.LON, 1)], -1)
        angle = np.arccos(np.clip((grid.reshape(-1, 3) @ seam.T).max(1), -1.0, 1.0)).reshape(self.LAT, self.LON)
        return np.exp(-0.5 * (angle / 0.09) ** 2).astype(np.float32)

    def fraction(self, step: int) -> torch.Tensor:
        top = self.radius
        if self.height > 0.0:
            lon = torch.remainder(self.lon - self.omega * step, 2.0 * math.pi)
            col = torch.remainder(torch.round(lon * self.LON / (2.0 * math.pi)).long(), self.LON)
            top = self.radius * (1.0 + self.height * self.bump[self.lat, col])
        # 0.3 格的內縮量是用球在低雷諾數的標準阻力校正的
        return torch.clamp(top - self.r - 0.3, 0.0, 1.0)

    def solid_mask(self) -> torch.Tensor:
        mask = torch.zeros(self.shape, dtype=torch.bool, device=self.device).reshape(-1)
        mask[self.idx] = self.fraction(0) > 0.5
        return mask.view(self.shape)

    def _equilibrium(self, rho, u):
        cu = self.c @ u
        return self.w * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * (u * u).sum(0))

    def apply(self, f, f_post, rho, ux, uy, uz, step: int) -> torch.Tensor:
        """直接改 f_post 裡屬於球的格子，並回傳空氣作用在球上的力（格子單位）。"""
        i, eps = self.idx, self.fraction(step)
        before = f.reshape(19, -1)[:, i]
        out = f_post.reshape(19, -1)
        r = rho.reshape(-1)[i]
        u = torch.stack([ux.reshape(-1)[i], uy.reshape(-1)[i], uz.reshape(-1)[i]])
        # 完全在球裡的格子不保留應力，否則球內部會累積看不見的振盪，最後整個算式發散
        stress = (before[self.opp] - self._equilibrium(r, u)[self.opp]) * (eps < 1.0)
        solid = self._equilibrium(r, self.wall) + stress
        out[:, i] = (1.0 - eps) * out[:, i] + eps * solid
        return -(self.c.T @ (eps * (solid - before))).sum(1)


def real_reynolds(speed_kph: float) -> float:
    """真球的雷諾數：直徑 73.2 mm、空氣運動黏度 1.5e-5 m²/s。150 km/h 約 20 萬。"""
    return max(1.0, speed_kph / 3.6) * 0.0732 / 1.5e-5


def make_fast_solver(engine, shape, u0, tau0, c_smag, ball, solid, device, nu_wall=0.0):
    """每一步只掃過整個空間一次的快速版；裝不起來就回傳 None，改用較慢的 PyTorch 版。"""
    if engine == "torch":
        return None
    try:
        from fast_kernel import FastSolver, wp
        if device.type == "cuda" and not wp.is_cuda_available():
            raise RuntimeError("Warp 找不到顯示卡，請把 NVIDIA 驅動程式更新到 580 版以上")
        return FastSolver(shape, u0, tau0, c_smag, ball, solid, "cuda:0" if device.type == "cuda" else "cpu", nu_wall)
    except (ImportError, RuntimeError) as err:
        if engine == "warp":
            raise
        print(f"[注意] 快速版無法使用（{err}），改用較慢的 PyTorch 版，而且沒有表面薄層的公式，阻力會偏大。安裝方式：pip install warp-lang")
        return None


def run_simulation(args: argparse.Namespace) -> dict:
    device = torch.device("cuda" if torch.cuda.is_available() and not args.cpu else "cpu")
    gpu_name = torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU"
    print(f"[GPU CFD] Device: {gpu_name} | Grid: {args.nx}x{args.ny}x{args.nz} | Steps: {args.steps}")

    nx, ny, nz = args.nx, args.ny, args.nz
    radius = ny * args.radius_ratio
    cx, cy, cz = nx * 0.28, ny * 0.5, nz * 0.5

    u0 = 0.1  # 格子來流速度（馬赫數 Ma ~ 0.17）
    omega_lat, S_eff = compute_omega_lattice(
        args.speed_kph, args.rpm, args.tilt, args.gyro, u0, radius
    )

    # 雷諾數設定（LES 次網格模型會在高剪切區自動補上紊流黏滯度）
    # --re 0（預設）= 真球的雷諾數，表面薄層用公式算；自己指定雷諾數就不用公式
    wall_model = args.re <= 0 and args.engine != "torch"
    re_target = args.re if args.re > 0 else (real_reynolds(args.speed_kph) if wall_model else 10000.0)
    nu_mol = u0 * (2.0 * radius) / re_target
    tau0 = 3.0 * nu_mol + 0.5
    c_smag = args.smagorinsky

    print(
        f"[Physics] V={args.speed_kph:.1f} kph, RPM={args.rpm:.0f}, Tilt={args.tilt:.2f}, "
        f"Gyro={args.gyro:.1f} deg, Grip={args.grip} | S_eff={S_eff:.3f}, R_lat={radius:.1f}, tau0={tau0:.4f}"
    )

    ball = BallShell(nx, ny, nz, cx, cy, cz, radius, omega_lat, args.grip, args.seam_height, device)
    solid = ball.solid_mask()
    fluid = ~solid
    shifts = [tuple(int(x) for x in row) for row in C_NP]

    fast = make_fast_solver(args.engine, (nx, ny, nz), u0, tau0, c_smag, ball, solid, device, nu_mol if wall_model else 0.0)
    print(f"[Engine] {'Warp（快速版）' if fast else 'PyTorch'}")

    c_t = torch.from_numpy(C_NP).to(device=device, dtype=torch.float32)  # (19, 3)
    w_t = torch.from_numpy(W_NP).to(device=device, dtype=torch.float32).view(19, 1, 1, 1)
    opp_t = torch.from_numpy(OPP_NP).to(device=device, dtype=torch.long)

    def equilibrium(rho: torch.Tensor, ux: torch.Tensor, uy: torch.Tensor, uz: torch.Tensor) -> torch.Tensor:
        u2 = ux * ux + uy * uy + uz * uz
        cu = (
            c_t[:, 0].view(19, 1, 1, 1) * ux.unsqueeze(0)
            + c_t[:, 1].view(19, 1, 1, 1) * uy.unsqueeze(0)
            + c_t[:, 2].view(19, 1, 1, 1) * uz.unsqueeze(0)
        )
        return w_t * rho.unsqueeze(0) * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * u2.unsqueeze(0))

    if fast is None:
        # 初始化均勻來流場
        rho = torch.ones((nx, ny, nz), device=device, dtype=torch.float32)
        ux = torch.full((nx, ny, nz), u0, device=device, dtype=torch.float32) * fluid
        uy = torch.zeros((nx, ny, nz), device=device, dtype=torch.float32)
        uz = torch.zeros((nx, ny, nz), device=device, dtype=torch.float32)
        f = equilibrium(rho, ux, uy, uz)

        # 入口平衡分佈（x = 0 固定均勻入流）
        rho_in = torch.ones((1, ny, nz), device=device, dtype=torch.float32)
        ux_in = torch.full((1, ny, nz), u0, device=device, dtype=torch.float32)
        zero_in = torch.zeros((1, ny, nz), device=device, dtype=torch.float32)
        f_inlet = equilibrium(rho_in, ux_in, zero_in, zero_in)

        # 出口前 12% 逐漸加黏性，避免尾流撞到出口反射回來
        ramp = torch.clamp((torch.arange(nx, device=device, dtype=torch.float32) - 0.88 * nx) / (0.12 * nx), min=0.0)
        tau_field = (tau0 + 0.12 * ramp * ramp).view(nx, 1, 1)

    area_lat = math.pi * radius * radius
    dyn_p = 0.5 * 1.0 * u0 * u0 * area_lat

    hist_step, hist_cd, hist_cy, hist_cz = [], [], [], []

    t0 = time.perf_counter()
    if device.type == "cuda":
        torch.cuda.synchronize()

    for step in range(1, args.steps + 1):
        if fast is not None:
            fast.step()
        else:
            # 1. 巨觀密度與速度
            rho = f.sum(dim=0)
            inv_rho = 1.0 / torch.clamp(rho, min=0.2)
            ux = (f * c_t[:, 0].view(19, 1, 1, 1)).sum(dim=0) * inv_rho
            uy = (f * c_t[:, 1].view(19, 1, 1, 1)).sum(dim=0) * inv_rho
            uz = (f * c_t[:, 2].view(19, 1, 1, 1)).sum(dim=0) * inv_rho

            # 2. 二階非平衡矩 → Smagorinsky LES 紊流鬆弛時間
            third = 1.0 / 3.0
            def moment(a: int, b: int) -> torch.Tensor:
                return (f * (c_t[:, a] * c_t[:, b]).view(19, 1, 1, 1)).sum(dim=0)
            xx = moment(0, 0) - rho * (ux * ux + third)
            yy = moment(1, 1) - rho * (uy * uy + third)
            zz = moment(2, 2) - rho * (uz * uz + third)
            xy = moment(0, 1) - rho * ux * uy
            xz = moment(0, 2) - rho * ux * uz
            yz = moment(1, 2) - rho * uy * uz
            q_mag = torch.sqrt(xx * xx + yy * yy + zz * zz + 2.0 * (xy * xy + xz * xz + yz * yz))
            speed2 = ux * ux + uy * uy + uz * uz
            tau = 0.5 * (tau_field + torch.sqrt(tau_field * tau_field + 18.0 * math.sqrt(2.0) * (c_smag ** 2) * q_mag * inv_rho))
            tau = tau + 6.0 * torch.clamp(speed2 - 0.048 * (u0 / 0.1) ** 2, min=0.0)  # 只在速度高得不合理的格子加黏性
            keep = 1.0 - 1.0 / tau

            # 3. 遞迴正則化碰撞（Jacob, Malaspinas & Sagaut 2018）：
            #    低黏性時，一般 BGK 會在球前面產生假的波紋，這個做法不會。
            trace = (xx + yy + zz) * third
            axxy = rho * ux * ux * uy + keep * (2.0 * ux * xy + uy * xx)
            axyy = rho * ux * uy * uy + keep * (2.0 * uy * xy + ux * yy)
            axxz = rho * ux * ux * uz + keep * (2.0 * ux * xz + uz * xx)
            axzz = rho * ux * uz * uz + keep * (2.0 * uz * xz + ux * zz)
            ayyz = rho * uy * uy * uz + keep * (2.0 * uy * yz + uz * yy)
            ayzz = rho * uy * uz * uz + keep * (2.0 * uz * yz + uy * zz)
            base = 1.0 - 1.5 * speed2
            f_post = torch.empty_like(f)
            f_post[0] = rho * base * third - 4.5 * keep * trace * third

            def pair(a: int, b: int, cu, stress, weight: float, cubic) -> None:
                even = weight * (rho * (base + 4.5 * cu * cu) + 4.5 * keep * (stress - trace))
                odd = weight * (3.0 * rho * cu + 9.0 * cubic)
                f_post[a] = even + odd
                f_post[b] = even - odd

            pair(1, 2, ux, xx, 1 / 18, -(axyy + axzz))
            pair(3, 4, uy, yy, 1 / 18, -(axxy + ayzz))
            pair(5, 6, uz, zz, 1 / 18, -(axxz + ayyz))
            pair(7, 8, ux + uy, xx + yy + 2 * xy, 1 / 36, axxy + axyy)
            pair(9, 10, ux - uy, xx + yy - 2 * xy, 1 / 36, axyy - axxy)
            pair(11, 12, ux + uz, xx + zz + 2 * xz, 1 / 36, axzz + axxz)
            pair(13, 14, ux - uz, xx + zz - 2 * xz, 1 / 36, axzz - axxz)
            pair(15, 16, uy + uz, yy + zz + 2 * yz, 1 / 36, ayzz + ayyz)
            pair(17, 18, uy - uz, yy + zz - 2 * yz, 1 / 36, ayzz - ayyz)

            # 3b. 球：依「這一格有多少比例在球裡」混合成跟著球轉的速度，縫線隨時間轉動。
            #     球面不再是階梯狀，也不會因為縫線不足一格就變胖。
            force = ball.apply(f, f_post, rho, ux, uy, uz, step)

            # 4. 遷移（Streaming）
            f_next = torch.empty_like(f_post)
            f_next[0] = f_post[0]
            for q in range(1, 19):
                sx, sy, sz = shifts[q]
                f_next[q] = torch.roll(f_post[q], shifts=(sx, sy, sz), dims=(0, 1, 2))

            f = f_next

            # 5. 外圍邊界條件：x=0 固定均勻入流，x=-1 零梯度出流
            f[:, 0, :, :] = f_inlet[:, 0, :, :]
            f[:, -1, :, :] = f[:, -2, :, :]

        # 6. 受力 = 球那幾格給空氣的動量變化的反作用
        if step % args.sample_every == 0:
            cd, cy_coef, cz_coef = (float(v) / dyn_p for v in (fast.total_force() if fast else force.tolist()))
            hist_step.append(step)
            hist_cd.append(cd)
            hist_cy.append(cy_coef)
            hist_cz.append(cz_coef)

            if step % (args.sample_every * 5) == 0 or step == args.steps:
                if fast:
                    fast.wait()
                elif device.type == "cuda":
                    torch.cuda.synchronize()
                elapsed = time.perf_counter() - t0
                mlups = (nx * ny * nz * step) / (elapsed * 1e6)
                print(
                    f"  step {step:5d}/{args.steps} | {elapsed:5.1f}s ({mlups:6.1f} MLUPS) | "
                    f"CD={cd:+.3f}, CY(side)={cy_coef:+.3f}, CZ(lift)={cz_coef:+.3f}"
                )

    if fast:
        fast.wait()
    elif device.type == "cuda":
        torch.cuda.synchronize()
    total_sec = time.perf_counter() - t0
    mlups = (nx * ny * nz * args.steps) / (total_sec * 1e6)

    # 取後半段穩定尾流平均係數
    half = max(1, len(hist_cd) // 2)
    mean_cd = float(np.mean(hist_cd[half:]))
    mean_cy = float(np.mean(hist_cy[half:]))
    mean_cz = float(np.mean(hist_cz[half:]))

    if fast:
        ux, uy, uz = (torch.from_numpy(v.copy()) for v in np.moveaxis(fast.velocity_field(), -1, 0))

    # 匯出視覺化切面圖（中央 y 切面：速度與渦度）
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    ux_np = ux[:, ny // 2, :].detach().cpu().numpy()
    uz_np = uz[:, ny // 2, :].detach().cpu().numpy()
    solid_slice = solid[:, ny // 2, :].detach().cpu().numpy()
    speed_slice = np.sqrt(ux_np ** 2 + uz_np ** 2) / u0
    speed_slice[solid_slice] = np.nan

    duz_dx = np.gradient(uz_np, axis=0)
    dux_dz = np.gradient(ux_np, axis=1)
    vort_y = (dux_dz - duz_dx) * (2.0 * radius / u0)
    vort_y[solid_slice] = np.nan

    fig, axes = plt.subplots(2, 1, figsize=(11, 7.5), dpi=140, constrained_layout=True)
    im0 = axes[0].imshow(speed_slice.T, origin="lower", cmap="turbo", vmin=0.0, vmax=1.55, aspect="equal")
    axes[0].set_title(
        f"3D GPU LBM-LES Speed |V|/V0  (V={args.speed_kph} kph, {args.rpm:.0f} rpm, grip={args.grip}, {gpu_name})"
    )
    fig.colorbar(im0, ax=axes[0], shrink=0.82, label="|V| / V0")

    im1 = axes[1].imshow(vort_y.T, origin="lower", cmap="RdBu_r", vmin=-4.0, vmax=4.0, aspect="equal")
    axes[1].set_title(
        f"Spanwise Vorticity (mean CD={mean_cd:.3f}, CY={mean_cy:+.3f}, CZ={mean_cz:+.3f} | {mlups:.0f} MLUPS)"
    )
    fig.colorbar(im1, ax=axes[1], shrink=0.82, label="ω_y * D / V0")

    slice_path = out_dir / "flow_slice.png"
    fig.savefig(slice_path)
    plt.close(fig)

    summary = {
        "device": gpu_name,
        "engine": "warp" if fast else "torch",
        "grid": [nx, ny, nz],
        "steps": args.steps,
        "elapsed_sec": round(total_sec, 2),
        "mlups": round(mlups, 1),
        "params": {
            "speed_kph": args.speed_kph,
            "rpm": args.rpm,
            "tilt_clock": args.tilt,
            "gyro_deg": args.gyro,
            "grip": args.grip,
            "re_target": round(re_target),
            "wall_model": bool(fast and wall_model),
            "S_eff": round(S_eff, 4),
        },
        "mean_coefficients_second_half": {
            "CD": round(mean_cd, 4),
            "CY_side": round(mean_cy, 4),
            "CZ_lift": round(mean_cz, 4),
        },
        "slice_image": str(slice_path),
    }
    summary_path = out_dir / "summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Done] Saved: {slice_path} and {summary_path}")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="RTX 5070 Ti 3D Baseball LBM-LES CFD Solver")
    parser.add_argument("--speed-kph", type=float, default=150.0, help="球速 (km/h)")
    parser.add_argument("--rpm", type=float, default=2300.0, help="總轉速 (rpm)")
    parser.add_argument("--tilt", type=float, default=12.0, help="轉軸時鐘 (12=純後旋, 3=側旋)")
    parser.add_argument("--gyro", type=float, default=0.0, help="陀螺角 (度)")
    parser.add_argument("--grip", choices=["four", "two", "smooth"], default="four", help="縫線握法")
    parser.add_argument("--seam-height", type=float, default=0.025, help="縫線相對半徑凸起比例")
    parser.add_argument("--re", type=float, default=0.0, help="雷諾數；0 = 用真球的值，並用公式處理表面薄層")
    parser.add_argument("--radius-ratio", type=float, default=0.114, help="球半徑 ÷ ny（越大格子越省，但風洞壁越擠）")
    parser.add_argument("--smagorinsky", type=float, default=0.06, help="LES 紊流常數")
    parser.add_argument("--nx", type=int, default=300, help="流向網格數")
    parser.add_argument("--ny", type=int, default=176, help="橫向網格數")
    parser.add_argument("--nz", type=int, default=176, help="垂向網格數")
    parser.add_argument("--steps", type=int, default=5200, help="時間演化步數")
    parser.add_argument("--sample-every", type=int, default=40, help="受力取樣間隔")
    parser.add_argument("--out-dir", type=str, default="output", help="輸出資料夾")
    parser.add_argument("--engine", choices=["auto", "warp", "torch"], default="auto", help="auto：有裝 warp-lang 就用快速版")
    parser.add_argument("--cpu", action="store_true", help="強制改用 CPU 執行")
    args = parser.parse_args()
    run_simulation(args)


if __name__ == "__main__":
    main()
