# 星空天燈祈願牆｜Google Apps Script 5 分鐘部署指南

## 步驟一：建立試算表並貼上程式
1. 建立一份空白 [Google 試算表](https://sheets.new)，命名為「星空天燈祈願牆」。
2. 點選 **擴充功能 → Apps Script**，清空預設程式並貼上本資料夾的 `Code.gs`，按 `Ctrl + S` 儲存。
3. 上方函式選單選擇 **`setupSheets`** 執行一次並完成授權，自動建立 `LanternWishes` 與 `Config` 工作表。

## 步驟二：部署為網頁應用程式
1. 點右上角 **部署 → 新增部署 → 類型選「網頁應用程式」**。
2. **執行身分**選「我」，**誰可以存取**選「**所有人（Anyone）**」。
3. 複製產生的 `/exec` 網址，貼進大螢幕右上角連線設定彈窗或 `Action/lantern-mail/config.js` 的 `gasUrl` 即可！
