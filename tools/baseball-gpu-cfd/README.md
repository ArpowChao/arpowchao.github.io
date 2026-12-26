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

150 km/h 的球，表面那層被拖慢的空氣只有約 0.5 公釐，比一格薄得多。所以雷諾數用真球的值（約 20 萬），表面這一層改用壁面公式計算。準確度見 [氣流計算說明](../baseball-airflow/README.md)。指定 `--re 10000` 會回到沒有這個公式的舊算法。

`fast_kernel.py` 把每一步合成一次運算；`--engine torch` 是原本的寫法，沒有壁面公式，要和 `--engine warp --re 10000` 比。

## 網頁用的伺服器

`web_ui.py` 接收[網頁](https://arpowchao.github.io/apps/baseball-lab/lab.html)「詳細版」的要求，用 Docker 執行。從網頁送來的要求一律算 300×176×176、8000 步，約 20 秒。最後的氣流畫面和力都是第 2800 步之後的平均：平均得太短，滑球的側向力連方向都可能相反。

### 詳細版的密碼

在 `.env` 加一行 `DETAIL_PASSWORD=`，後面填自己訂的密碼（至少 8 個字），再重新啟動伺服器。

- 沒有設定密碼時，從網頁送來的重算一律拒絕；網頁的一般版不受影響。
- 同一個來源 10 分鐘內錯 8 次，會先擋住。
- 在這台電腦上開本機控制台不用密碼。
- 換密碼：改 `.env` 後重新啟動。不要把密碼寫進程式、網頁或 GitHub。

### 重新開機後怎麼啟動

1. 打開 Docker Desktop，等到顯示 Engine running。
2. 雙擊 `start_docker_5070ti.bat`。伺服器和 Cloudflare 通道會一起啟動。
3. 等約 30 秒，讓新的通道網址自動登記。
4. 打開[網頁](https://arpowchao.github.io/apps/baseball-lab/lab.html)，打開「詳細版」，看到「已連線」後輸入密碼，按「開始精算」。啟動後的第一次約 30 秒，之後約 20 秒。

上次如果沒有用 `stop_docker_5070ti.bat` 關閉，做完第 1 步，兩個服務通常會自己恢復；再做第 2 步也沒關係。

要關閉時雙擊 `stop_docker_5070ti.bat`。

### 檢查與排除問題

在這個資料夾執行：

```
docker compose ps
docker compose logs --tail 20 cfd-gpu
```

- 兩個服務都要是 `Up`，記錄裡要有 `GPU: NVIDIA ...` 和「已自動更新最新隧道網址」。
- 本機控制台是 http://127.0.0.1:10604 ，打得開就表示伺服器正常。
- 出現 `ports are not available`：Windows 保留了那個埠。把 `docker-compose.yml` 的 `10604:8765` 換掉前面的數字，後面的 8765 是通道要用的，不要改。
- 網頁連不上、但本機控制台正常：通道網址每次啟動都會變，重新整理網頁再試。

### 換一台電腦時的設定

1. 安裝 Docker Desktop 和 580 版以上的 NVIDIA 驅動程式。
2. 把 `.env.example` 複製成 `.env` 並填值。沒有 `.env` 也能啟動，但通道網址不會自動登記。
3. 需要重建登記服務時，把 `gas_tunnel_registry.example.gs` 複製成 `gas_tunnel_registry.gs`，換上自己的權杖後部署到 Apps Script。

`.env` 和 `gas_tunnel_registry.gs` 含有權杖，已被 `.gitignore` 排除，不要上傳。

`bake_presets.py` 還是舊算法，執行會蓋掉網頁內建的氣流資料，先不要用。
