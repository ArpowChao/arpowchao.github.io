// 連結的 ?gas= 不能改掉學生資料的收件位置（內建網址優先；沒有內建時要先詢問，而且不儲存）。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const EVIL = 'https://script.google.com/macros/s/EVIL_123/exec', HOME = 'https://script.google.com/macros/s/HOME_123/exec', MINE = 'https://script.google.com/macros/s/MINE_123/exec';

function wall(name, { builtIn = '', link = '', stored = {}, answer = false }) {
  const src = read(`Action/${name}-mail/app.js`), fn = src.match(/\n  function resolveGasUrl\(\) \{[\s\S]*?\n  \}\n/)[0];
  const keys = [...src.matchAll(/(?:var|const) (LS_GAS_\w+) = '([^']+)'/g)].map(m => `var ${m[1]} = '${m[2]}';`).join('');
  const mem = new Map(Object.entries(stored)); let asked = 0;
  const localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  const ctx = { URLSearchParams, localStorage, CFG: { gasUrl: builtIn }, window: { location: { search: link ? '?gas=' + encodeURIComponent(link) : '' }, confirm: () => { asked++; return answer; } },
    safeStorageGet: (k, d) => localStorage.getItem(k) ?? d, safeStorageSet: localStorage.setItem, safeStorageRemove: localStorage.removeItem };
  return { url: vm.runInNewContext(`${keys}${fn};resolveGasUrl()`, ctx), asked, saved: [...mem.values()] };
}
const OLD = { christmas: 'xmas_mail_gas_url_v1', seagull: 'seagull_gas_url_v1', lantern: 'lantern_wish_gas_url_v1' };

for (const name of Object.keys(OLD)) test(`${name}: a link cannot redirect messages`, () => {
  assert.deepEqual(wall(name, { builtIn: HOME, link: EVIL, answer: true }), { url: HOME, asked: 0, saved: [] });
  assert.deepEqual(wall(name, { builtIn: HOME, stored: { [OLD[name]]: EVIL } }), { url: HOME, asked: 0, saved: [] });
  assert.equal(wall(name, { builtIn: HOME, link: EVIL, stored: { [OLD[name].replace('v1', 'v2')]: MINE } }).url, MINE);
  assert.deepEqual(wall(name, { link: EVIL }), { url: '', asked: 1, saved: [] });
  assert.deepEqual(wall(name, { link: MINE, answer: true }), { url: MINE, asked: 1, saved: [] });
  for (const bad of ['https://evil.example/exec', 'https://script.google.com.evil.example/macros/s/a/exec', 'javascript:alert(1)'])
    assert.deepEqual(wall(name, { link: bad, answer: true }), { url: '', asked: 0, saved: [] });
});

test('pages with a built-in address never read ?gas= or put it in links', () => {
  for (const f of ['apps/binary-speed-challenge.html', 'apps/doppler/submit.js', 'apps/doppler/gate.js']) assert.doesNotMatch(read(f), /get\(['"]gas['"]\)|\?gas=\$|'\?gas='/, f);
  assert.match(read('apps/doppler/gas-config.js'), /script\.google\.com\/macros\/s\/[\w-]+\/exec/);
  const key = read('apps/doppler/submit.js').match(/KEY_URL = '([^']+)'/)[1];
  assert.notEqual(key, 'doppler-gas-url'); assert.ok(read('apps/doppler/gate.js').includes(`read('${key}'`));
});
