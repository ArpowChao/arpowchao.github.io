# 棒球氣流計算

`apps/baseball-lab` 的煙線影片（`smoke/*.mp4`）和 3D 流場（`cfd-presets/*.json`）都由這裡的程式算出，用一般電腦的 CPU 就能跑，不需要顯示卡。

- `lbm.c`：D3Q19 格子波茲曼法，遞迴正則化碰撞加 Smagorinsky 紊流模型。球以「每格被球佔據的比例」處理，縫線會跟著球轉。
- `run.sh`：網站用的 8 組設定（3 段煙線、5 組 3D 流場）。4 核心約 100 分鐘。
- `render_smoke.py`：煙線影格轉成可循環的影片，球依計算的角度畫出。
- `to_snapshot.py`：平均流場轉成 3D 頁面讀取的格式。

```bash
gcc -O3 -march=native -ffast-math -fopenmp lbm.c -o lbm -lm
bash run.sh > q4.out
python3 render_smoke.py fast fast.mp4 27
python3 to_snapshot.py four_seam <輸出資料夾> ../../apps/baseball-lab/cfd-presets
```

## 準不準

| 檢查 | 算出來 | 參考值 |
|---|---|---|
| 光滑球阻力係數，Re = 100 | 1.12 | 1.09 |
| 升力係數，S = 0.50 | 0.33 | 0.32（Sawicki 公式） |
| 升力係數，S = 0.21 | 0.18 | 0.24（Sawicki 公式） |
| 阻力係數，S = 0.21 | 0.63 | 真球約 0.3 到 0.4，**偏大** |

球的直徑只有 40 到 48 格，雷諾數用 1 萬（150 km/h 的速球約 20 萬），所以適合看氣流的樣子和偏向，不適合拿來讀力的大小。
