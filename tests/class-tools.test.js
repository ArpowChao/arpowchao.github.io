// 班級工具頁會開別人給的 PDF 和 Excel，所以套件放在本站，而且不能低於已修補的版本。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const apps = path.join(__dirname, '..', 'apps'), lib = path.join(apps, 'lib'), html = fs.readFileSync(path.join(apps, 'stagebyChanMingJu.html'), 'utf8');
const atLeast = (v, min) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return true; };

test('PDF and Excel libraries come from this site', () => {
  assert.doesNotMatch(html, /https?:[^"'\s]*(xlsx|pdf\.js|pdf-lib|pdfjs)[^"'\s]*\.m?js/);
  for (const f of ['pdf-lib.min.js', 'xlsx.full.min.js', 'pdfjs/pdf.min.mjs', 'pdfjs/pdf.worker.min.mjs', 'pdfjs/wasm/openjpeg.wasm', 'pdfjs/wasm/jbig2.wasm', 'pdfjs/wasm/qcms_bg.wasm']) assert.ok(fs.existsSync(path.join(lib, f)), f);
});

test('the versions are past the known vulnerabilities', () => {
  assert.ok(atLeast(require(path.join(lib, 'xlsx.full.min.js')).version, '0.20.2'));
  const v = f => fs.readFileSync(path.join(lib, 'pdfjs', f), 'utf8').match(/pdfjsVersion = ([\d.]+)/)[1];
  assert.ok(atLeast(v('pdf.min.mjs'), '4.2.67')); assert.equal(v('pdf.min.mjs'), v('pdf.worker.min.mjs'));
});

test('Excel files are still read', () => {
  const X = require(path.join(lib, 'xlsx.full.min.js')), rows = [['姓名', '分數'], ['王小明', 85]], wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), '101班');
  for (const bookType of ['xlsx', 'biff8']) {
    const back = X.read(X.write(wb, { type: 'binary', bookType }), { type: 'binary' });
    assert.deepEqual(JSON.parse(JSON.stringify(X.utils.sheet_to_json(back.Sheets['101班'], { header: 1 }))), rows);
  }
});

test('the encrypt tool really encrypts', async () => {
  assert.match(html, /pdfDoc\.encrypt\(\{ userPassword: password/);
  const { PDFDocument } = require(path.join(lib, 'pdf-lib.min.js')), doc = await PDFDocument.create();
  doc.addPage(); const plain = await doc.save(), locked = await PDFDocument.load(plain);
  locked.encrypt({ userPassword: 'test1234', ownerPassword: 'test1234' }); const bytes = await locked.save();
  assert.match(Buffer.from(bytes).toString('latin1'), /\/Encrypt/);
  await assert.rejects(PDFDocument.load(bytes));
  assert.equal((await PDFDocument.load(bytes, { password: 'test1234' })).getPageCount(), 1);
});
