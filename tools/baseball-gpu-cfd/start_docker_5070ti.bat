@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo  正在啟動 RTX 5070 Ti 3D 棒球 CFD 排隊伺服器 + 跨網路通道...
echo  (首次啟動會下載 PyTorch CUDA 映像檔，請稍候；之後幾秒即開)
echo ============================================================
docker compose up -d --build
if errorlevel 1 (
  echo.
  echo [錯誤] Docker 啟動失敗！請確認 Docker Desktop 已經開啟。
  pause
  exit /b 1
)

echo.
echo 等待 Cloudflare 產生跨網路 HTTPS 網址...
timeout /t 5 /nobreak >nul

for /f "delims=" %%u in ('powershell -NoProfile -Command "$logs = docker compose logs cloudflared 2>&1 | Out-String; $m = [regex]::Matches($logs, 'https://[a-z0-9-]+\.trycloudflare\.com'); if ($m.Count -gt 0) { $m[$m.Count-1].Value }"') do set TUNNEL_URL=%%u

echo.
echo ============================================================
if defined TUNNEL_URL (
  echo  ✅ 啟動成功！不同網路（教室電腦／手機 4G/5G）請開這個網址：
  echo.
  echo  https://arpowchao.github.io/apps/baseball-lab/lab.html?gpu=%TUNNEL_URL%
  echo.
  echo  本機控制台：http://127.0.0.1:10604
) else (
  echo  通道剛啟動中，請執行下方指令查看網址：
  echo  docker compose logs cloudflared
)
echo ============================================================
echo  下課要關閉時，直接雙擊 stop_docker_5070ti.bat 即可。
echo.
pause
