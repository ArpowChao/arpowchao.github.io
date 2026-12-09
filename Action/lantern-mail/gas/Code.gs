/**
 * 星空天燈祈願牆（Lantern Wish）Google Apps Script 後端
 * ---------------------------------------------------------
 * 1. 建立或開啟一個 Google 試算表 →「擴充功能」→「Apps Script」
 * 2. 將本檔案全部貼進 Code.gs 並儲存
 * 3. 上方函式選單選擇 setupSheets 執行一次（授權並建立工作表）
 * 4. 點右上角「部署」→「新增部署」→ 類型選「網頁應用程式」
 *    - 執行身分：我
 *    - 誰可以存取：所有人（Anyone）
 * 5. 將 /exec 網址貼到 config.js 的 gasUrl，或點大螢幕右上角徽章貼上即可！
 */

var LIST_CACHE_KEY = 'lantern_wish_list_v1';
var LIST_CACHE_TTL = 15;
var MAX_RETURN_ITEMS = 250;

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var msgSheet = ss.getSheetByName('LanternWishes');
  if (!msgSheet) msgSheet = ss.insertSheet('LanternWishes');
  if (msgSheet.getLastRow() === 0) {
    msgSheet.appendRow(['id', 'timestamp', 'group', 'recipient', 'sender', 'avatar', 'message', 'status', 'clientId']);
    msgSheet.getRange(1, 1, 1, 9)
      .setFontWeight('bold')
      .setBackground('#1e2338')
      .setFontColor('#fffaf0');
    msgSheet.setFrozenRows(1);
  }
  msgSheet.getRange('A2:I1000').setNumberFormat('@');

  if (typeof SpreadsheetApp.newDataValidation === 'function') {
    var rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(['approved', 'pending', 'hidden'], true)
      .setAllowInvalid(false)
      .build();
    msgSheet.getRange('H2:H1000').setDataValidation(rule);
  }

  var cfgSheet = ss.getSheetByName('Config');
  if (!cfgSheet) cfgSheet = ss.insertSheet('Config');
  if (cfgSheet.getLastRow() === 0) {
    var defaults = [
      ['key', 'value', 'note'],
      ['moderation_mode', 'instant', 'instant = 送出直接升空；moderate = 先存 pending，改 approved 才顯示'],
      ['event_title', '星空天燈祈願牆', '大螢幕左上角活動主標題'],
      ['max_length', '100', '單則祈願最大字數'],
      ['cooldown_sec', '10', '同一裝置連續放天燈冷卻秒數（0 不限制）'],
      ['banned_words', '', '要阻擋的關鍵字，半形逗號 , 分隔']
    ];
    cfgSheet.getRange(1, 1, defaults.length, 3).setValues(defaults);
    cfgSheet.getRange(1, 1, 1, 3)
      .setFontWeight('bold')
      .setBackground('#d94436')
      .setFontColor('#fffaf0');
    cfgSheet.setFrozenRows(1);
  }

  return { ok: true, message: 'LanternWishes 與 Config 工作表已就緒' };
}

function readConfig(ss) {
  var cfg = {
    moderation_mode: 'instant',
    event_title: '星空天燈祈願牆',
    max_length: 100,
    cooldown_sec: 10,
    banned_words: ''
  };
  var sheet = ss.getSheetByName('Config');
  if (!sheet || sheet.getLastRow() < 2) return cfg;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  for (var i = 0; i < rows.length; i++) {
    var k = String(rows[i][0] || '').trim();
    var v = String(rows[i][1] === undefined || rows[i][1] === null ? '' : rows[i][1]).trim();
    if (!k) continue;
    if (k === 'max_length' || k === 'cooldown_sec') {
      var n = Number(v);
      if (!isNaN(n) && n >= 0) cfg[k] = n;
    } else if (k === 'moderation_mode') {
      cfg[k] = v === 'moderate' ? 'moderate' : 'instant';
    } else {
      cfg[k] = v;
    }
  }
  return cfg;
}

function buildApprovedPayload(ss, cfg) {
  var sheet = ss.getSheetByName('LanternWishes');
  if (!sheet || sheet.getLastRow() < 2) {
    return { eventTitle: cfg.event_title, total: 0, items: [] };
  }
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
  var approved = [];
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (String(r[7] || '').trim().toLowerCase() !== 'approved') continue;
    approved.push({
      id: String(r[0] || ''),
      timestamp: r[1] instanceof Date ? r[1].toISOString() : String(r[1] || ''),
      group: String(r[2] || '學業金榜'),
      recipient: String(r[3] || '全班同學'),
      sender: String(r[4] || '星空旅人'),
      avatar: String(r[5] || 'lantern'),
      message: String(r[6] || '')
    });
  }
  approved.sort(function (a, b) {
    return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
  });
  return {
    eventTitle: cfg.event_title,
    total: approved.length,
    items: approved.slice(0, MAX_RETURN_ITEMS)
  };
}

function doGet(e) {
  var params = (e && e.parameter) || {};
  var since = String(params.since || '').trim();
  var cache = CacheService.getScriptCache();
  var cachedRaw = cache.get(LIST_CACHE_KEY);
  var basePayload = null;
  if (cachedRaw) {
    try { basePayload = JSON.parse(cachedRaw); } catch (err) { basePayload = null; }
  }
  if (!basePayload) {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var cfg = readConfig(ss);
    basePayload = buildApprovedPayload(ss, cfg);
    try { cache.put(LIST_CACHE_KEY, JSON.stringify(basePayload), LIST_CACHE_TTL); } catch (err) { /* ignore */ }
  }
  var newItems = since
    ? basePayload.items.filter(function (it) { return String(it.timestamp || '') > since; })
    : basePayload.items;
  return jsonOut({
    ok: true,
    eventTitle: basePayload.eventTitle,
    total: basePayload.total,
    items: basePayload.items,
    newItems: newItems
  });
}

function sanitizeText(str, maxLen) {
  var clean = String(str || '').replace(/[\r\n\t]+/g, ' ').trim();
  return clean.length > maxLen ? clean.slice(0, maxLen) : clean;
}

function doPost(e) {
  var body = {};
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '';
    body = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return jsonOut({ ok: false, error: '無法解析送出資料（JSON 格式錯誤）' });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var cfg = readConfig(ss);
  var maxLen = Math.max(10, Number(cfg.max_length) || 100);
  var cooldownSec = Math.max(0, Number(cfg.cooldown_sec) || 0);

  var rawMessage = String(body.message || '').trim();
  if (!rawMessage) return jsonOut({ ok: false, error: '祈願內容不能為空！' });
  if (rawMessage.length > maxLen) return jsonOut({ ok: false, error: '字數超過上限（最多 ' + maxLen + ' 字）' });

  var message = sanitizeText(rawMessage, maxLen);
  var recipient = sanitizeText(body.recipient || '全班同學', 24) || '全班同學';
  var sender = sanitizeText(body.sender || '星空旅人', 20) || '星空旅人';
  var group = sanitizeText(body.group || '學業金榜', 30) || '學業金榜';
  var avatar = sanitizeText(body.avatar || 'lantern', 20) || 'lantern';
  var clientId = sanitizeText(body.clientId || '', 48);

  if (cfg.banned_words) {
    var words = cfg.banned_words.split(/[,，]/);
    var combined = (recipient + ' ' + sender + ' ' + message).toLowerCase();
    for (var i = 0; i < words.length; i++) {
      var w = String(words[i] || '').trim().toLowerCase();
      if (w && combined.indexOf(w) !== -1) {
        return jsonOut({ ok: false, error: '內容包含未開放字詞，請修改後再放飛天燈！' });
      }
    }
  }

  var cache = CacheService.getScriptCache();
  var cdKey = clientId ? 'lcd_' + clientId : '';
  if (cooldownSec > 0 && cdKey && cache.get(cdKey)) {
    return jsonOut({ ok: false, error: '剛剛才放飛一盞天燈，請等 ' + cooldownSec + ' 秒後再許下一個願望！' });
  }

  var lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (err) {
    return jsonOut({ ok: false, error: '現在同時放天燈的人比較多，請稍後幾秒再試！' });
  }

  try {
    var sheet = ss.getSheetByName('LanternWishes');
    if (!sheet) { setupSheets(); sheet = ss.getSheetByName('LanternWishes'); }

    var nowIso = new Date().toISOString();
    var id = 'lt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    var status = cfg.moderation_mode === 'moderate' ? 'pending' : 'approved';

    var cellRow = sheet.getLastRow() + 1;
    var rowRange = sheet.getRange(cellRow, 1, 1, 9);
    rowRange.setNumberFormat('@');
    rowRange.setValues([[id, nowIso, group, recipient, sender, avatar, message, status, clientId]]);

    if (cooldownSec > 0 && cdKey) cache.put(cdKey, '1', cooldownSec);
    cache.remove(LIST_CACHE_KEY);

    var updated = buildApprovedPayload(ss, cfg);
    try { cache.put(LIST_CACHE_KEY, JSON.stringify(updated), LIST_CACHE_TTL); } catch (err) { /* ignore */ }

    return jsonOut({
      ok: true,
      id: id,
      status: status,
      total: updated.total,
      item: status === 'approved' ? {
        id: id, timestamp: nowIso, group: group, recipient: recipient,
        sender: sender, avatar: avatar, message: message
      } : null
    });
  } finally {
    lock.releaseLock();
  }
}
