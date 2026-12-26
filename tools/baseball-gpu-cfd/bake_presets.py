"""
用本機 RTX 5070 Ti 批次預先運算 5 種經典球種的真實 3D D3Q19 LBM-LES 流場快照，
匯出成輕量 JSON 供線上融合版 apps/baseball-lab/index.html 零延遲 60fps 互動展示。
"""
from __future__ import annotations

import json
import math
import time
from pathlib import Path

import numpy as np
import torch

from baseball_lbm_gpu import (
    C_NP,
    OPP_NP,
    W_NP,
    build_dynamic_seam_tables,
    compute_omega_lattice,
)
from web_ui import extract_vortex_cloud, trace_3d_streamlines

_PARENTS = Path(__file__).resolve().parents
OUT_DIR = (_PARENTS[2] if len(_PARENTS) > 2 else _PARENTS[-1]) / "apps" / "baseball-lab" / "cfd-presets"

PRESETS = [
    {"id": "four_seam", "name": "四縫線速球 (150 kph)", "speedKph": 150.0, "rpm": 2300, "tilt": 12.0, "gyro": 0.0, "grip": "four"},
    {"id": "sinker", "name": "MLB 二縫線伸卡 (150 kph)", "speedKph": 150.0, "rpm": 2150, "tilt": 2.0, "gyro": 25.0, "grip": "two"},
    {"id": "curveball", "name": "大曲球 (128 kph)", "speedKph": 128.0, "rpm": 2550, "tilt": 6.5, "gyro": 25.0, "grip": "four"},
    {"id": "slider", "name": "滑球 (138 kph)", "speedKph": 138.0, "rpm": 2450, "tilt": 9.5, "gyro": 62.0, "grip": "two"},
    {"id": "smooth", "name": "光滑球對照 (無縫線)", "speedKph": 150.0, "rpm": 2300, "tilt": 12.0, "gyro": 0.0, "grip": "smooth"},
]


def trace_meridional_slice(
    ux: np.ndarray,
    uy: np.ndarray,
    uz: np.ndarray,
    solid: np.ndarray,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    u0: float,
    angle_deg: float,
) -> dict:
    """沿來流 x 軸旋轉 angle_deg 切出該軸向切面的 13 條真實 3D 流線與 2D 速度切面。"""
    nx, ny, nz = ux.shape
    th = math.radians(angle_deg)
    # 切面內橫向單位向量 e_r = (0, sin(th), cos(th))：0°=垂直XZ(+z), 90°=水平XY(+y)
    ey, ez = math.sin(th), math.cos(th)

    def sample_vel(x: float, y: float, z: float) -> tuple[float, float, float]:
        ix, iy, iz = int(round(x)), int(round(y)), int(round(z))
        if ix < 0 or ix >= nx or iy < 0 or iy >= ny or iz < 0 or iz >= nz or solid[ix, iy, iz]:
            return 0.0, 0.0, 0.0
        return float(ux[ix, iy, iz]), float(uy[ix, iy, iz]), float(uz[ix, iy, iz])

    ds = max(0.75, radius * 0.085)
    max_steps = 170
    lines = []
    for dr in np.linspace(-1.8, 1.8, 13):
        x = max(3.0, cx - 2.6 * radius)
        y = cy + dr * radius * ey
        z = cz + dr * radius * ez
        pts, speeds = [], []
        for k in range(max_steps):
            vx, vy, vz = sample_vel(x, y, z)
            sp = math.sqrt(vx * vx + vy * vy + vz * vz)
            if sp < u0 * 0.05:
                break
            if k % 2 == 0:
                pts.append([round((x - cx) / radius, 3), round((y - cy) / radius, 3), round((z - cz) / radius, 3)])
                speeds.append(round(sp / u0, 3))
            vx2, vy2, vz2 = sample_vel(x + 0.5 * ds * vx / sp, y + 0.5 * ds * vy / sp, z + 0.5 * ds * vz / sp)
            sp2 = math.sqrt(vx2 * vx2 + vy2 * vy2 + vz2 * vz2)
            if sp2 < u0 * 0.05:
                break
            x += ds * vx2 / sp2
            y += ds * vy2 / sp2
            z += ds * vz2 / sp2
            if x >= nx - 2 or y <= 1 or y >= ny - 2 or z <= 1 or z >= nz - 2:
                break
        if len(pts) >= 6:
            lines.append({"pts": pts, "sp": speeds})

    # 採樣該切面的 2D 速度場（降採樣 80x40 輕量高速）
    xs = np.linspace(0, nx - 1, 80)
    rs = np.linspace(-ny * 0.48, ny * 0.48, 40)
    grid_vals = []
    for x in xs:
        ix = int(round(x))
        col = []
        for r in rs:
            iy = int(round(cy + r * ey))
            iz = int(round(cz + r * ez))
            if iy < 0 or iy >= ny or iz < 0 or iz >= nz or solid[ix, iy, iz]:
                col.append(-1.0)
            else:
                sp = math.sqrt(float(ux[ix, iy, iz]) ** 2 + float(uy[ix, iy, iz]) ** 2 + float(uz[ix, iy, iz]) ** 2) / u0
                col.append(round(sp, 2))
        grid_vals.append(col)

    return {
        "angleDeg": angle_deg,
        "streamlines": lines,
        "slice": {
            "xRange": [round(-cx / radius, 2), round((nx - cx) / radius, 2)],
            "rRange": [round(-ny * 0.48 / radius, 2), round(ny * 0.48 / radius, 2)],
            "values": grid_vals,
        },
    }


def bake_one(p: dict, nx: int = 160, ny: int = 80, nz: int = 80, steps: int = 1800) -> dict:
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    radius = ny * 0.145
    cx, cy, cz = nx * 0.28, ny * 0.5, nz * 0.5
    u0 = 0.08
    omega_lat, s_eff = compute_omega_lattice(p["speedKph"], p["rpm"], p["tilt"], p["gyro"], u0, radius)
    nu_mol = u0 * (2.0 * radius) / 20000.0
    tau0 = 3.0 * nu_mol + 0.5
    c_smag = 0.14

    # 建立 16 個動態旋轉相位的立體縫線邊界查表（每 22.5° 一幀，隨時間真實轉動縫線！）
    phase_tables = build_dynamic_seam_tables(
        nx, ny, nz, cx, cy, cz, radius, omega_lat, p["grip"], 0.03, device, n_phases=16
    )
    n_ph = len(phase_tables)
    omega_mag = float(np.linalg.norm(omega_lat))
    solid = phase_tables[0][0]
    fluid = ~solid
    c_t = torch.from_numpy(C_NP).to(device=device, dtype=torch.float32)
    w_t = torch.from_numpy(W_NP).to(device=device, dtype=torch.float32).view(19, 1, 1, 1)
    shifts = [tuple(int(x) for x in row) for row in C_NP]

    def equilibrium(rho, ux, uy, uz):
        u2 = ux * ux + uy * uy + uz * uz
        cu = (
            c_t[:, 0].view(19, 1, 1, 1) * ux.unsqueeze(0)
            + c_t[:, 1].view(19, 1, 1, 1) * uy.unsqueeze(0)
            + c_t[:, 2].view(19, 1, 1, 1) * uz.unsqueeze(0)
        )
        return w_t * rho.unsqueeze(0) * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * u2.unsqueeze(0))

    rho = torch.ones((nx, ny, nz), device=device, dtype=torch.float32)
    ux = torch.full((nx, ny, nz), u0, device=device, dtype=torch.float32) * fluid
    uy = torch.zeros((nx, ny, nz), device=device, dtype=torch.float32)
    uz = torch.zeros((nx, ny, nz), device=device, dtype=torch.float32)
    f = equilibrium(rho, ux, uy, uz)

    rho_in = torch.ones((1, ny, nz), device=device, dtype=torch.float32)
    ux_in = torch.full((1, ny, nz), u0, device=device, dtype=torch.float32)
    zero_in = torch.zeros((1, ny, nz), device=device, dtype=torch.float32)
    f_inlet = equilibrium(rho_in, ux_in, zero_in, zero_in)

    dyn_p = 0.5 * 1.0 * u0 * u0 * math.pi * radius * radius
    cds, cys, czs = [], [], []
    t0 = time.perf_counter()

    for step in range(1, steps + 1):
        rho = f.sum(dim=0)
        inv_rho = 1.0 / torch.clamp(rho, min=0.2)
        ux = (f * c_t[:, 0].view(19, 1, 1, 1)).sum(dim=0) * inv_rho
        uy = (f * c_t[:, 1].view(19, 1, 1, 1)).sum(dim=0) * inv_rho
        uz = (f * c_t[:, 2].view(19, 1, 1, 1)).sum(dim=0) * inv_rho

        feq = equilibrium(rho, ux, uy, uz)
        fneq = f - feq
        qxx = (fneq * (c_t[:, 0] * c_t[:, 0]).view(19, 1, 1, 1)).sum(dim=0)
        qyy = (fneq * (c_t[:, 1] * c_t[:, 1]).view(19, 1, 1, 1)).sum(dim=0)
        qzz = (fneq * (c_t[:, 2] * c_t[:, 2]).view(19, 1, 1, 1)).sum(dim=0)
        qxy = (fneq * (c_t[:, 0] * c_t[:, 1]).view(19, 1, 1, 1)).sum(dim=0)
        qxz = (fneq * (c_t[:, 0] * c_t[:, 2]).view(19, 1, 1, 1)).sum(dim=0)
        qyz = (fneq * (c_t[:, 1] * c_t[:, 2]).view(19, 1, 1, 1)).sum(dim=0)
        q_mag = torch.sqrt(torch.clamp(qxx * qxx + qyy * qyy + qzz * qzz + 2.0 * (qxy * qxy + qxz * qxz + qyz * qyz), min=0.0))
        tau_eff = 0.5 * (tau0 + torch.sqrt(tau0 * tau0 + 18.0 * (c_smag ** 2) * q_mag * inv_rho))
        f_post = f - (1.0 / tau_eff).unsqueeze(0) * fneq

        # 依真實累計轉角動態切換旋轉縫線相位
        ph_idx = int((omega_mag * step / (2.0 * math.pi)) * n_ph) % n_ph if n_ph > 1 else 0
        solid, link_to_solid, wall_mom_link = phase_tables[ph_idx]

        f_next = torch.empty_like(f_post)
        f_next[0] = f_post[0]
        for q in range(1, 19):
            sx, sy, sz = shifts[q]
            f_next[q] = torch.roll(f_post[q], shifts=(sx, sy, sz), dims=(0, 1, 2))
        for q in range(1, 19):
            oq = int(OPP_NP[q])
            f_next[oq] = torch.where(link_to_solid[q], f_post[q] - wall_mom_link[q], f_next[oq])
        f = f_next
        f[:, 0, :, :] = f_inlet[:, 0, :, :]
        f[:, -1, :, :] = f[:, -2, :, :]

        if step > steps // 2 and step % 40 == 0:
            dm = (2.0 * f_post - wall_mom_link) * link_to_solid
            cds.append(float((dm * c_t[:, 0].view(19, 1, 1, 1)).sum().item() / dyn_p))
            cys.append(float((dm * c_t[:, 1].view(19, 1, 1, 1)).sum().item() / dyn_p))
            czs.append(float((dm * c_t[:, 2].view(19, 1, 1, 1)).sum().item() / dyn_p))

    if device.type == "cuda":
        torch.cuda.synchronize()
    elapsed = time.perf_counter() - t0

    solid_np = solid.detach().cpu().numpy()
    ux_np = ux.detach().cpu().numpy()
    uy_np = uy.detach().cpu().numpy()
    uz_np = uz.detach().cpu().numpy()

    vortex_cloud = extract_vortex_cloud(ux_np, uy_np, uz_np, solid_np, cx, cy, cz, radius, u0, max_points=900)
    planes = [
        trace_meridional_slice(ux_np, uy_np, uz_np, solid_np, cx, cy, cz, radius, u0, ang)
        for ang in (0, 30, 60, 90, 120, 150)
    ]

    forces = {
        "CD": round(float(np.mean(cds)), 3),
        "CY": round(float(np.mean(cys)), 3),
        "CZ": round(float(np.mean(czs)), 3),
    }
    print(f"  [Baked] {p['id']:10s} in {elapsed:5.1f}s | CD={forces['CD']:.3f}, CY={forces['CY']:+.3f}, CZ={forces['CZ']:+.3f}")

    return {
        "id": p["id"],
        "name": p["name"],
        "gpu": torch.cuda.get_device_name(0) if device.type == "cuda" else "CPU",
        "grid": [nx, ny, nz],
        "step": steps,
        "params": p,
        "grip": p["grip"],
        "sEff": round(s_eff, 4),
        "omegaUnit": [round(float(x), 4) for x in (omega_lat / (np.linalg.norm(omega_lat) + 1e-12))],
        "forces": forces,
        "planes": planes,
        "vortexCloud": vortex_cloud,
    }


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for p in PRESETS:
        snap = bake_one(p)
        out_path = OUT_DIR / f"{p['id']}.json"
        out_path.write_text(json.dumps(snap, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        print(f"    -> saved {out_path.name} ({out_path.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
