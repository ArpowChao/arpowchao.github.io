/**
 * 4-Bit 十進位轉二進位計算速度挑戰 — 四校即時排名 GAS 後端
 * 支援學校：萬芳高中、竹崎高中、竹北實中、三民高中
 * =====================================================================
 * 部署步驟：
 * 1. 建立一個新的 Google 試算表 →「擴充功能」→「Apps Script」
 * 2. 將本檔案全部程式碼貼入 Code.gs 並儲存
 * 3. 上方函式選單選擇 setupSheets → 點擊「執行」（完成授權並自動建表）
 * 4. 右上角「部署」→「新增部署」→ 類型選「網頁應用程式」
 *    - 執行身分：我（你的 Google 帳號）
 *    - 誰可以存取：所有人（Anyone）
 * 5. 複製產生的 /exec 網址，貼進網頁右上角「☁️ GAS 連線設定」或直接填入
 *    apps/binary-speed-challenge.html 中的 DEFAULT_GAS_URL 即可上線！
 *
 * 之後更新程式：貼上新版並儲存 →「部署」→「管理部署作業」→ 鉛筆 → 版本選「新版本」→「部署」。
 * 不要選「新增部署」，那會產生新網址，網頁就連不到了。
 * =====================================================================
 */

var SPREADSHEET_ID = '1q_Uy8qyFFdzk0k1eqYIAJdwk71z7KT2NTKEhFRxPyRw';
var SCHOOLS = ['萬芳高中', '竹崎高中', '竹北實中', '三民高中'];
var CACHE_KEY = 'binary_4bit_stats_v1';
var CACHE_TTL_SEC = 10;

function getTargetSpreadsheet() {
  if (SPREADSHEET_ID) {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function sanitizeText(str, maxLen) {
  var clean = String(str || '').replace(/[\r\n\t]+/g, ' ').trim();
  if (clean.length > maxLen) clean = clean.slice(0, maxLen);
  return clean;
}

// 姓名開頭的 = + - @ 會被試算表當成公式，先去掉
function cleanName(name) {
  return sanitizeText(String(name || '').replace(/^[\s'=+\-@＝＋－＠]+/, ''), 20);
}

function normalizeSchool(school) {
  var s = sanitizeText(school, 20);
  if (SCHOOLS.indexOf(s) !== -1) return s;
  return SCHOOLS[0];
}

function makePlayerKey(school, name) {
  return school + '::' + String(name || '').trim().toLowerCase();
}

function computeScore(timeMs) {
  var sec = Math.max(0.5, Number(timeMs) / 1000);
  return Math.max(100, Math.round(15000 / (15 + sec)));
}

/**
 * 首次使用請手動執行一次此函式，建立 Attempts 與 Leaderboard 工作表
 */
function setupSheets() {
  var ss = getTargetSpreadsheet();

  var attemptsSheet = ss.getSheetByName('Attempts');
  if (!attemptsSheet) {
    attemptsSheet = ss.insertSheet('Attempts');
  }
  if (attemptsSheet.getLastRow() === 0) {
    attemptsSheet.appendRow([
      'attemptId',
      'timestamp',
      'school',
      'playerName',
      'attemptNo',
      'score',
      'timeMs',
      'avgMs',
      'assistUsed'
    ]);
    attemptsSheet.getRange(1, 1, 1, 9)
      .setFontWeight('bold')
      .setBackground('#0b1622')
      .setFontColor('#2ee6c5');
    attemptsSheet.setFrozenRows(1);
  }

  var lbSheet = ss.getSheetByName('Leaderboard');
  if (!lbSheet) {
    lbSheet = ss.insertSheet('Leaderboard');
  }
  if (lbSheet.getLastRow() === 0) {
    lbSheet.appendRow([
      'rank',
      'school',
      'playerName',
      'bestScore',
      'bestAttemptNo',
      'totalAttempts',
      'bestTimeMs',
      'bestAvgMs',
      'updatedAt'
    ]);
    lbSheet.getRange(1, 1, 1, 9)
      .setFontWeight('bold')
      .setBackground('#112233')
      .setFontColor('#d99b43');
    lbSheet.setFrozenRows(1);
  }

  return { ok: true, message: 'Attempts 與 Leaderboard 工作表已就緒' };
}

/**
 * 讀取 Attempts 工作表並彙算：
 * - players：每位玩家的最高分、第幾次取得最高分、總挑戰次數、歷次明細
 * - schoolStats：四校即時統計排名
 */
function aggregateAll(ss) {
  var sheet = ss.getSheetByName('Attempts');
  var playerMap = {};

  if (sheet && sheet.getLastRow() >= 2) {
    var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 9).getValues();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var school = normalizeSchool(r[2]);
      var name = cleanName(r[3]);
      if (!name) continue;

      var attemptNo = Number(r[4]) || 1;
      var score = Number(r[5]) || 0;
      var timeMs = Number(r[6]) || 0;
      var avgMs = Number(r[7]) || (timeMs / 10);
      var timestamp = r[1] instanceof Date ? r[1].toISOString() : String(r[1] || '');
      var assistUsed = String(r[8]).toLowerCase() === 'true' || r[8] === true;

      var key = makePlayerKey(school, name);
      if (!playerMap[key]) {
        playerMap[key] = {
          key: key,
          school: school,
          playerName: name,
          bestScore: -1,
          bestTimeMs: Infinity,
          bestAvgMs: Infinity,
          bestAttemptNo: 1,
          totalAttempts: 0,
          updatedAt: timestamp,
          history: []
        };
      }

      var p = playerMap[key];
      p.totalAttempts += 1;
      p.updatedAt = timestamp;
      p.history.push({
        attemptNo: attemptNo,
        score: score,
        timeMs: timeMs,
        assistUsed: assistUsed,
        timestamp: timestamp
      });

      // 比較最高分（同分則比較最短時間，仍相同保留較早締造的次數）
      if (score > p.bestScore || (score === p.bestScore && timeMs < p.bestTimeMs)) {
        p.bestScore = score;
        p.bestTimeMs = timeMs;
        p.bestAvgMs = avgMs;
        p.bestAttemptNo = attemptNo;
      }
    }
  }

  // 轉成排序後的個人榜
  var players = Object.keys(playerMap).map(function (k) { return playerMap[k]; });
  players.sort(function (a, b) {
    if (b.bestScore !== a.bestScore) return b.bestScore - a.bestScore;
    if (a.bestTimeMs !== b.bestTimeMs) return a.bestTimeMs - b.bestTimeMs;
    return a.bestAttemptNo - b.bestAttemptNo;
  });

  // 賦予全體名次
  for (var idx = 0; idx < players.length; idx++) {
    players[idx].rank = idx + 1;
  }

  // 統計四校即時戰況
  var schoolMap = {};
  for (var s = 0; s < SCHOOLS.length; s++) {
    schoolMap[SCHOOLS[s]] = {
      school: SCHOOLS[s],
      playerCount: 0,
      totalAttempts: 0,
      sumBestScore: 0,
      avgBestScore: 0,
      topScore: 0,
      topPlayer: '',
      topAttemptNo: 0
    };
  }

  for (var j = 0; j < players.length; j++) {
    var pl = players[j];
    var st = schoolMap[pl.school];
    if (!st) continue;
    st.playerCount += 1;
    st.totalAttempts += pl.totalAttempts;
    st.sumBestScore += pl.bestScore;
    if (pl.bestScore > st.topScore) {
      st.topScore = pl.bestScore;
      st.topPlayer = pl.playerName;
      st.topAttemptNo = pl.bestAttemptNo;
    }
  }

  var schoolStats = SCHOOLS.map(function (name) {
    var st = schoolMap[name];
    st.avgBestScore = st.playerCount > 0 ? Math.round(st.sumBestScore / st.playerCount) : 0;
    return st;
  });

  schoolStats.sort(function (a, b) {
    if (b.avgBestScore !== a.avgBestScore) return b.avgBestScore - a.avgBestScore;
    if (b.topScore !== a.topScore) return b.topScore - a.topScore;
    return b.playerCount - a.playerCount;
  });

  for (var sr = 0; sr < schoolStats.length; sr++) {
    schoolStats[sr].rank = sr + 1;
  }

  return {
    updatedAt: new Date().toISOString(),
    totalPlayers: players.length,
    totalAttempts: players.reduce(function (acc, item) { return acc + item.totalAttempts; }, 0),
    players: players,
    schoolStats: schoolStats
  };
}

/**
 * 同步寫回 Leaderboard 工作表，方便老師直接在試算表觀看即時排行
 */
function syncLeaderboardSheet(ss, players) {
  var lbSheet = ss.getSheetByName('Leaderboard');
  if (!lbSheet) return;

  var lastRow = lbSheet.getLastRow();
  if (lastRow > 1) {
    lbSheet.getRange(2, 1, lastRow - 1, 9).clearContent();
  }
  if (players.length === 0) return;

  var rows = players.map(function (p) {
    return [
      p.rank,
      p.school,
      p.playerName,
      p.bestScore,
      p.bestAttemptNo,
      p.totalAttempts,
      p.bestTimeMs,
      Math.round(p.bestAvgMs),
      p.updatedAt
    ];
  });
  lbSheet.getRange(2, 3, rows.length, 1).setNumberFormat('@');
  lbSheet.getRange(2, 1, rows.length, 9).setValues(rows);
}

function getCachedSummary(ss) {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (e) {}
  }
  var summary = aggregateAll(ss);
  try {
    cache.put(CACHE_KEY, JSON.stringify(summary), CACHE_TTL_SEC);
  } catch (e) {}
  return summary;
}

/**
 * GET：取得即時排行榜、四校統計，以及（可選）指定玩家的個人紀錄
 * 參數：?school=萬芳高中&name=王小明
 */
function doGet(e) {
  var ss = getTargetSpreadsheet();
  var summary = getCachedSummary(ss);

  var qSchool = e && e.parameter && e.parameter.school ? normalizeSchool(e.parameter.school) : '';
  var qName = e && e.parameter && e.parameter.name ? cleanName(e.parameter.name) : '';

  var me = null;
  if (qSchool && qName) {
    var targetKey = makePlayerKey(qSchool, qName);
    for (var i = 0; i < summary.players.length; i++) {
      if (summary.players[i].key === targetKey) {
        me = summary.players[i];
        break;
      }
    }
  }

  // 精簡排行榜欄位回傳（不含所有人完整 history 以節省流量）
  var leaderboard = summary.players.map(function (p) {
    return {
      rank: p.rank,
      school: p.school,
      playerName: p.playerName,
      bestScore: p.bestScore,
      bestAttemptNo: p.bestAttemptNo,
      totalAttempts: p.totalAttempts,
      bestTimeMs: p.bestTimeMs,
      bestAvgMs: p.bestAvgMs
    };
  });

  return jsonOut({
    ok: true,
    updatedAt: summary.updatedAt,
    schools: SCHOOLS,
    totalPlayers: summary.totalPlayers,
    totalAttempts: summary.totalAttempts,
    schoolStats: summary.schoolStats,
    leaderboard: leaderboard,
    me: me
  });
}

/**
 * POST：寫入單次 10 題挑戰成績，並回傳即時更新後的個人紀錄與排行榜
 * Body JSON: { school, playerName, timeMs, avgMs, assistUsed }
 */
function doPost(e) {
  var body = {};
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '';
    body = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return jsonOut({ ok: false, error: 'JSON 格式錯誤' });
  }

  var school = normalizeSchool(body.school);
  var playerName = cleanName(body.playerName);
  var timeMs = Math.round(Number(body.timeMs) || 0);
  var avgMs = Math.round(Number(body.avgMs) || (timeMs / 10));
  var assistUsed = Boolean(body.assistUsed);

  if (!playerName) {
    return jsonOut({ ok: false, error: '請輸入姓名或暱稱' });
  }
  // 10 題顯式輸入共 40 鍵，低於 2.5 秒視為異常／偽造封包直接拒絕
  if (timeMs < 2500 || timeMs > 3600000) {
    return jsonOut({ ok: false, error: '計時數值異常（低於合理完成下限 2.50 秒）' });
  }

  var score = computeScore(timeMs);

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (err) {
    return jsonOut({ ok: false, error: '系統忙碌中，請稍後再試' });
  }

  try {
    var ss = getTargetSpreadsheet();
    var sheet = ss.getSheetByName('Attempts');
    if (!sheet) {
      setupSheets();
      sheet = ss.getSheetByName('Attempts');
    }

    // 計算同一位玩家目前是第幾次挑戰
    var targetKey = makePlayerKey(school, playerName);
    var existingCount = 0;
    if (sheet.getLastRow() >= 2) {
      var cols = sheet.getRange(2, 3, sheet.getLastRow() - 1, 2).getValues();
      for (var i = 0; i < cols.length; i++) {
        var rowSchool = normalizeSchool(cols[i][0]);
        var rowName = cleanName(cols[i][1]);
        if (makePlayerKey(rowSchool, rowName) === targetKey) {
          existingCount += 1;
        }
      }
    }

    var attemptNo = existingCount + 1;
    var attemptId = 'att-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
    var nowIso = new Date().toISOString();

    // 姓名欄固定為純文字，不會變成公式、日期或數字
    sheet.getRange('D2:D').setNumberFormat('@');
    sheet.appendRow([
      attemptId,
      nowIso,
      school,
      playerName,
      attemptNo,
      score,
      timeMs,
      avgMs,
      assistUsed
    ]);

    // 重新彙算並同步 Leaderboard 工作表與快取
    var summary = aggregateAll(ss);
    syncLeaderboardSheet(ss, summary.players);

    var cache = CacheService.getScriptCache();
    try {
      cache.put(CACHE_KEY, JSON.stringify(summary), CACHE_TTL_SEC);
    } catch (err) {}

    var me = null;
    for (var k = 0; k < summary.players.length; k++) {
      if (summary.players[k].key === targetKey) {
        me = summary.players[k];
        break;
      }
    }

    var leaderboard = summary.players.map(function (p) {
      return {
        rank: p.rank,
        school: p.school,
        playerName: p.playerName,
        bestScore: p.bestScore,
        bestAttemptNo: p.bestAttemptNo,
        totalAttempts: p.totalAttempts,
        bestTimeMs: p.bestTimeMs,
        bestAvgMs: p.bestAvgMs
      };
    });

    return jsonOut({
      ok: true,
      attempt: {
        attemptId: attemptId,
        school: school,
        playerName: playerName,
        attemptNo: attemptNo,
        score: score,
        timeMs: timeMs,
        avgMs: avgMs,
        assistUsed: assistUsed,
        isNewBest: me ? (me.bestAttemptNo === attemptNo) : true
      },
      me: me,
      updatedAt: summary.updatedAt,
      totalPlayers: summary.totalPlayers,
      totalAttempts: summary.totalAttempts,
      schoolStats: summary.schoolStats,
      leaderboard: leaderboard
    });
  } finally {
    lock.releaseLock();
  }
}
