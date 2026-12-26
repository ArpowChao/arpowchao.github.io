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
  for (const [file, physics] of [['pitch-spin/index.html', 'pitch.js'], ['pitch-spin/vpython.html', 'pitch.js'], ['barrel-angle/index.html', 'barrel-physics.js'], ['baseball-lab/lab.html', 'pitch.js'], ['baseball/index.html', 'pitch.js']]) {
    const html = read(file), aero = html.indexOf('aero.js');
    assert.ok(aero > 0 && aero < html.indexOf(physics), `${file}: aero.js must come before ${physics}`);
  }
  for (const page of ['baseball', 'baseball-lab', 'pitch-spin', 'barrel-angle']) {
    const nav = read(`${page}/index.html`).match(/<nav class="bb-nav"[\s\S]*?<\/nav>/)[0];
    assert.equal((nav.match(/<a /g) || []).length, 4, page);
    assert.equal((nav.match(/aria-current="page"/g) || []).length, 1, page);
  }
  assert.doesNotMatch(read('baseball-lab/lab.html'), /cdn\.jsdelivr/, 'the lab must open without outside scripts');
});

test('the airflow page has its clips, and the old address still leads there', () => {
  const html = read('baseball-lab/index.html'), js = read('baseball-lab/air.js');
  for (const name of ['none', 'pitch', 'fast']) {
    for (const ext of ['mp4', 'jpg']) assert.ok(fs.statSync(path.join(__dirname, `../apps/baseball-lab/smoke/${name}.${ext}`)).size > 1000, `${name}.${ext}`);
  }
  for (const id of js.matchAll(/\$\('([a-z-]+)'\)/g)) assert.ok(html.includes(`id="${id[1]}"`), `missing #${id[1]}`);
  assert.match(html, /href="lab\.html"/);
  assert.match(read('baseball-cfd/index.html'), /url=\.\.\/baseball-lab\/index\.html/);
});

test('precomputed 3D airflow pushes each pitch the way its spin says', () => {
  const load = (id) => JSON.parse(read(`baseball-lab/cfd-presets/${id}.json`));
  const list = load('index');
  for (const id of [...Object.keys(P.PRESETS), 'smooth', 'spin_none', 'spin_slow', 'spin_mid', 'spin_fast']) {
    const snap = load(id), [, wy, wz] = snap.omegaUnit, { CD, CY, CZ } = snap.forces;
    assert.deepEqual(list.find((b) => b.id === id), snap.params, `${id} in the list`);
    assert.equal(snap.source, 'precomputed', id);
    assert.equal(snap.planes.length, 6, id);
    assert.ok(CD > 0.3 && CD < 0.7, `${id} drag ${CD}`);
    if (snap.params.rpm === 0) { assert.equal(Math.hypot(CY, CZ), 0); continue; }
    // Magnus direction for a ball flying toward -x is (0, -wz, wy).
    assert.ok((-wz * CY + wy * CZ) / Math.hypot(wy, wz) > 0.005, `${id} is pushed the wrong way`);
  }
});

test('the 3D lab opens from the side with the ball flying left, as in the video', () => {
  const html = read('baseball-lab/lab.html');
  assert.match(html, /setCameraPreset\('side'\);/);
  assert.match(html, /kind === 'side'\) \{ sph\.theta = 0;/);
  assert.doesNotMatch(html, /三壘側看/);
});

test('the GPU server averages the flow and the page says which kind it shows', () => {
  const server = fs.readFileSync(path.join(__dirname, '../tools/baseball-gpu-cfd/web_ui.py'), 'utf8');
  assert.match(server, /"steps": 8000\}/);
  assert.match(server, /min\(SITE_GRID\["steps"\]/, 'the limit must not cut the site run short');
  assert.match(server, /fast\.mean_velocity_field\(\) if step == steps/);
  assert.match(read('baseball-lab/lab.html'), /snap\.averagedSteps > 0/);
});

test('the 3D lab keeps airflow and ball path apart and has a control for every id it uses', () => {
  const html = read('baseball-lab/lab.html');
  assert.match(html, /<body data-mode="cfd">/);
  assert.match(html, /body\[data-mode="cfd"\] \.only-path, body\[data-mode="field"\] \.only-flow \{ display: none/);
  for (const [, id] of html.matchAll(/\$\('([A-Za-z]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), `#${id} is missing`);
});

test('the ball-path view throws each pitch at its usual release angle, not at the middle of the zone', () => {
  const html = read('baseball-lab/lab.html');
  assert.match(html, /aimMode: 'real'/);
  assert.doesNotMatch(html, /value="target"|throwPair/);
  for (const [pitchType, q] of Object.entries(P.PRESETS)) {
    const { plate } = P.simulate({ ...q, pitchType, release: P.armAngleToRelease(40, 'R'), aimMode: 'real' });
    assert.ok(Math.abs(plate[0]) < 0.45 && plate[2] > 0.4 && plate[2] < 1.15, `${pitchType} crosses near the zone: ${plate}`);
  }
  assert.doesNotMatch(html, /data-guess|nospin|pitchlab|state\.measured/i);
});

test('the lab offers every league-average pitch, sets the grip itself and compares two pitches', () => {
  const html = read('baseball-lab/lab.html');
  for (const key of Object.keys(P.PRESETS)) {
    assert.ok(html.includes(`data-pitch="${key}"`), `button for ${key}`);
    assert.ok(html.includes(`<option value="${key}">`), `${key} as the second ball`);
  }
  for (const [, pair] of html.matchAll(/data-pair="([^"$]+)"/g)) for (const key of pair.split(',')) assert.ok(P.PRESETS[key], pair);
  assert.doesNotMatch(html, /id="grip"/, 'the pitch decides the grip');
  assert.equal((html.match(/addImpactMarker\(/g) || []).length, 3, 'both balls get a landing mark');
});

test('only the detailed version reaches the GPU', () => {
  const html = read('baseball-lab/lab.html');
  assert.equal((html.match(/api\/start/g) || []).length, 1);
  assert.ok(html.indexOf("$('localGpuBtn').addEventListener('click'") < html.indexOf('/api/start'));
});

test('the pitcher model is complete and every point follows a bone', () => {
  const b = fs.readFileSync(path.join(__dirname, '../apps/baseball-lab/pitcher.bin'));
  const n = b.readUInt32LE(0), head = JSON.parse(b.subarray(4, 4 + n).toString());
  const c = head.vertices, bones = 4 + n + c * 6 + (c % 2 ? 2 : 0), index = bones + c * 8;
  assert.equal(b.length, index + head.indices * 2);
  for (let i = 0; i < c; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) { sum += b[bones + c * 4 + i * 4 + k]; assert.ok(b[bones + i * 4 + k] < head.bones.length); }
    assert.equal(sum, 255);
  }
  for (let i = 0; i < head.indices; i++) assert.ok(b.readUInt16LE(index + i * 2) < c);
  assert.deepEqual(head.groups.map((g) => g[0]), ['jersey', 'under', 'pants', 'belt', 'socks', 'shoes', 'skin', 'hair', 'white', 'iris', 'cap', 'brim', 'glove']);
});
