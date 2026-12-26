const test = require('node:test');
const assert = require('node:assert/strict');
const Air = require('../apps/orbital_decay/air.js');

const GM = 6.6743e-11 * 5.972e24, R = 6371000;

test('air density follows the 1976 standard atmosphere', () => {
  for (const [km, rho] of [[0, 1.225], [100, 5.606e-7], [200, 2.541e-10], [400, 2.803e-12], [800, 1.136e-14]]) {
    assert.ok(Math.abs(Air.density(km * 1000) / rho - 1) < 1e-6, `${km} km`);
  }
  for (let h = 0; h < 2000e3; h += 5000) assert.ok(Air.density(h + 5000) < Air.density(h), `${h} m`);
});

test('drag is magnified high up and real in dense air', () => {
  assert.equal(Air.boost(1e-9, 8.7, 1000), 1000);
  assert.equal(Air.boost(1, 9.5, 1000), 1);
});

test('a satellite spirals down, speeds up on the way, and lands', () => {
  let x = R + 400e3, y = 0, vx = 0, vy = Math.sqrt(GM / x), t = 0, h = 400e3, turned = 0;
  const v0 = vy, dt = 0.05; let v200 = 0, angle = 0;
  while (h > 0 && t < 3e5) {
    const d = Math.hypot(x, y), g = GM / d / d, v = Math.hypot(vx, vy);
    h = d - R;
    let k = 0.5 * 2.2 * 10 * Air.density(h) / 1000;
    k *= Air.boost(k * v * v, g, 1000);
    vx += (-g * x / d - k * v * vx) * dt; vy += (-g * y / d - k * v * vy) * dt;
    x += vx * dt; y += vy * dt; t += dt;
    const a = Math.atan2(y, x); let da = a - angle; if (da < -Math.PI) da += 2 * Math.PI; turned += da; angle = a;
    if (h < 200e3 && !v200) v200 = Math.hypot(vx, vy);
  }
  assert.ok(h <= 0, 'reaches the ground');
  assert.ok(turned / (2 * Math.PI) > 5, `turns ${turned / (2 * Math.PI)}`);
  assert.ok(v200 > v0 + 80, `speed ${v0} -> ${v200}`);
});
