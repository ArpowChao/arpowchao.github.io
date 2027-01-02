'use strict';
/* The ball field, drawn the same way from every seat: hitter, pitcher, catcher, side and above.
 * Scene axes: x = first-base side, y = up, z = toward the backstop (the pitcher is at z = -18.44). True sizes; balls are doubled outside the hitter's view. */
(() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const EYE = V(-0.8, 1.6, 0.2);            // head over the inner half of the box
  const LOOK = { yaw: 23, pitch: -15 };     // degrees right of the pitcher and down: release point and contact both stay in the picture
  const SWING = 0.15, FOLLOW = 0.2;         // seconds from starting the swing to contact, and after contact
  const BALL_R = 0.0366, HIT_WINDOW = 0.01; // within this much time the barrel still meets the ball in fair territory
  const pt = (p) => V(p[0], p[2], -p[1]);
  const ease = (u) => u * u * (3 - 2 * u), clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function at(path, t) {
    const end = path[path.length - 1]; if (t >= end.t) return end.p;
    let i = 1; while (path[i].t < t) i++;
    const a = path[i - 1], c = path[i], u = (t - a.t) / (c.t - a.t);
    return [0, 1, 2].map((k) => a.p[k] + (c.p[k] - a.p[k]) * u);
  }

  // how fast one ball moves across the view, degrees per second
  const sweep = (ball, t, h = 0.004) => pt(at(ball.path, t - h)).sub(EYE).angleTo(pt(at(ball.path, t)).sub(EYE)) * 180 / Math.PI / h;
  const judge = (contactT, ball) => { const late = ball.time - contactT; return { late, call: Math.abs(late) <= HIT_WINDOW ? 'hit' : late > 0 ? 'early' : 'late' }; };

  function noise(w, h, base, spread, dots) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), im = g.createImageData(w, h); let s = 7;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < w * h; i++) { const n = (r() + r() - 1) * spread; for (let k = 0; k < 3; k++) im.data[i * 4 + k] = base[k] + n; im.data[i * 4 + 3] = 255; }
    g.putImageData(im, 0, 0);
    for (let i = 0; i < dots; i++) { const a = r() * w, b = r() * h, q = 0.6 + r() * 2.2; g.fillStyle = r() < 0.5 ? 'rgba(60,35,20,.22)' : 'rgba(255,225,195,.16)'; g.beginPath(); g.ellipse(a, b, q * 1.5, q, r() * 3, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  function backdrop() {
    const c = document.createElement('canvas'); c.width = 4096; c.height = 512;
    const g = c.getContext('2d'); let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (const [base, amp, col] of [[250, 60, ['#5f7f63', '#6b8a6c', '#55745b']], [320, 80, ['#3f6142', '#4a6d49', '#35553a', '#577a50']]]) {
      for (let i = 0; i < 900; i++) { const x = r() * 4096, q = 14 + r() * 34, y = base + amp * (0.5 + 0.5 * Math.sin(x / 190) * Math.sin(x / 71)) + r() * 60; g.fillStyle = col[Math.floor(r() * col.length)]; for (const k of [-4096, 0, 4096]) { g.beginPath(); g.ellipse(x + k, y, q, q * 0.8, 0, 0, 7); g.fill(); } }
      g.fillStyle = col[0]; g.fillRect(0, base + amp + 40, 4096, 512);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  function makeBall() {
    const g = new THREE.Group(), pts = [], A = 4 / 13;
    for (let i = 0; i < 160; i++) { const t = 2 * Math.PI * i / 160; pts.push(V((1 - A) * Math.cos(t) + A * Math.cos(3 * t), (1 - A) * Math.sin(t) - A * Math.sin(3 * t), 2 * Math.sqrt(A * (1 - A)) * Math.sin(2 * t)).normalize()); }
    const line = new THREE.CatmullRomCurve3(pts, true), red = new THREE.MeshStandardMaterial({ color: 0xc8202c, roughness: 0.6 });
    const skin = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.MeshStandardMaterial({ color: 0xfbf9f2, roughness: 0.5, emissive: 0x55534c })); skin.castShadow = true;
    const N = 108, st = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.02, 0.1, 3, 5), red, N * 2), o = new THREE.Object3D();
    for (let i = 0; i < N; i++) { const p = line.getPointAt(i / N).normalize(), t = line.getTangentAt(i / N), b = V(0, 0, 0).crossVectors(p, t).normalize();
      for (const k of [-1, 1]) { o.position.copy(p).multiplyScalar(1.008).addScaledVector(b, k * 0.055); o.quaternion.setFromUnitVectors(V(0, 1, 0), t.clone().multiplyScalar(0.55).addScaledVector(b, k * 0.83).normalize()); o.updateMatrix(); st.setMatrixAt(i * 2 + (k > 0 ? 1 : 0), o.matrix); } }
    g.add(skin, st); g.scale.setScalar(BALL_R); return g;
  }

  function tag(text, color) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = color; g.beginPath(); g.arc(32, 32, 29, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 38px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 35);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, sizeAttenuation: false })); s.renderOrder = 20; return s;
  }

  // bat and hands: [time from contact, hands relative to the eye, bat heading (0 = at the backstop, 90 = across the plate), bat lift]
  const READY = { h: V(0.1, -0.24, 0.3), a: -35, e: 60 }; // hands by the back shoulder: the hitter cannot see them until the swing
  function swingPose(u, hit) { // u: -1 = start, 0 = contact, 1 = finished; hit = where the barrel should be at contact
    const dirOf = (a, e) => { const A = a * Math.PI / 180, B = e * Math.PI / 180; return V(Math.sin(A) * Math.cos(B), Math.sin(B), Math.cos(A) * Math.cos(B)); };
    const drop = clamp(-Math.atan2(1.02 - hit.y, 0.6) * 180 / Math.PI, -42, -8), cd = dirOf(95, drop);
    const K = [[-1, READY.h, READY.a, READY.e], [-0.55, V(0.26, -0.32, -0.22), 25, 24], [0, hit.clone().addScaledVector(cd, -0.6).sub(EYE), 95, drop], [0.45, V(0.12, -0.42, -0.52), 190, -4], [1, V(-0.2, -0.2, -0.36), 262, 34]];
    u = clamp(u, -1, 1); let i = 1; while (K[i][0] < u) i++;
    const p = K[i - 1], q = K[i]; let w = (u - p[0]) / (q[0] - p[0]); w = i === 1 ? ease(w) : i === 2 ? w ** 1.5 : i === 4 ? 1 - (1 - w) ** 2 : w;
    return { hands: EYE.clone().add(p[1].clone().lerp(q[1], w)), dir: dirOf(p[2] + (q[2] - p[2]) * w, p[3] + (q[3] - p[3]) * w) };
  }

  const JERSEY = 0x24365c;
  function makeHitter() {
    const g = new THREE.Group(), mat = (c, r = 0.85, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const sleeve = mat(0x1d2a44), glove = mat(0x23262d, 0.6), trim = mat(0xb3262e, 0.6), pants = mat(0xe9e7e0, 0.95), shoe = mat(0x1b1e24, 0.5);
    const add = (geo, m, to = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; to.add(o); return o; };
    const bat = new THREE.Group(); g.add(bat);
    const prof = [[0, 0], [0.024, 0.002], [0.025, 0.014], [0.0135, 0.028], [0.0125, 0.25], [0.0155, 0.38], [0.023, 0.5], [0.031, 0.62], [0.033, 0.74], [0.0325, 0.82], [0.026, 0.842], [0, 0.846]];
    const part = (a, b, m) => add(new THREE.LatheGeometry(prof.slice(a, b).map((p) => new THREE.Vector2(...p)), 24), m, bat);
    part(0, 5, mat(0x22252b, 0.8)); part(4, 7, mat(0x3a3d44, 0.35)); part(6, 12, mat(0xe3ac3b, 0.32));
    const own = new THREE.Group(); g.add(own); // the parts only the hitter sees of themselves
    const limb = (m, r0, r1) => { const o = add(new THREE.CylinderGeometry(r1, r0, 1, 18), m, own); const j = add(new THREE.SphereGeometry(r1 * 1.01, 16, 12), m, own); return (a, b) => { o.position.copy(a).add(b).multiplyScalar(0.5); o.scale.y = a.distanceTo(b); o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); j.position.copy(b); }; };
    const arms = [1, -1].map((s) => { // 1 = lead (left) arm, nearer the pitcher, at the knob
      const upper = limb(sleeve, 0.062, 0.046), fore = limb(mat(0xdba57e, 0.62), 0.045, 0.031), cuff = add(new THREE.CylinderGeometry(0.036, 0.037, 0.055, 18), trim), hand = new THREE.Group(); g.add(hand);
      const back = add(new THREE.SphereGeometry(1, 20, 14), glove, hand); back.scale.set(0.03, 0.045, 0.043); back.position.set(0, 0, 0.036);
      for (let i = 0; i < 4; i++) { const f = add(new THREE.TorusGeometry(0.0255, 0.0112, 8, 18, Math.PI * 1.55), i === 1 ? trim : glove, hand); f.rotation.set(Math.PI / 2, 0, Math.PI * 0.72); f.position.y = -0.032 + i * 0.0215; }
      const th = add(new THREE.CapsuleGeometry(0.0115, 0.035, 4, 10), glove, hand); th.position.set(0.012, 0.036, 0.022); th.rotation.set(0.2, 0, 1.1);
      return { s, upper, fore, cuff, hand };
    });
    const legs = [[V(-0.04, 0.88, -0.1), V(0.12, 0.5, -0.36), V(0.02, 0.09, -0.48)], [V(-0.04, 0.88, 0.12), V(0.12, 0.48, 0.3), V(0.0, 0.09, 0.44)]].map((q) => q.map((v) => v.add(V(EYE.x, 0, EYE.z))));
    for (const [h, k, f] of legs) { limb(pants, 0.095, 0.064)(h, k); limb(pants, 0.064, 0.045)(k, f); const sh = add(new THREE.CapsuleGeometry(0.045, 0.19, 6, 14), shoe, own); sh.rotation.z = Math.PI / 2; sh.scale.set(0.85, 1, 1); sh.position.set(f.x + 0.07, 0.045, f.z); }
    const chest = add(new THREE.CapsuleGeometry(0.16, 0.34, 8, 20), mat(JERSEY, 0.95), own); chest.position.set(EYE.x - 0.1, 1.08, EYE.z + 0.03);
    const pose = (now) => {
      const { hands, dir } = now; bat.position.copy(hands).addScaledVector(dir, -0.075); bat.quaternion.setFromUnitVectors(V(0, 1, 0), dir);
      for (const { s, upper, fore, cuff, hand } of arms) {
        const sh = EYE.clone().add(s > 0 ? V(-0.05, -0.27, -0.17) : V(0.0, -0.27, 0.19)), grip = hands.clone().addScaledVector(dir, s > 0 ? -0.005 : 0.088);
        const to = sh.clone().sub(grip).normalize(), side = to.clone().addScaledVector(dir, -to.dot(dir)).normalize(); // the wrist sits on the body side of the handle
        hand.position.copy(grip); hand.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(dir, side), dir, side));
        const wrist = grip.clone().addScaledVector(side, 0.072), d = wrist.clone().sub(sh), L = Math.min(d.length(), 0.575); d.normalize();
        const pole = V(s > 0 ? -0.15 : 0.1, -1, s > 0 ? -0.35 : 0.4); pole.addScaledVector(d, -pole.dot(d)).normalize();
        const a = 0.3, b = 0.28, c = (a * a + L * L - b * b) / (2 * a * L), el = sh.clone().addScaledVector(d, a * c).addScaledVector(pole, a * Math.sqrt(Math.max(0, 1 - c * c)));
        upper(sh, el); fore(el, wrist); cuff.position.copy(wrist).lerp(el, 0.06); cuff.quaternion.setFromUnitVectors(V(0, 1, 0), wrist.clone().sub(el).normalize());
      }
    };
    return { group: g, pose, own: own, hands: arms.map((a) => a.hand), cuffs: arms.map((a) => a.cuff) };
  }

  function makePark(scene) {
    const dirt = noise(512, 512, [172, 112, 74], 30, 1500), grass = noise(256, 256, [88, 132, 58], 46, 0), chalk = new THREE.MeshStandardMaterial({ color: 0xf6f3ea, roughness: 1 });
    let order = -50;
    const lay = (shape, map, rep, color = 0xffffff) => { // flat layers painted in order, so they never flicker against each other
      const m = new THREE.MeshStandardMaterial({ map, color, roughness: 1, depthWrite: false }), o = new THREE.Mesh(shape, m);
      if (map) { m.map = map.clone(); m.map.needsUpdate = true; const p = shape.attributes.position, uv = shape.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / rep, p.getY(i) / rep); }
      o.rotation.x = -Math.PI / 2; o.renderOrder = order++; o.receiveShadow = true; scene.add(o); return o; };
    const poly = (pts) => new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))), disc = (r, x = 0, y = 0) => new THREE.CircleGeometry(r, 72).translate(x, y, 0);
    lay(new THREE.PlaneGeometry(400, 400), grass, 2.2);
    for (let i = -9; i < 10; i += 2) lay(poly([[i * 6 - 3, 46], [i * 6 + 3, 46], [i * 7.5 + 4, 118], [i * 7.5 - 4, 118]]), grass, 2.2, 0xe2f0cf);
    const B = 27.43 / Math.SQRT2, k = 1.9;
    lay(disc(28.96, 0, 18.44), dirt, 2.4);                                            // infield dirt arc
    lay(poly([[0, 1.4], [B - k, B], [0, 2 * B - k * 1.3], [-B + k, B]]), grass, 2.2); // infield grass
    lay(poly([[-60, -60], [60, -60], [60, 58.4], [0, -1.6], [-60, 58.4]]), grass, 2.2); // outside the foul lines
    const path = (s) => poly([[0, -1.2 * 1.2], [s * (B + 2), B + 0.55], [s * (B + 0.6), B + 1.9], [0, 1.3]]); lay(path(1), dirt, 2.4); lay(path(-1), dirt, 2.4);
    lay(disc(3.96), dirt, 1.3); lay(disc(2.74, 0, 18.1), dirt, 1.3);
    const bar = (x, y, w, h, rot = 0) => { const q = new THREE.PlaneGeometry(w, h).rotateZ(rot).translate(x, y, 0), o = lay(q, null, 1); o.material.color.set(0xf4f0e6); return o; };
    for (const s of [1, -1]) {
      const inn = 0.368, w = 1.22, y0 = -0.7, y1 = 1.13, t = 0.07;
      bar(s * inn, (y0 + y1) / 2, t, y1 - y0); bar(s * (inn + w), (y0 + y1) / 2, t, y1 - y0); bar(s * (inn + w / 2), y0, w + t, t); bar(s * (inn + w / 2), y1, w + t, t);
      bar(s * (1.9 + 24), 1.9 + 24, 0.1, 68, -s * Math.PI / 4);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), chalk); base.position.set(s * B, 0.04, -B); base.rotation.y = Math.PI / 4; scene.add(base);
    }
    const second = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.42), chalk); second.position.set(0, 0.04, -2 * B); second.rotation.y = Math.PI / 4; scene.add(second);
    lay(poly([[-0.24, 0.456], [0.24, 0.456], [0.24, 0.206], [0, -0.034], [-0.24, 0.206]]), null, 1).material.color.set(0x2a2a2a);
    lay(poly([[-0.216, 0.432], [0.216, 0.432], [0.216, 0.216], [0, 0], [-0.216, 0.216]]), null, 1).material.color.set(0xffffff);
    const mound = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.254], [0.75, 0.254], [1.3, 0.2], [2.1, 0.09], [2.74, 0]].map((p) => new THREE.Vector2(...p)), 64), new THREE.MeshStandardMaterial({ map: dirt, roughness: 1 }));
    mound.material.map = dirt.clone(); mound.material.map.repeat.set(10, 2); mound.position.z = -18.3; scene.add(mound);
    const rubber = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.03, 0.15), chalk); rubber.position.set(0, 0.262, -18.44); scene.add(rubber);
    const wall = (r, h, y, a, color, map) => { const m = new THREE.MeshBasicMaterial({ color, map: map || null, side: THREE.BackSide, transparent: !!map, fog: !map }), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 96, 1, true, Math.PI - a, 2 * a), m); o.position.y = y; scene.add(o); return o; };
    wall(190, 46, 18, Math.PI, 0xffffff, backdrop());
    wall(118, 3.2, 1.6, 0.86, 0x1f4f3a); wall(117.9, 0.22, 3.25, 0.86, 0xe8c23a);
    wall(121, 13, 6.5, 0.16, 0x17352a); // the dark screen behind the pitcher that lets hitters pick up a white ball
  }

  // seats round the plate, a padded wall in front of them
  function makeStands(scene) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d'); let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.fillStyle = '#8d949b'; g.fillRect(0, 0, 1024, 256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 128; x++) { if (x % 32 < 2) continue; g.fillStyle = ['#2c4f86', '#31568f', '#294a7e'][Math.floor(r() * 3)]; g.fillRect(x * 8 + 1, y * 16 + 5, 6, 9); }
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(7, 1); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const arc = [64, 1, true, -0.95, 1.9], put = (geo, mat, y) => { const o = new THREE.Mesh(geo, mat); o.position.set(0, y, -2); scene.add(o); };
    put(new THREE.CylinderGeometry(32, 20, 6, ...arc), new THREE.MeshStandardMaterial({ map: t, roughness: 1, side: THREE.DoubleSide }), 4.2);
    put(new THREE.CylinderGeometry(20, 20, 1.2, ...arc), new THREE.MeshStandardMaterial({ color: 0x1f4f3a, roughness: 1, side: THREE.DoubleSide }), 0.6);
  }

  // things a coach would draw on the picture: strike zone, distances along the way
  function makeGuides(scene) {
    const zone = new THREE.Group(), dist = new THREE.Group(), w = 0.216 + BALL_R, lo = 0.46, hi = 1.07, yl = new THREE.MeshBasicMaterial({ color: 0xffdf33 });
    const rod = (sx, sy, x, y, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.012), m); o.position.set(x, y, 0); zone.add(o); };
    rod(2 * w, 0.014, 0, lo, yl); rod(2 * w, 0.014, 0, hi, yl); rod(0.014, hi - lo, -w, (lo + hi) / 2, yl); rod(0.014, hi - lo, w, (lo + hi) / 2, yl);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2 * w, hi - lo), new THREE.MeshBasicMaterial({ color: 0xffdf33, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })); pane.position.y = (lo + hi) / 2; zone.add(pane);
    zone.position.z = -0.432;
    for (let d = 0; d <= 18; d++) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 0.05), new THREE.MeshBasicMaterial({ color: 0xffffff })); o.position.set(1.9, 0.02, -d); dist.add(o);
      if (d % 2 === 0) { const q = tag(`${d}`, '#20313c'); q.position.set(2.45, 0.15, -d); q.userData.size = 0.07; dist.add(q); }
    }
    scene.add(zone, dist); return { zone, dist };
  }

  function makeArrow(color) {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color }), a = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.3, 10), m), b = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.07, 14), m);
    a.position.y = -0.02; b.position.y = 0.16; g.add(a, b); return g;
  }

  /* where each seat is: from, at, vertical angle of view, and the width (m) that must fit across a narrow screen at the distance looked at */
  const SEATS = {
    batter: {},
    catcher: { from: [0.2, 1.35, 3.3], at: [-0.12, 1.02, -0.4], fov: 42, big: 2, trail: 0.011 },
    pitcher: { from: [-1.25, 2.35, -23.5], at: [-0.35, 1.05, -6], fov: 24, big: 2, trail: 0.014, mirror: true },
    side: { from: [-26, 2.6, -9.1], at: [0, 1.5, -9.1], fov: 24, width: 21.5, big: 2, trail: 0.022 },
    top: { from: [0, 16, -9.1], at: [0, 0, -9.1], fov: 40, width: 22, big: 2, trail: 0.022 }
  };

  class FieldView {
    constructor(host, colors) {
      const r = this.renderer = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      this.el = r.domElement; this.el.className = 'field-canvas'; host.insertBefore(this.el, host.querySelector('.field-loading')); // under the buttons and notes
      const s = this.scene = new THREE.Scene(); s.background = new THREE.Color(0xa9cfe8); s.fog = new THREE.Fog(0xb9d3df, 60, 330);
      this.camera = new THREE.PerspectiveCamera(54, 1.8, 0.04, 400);
      s.add(new THREE.HemisphereLight(0xdcebf7, 0x9a7a58, 1.5));
      const sun = this.sun = new THREE.DirectionalLight(0xfff1da, 2.3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); s.add(sun, sun.target);
      makePark(s); makeStands(s); this.guides = makeGuides(s); this.hitter = makeHitter(); s.add(this.hitter.group);
      this.balls = {};
      for (const id in colors) {
        const b = { mesh: makeBall(), tag: tag(id, colors[id]), axis: makeArrow(colors[id]), color: colors[id], ghost: new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ color: 0xa4abb0, transparent: true, opacity: 0.65 })), lines: {} };
        s.add(b.mesh, b.tag, b.axis, b.ghost); this.balls[id] = b;
      }
      this.pitcherKey = ''; this.seat = 'batter'; this.turn = { yaw: 0, pitch: 0, zoom: 1 }; this.size = [800, 450];
    }
    async loadPeople() {
      if (!window.loadPitcher) await new Promise((ok, no) => { const e = document.createElement('script'); e.src = '../baseball-lab/pitcher.js?v=2'; e.onload = ok; e.onerror = no; document.head.appendChild(e); });
      const [p, h] = await Promise.all([1, 2].map(() => window.loadPitcher('../baseball-lab/pitcher.bin')));
      const look = { jersey: JERSEY, under: 0x1d2a44, pants: 0xd9dadb, socks: 0xa8242c, hair: 0xa8242c, cap: 0xa8242c, brim: 0xa8242c };
      h.groups.forEach(([name], i) => { const m = h.body.material[i]; if (look[name]) m.color.set(look[name]); if (name === 'cap' || name === 'brim' || name === 'hair') m.roughness = 0.25; if (name === 'glove') m.visible = false; });
      h.prints.forEach((q) => { q.mesh.visible = false; });
      h.group.rotation.y = Math.PI / 2; h.group.position.set(EYE.x - 0.1, 0, EYE.z - 0.1);
      p.body.castShadow = h.body.castShadow = true;
      this.pitcher = p; this.man = h; this.scene.add(p.group, h.group); this.pitcherKey = '';
    }
    resize(w, h) { this.size = [w, h]; this.renderer.setSize(w, h); this.aim(); }
    setSeat(k) { this.seat = k; this.turn = { yaw: 0, pitch: 0, zoom: 1 }; this.aim(); }
    orbit(dx, dy, zoom = 1) { const t = this.turn; t.yaw += dx; t.pitch = clamp(t.pitch + dy, -1.4, 1.4); t.zoom = clamp(t.zoom * zoom, 0.25, 2); this.aim(); }
    aim() {
      const c = this.camera, [w, h] = this.size, narrow = w / h < 1.3, q = SEATS[this.seat], own = this.seat === 'batter', sh = this.sun.shadow.camera;
      c.aspect = w / h; c.up.set(0, 1, 0);
      if (own) {
        c.fov = narrow ? 72 : 54; c.position.copy(EYE);
        const a = LOOK.yaw * Math.PI / 180, e = (LOOK.pitch + (narrow ? 7 : 0)) * Math.PI / 180; // phones: buttons fill the top, so the scene sits lower
        c.lookAt(EYE.clone().add(V(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e))));
      } else {
        const m = q.mirror && this.hand === 'L' ? -1 : 1, at = V(q.at[0] * m, q.at[1], q.at[2]), d = V(q.from[0] * m, q.from[1], q.from[2]).sub(at), t = this.turn, tan = Math.tan(q.fov * Math.PI / 360);
        const upright = this.seat === 'top' && narrow; // phones: the pitch runs down the screen instead of across
        c.fov = q.fov + (narrow && !q.width ? 10 : 0);
        if (q.width) { const fit = upright ? q.width / 2 / tan : q.width / 2 / (tan * c.aspect); d.setLength(Math.max(fit, upright ? 0 : d.length() * 0.6)); }
        const sp = new THREE.Spherical().setFromVector3(d);
        if (this.seat === 'top') { sp.theta = (upright ? 0 : -Math.PI / 2) - t.yaw; sp.phi = clamp(0.001 - t.pitch, 0.001, 1.5); } else { sp.theta -= t.yaw; sp.phi = clamp(sp.phi - t.pitch, 0.05, 1.56); }
        sp.radius *= t.zoom; c.position.setFromSpherical(sp).add(at); c.position.y = Math.max(0.25, c.position.y); c.lookAt(at);
      }
      c.updateProjectionMatrix();
      const near = own || this.seat === 'catcher', R = near ? 3.5 : 12.5, z = near ? -1.2 : -9; // shadows: sharp round the plate, or wide enough for both players
      this.sun.target.position.set(-0.2, 0, z); this.sun.position.set(-5, 11, z + 4.5); this.sun.shadow.bias = near ? -0.0006 : -0.001; this.sun.shadow.normalBias = 0.02;
      Object.assign(sh, { left: -R, right: R, top: R, bottom: -R, near: 0.5, far: 34 }); sh.updateProjectionMatrix();
    }
    // the path travelled so far, as a coloured tube
    line(b, name, path, radius, color, t) {
      let l = b.lines[name];
      if (!l || l.path !== path || l.radius !== radius) {
        if (l) { this.scene.remove(l.mesh); l.mesh.geometry.dispose(); l.mesh.material.dispose(); }
        const pts = path.filter((_, i) => i % 6 === 0 || i === path.length - 1).map((x) => pt(x.p));
        l = b.lines[name] = { path, radius, mesh: new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, radius, 8), new THREE.MeshBasicMaterial({ color })) }; l.mesh.frustumCulled = false; this.scene.add(l.mesh);
      }
      const a = path[0].p[1], z = path[path.length - 1].p[1], u = clamp((a - at(path, t)[1]) / (a - z), 0, 1);
      l.mesh.geometry.setDrawRange(0, Math.floor(u * 200) * 48); l.mesh.visible = true;
    }
    /* balls: [{ id, path, time, axis [x,y,z] in scene axes, rate, ghost }]; swingAt = when the swing started (or null); done = every ball has arrived;
     * show = { path, axis, ghost, dist } */
    render({ balls, t, hand, armAngle, swingAt, done, show }) {
      if (hand !== this.hand) { this.hand = hand; this.aim(); }
      const own = this.seat === 'batter', seat = SEATS[this.seat], S = own ? 1 : seat.big, first = balls[0];
      for (const id in this.balls) { const b = this.balls[id]; b.mesh.visible = b.tag.visible = balls.some((x) => x.id === id); b.axis.visible = b.ghost.visible = false; for (const k in b.lines) b.lines[k].mesh.visible = false; }
      if (first && this.pitcher) { const rel = first.path[0].p, key = [hand, armAngle, ...rel].join(); if (key !== this.pitcherKey) { this.pitcherKey = key; this.pitcher.pose({ hand, ball: pt(rel), armAngleDeg: armAngle, rubberZ: -18.44, groundY: 0.25 }); } }
      const off = { A: [-1, 0.2], B: [0, 1.1], C: [1, 0.2] }, k = Math.tan(this.camera.fov * Math.PI / 360);
      for (const q of balls) {
        const b = this.balls[q.id], tt = Math.min(t, q.time), p = pt(at(q.path, tt)), w = V(...q.axis).normalize();
        b.mesh.position.copy(p); b.mesh.scale.setScalar(BALL_R * S); b.mesh.quaternion.setFromAxisAngle(w, q.rate * tt).multiply(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), w));
        const d = p.distanceTo(this.camera.position), size = 0.05 * k, r = BALL_R * S / d + 0.055 * k; b.tag.position.copy(p); b.tag.scale.setScalar(size); b.tag.center.set(0.5 - off[q.id][0] * r / size, 0.5 - off[q.id][1] * r / size);
        if (show.path && (done || !own)) this.line(b, 'path', q.path, own ? 0.011 : seat.trail, b.color, tt);
        if (own) continue;
        if (show.axis) { b.axis.visible = true; b.axis.position.copy(p); b.axis.quaternion.setFromUnitVectors(V(0, 1, 0), w); }
        if (show.ghost) { const g = at(q.ghost, tt); b.ghost.visible = true; b.ghost.position.copy(pt(g)); b.ghost.scale.setScalar(BALL_R * S * 0.85); if (show.path) this.line(b, 'ghost', q.ghost, seat.trail * 0.5, 0xc3c9cd, tt); }
      }
      this.guides.zone.visible = !own; this.guides.dist.visible = !own && show.dist;
      this.guides.dist.children.forEach((o) => { if (o.userData.size) o.scale.setScalar(o.userData.size * k); });
      const end = first ? pt(first.path[first.path.length - 1].p) : V(0, 0.8, -0.43), hit = V(clamp(end.x, -0.3, 0.3), clamp(end.y, 0.4, 1.2), -0.5);
      const u = swingAt == null ? -1 : clamp(t < swingAt + SWING ? -1 + (t - swingAt) / SWING : (t - swingAt - SWING) / FOLLOW, -1, 1), pose = swingPose(u, hit);
      this.hitter.pose(pose); this.hitter.own.visible = own || !this.man;
      if (this.man) { this.man.group.visible = !own; if (!own) this.stand(u, pose); }
      this.renderer.render(this.scene, this.camera);
    }
    // the full figure takes hold of the same bat
    stand(u, pose) {
      const o = this.man.group.position, local = (v) => V(-(v.z - o.z), v.y, v.x - o.x), turnBy = [[-1, -14], [-0.55, 8], [0, 64], [0.45, 96], [1, 112]];
      let i = 1; while (i < 4 && turnBy[i][0] < u) i++;
      const [a, b] = [turnBy[i - 1], turnBy[i]], yaw = a[1] + (b[1] - a[1]) * ease(clamp((u - a[0]) / (b[0] - a[0]), 0, 1)), down = ease(clamp(1 + u, 0, 1));
      const grips = {}, wrists = {}; [['L', -0.005, 0], ['R', 0.088, 1]].forEach(([s, along, n]) => { const g = pose.hands.clone().addScaledVector(pose.dir, along); grips[s] = local(g); wrists[s] = V(0, 0, 0.072).applyQuaternion(this.hitter.hands[n].quaternion).add(g); wrists[s] = local(wrists[s]); });
      const elbows = this.man.bat({ wrists, grips, dir: V(-pose.dir.z, pose.dir.y, pose.dir.x), yaw, look: V(1, -0.05, 0.12).lerp(V(0.62, -0.62, 0.72), down).normalize() });
      ['L', 'R'].forEach((s, n) => { // wristbands follow this figure's own forearms
        const e = elbows[s], w = wrists[s], c = this.hitter.cuffs[n], wo = (v) => V(v.z + o.x, v.y, o.z - v.x), W = wo(w), E = wo(e);
        c.position.copy(W).lerp(E, 0.05); c.quaternion.setFromUnitVectors(V(0, 1, 0), W.sub(E).normalize());
      });
    }
  }
  window.FieldView = Object.assign(FieldView, { sweep, judge, SWING, FOLLOW, HIT_WINDOW });
})();
