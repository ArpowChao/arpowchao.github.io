import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  CONSTANTS,
  EARTH_BASIS,
  OBSERVER_LOCATIONS,
  PRESET_DATES,
  computeAstronomy,
  computeTidalElevation,
  computeTidalVectorsAtPoint,
  describeLunarPhase,
  getGravityLawMetrics,
  observerUnitVec,
} from './physics.js';

// ============================================================================
// 1. 模擬狀態管理
// ============================================================================
const state = {
  // 預設起始於 2026 冬至前夕（12月19日 09:00 CST = 01:00 UTC），呈現明顯黃赤交角與日潮不等
  utcMs: Date.UTC(2026, 11, 19, 1, 0, 0),
  playing: true,
  hoursPerSecond: 2.0, // 預設每秒推進 2 小時（12 秒完成一天自轉）
  timeDirection: 1,    // 1 = 正轉, -1 = 倒轉

  exponentN: 2,        // 萬有引力次方：0(均勻), 1(1/r), 2(真實 1/r²), 3(1/r³)
  enableMoon: true,
  enableSun: true,

  showCombined: true,
  showLunarShell: true,
  showSolarShell: true,

  showVecGravity: false,
  showVecInertial: false,
  showVecTidal: true,
  showVecTractive: false,

  exaggeration: 1.0,
  location: OBSERVER_LOCATIONS[0], // 預設：臺灣 (23.5°N)
  cameraMode: 'default',
  proofStep: 1, // 1: 近大遠小, 2: 扣掉地心, 3: 雙面凸起
};

const SCENE_SCALE = {
  EARTH_R: 2.0,
  OCEAN_BASE_R: 2.15,
  MOON_ORBIT_R: 9.2,
  SUN_ORBIT_R: 22.0,
  MOON_R: 0.54,
  SUN_R: 1.55,
};

// ============================================================================
// 2. Three.js 場景、燈光與攝影機初始化
// ============================================================================
const canvas = document.getElementById('scene-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050814);

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 300);
camera.position.set(15.5, 10.2, 11.0);

function updateCameraViewOffset() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const drawerEl = document.getElementById('control-drawer');
  const isExpandedDesktop = w > 960 && drawerEl && !drawerEl.classList.contains('collapsed');
  if (isExpandedDesktop) {
    // 將 3D 光學中心略往左移，避開右側控制面板，讓地球與力向量完整呈現於左側開闊畫布
    camera.setViewOffset(w, h, Math.round(w * 0.085), 0, w, h);
  } else {
    camera.clearViewOffset();
  }
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
updateCameraViewOffset();

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 4.2;
controls.maxDistance = 45;
controls.addEventListener('start', () => {
  if (state.cameraMode !== 'default') {
    state.cameraMode = 'default';
    syncCameraButtons();
  }
});

// 太陽真實方向光（確保地球晝夜與月相嚴格吻合太陽方位）
const sunLight = new THREE.DirectionalLight(0xfff7e6, 2.5);
scene.add(sunLight);

// 柔和環境光（讓背陽面大陸輪廓與向量仍清晰可見）
const ambientLight = new THREE.AmbientLight(0x4a6491, 0.65);
scene.add(ambientLight);

// ============================================================================
// 3. 星空背景
// ============================================================================
function createStarfield() {
  const count = 1800;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 70 + Math.random() * 90;
    const u = Math.random() * 2 - 1;
    const phi = Math.random() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    positions[i * 3] = r * s * Math.cos(phi);
    positions[i * 3 + 1] = r * u;
    positions[i * 3 + 2] = r * s * Math.sin(phi);

    const tint = Math.random();
    const c = new THREE.Color();
    if (tint < 0.2) c.setRGB(0.75, 0.86, 1.0);
    else if (tint < 0.35) c.setRGB(1.0, 0.93, 0.8);
    else c.setRGB(0.92, 0.95, 1.0);
    const bright = 0.45 + Math.random() * 0.55;
    colors[i * 3] = c.r * bright;
    colors[i * 3 + 1] = c.g * bright;
    colors[i * 3 + 2] = c.b * bright;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({ size: 0.36, vertexColors: true, transparent: true, opacity: 0.9 });
  return new THREE.Points(geo, mat);
}
scene.add(createStarfield());

// ============================================================================
// 4. 程序化高解析地球與月球紋理（零外部依賴、無 CORS 問題）
// ============================================================================
function createEarthTexture() {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');

  // 海洋底色
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#1e4a7a');
  grad.addColorStop(0.15, '#19548c');
  grad.addColorStop(0.5, '#1b649f');
  grad.addColorStop(0.85, '#19548c');
  grad.addColorStop(1.0, '#1e4a7a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // 經緯度座標轉畫布像素：u = (lon + 180) / 360, v = (90 - lat) / 180
  const px = (lon) => ((lon + 180) / 360) * w;
  const py = (lat) => ((90 - lat) / 180) * h;

  // 經緯格線
  ctx.strokeStyle = 'rgba(148, 210, 255, 0.14)';
  ctx.lineWidth = 1;
  for (let lon = -150; lon <= 180; lon += 30) {
    ctx.beginPath();
    ctx.moveTo(px(lon), 0);
    ctx.lineTo(px(lon), h);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    ctx.beginPath();
    ctx.moveTo(0, py(lat));
    ctx.lineTo(w, py(lat));
    ctx.stroke();
  }

  // 赤道與南北回歸線虛線
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, py(0));
  ctx.lineTo(w, py(0));
  ctx.stroke();

  ctx.strokeStyle = 'rgba(250, 204, 21, 0.28)';
  ctx.lineWidth = 1.1;
  for (const tropic of [23.44, -23.44]) {
    ctx.beginPath();
    ctx.moveTo(0, py(tropic));
    ctx.lineTo(w, py(tropic));
    ctx.stroke();
  }
  ctx.restore();

  // 繪製簡潔精準的教學用世界大陸輪廓
  function drawLand(poly, fill = '#529a5e') {
    ctx.beginPath();
    poly.forEach(([lon, lat], idx) => {
      if (idx === 0) ctx.moveTo(px(lon), py(lat));
      else ctx.lineTo(px(lon), py(lat));
    });
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = 'rgba(187, 247, 208, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // 歐亞大陸
  drawLand([
    [-9, 36], [-9, 43], [2, 51], [10, 56], [20, 65], [40, 68], [75, 73],
    [115, 73], [150, 68], [170, 64], [160, 55], [142, 54], [135, 43],
    [129, 35], [122, 37], [120, 31], [121, 24], [114, 22], [108, 20],
    [109, 12], [103, 2], [99, 8], [96, 16], [88, 22], [77, 8], [72, 20],
    [66, 25], [56, 26], [48, 29], [44, 13], [35, 29], [27, 37], [15, 38], [5, 43],
  ]);

  // 臺灣（明確標繪於 23.5°N, 121°E）
  drawLand([[120.2, 22.0], [121.0, 21.9], [121.9, 25.1], [121.0, 25.2], [120.1, 23.5]], '#68c477');

  // 日本群島
  drawLand([[130, 31], [136, 34], [141, 36], [145, 43], [141, 45], [138, 39], [132, 34]]);

  // 菲律賓與印尼
  drawLand([[120, 18], [123, 14], [126, 7], [122, 7], [120, 14]]);
  drawLand([[96, 5], [105, -6], [118, -8], [115, -3], [104, 1]]);
  drawLand([[110, 1], [118, 5], [119, -3], [111, -3]]);

  // 澳洲
  drawLand([
    [114, -22], [123, -16], [131, -12], [136, -12], [142, -11],
    [153, -27], [150, -37], [138, -35], [129, -32], [115, -34], [113, -26],
  ], '#c29b61');

  // 紐西蘭
  drawLand([[172, -35], [178, -38], [170, -46], [167, -45]]);

  // 非洲
  drawLand([
    [-17, 15], [-6, 35], [10, 37], [25, 32], [33, 31], [43, 12],
    [51, 11], [41, -3], [35, -24], [20, -35], [15, -26], [9, 4], [-5, 5], [-16, 11],
  ], '#7ea358');

  // 馬達加斯加
  drawLand([[44, -25], [47, -25], [50, -13], [47, -14]], '#7ea358');

  // 北美洲
  drawLand([
    [-166, 65], [-140, 70], [-95, 70], [-65, 60], [-55, 52], [-66, 44],
    [-81, 25], [-90, 29], [-97, 26], [-95, 18], [-84, 10], [-92, 14],
    [-105, 20], [-117, 32], [-124, 48], [-138, 59], [-160, 56],
  ]);

  // 格陵蘭
  drawLand([[-52, 60], [-42, 60], [-20, 72], [-25, 82], [-58, 78]], '#d6e6f2');

  // 南美洲
  drawLand([
    [-78, 9], [-62, 10], [-50, 0], [-35, -7], [-40, -22], [-54, -35],
    [-68, -54], [-74, -50], [-71, -18], [-81, -5],
  ]);

  // 南極洲
  drawLand([
    [-180, -72], [-120, -73], [-60, -65], [0, -70], [60, -68], [120, -67], [180, -72], [180, -90], [-180, -90],
  ], '#dbeafe');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createMoonTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#bfc5ce';
  ctx.fillRect(0, 0, 512, 256);

  // 月海暗斑與隕石坑
  const maria = [
    [160, 95, 55], [225, 115, 45], [285, 88, 38], [340, 128, 40],
    [130, 150, 32], [250, 160, 30], [390, 95, 35],
  ];
  for (const [x, y, r] of maria) {
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    g.addColorStop(0, 'rgba(92, 99, 110, 0.72)');
    g.addColorStop(1, 'rgba(92, 99, 110, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 65; i++) {
    const x = (i * 97) % 512;
    const y = 25 + ((i * 53) % 206);
    const r = 3 + (i % 9);
    ctx.strokeStyle = 'rgba(235, 240, 248, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ============================================================================
// 5. 地球系統（傾角 23.44°、自轉軸、赤道環、觀測點標記）
// ============================================================================
const earthTiltGroup = new THREE.Group();
earthTiltGroup.rotation.x = -(CONSTANTS.OBLIQUITY_DEG * Math.PI) / 180;
scene.add(earthTiltGroup);

const earthGeo = new THREE.SphereGeometry(SCENE_SCALE.EARTH_R, 64, 48);
const earthMat = new THREE.MeshStandardMaterial({
  map: createEarthTexture(),
  roughness: 0.78,
  metalness: 0.05,
});
const earthMesh = new THREE.Mesh(earthGeo, earthMat);
earthTiltGroup.add(earthMesh);

// 地球自轉軸（北極箭頭 + 南極軸）
const axisLength = SCENE_SCALE.EARTH_R * 1.72;
const axisShaftGeo = new THREE.CylinderGeometry(0.025, 0.025, axisLength * 2, 12);
const axisMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.85 });
const axisShaft = new THREE.Mesh(axisShaftGeo, axisMat);
earthTiltGroup.add(axisShaft);

const northCone = new THREE.Mesh(
  new THREE.ConeGeometry(0.085, 0.26, 16),
  new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
);
northCone.position.y = axisLength + 0.1;
earthTiltGroup.add(northCone);

// 黃道北極垂直參考虛線（突顯 23.4° 傾角）
const eclipticAxisPts = [new THREE.Vector3(0, -axisLength * 0.9, 0), new THREE.Vector3(0, axisLength * 1.05, 0)];
const eclipticAxisLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints(eclipticAxisPts),
  new THREE.LineDashedMaterial({ color: 0x64748b, dashSize: 0.15, gapSize: 0.12, transparent: true, opacity: 0.55 })
);
eclipticAxisLine.computeLineDistances();
scene.add(eclipticAxisLine);

// 觀測點發光標記（跟隨地表自轉）
const observerGroup = new THREE.Group();
const obsCore = new THREE.Mesh(
  new THREE.SphereGeometry(0.085, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0x22d3ee })
);
const obsRing = new THREE.Mesh(
  new THREE.RingGeometry(0.12, 0.19, 24),
  new THREE.MeshBasicMaterial({ color: 0x67e8f9, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
);
observerGroup.add(obsCore, obsRing);
scene.add(observerGroup);

// 觀測點潮高柱（從地表指向當前海面的垂直水位標尺）
const obsBarGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 10);
obsBarGeo.translate(0, 0.5, 0);
const obsBar = new THREE.Mesh(obsBarGeo, new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
scene.add(obsBar);

// ============================================================================
// 6. 物理精確的 3D 平衡潮球殼（即時頂點變形，嚴格遵守 3cos²θ - 1 與體積守恆）
// ============================================================================
function createDeformableShell(colorHex, opacity, isWireframe = false, renderOrder = 2) {
  const geo = new THREE.SphereGeometry(1, 56, 36);
  const posAttr = geo.attributes.position;
  const baseDirs = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    baseDirs[i * 3] = posAttr.getX(i);
    baseDirs[i * 3 + 1] = posAttr.getY(i);
    baseDirs[i * 3 + 2] = posAttr.getZ(i);
  }
  geo.userData.baseDirs = baseDirs;

  const mat = isWireframe
    ? new THREE.MeshBasicMaterial({
        color: colorHex,
        wireframe: true,
        transparent: true,
        opacity,
        depthWrite: false,
      })
    : new THREE.MeshPhysicalMaterial({
        color: colorHex,
        roughness: 0.2,
        metalness: 0.05,
        transmission: 0.0,
        transparent: true,
        opacity,
        side: THREE.FrontSide,
        depthWrite: false,
      });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = renderOrder;
  scene.add(mesh);
  return mesh;
}

// 合成潮面（真實平衡海面：青藍色半透明水殼）
const combinedShell = createDeformableShell(0x22d3ee, 0.34, false, 4);
// 月球潮汐分量（藍色淡殼）
const lunarShell = createDeformableShell(0x38bdf8, 0.22, false, 2);
// 太陽潮汐分量（琥珀金淡殼）
const solarShell = createDeformableShell(0xf59e0b, 0.22, false, 3);

function updateTidalShells(astro) {
  const law = getGravityLawMetrics(state.exponentN);
  const wM = state.enableMoon ? law.lunarDisplayWeight : 0;
  const wS = state.enableSun ? law.solarDisplayWeight : 0;

  // 視覺隆起基準尺度（確保乾潮緊貼地表、滿潮清晰凸出且不穿入固體地球內部）
  const maxVisualBulge = 0.28 * state.exaggeration;
  const baseR = SCENE_SCALE.OCEAN_BASE_R;
  const mDir = astro.moonDir;
  const sDir = astro.sunDir;

  function deform(mesh, weightM, weightS) {
    const geo = mesh.geometry;
    const baseDirs = geo.userData.baseDirs;
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nx = baseDirs[i * 3];
      const ny = baseDirs[i * 3 + 1];
      const nz = baseDirs[i * 3 + 2];

      const cosM = nx * mDir.x + ny * mDir.y + nz * mDir.z;
      const cosS = nx * sDir.x + ny * sDir.y + nz * sDir.z;

      // 嚴格體積守恆：P2(cos θ) = (3 cos²θ - 1) / 2，積分跨球面為 0
      const p2M = 0.5 * (3 * cosM * cosM - 1);
      const p2S = 0.5 * (3 * cosS * cosS - 1);

      const dr = maxVisualBulge * (weightM * p2M + weightS * p2S);
      const r = Math.max(SCENE_SCALE.EARTH_R + 0.04, baseR + dr);
      pos.setXYZ(i, nx * r, ny * r, nz * r);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }

  combinedShell.visible = state.showCombined;
  lunarShell.visible = state.showLunarShell && state.enableMoon;
  solarShell.visible = state.showSolarShell && state.enableSun;

  if (combinedShell.visible) deform(combinedShell, wM, wS);
  if (lunarShell.visible) deform(lunarShell, wM, 0);
  if (solarShell.visible) deform(solarShell, 0, wS);
}

// ============================================================================
// 7. 太陽、月球與軌道線
// ============================================================================
// 太陽本體 + 日冕外環
const sunGroup = new THREE.Group();
const sunCore = new THREE.Mesh(
  new THREE.SphereGeometry(SCENE_SCALE.SUN_R, 32, 24),
  new THREE.MeshBasicMaterial({ color: 0xffe57f })
);
const sunGlow = new THREE.Mesh(
  new THREE.SphereGeometry(SCENE_SCALE.SUN_R * 1.24, 32, 24),
  new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.28, depthWrite: false })
);
sunGroup.add(sunCore, sunGlow);
scene.add(sunGroup);

// 月球本體（受太陽光真實照明，自動呈現朔／弦／望月相！）
const moonMesh = new THREE.Mesh(
  new THREE.SphereGeometry(SCENE_SCALE.MOON_R, 32, 24),
  new THREE.MeshStandardMaterial({
    map: createMoonTexture(),
    roughness: 0.92,
    metalness: 0.0,
  })
);
scene.add(moonMesh);

// 黃道（太陽視軌道）虛線圈
function createOrbitRing(radius, colorHex, inclinationRad = 0) {
  const pts = [];
  const segs = 128;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const y = radius * Math.sin(inclinationRad) * Math.sin(a);
    const rHoriz = Math.sqrt(Math.max(0, radius * radius - y * y));
    pts.push(new THREE.Vector3(rHoriz * Math.cos(a), y, -rHoriz * Math.sin(a)));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineDashedMaterial({
    color: colorHex,
    dashSize: 0.35,
    gapSize: 0.25,
    transparent: true,
    opacity: 0.45,
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  return line;
}
scene.add(createOrbitRing(SCENE_SCALE.SUN_ORBIT_R, 0xf59e0b, 0));
scene.add(createOrbitRing(SCENE_SCALE.MOON_ORBIT_R, 0x38bdf8, (CONSTANTS.MOON_INCLINATION_DEG * Math.PI) / 180));

// 地月、地日連線虛線
function createSightline(colorHex) {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]);
  const mat = new THREE.LineDashedMaterial({
    color: colorHex,
    dashSize: 0.28,
    gapSize: 0.22,
    transparent: true,
    opacity: 0.5,
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  scene.add(line);
  return line;
}
const moonSightline = createSightline(0x38bdf8);
const sunSightline = createSightline(0xf59e0b);

function updateSightline(line, targetVec) {
  const pos = line.geometry.attributes.position;
  pos.setXYZ(0, 0, 0, 0);
  pos.setXYZ(1, targetVec.x, targetVec.y, targetVec.z);
  pos.needsUpdate = true;
  line.computeLineDistances();
}

// ============================================================================
// 8. 3D 力向量疊加圖層（月球引力 g(r)、公轉慣性力 -g0、引潮力 a_tidal、切向推水力）
// ============================================================================
const VECTOR_SAMPLES = 12;
const vectorGroup = new THREE.Group();
scene.add(vectorGroup);

function createArrowPool(count, colorHex) {
  const pool = [];
  for (let i = 0; i < count; i++) {
    const arrow = new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(),
      1,
      colorHex,
      0.24,
      0.13
    );
    arrow.visible = false;
    vectorGroup.add(arrow);
    pool.push(arrow);
  }
  return pool;
}

// +1 為地心參考箭頭
const arrowsGravity = createArrowPool(VECTOR_SAMPLES + 1, 0x34d399);  // 翡翠綠：月球引力 g(r)
const arrowsInertial = createArrowPool(VECTOR_SAMPLES + 1, 0xa78bfa); // 紫羅蘭：公轉慣性力 -g0（處處相等！）
const arrowsTidal = createArrowPool(VECTOR_SAMPLES, 0xfb7185);        // 珊瑚紅：淨引潮力 a_tidal = g - g0
const arrowsTractive = createArrowPool(VECTOR_SAMPLES, 0xfacc15);     // 金黃色：切向推水力（水平分量）

function setArrow(arrow, origin, vec, scaleLen, minShow = 0.03) {
  const len = Math.hypot(vec.x, vec.y, vec.z) * scaleLen;
  if (len < minShow) {
    arrow.visible = false;
    return;
  }
  arrow.visible = true;
  arrow.position.set(origin.x, origin.y, origin.z);
  const dir = new THREE.Vector3(vec.x, vec.y, vec.z).normalize();
  arrow.setDirection(dir);
  arrow.setLength(len, Math.min(0.28, len * 0.32), Math.min(0.15, len * 0.18));
}

function getLunarPlaneBasis(moonDir) {
  // 以月球方向為 uAxis，黃道北極 (0,1,0) 與其叉積得 orbitalPlane 內垂直軸 vAxis
  const u = new THREE.Vector3(moonDir.x, moonDir.y, moonDir.z).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3().crossVectors(up, u).normalize();
  const normal = new THREE.Vector3().crossVectors(u, v).normalize();
  return { u, v, normal };
}

function updateForceVectors(astro) {
  const anyVisible =
    state.enableMoon &&
    (state.showVecGravity || state.showVecInertial || state.showVecTidal || state.showVecTractive);

  if (!anyVisible) {
    [arrowsGravity, arrowsInertial, arrowsTidal, arrowsTractive].forEach((pool) =>
      pool.forEach((a) => (a.visible = false))
    );
    return;
  }

  const { u, v, normal } = getLunarPlaneBasis(astro.moonDir);
  const rSample = SCENE_SCALE.OCEAN_BASE_R + 0.16;
  const n = state.exponentN;
  // 將慣性力向量沿軌道面法向微幅錯開，避免與引力向量完全重疊遮蔽
  const inertialOffset = { x: normal.x * 0.14, y: normal.y * 0.14, z: normal.z * 0.14 };

  // 地心參考向量（索引 VECTOR_SAMPLES）
  const centerVecs = computeTidalVectorsAtPoint({ x: 0, y: 0, z: 0 }, astro.moonDir, n, 0.22);
  if (state.showVecGravity) {
    setArrow(arrowsGravity[VECTOR_SAMPLES], { x: 0, y: 0, z: 0 }, centerVecs.gLocal, 1.35);
  } else {
    arrowsGravity[VECTOR_SAMPLES].visible = false;
  }
  if (state.showVecInertial) {
    setArrow(arrowsInertial[VECTOR_SAMPLES], inertialOffset, centerVecs.fInertial, 1.35);
  } else {
    arrowsInertial[VECTOR_SAMPLES].visible = false;
  }

  // 環繞地球 12 個取樣點（0°, 30°, 60°, ... 含近月、背月與 45°/60° 切向位置）
  for (let i = 0; i < VECTOR_SAMPLES; i++) {
    const theta = (i / VECTOR_SAMPLES) * Math.PI * 2;
    const rHat = {
      x: Math.cos(theta) * u.x + Math.sin(theta) * v.x,
      y: Math.cos(theta) * u.y + Math.sin(theta) * v.y,
      z: Math.cos(theta) * u.z + Math.sin(theta) * v.z,
    };
    const origin = { x: rHat.x * rSample, y: rHat.y * rSample, z: rHat.z * rSample };
    const originInertial = {
      x: origin.x + inertialOffset.x,
      y: origin.y + inertialOffset.y,
      z: origin.z + inertialOffset.z,
    };
    const vecs = computeTidalVectorsAtPoint(rHat, astro.moonDir, n, 0.22);

    if (state.showVecGravity) {
      setArrow(arrowsGravity[i], origin, vecs.gLocal, 1.35);
    } else {
      arrowsGravity[i].visible = false;
    }

    if (state.showVecInertial) {
      setArrow(arrowsInertial[i], originInertial, vecs.fInertial, 1.35);
    } else {
      arrowsInertial[i].visible = false;
    }

    if (state.showVecTidal) {
      setArrow(arrowsTidal[i], origin, vecs.aTidal, 1.9);
    } else {
      arrowsTidal[i].visible = false;
    }

    if (state.showVecTractive) {
      setArrow(arrowsTractive[i], origin, vecs.aTangential, 2.2);
    } else {
      arrowsTractive[i].visible = false;
    }
  }
}

// ============================================================================
// 9. 2D 投影空間標籤（北極、南極、太陽、月球、觀測點）
// ============================================================================
const labelsLayer = document.getElementById('labels-layer');

function createSpaceLabel(text, className = '', onClick = null) {
  const el = document.createElement('div');
  el.className = `space-label ${className}`;
  el.textContent = text;
  if (onClick) {
    el.classList.add('clickable');
    el.addEventListener('click', onClick);
  }
  labelsLayer.appendChild(el);
  return el;
}

const labelNorth = createSpaceLabel('北極 N (23.4°)');
const labelSouth = createSpaceLabel('南極 S');
const labelObs = createSpaceLabel('臺灣', 'label-obs');
const labelSun = createSpaceLabel('☀ 太陽 ✓', 'label-sun', () => {
  state.enableSun = !state.enableSun;
  syncBodyLabelStates();
});
const labelMoon = createSpaceLabel('☽ 月球 ✓', 'label-moon', () => {
  state.enableMoon = !state.enableMoon;
  syncBodyLabelStates();
});

function syncBodyLabelStates() {
  labelSun.textContent = state.enableSun ? '☀ 太陽 ✓' : '☀ 太陽 ✕';
  labelSun.classList.toggle('label-disabled', !state.enableSun);
  labelMoon.textContent = state.enableMoon ? '☽ 月球 ✓' : '☽ 月球 ✕';
  labelMoon.classList.toggle('label-disabled', !state.enableMoon);
  sunGroup.visible = state.enableSun;
  sunSightline.visible = state.enableSun;
  moonMesh.visible = state.enableMoon;
  moonSightline.visible = state.enableMoon;
}

const projVec = new THREE.Vector3();
function projectLabel(el, worldPos, offsetY = 0) {
  projVec.copy(worldPos).project(camera);
  if (projVec.z > 1) {
    el.style.opacity = '0';
    return;
  }
  const x = (projVec.x * 0.5 + 0.5) * window.innerWidth;
  const y = (-projVec.y * 0.5 + 0.5) * window.innerHeight + offsetY;
  el.style.opacity = '1';
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

// ============================================================================
// 10. 觀測點 48 小時即時潮位曲線（Canvas 2D）
// ============================================================================
const chartCanvas = document.getElementById('tide-chart-canvas');
const chartCtx = chartCanvas.getContext('2d');
const nowHeightEl = document.getElementById('now-height');
let lastChartRenderMs = 0;

function renderTideChart(force = false) {
  const nowPerf = performance.now();
  if (!force && nowPerf - lastChartRenderMs < 80) return;
  lastChartRenderMs = nowPerf;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = chartCanvas.clientWidth || 356;
  const cssH = chartCanvas.clientHeight || 118;
  if (chartCanvas.width !== Math.floor(cssW * dpr) || chartCanvas.height !== Math.floor(cssH * dpr)) {
    chartCanvas.width = Math.floor(cssW * dpr);
    chartCanvas.height = Math.floor(cssH * dpr);
  }

  const ctx = chartCtx;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cssW, cssH);

  const padL = 34;
  const padR = 22;
  const padT = 10;
  const padB = 20;
  const plotW = cssW - padL - padR;
  const plotH = cssH - padT - padB;

  const hoursBefore = 12;
  const hoursAfter = 36;
  const totalHours = hoursBefore + hoursAfter; // 48 小時
  const samples = 144; // 每 20 分鐘一點

  const yMax = 0.65; // 公尺（真實平衡潮範圍 ±0.55 m）
  const yToPx = (m) => padT + plotH * (0.5 - (m / (2 * yMax)));
  const xToPx = (hOffset) => padL + ((hOffset + hoursBefore) / totalHours) * plotW;

  // 背景網格線
  ctx.strokeStyle = 'rgba(148, 184, 232, 0.14)';
  ctx.lineWidth = 1;
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#64748b';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';

  for (const m of [0.5, 0, -0.5]) {
    const y = yToPx(m);
    ctx.beginPath();
    if (m === 0) ctx.setLineDash([4, 4]);
    else ctx.setLineDash([]);
    ctx.moveTo(padL, y);
    ctx.lineTo(cssW - padR, y);
    ctx.stroke();
    ctx.fillText(m === 0 ? '0.0' : (m > 0 ? `+${m.toFixed(1)}` : m.toFixed(1)), padL - 5, y);
  }
  ctx.setLineDash([]);

  // 計算 48 小時序列
  const totalPts = [];
  const lunarPts = [];
  const solarPts = [];
  let currentTotal = 0;

  for (let i = 0; i <= samples; i++) {
    const hOffset = -hoursBefore + (i / samples) * totalHours;
    const tMs = state.utcMs + hOffset * 3600000;
    const a = computeAstronomy(tMs);
    const rObs = observerUnitVec(a.gmstRad, state.location.lat, state.location.lon);
    const elev = computeTidalElevation(rObs, a.sunDir, a.moonDir, {
      includeMoon: state.enableMoon,
      includeSun: state.enableSun,
      exponentN: state.exponentN,
    });
    const x = xToPx(hOffset);
    totalPts.push([x, yToPx(elev.total)]);
    lunarPts.push([x, yToPx(elev.lunar)]);
    solarPts.push([x, yToPx(elev.solar)]);

    if (Math.abs(hOffset) < 0.001) {
      currentTotal = elev.total;
    }
  }

  // 繪製月球與太陽分量虛線
  function strokeCurve(pts, color, dash = [], width = 1.2) {
    ctx.beginPath();
    ctx.setLineDash(dash);
    pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (state.enableMoon && state.exponentN !== 0) {
    strokeCurve(lunarPts, 'rgba(56, 189, 248, 0.55)', [3, 3], 1.2);
  }
  if (state.enableSun && state.exponentN !== 0) {
    strokeCurve(solarPts, 'rgba(245, 158, 11, 0.55)', [3, 3], 1.2);
  }

  // 繪製合成潮面填色與實線
  const zeroY = yToPx(0);
  ctx.beginPath();
  ctx.moveTo(totalPts[0][0], zeroY);
  totalPts.forEach(([x, y]) => ctx.lineTo(x, y));
  ctx.lineTo(totalPts[totalPts.length - 1][0], zeroY);
  ctx.closePath();
  const fillGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  fillGrad.addColorStop(0, 'rgba(34, 211, 238, 0.32)');
  fillGrad.addColorStop(0.5, 'rgba(34, 211, 238, 0.06)');
  fillGrad.addColorStop(1, 'rgba(34, 211, 238, 0.22)');
  ctx.fillStyle = fillGrad;
  ctx.fill();

  strokeCurve(totalPts, '#22d3ee', [], 2.0);

  // 「現在」垂直遊標與亮點
  const nowX = xToPx(0);
  const nowY = yToPx(currentTotal);
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(nowX, padT);
  ctx.lineTo(nowX, padT + plotH);
  ctx.stroke();

  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(nowX, nowY, 4, 0, Math.PI * 2);
  ctx.fill();

  // X 軸時間刻度
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const h of [-12, 0, 12, 24, 36]) {
    const label = h === 0 ? '現在' : (h > 0 ? `+${h}h` : `${h}h`);
    ctx.fillText(label, xToPx(h), padT + plotH + 5);
  }

  ctx.restore();

  const sign = currentTotal >= 0 ? '+' : '';
  nowHeightEl.textContent = `${sign}${currentTotal.toFixed(2)} m`;
}

// ============================================================================
// 11. 攝影機預設視角切換
// ============================================================================
function applyCameraPreset(mode, astro) {
  state.cameraMode = mode;
  syncCameraButtons();

  if (mode === 'north') {
    camera.position.set(0, 22, 0.01);
    controls.target.set(0, 0, 0);
  } else if (mode === 'section') {
    // 垂直於地月軌道面（北極方向俯視地月軸），完整看清向量差 g(r) - g0 = a_tidal
    const { normal } = getLunarPlaneBasis(astro.moonDir);
    camera.position.copy(normal).multiplyScalar(11.2);
    controls.target.set(0, 0, 0);
  } else if (mode === 'close') {
    camera.position.set(3.8, 3.2, 6.2);
    controls.target.set(0, 0, 0);
  } else {
    camera.position.set(15.5, 10.2, 11.0);
    controls.target.set(0, 0, 0);
  }
  controls.update();
}

function syncCameraButtons() {
  document.querySelectorAll('#camera-pills .mini-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.cam === state.cameraMode);
  });
}

// ============================================================================
// 12. HUD 數據與 UI 互動綁定
// ============================================================================
const clockTextEl = document.getElementById('clock-text');
const phasePillEl = document.getElementById('phase-pill');
const tidePillEl = document.getElementById('tide-pill');
const lawPillEl = document.getElementById('law-pill');
const sunDeclEl = document.getElementById('sun-decl');
const moonDeclEl = document.getElementById('moon-decl');
const elongationEl = document.getElementById('elongation');

const tidalLawFormulaEl = document.getElementById('tidal-law-formula');
const lawVerdictEl = document.getElementById('law-verdict');
const ratioForceEl = document.getElementById('ratio-force');
const ratioTidalEl = document.getElementById('ratio-tidal');
const ratioTidalNoteEl = document.getElementById('ratio-tidal-note');
const chartLocBadgeEl = document.getElementById('chart-loc-badge');

function updateGravityLawUI() {
  const m = getGravityLawMetrics(state.exponentN);
  tidalLawFormulaEl.textContent = m.tidalLawLabel;
  lawVerdictEl.textContent = m.verdict;
  lawVerdictEl.classList.toggle('warn', state.exponentN !== 2);
  lawPillEl.textContent =
    state.exponentN === 0
      ? 'F = 常數（均勻）'
      : `F ∝ 1/r${state.exponentN === 1 ? '' : state.exponentN === 2 ? '²' : '³'}`;

  if (state.exponentN === 0) {
    ratioForceEl.textContent = '均勻場';
    ratioTidalEl.textContent = '0 : 0';
    ratioTidalNoteEl.textContent = '無引力梯度 → 無潮汐';
  } else {
    const fStr =
      m.forceRatioSunToMoon >= 1000
        ? `${(m.forceRatioSunToMoon / 1e4).toFixed(1)}萬 : 1`
        : m.forceRatioSunToMoon >= 10
        ? `${m.forceRatioSunToMoon.toFixed(1)} : 1`
        : `${m.forceRatioSunToMoon.toFixed(3)} : 1`;
    ratioForceEl.textContent = fStr;

    if (m.tidalRatioSunToMoon >= 1) {
      ratioTidalEl.textContent = `${m.tidalRatioSunToMoon.toFixed(1)} : 1`;
      ratioTidalNoteEl.textContent = `太陽壓倒月球 ${m.tidalRatioSunToMoon.toFixed(0)} 倍！`;
    } else if (m.tidalRatioSunToMoon >= 0.01) {
      ratioTidalEl.textContent = `${m.tidalRatioSunToMoon.toFixed(2)} : 1`;
      ratioTidalNoteEl.textContent = `月球反超 ${(1 / m.tidalRatioSunToMoon).toFixed(2)} 倍！`;
    } else {
      ratioTidalEl.textContent = `${(m.tidalRatioSunToMoon * 100).toFixed(2)}% : 1`;
      ratioTidalNoteEl.textContent = '太陽潮幾乎完全消失';
    }
  }
  renderAobDiagram();
}

// ============================================================================
// 12B. 為什麼「同向」與「反向」都會漲潮？A・O・B 三點相減圖解
// ============================================================================
const aobCanvas = document.getElementById('aob-diagram');
const aobCtx = aobCanvas.getContext('2d');
const aobCaptionEl = document.getElementById('aob-caption');

function drawArrow2D(ctx, x1, y1, x2, y2, color, width = 2.4) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 2) return;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(7.5, len * 0.42);

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2 - ux * head * 0.6, y2 - uy * head * 0.6);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * head - uy * head * 0.55, y2 - uy * head + ux * head * 0.55);
  ctx.lineTo(x2 - ux * head + uy * head * 0.55, y2 - uy * head - ux * head * 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderAobDiagram() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = aobCanvas.clientWidth || 336;
  const h = aobCanvas.clientHeight || 148;
  if (aobCanvas.width !== Math.floor(w * dpr) || aobCanvas.height !== Math.floor(h * dpr)) {
    aobCanvas.width = Math.floor(w * dpr);
    aobCanvas.height = Math.floor(h * dpr);
  }

  const ctx = aobCtx;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const n = state.exponentN;
  const step = state.proofStep;

  // 三點受力大小（教學用 ε=0.14 清楚展現 1/r^n 差異）
  const eps = 0.14;
  const gB = n === 0 ? 1.0 : Math.pow(1 / (1 + eps), n); // 背月點 B（最遠→最小）
  const gO = 1.0;                                         // 地心 O（基準）
  const gA = n === 0 ? 1.0 : Math.pow(1 / (1 - eps), n); // 近月點 A（最近→最大）

  const dB = gB - gO; // < 0（往左：背離月球！）
  const dA = gA - gO; // > 0（往右：朝向月球！）

  const cx = w * 0.43;
  const cy = h * 0.50;
  const earthR = 36;
  const moonX = w - 26;

  // 步驟 3：繪製雙面凸起海面（n=0 時為正圓）
  if (step === 3) {
    const bulgeX = n === 0 ? earthR + 7 : earthR + 22;
    const bulgeY = n === 0 ? earthR + 7 : earthR + 2;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, bulgeX, bulgeY, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  // 地球本體
  ctx.beginPath();
  ctx.arc(cx, cy, earthR, 0, Math.PI * 2);
  ctx.fillStyle = '#184b80';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 210, 255, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 月球（右側）
  ctx.beginPath();
  ctx.arc(moonX, cy, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#cbd5e1';
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#bae6fd';
  ctx.font = '600 10.5px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('月球 ☽', moonX, cy + 25);

  // B（背月）、O（地心）、A（近月）三點座標
  const pts = [
    { key: 'B', label: 'B 背月', x: cx - earthR, g: gB, d: dB },
    { key: 'O', label: 'O 地心', x: cx, g: gO, d: 0 },
    { key: 'A', label: 'A 近月', x: cx + earthR, g: gA, d: dA },
  ];

  const baseArrowPx = 38; // 1.00 g0 對應像素長度

  pts.forEach((p, idx) => {
    // 標記點
    ctx.beginPath();
    ctx.arc(p.x, cy, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = idx === 1 ? '#facc15' : '#f1f5f9';
    ctx.fill();

    // 底部標籤
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 10px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.label, p.x, h - 10);

    if (step === 1) {
      // 只畫三點月球引力（上下錯開不打架）
      const yOff = idx === 0 ? -16 : idx === 1 ? 0 : 16;
      const len = p.g * baseArrowPx;
      drawArrow2D(ctx, p.x, cy + yOff, p.x + len, cy + yOff, '#34d399', 2.6);
      ctx.fillStyle = '#6ee7b7';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`${p.g.toFixed(2)}g₀`, p.x + len + 4, cy + yOff + 3);
    } else if (step === 2) {
      // 上列綠箭頭 = 月球引力 g，下列紫箭頭 = 扣掉地心加速度 -g0（三處等長！）
      const yG = cy - 22 + (idx === 1 ? 14 : 0);
      const yI = cy + 22 - (idx === 1 ? 10 : 0);
      const lenG = p.g * baseArrowPx;
      const lenI = baseArrowPx;
      drawArrow2D(ctx, p.x, yG, p.x + lenG, yG, '#34d399', 2.3);
      drawArrow2D(ctx, p.x, yI, p.x - lenI, yI, '#a78bfa', 2.3);

      // 標註相減結果（左右微調間距避免重疊）
      const diffStr =
        Math.abs(p.d) < 0.005
          ? '淨 = 0'
          : p.d > 0
          ? `+${p.d.toFixed(2)} ▶`
          : `${p.d.toFixed(2)} ◀`;
      const labelX = idx === 0 ? p.x - 16 : idx === 2 ? p.x + 16 : p.x;
      ctx.fillStyle = Math.abs(p.d) < 0.005 ? '#fde047' : '#fda4af';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(diffStr, labelX, 14);
    } else if (step === 3) {
      // 淨引潮力（兩端向外！）
      if (n !== 0 && idx !== 1) {
        const netLen = Math.max(18, Math.abs(p.d) * 78);
        const dir = p.d > 0 ? 1 : -1;
        drawArrow2D(ctx, p.x, cy, p.x + dir * netLen, cy, '#fb7185', 2.8);
        ctx.fillStyle = '#fecdd3';
        ctx.font = '700 10px "Noto Sans TC", sans-serif';
        ctx.textAlign = dir > 0 ? 'left' : 'right';
        ctx.fillText(dir > 0 ? '被拉得更快▶' : '◀被地球甩開', p.x + dir * (netLen + 3), cy - 10);
      }
    }
  });

  // 步驟 3 補畫上下兩側向內擠壓箭頭
  if (step === 3 && n !== 0) {
    drawArrow2D(ctx, cx, cy - earthR - 18, cx, cy - earthR - 3, '#fb7185', 2.2);
    drawArrow2D(ctx, cx, cy + earthR + 18, cx, cy + earthR + 3, '#fb7185', 2.2);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 9.5px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('兩側向內擠壓', cx, 13);
  } else if (step === 3 && n === 0) {
    ctx.fillStyle = '#fde047';
    ctx.font = '700 11px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('均勻引力場：三點加速度完全相同 → 零漲潮！', w * 0.5, 16);
  }

  ctx.restore();

  // 更新白話教學解說
  if (n === 0) {
    aobCaptionEl.textContent =
      '目前為均勻引力場（n=0）：背月 B、地心 O、近月 A 受完全相同的 1.00 g₀，三者同步墜落、互不拉扯 → 兩側都不會漲潮！';
    aobCaptionEl.classList.add('warn');
  } else if (step === 1) {
    aobCaptionEl.textContent = `① 因為萬有引力隨距離遞減，近月 A 受力最大（${gA.toFixed(2)} g₀）、地心 O 居中（1.00 g₀）、背月 B 最小（${gB.toFixed(2)} g₀）——三點「往月球加速的快慢」不同！`;
    aobCaptionEl.classList.remove('warn');
  } else if (step === 2) {
    aobCaptionEl.textContent = `② 地球本體跟著地心 O 以 1.00 g₀ 朝月球加速（公轉）。站在地球上看，每點都要扣掉同樣的 1.00 g₀（紫色箭頭處處等長）：近月 A 剩 +${dA.toFixed(2)} 往前超前；背月 B 剩 ${dB.toFixed(2)} 落後被甩開！`;
    aobCaptionEl.classList.remove('warn');
  } else {
    aobCaptionEl.textContent =
      '③ 所以「同向（A）」是被月球拉得比地球快而往前凸出，「反向（B）」則是地球被拉得比海水快、把背月海水甩在後面而往後凸出——兩端同時漲潮！';
    aobCaptionEl.classList.remove('warn');
  }
}

function updateClockAndAstroHUD(astro) {
  // 換算台灣時間 CST (UTC+8)
  const cst = new Date(astro.utcMs + 8 * 3600000);
  const Y = cst.getUTCFullYear();
  const M = String(cst.getUTCMonth() + 1).padStart(2, '0');
  const D = String(cst.getUTCDate()).padStart(2, '0');
  const h = String(cst.getUTCHours()).padStart(2, '0');
  const min = String(cst.getUTCMinutes()).padStart(2, '0');
  clockTextEl.textContent = `${Y} 年 ${M} 月 ${D} 日 ${h}:${min}`;

  const desc = describeLunarPhase(astro.phaseCycle);
  phasePillEl.textContent = desc.phaseName;
  tidePillEl.textContent = state.exponentN === 0 ? '無潮汐（均勻場）' : desc.tideType;
  tidePillEl.className = `pill ${desc.isSpring && state.exponentN !== 0 ? 'pill-spring' : 'pill-neap'}`;

  const fmtDeg = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}°`;
  sunDeclEl.textContent = fmtDeg(astro.sunDeclDeg);
  moonDeclEl.textContent = fmtDeg(astro.moonDeclDeg);
  elongationEl.textContent = `${astro.elongationDeg.toFixed(0)}°`;
}

// 綁定分頁切換
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.remove('active');
      b.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    btn.setAttribute('aria-selected', 'true');
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// 面板收合
const drawer = document.getElementById('control-drawer');
document.getElementById('drawer-toggle').addEventListener('click', () => {
  drawer.classList.toggle('collapsed');
  updateCameraViewOffset();
});

// 雙面漲潮三步驟切換（同步更新 2D 拆解圖與 3D 向量圖層）
document.querySelectorAll('#proof-steps .step-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    const step = Number(btn.dataset.step);
    state.proofStep = step;
    document.querySelectorAll('#proof-steps .step-pill').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    if (step === 1) {
      state.showVecGravity = true;
      state.showVecInertial = false;
      state.showVecTidal = false;
    } else if (step === 2) {
      state.showVecGravity = true;
      state.showVecInertial = true;
      state.showVecTidal = false;
    } else {
      state.showVecGravity = false;
      state.showVecInertial = false;
      state.showVecTidal = true;
    }
    document.getElementById('vec-gravity').checked = state.showVecGravity;
    document.getElementById('vec-inertial').checked = state.showVecInertial;
    document.getElementById('vec-tidal').checked = state.showVecTidal;
    renderAobDiagram();
  });
});

// 萬有引力定律次方切換
document.querySelectorAll('#law-selector .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.exponentN = Number(btn.dataset.n);
    document.querySelectorAll('#law-selector .seg-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    updateGravityLawUI();
    renderTideChart(true);
  });
});

// 3D 向量圖層開關
const bindCheck = (id, key) => {
  const el = document.getElementById(id);
  el.addEventListener('change', () => {
    state[key] = el.checked;
  });
};
bindCheck('vec-gravity', 'showVecGravity');
bindCheck('vec-inertial', 'showVecInertial');
bindCheck('vec-tidal', 'showVecTidal');
bindCheck('vec-tractive', 'showVecTractive');
bindCheck('layer-combined', 'showCombined');
bindCheck('layer-lunar', 'showLunarShell');
bindCheck('layer-solar', 'showSolarShell');

// 一鍵切換剖面視角並開啟三組向量方便教學
document.getElementById('btn-section-view').addEventListener('click', () => {
  state.showVecGravity = true;
  state.showVecInertial = true;
  state.showVecTidal = true;
  document.getElementById('vec-gravity').checked = true;
  document.getElementById('vec-inertial').checked = true;
  document.getElementById('vec-tidal').checked = true;
  applyCameraPreset('section', computeAstronomy(state.utcMs));
});

// 觀測地點選擇
const locChipsWrap = document.getElementById('location-chips');
OBSERVER_LOCATIONS.forEach((loc) => {
  const b = document.createElement('button');
  b.className = `loc-chip ${loc.id === state.location.id ? 'active' : ''}`;
  b.textContent = loc.name;
  b.addEventListener('click', () => {
    state.location = loc;
    document.querySelectorAll('.loc-chip').forEach((x) => x.classList.remove('active'));
    b.classList.add('active');
    chartLocBadgeEl.textContent = loc.name;
    labelObs.textContent = loc.name.split('（')[0];
    renderTideChart(true);
  });
  locChipsWrap.appendChild(b);
});

// 快速天文情境
document.querySelectorAll('.preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.preset;
    if (PRESET_DATES[key] !== undefined) {
      state.utcMs = PRESET_DATES[key];
      renderTideChart(true);
    }
  });
});

// 視覺誇張倍率
const exagSlider = document.getElementById('exag-slider');
const exagLabel = document.getElementById('exag-label');
exagSlider.addEventListener('input', () => {
  state.exaggeration = Number(exagSlider.value);
  exagLabel.textContent = `${state.exaggeration.toFixed(2)}×`;
});

// 播放／暫停、正倒轉與倍速
const btnPlay = document.getElementById('btn-play');
const iconPause = document.getElementById('icon-pause');
const iconPlay = document.getElementById('icon-play');
const btnReverse = document.getElementById('btn-reverse');
const speedButtons = Array.from(document.querySelectorAll('#speed-pills .mini-pill'));

function togglePlay() {
  state.playing = !state.playing;
  iconPause.style.display = state.playing ? 'block' : 'none';
  iconPlay.style.display = state.playing ? 'none' : 'block';
}

function toggleReverse() {
  state.timeDirection *= -1;
  btnReverse.textContent = state.timeDirection > 0 ? '正轉 ▶' : '◀ 倒轉';
  btnReverse.classList.toggle('reversed', state.timeDirection < 0);
}

function setSpeedByIndex(idx) {
  const clamped = Math.max(0, Math.min(speedButtons.length - 1, idx));
  const target = speedButtons[clamped];
  state.hoursPerSecond = Number(target.dataset.speed);
  speedButtons.forEach((b) => b.classList.remove('active'));
  target.classList.add('active');
}

btnPlay.addEventListener('click', togglePlay);
btnReverse.addEventListener('click', toggleReverse);

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'BUTTON') return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
  } else if (e.key === 'r' || e.key === 'R') {
    toggleReverse();
  } else if (e.key === '[' || e.key === '-') {
    const cur = speedButtons.findIndex((b) => b.classList.contains('active'));
    setSpeedByIndex(cur - 1);
  } else if (e.key === ']' || e.key === '+' || e.key === '=') {
    const cur = speedButtons.findIndex((b) => b.classList.contains('active'));
    setSpeedByIndex(cur + 1);
  }
});

speedButtons.forEach((btn, idx) => {
  btn.addEventListener('click', () => setSpeedByIndex(idx));
});

document.querySelectorAll('#camera-pills .mini-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyCameraPreset(btn.dataset.cam, computeAstronomy(state.utcMs));
  });
});

// 視窗縮放
window.addEventListener('resize', () => {
  updateCameraViewOffset();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderTideChart(true);
  renderAobDiagram();
});

// 初始化 UI
updateGravityLawUI();
syncBodyLabelStates();

// ============================================================================
// 13. 主動畫迴圈
// ============================================================================
let prevTime = performance.now();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpDir = new THREE.Vector3();

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;

  if (state.playing) {
    state.utcMs += state.timeDirection * state.hoursPerSecond * 3600000 * dt;
  }

  const astro = computeAstronomy(state.utcMs);

  // 更新地球自轉（精確對齊太陽時）
  earthMesh.rotation.y = astro.gmstRad;

  // 更新太陽與月球 3D 位置與光源方向
  const sunPos = new THREE.Vector3(astro.sunDir.x, astro.sunDir.y, astro.sunDir.z).multiplyScalar(SCENE_SCALE.SUN_ORBIT_R);
  const moonPos = new THREE.Vector3(astro.moonDir.x, astro.moonDir.y, astro.moonDir.z).multiplyScalar(SCENE_SCALE.MOON_ORBIT_R);

  sunGroup.position.copy(sunPos);
  sunLight.position.copy(sunPos).normalize().multiplyScalar(50);
  moonMesh.position.copy(moonPos);
  moonMesh.lookAt(0, 0, 0); // 月球潮汐鎖定，正面永遠朝向地球

  updateSightline(sunSightline, sunPos);
  updateSightline(moonSightline, moonPos);

  // 更新觀測點發光標記與水位柱
  const rObs = observerUnitVec(astro.gmstRad, state.location.lat, state.location.lon);
  tmpDir.set(rObs.x, rObs.y, rObs.z);
  observerGroup.position.copy(tmpDir).multiplyScalar(SCENE_SCALE.EARTH_R + 0.02);
  observerGroup.lookAt(tmpDir.clone().multiplyScalar(10));

  const law = getGravityLawMetrics(state.exponentN);
  const wM = state.enableMoon ? law.lunarDisplayWeight : 0;
  const wS = state.enableSun ? law.solarDisplayWeight : 0;
  const cosM = rObs.x * astro.moonDir.x + rObs.y * astro.moonDir.y + rObs.z * astro.moonDir.z;
  const cosS = rObs.x * astro.sunDir.x + rObs.y * astro.sunDir.y + rObs.z * astro.sunDir.z;
  const visualSurfaceR = Math.max(
    SCENE_SCALE.EARTH_R + 0.04,
    SCENE_SCALE.OCEAN_BASE_R + 0.28 * state.exaggeration * (wM * 0.5 * (3 * cosM * cosM - 1) + wS * 0.5 * (3 * cosS * cosS - 1))
  );
  obsBar.position.copy(tmpDir).multiplyScalar(SCENE_SCALE.EARTH_R);
  obsBar.quaternion.setFromUnitVectors(tmpUp, tmpDir);
  obsBar.scale.set(1, visualSurfaceR - SCENE_SCALE.EARTH_R, 1);

  // 更新 3D 平衡潮球殼與力向量
  updateTidalShells(astro);
  updateForceVectors(astro);

  // 更新空間標籤投影
  const nPolePos = new THREE.Vector3(EARTH_BASIS.northPole.x, EARTH_BASIS.northPole.y, EARTH_BASIS.northPole.z).multiplyScalar(axisLength + 0.48);
  const sPolePos = new THREE.Vector3(-EARTH_BASIS.northPole.x, -EARTH_BASIS.northPole.y, -EARTH_BASIS.northPole.z).multiplyScalar(axisLength + 0.32);
  projectLabel(labelNorth, nPolePos);
  projectLabel(labelSouth, sPolePos);
  projectLabel(labelObs, tmpDir.clone().multiplyScalar(visualSurfaceR + 0.25), -14);
  projectLabel(labelSun, sunPos, -SCENE_SCALE.SUN_R * 22);
  projectLabel(labelMoon, moonPos, -24);

  // 更新文字 HUD 與 48 小時潮位圖
  updateClockAndAstroHUD(astro);
  renderTideChart(false);

  controls.update();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
