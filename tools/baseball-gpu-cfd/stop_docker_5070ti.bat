@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo 正在關閉 RTX 5070 Ti 伺服器與 Cloudflare 跨網路通道...
docker compose down
echo ✅ 已安全關閉！
pause
