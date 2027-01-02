'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../apps/pitch-spin/pitch.js');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} != ${b} ±${tol}`);

test('lift coefficient follows Sawicki et al. (2003)', () => {
  assert.equal(P.liftCoefficient(0), 0);
  near(P.liftCoefficient(0.2), 1 / (2.32 + 2), 1e-12);
  assert.ok(P.liftCoefficient(0.4) > P.liftCoefficient(0.2));
});

test('a ball without spin follows the spin-free path; the aim hits the target', () => {
  const r = P.simulate({ speedKmh: 140, rpm: 0 });
  near(r.releaseMovementCm.x, 0, 1e-6); near(r.releaseMovementCm.z, 0, 1e-6);
  near(r.plate[0], 0, 1e-3); near(r.plate[2], 0.76, 1e-3);
  const r2 = P.simulate(P.PRESETS.curveball);
  near(r2.plate[0], 0, 1e-3, 'spinning pitch is aimed at the zone centre'); near(r2.plate[2], 0.76, 1e-3);
});

test('drag slows a fastball by a realistic ~8 %, flight time ~0.4 s', () => {
  const r = P.simulate({ speedKmh: 150, rpm: 0 });
  const ratio = r.plateSpeedKmh / 150;
  assert.ok(ratio > 0.88 && ratio < 0.94, `speed ratio ${ratio}`);
  assert.ok(r.flightTime > 0.38 && r.flightTime < 0.44);
});

test('clock tilt sets the Magnus direction (catcher view, x = 1B side)', () => {
  const up = P.simulate({ rpm: 2400, tilt: 12, efficiency: 1 }).releaseMovementCm;
  assert.ok(up.z > 30 && Math.abs(up.x) < 1.5, `12:00 backspin rises ${JSON.stringify(up)}`);
  const down = P.simulate({ rpm: 2400, tilt: 6, efficiency: 1 }).releaseMovementCm;
  assert.ok(down.z < -30, '6:00 topspin drops');
  const three = P.simulate({ rpm: 2400, tilt: 3, efficiency: 1 }).releaseMovementCm;
  assert.ok(three.x < -30 && Math.abs(three.z) < 3, '3:00 runs toward the pitcher\'s right = 3B side = catcher\'s left');
  const r = P.simulate({ rpm: 2400, tilt: 12, efficiency: 1 });
  const v = P.vec.unit(r.v0), w = P.vec.unit(r.omega);
  near(P.vec.dot(v, w), 0, 1e-9, 'full efficiency: spin axis ⟂ velocity');
});

test('gyro spin produces no Magnus force at release; efficiency scales the active spin', () => {
  const gyro = P.simulate({ rpm: 2500, tilt: 9, efficiency: 0 });
  near(gyro.magnusN, 0, 1e-9);
  // The axis stays fixed in space while gravity bends the path, so a little active spin appears late.
  const m = gyro.releaseMovementCm;
  assert.ok(Math.hypot(m.x, m.z) < 6, `pure gyro moves only slightly: ${JSON.stringify(m)}`);
  const full = P.simulate({ rpm: 2500, tilt: 9, efficiency: 1 }).releaseMovementCm;
  assert.ok(Math.hypot(full.x, full.z) > 8 * Math.hypot(m.x, m.z));
  const half = P.simulate({ rpm: 2500, tilt: 9, efficiency: 0.5 });
  near(half.activeSpinRpm, 1250, 1e-9);
  const v = P.vec.unit(half.v0), w = P.vec.unit(half.omega);
  near(Math.abs(P.vec.dot(v, w)), Math.sqrt(0.75), 1e-9, 'axis tilts toward the flight direction');
});

test('left-handed pitches mirror right-handed ones', () => {
  const R = P.simulate({ hand: 'R', rpm: 2300, tilt: 1, efficiency: 0.9 });
  const L = P.simulate({ hand: 'L', rpm: 2300, tilt: 11, efficiency: 0.9 });
  near(L.releaseMovementCm.x, -R.releaseMovementCm.x, 0.05);
  near(L.releaseMovementCm.z, R.releaseMovementCm.z, 0.05);
  assert.ok(R.config.release.x < 0 && L.config.release.x > 0);
});

test('presets land near approximate MLB average movement', () => {
  for (const [key, p] of Object.entries(P.PRESETS)) {
    const m = P.simulate(p).releaseMovementCm;
    const err = Math.hypot(m.x - p.observed[0], m.z - p.observed[1]);
    assert.ok(err < 10, `${key}: model (${m.x.toFixed(0)}, ${m.z.toFixed(0)}) vs (${p.observed})`);
  }
});

test('statcast40 measureBasis aligns measured calibration to 40-ft breakCm', () => {
  const r = P.simulate({
    hand: 'R', speedKmh: 92.8, rpm: 1299, tilt: 0.75, efficiency: Math.cos(38.7 * Math.PI / 180),
    measureBasis: 'statcast40', measured: { v: 29.7, h: 14.2 }
  });
  near(r.breakCm.z, 29.7, 0.2, '40-ft vertical break matches the measured v');
  near(-r.breakCm.x, 14.2, 0.2, '40-ft horizontal break matches the measured h');
});

test('league flights reproduce the published average movement', () => {
  for (const [key, p] of Object.entries(P.PRESETS)) {
    const m = P.leagueFlight(key).releaseMovementCm;
    near(m.x, p.observed[0], 0.3, key + ' side'); near(m.z, p.observed[1], 0.3, key + ' up');
  }
});

test('pitch pairs: look alike at the decision, split at the plate', () => {
  const pair = (a, b) => P.comparePitches(...P.leaguePair(a, b), 0.175);
  // independent figures quoted in the video from the same averages: 2, 4, 10, 16 cm at the decision; 25 cm at the plate
  const sc = pair('sinker', 'changeup');
  near(sc.decideGapM * 100, 2, 1.5); near(sc.plateGapM * 100, 25, 2);
  near(pair('cutter', 'slider').decideGapM * 100, 4, 1.5);
  near(pair('fourSeam', 'splitter').decideGapM * 100, 10, 1.5);
  near(pair('fourSeam', 'curveball').decideGapM * 100, 16, 4);
  const [a, b] = P.leaguePair('sinker', 'changeup');
  assert.deepEqual(a.angles, b.angles);
  assert.ok(sc.lateS > 0, 'the changeup arrives later');
});

test('pitch map: one fixed direction, so a pitch lands in the same place in every pair', () => {
  const keys = Object.keys(P.PRESETS);
  for (const k of keys) {
    const alone = P.leagueFlight(k);
    assert.equal(alone.ground, null, k + ' reaches the plate in the air');
    for (const other of keys) if (other !== k) assert.deepEqual(P.leaguePair(other, k)[1].plate, alone.plate);
  }
  assert.equal(P.zoneCall(P.leagueFlight('fourSeam')), 'strike');
  const tunnel = (a, b) => P.comparePitches(...P.leaguePair(a, b), 0.175).tunnelM;
  near(tunnel('sinker', 'changeup'), 7.1, 0.3); // about where the batter must decide
  assert.ok(tunnel('sinker', 'changeup') < tunnel('fourSeam', 'splitter') && tunnel('fourSeam', 'splitter') < tunnel('fourSeam', 'curveball'), 'closer pitches share the path longer');
});

test('the movement panel uses one basis: release to plate', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '../apps/pitch-spin/app.js'), 'utf8');
  assert.ok(!app.includes('statcast40') && !app.includes('.breakCm'));
});

test('the release angle follows the pitch: no centre aiming and no second pitch choice', () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../apps/pitch-spin/index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '../apps/pitch-spin/app.js'), 'utf8');
  for (const id of ['aim-mode', 'f-aim']) {
    const options = html.match(new RegExp(`id="${id}"[\\s\\S]*?</select>`))[0].match(/value="(\w+)"/g);
    assert.deepEqual(options, ['value="real"', 'value="manual"']);
  }
  assert.doesNotMatch(html + js, /pitch-type|type-row|正中央/);
  const field = fs.readFileSync(path.join(__dirname, '../apps/pitch-spin/field.js'), 'utf8');
  assert.doesNotMatch(html + js + field, /pitchlab|video-preset|use-measured|VIDEO/i);
});

test('the Python program and the Colab notebook hold the same pitches as the page', () => {
  const read = (f) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', f), 'utf8');
  const py = read('apps/pitch-spin/pitch_spin_vpython.py'), nb = read('notebooks/baseball_aerodynamics.ipynb');
  const vra = P.REAL_VRA;
  const pyRows = [...py.matchAll(/\['([^']+)', (\d+), (\d+), ([\d.]+), ([\d.]+), '(four|two)', (-?[\d.]+), ([\d.]+)\]/g)];
  const nbRows = [...nb.matchAll(/'[A-Z][\w-]+': +\((\d+), (\d+), ([\d.]+), ([\d.]+), \((-?\d+), (-?\d+)\)\)/g)];
  const keys = Object.keys(P.PRESETS);
  assert.equal(pyRows.length, keys.length); assert.equal(nbRows.length, keys.length);
  keys.forEach((k, i) => {
    const q = P.PRESETS[k], a = pyRows[i], b = nbRows[i].slice(1).map(Number);
    assert.deepEqual([a[2], a[3], a[4], a[7], a[8]].map(Number), [q.speedKmh, q.rpm, q.tilt, vra[k], P.REAL_HRA[k]], k);
    near(Math.cos(Number(a[5]) * Math.PI / 180), q.efficiency, 0.001, k); assert.equal(a[6], q.seams);
    assert.deepEqual(b, [q.speedKmh, q.rpm, q.tilt, q.efficiency, ...q.observed], k);
  });
});

test('thrown at the measured release direction, every pitch lands near its real big-league average', () => {
  // average plate position in cm (catcher's view), right-handers, nine days of 2026 Statcast data
  const real = { fourSeam: [0, 85], sinker: [-5, 73], cutter: [8, 75], slider: [11, 55], sweeper: [12, 61], curveball: [5, 54], changeup: [-10, 54], splitter: [-7, 51] };
  for (const [k, q] of Object.entries(P.PRESETS)) {
    const r = P.simulate({ ...q, pitchType: k, aimMode: 'real' }), l = P.simulate({ ...q, hand: 'L', tilt: (12 - q.tilt) % 12, pitchType: k, aimMode: 'real' });
    near(r.plate[0] * 100, real[k][0], 12, k + ' x'); near(r.plate[2] * 100, real[k][1], 16, k + ' z');
    near(l.plate[0], -r.plate[0], 1e-6, k + ' left-hander is the mirror image');
  }
});

test('arm angle to release point follows the 2026 averages of 276 pitchers', () => {
  for (const [angle, side, height] of [[15.5, 0.83, 1.54], [25.8, 0.73, 1.64], [35.2, 0.62, 1.74], [43.9, 0.50, 1.81], [53.6, 0.36, 1.88]]) {
    const r = P.armAngleToRelease(angle, 'R');
    near(-r.x, side, 0.04, angle + ' side'); near(r.z, height, 0.04, angle + ' height');
  }
});

test('the hitter loses the ball near the plate, and one swing cannot fit two speeds', () => {
  const dir = require('node:path').join(__dirname, '../apps/pitch-spin/');
  globalThis.window = globalThis.window || globalThis; globalThis.THREE = require(dir + 'lib/three.min.js'); require(dir + 'batter-view.js');
  const B = globalThis.window.BatterView, P = require(dir + 'pitch.js');
  const ball = (k) => { const r = P.simulate({ ...P.PRESETS[k], hand: 'R', aimMode: 'real', pitchType: k, target: { x: 0, z: 0.76 } }); return { id: k, path: r.path, time: r.flightTime }; };
  const fast = ball('fourSeam'), slow = ball('changeup');
  assert.ok(B.sweep(fast, 0.1) < 25); assert.ok(B.sweep(fast, fast.time) > 1500);
  assert.ok(B.gaze([fast], 0.25).lag < 1); assert.ok(B.gaze([fast], fast.time).lag > 15);
  assert.equal(B.judge(fast.time, fast).call, 'hit'); assert.equal(B.judge(fast.time, slow).call, 'early'); assert.equal(B.judge(slow.time, fast).call, 'late');
});
