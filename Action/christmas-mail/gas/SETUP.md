# 聖誕雪橇小卡牆｜Google Apps Script 5 分鐘部署指南

只要建立一份 Google 試算表並部署 `Code.gs`，全班同學與老師就能掃描大螢幕 QR Code 即時互寄聖誕小卡！

## 步驟一：建立 Google 試算表
1. 前往 [Google 試算表](https://sheets.new) 建立一份空白試算表，命名為「聖誕雪橇小卡牆」。
2. 點選上方選單 **擴充功能 → Apps Script**。

## 步驟二：貼上後端程式並初始化
1. 將編輯器預設的 `function myFunction() {}` 全部清空，貼上本資料夾中的 `Code.gs` 全部內容，按 `Ctrl + S` 儲存。
2. 在上方函式下拉選單選擇 **`setupSheets`**，按下 **執行** 並完成 Google 帳號授權。
3. 回到試算表，會看到自動建立好的 `ChristmasCards`（含 `recipient` 收件人欄）與 `Config` 兩個工作表。

## 步驟三：部署為網頁應用程式
1. 點右上角 **部署 → 新增部署**。
2. 類型選擇 **網頁應用程式**：
   - **執行身分**：我（你的 Google 帳號）
   - **誰可以存取**：**所有人（Anyone）**
3. 按下 **部署**，複製產生的 `https://script.google.com/macros/s/.../exec` 網址。

## 步驟四：貼上網址連線
- **快速連線**：開啟大螢幕網頁，點右上角 **「展示模式（點此接 GAS）」**，貼上 `/exec` 網址按儲存，只有這台裝置會用；要讓全班一起用，請用「永久預設」。
- **永久預設**：將網址貼入 `Action/christmas-mail/config.js` 的 `gasUrl` 欄位並推送到 GitHub Pages。

## 老師批量寄給學生小技巧
- 老師可直接在 `Config` 工作表將 `cooldown_sec` 改為 `0`，就能連續無冷卻寫給 30 位不同學生！
- 開啟寫卡頁時可加網址參數 `?mode=write&role=teacher` 自動預選「老師的悄悄話」與聖誕老公公頭像，寄出後點 **「保留署名，再寄給下一位！」** 即可秒寫下一張。
