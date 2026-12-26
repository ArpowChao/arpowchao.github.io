// 5070 Ti Cloudflare Quick Tunnel 動態網址佈告欄（不需試算表，使用 PropertiesService）
// 部署步驟：開啟 https://script.google.com → 新專案 → 貼上本檔全部內容
// → 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」
// → 執行身分「我」、誰可以存取「所有人」→ 複製產生的 /exec 網址貼回對話即可！

const SECRET_TOKEN = '請換成你自己的長亂碼';

function doGet() {
  const props = PropertiesService.getScriptProperties();
  const gpuUrl = props.getProperty('GPU_TUNNEL_URL') || '';
  const updatedAt = props.getProperty('GPU_TUNNEL_UPDATED_AT') || '';
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, gpuUrl: gpuUrl, updatedAt: updatedAt }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.token !== SECRET_TOKEN) {
      return ContentService
        .createTextOutput(JSON.stringify({ ok: false, error: 'Unauthorized' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const url = String(body.gpuUrl || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(url)) {
      return ContentService
        .createTextOutput(JSON.stringify({ ok: false, error: 'Invalid tunnel URL' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    const now = new Date().toISOString();
    const props = PropertiesService.getScriptProperties();
    props.setProperty('GPU_TUNNEL_URL', url);
    props.setProperty('GPU_TUNNEL_UPDATED_AT', now);
    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, gpuUrl: url, updatedAt: now }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
