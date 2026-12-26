/* Batted-ball aerodynamics & MLB Statcast Barrel model (0° ~ 90° launch angle).
 * Coordinates (side / stadium plane, metres):
 *   x → horizontal distance from home plate toward center field (can be < 0 for backward pop-ups!)
 *   y → vertical height above the field (bat contact at x = 0, y = h0 = 1.0 m)
 *
 * Forces:
 *   1. Gravity:        F_g = (0, -m g)
 *   2. Quadratic Drag: F_d = -½ ρ A C_D |v_rel| v_rel
 *   3. Magnus Lift:    F_m = +½ ρ A C_L(S) |v_rel| (ω̂ × v_rel)
 *      For backspin (ω along +z in right-handed side view where x is right, y is up),
 *      ω̂ × v_rel = (-v_rel,y, +v_rel,x).
 *      Notice that when the ball rises steeply (60°~90°, v_rel,y > 0), the x-component
 *      of Magnus force is NEGATIVE (-v_rel,y), pushing high pop-ups backward toward
 *      the catcher/backstop (Alan Nathan's "Paradoxical Pop-Up" effect).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BarrelPhysics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BALL = {
    mass: 0.145,       // kg (5.125 oz)
    radius: 0.0366,    // m  (diameter 73.2 mm)
    area: Math.PI * 0.0366 * 0.0366
  };
  const G = 9.80665;
  const DEG = Math.PI / 180;
  const KMH_PER_MPH = 1.609344;

  const DEFAULTS = {
    speedKmh: 158,       // 98 mph (IG Reel baseline)
    angleDeg: 28,        // 0° ~ 90°
    rpm: 1260,           // typical batted-ball backspin rpm for line drives / fly balls
    cd: 0.398,           // effective drag coefficient calibrated to IG Reel (10°→83m, 28°→114m, 45°→103m)
    clScale: 1.0,
    altitudeM: 0,        // sea level = 0 m, Coors Field = 1600 m
    windMs: 0,           // + = tailwind toward center field, - = headwind
    sprayDeg: 0,         // horizontal direction: 0 = center field, −45 = left-field (3B) line, +45 = right-field (1B) line
    h0: 1.0,             // bat contact height (m)
    wallDistanceM: 110,  // outfield wall distance (m), same at every fair angle in this model
    wallHeightM: 2.5,    // outfield wall height (m)
    dragEnabled: true,
    spinEnabled: true
  };

  /**
   * Field geometry used for the fair / foul call (top view, metres from the tip of home plate).
   * Fair territory is the 90° wedge between the two foul lines (|spray| ≤ 45°) in front of home plate.
   * Everything else — beyond the foul lines or behind home plate — is foul territory.
   */
  const FIELD = {
    foulLineDeg: 45,
    basePathM: 27.43,     // 90 ft
    backstopM: 18.3,      // 60 ft from home plate to the backstop (MLB minimum)
    wallDistanceM: 110,
    wallHeightM: 2.5
  };

  const FT = 0.3048;
  const ft = (deg, feet) => [deg, +(feet * FT).toFixed(1)];

  /**
   * Selectable ballparks. Sources: docs/barrel-angle-model.md（球場切換與同球比較）.
   *   points:  [sprayDeg, wall distance (m)] from the left-field pole (−45) to the right-field pole (+45).
   *            Only the published marks are data; the wall between two marks is interpolated.
   *   shape:   'curve' = smooth arc through the marks, 'poly' = straight wall segments between them.
   *   heights: [fromSprayDeg, wall height (m)] steps; each height applies until the next step.
   *   dome:    indoor park, so wind is always 0.
   *   approx:  true when a wall height has no official figure or sources disagree.
   */
  const PARKS = [
    { id: 'standard', region: '教學', name: '教學標準場', altitudeM: 0, shape: 'curve',
      points: [[-45, 110], [0, 110], [45, 110]], heights: [[-45, 2.5]],
      note: '每個方向都是 110 m，適合先比較仰角。' },

    { id: 'taipeidome', region: '台灣', name: '臺北大巨蛋', altitudeM: 0, dome: true, shape: 'curve',
      points: [ft(-45, 335), ft(0, 400), ft(45, 335)], heights: [[-45, 3.5]],
      note: '室內球場沒有風，牆高約 3.5 m，全壘打偏少。' },
    { id: 'chengcing', region: '台灣', name: '高雄澄清湖', altitudeM: 0, shape: 'curve',
      points: [ft(-45, 328), ft(0, 400), ft(45, 328)], heights: [[-45, 3.5]], approx: true,
      note: '兩翼 100 m、中外野 122 m。牆高資料不一致，這裡取約 3.5 m。' },
    { id: 'taichung', region: '台灣', name: '臺中洲際', altitudeM: 0, shape: 'curve',
      points: [ft(-45, 325), ft(-22.5, 379), ft(0, 400), ft(22.5, 379), ft(45, 325)], heights: [[-45, 2.5]], approx: true,
      note: '牆比大巨蛋低約 1 m，同一球可能結果不同。' },

    { id: 'koshien', region: '日本', name: '阪神甲子園', altitudeM: 0, shape: 'curve',
      points: [[-45, 95], [-22.5, 118], [0, 118], [22.5, 118], [45, 95]], heights: [[-45, 3.0]], approx: true,
      note: '兩翼只有 95 m，左右中間卻深達 118 m。' },
    { id: 'tokyodome', region: '日本', name: '東京巨蛋', altitudeM: 0, dome: true, shape: 'curve',
      points: [[-45, 100], [-22.5, 110], [0, 122], [22.5, 110], [45, 100]], heights: [[-45, 4.0]],
      note: '左右中間只有 110 m，但牆高 4 m。室內沒有風。' },
    { id: 'jingu', region: '日本', name: '明治神宮', altitudeM: 0, shape: 'curve',
      points: [[-45, 97.5], [-22.5, 112.3], [0, 120], [22.5, 112.3], [45, 97.5]], heights: [[-45, 3.5]], approx: true,
      note: '左右中間 112.3 m。牆高沒有查到官方數字，這裡取約 3.5 m。' },

    { id: 'fenway', region: '美國', name: '波士頓芬威', altitudeM: 0, shape: 'poly',
      points: [ft(-45, 310), ft(-8, 379), ft(0, 390), ft(11, 420), ft(20, 380), ft(45, 302)],
      heights: [[-45, +(37 * FT).toFixed(1)], [-8, +(17 * FT).toFixed(1)], [11, +(5 * FT).toFixed(1)]],
      note: '左外野很近，但有 11.3 m 高的「綠色怪物」。' },
    { id: 'yankee', region: '美國', name: '紐約洋基', altitudeM: 0, shape: 'curve',
      points: [ft(-45, 318), ft(-22.5, 399), ft(0, 408), ft(22.5, 385), ft(45, 314)], heights: [[-45, 2.6], [0, 2.4]],
      note: '右外野邊線只有 95.7 m，左右中間不對稱。' },
    { id: 'dodger', region: '美國', name: '洛杉磯道奇', altitudeM: 0, shape: 'curve',
      points: [ft(-45, 330), ft(-22.5, 385), ft(0, 395), ft(22.5, 385), ft(45, 330)], heights: [[-45, 1.2], [-37, 2.4], [37, 1.2]], approx: true,
      note: '左右對稱，邊線附近的牆只有約 1.2 m。' },
    { id: 'oracle', region: '美國', name: '舊金山甲骨文', altitudeM: 0, shape: 'poly', waterFromDeg: 24,
      points: [ft(-45, 339), ft(-25, 354), ft(-11, 399), ft(0, 391), ft(13, 415), ft(25, 365), ft(45, 309)],
      heights: [[-45, 2.4], [-6, 3.0], [6, 2.4], [18, +(24 * FT).toFixed(1)]], approx: true,
      note: '右外野近，但牆高 7.3 m，牆外就是海灣。' },
    { id: 'coors', region: '美國', name: '丹佛庫爾斯', altitudeM: 1600, shape: 'curve',
      points: [ft(-45, 347), ft(-22.5, 390), ft(0, 415), ft(22.5, 375), ft(45, 350)], heights: [[-45, 4.0], [-36, 2.4], [15, 5.0]], approx: true,
      note: '海拔約 1600 m，空氣稀薄，球飛得更遠，所以牆也蓋得更遠。' }
  ];

  function getPark(id) {
    return PARKS.find((p) => p.id === id) || PARKS[0];
  }

  // Monotone cubic (Fritsch–Carlson) slopes, so the wall never bulges past a published mark.
  function curveSlopes(pts) {
    const n = pts.length;
    const h = [], d = [], m = new Array(n);
    for (let i = 0; i < n - 1; i++) {
      h.push(pts[i + 1][0] - pts[i][0]);
      d.push((pts[i + 1][1] - pts[i][1]) / h[i]);
    }
    const end = (h0, h1, d0, d1) => {
      const e = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (e * d0 <= 0) return 0;
      return d0 * d1 < 0 && Math.abs(e) > 3 * Math.abs(d0) ? 3 * d0 : e;
    };
    m[0] = end(h[0], h[1], d[0], d[1]);
    m[n - 1] = end(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else {
        const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      }
    }
    return m;
  }

  /** Outfield wall of a park in one direction. Directions beyond the poles use the nearest pole. */
  function wallAt(park, sprayDeg) {
    const a = Math.min(FIELD.foulLineDeg, Math.max(-FIELD.foulLineDeg, Number(sprayDeg) || 0));
    const pts = park.points;
    let i = 0;
    while (i < pts.length - 2 && a > pts[i + 1][0]) i++;
    const [a0, r0] = pts[i], [a1, r1] = pts[i + 1];
    let distanceM;
    if (park.shape === 'poly') {
      distanceM = r0 * r1 * Math.sin((a1 - a0) * DEG) /
        (r0 * Math.sin((a - a0) * DEG) + r1 * Math.sin((a1 - a) * DEG));
    } else {
      const m = curveSlopes(pts);
      const h = a1 - a0, u = (a - a0) / h;
      distanceM = (1 + 2 * u) * (1 - u) ** 2 * r0 + u * (1 - u) ** 2 * h * m[i] +
        u * u * (3 - 2 * u) * r1 + u * u * (u - 1) * h * m[i + 1];
    }
    let heightM = park.heights[0][1];
    for (const [from, hgt] of park.heights) if (a >= from) heightM = hgt;
    return { distanceM: +distanceM.toFixed(2), heightM };
  }

  /**
   * Fair / foul from the landing point. Simplified rule: a fly ball is judged where it first lands
   * (or where it crosses the fence). A ball landing exactly on the foul line is fair.
   *   - |spray| ≤ 45° and forward (carry > 0)  → fair
   *   - |spray| > 45° or carry ≤ 0 (behind the plate) → foul
   */
  function judgeFair(carryM, sprayDeg) {
    const s = Number(sprayDeg) || 0;
    const xFwd = carryM * Math.cos(s * DEG);        // along the center-field line
    const zSide = carryM * Math.sin(s * DEG);       // + = right-field (1B) side
    // Angle of the landing point measured from the center-field line (handles carry < 0 → behind home).
    const landingAngle = Math.atan2(zSide, xFwd) / DEG;
    const fair = carryM > 0 && Math.abs(landingAngle) <= FIELD.foulLineDeg + 1e-9;
    return {
      fair,
      landingX: +xFwd.toFixed(2),
      landingZ: +zSide.toFixed(2),
      landingAngleDeg: +landingAngle.toFixed(1),
      distanceFromHomeM: +Math.abs(carryM).toFixed(2)
    };
  }

  function clamp(v, lo, hi) {
    const n = Number(v);
    if (!Number.isFinite(n)) return lo;
    return Math.min(hi, Math.max(lo, n));
  }

  /**
   * Standard atmosphere density ρ(h) in kg/m³ (ISA troposphere up to 5000 m).
   */
  function airDensity(altitudeM) {
    const h = clamp(altitudeM ?? 0, -200, 5000);
    return 1.225 * Math.pow(1 - 2.25577e-5 * h, 4.25588);
  }

  /**
   * Spin parameter S = (r ω) / v_rel and lift coefficient C_L(S).
   * Uses smooth rational curve matching Nathan / Sawicki-Hubbard-Stronge baseball data.
   */
  function liftCoefficient(S, clScale) {
    if (!(S > 1e-9)) return 0;
    const scale = clScale === undefined ? 1.0 : clScale;
    return scale * (S / (0.385 + 2.22 * S));
  }

  /**
   * Official MLB Statcast Barrel zone definition as a function of Exit Velocity (km/h).
   * - Minimum threshold: 98 mph (~157.7 km/h; 158 km/h = 98.18 mph → 26° ~ 30°, width 4°)
   * - 100 mph (161 km/h) → 24° ~ 33°, width 9°
   * - 116+ mph (187 km/h) → 8° ~ 50°, width 42°
   */
  function barrelZone(speedKmh) {
    const v = Number(speedKmh) || 0;
    const mph = v / KMH_PER_MPH;
    if (mph < 97.7) {
      return {
        isBarrelEligible: false,
        speedKmh: v,
        speedMph: +mph.toFixed(1),
        minDeg: null,
        maxDeg: null,
        widthDeg: 0
      };
    }
    const clampedMph = Math.min(116, Math.max(98, Math.round(mph)));
    let minDeg, maxDeg;
    if (clampedMph <= 100) {
      minDeg = Math.round(26 - (clampedMph - 98) * 1.0);
      maxDeg = Math.round(30 + (clampedMph - 98) * 1.5);
    } else {
      minDeg = Math.round(24 - (clampedMph - 100) * 1.0);
      maxDeg = Math.round(33 + ((clampedMph - 100) / 16) * 17);
    }
    minDeg = Math.max(8, minDeg);
    maxDeg = Math.min(50, maxDeg);
    return {
      isBarrelEligible: true,
      speedKmh: v,
      speedMph: +mph.toFixed(1),
      minDeg,
      maxDeg,
      widthDeg: maxDeg - minDeg
    };
  }

  function isAngleInBarrel(speedKmh, angleDeg) {
    const z = barrelZone(speedKmh);
    if (!z.isBarrelEligible) return false;
    return angleDeg >= z.minDeg && angleDeg <= z.maxDeg;
  }

  function normalizeConfig(raw) {
    raw = raw || {};
    const num = (val, lo, hi, def) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
    };
    const dragEnabled = raw.dragEnabled !== undefined ? Boolean(raw.dragEnabled) : DEFAULTS.dragEnabled;
    const spinEnabled = raw.spinEnabled !== undefined ? Boolean(raw.spinEnabled) : DEFAULTS.spinEnabled;
    return {
      speedKmh: num(raw.speedKmh, 60, 220, DEFAULTS.speedKmh),
      angleDeg: num(raw.angleDeg, -10, 90, DEFAULTS.angleDeg),
      rpm: num(raw.rpm, -4000, 4500, DEFAULTS.rpm),
      cd: num(raw.cd, 0, 1.0, DEFAULTS.cd),
      clScale: num(raw.clScale, 0, 2.5, DEFAULTS.clScale),
      altitudeM: num(raw.altitudeM, 0, 4000, DEFAULTS.altitudeM),
      windMs: num(raw.windMs, -20, 20, DEFAULTS.windMs),
      sprayDeg: num(raw.sprayDeg, -90, 90, DEFAULTS.sprayDeg),
      h0: num(raw.h0, 0.2, 3.0, DEFAULTS.h0),
      wallDistanceM: num(raw.wallDistanceM, 80, 140, DEFAULTS.wallDistanceM),
      wallHeightM: num(raw.wallHeightM, 1.0, 12.0, DEFAULTS.wallHeightM),
      dragEnabled,
      spinEnabled
    };
  }

  /**
   * Simulate a single batted-ball trajectory from bat contact (x = 0, y = h0) until ground impact (y = 0).
   */
  function simulateBattedBall(rawCfg) {
    const cfg = normalizeConfig(rawCfg);
    const v0 = cfg.speedKmh / 3.6;
    const th = cfg.angleDeg * DEG;
    const rho = airDensity(cfg.altitudeM);
    const k = 0.5 * rho * BALL.area / BALL.mass;
    const cdEff = cfg.dragEnabled ? cfg.cd : 0;
    const w = (cfg.dragEnabled && cfg.spinEnabled) ? (cfg.rpm * 2 * Math.PI / 60) : 0;
    // Wind blows toward center field; only its component along the batted-ball direction is modelled
    // (the cross-wind component would drift the ball sideways and is neglected here).
    const windX = cfg.dragEnabled ? cfg.windMs * Math.cos(cfg.sprayDeg * DEG) : 0;

    let x = 0;
    let y = cfg.h0;
    let vx = v0 * Math.cos(th);
    let vy = v0 * Math.sin(th);
    let t = 0;
    const dt = 0.002;
    const sampleEvery = 10; // store path every 0.02 s

    let apexM = y;
    let apexX = x;
    let apexTimeS = 0;
    let heightAtWall = null;
    let timeAtWall = null;

    const path = [{
      t: 0,
      x: 0,
      y: cfg.h0,
      vx,
      vy,
      speedKmh: cfg.speedKmh
    }];

    function accel(vxNow, vyNow) {
      if (!cfg.dragEnabled) return [0, -G];
      const rvx = vxNow - windX;
      const rvy = vyNow;
      const s = Math.hypot(rvx, rvy);
      if (s < 1e-8) return [0, -G];
      let cl = 0;
      if (w !== 0) {
        const S = (BALL.radius * Math.abs(w)) / s;
        cl = Math.sign(w) * liftCoefficient(S, cfg.clScale);
      }
      // Drag opposes relative velocity; backspin Magnus force is perpendicular: (-rvy, +rvx)
      const ax = -k * cdEff * s * rvx - k * cl * s * rvy;
      const ay = -G - k * cdEff * s * rvy + k * cl * s * rvx;
      return [ax, ay];
    }

    let step = 0;
    const maxSteps = 12000; // up to 24 s
    while (y > 0 && step < maxSteps) {
      const [ax1, ay1] = accel(vx, vy);
      const vx2 = vx + 0.5 * dt * ax1, vy2 = vy + 0.5 * dt * ay1;
      const [ax2, ay2] = accel(vx2, vy2);
      const vx3 = vx + 0.5 * dt * ax2, vy3 = vy + 0.5 * dt * ay2;
      const [ax3, ay3] = accel(vx3, vy3);
      const vx4 = vx + dt * ax3, vy4 = vy + dt * ay3;
      const [ax4, ay4] = accel(vx4, vy4);

      const nx = x + (dt / 6) * (vx + 2 * vx2 + 2 * vx3 + vx4);
      const ny = y + (dt / 6) * (vy + 2 * vy2 + 2 * vy3 + vy4);
      const nvx = vx + (dt / 6) * (ax1 + 2 * ax2 + 2 * ax3 + ax4);
      const nvy = vy + (dt / 6) * (ay1 + 2 * ay2 + 2 * ay3 + ay4);

      if (ny > apexM) {
        apexM = ny;
        apexX = nx;
        apexTimeS = t + dt;
      }

      // Record height when crossing the outfield fence plane x = wallDistanceM
      if (heightAtWall === null && x < cfg.wallDistanceM && nx >= cfg.wallDistanceM) {
        const fracWall = (cfg.wallDistanceM - x) / Math.max(1e-9, nx - x);
        heightAtWall = y + fracWall * (ny - y);
        timeAtWall = t + fracWall * dt;
      }

      if (ny <= 0) {
        const frac = y / Math.max(1e-9, y - ny);
        x = x + frac * (nx - x);
        y = 0;
        vx = vx + frac * (nvx - vx);
        vy = vy + frac * (nvy - vy);
        t = t + frac * dt;
        path.push({
          t: +t.toFixed(4),
          x: +x.toFixed(3),
          y: 0,
          vx,
          vy,
          speedKmh: +(Math.hypot(vx, vy) * 3.6).toFixed(1)
        });
        break;
      }

      x = nx;
      y = ny;
      vx = nvx;
      vy = nvy;
      t += dt;
      step++;

      if (step % sampleEvery === 0) {
        path.push({
          t: +t.toFixed(4),
          x: +x.toFixed(3),
          y: +y.toFixed(3),
          vx,
          vy,
          speedKmh: +(Math.hypot(vx, vy) * 3.6).toFixed(1)
        });
      }
    }

    const carryM = +x.toFixed(2);
    const hangTimeS = +t.toFixed(2);
    const impactSpeedKmh = +(Math.hypot(vx, vy) * 3.6).toFixed(1);
    const isBarrel = isAngleInBarrel(cfg.speedKmh, cfg.angleDeg);
    const judge = judgeFair(carryM, cfg.sprayDeg);
    const clearsWall = judge.fair && carryM >= cfg.wallDistanceM &&
      (heightAtWall === null || heightAtWall >= cfg.wallHeightM);
    // A fair ball that reaches the wall below its top stops there; carryM is still the unobstructed carry.
    const hitsWall = judge.fair && !clearsWall && heightAtWall !== null && heightAtWall > 0;

    // Outcome classification. Fair / foul is decided first, then the type of batted ball.
    let outcome = 'OUT';
    let outcomeLabel = '外野接殺 アウト';
    if (!judge.fair) {
      if (carryM <= 0) {
        // Behind home plate (e.g. 85°–90° pop-ups pushed backward by backspin).
        if (judge.distanceFromHomeM <= FIELD.backstopM) {
          outcome = 'FOUL_POP';
          outcomeLabel = '界外高飛（本壘後方，捕手可接殺）';
        } else {
          outcome = 'FOUL_BACKSTOP';
          outcomeLabel = '界外：飛過捕手、打進本壘後方擋網';
        }
      } else if (carryM >= cfg.wallDistanceM) {
        outcome = 'FOUL_HR';
        outcomeLabel = '大號界外（從標竿外側飛出）ファウル';
      } else {
        outcome = 'FOUL';
        outcomeLabel = '界外球 ファウル';
      }
    } else if (clearsWall) {
      outcome = 'HR';
      outcomeLabel = '全壘打 ホームラン';
    } else if (hitsWall) {
      outcome = 'WALL';
      outcomeLabel = '打中全壘打牆 フェンス直撃';
    } else if (cfg.angleDeg >= 55 || (carryM < 52 && cfg.angleDeg >= 38)) {
      outcome = 'POPUP';
      outcomeLabel = '沖天炮高飛接殺 アウト';
    } else if (hangTimeS <= 3.35 && carryM >= 38 && cfg.angleDeg <= 21) {
      outcome = 'HIT';
      outcomeLabel = '平飛／穿越安打 ヒット';
    } else if (cfg.angleDeg < 5) {
      outcome = 'GROUNDER';
      outcomeLabel = '滾地／強襲球';
    }

    return {
      config: cfg,
      carryM,
      hangTimeS,
      apexM: +apexM.toFixed(2),
      apexX: +apexX.toFixed(2),
      apexTimeS: +apexTimeS.toFixed(2),
      impactSpeedKmh,
      heightAtWall: heightAtWall !== null ? +heightAtWall.toFixed(2) : null,
      clearsWall,
      wallHitTimeS: hitsWall ? +timeAtWall.toFixed(3) : null,
      isBarrel,
      isFair: judge.fair,
      landingX: judge.landingX,
      landingZ: judge.landingZ,
      landingAngleDeg: judge.landingAngleDeg,
      outcome,
      outcomeLabel,
      airDensity: +rho.toFixed(4),
      path
    };
  }

  /**
   * Compare all 3 physical models at the same launch conditions:
   * - full:     Gravity + Air Drag + Backspin Magnus Lift
   * - dragOnly: Gravity + Air Drag (no spin)
   * - vacuum:   Gravity only (no air resistance, textbook parabola)
   */
  function compareModels(rawCfg) {
    const base = normalizeConfig(rawCfg);
    const full = simulateBattedBall({ ...base, dragEnabled: true, spinEnabled: true });
    const dragOnly = simulateBattedBall({ ...base, dragEnabled: true, spinEnabled: false });
    const vacuum = simulateBattedBall({ ...base, dragEnabled: false, spinEnabled: false });
    return {
      full,
      dragOnly,
      vacuum,
      dragLossM: +(vacuum.carryM - dragOnly.carryM).toFixed(1),
      spinGainM: +(full.carryM - dragOnly.carryM).toFixed(1),
      netAeroLossM: +(vacuum.carryM - full.carryM).toFixed(1)
    };
  }

  /**
   * The same swing in every park. Each park uses its own altitude, and domes have no wind.
   */
  function compareParks(rawCfg) {
    const base = normalizeConfig(rawCfg);
    return PARKS.map((park) => {
      const wall = wallAt(park, base.sprayDeg);
      const sim = simulateBattedBall({
        ...base,
        altitudeM: park.altitudeM,
        windMs: park.dome ? 0 : base.windMs,
        wallDistanceM: wall.distanceM,
        wallHeightM: wall.heightM
      });
      return {
        id: park.id,
        wall,
        carryM: sim.carryM,
        heightAtWall: sim.heightAtWall,
        outcome: sim.outcome,
        shortM: +(wall.distanceM - sim.carryM).toFixed(1)
      };
    });
  }

  /**
   * Sweep launch angles from 0° to maxAngle (default 90°) for all 3 models.
   * Includes 60°~90° high pop-ups and backward-looping trajectories.
   */
  function sweepAngles(rawCfg, maxAngle, step) {
    const base = normalizeConfig(rawCfg);
    const hi = maxAngle !== undefined ? clamp(maxAngle, 30, 90) : 90;
    const dStep = step || 1;
    const angles = [];
    const full = [];
    const dragOnly = [];
    const vacuum = [];

    let bestFull = { angleDeg: 0, carryM: -Infinity, apexM: 0, hangTimeS: 0 };
    let bestDrag = { angleDeg: 0, carryM: -Infinity, apexM: 0, hangTimeS: 0 };
    let bestVac = { angleDeg: 0, carryM: -Infinity, apexM: 0, hangTimeS: 0 };

    for (let deg = 0; deg <= hi; deg += dStep) {
      angles.push(deg);
      const rFull = simulateBattedBall({ ...base, angleDeg: deg, dragEnabled: true, spinEnabled: true });
      const rDrag = simulateBattedBall({ ...base, angleDeg: deg, dragEnabled: true, spinEnabled: false });
      const rVac = simulateBattedBall({ ...base, angleDeg: deg, dragEnabled: false, spinEnabled: false });

      full.push(rFull);
      dragOnly.push(rDrag);
      vacuum.push(rVac);

      if (rFull.carryM > bestFull.carryM) {
        bestFull = { angleDeg: deg, carryM: rFull.carryM, apexM: rFull.apexM, hangTimeS: rFull.hangTimeS };
      }
      if (rDrag.carryM > bestDrag.carryM) {
        bestDrag = { angleDeg: deg, carryM: rDrag.carryM, apexM: rDrag.apexM, hangTimeS: rDrag.hangTimeS };
      }
      if (rVac.carryM > bestVac.carryM) {
        bestVac = { angleDeg: deg, carryM: rVac.carryM, apexM: rVac.apexM, hangTimeS: rVac.hangTimeS };
      }
    }

    return {
      angles,
      full,
      dragOnly,
      vacuum,
      barrel: barrelZone(base.speedKmh),
      optimal: {
        full: bestFull,
        dragOnly: bestDrag,
        vacuum: bestVac
      }
    };
  }

  /**
   * Storyboard chapters matching the IG Reel (@sports_kaibogaku) + 60°~90° Pop-up Physics.
   */
  const STORY_CHAPTERS = [
    {
      id: 'intro',
      badge: 'スロー ×1/8',
      title: '全壘打的甜蜜仰角，只有區區 4 度？',
      subtitle: '打球初速 158 km/h（98 mph）· MLB Statcast 數據與空氣動力模擬',
      mode: 'single',
      camera: 'batter',
      timeScale: 0.18,
      durationS: 4.5,
      config: { speedKmh: 158, angleDeg: 28, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'deg10',
      badge: 'ヒット（安打）',
      title: '10 度：太低了',
      subtitle: '83 m · 滯空 2.6 秒。靠後旋馬格努斯升力雖比真空（72m）還遠，但平飛落地形成一壘安打。',
      mode: 'single',
      camera: 'stadium',
      timeScale: 1.0,
      durationS: 4.2,
      config: { speedKmh: 158, angleDeg: 10, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'deg45',
      badge: 'アウト · 早送り ×1.5',
      title: '45 度：太高了？（空氣阻力吃掉 94 公尺！）',
      subtitle: '真空中 45° 可飛 197m 最遠；但真實空氣阻力讓球在最高點嚴重失速，103 m · 滯空 6.3 秒被外野手接殺！',
      mode: 'single',
      camera: 'stadium',
      timeScale: 1.5,
      durationS: 5.2,
      config: { speedKmh: 158, angleDeg: 45, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'deg28',
      badge: 'ホームラン（全壘打）',
      title: '28 度：飛進 114m 外野看台！',
      subtitle: '兼顧水平穿透力與後旋升力，滯空 5.0 秒直接越過 110m 全壘打牆！',
      mode: 'single',
      camera: 'stadium',
      timeScale: 1.0,
      durationS: 5.8,
      config: { speedKmh: 158, angleDeg: 28, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'popup60_90',
      badge: '60°～90° 沖天炮奇觀',
      title: '60～90 度：沖天炮為何會「往本壘後方倒退」？',
      subtitle: '80°～90° 時上升段的後旋馬格努斯力（ω×v）把球推向捕手後方：85° 落在本壘後 7m（界外，捕手可接），90° 落在 23m 外、越過 18.3m 擋網！',
      mode: 'fan',
      fanRange: [0, 90],
      highlightRange: [60, 90],
      camera: 'side',
      timeScale: 1.4,
      durationS: 6.5,
      config: { speedKmh: 158, angleDeg: 85, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'fan158',
      badge: '26～30° バレル（Barrel）',
      title: '0～90 度全部打出：這 4 度就是「Barrel」',
      subtitle: '158 km/h 時，MLB 定義打擊率 .500、長打率 1.500 以上的黃金甜蜜區僅有 26°～30°（寬度 4 度）！',
      mode: 'fan',
      fanRange: [0, 90],
      camera: 'stadium',
      timeScale: 1.3,
      durationS: 6.0,
      config: { speedKmh: 158, angleDeg: 28, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'speed161',
      badge: '161 km/h：24～33°',
      title: '打得更快一點？161 km/h（100 mph）',
      subtitle: '初速只加 3 km/h，克服空氣阻力的餘裕大增，Barrel 甜蜜區從 4 度擴張為 24°～33°（9 度寬）！',
      mode: 'fan',
      fanRange: [0, 90],
      camera: 'stadium',
      timeScale: 1.3,
      durationS: 5.2,
      config: { speedKmh: 161, angleDeg: 28, rpm: 1260, altitudeM: 0, windMs: 0 }
    },
    {
      id: 'speed187',
      badge: '187 km/h：8～50°（大谷翔平級）',
      title: '187 km/h（116 mph）：8～50 度全都是 Barrel！',
      subtitle: '全壘打＝初速 × 仰角。擊球初速越快，空氣阻力下允許的仰角容錯範圍就越寬廣！',
      mode: 'fan',
      fanRange: [0, 90],
      camera: 'stadium',
      timeScale: 1.3,
      durationS: 6.0,
      config: { speedKmh: 187, angleDeg: 28, rpm: 1260, altitudeM: 0, windMs: 0 }
    }
  ];

  return {
    BALL,
    G,
    DEFAULTS,
    FIELD,
    PARKS,
    getPark,
    wallAt,
    compareParks,
    STORY_CHAPTERS,
    airDensity,
    liftCoefficient,
    barrelZone,
    isAngleInBarrel,
    judgeFair,
    normalizeConfig,
    simulateBattedBall,
    compareModels,
    sweepAngles
  };
});
