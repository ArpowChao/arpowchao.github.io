const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const apps = path.join(__dirname, '..', 'apps');
const pages = ['Uncertainty.html', 'alpha.html', 'center-of-mass.html', 'data_analysis_lab.html', 'movable_pulley.html',
  'random_sampler.html', 'phy-olympic-wall-bar-move.html', 'whiteboard.html', 'barrel-angle/index.html', 'newton-cannon/index.html',
  'physics-review/index.html', 'friction-simulation/index.html', 'tidal-bulge/index.html'];

for (const page of pages) {
  test(`${page} loads its programs from this site`, () => {
    const file = path.join(apps, page);
    const html = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /(jsdelivr|cdnjs|unpkg|cdn\.tailwindcss|glowscript\.org\/(lib|package)|aistudiocdn)/);
    for (const [, url] of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="((?!https?:|\/|#|data:)[^"?]+)/g)) {
      assert.ok(fs.existsSync(path.resolve(path.dirname(file), url)), `${page} → ${url}`);
    }
  });
}

test('friction-simulation source, which every deployment rebuilds, uses no outside programs', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '_source', 'friction-simulation', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /https?:\/\//);
});
