/* Pitch spin & flight model (shared by the 3D page, tests and the notebook description).
 * Coordinates (catcher's view, metres): x → catcher's right (1B side), y → from home plate toward the mound, z ↑.
 * Forces: gravity, quadratic drag (C_D), Magnus lift from the spin component perpendicular to the velocity:
 *   C_L = 1 / (2.32 + 0.4 / S),  S = r·|ω⊥| / v    (Sawicki, Hubbard & Stronge, Am. J. Phys. 71, 1152, 2003)
 * By default (`follow` = true), the transverse spin direction tracks the clock tilt along the bent trajectory to match how trackers report it; pass `axisMode: 'fixed'` to keep ω fixed in space. Seam-shifted wake is optional/illustrative.
 * Spin direction uses the Statcast/Savant "tilt": the clock-face direction of spin-induced movement seen from
 * behind the pitcher (12:00 = straight up / pure backspin, 3:00 = toward the pitcher's right = 3B side).
 */
(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('../baseball/aero.js') : root.BaseballAero);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PitchPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (AERO) {
  'use strict';
  const { BALL, G, liftCoefficient } = AERO;   // shared with the batting page
  const AREA = BALL.area;
  const FT = 0.3048;
  const PLATE_Y = 17 / 12 * FT;   // front of home plate, where Statcast measures the crossing (0.43 m)
  const STATCAST_Y = 40 * FT;     // break is measured from 40 ft in front of the plate (12.19 m)
  const DEG = Math.PI / 180;

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => Math.hypot(a[0], a[1], a[2]);
  const unit = (a) => { const n = norm(a); return n > 0 ? mul(a, 1 / n) : [0, 0, 0]; };

  // Typical right-handed MLB pitches. `observed` = approximate league-average induced movement in cm
  // (catcher's view: +x = catcher's right, +z = up). The active-spin fractions are set a little low because
  // this lift model tends to over-predict the break of slower, high-spin pitches; seam-shifted wakes and other
  // effects not modelled here also make real pitches differ from the spin-based prediction.
  const PRESETS = {
    fourSeam: { name: '四縫線速球', speedKmh: 153, rpm: 2300, tilt: 1.0, efficiency: 0.75, seams: 'four', observed: [-20, 40] },
    sinker: { name: '伸卡球（二縫線）', speedKmh: 151, rpm: 2150, tilt: 2.0, efficiency: 0.66, seams: 'two', observed: [-38, 19] },
    cutter: { name: '卡特球', speedKmh: 145, rpm: 2400, tilt: 11.5, efficiency: 0.2, seams: 'four', observed: [5, 20] },
    slider: { name: '滑球', speedKmh: 139, rpm: 2450, tilt: 9.75, efficiency: 0.1, seams: 'two', observed: [10, 4] },
    sweeper: { name: '橫掃球', speedKmh: 133, rpm: 2594, tilt: 9.25, efficiency: 0.35, seams: 'two', observed: [35, 3] },
    curveball: { name: '曲球', speedKmh: 129, rpm: 2605, tilt: 7.25, efficiency: 0.33, seams: 'four', observed: [23, -26] },
    changeup: { name: '變速球', speedKmh: 138, rpm: 1750, tilt: 2.5, efficiency: 0.6, seams: 'two', observed: [-36, 11] },
    splitter: { name: '指叉球', speedKmh: 139, rpm: 1368, tilt: 2.5, efficiency: 0.52, seams: 'two', observed: [-28, 8] }
  };

  // Average release direction of right-handed MLB pitchers (degrees), worked out from the Statcast velocity of every pitch
  // on nine days of 2026 (see docs/pitch-spin-model.md). VRA: + = upward. HRA: toward the side opposite the throwing arm.
  const REAL_VRA = { fourSeam: -1.8, sinker: -1.3, cutter: -1.1, slider: -1.1, sweeper: -0.2, curveball: 0.4, changeup: -1.2, splitter: -1.4 };
  const REAL_HRA = { fourSeam: 2.7, sinker: 3.3, cutter: 2.2, slider: 2.0, sweeper: 1.5, curveball: 1.1, changeup: 3.0, splitter: 2.7 };
  const STRAIGHT_HRA = Math.atan2(0.55, 16.7 - 17 / 12 * 0.3048) / DEG; // from the usual release point to the middle of the plate

  // MLB Statcast (Baseball Savant) Arm Angle -> 3D release coordinates (catcher's view, metres).
  // armAngleDeg: angle between horizontal ground plane and shoulder->ball vector
  // (+90 = over-the-top, +40 = MLB avg 3/4, +12 = low 3/4 like Chris Sale, 0 = sidearm, -60 = submarine like Tyler Rogers).
  function armAngleToRelease(armAngleDeg, hand) {
    const a = Math.max(-70, Math.min(85, Number.isFinite(Number(armAngleDeg)) ? Number(armAngleDeg) : 40));
    const rad = a * DEG;
    const sign = hand === 'L' ? 1 : -1; // RHP arm side = 3B side (-x in catcher's view)
    // fitted to the 2026 averages of 276 pitchers: the higher the arm, the more the body leans away from it
    const shoulderX = sign * (0.20 - 0.0045 * a);
    const shoulderZ = 1.33 - Math.max(0, -a / 60) * 0.35; // torso tilts lower in submarine delivery
    const armLen = 0.706;
    const rx = shoulderX + sign * armLen * Math.cos(rad);
    const rz = Math.max(0.28, shoulderZ + armLen * Math.sin(rad));
    return {
      x: rx,
      y: 16.7,
      z: rz,
      shoulder: { x: shoulderX, y: 16.7, z: shoulderZ },
      armAngleDeg: a
    };
  }

  function normalize(raw) {
    raw = raw || {};
    const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    const hand = raw.hand === 'L' ? 'L' : 'R';
    const defaultRel = raw.armAngleDeg != null
      ? armAngleToRelease(raw.armAngleDeg, hand)
      : { x: (hand === 'R' ? -1 : 1) * 0.55, y: 16.7, z: 1.78 };
    return {
      hand,
      speedKmh: num(raw.speedKmh, 60, 170, 150),
      rpm: num(raw.rpm, 0, 3500, 2300),
      tilt: ((num(raw.tilt, -1e6, 1e6, 1) % 12) + 12) % 12, // clock hours, pitcher's view
      efficiency: num(raw.efficiency, 0, 1, 0.92),
      // Angular velocity is a pseudovector: the mirror image of a right-hander's gyro spin turns the other way.
      gyroSign: raw.gyroSign === -1 || raw.gyroSign === 1 ? raw.gyroSign : (hand === 'L' ? -1 : 1),
      rho: num(raw.rho, 0.9, 1.3, AERO.RHO_20C),
      cd: num(raw.cd, 0.2, 0.5, 0.33),
      release: raw.release || defaultRel,
      target: raw.target || { x: 0, z: 0.76 },
      // 'follow' (default): the spin-induced push keeps pointing at the clock direction as the path bends — the way
      // Statcast-style data are reported (垂直:水平 always matches 轉軸). 'fixed': the spin axis stays fixed in
      // space, so gyro spin slowly turns into side/back spin as the ball drops.
      follow: raw.axisMode !== 'fixed',
      liftScale: num(raw.liftScale, 0, 10, 1),
      // seam-shifted wake (illustrative): an extra push, not from spin, toward ssw.clock, sized to give ssw.cm of break
      ssw: raw.ssw && Number(raw.ssw.cm) > 0 ? { cm: num(raw.ssw.cm, 0, 30, 0), clock: Number(raw.ssw.clock) || 4 } : null,
      sswAcc: 0
    };
  }

  // Unit direction of spin-induced movement for a clock tilt, in catcher's coordinates.
  function movementDirection(tilt) {
    const th = tilt * 30 * DEG;
    return [-Math.sin(th), 0, Math.cos(th)]; // pitcher's right (3B side) is −x
  }

  // Spin vector (rad/s). Transverse part makes the tilt-direction Magnus force; the rest is gyro (bullet) spin.
  function spinVector(cfg, vhat) {
    const w = cfg.rpm * 2 * Math.PI / 60;
    let m = movementDirection(cfg.tilt);
    m = unit(sub(m, mul(vhat, dot(m, vhat))));
    const axisT = unit(cross(vhat, m)); // ω̂ × v̂ ∥ m  ⇔  ω̂ = v̂ × m̂
    const e = cfg.efficiency;
    return {
      omega: add(mul(axisT, w * e), mul(vhat, w * Math.sqrt(Math.max(0, 1 - e * e)) * cfg.gyroSign)),
      transverseAxis: axisT,
      rate: w
    };
  }

  function accel(v, omega, cfg, magnus) {
    const s = norm(v), k = 0.5 * cfg.rho * AREA / BALL.mass;
    let a = add([0, 0, -G], mul(v, -k * cfg.cd * s));
    if (magnus && s > 0) {
      const vh = mul(v, 1 / s);
      let wp;
      if (cfg.follow) {
        const m = movementDirection(cfg.tilt), mp = unit(sub(m, mul(vh, dot(m, vh))));
        wp = mul(unit(cross(vh, mp)), cfg.rpm * 2 * Math.PI / 60 * cfg.efficiency);
      } else wp = sub(omega, mul(vh, dot(omega, vh)));
      if (cfg.ssw && cfg.sswAcc > 0) { const q = movementDirection(cfg.ssw.clock), qp = unit(sub(q, mul(vh, dot(q, vh)))); a = add(a, mul(qp, cfg.sswAcc)); }
      const wpn = norm(wp);
      if (wpn > 0) {
        const S = BALL.radius * wpn / s;
        const dir = unit(cross(wp, v));
        a = add(a, mul(dir, k * liftCoefficient(S) * cfg.liftScale * s * s));
      }
    }
    return a;
  }

  // RK4 integration from a state until the ball reaches y = yStop.
  function fly(p0, v0, omega, cfg, magnus, yStop, dt) {
    dt = dt || 0.0005;
    let p = p0.slice(), v = v0.slice(), t = 0;
    const path = [{ t: 0, p: p.slice() }];
    for (let i = 0; i < 20000; i++) {
      const k1v = accel(v, omega, cfg, magnus), k1p = v;
      const v2 = add(v, mul(k1v, dt / 2)), k2v = accel(v2, omega, cfg, magnus), k2p = v2;
      const v3 = add(v, mul(k2v, dt / 2)), k3v = accel(v3, omega, cfg, magnus), k3p = v3;
      const v4 = add(v, mul(k3v, dt)), k4v = accel(v4, omega, cfg, magnus), k4p = v4;
      const pn = add(p, mul(add(add(k1p, mul(k2p, 2)), add(mul(k3p, 2), k4p)), dt / 6));
      const vn = add(v, mul(add(add(k1v, mul(k2v, 2)), add(mul(k3v, 2), k4v)), dt / 6));
      if (pn[1] <= yStop) {
        const f = (p[1] - yStop) / (p[1] - pn[1]); // linear interpolation to the plane
        const pe = add(p, mul(sub(pn, p), f)), ve = add(v, mul(sub(vn, v), f));
        t += dt * f;
        path.push({ t, p: pe });
        return { p: pe, v: ve, t, path };
      }
      p = pn; v = vn; t += dt;
      if (i % 4 === 3) path.push({ t, p: p.slice() });
    }
    throw new Error('ball never reached the plate');
  }

  // Release velocity aimed at the target. withSpin === false aims a ball that does not spin (so spin shows up as a miss);
  // otherwise the spinning ball itself crosses the plate at the target (the pitcher "hits his spot").
  // The spin axis is tied to the release direction, so it is recomputed on every iteration.
  function aim(cfg, withSpin) {
    const r = [cfg.release.x, cfg.release.y, cfg.release.z], speed = cfg.speedKmh / 3.6;
    let yaw = Math.atan2(cfg.target.x - r[0], r[1] - PLATE_Y), pitch = Math.atan2(cfg.target.z - r[2], r[1] - PLATE_Y);
    const vel = (yw, pt) => [speed * Math.cos(pt) * Math.sin(yw), -speed * Math.cos(pt) * Math.cos(yw), speed * Math.sin(pt)];
    for (let it = 0; it < 40; it++) {
      const v = vel(yaw, pitch), omega = withSpin === false ? [0, 0, 0] : spinVector(cfg, unit(v)).omega;
      const end = fly(r, v, omega, cfg, withSpin !== false, PLATE_Y, 0.001).p;
      const ex = cfg.target.x - end[0], ez = cfg.target.z - end[2];
      if (Math.abs(ex) < 1e-5 && Math.abs(ez) < 1e-5) break;
      const D = r[1] - PLATE_Y;
      yaw += ex / D; pitch += ez / D;
    }
    return vel(yaw, pitch);
  }

  // Release angles: elevation (up +) and azimuth (+ = toward the pitcher's right / 3B side), degrees.
  function velocityFromAngles(speedKmh, elevDeg, azimDeg) {
    const sp = speedKmh / 3.6, el = elevDeg * DEG, az = azimDeg * DEG;
    return [-sp * Math.cos(el) * Math.sin(az), -sp * Math.cos(el) * Math.cos(az), sp * Math.sin(el)];
  }
  function releaseAngles(v) {
    return { elevation: Math.atan2(v[2], Math.hypot(v[0], v[1])) / DEG, azimuth: Math.atan2(-v[0], -v[1]) / DEG };
  }
  // Cut a flight at the ground (ball touching the grass), if it lands before the plate.
  function groundCut(fl) {
    const P = fl.path;
    for (let i = 1; i < P.length; i++) {
      if (P[i].p[2] <= BALL.radius) {
        const a = P[i - 1], b = P[i], u = (a.p[2] - BALL.radius) / (a.p[2] - b.p[2]);
        const pt = { t: a.t + (b.t - a.t) * u, p: [0, 1, 2].map((k) => a.p[k] + (b.p[k] - a.p[k]) * u) };
        return { path: P.slice(0, i).concat([pt]), t: pt.t, p: pt.p };
      }
    }
    return null;
  }
  // 好球 / 壞球 / 落地 at the front of the plate (ball-edge rule)
  function zoneCall(res) {
    if (res.ground) return 'ground';
    const p = res.plate, zx = 0.216 + BALL.radius;
    return Math.abs(p[0]) <= zx && p[2] >= 0.46 - BALL.radius && p[2] <= 1.07 + BALL.radius ? 'strike' : 'ball';
  }

  // raw.measured = { v, h } (cm, pitcher's view, release → plate): measured spin-induced break, e.g. a league average.
  // The push is then pointed at the measured direction and scaled so the drawn path has exactly that break;
  // the spin-only prediction is still returned as predictedMovementCm.
  function simulate(raw) {
    raw = raw || {};
    const cfg0 = normalize(raw);
    let sswExtra = null;
    if (cfg0.ssw && !raw.measured) {
      const base = simulateOnce(raw, cfg0);
      cfg0.sswAcc = 2 * (cfg0.ssw.cm / 100) / (base.flightTime * base.flightTime);
      const withSsw = simulateOnce(raw, cfg0);
      sswExtra = { x: withSsw.releaseMovementCm.x - base.releaseMovementCm.x, z: withSsw.releaseMovementCm.z - base.releaseMovementCm.z };
    }
    const pred = simulateOnce(raw, cfg0);
    const use40 = raw.measureBasis === 'statcast40';
    const pickBreak = (r) => (use40 ? r.breakCm : r.releaseMovementCm);
    pred.sswExtraCm = sswExtra;
    pred.predictedMovementCm = pickBreak(pred);
    pred.predictedBreakCm = pred.breakCm;
    pred.liftScale = 1; pred.measured = null;
    const ms = raw.measured;
    if (!ms || !Number.isFinite(+ms.v) || !Number.isFinite(+ms.h)) return pred;
    const want = Math.hypot(ms.v, ms.h), have0 = Math.hypot(pickBreak(pred).x, pickBreak(pred).z);
    if (want < 0.05 || have0 < 0.05) return pred;
    const cfg = normalize(raw);
    cfg.ssw = null; // a measured break already contains any seam effect
    cfg.tilt = ((Math.atan2(+ms.h, +ms.v) / DEG / 30) % 12 + 12) % 12;
    cfg.liftScale = want / have0;
    let res = null;
    for (let i = 0; i < 4; i++) {
      res = simulateOnce(raw, cfg);
      const have = Math.hypot(pickBreak(res).x, pickBreak(res).z);
      if (have < 1e-6 || Math.abs(have - want) < 0.02) break;
      cfg.liftScale *= want / have;
    }
    res.predictedMovementCm = pickBreak(pred);
    res.predictedBreakCm = pred.breakCm;
    res.liftScale = cfg.liftScale; res.measured = { v: +ms.v, h: +ms.h };
    return res;
  }
  function simulateOnce(raw, cfg) {
    const r = [cfg.release.x, cfg.release.y, cfg.release.z];
    let v0;
    if (raw && raw.aimMode === 'manual') v0 = velocityFromAngles(cfg.speedKmh, Number(raw.elevationDeg) || 0, Number(raw.azimuthDeg) || 0);
    else if (raw && raw.aimMode === 'real') {
      // real pitchers: pitch type's usual vertical release angle adjusted for actual arm-angle height and pitch speed gravity drop
      const baseVra = REAL_VRA[raw.pitchType] != null ? REAL_VRA[raw.pitchType] : REAL_VRA.fourSeam;
      const dist = cfg.release.y - PLATE_Y;
      const heightComp = Math.atan2(1.78 - cfg.release.z, dist) / DEG;
      const refKmh = (PRESETS[raw.pitchType] && PRESETS[raw.pitchType].speedKmh) || 152;
      const tRef = dist / (refKmh / 3.6);
      const tCur = dist / (cfg.speedKmh / 3.6);
      const speedComp = Math.atan2(0.5 * G * (tCur * tCur - tRef * tRef), dist) / DEG;
      const vra = baseVra + heightComp + speedComp;
      // straight at the middle of the plate, plus the pitch type's usual lead against its sideways break
      const lead = REAL_HRA[raw.pitchType] != null ? REAL_HRA[raw.pitchType] - STRAIGHT_HRA : 0;
      const azim = Math.atan2(-(cfg.target.x - cfg.release.x), dist) / DEG + (cfg.hand === 'L' ? lead : -lead);
      v0 = velocityFromAngles(cfg.speedKmh, vra, azim);
    }
    else v0 = aim(cfg, !(raw && raw.aimMode === 'nospin'));
    const vhat = unit(v0);
    const spin = spinVector(cfg, vhat);
    const real = fly(r, v0, spin.omega, cfg, true, PLATE_Y);
    const ghost = fly(r, v0, spin.omega, cfg, false, PLATE_Y);
    // Statcast-style break: from the real state at 40 ft, compare with/without Magnus to the plate.
    const at40 = fly(r, v0, spin.omega, cfg, true, STATCAST_Y);
    const withSpin = fly(at40.p, at40.v, spin.omega, cfg, true, PLATE_Y);
    const noSpin = fly(at40.p, at40.v, spin.omega, cfg, false, PLATE_Y);
    const brk = sub(withSpin.p, noSpin.p);
    const s0 = norm(v0), wp = norm(sub(spin.omega, mul(vhat, dot(spin.omega, vhat))));
    const S = BALL.radius * wp / s0, CL = liftCoefficient(S) * cfg.liftScale;
    const magnusN = 0.5 * cfg.rho * AREA * CL * s0 * s0;
    // Total vertical drop measured the same way (gravity included), as "vertical approach".
    const gReal = groundCut(real), gGhost = groundCut(ghost);
    return {
      config: cfg, release: r, angles: releaseAngles(v0),
      ground: gReal ? { t: gReal.t, p: gReal.p, toPlate: gReal.p[1] - PLATE_Y } : null,
      ghostGround: gGhost ? { t: gGhost.t, p: gGhost.p, toPlate: gGhost.p[1] - PLATE_Y } : null,
      v0, omega: spin.omega, transverseAxis: spin.transverseAxis, spinRate: spin.rate,
      activeSpinRpm: cfg.rpm * cfg.efficiency,
      spinFactor: S, cl: CL, magnusN, magnusOverWeight: magnusN / (BALL.mass * G),
      flightTime: gReal ? gReal.t : real.t,
      plate: real.p, ghostPlate: ghost.p,
      path: gReal ? gReal.path : real.path, ghostPath: gGhost ? gGhost.path : ghost.path,
      breakCm: { x: brk[0] * 100, z: brk[2] * 100 },
      releaseMovementCm: { x: (real.p[0] - ghost.p[0]) * 100, z: (real.p[2] - ghost.p[2]) * 100 },
      plateSpeedKmh: norm(real.v) * 3.6,
      dropFrom40Cm: (withSpin.p[2] - at40.p[2]) * 100,
      magnusDirection: unit(cross(sub(spin.omega, mul(vhat, dot(spin.omega, vhat))), v0))
    };
  }

  // ---------- comparing two pitches (球種地圖) ----------
  // One hand, one release point, one release direction: only speed and the measured league-average movement differ.
  // −1.2° keeps the four-seam in the zone and still lets the curveball reach the plate in the air.
  const LEAGUE_AIM = { elevationDeg: -1.2, azimuthDeg: -1.9 };
  function leagueFlight(key) {
    const p = PRESETS[key];
    return simulate({ ...p, aimMode: 'manual', ...LEAGUE_AIM, measured: { v: p.observed[1], h: -p.observed[0] } });
  }
  // Every pitch leaves in the same fixed direction, so a pitch lands in one place whatever it is compared with.
  const leaguePair = (keyA, keyB) => [leagueFlight(keyA), leagueFlight(keyB)];
  function positionAt(path, t) {
    if (t <= path[0].t) return path[0].p.slice();
    const end = path[path.length - 1]; if (t >= end.t) return end.p.slice();
    let i = 1; while (path[i].t < t) i++;
    const a = path[i - 1], b = path[i], u = (t - a.t) / (b.t - a.t);
    return [0, 1, 2].map((k) => a.p[k] + (b.p[k] - a.p[k]) * u);
  }
  function pointAtY(path, y) {
    let i = 1; while (i < path.length - 1 && path[i].p[1] > y) i++;
    const a = path[i - 1].p, b = path[i].p, u = (y - a[1]) / (b[1] - a[1]);
    return a.map((v, k) => v + (b[k] - v) * u);
  }
  const pathGap = (a, b, y) => { const p = pointAtY(a.path, y), q = pointAtY(b.path, y); return Math.hypot(p[0] - q[0], p[2] - q[2]); };
  // The batter commits `swingS` before the faster pitch arrives. Gaps are side-to-side and up-down only (what the batter sees).
  function comparePitches(a, b, swingS) {
    const decideS = Math.min(a.flightTime, b.flightTime) - (Number.isFinite(swingS) ? swingS : 0.175);
    const pa = positionAt(a.path, decideS), pb = positionAt(b.path, decideS), gap = (p, q) => Math.hypot(p[0] - q[0], p[2] - q[2]);
    // Shared path ("tunnel"): compare the two paths at the same distance from the plate. They overlap while they are
    // less than one ball apart; tunnelM = distance to the plate where that ends (0 = never).
    let tunnelM = 0;
    for (let y = Math.min(a.path[0].p[1], b.path[0].p[1]); y >= PLATE_Y; y -= 0.02) if (pathGap(a, b, y) > 2 * BALL.radius) { tunnelM = y - PLATE_Y; break; }
    return { decideS, tunnelM, decideA: pa, decideB: pb, decideGapM: gap(pa, pb), plateGapM: gap(a.plate, b.plate), lateS: b.flightTime - a.flightTime };
  }

  return {
    leagueFlight, leaguePair, positionAt, pathGap, comparePitches,
    BALL, AREA, G, PLATE_Y, STATCAST_Y, PRESETS, REAL_VRA, REAL_HRA,
    armAngleToRelease, liftCoefficient, normalize, movementDirection, spinVector, accel, fly, aim, simulate, velocityFromAngles, releaseAngles, zoneCall,
    vec: { add, sub, mul, dot, cross, norm, unit }
  };
});
