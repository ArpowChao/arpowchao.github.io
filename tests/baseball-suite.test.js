'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../apps/baseball/aero.js');
const P = require('../apps/pitch-spin/pitch.js');
const B = require('../apps/barrel-angle/barrel-physics.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '../apps', f), 'utf8');

test('pitching and batting share one ball, one lift curve and one air', () => {
  assert.equal(P.BALL, A.BALL);
  assert.equal(B.BALL, A.BALL);
  for (const S of [0.05, 0.1, 0.2, 0.3]) assert.equal(P.liftCoefficient(S), B.liftCoefficient(S, 1));
  assert.ok(Math.abs(A.airDensity(0) - 1.225) < 1e-9);
  assert.ok(Math.abs(A.airDensity(A.COORS_M) / A.airDensity(0) - 0.855) < 0.005, 'Coors air is about 14% thinner');
});

test('thin air: a fastball sinks a little more, a fly ball carries farther', () => {
  const shot = (rho) => P.simulate({ ...P.PRESETS.fourSeam, rho, aimMode: 'manual', elevationDeg: -1.2, azimuthDeg: 0 }).plate[2];
  const drop = shot(A.RHO_20C) - shot(A.airDensity(A.COORS_M, A.RHO_20C));
  assert.ok(drop > 0.03 && drop < 0.08, `extra drop ${drop}`);
  const far = B.simulateBattedBall({ altitudeM: A.COORS_M }).carryM - B.simulateBattedBall({}).carryM;
  assert.ok(far > 4 && far < 9, `extra carry ${far}`);
});

test('every baseball page loads the shared physics first and links to the others', () => {
  for (const [file, physics] of [['pitch-spin/index.html', 'pitch.js'], ['pitch-spin/vpython.html', 'pitch.js'], ['barrel-angle/index.html', 'barrel-physics.js'], ['baseball-lab/index.html', 'pitch.js'], ['baseball/index.html', 'pitch.js']]) {
    const html = read(file), aero = html.indexOf('aero.js');
    assert.ok(aero > 0 && aero < html.indexOf(physics), `${file}: aero.js must come before ${physics}`);
  }
  for (const page of ['baseball', 'baseball-cfd', 'pitch-spin', 'barrel-angle']) {
    const nav = read(`${page}/index.html`).match(/<nav class="bb-nav"[\s\S]*?<\/nav>/)[0];
    assert.equal((nav.match(/<a /g) || []).length, 4, page);
    assert.equal((nav.match(/aria-current="page"/g) || []).length, 1, page);
  }
  assert.doesNotMatch(read('baseball-lab/index.html'), /cdn\.jsdelivr/, 'the lab must open without outside scripts');
});
