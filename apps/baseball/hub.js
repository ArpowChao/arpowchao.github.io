/* Overview page: one fastball and one fly ball, with the spin and the air changed together.
 * Plain SVG, so it also works in browsers without 3D graphics. */
(function () {
  'use strict';
  const A = window.BaseballAero, P = window.PitchPhysics, B = window.BarrelPhysics;
  const $ = (id) => document.getElementById(id);
  const RELEASE_ANGLE = -1.2;          // degrees; the same for every pitch here, so only the air differs

  const pitch = (spin, alt) => P.simulate({
    ...P.PRESETS.fourSeam, rpm: spin ? P.PRESETS.fourSeam.rpm : 0, rho: A.airDensity(alt, A.RHO_20C),
    aimMode: 'manual', elevationDeg: RELEASE_ANGLE, azimuthDeg: 0
  });
  const fly = (spin, alt) => B.simulateBattedBall({ speedKmh: 158, angleDeg: 28, altitudeM: alt, spinEnabled: !!spin });

  const line = (pts, cls) => `<polyline class="${cls}" points="${pts.map((p) => p.map((v) => v.toFixed(1)).join()).join(' ')}"/>`;
  const thin = (a) => a.filter((_, i) => i % 4 === 0 || i === a.length - 1);

  // pitcher on the left, plate on the right; heights stretched
  const px = (y) => 40 + (16.75 - y) / 16.75 * 540, pz = (z) => 270 - z * 125;
  const bx = (x) => 30 + x * 4.6, by = (y) => 270 - y * 4.6;
  const pitchPts = (r) => thin(r.path).map((s) => [px(s.p[1]), pz(s.p[2])]);
  const flyPts = (r) => thin(r.path).map((s) => [bx(s.x), by(s.y)]);

  const base = { pitch: pitch(1, 0), fly: fly(1, 0) };

  const WHY = {
    '0,0': '沒有旋轉，空氣只會讓球變慢，不再往上托。速球只飛 0.4 秒，差別已經看得出來；高飛球要飛好幾秒，差得更多。',
    '1,1600': '高山上空氣比較稀，托球的力和阻力都變小。速球少了托的力，掉得多一點；高飛球的阻力也小了，反而飛得更遠。',
    '0,1600': '沒有旋轉時，換到高山只剩阻力變小。和「平地、沒有旋轉」比一比，投球幾乎一樣，打擊還是飛得比較遠。'
  };

  function draw() {
    const spin = +document.querySelector('[name=spin]:checked').value, alt = +document.querySelector('[name=alt]:checked').value;
    const same = spin === 1 && alt === 0, p = pitch(spin, alt), f = fly(spin, alt), wall = B.DEFAULTS.wallDistanceM;
    $('pitch-view').innerHTML =
      `<line class="ground" x1="20" x2="620" y1="270" y2="270"/><rect class="zone" x="${px(0.43) - 4}" y="${pz(1.07)}" width="8" height="${pz(0.46) - pz(1.07)}"/>` +
      line(pitchPts(base.pitch), 'base') + (same ? '' : line(pitchPts(p), 'now')) +
      `<text x="24" y="292">投手</text><text x="616" y="292" text-anchor="end">本壘</text>`;
    $('bat-view').innerHTML =
      `<line class="ground" x1="20" x2="620" y1="270" y2="270"/><line class="wall" x1="${bx(wall)}" x2="${bx(wall)}" y1="270" y2="${by(B.DEFAULTS.wallHeightM)}"/>` +
      line(flyPts(base.fly), 'base') + (same ? '' : line(flyPts(f), 'now')) +
      `<text x="24" y="292">本壘</text><text x="${bx(wall)}" y="292" text-anchor="middle">全壘打牆 ${wall} m</text>`;
    const dz = Math.round((p.plate[2] - base.pitch.plate[2]) * 100), dx = Math.round(f.carryM - base.fly.carryM);
    $('pitch-result').textContent = same ? '按上面的按鈕看結果' : `到本壘時${dz < 0 ? '低' : '高'} ${Math.abs(dz)} 公分`;
    $('bat-result').textContent = same ? `平地飛 ${Math.round(f.carryM)} 公尺` : `飛 ${Math.round(f.carryM)} 公尺，${dx < 0 ? '近' : '遠'}了約 ${Math.abs(dx)} 公尺`;
    $('why').hidden = same; $('why').textContent = WHY[`${spin},${alt}`] || '';
    $('go-pitch').href = '../pitch-spin/index.html' + (alt ? `?alt=${alt}` : '');
    $('go-bat').href = '../barrel-angle/index.html' + (alt ? '?park=coors' : '');
  }
  document.querySelectorAll('.switches input').forEach((el) => el.addEventListener('change', draw));
  draw();
  window.__hub = { pitch, fly, base };
})();
