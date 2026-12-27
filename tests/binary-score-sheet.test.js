// 姓名不能在老師的成績試算表裡變成公式。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'apps', 'binary-speed-challenge-gas.gs'), 'utf8');

function server() {
  const log = [], sheet = name => {
    const rows = [Array(9).fill('head')];
    return { rows, getLastRow: () => rows.length, appendRow: r => { log.push(['append', name]); rows.push(r); },
      getRange: (a, b, n = 1, w = 1) => typeof a === 'string' ? { setNumberFormat: f => log.push(['format', name, a, f]) } : {
        getValues: () => rows.slice(a - 1, a - 1 + n).map(r => r.slice(b - 1, b - 1 + w)), clearContent: () => { rows.length = 1; },
        setNumberFormat: f => log.push(['format', name, b, f]), setValues: v => { log.push(['set', name]); v.forEach((r, i) => { rows[a - 1 + i] = r; }); } } };
  };
  const sheets = { Attempts: sheet('Attempts'), Leaderboard: sheet('Leaderboard') }, cache = { get: () => null, put() {} };
  const ctx = { SpreadsheetApp: { openById: () => ({ getSheetByName: n => sheets[n] }) }, CacheService: { getScriptCache: () => cache }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) } };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const post = (playerName, timeMs = 20000) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ school: '三民高中', playerName, timeMs }) } }));
  const get = name => JSON.parse(ctx.doGet({ parameter: { school: '三民高中', name } }));
  return { post, get, sheets, log };
}

test('a name can never start a formula', () => {
  const s = server();
  for (const [typed, stored] of [['=1+1', '1+1'], ['+A1', 'A1'], ['-2', '2'], ['@SUM(A1)', 'SUM(A1)'], [" '=HYPERLINK(1)", 'HYPERLINK(1)'], ['\t=\n=9', '9'], ['＝1', '1'], ['王小明', '王小明'], ['Amy-Lin', 'Amy-Lin']]) {
    assert.equal(s.post(typed).attempt.playerName, stored);
    assert.equal(s.sheets.Attempts.rows.at(-1)[3], stored);
  }
  for (const r of s.sheets.Leaderboard.rows.slice(1)) assert.doesNotMatch(String(r[2]), /^[=+\-@]/);
  assert.equal(s.post('==').ok, false);
});

test('name columns are set to plain text before anything is written', () => {
  const s = server(); s.post('007');
  const at = (...k) => s.log.findIndex(e => k.every((v, i) => e[i] === v));
  assert.ok(at('format', 'Attempts', 'D2:D', '@') >= 0 && at('format', 'Attempts', 'D2:D', '@') < at('append', 'Attempts'));
  assert.ok(at('format', 'Leaderboard', 3, '@') >= 0 && at('format', 'Leaderboard', 3, '@') < at('set', 'Leaderboard'));
});

test('attempts are still counted per player', () => {
  const s = server(); s.post('王小明', 30000); const second = s.post('王小明', 15000);
  assert.equal(second.attempt.attemptNo, 2); assert.equal(second.attempt.isNewBest, true);
  assert.equal(s.get('王小明').me.totalAttempts, 2); assert.equal(s.get('=王小明').me.playerName, '王小明');
});
