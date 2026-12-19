/**
 * physics.js — 第一性原理潮汐與萬有引力物理引擎
 * 嚴格採用 SI 單位制與天文黃道座標系（右手座標系：Y 軸為黃道北極，X 軸指向春分點）
 */

export const CONSTANTS = {
  G: 6.67430e-11,          // 萬有引力常數 (m^3 kg^-1 s^-2)
  M_EARTH: 5.9722e24,      // 地球質量 (kg)
  R_EARTH: 6.371e6,        // 地球平均半徑 (m)
  G_SURFACE: 9.80665,      // 地表標準重力加速度 (m/s^2)

  M_MOON: 7.342e22,        // 月球質量 (kg)
  D_MOON: 3.844e8,         // 地月平均距離 (m)

  M_SUN: 1.9885e30,        // 太陽質量 (kg)
  D_SUN: 1.4959787e11,     // 日地平均距離 1 AU (m)

  OBLIQUITY_DEG: 23.439,   // 黃赤交角 (°)
  MOON_INCLINATION_DEG: 5.145, // 白道面與黃道面傾角 (°)

  TROPICAL_YEAR_DAYS: 365.2422,
  SIDEREAL_MONTH_DAYS: 27.32166,
  SYNODIC_MONTH_DAYS: 29.53059,
};

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const OBLIQUITY = CONSTANTS.OBLIQUITY_DEG * DEG2RAD;
const MOON_INC = CONSTANTS.MOON_INCLINATION_DEG * DEG2RAD;

// 基準參考時刻：2026-03-20 12:00 UTC（春分點附近，太陽黃經 λ_s = 0°）
// 使用固定基準時間使太陽黃經、季節與月相演進完全一致
const VERNAL_EQUINOX_UTC_MS = Date.UTC(2026, 2, 20, 14, 46, 0);
// 2026-03-19 01:23 UTC 為朔（新月），距春分約 -1.557 天
const NEW_MOON_REF_UTC_MS = Date.UTC(2026, 2, 19, 1, 23, 0);

/**
 * 向量工具（純陣列 / 物件計算，避免依賴 Three.js）
 */
export function vec3(x = 0, y = 0, z = 0) {
  return { x, y, z };
}
export function add3(a, b) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
export function sub3(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
export function scale3(v, s) {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}
export function dot3(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
export function len3(v) {
  return Math.hypot(v.x, v.y, v.z);
}
export function norm3(v) {
  const l = len3(v) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/**
 * 地球自轉軸與赤道正交基底（慣性黃道座標系）
 * Y = 黃道北極, X = 春分點 (λ=0°), -Z = 夏至點 (λ=90°), +Z = 冬至點 (λ=270°)
 * 北極軸在夏至時向太陽 (-Z) 傾斜 23.44°，冬至時背離太陽 (+Z) 傾斜 23.44°
 */
export const EARTH_BASIS = {
  e1: { x: 1, y: 0, z: 0 },
  e2: { x: 0, y: -Math.sin(OBLIQUITY), z: -Math.cos(OBLIQUITY) },
  northPole: { x: 0, y: Math.cos(OBLIQUITY), z: -Math.sin(OBLIQUITY) },
};

/**
 * 由黃經 λ、黃緯 β 轉為慣性座標系單位向量（從黃道北極俯視為逆時針）
 */
export function eclipticToUnitVec(lambdaRad, betaRad = 0) {
  const cb = Math.cos(betaRad);
  return {
    x: cb * Math.cos(lambdaRad),
    y: Math.sin(betaRad),
    z: -cb * Math.sin(lambdaRad),
  };
}

/**
 * 計算指定時刻（UTC 毫秒）的天文幾何狀態
 */
export function computeAstronomy(utcMs) {
  const daysSinceEquinox = (utcMs - VERNAL_EQUINOX_UTC_MS) / 86400000;
  const daysSinceNewMoon = (utcMs - NEW_MOON_REF_UTC_MS) / 86400000;

  // 太陽黃經 λ_sun (rad)
  const sunLon = ((daysSinceEquinox / CONSTANTS.TROPICAL_YEAR_DAYS) * 2 * Math.PI) % (2 * Math.PI);
  const sunLonNorm = (sunLon + 2 * Math.PI) % (2 * Math.PI);
  const sunDir = eclipticToUnitVec(sunLonNorm, 0);

  // 月相角（地心黃經差 Δλ = λ_moon - λ_sun）
  const phaseCycle = ((daysSinceNewMoon / CONSTANTS.SYNODIC_MONTH_DAYS) % 1 + 1) % 1; // 0=朔, 0.25=上弦, 0.5=望, 0.75=下弦
  const moonLon = (sunLonNorm + phaseCycle * 2 * Math.PI) % (2 * Math.PI);

  // 白道傾角 5.145°（設升交點於 λ_node = 0° 以清晰呈現南北赤緯變化）
  const moonLat = Math.asin(Math.sin(MOON_INC) * Math.sin(moonLon));
  const moonDir = eclipticToUnitVec(moonLon, moonLat);

  // 地球自轉角：以太陽時對齊，確保 12:00 UTC 時本初子午線正對太陽
  const d = new Date(utcMs);
  const utcHours =
    d.getUTCHours() +
    d.getUTCMinutes() / 60 +
    d.getUTCSeconds() / 3600 +
    d.getUTCMilliseconds() / 3600000;
  const gmstRad = sunLonNorm + ((utcHours - 12) / 24) * 2 * Math.PI;

  // 太陽與月球的赤緯（相對於地球赤道面）
  const sunDeclDeg = Math.asin(dot3(sunDir, EARTH_BASIS.northPole)) * RAD2DEG;
  const moonDeclDeg = Math.asin(dot3(moonDir, EARTH_BASIS.northPole)) * RAD2DEG;

  // 日月夾角
  const elongationRad = Math.acos(Math.max(-1, Math.min(1, dot3(sunDir, moonDir))));
  const elongationDeg = elongationRad * RAD2DEG;

  return {
    utcMs,
    sunLon: sunLonNorm,
    moonLon,
    moonLat,
    sunDir,
    moonDir,
    gmstRad,
    phaseCycle,
    lunarAgeDays: phaseCycle * CONSTANTS.SYNODIC_MONTH_DAYS,
    sunDeclDeg,
    moonDeclDeg,
    elongationDeg,
  };
}

/**
 * 計算地表觀測點（緯度 latDeg, 東經 lonDeg）在慣性座標系的單位向量
 */
export function observerUnitVec(gmstRad, latDeg, lonDeg) {
  const phi = latDeg * DEG2RAD;
  const alpha = gmstRad + lonDeg * DEG2RAD;
  const cPhi = Math.cos(phi);
  const sPhi = Math.sin(phi);
  const cA = Math.cos(alpha);
  const sA = Math.sin(alpha);
  return {
    x: cPhi * (cA * EARTH_BASIS.e1.x + sA * EARTH_BASIS.e2.x) + sPhi * EARTH_BASIS.northPole.x,
    y: cPhi * (cA * EARTH_BASIS.e1.y + sA * EARTH_BASIS.e2.y) + sPhi * EARTH_BASIS.northPole.y,
    z: cPhi * (cA * EARTH_BASIS.e1.z + sA * EARTH_BASIS.e2.z) + sPhi * EARTH_BASIS.northPole.z,
  };
}

/**
 * 真實牛頓萬有引力（n=2）的 SI 物理量基準
 * 平衡潮振幅基準 A_i = (1/2) * (M_i / M_E) * (R_E / d_i)^3 * R_E
 * 滿潮(+2A_i) 與 乾潮(-A_i) 的總潮差為 3 A_i
 */
export const NEWTON_BENCHMARK = (() => {
  const { G, M_EARTH, R_EARTH, M_MOON, D_MOON, M_SUN, D_SUN } = CONSTANTS;

  const gMoonCenter = (G * M_MOON) / (D_MOON * D_MOON); // ~3.32e-5 m/s^2
  const gSunCenter = (G * M_SUN) / (D_SUN * D_SUN);     // ~5.93e-3 m/s^2

  const aTidalMoonMax = (2 * G * M_MOON * R_EARTH) / Math.pow(D_MOON, 3); // ~1.10e-6 m/s^2
  const aTidalSunMax = (2 * G * M_SUN * R_EARTH) / Math.pow(D_SUN, 3);    // ~5.05e-7 m/s^2

  // 平衡潮特徵尺度 A_i (使 η(θ) = A_i * (3 cos²θ - 1)，積分體積嚴格守恆為 0)
  const ampMoonMeters = 0.5 * (M_MOON / M_EARTH) * Math.pow(R_EARTH / D_MOON, 3) * R_EARTH; // ~0.1783 m -> 潮差 0.535 m
  const ampSunMeters = 0.5 * (M_SUN / M_EARTH) * Math.pow(R_EARTH / D_SUN, 3) * R_EARTH;    // ~0.0819 m -> 潮差 0.246 m

  return {
    gMoonCenter,
    gSunCenter,
    forceRatioSunToMoon: gSunCenter / gMoonCenter,           // ~178.82
    aTidalMoonMax,
    aTidalSunMax,
    tidalRatioSunToMoon: aTidalSunMax / aTidalMoonMax,       // ~0.4595
    tidalRatioMoonToSun: aTidalMoonMax / aTidalSunMax,       // ~2.176
    ampMoonMeters,
    ampSunMeters,
    rangeMoonMeters: 3 * ampMoonMeters, // 0.535 m
    rangeSunMeters: 3 * ampSunMeters,   // 0.246 m
  };
})();

/**
 * 針對一般化引力定律 F ∝ M / r^n（n ∈ {0, 1, 2, 3}）計算太陽與月球的物理比值與潮汐權重
 * - n = 0：均勻引力場（處處加速度相等）→ 引潮力嚴格為 0，潮汐完全消失！
 * - n = 1：F ∝ 1/r → 引潮力 ∝ M/r²，太陽引潮力反超月球 178.8 倍！
 * - n = 2：真實牛頓萬有引力 F ∝ 1/r² → 引潮力 ∝ M/r³，月球(1.00) 勝過太陽(0.46)，同時存在大潮/小潮！
 * - n = 3：F ∝ 1/r³ → 引潮力 ∝ M/r⁴，太陽引潮力僅剩月球的 0.12%，大潮/小潮差異幾乎消失！
 */
export function getGravityLawMetrics(exponentN) {
  const { M_SUN, M_MOON, D_SUN, D_MOON } = CONSTANTS;
  const massRatio = M_SUN / M_MOON;       // 2.7084e7
  const distRatio = D_MOON / D_SUN;       // 2.569555e-3

  if (exponentN === 0) {
    return {
      exponentN: 0,
      lawLabel: 'F = 常數（均勻引力場）',
      tidalLawLabel: 'a_tidal = 0（無引力梯度）',
      forceRatioSunToMoon: massRatio, // 若質量成正比但無距離衰減
      tidalRatioSunToMoon: 0,
      lunarDisplayWeight: 0,
      solarDisplayWeight: 0,
      ampMoonMeters: 0,
      ampSunMeters: 0,
      springNeapRatio: 1,
      verdict: '均勻引力場中，地球各處與地心獲得完全相同的加速度，扣掉公轉加速度後淨引潮力處處為零——海洋呈完美球體，完全不會有潮汐！',
    };
  }

  const forceRatioSunToMoon = massRatio * Math.pow(distRatio, exponentN);
  const tidalRatioSunToMoon = massRatio * Math.pow(distRatio, exponentN + 1);

  // 視覺顯示權重：保持主導天體的潮汐隆起為 1.0（n=2 時月球=1.0, 太陽=0.4595）
  let lunarDisplayWeight, solarDisplayWeight;
  if (tidalRatioSunToMoon <= 1) {
    lunarDisplayWeight = 1.0;
    solarDisplayWeight = tidalRatioSunToMoon;
  } else {
    solarDisplayWeight = 1.0;
    lunarDisplayWeight = 1.0 / tidalRatioSunToMoon;
  }

  const springAmp = lunarDisplayWeight + solarDisplayWeight;
  const neapAmp = Math.abs(lunarDisplayWeight - solarDisplayWeight);
  const springNeapRatio = neapAmp > 1e-6 ? springAmp / neapAmp : Infinity;

  // 等效公尺尺度（以 n=2 為真實基準，其餘次方按主導天體縮放以便對比潮位曲線）
  const baseScale = NEWTON_BENCHMARK.ampMoonMeters;
  const ampMoonMeters = exponentN === 2 ? NEWTON_BENCHMARK.ampMoonMeters : baseScale * lunarDisplayWeight;
  const ampSunMeters = exponentN === 2 ? NEWTON_BENCHMARK.ampSunMeters : baseScale * solarDisplayWeight;

  let verdict = '';
  if (exponentN === 1) {
    verdict = `若引力為 1/r，太陽引潮力將是月球的 ${tidalRatioSunToMoon.toFixed(1)} 倍！潮峰會死鎖在太陽方向（每天固定正午與午夜滿潮），不會出現「每日推遲 50 分鐘」的月球潮汐週期。`;
  } else if (exponentN === 2) {
    verdict = `真實牛頓萬有引力（1/r²）：太陽引力雖是月球的 179 倍，但引潮力與距離立方成反比（1/r³），月球反超太陽 2.18 倍，同時保留顯著的大潮／小潮（2.7 : 1）——與地球觀測完全吻合！`;
  } else if (exponentN === 3) {
    verdict = `若引力為 1/r³，引潮力隨 1/r⁴ 急劇衰減，太陽潮僅剩月球的 ${(tidalRatioSunToMoon * 100).toFixed(2)}%！地球將幾乎沒有初一／十五大潮與上下弦小潮的差異，與觀測矛盾。`;
  }

  return {
    exponentN,
    lawLabel: `F ∝ M / r${exponentN === 1 ? '' : exponentN === 2 ? '²' : '³'}`,
    tidalLawLabel: `a_tidal ∝ M / r${exponentN + 1 === 2 ? '²' : exponentN + 1 === 3 ? '³' : '⁴'}`,
    forceRatioSunToMoon,
    tidalRatioSunToMoon,
    lunarDisplayWeight,
    solarDisplayWeight,
    ampMoonMeters,
    ampSunMeters,
    springNeapRatio,
    verdict,
  };
}

/**
 * 計算地表單位向量 rHat 處的平衡潮位高度（公尺）
 * 嚴格滿足球面積分為 0（海水總體積守恆）：η_i(r̂) = A_i * (3 (r̂·û_i)² - 1)
 */
export function computeTidalElevation(rHat, sunDir, moonDir, { includeMoon = true, includeSun = true, exponentN = 2 } = {}) {
  const law = getGravityLawMetrics(exponentN);
  if (exponentN === 0) {
    return { lunar: 0, solar: 0, total: 0 };
  }

  const cosM = dot3(rHat, moonDir);
  const cosS = dot3(rHat, sunDir);

  const lunar = includeMoon ? law.ampMoonMeters * (3 * cosM * cosM - 1) : 0;
  const solar = includeSun ? law.ampSunMeters * (3 * cosS * cosS - 1) : 0;

  return {
    lunar,
    solar,
    total: lunar + solar,
  };
}

/**
 * 計算地表某點 rHat 處的：
 * 1. 月球引力向量 g(r)（歸一化視覺尺度，真實反映近月大、遠月小）
 * 2. 地心公轉等價慣性力 -g_0（處處完全相等、平行！）
 * 3. 引潮力向量 a_tidal = g(r) - g_0
 * 4. 引潮力的法向（徑向）分量與切向（水平推水力 Tractive Force）分量
 *
 * 為讓學生在 3D 畫面一眼看清「引力梯度」與「向量相減」，使用教學用有效距離比 ε_vis = R / d_vis
 * 計算精確的向量差，當 n = 0 時強制為均勻引力場（g(r) = g_0, a_tidal = 0）。
 */
export function computeTidalVectorsAtPoint(rHat, bodyDir, exponentN = 2, epsVis = 0.22) {
  // 地心處的引力向量 g_0 = +1.0 * bodyDir
  const gCenter = { x: bodyDir.x, y: bodyDir.y, z: bodyDir.z };
  // 地心公轉慣性力（處處相等且平行）：f_inertial = -g_0
  const fInertial = scale3(gCenter, -1);

  if (exponentN === 0) {
    return {
      gLocal: { ...gCenter },
      fInertial,
      aTidal: vec3(0, 0, 0),
      aRadial: vec3(0, 0, 0),
      aTangential: vec3(0, 0, 0),
    };
  }

  // 精確計算相對位置 Δ = (1/ε_vis) û - r̂，並歸一化使地心引力大小為 1.0
  const d = 1.0 / epsVis;
  const delta = {
    x: d * bodyDir.x - rHat.x,
    y: d * bodyDir.y - rHat.y,
    z: d * bodyDir.z - rHat.z,
  };
  const dist = len3(delta);
  // g(r) = (d^n / dist^(n+1)) * delta
  const factor = Math.pow(d, exponentN) / Math.pow(dist, exponentN + 1);
  const gLocal = scale3(delta, factor);

  // 引潮力 = g(r) + (-g_0) = g(r) - g_0
  const aTidal = sub3(gLocal, gCenter);

  // 分解為徑向（法向）與切向（水平引潮力）
  const radialScalar = dot3(aTidal, rHat);
  const aRadial = scale3(rHat, radialScalar);
  const aTangential = sub3(aTidal, aRadial);

  return {
    gLocal,
    fInertial,
    aTidal,
    aRadial,
    aTangential,
  };
}

/**
 * 依月相週期回傳中文月相與潮汐狀態名稱
 */
export function describeLunarPhase(phaseCycle) {
  const p = ((phaseCycle % 1) + 1) % 1;
  let phaseName = '朔（新月）';
  let tideType = '大潮（Spring Tide）';
  let isSpring = false;
  let isNeap = false;

  if (p < 0.0625 || p >= 0.9375) {
    phaseName = '朔（新月）';
    tideType = '大潮（Spring Tide）';
    isSpring = true;
  } else if (p < 0.1875) {
    phaseName = '眉月';
    tideType = '中潮（趨近小潮）';
  } else if (p < 0.3125) {
    phaseName = '上弦月';
    tideType = '小潮（Neap Tide）';
    isNeap = true;
  } else if (p < 0.4375) {
    phaseName = '盈凸月';
    tideType = '中潮（趨近大潮）';
  } else if (p < 0.5625) {
    phaseName = '望（滿月）';
    tideType = '大潮（Spring Tide）';
    isSpring = true;
  } else if (p < 0.6875) {
    phaseName = '虧凸月';
    tideType = '中潮（趨近小潮）';
  } else if (p < 0.8125) {
    phaseName = '下弦月';
    tideType = '小潮（Neap Tide）';
    isNeap = true;
  } else {
    phaseName = '殘月';
    tideType = '中潮（趨近大潮）';
  }

  return { phaseName, tideType, isSpring, isNeap };
}

/**
 * 常用天文預設時刻（2026年，UTC 毫秒）
 */
export const PRESET_DATES = {
  springNew: Date.UTC(2026, 2, 19, 4, 0, 0),     // 朔・大潮（春分前夕，赤緯近 0°）
  neapFirst: Date.UTC(2026, 2, 26, 13, 0, 0),    // 上弦・小潮
  springFull: Date.UTC(2026, 3, 2, 16, 0, 0),    // 望・大潮
  winterSolstice: Date.UTC(2026, 11, 21, 1, 0, 0), // 冬至（北極背離太陽 23.5°，顯著日潮不等）
  summerSolstice: Date.UTC(2026, 5, 21, 4, 0, 0),  // 夏至（北極朝向太陽 23.5°）
  equinox: Date.UTC(2026, 2, 20, 4, 0, 0),         // 春分（太陽直射赤道）
};

/**
 * 預設定義的觀測點
 */
export const OBSERVER_LOCATIONS = [
  { id: 'taiwan', name: '臺灣（23.5°N）', lat: 23.5, lon: 121.0 },
  { id: 'equator', name: '赤道（0°）', lat: 0.0, lon: 121.0 },
  { id: 'highlat', name: '高緯度（60°N）', lat: 60.0, lon: 121.0 },
  { id: 'south', name: '雪梨（33.9°S）', lat: -33.9, lon: 151.2 },
];
