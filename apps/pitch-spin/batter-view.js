'use strict';
/* What the hitter sees: standing in the right-hand batter's box, own gloves and bat in the picture, eyes following the ball.
 * Scene axes: x = first-base side, y = up, z = toward the backstop (the pitcher is at z = -18.44). True sizes, ball included. */
(() => {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const EYE = V(-0.8, 1.6, -0.02);          // head over the inner half of the box
  const LOOK_LIMIT = 120;                   // deg/s the line of sight may turn; beyond it the ball slips out of the centre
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

  // where the eyes point at time t: they start on the release point and chase the ball no faster than LOOK_LIMIT
  function gaze(balls, t) {
    const stop = Math.min(...balls.map((b) => b.time)); // stay where the first one crosses the plate
    const aim = (s) => { const m = V(0, 0, 0); balls.forEach((b) => m.add(pt(at(b.path, Math.min(s, stop))).sub(EYE).normalize())); return m.normalize(); };
    const d = aim(0), dt = 0.004; let lag = 0;
    for (let s = dt; s <= t + 1e-9; s += dt) {
      const to = aim(s), ang = d.angleTo(to), step = LOOK_LIMIT * Math.PI / 180 * dt;
      if (ang > 1e-6) d.lerp(to, Math.min(1, step / ang)).normalize();
      lag = d.angleTo(to);
    }
    return { dir: d, lag: lag * 180 / Math.PI };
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
  const READY = { h: V(0.31, -0.25, -0.42), a: 88, e: 66 };
  function swingPose(u, hit) { // u: -1 = start, 0 = contact, 1 = finished; hit = where the barrel should be at contact
    const dirOf = (a, e) => { const A = a * Math.PI / 180, B = e * Math.PI / 180; return V(Math.sin(A) * Math.cos(B), Math.sin(B), Math.cos(A) * Math.cos(B)); };
    const drop = clamp(-Math.atan2(1.02 - hit.y, 0.6) * 180 / Math.PI, -42, -8), cd = dirOf(95, drop);
    const K = [[-1, READY.h, READY.a, READY.e], [-0.55, V(0.26, -0.32, -0.22), 25, 24], [0, hit.clone().addScaledVector(cd, -0.6).sub(EYE), 95, drop], [0.45, V(0.12, -0.42, -0.52), 190, -4], [1, V(-0.2, -0.2, -0.36), 262, 34]];
    u = clamp(u, -1, 1); let i = 1; while (K[i][0] < u) i++;
    const p = K[i - 1], q = K[i]; let w = (u - p[0]) / (q[0] - p[0]); w = i === 1 ? ease(w) : i === 2 ? w ** 1.5 : i === 4 ? 1 - (1 - w) ** 2 : w;
    return { hands: EYE.clone().add(p[1].clone().lerp(q[1], w)), dir: dirOf(p[2] + (q[2] - p[2]) * w, p[3] + (q[3] - p[3]) * w) };
  }

  function makeHitter() {
    const g = new THREE.Group(), mat = (c, r = 0.85, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const sleeve = mat(0x1d2a44), glove = mat(0x23262d, 0.6), trim = mat(0xb3262e, 0.6), pants = mat(0xe9e7e0, 0.95), shoe = mat(0x1b1e24, 0.5);
    const add = (geo, m, to = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; to.add(o); return o; };
    const bat = new THREE.Group(); g.add(bat);
    const prof = [[0, 0], [0.024, 0.002], [0.025, 0.014], [0.0135, 0.028], [0.0125, 0.25], [0.0155, 0.38], [0.023, 0.5], [0.031, 0.62], [0.033, 0.74], [0.0325, 0.82], [0.026, 0.842], [0, 0.846]];
    const part = (a, b, m) => add(new THREE.LatheGeometry(prof.slice(a, b).map((p) => new THREE.Vector2(...p)), 24), m, bat);
    part(0, 5, mat(0x22252b, 0.8)); part(4, 7, mat(0x3a3d44, 0.35)); part(6, 12, mat(0xe3ac3b, 0.32));
    const limb = (m, r0, r1) => { const o = add(new THREE.CylinderGeometry(r1, r0, 1, 18), m); const j = add(new THREE.SphereGeometry(r1 * 1.01, 16, 12), m); return (a, b) => { o.position.copy(a).add(b).multiplyScalar(0.5); o.scale.y = a.distanceTo(b); o.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); j.position.copy(b); }; };
    const arms = [1, -1].map((s) => { // 1 = lead (left) arm, nearer the pitcher, at the knob
      const upper = limb(sleeve, 0.062, 0.046), fore = limb(sleeve, 0.046, 0.032), cuff = add(new THREE.CylinderGeometry(0.037, 0.037, 0.05, 18), trim), hand = new THREE.Group(); g.add(hand);
      const back = add(new THREE.SphereGeometry(1, 20, 14), glove, hand); back.scale.set(0.03, 0.045, 0.043); back.position.set(0, 0, 0.036);
      for (let i = 0; i < 4; i++) { const f = add(new THREE.TorusGeometry(0.0255, 0.0112, 8, 18, Math.PI * 1.55), i === 1 ? trim : glove, hand); f.rotation.set(Math.PI / 2, 0, Math.PI * 0.72); f.position.y = -0.032 + i * 0.0215; }
      const th = add(new THREE.CapsuleGeometry(0.0115, 0.035, 4, 10), glove, hand); th.position.set(0.012, 0.036, 0.022); th.rotation.set(0.2, 0, 1.1);
      return { s, upper, fore, cuff, hand };
    });
    const legs = [[V(-0.04, 0.88, -0.1), V(0.12, 0.5, -0.36), V(0.02, 0.09, -0.48)], [V(-0.04, 0.88, 0.12), V(0.12, 0.48, 0.3), V(0.0, 0.09, 0.44)]].map((q) => q.map((v) => v.add(V(EYE.x, 0, EYE.z))));
    for (const [h, k, f] of legs) { limb(pants, 0.095, 0.064)(h, k); limb(pants, 0.064, 0.045)(k, f); const sh = add(new THREE.CapsuleGeometry(0.045, 0.19, 6, 14), shoe); sh.rotation.z = Math.PI / 2; sh.scale.set(0.85, 1, 1); sh.position.set(f.x + 0.07, 0.045, f.z); }
    const chest = add(new THREE.CapsuleGeometry(0.16, 0.34, 8, 20), mat(0xf1efe8, 0.95)); chest.position.set(EYE.x - 0.1, 1.08, EYE.z + 0.03);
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
    return { group: g, pose };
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

  class BatterView {
    constructor(host, colors) {
      const r = this.renderer = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      this.el = r.domElement; this.el.className = 'batter-canvas'; host.insertBefore(this.el, host.querySelector('.field-loading')); // under the buttons and notes
      const s = this.scene = new THREE.Scene(); s.background = new THREE.Color(0xa9cfe8); s.fog = new THREE.Fog(0xb9d3df, 60, 330);
      this.camera = new THREE.PerspectiveCamera(56, 1.8, 0.04, 400);
      s.add(new THREE.HemisphereLight(0xdcebf7, 0x9a7a58, 1.5));
      const sun = new THREE.DirectionalLight(0xfff1da, 2.3); sun.position.set(-5, 9, 4); sun.target.position.set(-0.2, 0, -1.2); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006;
      Object.assign(sun.shadow.camera, { left: -3.5, right: 3.5, top: 3.5, bottom: -3.5, near: 1, far: 20 }); s.add(sun, sun.target);
      makePark(s); this.hitter = makeHitter(); s.add(this.hitter.group);
      this.balls = {}; for (const id in colors) { const b = { mesh: makeBall(), tag: tag(id, colors[id]), color: colors[id], trail: null }; s.add(b.mesh, b.tag); this.balls[id] = b; }
      this.look = null; this.pitcherKey = '';
    }
    async loadPitcher() {
      if (this.pitcher) return;
      if (!window.loadPitcher) await new Promise((ok, no) => { const e = document.createElement('script'); e.src = '../baseball-lab/pitcher.js?v=1'; e.onload = ok; e.onerror = no; document.head.appendChild(e); });
      this.pitcher = await window.loadPitcher('../baseball-lab/pitcher.bin'); this.scene.add(this.pitcher.group); this.pitcherKey = '';
    }
    resize(w, h) { this.renderer.setSize(w, h); this.camera.aspect = w / h; this.wide = w / h < 1.3 ? 14 : 0; }
    /* balls: [{ id, path, time, axis [x,y,z] in scene axes, rate }]; swingAt = when the swing started (or null); done = every ball has arrived */
    render({ balls, t, hand, armAngle, swingAt, done, showPath, now }) {
      if (!balls.length) return;
      const first = balls[0], rel = first.path[0].p, key = [hand, armAngle, ...rel].join();
      if (this.pitcher && key !== this.pitcherKey) { this.pitcherKey = key; this.pitcher.pose({ hand, ball: pt(rel), armAngleDeg: armAngle, rubberZ: -18.44, groundY: 0.25 }); }
      for (const id in this.balls) { const b = this.balls[id]; b.mesh.visible = b.tag.visible = balls.some((x) => x.id === id); if (b.trail) b.trail.visible = false; }
      const off = { A: [-1, 0.2], B: [0, 1.1], C: [1, 0.2] };
      for (const q of balls) {
        const b = this.balls[q.id], tt = Math.min(t, q.time), p = pt(at(q.path, tt)), w = V(...q.axis).normalize();
        b.mesh.position.copy(p); b.mesh.quaternion.setFromAxisAngle(w, q.rate * tt).multiply(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), w));
        const d = p.distanceTo(EYE), k = Math.tan(this.camera.fov * Math.PI / 360), size = 0.05 * k, r = BALL_R / d + 0.055 * k; b.tag.position.copy(p); b.tag.scale.setScalar(size); b.tag.center.set(0.5 - off[q.id][0] * r / size, 0.5 - off[q.id][1] * r / size);
        if (done && showPath) {
          if (!b.trail || b.trailOf !== q.path) { if (b.trail) { this.scene.remove(b.trail); b.trail.geometry.dispose(); } b.trail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(q.path.filter((_, i) => i % 6 === 0 || i === q.path.length - 1).map((x) => pt(x.p))), 90, 0.011, 8), new THREE.MeshBasicMaterial({ color: b.color })); b.trailOf = q.path; this.scene.add(b.trail); }
          b.trail.visible = true;
        }
      }
      const end = pt(first.path[first.path.length - 1].p), hit = V(clamp(end.x, -0.3, 0.3), clamp(end.y, 0.4, 1.2), -0.5);
      const u = swingAt == null ? -1 : t < swingAt + SWING ? -1 + (t - swingAt) / SWING : (t - swingAt - SWING) / FOLLOW;
      const pose = swingPose(u, hit);
      if (swingAt == null) { const k = (now || 0) / 1000; pose.hands.y += 0.006 * Math.sin(k * 2.1); pose.dir.applyAxisAngle(V(0, 0, 1), 0.035 * Math.sin(k * 2.6)); }
      this.hitter.pose(pose);
      const g = gaze(balls, Math.min(t, Math.max(...balls.map((b) => b.time)))); this.lag = g.lag;
      // swinging: give up chasing the ball and look where bat and ball should meet
      if (swingAt != null) g.dir.lerp(hit.clone().add(V(-0.12, 0.12, -0.18)).sub(EYE).normalize(), 0.92 * ease(clamp((t - swingAt) / SWING, 0, 1))).normalize();
      if (done && showPath) g.dir.copy(V(0.1, 1.05, -7).sub(EYE).normalize());
      const want = g.dir, snap = !this.look || t < 0.01; this.look = snap ? want.clone() : done ? this.look.lerp(want, 0.06).normalize() : want.clone();
      // the head carries the view a little below the line of sight, so the hands stay in the picture
      // attention: narrow on the release point, opening up as the ball gets close
      const c = this.camera, near = clamp((12 - pt(at(first.path, Math.min(t, first.time))).distanceTo(EYE)) / 10, 0, 1);
      c.fov = (done && showPath ? 46 : 42 + 20 * ease(near)) + this.wide; c.updateProjectionMatrix(); c.position.copy(EYE); c.up.set(0, 1, 0); c.lookAt(EYE.clone().add(this.look)); c.rotateX(-0.085);
      this.renderer.render(this.scene, c);
    }
  }
  window.BatterView = Object.assign(BatterView, { gaze, sweep, judge, SWING, FOLLOW, HIT_WINDOW, LOOK_LIMIT });
})();
