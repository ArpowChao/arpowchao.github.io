r"""
RTX 5070 Ti 3D 棒球 CFD 本機互動伺服器（零額外依賴，直接搭配 ui.html）
=====================================================================
啟動方式：
  cd F:\Program\arpowchao.github.io\tools\baseball-gpu-cfd
  uv run python web_ui.py

啟動後自動開啟瀏覽器 http://127.0.0.1:8765 ，可直接調整參數並即時觀看真 3D 流線與尾流渦旋。
"""

from __future__ import annotations

import hmac
import json
import math
import os
import threading
import time
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np
import torch

from baseball_lbm_gpu import (
    BallShell,
    compute_omega_lattice,
    make_fast_solver,
    real_reynolds,
)

BASE_DIR = Path(__file__).resolve().parent
UI_HTML_PATH = BASE_DIR / "ui.html"

# 與 baseball_lbm_gpu.py 命令列預設值一致的模型常數
RADIUS_RATIO = 0.114
U0_LATTICE = 0.1
C_SMAGORINSKY = 0.06
SEAM_HEIGHT = 0.025
RE_DEFAULT = 0.0   # 0 = 真球的雷諾數，表面薄層用公式算

# 從正式網頁送來的要求一律用這組細網格（網頁本身送的是較粗的 160×80×80）
SITE_ORIGIN = "https://arpowchao.github.io"
SITE_GRID = {"nx": 300, "ny": 176, "nz": 176, "steps": 8000}

# 球後面的氣流會上下擺動，畫面和力都用一段時間的平均。前 35% 的步數氣流還沒穩定，不算進去。
SETTLE_SHARE = 0.35
MEAN_EVERY = 20


class PasswordGate:
    """從外面（Cloudflare 通道）送來的計算要密碼。密碼只放在 .env 的 DETAIL_PASSWORD，不寫進程式或網頁。

    同一個來源 10 分鐘內錯 8 次就先擋住，避免有人一直猜。
    """

    WINDOW_SEC = 600
    MAX_WRONG = 8

    def __init__(self, password: str) -> None:
        self._password = password.strip().encode("utf-8")
        self._wrong: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def check(self, given: object, who: str) -> tuple[int, str]:
        """回傳 (HTTP 狀態碼, 說明)；200 代表通過。"""
        if not self._password:
            return 403, "伺服器還沒有設定密碼，暫時不能重算"
        now = time.time()
        with self._lock:
            self._wrong = {k: kept for k, v in self._wrong.items() if (kept := [t for t in v if now - t < self.WINDOW_SEC])}
            if len(self._wrong.get(who, ())) >= self.MAX_WRONG:
                return 429, "密碼錯太多次，請 10 分鐘後再試"
            if isinstance(given, str) and hmac.compare_digest(given.strip().encode("utf-8"), self._password):
                self._wrong.pop(who, None)
                return 200, ""
            self._wrong.setdefault(who, []).append(now)
        return 401, "密碼不對"


GATE = PasswordGate(os.environ.get("DETAIL_PASSWORD", ""))


def trace_3d_streamlines(
    ux: np.ndarray,
    uy: np.ndarray,
    uz: np.ndarray,
    solid: np.ndarray,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    u0: float,
) -> list[dict]:
    """在真實 3D 速度場中以 RK2 積分追蹤多條立體流線，回傳正規化（以球半徑為單位）座標與流速。"""
    nx, ny, nz = ux.shape
    seeds = []

    # 1. 中央垂直面 (y = cy) 上下均勻佈點，最清楚展現馬格努斯下洗/上飄
    for dz in np.linspace(-1.7, 1.7, 13):
        seeds.append((max(3.0, cx - 2.6 * radius), cy, cz + dz * radius))

    # 2. 中央水平面 (z = cz) 左右佈點，展現側向位移
    for dy in np.linspace(-1.6, 1.6, 11):
        if abs(dy) < 0.15:
            continue
        seeds.append((max(3.0, cx - 2.6 * radius), cy + dy * radius, cz))

    # 3. 球體外圍環狀 3D 種子點
    for ang in np.linspace(0.0, 2.0 * math.pi, 12, endpoint=False):
        seeds.append((
            max(3.0, cx - 2.2 * radius),
            cy + 0.95 * radius * math.cos(ang),
            cz + 0.95 * radius * math.sin(ang),
        ))

    def sample_vel(x: float, y: float, z: float) -> tuple[float, float, float]:
        ix = int(round(x))
        iy = int(round(y))
        iz = int(round(z))
        if ix < 0 or ix >= nx or iy < 0 or iy >= ny or iz < 0 or iz >= nz:
            return 0.0, 0.0, 0.0
        if solid[ix, iy, iz]:
            return 0.0, 0.0, 0.0
        return float(ux[ix, iy, iz]), float(uy[ix, iy, iz]), float(uz[ix, iy, iz])

    ds = max(0.75, radius * 0.08)
    max_steps = 180
    lines = []

    for sx, sy, sz in seeds:
        x, y, z = sx, sy, sz
        pts = []
        speeds = []
        for k in range(max_steps):
            vx, vy, vz = sample_vel(x, y, z)
            sp = math.sqrt(vx * vx + vy * vy + vz * vz)
            if sp < u0 * 0.05:
                break
            if k % 2 == 0:
                pts.append([
                    round((x - cx) / radius, 3),
                    round((y - cy) / radius, 3),
                    round((z - cz) / radius, 3),
                ])
                speeds.append(round(sp / u0, 3))

            # RK2 中點步進
            hx = x + 0.5 * ds * (vx / sp)
            hy = y + 0.5 * ds * (vy / sp)
            hz = z + 0.5 * ds * (vz / sp)
            vx2, vy2, vz2 = sample_vel(hx, hy, hz)
            sp2 = math.sqrt(vx2 * vx2 + vy2 * vy2 + vz2 * vz2)
            if sp2 < u0 * 0.05:
                break
            x += ds * (vx2 / sp2)
            y += ds * (vy2 / sp2)
            z += ds * (vz2 / sp2)
            if x >= nx - 2 or y <= 1 or y >= ny - 2 or z <= 1 or z >= nz - 2:
                break

        if len(pts) >= 6:
            lines.append({"pts": pts, "sp": speeds})
    return lines


def extract_vortex_cloud(
    ux: np.ndarray,
    uy: np.ndarray,
    uz: np.ndarray,
    solid: np.ndarray,
    cx: float,
    cy: float,
    cz: float,
    radius: float,
    u0: float,
    max_points: int = 1600,
) -> list[list[float]]:
    """擷取 3D 高渦度區域點雲（[x/R, y/R, z/R, intensity]），讓 3D 視窗看見立體尾流渦核。"""
    # 僅在球體附近到尾流區計算以加速
    x0 = max(1, int(cx - 1.5 * radius))
    x1 = min(ux.shape[0] - 1, int(cx + 8.0 * radius))
    sub_ux = ux[x0:x1, :, :]
    sub_uy = uy[x0:x1, :, :]
    sub_uz = uz[x0:x1, :, :]
    sub_solid = solid[x0:x1, :, :]

    duz_dy = np.gradient(sub_uz, axis=1)
    duy_dz = np.gradient(sub_uy, axis=2)
    dux_dz = np.gradient(sub_ux, axis=2)
    duz_dx = np.gradient(sub_uz, axis=0)
    duy_dx = np.gradient(sub_uy, axis=0)
    dux_dy = np.gradient(sub_ux, axis=1)

    wx = duz_dy - duy_dz
    wy = dux_dz - duz_dx
    wz = duy_dx - dux_dy
    w_mag = np.sqrt(wx * wx + wy * wy + wz * wz) * (2.0 * radius / u0)
    w_mag[sub_solid] = 0.0

    # 取前 97.5 百分位以上的高渦度點
    thresh = max(1.6, float(np.percentile(w_mag, 98.2)))
    idx = np.argwhere(w_mag > thresh)
    if len(idx) == 0:
        return []
    if len(idx) > max_points:
        pick = np.linspace(0, len(idx) - 1, max_points, dtype=int)
        idx = idx[pick]

    vals = w_mag[idx[:, 0], idx[:, 1], idx[:, 2]]
    vmax = max(thresh + 0.5, float(np.percentile(vals, 95)))
    cloud = []
    for (ix, iy, iz), v in zip(idx, vals):
        cloud.append([
            round(((ix + x0) - cx) / radius, 3),
            round((iy - cy) / radius, 3),
            round((iz - cz) / radius, 3),
            round(min(1.0, (float(v) - thresh) / (vmax - thresh + 1e-6)), 3),
        ])
    return cloud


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


from collections import OrderedDict, deque
import uuid


class SimulationManager:
    MAX_QUEUE = 12
    MAX_CACHE = 24

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.stop_event = threading.Event()
        self.has_work = threading.Event()
        self.gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
        self.queue: deque[str] = deque()
        self.jobs: dict[str, dict] = {}
        self.cache: OrderedDict[str, dict] = OrderedDict()
        self.active_job_id: str | None = None
        self.state: dict = {
            "status": "idle",
            "gpu": self.gpu_name,
            "step": 0,
            "totalSteps": 0,
            "mlups": 0.0,
            "elapsedSec": 0.0,
            "params": None,
            "forces": {"CD": 0.0, "CY": 0.0, "CZ": 0.0},
            "history": [],
            "snapshot": None,
            "error": None,
        }
        self.worker_thread = threading.Thread(target=self._worker_loop, daemon=True)
        self.worker_thread.start()

    @staticmethod
    def _normalize_params(raw: dict) -> dict:
        return {
            "speedKph": round(max(60.0, min(175.0, float(raw.get("speedKph", 150.0)))), 1),
            "rpm": int(max(0, min(3500, round(float(raw.get("rpm", 2300.0)))))),
            "tilt": round(float(raw.get("tilt", 12.0)) % 12.0, 2),
            "gyro": round(max(0.0, min(90.0, float(raw.get("gyro", 0.0)))), 1),
            "grip": str(raw.get("grip", "four")) if str(raw.get("grip", "four")) in ("four", "two", "smooth") else "four",
            "nx": int(max(96, min(300, int(raw.get("nx", 160))))),
            "ny": int(max(48, min(176, int(raw.get("ny", 80))))),
            "nz": int(max(48, min(176, int(raw.get("nz", 80))))),
            "steps": int(max(400, min(SITE_GRID["steps"], int(raw.get("steps", 1600))))),
            "re": float(raw.get("re", RE_DEFAULT)),
        }

    @staticmethod
    def _cache_key(p: dict) -> str:
        return f"{p['speedKph']}|{p['rpm']}|{p['tilt']}|{p['gyro']}|{p['grip']}|{p['nx']}x{p['ny']}x{p['nz']}|{p['steps']}"

    def get_status(self) -> dict:
        with self.lock:
            return {
                "status": self.state["status"],
                "gpu": self.state["gpu"],
                "step": self.state["step"],
                "totalSteps": self.state["totalSteps"],
                "mlups": self.state["mlups"],
                "elapsedSec": self.state["elapsedSec"],
                "params": self.state["params"],
                "forces": self.state["forces"],
                "history": self.state["history"][-60:],
                "hasSnapshot": self.state["snapshot"] is not None,
                "snapshotStep": self.state["snapshot"]["step"] if self.state["snapshot"] else 0,
                "queueLength": len(self.queue),
                "activeJobId": self.active_job_id,
                "error": self.state["error"],
            }

    def get_snapshot(self) -> dict | None:
        with self.lock:
            return self.state["snapshot"]

    def get_job(self, job_id: str) -> dict | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                return None
            pos = 0
            if job["status"] == "queued":
                try:
                    pos = list(self.queue).index(job_id) + 1
                except ValueError:
                    pos = 0
            return {
                "ok": True,
                "jobId": job["id"],
                "gpu": self.gpu_name,
                "status": job["status"],
                "cached": job.get("cached", False),
                "queuePosition": pos,
                "queueLength": len(self.queue),
                "step": job["step"],
                "totalSteps": job["totalSteps"],
                "mlups": job["mlups"],
                "elapsedSec": job["elapsedSec"],
                "snapshot": job["snapshot"],
                "error": job["error"],
            }

    def stop(self) -> None:
        self.stop_event.set()

    def enqueue(self, raw_params: dict) -> dict:
        p = self._normalize_params(raw_params)
        key = self._cache_key(p)

        with self.lock:
            # 1. 若已有相同參數快取，直接 0 秒回傳，不佔用佇列
            if key in self.cache:
                self.cache.move_to_end(key)
                snap = self.cache[key]
                job_id = f"cache-{uuid.uuid4().hex[:8]}"
                self.jobs[job_id] = {
                    "id": job_id,
                    "params": p,
                    "key": key,
                    "status": "done",
                    "cached": True,
                    "step": p["steps"],
                    "totalSteps": p["steps"],
                    "mlups": 0.0,
                    "elapsedSec": 0.0,
                    "snapshot": snap,
                    "error": None,
                }
                return {"ok": True, "jobId": job_id, "status": "done", "cached": True, "queuePosition": 0, "snapshot": snap}

            # 2. 檢查排隊人數上限
            if len(self.queue) >= self.MAX_QUEUE:
                return {"ok": False, "error": f"目前排隊人數已達上限（{self.MAX_QUEUE} 筆），請稍候幾秒再送出！"}

            job_id = f"job-{uuid.uuid4().hex[:8]}"
            self.jobs[job_id] = {
                "id": job_id,
                "params": p,
                "key": key,
                "status": "queued",
                "cached": False,
                "step": 0,
                "totalSteps": p["steps"],
                "mlups": 0.0,
                "elapsedSec": 0.0,
                "snapshot": None,
                "error": None,
            }
            self.queue.append(job_id)
            pos = len(self.queue)
            # 清理過舊任務紀錄（保留最新 40 筆）
            if len(self.jobs) > 40:
                for old_id in list(self.jobs.keys())[:-40]:
                    if old_id != self.active_job_id and old_id not in self.queue:
                        self.jobs.pop(old_id, None)

        self.has_work.set()
        return {"ok": True, "jobId": job_id, "status": "queued", "cached": False, "queuePosition": pos}

    def start(self, params: dict) -> dict:
        return self.enqueue(params)

    def _worker_loop(self) -> None:
        while True:
            self.has_work.wait()
            while True:
                with self.lock:
                    if not self.queue:
                        self.has_work.clear()
                        break
                    job_id = self.queue.popleft()
                    job = self.jobs.get(job_id)
                    if not job:
                        continue
                    self.active_job_id = job_id
                    job["status"] = "running"
                    self.stop_event.clear()
                    self.state.update({
                        "status": "running",
                        "step": 0,
                        "totalSteps": job["totalSteps"],
                        "mlups": 0.0,
                        "elapsedSec": 0.0,
                        "params": job["params"],
                        "forces": {"CD": 0.0, "CY": 0.0, "CZ": 0.0},
                        "history": [],
                        "snapshot": None,
                        "error": None,
                    })

                self._run_job(job_id, job["params"], job["key"])
                with self.lock:
                    self.active_job_id = None

    def _run_job(self, job_id: str, params: dict, cache_key: str) -> None:
        try:
            device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
            nx = int(params["nx"])
            ny = int(params["ny"])
            nz = int(params["nz"])
            steps = int(params["steps"])
            speed_kph = float(params["speedKph"])
            rpm = float(params["rpm"])
            tilt = float(params["tilt"])
            gyro = float(params["gyro"])
            grip = str(params["grip"])
            wall_model = float(params["re"]) <= 0
            re_target = real_reynolds(params["speedKph"]) if wall_model else float(params["re"])

            radius = ny * RADIUS_RATIO
            cx, cy, cz = nx * 0.28, ny * 0.5, nz * 0.5
            u0 = U0_LATTICE
            omega_lat, s_eff = compute_omega_lattice(speed_kph, rpm, tilt, gyro, u0, radius)
            nu_mol = u0 * (2.0 * radius) / re_target
            tau0 = 3.0 * nu_mol + 0.5
            c_smag = C_SMAGORINSKY

            ball = BallShell(nx, ny, nz, cx, cy, cz, radius, omega_lat, grip, SEAM_HEIGHT, device)
            solid = ball.solid_mask()
            fast = make_fast_solver("warp", (nx, ny, nz), u0, tau0, c_smag, ball, solid, device, nu_mol if wall_model else 0.0)

            dyn_p = 0.5 * 1.0 * u0 * u0 * math.pi * radius * radius
            solid_np = solid.detach().cpu().numpy()
            snap_interval = max(400, math.ceil(steps / 3))
            settle = int(steps * SETTLE_SHARE)
            samples: list[tuple[float, float, float]] = []

            fast.wait()
            t0 = time.perf_counter()

            for step in range(1, steps + 1):
                if self.stop_event.is_set():
                    with self.lock:
                        self.state["status"] = "stopped"
                        if job_id in self.jobs:
                            self.jobs[job_id]["status"] = "stopped"
                    return

                fast.step()
                if step > settle and step % MEAN_EVERY == 0:
                    fast.add_to_mean()

                if step % 40 == 0 or step == steps:
                    cd, cy_c, cz_c = (float(v) / dyn_p for v in fast.total_force())
                    if not all(math.isfinite(v) for v in (cd, cy_c, cz_c)):
                        raise RuntimeError(f"第 {step} 步計算發散，請改用較細的網格")
                    if step % 40 == 0 and step > settle:
                        samples.append((cd, cy_c, cz_c))
                    elapsed = time.perf_counter() - t0
                    mlups = (nx * ny * nz * step) / (max(elapsed, 1e-6) * 1e6)

                    with self.lock:
                        self.state["step"] = step
                        self.state["elapsedSec"] = round(elapsed, 1)
                        self.state["mlups"] = round(mlups, 1)
                        self.state["forces"] = {"CD": round(cd, 3), "CY": round(cy_c, 3), "CZ": round(cz_c, 3)}
                        self.state["history"].append({"step": step, "CD": round(cd, 3), "CY": round(cy_c, 3), "CZ": round(cz_c, 3)})
                        if job_id in self.jobs:
                            self.jobs[job_id]["step"] = step
                            self.jobs[job_id]["elapsedSec"] = round(elapsed, 1)
                            self.jobs[job_id]["mlups"] = round(mlups, 1)

                if step % snap_interval == 0 or step == steps:
                    ux_np, uy_np, uz_np = (np.ascontiguousarray(v) for v in np.moveaxis(fast.mean_velocity_field() if step == steps else fast.velocity_field(), -1, 0))
                    if step == steps:
                        # 最後的畫面和力都是穩定後的平均，不是最後一瞬間的值
                        mean = np.mean(samples, axis=0)
                        with self.lock:
                            self.state["forces"] = {k: round(float(v), 3) for k, v in zip(("CD", "CY", "CZ"), mean)}
                    streamlines = trace_3d_streamlines(ux_np, uy_np, uz_np, solid_np, cx, cy, cz, radius, u0)
                    vortex_cloud = extract_vortex_cloud(ux_np, uy_np, uz_np, solid_np, cx, cy, cz, radius, u0, max_points=900)
                    planes = [
                        trace_meridional_slice(ux_np, uy_np, uz_np, solid_np, cx, cy, cz, radius, u0, ang)
                        for ang in (0, 30, 60, 90, 120, 150)
                    ]
                    sp_xz = np.sqrt(ux_np[:, ny // 2, :] ** 2 + uz_np[:, ny // 2, :] ** 2) / u0
                    sp_xz[solid_np[:, ny // 2, :]] = -1.0

                    snap = {
                        "step": step,
                        "averagedSteps": steps - settle if step == steps else 0,
                        "grid": [nx, ny, nz],
                        "gpu": self.gpu_name,
                        "grip": grip,
                        "sEff": round(s_eff, 4),
                        "omegaUnit": [round(float(x), 4) for x in (omega_lat / (np.linalg.norm(omega_lat) + 1e-12))],
                        "forces": self.state["forces"],
                        "planes": planes,
                        "streamlines": streamlines,
                        "vortexCloud": vortex_cloud,
                        "sliceXZ": {
                            "nx": nx,
                            "nz": nz,
                            "xRange": [round(-cx / radius, 2), round((nx - cx) / radius, 2)],
                            "zRange": [round(-cz / radius, 2), round((nz - cz) / radius, 2)],
                            "values": np.round(sp_xz[::2, ::2], 2).tolist(),
                        },
                    }
                    with self.lock:
                        self.state["snapshot"] = snap
                        if job_id in self.jobs:
                            self.jobs[job_id]["snapshot"] = snap

            with self.lock:
                self.state["status"] = "done"
                if job_id in self.jobs:
                    self.jobs[job_id]["status"] = "done"
                    final_snap = self.jobs[job_id]["snapshot"]
                    if final_snap is not None:
                        self.cache[cache_key] = final_snap
                        self.cache.move_to_end(cache_key)
                        while len(self.cache) > self.MAX_CACHE:
                            self.cache.popitem(last=False)
        except Exception as exc:
            with self.lock:
                self.state["status"] = "error"
                self.state["error"] = str(exc)
                if job_id in self.jobs:
                    self.jobs[job_id]["status"] = "error"
                    self.jobs[job_id]["error"] = str(exc)


MANAGER = SimulationManager()


ALLOWED_ORIGINS = {
    "https://arpowchao.github.io",
    "http://127.0.0.1:8765",
    "http://localhost:8765",
}
MAX_POST_BYTES = 4096


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        return

    def _cors_origin(self) -> str:
        origin = (self.headers.get("Origin") or "").strip()
        if origin in ALLOWED_ORIGINS:
            return origin
        return "https://arpowchao.github.io"

    def _send_json(self, obj: dict, status: int = 200) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", self._cors_origin())
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self.send_header("Access-Control-Allow-Origin", self._cors_origin())
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_GET(self) -> None:
        if self.path == "/" or self.path.startswith("/?"):
            html = UI_HTML_PATH.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return
        if self.path == "/api/status":
            self._send_json(MANAGER.get_status())
            return
        if self.path == "/api/snapshot":
            snap = MANAGER.get_snapshot()
            self._send_json({"ok": snap is not None, "snapshot": snap})
            return
        if self.path.startswith("/api/job/"):
            job_id = self.path.split("/api/job/", 1)[1].split("?", 1)[0]
            job = MANAGER.get_job(job_id)
            if not job:
                self._send_json({"ok": False, "error": "找不到該排隊任務"}, status=404)
                return
            self._send_json(job)
            return
        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            self._send_json({"ok": False, "error": "Invalid Content-Length"}, status=400)
            return
        if length < 0 or length > MAX_POST_BYTES:
            self._send_json({"ok": False, "error": "請求內容超過 4 KB 上限"}, status=413)
            return

        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception:
            payload = {}

        if self.path == "/api/start":
            if not isinstance(payload, dict):
                payload = {}
            password = payload.pop("password", None)
            # Cloudflare 一定會加上這個標頭；在這台電腦上直接開的頁面沒有，不用密碼
            visitor = self.headers.get("CF-Connecting-IP") or self.headers.get("X-Forwarded-For")
            if visitor or (self.headers.get("Origin") or "").strip() == SITE_ORIGIN:
                code, why = GATE.check(password, visitor or self.client_address[0])
                if code != 200:
                    self._send_json({"ok": False, "error": why, "needPassword": code == 401}, status=code)
                    return
            if (self.headers.get("Origin") or "").strip() == SITE_ORIGIN:
                payload.update(SITE_GRID)
            result = MANAGER.enqueue(payload)
            self._send_json(result, status=200 if result.get("ok") else 429)
            return
        if self.path == "/api/stop":
            # 僅允許本機直接連線停止，禁止透過外部 Cloudflare Tunnel 亂喊停
            forwarded = self.headers.get("CF-Connecting-IP") or self.headers.get("X-Forwarded-For")
            if forwarded or self.client_address[0] not in ("127.0.0.1", "::1"):
                self._send_json({"ok": False, "error": "僅限本機操作停止"}, status=403)
                return
            MANAGER.stop()
            self._send_json({"ok": True})
            return
        self.send_error(HTTPStatus.NOT_FOUND)


def _tunnel_reporter_loop() -> None:
    """背景每 30 秒查詢 cloudflared 內部 /quicktunnel，網址一變就自動回報至 GAS 佈告欄。"""
    import urllib.request

    gas_url = os.environ.get("TUNNEL_REGISTRY_GAS_URL", "").strip()
    token = os.environ.get("TUNNEL_REGISTRY_TOKEN", "").strip()
    metrics_url = os.environ.get("CLOUDFLARED_METRICS_URL", "http://cloudflared:2000/quicktunnel").strip()
    if not gas_url or not token:
        return

    last_reported = ""
    while True:
        try:
            with urllib.request.urlopen(metrics_url, timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            host = str(data.get("hostname", "")).strip()
            if host and host.endswith(".trycloudflare.com"):
                full_url = f"https://{host}"
                if full_url != last_reported:
                    payload = json.dumps({"token": token, "gpuUrl": full_url}).encode("utf-8")
                    req = urllib.request.Request(
                        gas_url,
                        data=payload,
                        headers={"Content-Type": "application/json"},
                        method="POST",
                    )
                    with urllib.request.urlopen(req, timeout=12) as r2:
                        res = json.loads(r2.read().decode("utf-8"))
                    if res.get("ok"):
                        last_reported = full_url
                        print(f"[Tunnel Registry] 已自動更新最新隧道網址 -> {full_url}", flush=True)
                    else:
                        print(f"[Tunnel Registry] 回報失敗: {res}", flush=True)
        except Exception as exc:
            if not last_reported:
                print(f"[Tunnel Registry] 等待隧道或回報重試: {exc}", flush=True)
        time.sleep(30)


def main() -> None:
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8765"))
    no_browser = os.environ.get("NO_BROWSER", "0") == "1"
    threading.Thread(target=_tunnel_reporter_loop, daemon=True).start()
    server = ThreadingHTTPServer((host, port), Handler)
    url = f"http://127.0.0.1:{port}"
    print("============================================================")
    print(" RTX 5070 Ti 3D 棒球 CFD 排隊算力伺服器已啟動！")
    print(f" GPU: {MANAGER.gpu_name}")
    print(f" Listen: http://{host}:{port}")
    print("============================================================")
    if not no_browser:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        MANAGER.stop()
        print("\n已停止伺服器。")


if __name__ == "__main__":
    main()
