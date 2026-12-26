"""Computes the site's averaged 3D flows (../baseball-airflow/balls.py) on the GPU, about 20 s each.

python flows.py <output folder> [<name> ...]   (balls.py must be importable)
Writes p_<name>.mean and forces.txt, which ../baseball-airflow/to_snapshot.py turns into the page's presets.
"""
import math
import sys
import time
from pathlib import Path

import numpy as np
import torch

from balls import BALLS
from baseball_lbm_gpu import BallShell, compute_omega_lattice, make_fast_solver, real_reynolds

SHAPE, STEPS, U0 = (300, 176, 176), 8000, 0.1


def run(name, out, device):
    _, kph, rpm, gyro, grip = BALLS[name]
    nx, ny, nz = SHAPE
    radius = ny * 0.114
    centre = (nx * 0.28, ny * 0.5, nz * 0.5)
    omega, _ = compute_omega_lattice(kph, rpm, 12, gyro, U0, radius)
    nu = U0 * 2 * radius / real_reynolds(kph)
    ball = BallShell(nx, ny, nz, *centre, radius, omega, grip, 0.025, device)
    flow = make_fast_solver("warp", SHAPE, U0, 3 * nu + 0.5, 0.06, ball, ball.solid_mask(), device, nu)
    flow.wait()
    begun, rows = time.time(), []
    for step in range(1, STEPS + 1):
        flow.step()
        if step > 0.3 * STEPS and step % 20 == 0:
            rows.append(flow.total_force())
            flow.add_to_mean()
    flow.wait()
    cd, cy, cz = np.mean(rows, 0) / (0.5 * U0 * U0 * math.pi * radius * radius)
    mean = np.asarray(flow.mean_velocity_field(), np.float32) / U0
    with open(out / f"p_{name}.mean", "wb") as f:
        np.array([nx, ny, nz, 0], np.int32).tofile(f)
        np.array([*centre, radius, U0], np.float32).tofile(f)
        for axis in range(3):
            np.ascontiguousarray(mean[..., axis]).tofile(f)
    line = f"p_{name} CD {cd:.3f} CY {cy:.3f} CZ {cz:.3f}"
    with open(out / "forces.txt", "a") as f:
        f.write(line + "\n")
    print(line, f"| {time.time() - begun:.0f} s", mean.shape, flush=True)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    for ball_name in sys.argv[2:] or BALLS:
        run(ball_name, folder, torch.device("cuda"))
        torch.cuda.empty_cache()
