/**
 * 高三選修物理成績查詢 — Google Apps Script 後端
 * ---------------------------------------------------------
 * 資安設計重點：
 * 1. 所有學生成績僅存在老師私人的 Google 試算表，完全不進入 GitHub 或前端原始碼。
 * 2. 後端強制「連續輸錯 3 次冷卻 15 分鐘」（以 LockService 防併發競態，CacheService 計時）：
 *    - 針對「班級＋座號」鎖定：換無痕視窗、換裝置或寫腳本也無法對同一同學暴力猜學號。
 *    - 針對「查詢裝置 clientId」鎖定：同一裝置亂試不同班級座號，連錯 3 次同樣鎖 15 分鐘。
 *    - 全域異常防護：單分鐘全站錯誤超過上限時自動限流。
 * 3. 僅接受 POST 查詢（學號不經過 GET 網址參數），且查詢紀錄不存學號並防試算表公式注入。
 *
 * 使用步驟請參考同資料夾的 SETUP.md。
 */

var MAX_FAIL = 3;
var COOLDOWN_SEC = 15 * 60; // 15 分鐘（900 秒）
var GLOBAL_WINDOW_SEC = 60;
var GLOBAL_MAX_FAILS = 60;
var GRADES_SHEET = 'Grades';
var LOGS_SHEET = 'Logs';
var GRADES_CACHE_KEY = 'smhs_grades_map_v1';
var GRADES_CACHE_TTL = 60; // 成績表快取 60 秒（修改試算表後最慢 1 分鐘生效，或手動執行 clearGradesCache）

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 防止試算表公式注入（開頭為 = + - @ 或 tab/CR 時補單引號）
 */
function safeCell(val) {
  var s = String(val === undefined || val === null ? '' : val);
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

/**
 * 常數時間風格字串比對（避免長度相同時提早跳出）
 */
function safeEqual(a, b) {
  var sa = String(a || '');
  var sb = String(b || '');
  if (sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * 步驟 1：在 Apps Script 執行一次，自動建立 Grades 與 Logs 工作表
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var grades = ss.getSheetByName(GRADES_SHEET);
  if (!grades) {
    grades = ss.insertSheet(GRADES_SHEET);
  }
  if (grades.getLastRow() === 0) {
    var headers = ['班級', '座號', '學號', '姓名', '平時成績', '第一次段考', '第二次段考', '第三次選擇', '第三次手寫', '學期總成績'];
    grades.getRange(1, 1, 1, headers.length).setValues([headers]);
    grades.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1d2bd8')
      .setFontColor('#ffffff');
    grades.setFrozenRows(1);
  }
  // 班級、座號、學號設為純文字，避免學號開頭 0 被轉數字吃掉
  grades.getRange('A2:C500').setNumberFormat('@');

  var logs = ss.getSheetByName(LOGS_SHEET);
  if (!logs) {
    logs = ss.insertSheet(LOGS_SHEET);
  }
  if (logs.getLastRow() === 0) {
    var logHeaders = ['時間', '班級', '座號', '結果', '裝置代碼'];
    logs.getRange(1, 1, 1, logHeaders.length).setValues([logHeaders]);
    logs.getRange(1, 1, 1, logHeaders.length)
      .setFontWeight('bold')
      .setBackground('#334155')
      .setFontColor('#ffffff');
    logs.setFrozenRows(1);
  }
  logs.getRange('A2:E2000').setNumberFormat('@');

  return { ok: true, message: 'Grades 與 Logs 工作表已建立完成，請將成績貼入 Grades 工作表。' };
}

/**
 * 修改成績後若想立刻生效，可手動執行此函式清除快取
 */
function clearGradesCache() {
  CacheService.getScriptCache().remove(GRADES_CACHE_KEY);
  return { ok: true, message: '成績快取已清除' };
}

/**
 * 若學生真的連續輸錯 3 次被鎖住，老師可手動呼叫此函式解除單一班級座號的冷卻
 * 例：unlockStudent('305', '7')
 */
function unlockStudent(cls, seat) {
  var c = String(cls || '').trim();
  var s = String(parseInt(String(seat || '').trim(), 10));
  if (!c || s === 'NaN') throw new Error('請輸入正確的班級與座號');
  CacheService.getScriptCache().remove('t:' + c + '|' + s);
  return { ok: true, message: '已解除 ' + c + ' 班 ' + s + ' 號的查詢冷卻' };
}

function parseOptionalNumber(val) {
  if (val === '' || val === null || val === undefined) return null;
  var s = String(val).trim();
  if (!s) return null;
  var n = Number(s);
  return isNaN(n) ? null : n;
}

function round1(x) {
  return Math.round(x * 10) / 10;
}

function loadGradesMap() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(GRADES_CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (_) {}
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(GRADES_SHEET);
  var map = {};
  if (!sheet || sheet.getLastRow() < 2) {
    return map;
  }

  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 10).getValues();
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    var cls = String(r[0] === undefined || r[0] === null ? '' : r[0]).trim();
    var seatNum = parseInt(String(r[1] === undefined || r[1] === null ? '' : r[1]).trim(), 10);
    var sid = String(r[2] === undefined || r[2] === null ? '' : r[2]).trim();
    if (!cls || isNaN(seatNum) || !sid) continue;

    var ps = parseOptionalNumber(r[4]);
    var e1 = parseOptionalNumber(r[5]);
    var e2 = parseOptionalNumber(r[6]);
    var ch = parseOptionalNumber(r[7]);
    var ns = parseOptionalNumber(r[8]);
    var t = parseOptionalNumber(r[9]);

    var psVal = ps === null ? 0 : ps;
    var chVal = ch === null ? 0 : ch;
    var nsVal = ns === null ? 0 : ns;
    if (t === null) {
      var e1Calc = e1 === null ? 0 : e1;
      var e2Calc = e2 === null ? 0 : e2;
      t = round1(e1Calc * 0.2 + e2Calc * 0.2 + (chVal + nsVal) * 0.3 + psVal * 0.3);
    }

    var key = cls + '|' + String(seatNum);
    map[key] = {
      sid: sid,
      n: String(r[3] || '').trim(),
      c: cls,
      s: seatNum,
      ps: psVal,
      e1: e1,
      e2: e2,
      ch: chVal,
      ns: nsVal,
      t: t
    };
  }

  try {
    cache.put(GRADES_CACHE_KEY, JSON.stringify(map), GRADES_CACHE_TTL);
  } catch (_) {}
  return map;
}

function readLockState(cache, key, now) {
  var raw = cache.get(key);
  if (!raw) return { fails: 0, until: 0 };
  try {
    var st = JSON.parse(raw);
    if (!st || typeof st.fails !== 'number' || typeof st.until !== 'number') {
      return { fails: 0, until: 0 };
    }
    if (st.until > 0 && now >= st.until) {
      cache.remove(key);
      return { fails: 0, until: 0 };
    }
    return st;
  } catch (_) {
    return { fails: 0, until: 0 };
  }
}

function saveLockState(cache, key, st) {
  if (st.fails <= 0 && st.until <= 0) {
    cache.remove(key);
    return;
  }
  cache.put(key, JSON.stringify(st), COOLDOWN_SEC + 60);
}

function checkGlobalFlood(cache, now) {
  var raw = cache.get('g:fails');
  if (!raw) return { count: 0, until: 0 };
  try {
    var st = JSON.parse(raw);
    if (st && st.until > now) return st;
  } catch (_) {}
  return { count: 0, until: 0 };
}

function recordGlobalFail(cache, now) {
  var st = checkGlobalFlood(cache, now);
  if (st.until <= now) {
    st = { count: 1, until: now + GLOBAL_WINDOW_SEC * 1000 };
  } else {
    st.count += 1;
  }
  cache.put('g:fails', JSON.stringify(st), GLOBAL_WINDOW_SEC + 10);
  return st;
}

function appendLog(cls, seat, result, clientId) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var logs = ss.getSheetByName(LOGS_SHEET);
    if (!logs) return;
    var ts = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');
    logs.appendRow([
      safeCell(ts),
      safeCell(cls),
      safeCell(seat),
      safeCell(result),
      safeCell(clientId)
    ]);
  } catch (_) {}
}

function doGet() {
  return jsonOut({
    ok: true,
    service: 'smhs-physics-grades',
    note: 'Please use POST to query grades.'
  });
}

function doPost(e) {
  var payload;
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut({ ok: false, error: 'invalid_request', message: '請填寫查詢資料。' });
    }
    payload = JSON.parse(e.postData.contents);
  } catch (_) {
    return jsonOut({ ok: false, error: 'invalid_json', message: '請求格式錯誤。' });
  }

  var cls = String(payload.cls || '').trim();
  var seatNum = parseInt(String(payload.seat || '').trim(), 10);
  var sid = String(payload.sid || '').trim();
  var rawClient = String(payload.clientId || '').trim();
  var clientId = /^[A-Za-z0-9_-]{8,64}$/.test(rawClient) ? rawClient : 'anon';

  if (!/^\d{3,4}$/.test(cls) || isNaN(seatNum) || seatNum < 1 || seatNum > 99 || !/^\d{7}$/.test(sid)) {
    return jsonOut({
      ok: false,
      error: 'invalid_input',
      message: '請選班級，並輸入座號與 7 位數學號。'
    });
  }

  var seat = String(seatNum);
  var targetKey = 't:' + cls + '|' + seat;
  var clientKey = 'c:' + clientId;
  var lock = LockService.getScriptLock();

  if (!lock.tryLock(5000)) {
    return jsonOut({
      ok: false,
      error: 'busy',
      message: '目前查詢人數較多，請稍後幾秒再試。'
    });
  }

  try {
    var cache = CacheService.getScriptCache();
    var now = Date.now();

    // 1. 全域異常限流檢查
    var gSt = checkGlobalFlood(cache, now);
    if (gSt.count >= GLOBAL_MAX_FAILS && gSt.until > now) {
      var gLeft = Math.max(1, Math.ceil((gSt.until - now) / 1000));
      appendLog(cls, seat, 'locked_global', clientId);
      return jsonOut({
        ok: false,
        locked: true,
        retryAfterSec: gLeft,
        message: '系統目前保護冷卻中，請稍後再試。'
      });
    }

    // 2. 裝置與目標（班級＋座號）雙層冷卻檢查
    var tSt = readLockState(cache, targetKey, now);
    var cSt = readLockState(cache, clientKey, now);
    var lockedUntil = Math.max(tSt.until, cSt.until);
    if (lockedUntil > now) {
      var leftSec = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
      appendLog(cls, seat, tSt.until >= cSt.until ? 'locked_target' : 'locked_client', clientId);
      return jsonOut({
        ok: false,
        locked: true,
        retryAfterSec: leftSec,
        remainingTries: 0,
        message: '連續輸入錯誤達 ' + MAX_FAIL + ' 次，查詢已冷卻，請稍後再試。'
      });
    }

    // 3. 比對成績表
    var gradesMap = loadGradesMap();
    var rec = gradesMap[cls + '|' + seat];
    if (rec && safeEqual(rec.sid, sid)) {
      saveLockState(cache, targetKey, { fails: 0, until: 0 });
      saveLockState(cache, clientKey, { fails: 0, until: 0 });
      appendLog(cls, seat, 'ok', clientId);
      return jsonOut({
        ok: true,
        record: {
          n: rec.n,
          c: rec.c,
          s: rec.s,
          ps: rec.ps,
          e1: rec.e1,
          e2: rec.e2,
          ch: rec.ch,
          ns: rec.ns,
          t: rec.t
        }
      });
    }

    // 4. 查詢失敗：累加錯誤次數，達 3 次鎖定 15 分鐘
    tSt.fails += 1;
    cSt.fails += 1;
    recordGlobalFail(cache, now);

    var triggeredLock = false;
    if (tSt.fails >= MAX_FAIL) {
      tSt.until = now + COOLDOWN_SEC * 1000;
      triggeredLock = true;
    }
    if (cSt.fails >= MAX_FAIL) {
      cSt.until = now + COOLDOWN_SEC * 1000;
      triggeredLock = true;
    }
    saveLockState(cache, targetKey, tSt);
    saveLockState(cache, clientKey, cSt);
    appendLog(cls, seat, triggeredLock ? 'fail_locked' : 'fail', clientId);

    if (triggeredLock) {
      return jsonOut({
        ok: false,
        locked: true,
        retryAfterSec: COOLDOWN_SEC,
        remainingTries: 0,
        message: '連續輸入錯誤達 ' + MAX_FAIL + ' 次，查詢已暫停冷卻 15 分鐘。'
      });
    }

    var remainingTries = Math.max(0, Math.min(MAX_FAIL - tSt.fails, MAX_FAIL - cSt.fails));
    return jsonOut({
      ok: false,
      locked: false,
      remainingTries: remainingTries,
      message: '查無資料：請確認班級、座號與學號是否正確（還可嘗試 ' + remainingTries + ' 次，連錯 ' + MAX_FAIL + ' 次將冷卻 15 分鐘）。'
    });
  } finally {
    lock.releaseLock();
  }
}
