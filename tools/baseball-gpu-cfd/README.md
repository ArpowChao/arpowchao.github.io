# 棒球氣流 GPU 計算

安裝（Python 3.11 以上，NVIDIA 驅動程式 580 版以上）：

```
pip install numpy matplotlib warp-lang
```

PyTorch 請到 https://pytorch.org 選 CUDA 版安裝。驅動程式較舊時，Warp 要改裝 [CUDA 12 版](https://github.com/NVIDIA/warp/releases)。

先用短的計算確認速度：

```
python baseball_lbm_gpu.py --steps 400
```

- 開頭要看到 `Device: NVIDIA ...` 和 `[Engine] Warp（快速版）`。
- `MLUPS` 是每秒更新幾百萬格，越大越快。
- 看到 `Device: CPU` 表示沒用到顯示卡，多半是裝到 CPU 版的 PyTorch。

`fast_kernel.py` 把每一步合成一次運算；`--engine torch` 會改用原本的寫法，可以拿來對答案。
