'use strict';
(() => {
  const B = window.BarrelPhysics;
  const T = window.THREE;
  if (!B || !T) return;

  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const DEG = Math.PI / 180;

  // ---------- Application State ----------
  const state = {
    speedKmh: 158,
    angleDeg: 28,
    sprayDeg: 0,
    rpm: 1260,
    cd: 0.398,
    altitudeM: 0,
    windMs: 0,
    parkId: 'standard',
    mode: 'single',        // 'single' | 'fan'
    fanFilter: '0-90',     // '0-90' | '0-60' | '60-90'
    cameraPreset: 'stadium',
    timeScale: 1.0,
    paused: false,
    showVacuum: true,
    showDragOnly: true,
    storyPlaying: false,
    storyIndex: 0,
    storyTimer: 0,
    animTime: 0,
    maxAnimTime: 5.5,
    comparison: null,
    sweep: null,
    fanTrajectories: []
  };

  const PRESETS = {
    deg10:    { speedKmh: 158, angleDeg: 10, sprayDeg: 0,   rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'single', cam: 'stadium', scale: 1.0 },
    deg28:    { speedKmh: 158, angleDeg: 28, sprayDeg: 0,   rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'single', cam: 'stadium', scale: 1.0 },
    deg45:    { speedKmh: 158, angleDeg: 45, sprayDeg: 0,   rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'single', cam: 'stadium', scale: 1.0 },
    deg68:    { speedKmh: 158, angleDeg: 68, sprayDeg: 0,   rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'single', cam: 'side',    scale: 1.0 },
    deg88:    { speedKmh: 158, angleDeg: 88, sprayDeg: 0,   rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'single', cam: 'side',    scale: 1.0 },
    foulPole: { speedKmh: 158, angleDeg: 28, sprayDeg: 48,  rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'single', cam: 'catcher', scale: 1.0 },
    ohtani:   { speedKmh: 187, angleDeg: 28, sprayDeg: 0,   rpm: 1260, cd: 0.398, altitudeM: 0,    windMs: 0, mode: 'fan',    cam: 'stadium', scale: 1.0 },
    coors:    { park: 'coors', speedKmh: 158, angleDeg: 28, sprayDeg: -15, rpm: 1260, cd: 0.398, altitudeM: 1600, windMs: 0, mode: 'single', cam: 'stadium', scale: 1.0 }
  };

  const SLIDER_META = [
    { sliderId: 'speed-slider', numId: 'speed-num', key: 'speedKmh',  min: 80,    max: 195,  step: 1,    decimals: 0, restart: true },
    { sliderId: 'angle-slider', numId: 'angle-num', key: 'angleDeg',  min: 0,     max: 90,   step: 1,    decimals: 0, restart: true },
    { sliderId: 'spray-slider', numId: 'spray-num', key: 'sprayDeg',  min: -65,   max: 65,   step: 1,    decimals: 0, restart: false },
    { sliderId: 'rpm-slider',   numId: 'rpm-num',   key: 'rpm',       min: -1500, max: 3500, step: 50,   decimals: 0, restart: true },
    { sliderId: 'cd-slider',    numId: 'cd-num',    key: 'cd',        min: 0.00,  max: 0.65, step: 0.01, decimals: 2, restart: true },
    { sliderId: 'alt-slider',   numId: 'alt-num',   key: 'altitudeM', min: 0,     max: 2400, step: 100,  decimals: 0, restart: true },
    { sliderId: 'wind-slider',  numId: 'wind-num',  key: 'windMs',    min: -12,   max: 12,   step: 1,    decimals: 0, restart: true }
  ];

  function formatControlVal(meta, val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '';
    return meta.decimals > 0 ? n.toFixed(meta.decimals) : String(Math.round(n));
  }

  function syncControlInputs() {
    SLIDER_META.forEach((meta) => {
      const sliderEl = $(meta.sliderId);
      const numEl = $(meta.numId);
      const formatted = formatControlVal(meta, state[meta.key]);
      if (sliderEl && document.activeElement !== sliderEl) {
        sliderEl.value = formatted;
      }
      if (numEl && document.activeElement !== numEl) {
        numEl.value = formatted;
      }
    });
  }

  // ---------- Three.js Scene Setup ----------
  const canvas = $('stadium-canvas');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x05070e, 1);
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // the park stands still: drawn once per park

  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0x060914, 0.0016);

  const camera = new T.PerspectiveCamera(40, 16 / 9, 0.5, 1400);

  // Orbit camera state
  const camOrbit = {
    target: new T.Vector3(52, 12, 0),
    GoalTarget: new T.Vector3(52, 12, 0),
    pos: new T.Vector3(-22, 25, 56),
    goalPos: new T.Vector3(-22, 25, 56),
    userDragging: false,
    spherical: { radius: 85, theta: -0.38, phi: 1.28 }
  };

  // 7 Distinct Observation Perspectives
  const CAMERA_PRESETS = {
    stadium:  { pos: new T.Vector3(-22, 25, 56),   target: new T.Vector3(52, 12, 0),  fov: 40 },
    catcher:  { pos: new T.Vector3(-12, 5.5, 0),   target: new T.Vector3(65, 9, 0),   fov: 48 },
    batter:   { pos: new T.Vector3(4.2, 2.0, 5.2), target: new T.Vector3(0.5, 1.4, 0), fov: 36 },
    side:     { pos: new T.Vector3(42, 22, 118),   target: new T.Vector3(42, 16, 0),  fov: 40 },
    top:      { pos: new T.Vector3(46, 165, 0.5),  target: new T.Vector3(46, 0, 0),   fov: 44 },
    outfield: { pos: new T.Vector3(138, 22, 32),   target: new T.Vector3(52, 10, 0),  fov: 42 },
    follow:   { pos: new T.Vector3(-14, 10, 28),   target: new T.Vector3(20, 5, 0),   fov: 42 }
  };

  function setCameraPreset(name, instant) {
    state.cameraPreset = name;
    if (name === 'seat') CAMERA_PRESETS.seat = seatView();
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.stadium;
    camOrbit.goalPos.copy(p.pos);
    camOrbit.GoalTarget.copy(p.target);
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    if (instant) {
      camOrbit.pos.copy(p.pos);
      camOrbit.target.copy(p.target);
    }
    syncSphericalFromPos();
    document.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cam === name);
    });
  }

  // In the stands behind home plate: where the reference photo was taken, or a typical seat without a photo
  function seatView() {
    const photo = (window.ParkPhotos || {})[state.parkId];
    if (!photo) {
      const pos = new T.Vector3(...(kit && kit.seatNear ? kit.seatNear(-46, 17, 0) : [-46, 17, 0]));
      if (kit) kit.seatPos = pos.clone();
      return { pos, target: new T.Vector3(60, 5, 0), fov: Math.min(50, 76 / camera.aspect) };
    }
    // Same spot as the photographer, moved onto the nearest modelled seat row
    const [px, py, pz, yaw, pitch, , f] = photo.cam;
    const [x, y, z] = kit && kit.seatNear ? kit.seatNear(px, py, pz) : [px, py, pz];
    const mid = photo.cy === undefined ? 0 : photo.cy - photo.asp / 2;
    const cyl = photo.kind === 'cyl';
    const pit = cyl ? Math.atan(pitch / f) : pitch + Math.atan(mid / f);
    const wide = cyl ? 104 * DEG : 2 * Math.atan(0.5 / f);
    // The nearest seat can be closer than the photographer was: widen the lens by the same ratio
    const zoom = Math.hypot(px - 25, py, pz) / Math.hypot(x - 25, y, z);
    const fov = 2 * Math.atan(zoom * Math.min(cyl ? 9 : photo.asp / 2 / f, Math.tan(wide / 2) / camera.aspect));
    if (kit) kit.seatPos = new T.Vector3(x, y, z);
    return {
      pos: new T.Vector3(x, y, z),
      target: new T.Vector3(x + 80 * Math.cos(yaw) * Math.cos(pit), y + 80 * Math.sin(pit), z + 80 * Math.sin(yaw) * Math.cos(pit)),
      fov: fov / DEG
    };
  }

  function syncSphericalFromPos() {
    const offset = camOrbit.goalPos.clone().sub(camOrbit.GoalTarget);
    const r = Math.max(3, offset.length());
    camOrbit.spherical.radius = r;
    camOrbit.spherical.phi = Math.acos(clamp(offset.y / r, -0.99, 0.99));
    camOrbit.spherical.theta = Math.atan2(offset.x, offset.z);
  }

  // Light: sky and ground glow, the sun (or roof lamps) with shadows, and a weaker fill from centre field
  const ambient = new T.HemisphereLight(0xdbeafe, 0x5a6048, 1.6);
  const sun = new T.DirectionalLight(0xfff4e0, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -175, right: 175, top: 175, bottom: -175, near: 10, far: 620 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.35;
  sun.target.position.set(45, 0, 0);
  const fill = new T.DirectionalLight(0xdbeafe, 0.5);
  fill.position.set(125, 80, -35);
  scene.add(ambient, sun, sun.target, fill);

  function makeGlowTexture(colorHex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, colorHex);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return new T.CanvasTexture(c);
  }

  function makeTextSprite(text, opts) {
    opts = opts || {};
    const c = document.createElement('canvas');
    c.width = opts.w || 256;
    c.height = opts.h || 96;
    const g = c.getContext('2d');
    if (opts.bg) {
      g.fillStyle = opts.bg;
      g.beginPath();
      g.roundRect(6, 12, c.width - 12, c.height - 24, 16);
      g.fill();
    }
    if (opts.border) {
      g.strokeStyle = opts.border;
      g.lineWidth = 3;
      g.beginPath();
      g.roundRect(6, 12, c.width - 12, c.height - 24, 16);
      g.stroke();
    }
    g.fillStyle = opts.color || '#1f3140';
    g.font = opts.font || 'bold 38px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2);
    const tex = new T.CanvasTexture(c);
    const mat = new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new T.Sprite(mat);
    sp.scale.set(opts.scaleX || 8, opts.scaleY || 3, 1);
    return sp;
  }

  // ---------- Build 3D Daylight Stadium (with Fair vs Foul Territory) ----------
  const batterGroup = new T.Group();
  let batterBatPivot = null;
  let parkMats = null;
  const stadium = new T.Group();
  const ground = {};
  const peopleGroup = new T.Group();
  scene.add(peopleGroup);
  function buildStadium() {

    const F = B.FIELD;
    const LINE = F.foulLineDeg * DEG;

    // Surfaces are drawn in grey and take the park's own colour. One picture covers 24 m of grass or 8 m of dirt.
    const greyTexture = (size, metres, noise, stripes) => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = size;
      const gg = cv.getContext('2d');
      gg.fillStyle = '#ececec';
      gg.fillRect(0, 0, size, size);
      if (stripes) {
        gg.fillStyle = 'rgba(0,0,0,0.11)';
        gg.fillRect(0, 0, size / 4, size);
        gg.fillRect(size / 2, 0, size / 4, size);
        if (stripes === 'cross') {
          gg.fillRect(0, 0, size, size / 4);
          gg.fillRect(0, size / 2, size, size / 4);
        }
      }
      const idata = gg.getImageData(0, 0, size, size);
      const d = idata.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = (Math.random() - 0.5) * noise;
        for (let j = 0; j < 3; j++) d[i + j] = clamp(d[i + j] + n, 0, 255);
      }
      gg.putImageData(idata, 0, 0);
      const tex = new T.CanvasTexture(cv);
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      tex.repeat.set(1 / metres, 1 / metres);
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    };
    ground.mow = { cross: greyTexture(512, 24, 16, 'cross'), stripe: greyTexture(512, 24, 16, 'stripe'), plain: greyTexture(256, 24, 10) };

    const grassMat = new T.MeshLambertMaterial({ map: ground.mow.cross });
    const dirtMat = new T.MeshLambertMaterial({ map: greyTexture(256, 8, 30) });
    const chalkMat = new T.MeshBasicMaterial({ color: 0xffffff });
    parkMats = { chalkMat, grassMat, dirtMat };

    // 1. The outfield grass is cut to the shape of each park in buildPark

    // 2. MLB Regulation Infield Dirt Arc (centered at pitcher's rubber 18.44m, outer arc radius 28.96m / 95ft)
    const dirtShape = new T.Shape();
    dirtShape.moveTo(0, 0); // Home plate
    dirtShape.lineTo(27.51, -27.51); // 3B foul line intersection
    dirtShape.absarc(18.44, 0, 28.96, -1.252, 1.252, false); // Sweeping arc behind 2nd base
    dirtShape.lineTo(27.51, 27.51); // 1B foul line intersection
    dirtShape.closePath();

    const infieldDirt = new T.Mesh(new T.ShapeGeometry(dirtShape), dirtMat);
    infieldDirt.rotation.x = -Math.PI / 2;
    infieldDirt.position.y = 0.003;
    stadium.add(infieldDirt);
    ground.infieldDirt = infieldDirt;

    // 3. Inner Grass Diamond (lush green diamond between basepaths)
    const innerGrassShape = new T.Shape();
    innerGrassShape.moveTo(4.2, 0);
    innerGrassShape.lineTo(18.0, 15.6);
    innerGrassShape.lineTo(35.0, 0);
    innerGrassShape.lineTo(18.0, -15.6);
    innerGrassShape.closePath();

    const innerGrass = new T.Mesh(new T.ShapeGeometry(innerGrassShape), grassMat);
    innerGrass.rotation.x = -Math.PI / 2;
    innerGrass.position.y = 0.008;
    stadium.add(innerGrass);
    ground.innerGrass = innerGrass;

    // 4. Elevated Pitcher's Mound & Pitching Rubber (18.44m from home plate)
    const mound = new T.Mesh(new T.CylinderGeometry(2.1, 2.74, 0.25, 36), dirtMat);
    mound.position.set(18.44, 0.125, 0);
    stadium.add(mound);

    const rubber = new T.Mesh(new T.BoxGeometry(0.61, 0.05, 0.15), chalkMat);
    rubber.position.set(18.44, 0.25, 0);
    stadium.add(rubber);

    // Home plate dirt circle cutout
    const homeDirt = new T.Mesh(new T.CircleGeometry(4.0, 48), dirtMat);
    homeDirt.rotation.x = -Math.PI / 2;
    homeDirt.position.set(0, 0.006, 0);
    stadium.add(homeDirt);

    // Sliding pit dirt cutouts around 1B, 2B, 3B
    [[19.4, 19.4], [38.79, 0], [19.4, -19.4]].forEach(([bx, bz]) => {
      const pit = new T.Mesh(new T.CircleGeometry(3.5, 32), dirtMat);
      pit.rotation.x = -Math.PI / 2;
      pit.position.set(bx, 0.007, bz);
      stadium.add(pit);
    });

    // Bases (1B, 2B, 3B regulation white cushions)
    const baseGeo = new T.BoxGeometry(0.38, 0.07, 0.38);
    [[19.4, 19.4], [38.79, 0], [19.4, -19.4]].forEach(([bx, bz]) => {
      const b = new T.Mesh(baseGeo, chalkMat);
      b.position.set(bx, 0.045, bz);
      b.rotation.y = Math.PI / 4;
      stadium.add(b);
    });

    // Home plate & Batter's Boxes
    const plate = new T.Mesh(new T.BoxGeometry(0.43, 0.04, 0.43), chalkMat);
    plate.position.set(0, 0.02, 0);
    stadium.add(plate);

    for (const zOff of [-1.02, 1.02]) {
      const box = new T.Mesh(new T.BoxGeometry(1.8, 0.02, 1.15), chalkMat);
      const boxInner = new T.Mesh(new T.BoxGeometry(1.68, 0.022, 1.03), dirtMat);
      box.position.set(0.12, 0.015, zOff);
      boxInner.position.set(0.12, 0.016, zOff);
      stadium.add(box, boxInner);
    }

    // Coaches' boxes in foul territory
    for (const sign of [-1, 1]) {
      const cBox = new T.Mesh(new T.BoxGeometry(6.0, 0.02, 1.6), chalkMat);
      const cInner = new T.Mesh(new T.BoxGeometry(5.8, 0.022, 1.4), grassMat);
      cBox.position.set(22.0, 0.015, sign * 26.5);
      cBox.rotation.y = -sign * LINE;
      cInner.position.copy(cBox.position);
      cInner.rotation.copy(cBox.rotation);
      stadium.add(cBox, cInner);
    }

    // On-deck circles in foul territory
    const onDeckMat = new T.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.8 });
    const onDeckInnerMat = new T.MeshStandardMaterial({ color: 0xb45309, roughness: 0.8 });
    for (const sign of [-1, 1]) {
      const deckRing = new T.Mesh(new T.RingGeometry(0.75, 1.5, 32), onDeckMat);
      deckRing.rotation.x = -Math.PI / 2;
      deckRing.position.set(5.5, 0.012, sign * 11.5);
      const deckCore = new T.Mesh(new T.CircleGeometry(0.75, 32), onDeckInnerMat);
      deckCore.rotation.x = -Math.PI / 2;
      deckCore.position.set(5.5, 0.013, sign * 11.5);
      stadium.add(deckRing, deckCore);
    }

    // 5. Net 18.3m behind home plate (walls, poles and stands live in buildPark)
    const sideOff = 16;
    const tJoin = Math.sqrt(Math.max(0, F.backstopM ** 2 - sideOff ** 2));
    const phiJoin = LINE + Math.atan2(sideOff, tJoin);
    const thStart = Math.PI / 2 - (2 * Math.PI - phiJoin);
    const thLen = 2 * Math.PI - 2 * phiJoin;
    const backstopNet = new T.Mesh(
      new T.CylinderGeometry(F.backstopM, F.backstopM, 8.5, 48, 6, true, thStart, thLen),
      new T.MeshBasicMaterial({ color: 0x475569, wireframe: true, transparent: true, opacity: 0.16 })
    );
    backstopNet.position.y = 6.75;
    stadium.add(backstopNet);

    const backLbl = makeTextSprite('本壘後方擋網 18.3m（界外區）', {
      w: 500, h: 90, font: 'bold 30px "Segoe UI", "Microsoft JhengHei", sans-serif',
      color: '#991b1b', bg: 'rgba(254,226,226,0.94)', border: '#dc2626', scaleX: 11.5, scaleY: 2.1
    });
    backLbl.position.set(-F.backstopM - 1, 12.2, 0);
    stadium.add(backLbl);
    ground.backLabel = backLbl;

    stadium.traverse((o) => { o.receiveShadow = true; });
    scene.add(stadium);
  }

  // ---------- Park-specific geometry: field shape, foul lines, poles, outfield wall, labels and the stadium itself ----------
  const parkGroup = new T.Group();
  scene.add(parkGroup);
  let kit = null;

  function disposePark() {
    const shared = Object.values(parkMats);
    parkGroup.traverse((o) => {
      if (o === parkGroup) return;
      if (o.geometry && !o.isSprite) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
      if (o.material && !shared.includes(o.material)) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    parkGroup.clear();
    if (scene.background && scene.background.isTexture) scene.background.dispose();
  }

  // The real photo the model was built from, shown flat next to the controls for comparison
  function showReferencePhoto(park) {
    const data = (window.ParkPhotos || {})[park.id];
    const box = $('photo-ref');
    box.hidden = !data;
    box.open = false;
    $('photo-box').textContent = '';
    $('photo-credit').textContent = '';
    if (!data) return;
    const link = document.createElement('a');
    link.href = data.page;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = `照片：${data.author}，${data.license}`;
    $('photo-credit').append(link);
  }

  // Sky: a gradient from the horizon up, with soft clouds in the daytime
  function skyTexture(look) {
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 512;
    const x = cv.getContext('2d');
    const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;
    const gr = x.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, hex(look.skyHigh)); gr.addColorStop(0.3, hex(look.skyHigh));
    gr.addColorStop(0.5, hex(look.skyLow)); gr.addColorStop(1, hex(look.skyLow));
    x.fillStyle = gr; x.fillRect(0, 0, 1024, 512);
    if (look.clouds) for (let i = 0; i < 26; i++) {
      const cx = (i * 397) % 1024, cy = 130 + (i * 83) % 95, w = 50 + (i * 61) % 110;
      for (let k = 0; k < 9; k++) {
        const px = cx + (k / 8 - 0.5) * w, py = cy + Math.sin(k * 2.3 + i) * 4, rad = 7 + (k * 5 + i * 3) % 12;
        const c = x.createRadialGradient(px, py, 0, px, py, rad);
        c.addColorStop(0, `rgba(255,255,255,${0.2 * look.clouds})`); c.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = c; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      }
    }
    const t = new T.CanvasTexture(cv);
    t.mapping = T.EquirectangularReflectionMapping;
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }

  function lightPark(park, look) {
    scene.background = park.dome ? new T.Color(look.skyLow) : skyTexture(look);
    scene.fog.color.set(look.skyLow);
    scene.fog.density = park.dome ? 0.0004 : 0.0007;
    ambient.color.set(look.ambient || 0xe4edf8);
    ambient.groundColor.set(0x77806a);
    ambient.intensity = look.ambientPower || 1.7;
    sun.color.set(look.sunColor || 0xfff1d8);
    sun.intensity = look.sunPower === undefined ? 2.3 : look.sunPower;
    const [az, el] = look.sun || [200, 48]; // where the sun is: direction from home plate, height above the horizon
    sun.position.set(45 + 320 * Math.cos(az * DEG) * Math.cos(el * DEG), 320 * Math.sin(el * DEG), 320 * Math.sin(az * DEG) * Math.cos(el * DEG));
    fill.intensity = look.fill === undefined ? 0.45 : look.fill;
    renderer.shadowMap.needsUpdate = true;
  }

  // Outside the park, or under a deck, whatever stands between the camera and the field is cut away.
  // Only the stadium itself is cut, not the ground, so the plane is set on the materials of `kit`.
  const cutPlane = new T.Plane(new T.Vector3(0, 1, 0), 1e5);
  function updateCutaway() {
    cutPlane.set(cutPlane.normal.set(0, 1, 0), 1e5);
    if (!kit) return;
    const c = camera.position;
    if (kit.roof && c.y > kit.roof(c.x, c.z)) {
      cutPlane.set(cutPlane.normal.set(0, -1, 0), kit.rimY);
      return;
    }
    let best = null, bestD = Infinity;
    for (const p of kit.path) { const d = (p.x - c.x) ** 2 + (p.z - c.z) ** 2; if (d < bestD) { bestD = d; best = p; } }
    const out = (c.x - best.x) * best.nx + (c.z - best.z) * best.nz;
    if (out < 0.4 || (kit.seatPos && c.distanceTo(kit.seatPos) < 2)) return; // sitting in the stands: everything stays
    if (!kit.blocked(best.a, out, c.y)) return;
    // The stand in the way is the one the line of sight crosses
    const t = camOrbit.target, vx = c.x - t.x, vz = c.z - t.z, len = Math.hypot(vx, vz) || 1;
    let near = Infinity;
    for (const p of kit.path) {
      if ((p.nx * vx + p.nz * vz) / len < 0.25) continue;
      const off = Math.abs((p.x - t.x) * vz - (p.z - t.z) * vx) / len;
      if (off < near) { near = off; best = p; }
    }
    // Cut along the front wall on the camera's side, far enough in to clear every stand facing the same way
    let front = Infinity;
    for (const p of kit.path) if (p.nx * best.nx + p.nz * best.nz > 0.8) front = Math.min(front, p.x * best.nx + p.z * best.nz);
    cutPlane.set(cutPlane.normal.set(-best.nx, 0, -best.nz), front + 0.3);
  }

  // Quad strip swept over spray angle; each edge is given by a (deg) => [radius, y] function.
  function sweepStrip(degs, inner, outer, mat) {
    const pos = [], idx = [];
    degs.forEach((d, i) => {
      for (const edge of [inner, outer]) {
        const [rad, y] = edge(d);
        pos.push(rad * Math.cos(d * DEG), y, rad * Math.sin(d * DEG));
      }
      if (i > 0) {
        const k = 2 * i;
        idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    });
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return new T.Mesh(geo, mat);
  }

  function buildPark(park) {
    disposePark();
    const F = B.FIELD;
    const LINE = F.foulLineDeg * DEG;
    const { chalkMat, grassMat, dirtMat } = parkMats;
    const look = window.ParkModels.look(park.id);
    ground.infieldDirt.visible = look.infield !== 'turf';
    ground.innerGrass.visible = look.infield !== 'dirt';
    grassMat.map = ground.mow[look.mow || 'cross'];
    grassMat.color.set(look.grass);
    dirtMat.color.set(look.dirt);
    const dist = (d) => B.wallAt(park, d).distanceM;
    const height = (d) => B.wallAt(park, d).heightM;
    // Sample every 0.75°, plus both sides of every height step so steps stay vertical.
    const degs = [];
    for (let d = -45; d <= 45; d += 0.75) degs.push(d);
    park.heights.slice(1).forEach(([d]) => degs.push(d - 0.01, d));
    park.points.forEach(([d]) => degs.push(d));
    degs.sort((a, b) => a - b);

    for (const sign of [-1, 1]) {
      const poleR = dist(sign * F.foulLineDeg);
      const poleH = height(sign * F.foulLineDeg);
      const [px, pz] = [poleR * Math.cos(LINE), sign * poleR * Math.sin(LINE)];

      const line = new T.Mesh(new T.BoxGeometry(poleR, 0.03, 0.15), chalkMat);
      line.rotation.y = -sign * LINE;
      line.position.set(px / 2, 0.018, pz / 2);
      const pole = new T.Mesh(
        new T.CylinderGeometry(0.2, 0.2, 20, 12),
        new T.MeshLambertMaterial({ color: look.pole || 0xf2c21a, emissive: 0x4a3600 })
      );
      pole.position.set(px, 10, pz);
      const poleLbl = makeTextSprite(`${sign < 0 ? '左外野標竿' : '右外野標竿'} ${Math.round(poleR)}m`, {
        w: 380, h: 86, font: 'bold 30px "Segoe UI", sans-serif',
        color: '#1f3140', bg: 'rgba(254,240,138,0.94)', border: '#ca8a04', scaleX: 10.5, scaleY: 2.3
      });
      poleLbl.position.set(px, 21.8, pz);
      parkGroup.add(line, pole, poleLbl);

    }

    // Grass cut to the shape of the park, then the outfield wall with its home-run line
    kit = window.StadiumKit.create(T, park, { wallAt: B.wallAt, backstopM: F.backstopM, foul: look.foul, fans: look.fans });
    const fieldShape = new T.Shape(kit.P.map((p) => new T.Vector2(p.x, -p.z)));
    const masterField = new T.Mesh(new T.ShapeGeometry(fieldShape), grassMat);
    masterField.rotation.x = -Math.PI / 2;
    masterField.position.y = -0.01;
    masterField.receiveShadow = true;
    const outside = new T.Mesh(new T.CircleGeometry(700, 64), new T.MeshLambertMaterial({ color: look.outside || 0x77796f }));
    outside.rotation.x = -Math.PI / 2;
    outside.position.set(45, -0.35, 0);
    const wallMesh = sweepStrip(degs, (d) => [dist(d), 0], (d) => [dist(d), height(d)],
      new T.MeshLambertMaterial({ color: look.wall, side: T.DoubleSide }));
    wallMesh.receiveShadow = true;
    const homeRunLine = sweepStrip(degs, (d) => [dist(d) - 0.03, height(d) - 0.05], (d) => [dist(d) - 0.03, height(d) + 0.18],
      new T.MeshBasicMaterial({ color: look.line || 0xfacc15, side: T.DoubleSide }));
    parkGroup.add(masterField, outside, wallMesh, homeRunLine);

    // Published distances written above the wall
    park.points.slice(1, -1).forEach(([d, m]) => {
      const lbl = makeTextSprite(`${Math.round(m)}m`, {
        w: 190, h: 88, font: 'bold 34px "Segoe UI", sans-serif',
        color: '#1f3140', bg: 'rgba(254,240,138,0.95)', border: '#ca8a04', scaleX: 5.6, scaleY: 2.6
      });
      lbl.position.set(m * Math.cos(d * DEG), height(d) + 2.2, m * Math.sin(d * DEG));
      parkGroup.add(lbl);
    });

    // Distance arcs (50m, 100m), drawn only where they are in front of the wall
    const arcMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, side: T.DoubleSide });
    for (const arc of [50, 100]) {
      const inside = degs.filter((d) => dist(d) > arc + 1);
      if (inside.length > 1) {
        parkGroup.add(sweepStrip(inside, () => [arc - 0.16, 0.016], () => [arc + 0.16, 0.016], arcMat));
      }
      const lbl = makeTextSprite(`${arc}m`, {
        color: '#1f3140', bg: 'rgba(255,255,255,0.92)', border: '#cbd5e1', scaleX: 7, scaleY: 2.5
      });
      lbl.position.set(arc, 1.5, 10);
      parkGroup.add(lbl);
    }

    const model = window.ParkModels.build(kit, park, look);
    kit.path = kit.P;
    kit.blocked = model.blocked;
    kit.seatNear = model.seatNear;
    kit.roof = model.roof;
    kit.rimY = model.rimY;
    kit.g.traverse((o) => { if (o.material) o.material.clippingPlanes = [cutPlane]; });
    parkGroup.add(kit.g);
    lightPark(park, look);
    showReferencePhoto(park);
  }

  // ---------- Build 3D Mannequins ----------
  function makeLimb(r, len, mat) {
    const g = new T.Group();
    const cyl = new T.Mesh(new T.CylinderGeometry(r, r * 0.9, len, 14), mat);
    cyl.position.y = -len / 2;
    const joint = new T.Mesh(new T.SphereGeometry(r * 1.05, 14, 12), mat);
    g.add(joint, cyl);
    return g;
  }

  function buildMannequins() {
    const batterMat = new T.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.15 });
    batterGroup.position.set(-0.15, 0, -0.88); // Right-handed batter stands on 3B side (−Z)

    const torso = new T.Mesh(new T.CylinderGeometry(0.19, 0.16, 0.62, 16), batterMat);
    torso.position.set(0, 1.15, 0);
    const head = new T.Mesh(new T.SphereGeometry(0.15, 18, 16), batterMat);
    head.position.set(0, 1.62, 0);
    batterGroup.add(torso, head);

    const lLeg = makeLimb(0.085, 0.82, batterMat);
    lLeg.position.set(0.12, 0.84, 0.06);
    lLeg.rotation.z = 0.12;
    const rLeg = makeLimb(0.085, 0.82, batterMat);
    rLeg.position.set(-0.12, 0.84, -0.08);
    rLeg.rotation.z = -0.15;
    batterGroup.add(lLeg, rLeg);

    batterBatPivot = new T.Group();
    batterBatPivot.position.set(0.05, 1.32, 0.15);

    const armL = makeLimb(0.065, 0.48, batterMat);
    armL.rotation.x = Math.PI / 2.4;
    armL.rotation.z = -0.35;
    batterBatPivot.add(armL);

    const batMat = new T.MeshStandardMaterial({ color: 0x9a5b25, roughness: 0.55 });
    const bat = new T.Mesh(new T.CylinderGeometry(0.036, 0.018, 0.92, 14), batMat);
    bat.position.set(0.28, 0.05, 0.38);
    bat.rotation.x = -Math.PI / 2.2;
    bat.rotation.z = -0.45;
    batterBatPivot.add(bat);

    batterGroup.add(batterBatPivot);
    peopleGroup.add(batterGroup);

    const darkMat = new T.MeshStandardMaterial({ color: 0x475569, roughness: 0.55 });
    const catcher = new T.Group();
    catcher.position.set(-1.35, 0, 0);
    const cTorso = new T.Mesh(new T.CylinderGeometry(0.2, 0.17, 0.52, 14), darkMat);
    cTorso.position.set(0, 0.78, 0);
    cTorso.rotation.z = -0.25;
    const cHead = new T.Mesh(new T.SphereGeometry(0.15, 16, 14), darkMat);
    cHead.position.set(0.06, 1.16, 0);
    const cLegL = makeLimb(0.085, 0.55, darkMat);
    cLegL.position.set(0, 0.55, -0.22);
    cLegL.rotation.x = -0.35;
    const cLegR = makeLimb(0.085, 0.55, darkMat);
    cLegR.position.set(0, 0.55, 0.22);
    cLegR.rotation.x = 0.35;
    catcher.add(cTorso, cHead, cLegL, cLegR);
    peopleGroup.add(catcher);

    const umpire = new T.Group();
    umpire.position.set(-2.25, 0, 0.12);
    const uTorso = new T.Mesh(new T.CylinderGeometry(0.21, 0.18, 0.65, 14), darkMat);
    uTorso.position.set(0, 1.15, 0);
    const uHead = new T.Mesh(new T.SphereGeometry(0.15, 16, 14), darkMat);
    uHead.position.set(0, 1.62, 0);
    const uLegL = makeLimb(0.085, 0.82, darkMat);
    uLegL.position.set(0, 0.82, -0.16);
    const uLegR = makeLimb(0.085, 0.82, darkMat);
    uLegR.position.set(0, 0.82, 0.16);
    umpire.add(uTorso, uHead, uLegL, uLegR);
    peopleGroup.add(umpire);

    const fielderCoords = [
      [18.4, 0], [34, -14], [34, 14], [26, -22], [26, 22],
      [78, -36], [86, 0], [78, 36]
    ];
    const fielderMat = new T.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    fielderCoords.forEach(([fx, fz]) => {
      const f = new T.Mesh(new T.CylinderGeometry(0.25, 0.25, 1.75, 10), fielderMat);
      f.position.set(fx, 0.88, fz);
      peopleGroup.add(f);
    });
  }

  buildStadium();
  buildMannequins();
  peopleGroup.traverse((o) => { o.castShadow = true; });
  buildPark(B.getPark(state.parkId));

  // ---------- Dynamic 3D Trajectory Group (Sleek Luminous Tracers) ----------
  const trajGroup = new T.Group();
  scene.add(trajGroup);

  const ballGlowTex = makeGlowTexture('#ffe600');
  const activeBall = new T.Mesh(
    new T.SphereGeometry(0.42, 20, 16),
    new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 })
  );
  const activeBallHalo = new T.Sprite(
    new T.SpriteMaterial({
      map: ballGlowTex,
      color: 0xffea00,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false
    })
  );
  activeBallHalo.scale.set(3.4, 3.4, 1);
  activeBall.add(activeBallHalo);
  scene.add(activeBall);

  const dropLineGeo = new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]);
  const dropLine = new T.Line(
    dropLineGeo,
    new T.LineBasicMaterial({ color: 0xffea00, transparent: true, opacity: 0.7, blending: T.AdditiveBlending })
  );
  scene.add(dropLine);

  const groundShadow = new T.Mesh(
    new T.RingGeometry(0.25, 0.95, 24),
    new T.MeshBasicMaterial({ color: 0xffea00, transparent: true, opacity: 0.85, side: T.DoubleSide })
  );
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = 0.04;
  scene.add(groundShadow);

  function clearGroup(grp) {
    while (grp.children.length > 0) {
      const c = grp.children.pop();
      if (c.geometry) c.geometry.dispose();
      if (c.material) {
        if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
        else {
          if (c.isSprite && c.material.map) c.material.map.dispose(); // each label draws its own texture
          c.material.dispose();
        }
      }
    }
  }

  // Convert 2D plane path (x, y) + horizontal sprayDeg into 3D coordinates (X, Y, Z)
  function samplePathUpToTime(sim, tNow, sprayDeg) {
    const path = sim.path;
    const tMax = sim.wallHitTimeS === null ? tNow : Math.min(tNow, sim.wallHitTimeS); // stops at the wall
    const sRad = (Number(sprayDeg) || 0) * DEG;
    const cosS = Math.cos(sRad);
    const sinS = Math.sin(sRad);
    const pts = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (p.t <= tMax) {
        pts.push(new T.Vector3(p.x * cosS, p.y, p.x * sinS));
      } else {
        if (i > 0) {
          const prev = path[i - 1];
          const f = clamp((tMax - prev.t) / Math.max(1e-6, p.t - prev.t), 0, 1);
          const x = prev.x + f * (p.x - prev.x);
          const y = prev.y + f * (p.y - prev.y);
          pts.push(new T.Vector3(x * cosS, y, x * sinS));
        }
        break;
      }
    }
    return pts;
  }

  // High-Grade Sleek Statcast Trajectory Renderer (Multi-Layer Luminous Tracer)
  function buildTubeMesh(pts, radius, color, opacity, additive, depthWrite) {
    if (pts.length < 2) return null;
    const curve = new T.CatmullRomCurve3(pts, false, 'centripetal');
    const segs = Math.min(220, Math.max(16, pts.length * 3));
    const geo = new T.TubeGeometry(curve, segs, radius, 10, false);
    const mat = new T.MeshBasicMaterial({
      color,
      transparent: opacity < 1 || additive,
      opacity,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
      depthWrite: additive ? false : (depthWrite !== undefined ? depthWrite : true)
    });
    return new T.Mesh(geo, mat);
  }

  function addStatcastTracer(grp, pts, opts) {
    if (pts.length < 2) return;
    // 1. Sleek, thin main core tube (radius 0.08m ~ 0.105m instead of previous chunky 0.36m!)
    const core = buildTubeMesh(pts, opts.coreRadius || 0.10, opts.coreColor, opts.coreOpacity !== undefined ? opts.coreOpacity : 1.0, false, true);
    if (core) grp.add(core);

    // 2. High-intensity optic center filament (bright luminous core, radius ~0.045m)
    if (opts.filamentColor) {
      const filament = buildTubeMesh(pts, opts.filamentRadius || 0.045, opts.filamentColor, 0.95, false, true);
      if (filament) grp.add(filament);
    }

    // 3. Subtle luminous neon bloom halo (radius ~0.22m, additive blending)
    if (opts.haloColor) {
      const halo = buildTubeMesh(pts, opts.haloRadius || 0.22, opts.haloColor, opts.haloOpacity || 0.38, true, false);
      if (halo) grp.add(halo);
    }
  }

  function rebuild3DTrajectories() {
    clearGroup(trajGroup);

    if (state.mode === 'single') {
      const cmp = state.comparison;
      if (!cmp) return;

      const sRad = (Number(state.sprayDeg) || 0) * DEG;
      const cosS = Math.cos(sRad);
      const sinS = Math.sin(sRad);

      // 1. Vacuum comparison trajectory (⚪ 銀白對照線，教科書拋物線，45° 最遠)
      if (state.showVacuum && cmp.vacuum) {
        const vacPts = samplePathUpToTime(cmp.vacuum, state.animTime, state.sprayDeg);
        addStatcastTracer(trajGroup, vacPts, {
          coreRadius: 0.065,
          coreColor: 0xe2e8f0,
          coreOpacity: 0.85,
          filamentRadius: 0.025,
          filamentColor: 0xffffff,
          haloRadius: 0.13,
          haloColor: 0x94a3b8,
          haloOpacity: 0.30
        });

        // 3D floating badge on Vacuum trajectory
        if (state.animTime >= Math.min(0.8, cmp.vacuum.apexTimeS) && vacPts.length > 3) {
          const vx = cmp.vacuum.apexX * cosS;
          const vz = cmp.vacuum.apexX * sinS;
          const vy = cmp.vacuum.apexM;
          const vacLbl = makeTextSprite(`⚪ 真空無阻力 · 最高點 ${vy.toFixed(1)}m`, {
            w: 380, h: 76, font: 'bold 26px "Segoe UI", sans-serif',
            color: '#0f172a', bg: 'rgba(241, 245, 249, 0.94)', border: '#94a3b8',
            scaleX: 9.8, scaleY: 2.3
          });
          vacLbl.position.set(vx, vy + 2.4, vz);
          trajGroup.add(vacLbl);
        }
      }

      // 2. Drag-only comparison trajectory (🔵 皇家藍，僅空氣阻力，無後旋升力)
      if (state.showDragOnly && cmp.dragOnly) {
        const dragPts = samplePathUpToTime(cmp.dragOnly, state.animTime, state.sprayDeg);
        addStatcastTracer(trajGroup, dragPts, {
          coreRadius: 0.075,
          coreColor: 0x3b82f6,
          coreOpacity: 0.9,
          filamentRadius: 0.032,
          filamentColor: 0xeff6ff,
          haloRadius: 0.16,
          haloColor: 0x60a5fa,
          haloOpacity: 0.35
        });

        // 3D floating badge on Drag-only trajectory
        if (state.animTime >= Math.min(0.7, cmp.dragOnly.apexTimeS) && dragPts.length > 3) {
          const dx = cmp.dragOnly.apexX * cosS;
          const dz = cmp.dragOnly.apexX * sinS;
          const dy = cmp.dragOnly.apexM;
          const dragLbl = makeTextSprite(`🔵 僅空氣阻力 · 最高點 ${dy.toFixed(1)}m`, {
            w: 360, h: 76, font: 'bold 26px "Segoe UI", sans-serif',
            color: '#1e3a8a', bg: 'rgba(219, 234, 254, 0.94)', border: '#3b82f6',
            scaleX: 9.2, scaleY: 2.3
          });
          dragLbl.position.set(dx, dy + 2.4, dz);
          trajGroup.add(dragLbl);
        }
      }

      // 3. Full Aerodynamic trajectory (🌟 耀眼金黃 for Fair; 🔴 雷射紅 for Foul)
      const fullPts = samplePathUpToTime(cmp.full, state.animTime, state.sprayDeg);
      const isFoul = !cmp.full.isFair;
      const isBarrel = cmp.full.isBarrel && cmp.full.isFair;

      let tracerOpts;
      let haloColorHex;
      let apexBorderColor;
      let apexBgColor;
      let apexTextColor;
      let apexTitle;

      if (isFoul) {
        // Laser Crimson (界外球 / 60°~90° 倒退沖天炮)
        tracerOpts = {
          coreRadius: 0.105,
          coreColor: 0xff1744,
          filamentRadius: 0.045,
          filamentColor: 0xfff1f2,
          haloRadius: 0.23,
          haloColor: 0xff0033,
          haloOpacity: 0.42
        };
        haloColorHex = 0xff1744;
        apexBorderColor = '#ff1744';
        apexBgColor = 'rgba(254, 226, 226, 0.95)';
        apexTextColor = '#991b1b';
        apexTitle = '🔴 界外球';
      } else if (isBarrel) {
        // MLB Barrel 全壘打甜蜜區 — 耀眼金黃白金光束
        tracerOpts = {
          coreRadius: 0.108,
          coreColor: 0xffea00,
          filamentRadius: 0.048,
          filamentColor: 0xffffff,
          haloRadius: 0.24,
          haloColor: 0xffd600,
          haloOpacity: 0.46
        };
        haloColorHex = 0xffea00;
        apexBorderColor = '#eab308';
        apexBgColor = 'rgba(254, 240, 138, 0.95)';
        apexTextColor = '#78350f';
        apexTitle = '🌟 真實擊球 (Barrel)';
      } else {
        // 一般界內球 — 亦為耀眼金黃白金光束，完全避免與草皮綠色混淆
        tracerOpts = {
          coreRadius: 0.102,
          coreColor: 0xffea00,
          filamentRadius: 0.045,
          filamentColor: 0xffffff,
          haloRadius: 0.22,
          haloColor: 0xffd600,
          haloOpacity: 0.42
        };
        haloColorHex = 0xffea00;
        apexBorderColor = '#eab308';
        apexBgColor = 'rgba(254, 240, 138, 0.95)';
        apexTextColor = '#78350f';
        apexTitle = '🌟 真實擊球 (阻力+升力)';
      }

      addStatcastTracer(trajGroup, fullPts, tracerOpts);

      if (fullPts.length > 0) {
        const tip = fullPts[fullPts.length - 1];
        activeBall.visible = true;
        activeBall.position.copy(tip);
        activeBallHalo.material.color.setHex(haloColorHex);

        dropLine.visible = true;
        dropLine.geometry.setFromPoints([
          tip,
          new T.Vector3(tip.x, 0.02, tip.z)
        ]);
        dropLine.material.color.setHex(haloColorHex);
        dropLine.material.opacity = 0.65;

        groundShadow.visible = true;
        groundShadow.position.set(tip.x, 0.04, tip.z);
        groundShadow.material.color.setHex(haloColorHex);
      }

      // Apex Marker & Vertical Guide (最高點標記)
      if (cmp.full.apexM > 2 && fullPts.length > 3) {
        const apexX = cmp.full.apexX * cosS;
        const apexZ = cmp.full.apexX * sinS;
        const apexY = cmp.full.apexM;
        const apexPos = new T.Vector3(apexX, apexY, apexZ);

        // 球行經或越過最高點時顯現標記
        const curMaxY = fullPts.reduce((m, p) => Math.max(m, p.y), 0);
        if (curMaxY >= apexY * 0.94 || state.animTime >= cmp.full.hangTimeS * 0.45) {
          const apexDropGeo = new T.BufferGeometry().setFromPoints([
            apexPos,
            new T.Vector3(apexX, 0.03, apexZ)
          ]);
          const apexDropLine = new T.Line(
            apexDropGeo,
            new T.LineBasicMaterial({ color: haloColorHex, transparent: true, opacity: 0.45, depthWrite: false })
          );
          trajGroup.add(apexDropLine);

          const ringGeo = new T.RingGeometry(0.32, 0.62, 24);
          const ringMesh = new T.Mesh(
            ringGeo,
            new T.MeshBasicMaterial({ color: haloColorHex, side: T.DoubleSide, transparent: true, opacity: 0.85 })
          );
          ringMesh.position.copy(apexPos);
          ringMesh.rotation.x = -Math.PI / 2;
          trajGroup.add(ringMesh);

          const apexLbl = makeTextSprite(`${apexTitle} · 最高點 ${apexY.toFixed(1)}m`, {
            w: 430, h: 80, font: 'bold 27px "Segoe UI", sans-serif',
            color: apexTextColor, bg: apexBgColor,
            border: apexBorderColor,
            scaleX: 11.2, scaleY: 2.3
          });
          apexLbl.position.set(apexX, apexY + 2.5, apexZ);
          trajGroup.add(apexLbl);
        }
      }
    } else {
      // FAN MODE: 0° ~ 90° simultaneous fan trajectories!
      activeBall.visible = false;
      dropLine.visible = false;
      groundShadow.visible = false;

      const bz = B.barrelZone(state.speedKmh);
      const webPoints = [];
      const barrelApexSum = new T.Vector3();
      let barrelCount = 0;

      state.fanTrajectories.forEach((sim) => {
        const deg = sim.config.angleDeg;
        if (state.fanFilter === '0-60' && deg > 60) return;
        if (state.fanFilter === '60-90' && deg < 60) return;

        const pts = samplePathUpToTime(sim, state.animTime, state.sprayDeg);
        if (pts.length < 2) return;

        const inBarrel = bz.isBarrelEligible && deg >= bz.minDeg && deg <= bz.maxDeg && sim.isFair;
        const isHighPopup = deg >= 60;

        if (inBarrel) {
          addStatcastTracer(trajGroup, pts, {
            coreRadius: 0.08,
            coreColor: 0xffea00,
            filamentRadius: 0.035,
            filamentColor: 0xffffff,
            haloRadius: 0.18,
            haloColor: 0xffd600,
            haloOpacity: 0.44
          });
          const sRad = state.sprayDeg * DEG;
          barrelApexSum.add(new T.Vector3(sim.apexX * Math.cos(sRad), sim.apexM, sim.apexX * Math.sin(sRad)));
          barrelCount++;
        } else if (isHighPopup || !sim.isFair) {
          const col = !sim.isFair ? 0xff1744 : 0xff7700;
          addStatcastTracer(trajGroup, pts, {
            coreRadius: 0.055,
            coreColor: col,
            haloRadius: 0.13,
            haloColor: col,
            haloOpacity: 0.35
          });
        } else {
          const tube = buildTubeMesh(pts, 0.045, 0x64748b, 0.45, false, true);
          if (tube) trajGroup.add(tube);
        }

        webPoints.push(pts);
      });

      if (webPoints.length > 2) {
        const ribVerts = [];
        const maxLen = Math.max(...webPoints.map((p) => p.length));
        for (let k = 4; k < maxLen; k += 6) {
          for (let j = 0; j < webPoints.length - 1; j++) {
            const pA = webPoints[j][Math.min(k, webPoints[j].length - 1)];
            const pB = webPoints[j + 1][Math.min(k, webPoints[j + 1].length - 1)];
            if (pA && pB) {
              ribVerts.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
            }
          }
        }
        if (ribVerts.length > 0) {
          const ribGeo = new T.BufferGeometry();
          ribGeo.setAttribute('position', new T.Float32BufferAttribute(ribVerts, 3));
          const ribLines = new T.LineSegments(
            ribGeo,
            new T.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28, blending: T.AdditiveBlending })
          );
          trajGroup.add(ribLines);
        }
      }

      if (bz.isBarrelEligible && barrelCount > 0 && state.animTime > 1.2 && state.fanFilter !== '60-90') {
        barrelApexSum.multiplyScalar(1 / barrelCount);
        const label = makeTextSprite(`Barrel 區間 ${bz.minDeg}～${bz.maxDeg}°`, {
          w: 380,
          h: 92,
          font: 'bold 36px "Segoe UI", sans-serif',
          color: '#78350f',
          bg: 'rgba(254, 240, 138, 0.95)',
          border: '#eab308',
          scaleX: 11.5,
          scaleY: 3.2
        });
        label.position.set(barrelApexSum.x, barrelApexSum.y + 4.5, barrelApexSum.z);
        trajGroup.add(label);
      }
    }
  }

  // ---------- Recompute Physics & Update UI ----------
  function computeAll(resetAnim) {
    const cfg = {
      speedKmh: state.speedKmh,
      angleDeg: state.angleDeg,
      sprayDeg: state.sprayDeg,
      rpm: state.rpm,
      cd: state.cd,
      altitudeM: state.altitudeM,
      windMs: state.windMs
    };
    const park = B.getPark(state.parkId);
    const wall = B.wallAt(park, state.sprayDeg);
    cfg.wallDistanceM = wall.distanceM;
    cfg.wallHeightM = wall.heightM;
    state.wall = wall;

    state.comparison = B.compareModels(cfg);
    state.sweep = B.sweepAngles(cfg, 90, 1);
    state.parkResults = B.compareParks(cfg);

    state.fanTrajectories = [];
    for (let deg = 0; deg <= 90; deg += 2) {
      state.fanTrajectories.push(B.simulateBattedBall({ ...cfg, angleDeg: deg }));
    }

    if (resetAnim) {
      state.animTime = 0;
      if (state.mode === 'single') {
        state.maxAnimTime = Math.max(
          state.comparison.full.hangTimeS,
          state.showVacuum ? Math.min(state.comparison.vacuum.hangTimeS, state.comparison.full.hangTimeS + 1.2) : 0
        );
      } else {
        state.maxAnimTime = 6.8;
      }
    }

    updateReadouts();
    updateParkPicker();
    drawAngleChart();
    drawPhaseChart();
  }

  function formatHangTime(sec) {
    const s = Math.max(0, sec);
    const whole = Math.floor(s);
    const cs = Math.floor((s - whole) * 100);
    return `0:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  function sprayDescription(sprayDeg) {
    const s = Math.round(sprayDeg);
    if (Math.abs(s) > 45) return `${s > 0 ? '+' : ''}${s}° (${s > 0 ? '右' : '左'}界外)`;
    if (s === 0) return `0° (中外野)`;
    if (s === -45) return `−45° (三壘邊線)`;
    if (s === 45) return `+45° (一壘邊線)`;
    return `${s > 0 ? '+' : ''}${s}° (${s > 0 ? '右' : '左'}外野)`;
  }

  function updateHUD() {
    const full = state.comparison ? state.comparison.full : null;
    if (!full) return;

    const bz = B.barrelZone(state.speedKmh);
    $('hud-speed').innerHTML = `${Math.round(state.speedKmh)}<small>km/h</small>`;
    $('hud-angle').innerHTML = state.mode === 'fan'
      ? (state.fanFilter === '60-90' ? `60–90<small>度</small>` : `0–90<small>度</small>`)
      : `${Math.round(state.angleDeg)}<small>度</small>`;

    const sDeg = Math.round(state.sprayDeg);
    const sDir = sDeg === 0 ? '中外野' : (sDeg > 0 ? '右外野' : '左外野');
    $('hud-spray').innerHTML = `${sDeg > 0 ? '+' : ''}${sDeg}°<small>${sDir}</small>`;

    const tCur = Math.min(state.animTime, full.wallHitTimeS === null ? full.hangTimeS : full.wallHitTimeS);
    let curX = full.carryM;
    for (let i = 0; i < full.path.length; i++) {
      if (full.path[i].t >= tCur) {
        curX = full.path[i].x;
        break;
      }
    }
    $('hud-time').textContent = formatHangTime(tCur);
    $('hud-dist').innerHTML = `${Math.round(curX)}<small>m</small>`;

    // Fair / Foul badge
    const fairBadge = $('hud-fair-badge');
    if (full.isFair) {
      fairBadge.textContent = '界內 FAIR';
      fairBadge.className = 'hud-fair-badge fair';
    } else {
      fairBadge.textContent = full.carryM <= 0 ? '界外 FOUL (本壘後方)' : '界外 FOUL (邊線外)';
      fairBadge.className = 'hud-fair-badge foul';
    }

    const outcomeEl = $('hud-outcome');
    outcomeEl.hidden = false;
    outcomeEl.className = `hud-outcome outcome-${full.outcome}`;
    outcomeEl.textContent = full.outcomeLabel;

    if (!state.storyPlaying) {
      const windStr = state.windMs === 0 ? '無風' : (state.windMs > 0 ? `順風 +${state.windMs}m/s` : `逆風 ${state.windMs}m/s`);
      $('hud-eyebrow').textContent = `${B.getPark(state.parkId).name} · ${state.speedKmh} km/h · 水平 ${sprayDescription(state.sprayDeg)} · 海拔 ${state.altitudeM}m · ${windStr}`;
      $('hud-badge').textContent = state.paused ? '已暫停' : `播放 ×${state.timeScale === 0.125 ? '1/8' : state.timeScale}`;

      if (state.mode === 'fan') {
        if (state.fanFilter === '60-90') {
          $('hud-title').textContent = `60°～90° 沖天炮與後旋倒退界外球`;
          $('hud-subtitle').textContent = `超過 83° 的沖天炮因上升段後旋馬格努斯力 (−vy) 倒退飛進本壘板後方界外區 (x < 0)！`;
        } else {
          $('hud-title').textContent = bz.isBarrelEligible
            ? `${state.speedKmh} km/h：MLB Barrel 黃金仰角 ${bz.minDeg}°～${bz.maxDeg}°（寬 ${bz.widthDeg}°）`
            : `0°～90° 全仰角軌跡展開（初速未達 158 km/h Barrel 門檻）`;
          $('hud-subtitle').textContent = `深綠色為 MLB Barrel 甜蜜區 · 紅色為 83°–90° 倒退界外球 · 橘色為 60°–82° 沖天炮`;
        }
      } else {
        if (!full.isFair && full.carryM <= 0) {
          $('hud-title').textContent = `${state.angleDeg}度：往本壘後方倒退 ${Math.abs(Math.round(full.carryM))}m（界外球）！`;
          $('hud-subtitle').textContent = `${full.outcomeLabel} · 上升段後旋馬格努斯力把球推向捕手後方 · 滯空 ${full.hangTimeS.toFixed(1)} 秒`;
        } else if (!full.isFair) {
          $('hud-title').textContent = `水平 ${sDeg > 0 ? '+' : ''}${sDeg}°：越過 ±45° 邊線形成界外球！`;
          $('hud-subtitle').textContent = `${full.outcomeLabel} · 飛行距離 ${Math.round(full.carryM)}m，但落點在界外標竿外側，不計全壘打或安打`;
        } else if (state.angleDeg >= 60) {
          $('hud-title').textContent = `${state.angleDeg}度：超高沖天炮（最高點 ${Math.round(full.apexM)}m）`;
          $('hud-subtitle').textContent = `界內飛距離僅 ${Math.round(full.carryM)}m · 滯空長達 ${full.hangTimeS.toFixed(1)} 秒（真空原本可飛 ${Math.round(state.comparison.vacuum.carryM)}m）`;
        } else if (full.outcome === 'WALL') {
          $('hud-title').textContent = `${state.angleDeg}度：打中 ${state.wall.heightM} m 高的全壘打牆！`;
          $('hud-subtitle').textContent = `牆在 ${Math.round(state.wall.distanceM)}m，球到牆時高度只有 ${full.heightAtWall.toFixed(1)}m（沒有牆的話可飛 ${Math.round(full.carryM)}m）`;
        } else if (full.outcome === 'HR') {
          $('hud-title').textContent = `${state.angleDeg}度：飛進 ${Math.round(full.carryM)}m 外野看台的全壘打！`;
          $('hud-subtitle').textContent = `界內有效全壘打 · 滯空 ${full.hangTimeS.toFixed(1)} 秒${full.isBarrel ? ' · 位於 MLB Barrel 甜蜜區' : ''}`;
        } else if (state.angleDeg <= 16) {
          $('hud-title').textContent = `${state.angleDeg}度：仰角太低（平飛安打）`;
          $('hud-subtitle').textContent = `界內 ${Math.round(full.carryM)}m · ${full.hangTimeS.toFixed(1)} 秒落地（靠後旋升力比真空 ${Math.round(state.comparison.vacuum.carryM)}m 還遠！）`;
        } else {
          $('hud-title').textContent = `${state.angleDeg}度：界內外野高飛接殺`;
          $('hud-subtitle').textContent = `真實飛距離 ${Math.round(full.carryM)}m，離 ${Math.round(state.wall.distanceM)}m 的牆還差 ${Math.max(0, state.wall.distanceM - full.carryM).toFixed(1)}m · 滯空 ${full.hangTimeS.toFixed(1)} 秒（空氣阻力吃掉 ${Math.round(state.comparison.netAeroLossM)}m）`;
        }
      }
    }
  }

  function updateReadouts() {
    const cmp = state.comparison;
    const sw = state.sweep;
    const bz = B.barrelZone(state.speedKmh);

    const mph = (state.speedKmh / 1.609344).toFixed(1);
    $('speed-out').textContent = `${state.speedKmh} km/h (${mph} mph)`;
    $('angle-out').textContent = `${state.angleDeg}°${state.angleDeg >= 60 ? ' (沖天炮區)' : ''}`;
    $('spray-out').textContent = `${sprayDescription(state.sprayDeg)} · ${cmp.full.isFair ? '界內' : '界外'}`;
    $('rpm-out').textContent = `${state.rpm} rpm`;
    $('cd-out').textContent = state.cd.toFixed(2);
    $('alt-out').textContent = state.altitudeM === 0 ? `0 m (海平面)` : `${state.altitudeM} m (ρ=${cmp.full.airDensity})`;
    $('wind-out').textContent = state.windMs === 0 ? `0 m/s (無風)` : `${state.windMs > 0 ? '+' : ''}${state.windMs} m/s (${state.windMs > 0 ? '順風' : '逆風'})`;

    $('r-fair-status').textContent = cmp.full.isFair
      ? `界內 FAIR (${cmp.full.outcomeLabel.split(' ')[0]})`
      : `界外 FOUL (${cmp.full.carryM <= 0 ? '本壘後方' : '±45°邊線外'})`;
    $('r-full-dist').textContent = `${cmp.full.carryM.toFixed(1)} m`;
    $('r-drag-dist').textContent = `${cmp.dragOnly.carryM.toFixed(1)} m`;
    $('r-vac-dist').textContent = `${cmp.vacuum.carryM.toFixed(1)} m`;
    $('r-drag-loss').textContent = `−${cmp.dragLossM.toFixed(1)} m`;
    $('r-spin-gain').textContent = `${cmp.spinGainM >= 0 ? '+' : ''}${cmp.spinGainM.toFixed(1)} m`;
    $('r-apex-time').textContent = `${cmp.full.apexM.toFixed(1)} m ／ ${cmp.full.hangTimeS.toFixed(2)} s`;
    $('r-impact-speed').textContent = `${cmp.full.impactSpeedKmh.toFixed(1)} km/h`;
    $('r-barrel-zone').textContent = bz.isBarrelEligible
      ? `${bz.minDeg}°–${bz.maxDeg}° (寬 ${bz.widthDeg}°)`
      : `無 (< 158 km/h)`;

    $('optimal-tag').textContent = `真實最佳 ${sw.optimal.full.angleDeg}° (${Math.round(sw.optimal.full.carryM)}m) · 真空 ${sw.optimal.vacuum.angleDeg}° (${Math.round(sw.optimal.vacuum.carryM)}m)`;
    $('barrel-tag').textContent = bz.isBarrelEligible
      ? `Barrel ${bz.minDeg}°–${bz.maxDeg}° (寬 ${bz.widthDeg}°)`
      : `未達 98 mph 門檻`;

    syncControlInputs();
  }

  // ---------- 2D Chart 1: 0°~90° Angle vs Carry Distance (Light Theme) ----------
  const angleCanvas = $('angle-chart');
  const angleCtx = angleCanvas.getContext('2d');

  function drawAngleChart() {
    const sw = state.sweep;
    if (!sw) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = angleCanvas.getBoundingClientRect();
    const W = Math.max(320, Math.round(rect.width * dpr));
    const H = Math.max(180, Math.round(rect.height * dpr));
    if (angleCanvas.width !== W || angleCanvas.height !== H) {
      angleCanvas.width = W;
      angleCanvas.height = H;
    }

    const g = angleCtx;
    g.save();
    g.scale(dpr, dpr);
    const w = W / dpr, h = H / dpr;
    g.clearRect(0, 0, w, h);

    const pad = { l: 44, r: 18, t: 18, b: 30 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const yMin = -35;
    const yMax = Math.max(210, Math.ceil((sw.optimal.vacuum.carryM + 15) / 20) * 20);
    const xToPx = (deg) => pad.l + (deg / 90) * pw;
    const yToPx = (dist) => pad.t + (1 - (dist - yMin) / (yMax - yMin)) * ph;

    // 1. Shaded 60°~90° Pop-up & Backward Foul Zone
    g.fillStyle = 'rgba(201, 42, 42, 0.06)';
    g.fillRect(xToPx(60), pad.t, xToPx(90) - xToPx(60), ph);

    // Shaded x < 0 (Behind home plate = Foul territory)
    const pyZero = yToPx(0);
    g.fillStyle = 'rgba(201, 42, 42, 0.09)';
    g.fillRect(pad.l, pyZero, pw, pad.t + ph - pyZero);

    // 2. Shaded MLB Barrel Zone
    if (sw.barrel.isBarrelEligible) {
      const bx1 = xToPx(sw.barrel.minDeg);
      const bx2 = xToPx(sw.barrel.maxDeg);
      g.fillStyle = 'rgba(21, 128, 61, 0.16)';
      g.fillRect(bx1, pad.t, Math.max(3, bx2 - bx1), ph);
    }

    // 3. Grid lines
    g.font = '11px "Cascadia Code", Consolas, monospace';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (const yVal of [-20, 0, 50, 100, 150, 200]) {
      if (yVal > yMax) continue;
      const py = yToPx(yVal);
      g.strokeStyle = yVal === 0 ? 'rgba(31, 49, 64, 0.45)' : 'rgba(31, 49, 64, 0.1)';
      g.lineWidth = yVal === 0 ? 1.3 : 1;
      g.beginPath();
      g.moveTo(pad.l, py);
      g.lineTo(w - pad.r, py);
      g.stroke();
      g.fillStyle = '#5d7080';
      g.fillText(`${yVal}m`, pad.l - 6, py);
    }

    // Home-run wall of the selected park, in the current spray direction
    const pyWall = yToPx(state.wall.distanceM);
    g.strokeStyle = '#d97706';
    g.lineWidth = 1.3;
    g.setLineDash([5, 4]);
    g.beginPath();
    g.moveTo(pad.l, pyWall);
    g.lineTo(w - pad.r, pyWall);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#b45309';
    g.textAlign = 'left';
    g.fillText(`${Math.round(state.wall.distanceM)}m 全壘打牆（${B.getPark(state.parkId).name}）`, pad.l + 6, pyWall - 8);

    g.fillStyle = '#c92a2a';
    g.fillText('x < 0 本壘後方界外區', pad.l + 6, pyZero + 11);

    // X-axis angle labels (0° ~ 90°)
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (const deg of [0, 15, 30, 45, 60, 75, 90]) {
      const px = xToPx(deg);
      g.strokeStyle = deg === 60 ? 'rgba(201, 42, 42, 0.3)' : 'rgba(31, 49, 64, 0.08)';
      g.beginPath();
      g.moveTo(px, pad.t);
      g.lineTo(px, pad.t + ph);
      g.stroke();
      g.fillStyle = deg >= 60 ? '#c92a2a' : '#5d7080';
      g.fillText(`${deg}°`, px, pad.t + ph + 7);
    }

    function plotCurve(arr, color, width, dash) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.setLineDash(dash || []);
      g.beginPath();
      arr.forEach((pt, i) => {
        const px = xToPx(pt.config.angleDeg);
        const py = yToPx(pt.carryM);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      });
      g.stroke();
      g.setLineDash([]);
    }

    plotCurve(sw.vacuum, '#64748b', 1.6, [5, 4]);
    plotCurve(sw.dragOnly, '#2563eb', 1.8, [2, 3]);
    plotCurve(sw.full, '#e8590c', 2.6, []);

    const curX = xToPx(state.angleDeg);
    g.strokeStyle = 'rgba(31, 49, 64, 0.45)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(curX, pad.t);
    g.lineTo(curX, pad.t + ph);
    g.stroke();

    if (state.comparison) {
      const pts = [
        { y: state.comparison.vacuum.carryM, c: '#64748b', r: 3.5 },
        { y: state.comparison.dragOnly.carryM, c: '#2563eb', r: 4 },
        { y: state.comparison.full.carryM, c: '#e8590c', r: 5.5 }
      ];
      pts.forEach((p) => {
        g.fillStyle = p.c;
        g.beginPath();
        g.arc(curX, yToPx(p.y), p.r, 0, Math.PI * 2);
        g.fill();
      });
    }

    g.restore();
  }

  // ---------- 2D Chart 2: Speed × Angle (0°~90°) Phase Diagram (Light Theme) ----------
  const phaseCanvas = $('phase-chart');
  const phaseCtx = phaseCanvas.getContext('2d');

  function drawPhaseChart() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = phaseCanvas.getBoundingClientRect();
    const W = Math.max(320, Math.round(rect.width * dpr));
    const H = Math.max(180, Math.round(rect.height * dpr));
    if (phaseCanvas.width !== W || phaseCanvas.height !== H) {
      phaseCanvas.width = W;
      phaseCanvas.height = H;
    }

    const g = phaseCtx;
    g.save();
    g.scale(dpr, dpr);
    const w = W / dpr, h = H / dpr;
    g.clearRect(0, 0, w, h);

    const pad = { l: 42, r: 18, t: 18, b: 30 };
    const pw = w - pad.l - pad.r;
    const ph = h - pad.t - pad.b;

    const vMin = 80, vMax = 195;
    const vToPx = (v) => pad.l + ((v - vMin) / (vMax - vMin)) * pw;
    const aToPx = (deg) => pad.t + (1 - deg / 90) * ph;

    // 1. 60°~90° Pop-up & Backward Foul Zone
    g.fillStyle = 'rgba(201, 42, 42, 0.08)';
    g.fillRect(pad.l, aToPx(90), pw, aToPx(60) - aToPx(90));
    g.fillStyle = '#c92a2a';
    g.font = '11px "Segoe UI", sans-serif';
    g.textAlign = 'left';
    g.fillText('60°–90° 沖天炮區 (83°+ 倒退至本壘後方界外)', pad.l + 8, aToPx(82));

    // 2. MLB Statcast Barrel Polygon
    g.fillStyle = 'rgba(21, 128, 61, 0.22)';
    g.strokeStyle = '#15803d';
    g.lineWidth = 2;
    g.beginPath();
    const speeds = [];
    for (let v = 158; v <= vMax; v += 1) speeds.push(v);
    speeds.forEach((v, idx) => {
      const bz = B.barrelZone(v);
      const px = vToPx(v);
      const py = aToPx(bz.maxDeg);
      if (idx === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    });
    for (let idx = speeds.length - 1; idx >= 0; idx--) {
      const v = speeds[idx];
      const bz = B.barrelZone(v);
      g.lineTo(vToPx(v), aToPx(bz.minDeg));
    }
    g.closePath();
    g.fill();
    g.stroke();

    // 3. Grid & Axes
    g.font = '11px "Cascadia Code", Consolas, monospace';
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (const deg of [0, 15, 30, 45, 60, 75, 90]) {
      const py = aToPx(deg);
      g.strokeStyle = deg === 60 ? 'rgba(201, 42, 42, 0.3)' : 'rgba(31, 49, 64, 0.1)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(pad.l, py);
      g.lineTo(w - pad.r, py);
      g.stroke();
      g.fillStyle = deg >= 60 ? '#c92a2a' : '#5d7080';
      g.fillText(`${deg}°`, pad.l - 6, py);
    }

    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (const v of [80, 100, 120, 140, 158, 175, 190]) {
      const px = vToPx(v);
      g.strokeStyle = v === 158 ? 'rgba(21, 128, 61, 0.4)' : 'rgba(31, 49, 64, 0.08)';
      g.beginPath();
      g.moveTo(px, pad.t);
      g.lineTo(px, pad.t + ph);
      g.stroke();
      g.fillStyle = v === 158 ? '#15803d' : '#5d7080';
      g.fillText(`${v}`, px, pad.t + ph + 7);
    }

    g.fillStyle = '#15803d';
    g.font = 'bold 11.5px "Segoe UI", sans-serif';
    g.textAlign = 'center';
    g.fillText('MLB BARREL 甜蜜區', vToPx(178), aToPx(29));

    const cx = vToPx(state.speedKmh);
    const cy = aToPx(state.angleDeg);
    g.strokeStyle = '#1f3140';
    g.lineWidth = 1.6;
    g.beginPath();
    g.arc(cx, cy, 6.5, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = state.comparison && state.comparison.full.isBarrel ? '#15803d' : '#e8590c';
    g.beginPath();
    g.arc(cx, cy, 3.8, 0, Math.PI * 2);
    g.fill();

    g.restore();
  }

  // ---------- Interactive Chart Click / Drag ----------
  function bindChartPointer(canvasEl, handler) {
    let down = false;
    canvasEl.addEventListener('pointerdown', (e) => {
      down = true;
      canvasEl.setPointerCapture(e.pointerId);
      handler(e);
    });
    canvasEl.addEventListener('pointermove', (e) => {
      if (down) handler(e);
    });
    canvasEl.addEventListener('pointerup', () => { down = false; });
  }

  bindChartPointer(angleCanvas, (e) => {
    stopStoryMode();
    const rect = angleCanvas.getBoundingClientRect();
    const padL = 44, padR = 18;
    const u = clamp((e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR), 0, 1);
    state.angleDeg = Math.round(u * 90);
    $('angle-slider').value = state.angleDeg;
    state.mode = 'single';
    state.paused = false;
    syncPlaybackButtons();
    syncModeButtons();
    computeAll(true);
  });

  bindChartPointer(phaseCanvas, (e) => {
    stopStoryMode();
    const rect = phaseCanvas.getBoundingClientRect();
    const padL = 42, padR = 18, padT = 18, padB = 30;
    const ux = clamp((e.clientX - rect.left - padL) / Math.max(1, rect.width - padL - padR), 0, 1);
    const uy = clamp((e.clientY - rect.top - padT) / Math.max(1, rect.height - padT - padB), 0, 1);
    state.speedKmh = Math.round(80 + ux * (195 - 80));
    state.angleDeg = Math.round((1 - uy) * 90);
    $('speed-slider').value = state.speedKmh;
    $('angle-slider').value = state.angleDeg;
    state.paused = false;
    syncPlaybackButtons();
    computeAll(true);
  });

  // ---------- Playback Controls (Pause / Play / Speed Buttons) ----------
  function syncPlaybackButtons() {
    const pauseBtn = $('play-pause-btn');
    if (pauseBtn) {
      pauseBtn.textContent = state.paused ? '▶ 繼續播放' : '⏸ 暫停';
      pauseBtn.classList.toggle('paused', state.paused);
    }
    document.querySelectorAll('[data-speed]').forEach((btn) => {
      const sp = Number(btn.dataset.speed);
      btn.classList.toggle('active', Math.abs(sp - state.timeScale) < 0.05);
    });
  }

  $('play-pause-btn').addEventListener('click', () => {
    state.paused = !state.paused;
    if (state.paused) stopStoryMode();
    syncPlaybackButtons();
    updateHUD();
  });

  document.querySelectorAll('[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.timeScale = Number(btn.dataset.speed) || 1;
      state.paused = false;
      syncPlaybackButtons();
      updateHUD();
    });
  });

  // ---------- Story Reel Mode ----------
  function applyStoryChapter(index) {
    const ch = B.STORY_CHAPTERS[index];
    if (!ch) return;
    state.storyIndex = index;
    state.storyTimer = 0;
    state.paused = false;

    state.speedKmh = ch.config.speedKmh;
    state.angleDeg = ch.config.angleDeg;
    state.sprayDeg = 0;
    setPark('standard'); // the story's numbers are for the 110 m teaching park
    state.rpm = ch.config.rpm;
    state.altitudeM = ch.config.altitudeM;
    state.windMs = ch.config.windMs;
    state.mode = ch.mode;
    state.timeScale = ch.timeScale;
    state.fanFilter = ch.highlightRange ? '60-90' : '0-90';

    $('speed-slider').value = state.speedKmh;
    $('angle-slider').value = state.angleDeg;
    $('spray-slider').value = state.sprayDeg;
    $('rpm-slider').value = state.rpm;
    $('alt-slider').value = state.altitudeM;
    $('wind-slider').value = state.windMs;

    setCameraPreset(ch.camera, false);
    syncModeButtons();
    syncPlaybackButtons();

    document.querySelectorAll('.chapter-pill').forEach((btn, idx) => {
      btn.classList.toggle('active', idx === index);
    });

    computeAll(true);

    $('hud-badge').textContent = ch.badge;
    $('hud-title').textContent = ch.title;
    $('hud-subtitle').textContent = ch.subtitle;
    $('hud-eyebrow').textContent = `故事展演 (${index + 1}/${B.STORY_CHAPTERS.length}) · 打球計算（空氣阻力・後旋）`;
  }

  function stopStoryMode() {
    if (!state.storyPlaying) return;
    state.storyPlaying = false;
    const btn = $('story-play');
    btn.classList.remove('playing');
    btn.textContent = '▶ 自動展演故事 (8 幕)';
  }

  $('story-play').addEventListener('click', () => {
    if (state.storyPlaying) {
      stopStoryMode();
    } else {
      state.storyPlaying = true;
      const btn = $('story-play');
      btn.classList.add('playing');
      btn.textContent = '⏸ 停止故事連播';
      applyStoryChapter(0);
    }
  });

  $('replay-shot').addEventListener('click', () => {
    state.animTime = 0;
    state.paused = false;
    syncPlaybackButtons();
  });

  document.querySelectorAll('.chapter-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.chapter);
      applyStoryChapter(idx);
    });
  });

  // ---------- Ballpark Picker (same swing compared in every park) ----------
  const parkButtons = {};

  function buildParkPicker() {
    const list = $('park-list');
    let region = null;
    let grid = null;
    B.PARKS.forEach((park) => {
      if (park.region !== region) {
        region = park.region;
        const head = document.createElement('h3');
        head.textContent = region;
        grid = document.createElement('div');
        grid.className = 'park-grid';
        list.append(head, grid);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.park = park.id;
      const name = document.createElement('strong');
      name.textContent = park.name;
      const result = document.createElement('span');
      result.className = 'park-result';
      btn.append(name, result);
      btn.addEventListener('click', () => {
        stopStoryMode();
        setPark(park.id);
        setCameraPreset(state.parkId === 'standard' ? 'stadium' : 'seat', true);
        state.paused = false;
        syncPlaybackButtons();
        computeAll(true);
      });
      grid.append(btn);
      parkButtons[park.id] = { btn, result };
    });
  }

  function setPark(id) {
    const park = B.getPark(id);
    if (park.id !== state.parkId) buildPark(park);
    state.parkId = park.id;
    state.altitudeM = park.altitudeM;
    if (park.dome) state.windMs = 0;
    for (const el of [$('wind-slider'), $('wind-num'), ...document.querySelectorAll('[data-step-target="wind-slider"]')]) {
      el.disabled = Boolean(park.dome);
    }
  }

  function updateParkPicker() {
    const RESULT = { HR: '全壘打', WALL: '打中牆', HIT: '安打', GROUNDER: '滾地球' };
    state.parkResults.forEach((res) => {
      const { btn, result } = parkButtons[res.id];
      const own = res.id === state.parkId;
      // The selected park follows the sliders (altitude can be changed by hand).
      const outcome = own ? state.comparison.full.outcome : res.outcome;
      const shortM = own ? state.wall.distanceM - state.comparison.full.carryM : res.shortM;
      btn.classList.toggle('active', own);
      btn.setAttribute('aria-pressed', String(own));
      result.dataset.outcome = outcome;
      result.textContent = outcome.startsWith('FOUL') ? '界外'
        : RESULT[outcome] || `差 ${Math.max(0, shortM).toFixed(1)} m`;
    });
    const real = B.PARKS.filter((p) => p.id !== 'standard');
    const hr = real.filter((p) => parkButtons[p.id].result.dataset.outcome === 'HR').length;
    $('park-count').textContent = `同一球：${real.length} 座球場中，${hr} 座是全壘打`;
    const park = B.getPark(state.parkId);
    const at = (d) => Math.round(B.wallAt(park, d).distanceM);
    $('park-note').textContent = `${park.name}：左 ${at(-45)}、中 ${at(0)}、右 ${at(45)} m。${park.note}`
      + `這個方向的牆 ${state.wall.distanceM.toFixed(0)} m 遠、${state.wall.heightM} m 高。`;
  }

  buildParkPicker();
  $('photo-ref').addEventListener('toggle', () => {
    const data = (window.ParkPhotos || {})[state.parkId];
    if (!$('photo-ref').open || !data || $('photo-box').firstChild) return;
    const img = document.createElement('img'); // loaded only when someone opens it
    img.src = data.src;
    img.alt = `${B.getPark(state.parkId).name}的真實照片`;
    $('photo-box').append(img);
  });

  // ---------- Controls & Event Listeners ----------
  function syncModeButtons() {
    document.querySelectorAll('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });
    $('fan-filter-bar').hidden = state.mode !== 'fan';
    document.querySelectorAll('[data-fan]').forEach((b) => {
      b.classList.toggle('active', b.dataset.fan === state.fanFilter);
    });
  }

  document.querySelectorAll('[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => setCameraPreset(btn.dataset.cam, false));
  });

  document.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopStoryMode();
      state.mode = btn.dataset.mode;
      state.paused = false;
      syncPlaybackButtons();
      syncModeButtons();
      computeAll(true);
    });
  });

  document.querySelectorAll('[data-fan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopStoryMode();
      state.fanFilter = btn.dataset.fan;
      syncModeButtons();
      if (state.fanFilter === '60-90') {
        setCameraPreset('side', false);
      }
      state.animTime = 0;
      state.paused = false;
      syncPlaybackButtons();
    });
  });

  $('time-scale').addEventListener('change', (e) => {
    state.timeScale = Number(e.target.value) || 1;
    syncPlaybackButtons();
  });

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopStoryMode();
      const p = PRESETS[btn.dataset.preset];
      if (!p) return;
      document.querySelectorAll('[data-preset]').forEach((b) => b.classList.toggle('active', b === btn));
      state.speedKmh = p.speedKmh;
      state.angleDeg = p.angleDeg;
      state.sprayDeg = p.sprayDeg || 0;
      state.rpm = p.rpm;
      state.cd = p.cd;
      setPark(p.park || state.parkId); // keeps the chosen park and its altitude
      state.windMs = p.windMs;
      state.mode = p.mode;
      state.timeScale = p.scale;
      state.fanFilter = '0-90';
      state.paused = false;

      $('speed-slider').value = state.speedKmh;
      $('angle-slider').value = state.angleDeg;
      $('spray-slider').value = state.sprayDeg;
      $('rpm-slider').value = state.rpm;
      $('cd-slider').value = state.cd;
      $('alt-slider').value = state.altitudeM;
      $('wind-slider').value = state.windMs;
      setCameraPreset(p.cam, false);
      syncModeButtons();
      syncPlaybackButtons();
      computeAll(true);
    });
  });

  function applyControlValue(meta, rawVal, commitInput) {
    stopStoryMode();
    const factor = Math.pow(10, meta.decimals);
    const clamped = clamp(Math.round(Number(rawVal) * factor) / factor, meta.min, meta.max);
    state[meta.key] = clamped;
    const formatted = formatControlVal(meta, clamped);
    const sliderEl = $(meta.sliderId);
    const numEl = $(meta.numId);
    if (sliderEl) sliderEl.value = formatted;
    if (numEl && commitInput) numEl.value = formatted;
    state.paused = false;
    syncPlaybackButtons();
    computeAll(meta.restart);
  }

  function stepControl(meta, dir) {
    const cur = Number(state[meta.key]) || 0;
    applyControlValue(meta, cur + dir * meta.step, true);
  }

  SLIDER_META.forEach((meta) => {
    const sliderEl = $(meta.sliderId);
    const numEl = $(meta.numId);

    if (sliderEl) {
      sliderEl.addEventListener('input', (e) => {
        applyControlValue(meta, Number(e.target.value), true);
      });
    }

    if (numEl) {
      numEl.addEventListener('focus', () => {
        numEl.select();
      });

      numEl.addEventListener('input', () => {
        const raw = numEl.value.trim();
        if (raw === '' || raw === '-' || raw === '.') return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= meta.min && parsed <= meta.max) {
          applyControlValue(meta, parsed, false);
        }
      });

      const commitNum = () => {
        const raw = numEl.value.trim();
        const parsed = raw === '' ? state[meta.key] : Number(raw);
        const safe = Number.isFinite(parsed) ? parsed : state[meta.key];
        applyControlValue(meta, safe, true);
      };

      numEl.addEventListener('change', commitNum);
      numEl.addEventListener('blur', commitNum);
      numEl.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          stepControl(meta, 1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          stepControl(meta, -1);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          commitNum();
          numEl.blur();
        }
      });
    }
  });

  // Up/Down triangle stepper buttons (supports single click + press-and-hold auto-repeat)
  document.querySelectorAll('.tri-btn[data-step-target]').forEach((btn) => {
    const targetId = btn.dataset.stepTarget;
    const dir = Number(btn.dataset.stepDir) || 1;
    const meta = SLIDER_META.find((m) => m.sliderId === targetId);
    if (!meta) return;

    let holdTimeout = null;
    let holdInterval = null;
    let didHold = false;

    const clearHold = () => {
      if (holdTimeout) { clearTimeout(holdTimeout); holdTimeout = null; }
      if (holdInterval) { clearInterval(holdInterval); holdInterval = null; }
    };

    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      didHold = false;
      clearHold();
      holdTimeout = setTimeout(() => {
        didHold = true;
        stepControl(meta, dir);
        holdInterval = setInterval(() => stepControl(meta, dir), 75);
      }, 360);
    });

    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((evt) => {
      btn.addEventListener(evt, clearHold);
    });

    btn.addEventListener('click', () => {
      clearHold();
      if (didHold) {
        didHold = false;
        return;
      }
      stepControl(meta, dir);
    });
  });

  document.querySelectorAll('[data-d-angle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopStoryMode();
      const d = Number(btn.dataset.dAngle);
      state.angleDeg = clamp(state.angleDeg + d, 0, 90);
      $('angle-slider').value = state.angleDeg;
      state.mode = 'single';
      state.paused = false;
      syncPlaybackButtons();
      syncModeButtons();
      computeAll(true);
    });
  });

  document.querySelectorAll('[data-set-spray]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopStoryMode();
      state.sprayDeg = Number(btn.dataset.setSpray) || 0;
      $('spray-slider').value = state.sprayDeg;
      computeAll(false);
    });
  });

  $('show-vacuum').addEventListener('change', (e) => {
    state.showVacuum = e.target.checked;
  });
  $('show-drag-only').addEventListener('change', (e) => {
    state.showDragOnly = e.target.checked;
  });

  $('reset-btn').addEventListener('click', () => {
    stopStoryMode();
    state.speedKmh = 158;
    state.angleDeg = 28;
    state.sprayDeg = 0;
    state.rpm = 1260;
    state.cd = 0.398;
    setPark('standard');
    state.windMs = 0;
    state.mode = 'single';
    state.fanFilter = '0-90';
    state.timeScale = 1.0;
    state.paused = false;
    $('speed-slider').value = 158;
    $('angle-slider').value = 28;
    $('spray-slider').value = 0;
    $('rpm-slider').value = 1260;
    $('cd-slider').value = 0.40;
    $('alt-slider').value = 0;
    $('wind-slider').value = 0;
    setCameraPreset('stadium', false);
    syncModeButtons();
    syncPlaybackButtons();
    computeAll(true);
  });

  // ---------- 3D Canvas Pointer Orbit & Zoom ----------
  let lastPtr = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    camOrbit.userDragging = true;
    lastPtr = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!camOrbit.userDragging) return;
    const dx = e.clientX - lastPtr.x;
    const dy = e.clientY - lastPtr.y;
    lastPtr = { x: e.clientX, y: e.clientY };
    camOrbit.spherical.theta -= dx * 0.0055;
    camOrbit.spherical.phi = clamp(camOrbit.spherical.phi - dy * 0.0055, 0.12, Math.PI / 2 - 0.04);
    const r = camOrbit.spherical.radius;
    camOrbit.goalPos.set(
      camOrbit.GoalTarget.x + r * Math.sin(camOrbit.spherical.phi) * Math.sin(camOrbit.spherical.theta),
      camOrbit.GoalTarget.y + r * Math.cos(camOrbit.spherical.phi),
      camOrbit.GoalTarget.z + r * Math.sin(camOrbit.spherical.phi) * Math.cos(camOrbit.spherical.theta)
    );
  });
  canvas.addEventListener('pointerup', () => { camOrbit.userDragging = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camOrbit.spherical.radius = clamp(camOrbit.spherical.radius * (1 + e.deltaY * 0.001), 5, 220);
    const r = camOrbit.spherical.radius;
    camOrbit.goalPos.set(
      camOrbit.GoalTarget.x + r * Math.sin(camOrbit.spherical.phi) * Math.sin(camOrbit.spherical.theta),
      camOrbit.GoalTarget.y + r * Math.cos(camOrbit.spherical.phi),
      camOrbit.GoalTarget.z + r * Math.sin(camOrbit.spherical.phi) * Math.cos(camOrbit.spherical.theta)
    );
  }, { passive: false });

  function resizeRenderer() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width);
    const h = Math.max(250, rect.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    drawAngleChart();
    drawPhaseChart();
  }
  window.addEventListener('resize', resizeRenderer);

  // ---------- Main Animation Loop ----------
  let prevClock = performance.now();

  function tick(now) {
    const dt = Math.min(0.05, (now - prevClock) / 1000);
    prevClock = now;

    if (!state.paused) {
      state.animTime += dt * state.timeScale;
      if (state.animTime > state.maxAnimTime + 1.4) {
        if (!state.storyPlaying) {
          state.animTime = 0;
        }
      }

      if (state.storyPlaying) {
        state.storyTimer += dt;
        const ch = B.STORY_CHAPTERS[state.storyIndex];
        if (ch && state.storyTimer >= ch.durationS) {
          const nextIdx = (state.storyIndex + 1) % B.STORY_CHAPTERS.length;
          applyStoryChapter(nextIdx);
        }
      }
    }

    if (batterBatPivot) {
      const swingProgress = clamp(state.animTime / 0.22, 0, 1);
      batterBatPivot.rotation.y = -0.85 + swingProgress * 1.95;
    }

    rebuild3DTrajectories();

    // Dynamic "follow" camera tracks the ball in flight
    if (state.cameraPreset === 'follow' && activeBall.visible && !camOrbit.userDragging) {
      const bp = activeBall.position;
      camOrbit.GoalTarget.copy(bp);
      camOrbit.goalPos.set(bp.x - 18, Math.max(3.5, bp.y + 6), bp.z + 24);
    }

    camOrbit.pos.lerp(camOrbit.goalPos, Math.min(1, dt * 6));
    camOrbit.target.lerp(camOrbit.GoalTarget, Math.min(1, dt * 6));
    camera.position.copy(camOrbit.pos);
    camera.lookAt(camOrbit.target);
    ground.backLabel.visible = camera.position.x > -10; // from behind the net it would cover the field
    updateCutaway();

    updateHUD();
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }

  // Initialize (?park=fenway opens a park directly)
  setPark(new URLSearchParams(window.location.search).get('park'));
  resizeRenderer();
  setCameraPreset(state.parkId === 'standard' ? 'stadium' : 'seat', true);
  syncPlaybackButtons();
  computeAll(true);
  requestAnimationFrame(tick);

  // KaTeX Auto-Rendering for Aerodynamic Formulas
  function renderAllMath() {
    if (typeof window.renderMathInElement === 'function') {
      try {
        window.renderMathInElement(document.body, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          throwOnError: false
        });
      } catch (e) {
        console.warn('KaTeX render warning:', e);
      }
    } else {
      setTimeout(renderAllMath, 80);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderAllMath);
  } else {
    renderAllMath();
  }
})();
