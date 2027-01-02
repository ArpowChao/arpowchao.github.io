/* The pitcher on the mound: a human body mesh posed at the moment of release so the ball leaves the hand.
 * Body from MakeHuman (makehumancommunity.org), CC0 1.0; uniform, cap, shoes and glove are cut from or built round it
 * by tools/baseball-pitcher/bake.py. Metres; x = first-base side, y = up, z = toward home plate. */
(function () {
  'use strict';
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const DEG = Math.PI / 180;

  function unpack(buf) {
    const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    let at = 4 + n;
    const c = head.vertices, pos = new Int16Array(buf, at, c * 3); at += c * 6 + (c % 2 ? 2 : 0);
    const bone = new Uint8Array(buf, at, c * 4); at += c * 4;
    const weight = new Uint8Array(buf, at, c * 4); at += c * 4;
    return { ...head, pos, bone, weight, index: new Uint16Array(buf, at, head.indices) };
  }

  // columns: x = hint side, y = along the bone, z = the rest
  function basis(along, hint) {
    const y = along.clone().normalize(), x = hint.clone().addScaledVector(y, -hint.dot(y)).normalize();
    return new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y));
  }
  const turn = (a0, h0, a1, h1) => new THREE.Quaternion().setFromRotationMatrix(basis(a1, h1).multiply(basis(a0, h0).transpose()));
  const half = (a, b, t) => a.clone().slerp(b, t);
  // two-bone reach: where the middle joint goes, bending toward `pole`
  function bend(a, b, l1, l2, pole) {
    const d = b.clone().sub(a), L = Math.min(d.length(), (l1 + l2) * 0.999); d.normalize();
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    const c = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), s = Math.sqrt(Math.max(0, 1 - c * c));
    return { mid: a.clone().addScaledVector(d, l1 * c).addScaledVector(p, l1 * s), end: a.clone().addScaledVector(d, L) };
  }

  function lettering(text, size, w, h) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${size}px Arial, sans-serif`;
    g.lineJoin = 'round'; g.lineWidth = size * 0.12; g.strokeStyle = '#b3262e'; g.strokeText(text, w / 2, h / 2);
    g.fillStyle = '#1d2f52'; g.fillText(text, w / 2, h / 2);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  class Pitcher {
    constructor(data) {
      Object.assign(this, data);
      this.J = Object.fromEntries(Object.entries(data.joints).map(([k, v]) => [k, V(...v)]));
      this.group = new THREE.Group();
      this.rest = Float32Array.from(data.pos, (v) => v / 1e4);
      const geo = this.geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.rest), 3));
      geo.setIndex(new THREE.BufferAttribute(data.index, 1));
      const mat = (color, roughness, extra) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
      const navy = 0x1f3358;
      const looks = {
        jersey: mat(0xf4f2ec, 0.92, { side: THREE.DoubleSide }), under: mat(navy, 0.85), pants: mat(0xeceae3, 0.92, { side: THREE.DoubleSide }), belt: mat(0x1b2436, 0.5),
        socks: mat(navy, 0.9), shoes: mat(0x20242c, 0.45), skin: mat(0xdba57e, 0.62), hair: mat(0x1d1714, 0.8), white: mat(0xf2efe9, 0.3), iris: mat(0x2a1a12, 0.25),
        cap: mat(navy, 0.8), brim: mat(0xa8242c, 0.75), glove: mat(0x8a4f27, 0.6)
      };
      const mats = data.groups.map(([name, start, count], i) => { geo.addGroup(start, count, i); return looks[name]; });
      this.body = new THREE.Mesh(geo, mats);
      this.group.add(this.body);
      this.addLettering();
    }

    // name on the chest and number on the back: a second skin over the jersey faces that carries the artwork
    addLettering() {
      const [, start, count] = this.groups.find((g) => g[0] === 'jersey'), p = this.rest, ix = this.index;
      const areas = [{ z: 1, y: 1.36, w: 0.30, h: 0.085, tex: lettering('MAGNUS', 118, 640, 180) }, { z: -1, y: 1.33, w: 0.26, h: 0.24, tex: lettering('18', 400, 520, 480) }];
      this.prints = areas.map((a) => {
        const at = [], uv = [], normal = V(0, 0, 0), e = V(0, 0, 0);
        for (let i = start; i < start + count; i += 3) {
          const q = [0, 1, 2].map((k) => V(p[ix[i + k] * 3], p[ix[i + k] * 3 + 1], p[ix[i + k] * 3 + 2]));
          normal.subVectors(q[1], q[0]).cross(e.subVectors(q[2], q[0]));
          if (normal.z * a.z <= 0 || q.every((v) => Math.abs(v.x) > a.w / 2 + 0.02 || Math.abs(v.y - a.y) > a.h / 2 + 0.02)) continue;
          q.forEach((v, k) => { at.push(ix[i + k]); uv.push(0.5 + (a.z * v.x) / a.w, 0.5 + (v.y - a.y) / a.h); });
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(at.length * 3), 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(at.length * 3), 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: a.tex, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        this.group.add(mesh);
        return { at, geo, mesh, uv: Float32Array.from(uv) };
      });
    }

    // empty skeleton plus the helpers that place limbs on it: Q = how each bone is turned, T = where its joint goes
    rig() {
      const J = this.J, Q = {}, T = {}, left = V(1, 0, 0), fwd = V(0, 0, 1);
      const on = (joint, b) => T[b].clone().add(J[joint].clone().sub(J[b]).applyQuaternion(Q[b]));
      const hang = (child, parent) => { T[child] = on(child, parent); };
      const arm = (s, from, to, pole, handDir, palm) => {
        const r0 = J['elbow' + s].clone().sub(J['shoulder' + s]), r1 = J['wrist' + s].clone().sub(J['elbow' + s]);
        const { mid: elbow, end } = bend(from, to, r0.length(), r1.length(), pole);
        const p0 = elbow.clone().sub(from), p1 = end.clone().sub(elbow);
        const h0 = new THREE.Vector3().crossVectors(r0, r1), h1 = new THREE.Vector3().crossVectors(p0, p1);
        const full = turn(r0, h0, p0, h1), carried = r0.clone().applyQuaternion(Q.chest);
        const swing = new THREE.Quaternion().setFromUnitVectors(carried.normalize(), p0.clone().normalize()).multiply(Q.chest);
        Q['clav' + s] = half(Q.chest, swing, 0.12); T['clav' + s] = on('clav' + s, 'chest');
        Q['uarm1' + s] = half(swing, full, 0.45); T['uarm1' + s] = from;
        Q['uarm2' + s] = full; T['uarm2' + s] = elbow;
        Q['farm1' + s] = turn(r1, h0, p1, h1); T['farm1' + s] = elbow;
        const d0 = J['knuckle' + s].clone().sub(J['wrist' + s]);
        Q['hand' + s] = turn(d0, J['palm' + s], handDir, palm); T['hand' + s] = end;
        const plain = new THREE.Quaternion().setFromUnitVectors(d0.clone().applyQuaternion(Q['farm1' + s]).normalize(), handDir.clone().normalize()).multiply(Q['farm1' + s]);
        const twist = Q['hand' + s].clone().multiply(plain.invert());
        Q['farm2' + s] = half(new THREE.Quaternion(), twist, 0.5).multiply(Q['farm1' + s]); T['farm2' + s] = elbow;
      };
      const leg = (s, ankle, pole, toe, side) => {
        const hip = on('hip' + s, 'pelvis'), r0 = J['knee' + s].clone().sub(J['hip' + s]), r1 = J['ankle' + s].clone().sub(J['knee' + s]);
        const { mid: knee, end } = bend(hip, ankle, r0.length(), r1.length(), pole);
        const h = new THREE.Vector3().crossVectors(knee.clone().sub(hip), pole).negate();
        const h0 = new THREE.Vector3().crossVectors(r0, fwd).negate();
        Q['thigh' + s] = turn(r0, h0, knee.clone().sub(hip), h); T['thigh' + s] = hip;
        Q['shin' + s] = turn(r1, h0, end.clone().sub(knee), h); T['shin' + s] = knee;
        Q['foot' + s] = turn(fwd, left, toe, side); T['foot' + s] = end;
      };
      return { Q, T, on, hang, arm, leg };
    }

    // move every vertex with its bones; `hands` < 1 shrinks the bare hands into the wrists (batting gloves are drawn separately)
    skin(Q, T, mirrored, hands = 1) {
      const from = { pelvis: 'pelvis', belly: 'belly', ribs: 'ribs', chest: 'chest', neck: 'neck', head: 'head' };
      for (const s of 'LR') Object.assign(from, { ['clav' + s]: 'clav' + s, ['uarm1' + s]: 'shoulder' + s, ['uarm2' + s]: 'elbow' + s, ['farm1' + s]: 'elbow' + s, ['farm2' + s]: 'elbow' + s, ['hand' + s]: 'wrist' + s, ['thigh' + s]: 'hip' + s, ['shin' + s]: 'knee' + s, ['foot' + s]: 'ankle' + s });
      const { J } = this, M = this.bones.map((b) => new THREE.Matrix4().makeRotationFromQuaternion(Q[b]).setPosition(T[b].clone().sub(J[from[b]].clone().multiplyScalar(b.startsWith('hand') ? hands : 1).applyQuaternion(Q[b]))).scale(b.startsWith('hand') ? V(hands, hands, hands) : V(1, 1, 1)).elements);

      const out = this.geo.attributes.position.array, { rest, bone, weight } = this;
      for (let i = 0; i < this.vertices; i++) {
        const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2]; let X = 0, Y = 0, Z = 0;
        for (let k = i * 4; k < i * 4 + 4; k++) {
          const w = weight[k] / 255; if (!w) continue;
          const e = M[bone[k]];
          X += w * (e[0] * x + e[4] * y + e[8] * z + e[12]); Y += w * (e[1] * x + e[5] * y + e[9] * z + e[13]); Z += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
        }
        out[i * 3] = X; out[i * 3 + 1] = Y; out[i * 3 + 2] = Z;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.computeVertexNormals(); this.geo.computeBoundingSphere();
      const n = this.geo.attributes.normal.array;
      for (const { at, geo, uv } of this.prints) {
        const p = geo.attributes.position, q = geo.attributes.normal;
        at.forEach((v, i) => { p.setXYZ(i, out[v * 3] + n[v * 3] * 0.002, out[v * 3 + 1] + n[v * 3 + 1] * 0.002, out[v * 3 + 2] + n[v * 3 + 2] * 0.002); q.setXYZ(i, n[v * 3], n[v * 3 + 1], n[v * 3 + 2]); });
        p.needsUpdate = q.needsUpdate = true; geo.computeBoundingSphere();
        const t = geo.attributes.uv; // keep the letters readable on a mirrored body
        for (let i = 0; i < t.count; i++) t.setX(i, mirrored ? 1 - uv[i * 2] : uv[i * 2]);
        t.needsUpdate = true;
      }
    }

    /* A right-handed hitter. Coordinates: x = toward the pitcher, y = up, z = toward the plate, feet round the origin.
     * wrists = { L, R } and dir = along the bat; yaw = how far the chest has opened toward the pitcher (degrees); look = where the face points */
    bat({ wrists, grips, dir, yaw, look }) {
      const J = this.J, { Q, T, on, hang, arm, leg } = this.rig(), up = V(0, 1, 0), left = V(1, 0, 0), fwd = V(0, 0, 1);
      const side = (deg) => V(Math.cos(deg * DEG), 0, -Math.sin(deg * DEG)), open = Math.max(0, yaw);
      Q.pelvis = turn(up, left, V(0, 1, 0.16), side(yaw * 0.9)); Q.chest = turn(up, left, V(0.02, 1, 0.36 - open * 0.0012), side(yaw));
      Q.belly = half(Q.pelvis, Q.chest, 0.4); Q.ribs = half(Q.pelvis, Q.chest, 0.78);
      T.pelvis = V(-0.03, J.pelvis.y - 0.13, -0.15);
      for (let n = 0; n < 6; n++) { // the weight moves with the swing until both hands reach the handle
        hang('belly', 'pelvis'); hang('ribs', 'belly'); hang('chest', 'ribs'); const need = V(0, 0, 0);
        for (const s of 'LR') { const d = wrists[s].clone().sub(on('shoulder' + s, 'chest')), over = d.length() - 0.97 * (J['shoulder' + s].distanceTo(J['elbow' + s]) + J['elbow' + s].distanceTo(J['wrist' + s])); if (over > 0 && over > need.length()) need.copy(d.setLength(over)); }
        if (n === 5 || need.length() < 0.002) break;
        T.pelvis.add(need); T.pelvis.y = Math.max(T.pelvis.y, J.pelvis.y - 0.3);
      }
      Q.look = turn(fwd, up, look, up); Q.neck = half(Q.chest, Q.look, 0.5); hang('neck', 'chest'); Q.head = Q.look; T.head = on('head', 'neck');
      for (const s of 'LR') {
        const to = grips[s].clone().sub(wrists[s]).normalize();
        arm(s, on('shoulder' + s, 'chest'), wrists[s], s === 'L' ? V(0.3, -1, 0.1) : V(-0.6, -0.8, -0.2), to, new THREE.Vector3().crossVectors(dir, to));
      }
      const foot = J.ankleL.y + 0.005, piv = Math.min(70, open * 0.75) * DEG;
      leg('L', V(0.42, foot, 0), V(0.3, 0, 1), V(0.35, 0, 1), V(1, 0, -0.35));
      leg('R', V(-0.4, foot + 0.07 * piv, 0), V(-0.25 + Math.sin(piv), 0, Math.cos(piv)), V(Math.sin(piv), -0.35 * piv, Math.cos(piv)), V(Math.cos(piv), 0, -Math.sin(piv)));
      this.skin(Q, T, false, 0.12);
      return { L: T.farm1L, R: T.farm1R }; // elbows
    }

    /* hand 'R' | 'L'; ball = where the ball is let go (scene coordinates); armAngleDeg = shoulder-to-ball angle above horizontal;
     * rubberZ, groundY = the pitching rubber and the top of the mound */
    pose({ hand, ball, armAngleDeg, rubberZ, groundY }) {
      const J = this.J, a = armAngleDeg * DEG, m = hand === 'L' ? -1 : 1; // computed as a right-hander, mirrored for a left-hander
      const B = V(ball.x * m, ball.y - groundY, ball.z);
      const { Q, T, on, hang, arm, leg } = this.rig();
      const up = V(0, 1, 0), left = V(1, 0, 0), len = (p, q) => J[p].distanceTo(J[q]);

      // throwing arm: nearly straight, shoulder a little behind the ball
      const reach = V(-Math.cos(a), Math.sin(a), 0.34).normalize();
      const fingers = V(reach.x, reach.y, 0.12).normalize(), palm = V(0, -0.12, 1); // the fingers stay behind the ball
      const wrist = B.clone().addScaledVector(fingers, -0.118).addScaledVector(palm, -0.052);
      const shoulder = wrist.clone().addScaledVector(reach, -(len('shoulderR', 'elbowR') + len('elbowR', 'wristR')) * 0.965);
      // shoulders lean with the arm; the trunk bends forward over the front leg
      const lean = Math.max(-40, Math.min(42, armAngleDeg * 0.62)) * DEG;
      const across = V(Math.cos(lean), -Math.sin(lean), -0.22).normalize(); // toward the glove side
      const mid = shoulder.clone().addScaledVector(across, len('shoulderR', 'shoulderL') / 2);
      const hipX = 0.02, hipY = Math.max(0.6, Math.min(0.74, mid.y - 0.3)), trunk = 0.5;
      const gap = Math.sqrt(Math.max(0.05, trunk * trunk - (mid.y - hipY) ** 2 - (mid.x - hipX) ** 2));
      const spine = mid.clone().sub(V(hipX, hipY, mid.z - gap)).normalize();
      const hipAcross = V(Math.cos(lean * 0.3), -Math.sin(lean * 0.3), 0.12);
      Q.pelvis = turn(up, left, V(spine.x * 0.35, 1, spine.z * 0.45), hipAcross);
      Q.chest = turn(up, left, spine, across);
      { // keep the shoulder line exact, let the trunk axis follow
        const x = across, y = spine.clone().addScaledVector(x, -spine.dot(x)).normalize();
        Q.chest.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
      }
      Q.belly = half(Q.pelvis, Q.chest, 0.4); Q.ribs = half(Q.pelvis, Q.chest, 0.78);
      T.pelvis = V(0, 0, 0); hang('belly', 'pelvis'); hang('ribs', 'belly'); hang('chest', 'ribs');
      const shift = shoulder.clone().sub(on('shoulderR', 'chest'));
      for (const k of ['pelvis', 'belly', 'ribs', 'chest']) T[k].add(shift);
      Q.look = turn(up, left, V(Math.sin(-lean) * -0.25, 1, 0.12), V(1, -Math.sin(lean) * 0.35, 0));
      Q.neck = half(Q.chest, Q.look, 0.5); hang('neck', 'chest');
      Q.head = Q.look; T.head = on('head', 'neck');

      arm('R', shoulder, wrist, V(-Math.sin(a) * 0.9, -Math.cos(a), -0.15), fingers, palm);
      const c = (x, y, z) => V(x, y, z).applyQuaternion(Q.chest), shL = on('shoulderL', 'chest');
      arm('L', shL, shL.clone().add(c(-0.02, -0.2, 0.25)), c(0.75, -0.7, -0.5), c(-0.3, 0.75, 0.55), c(-0.55, -0.1, -0.8));

      const foot = J.ankleL.y + 0.012;
      leg('L', V(0.07, foot, T.pelvis.z + 0.5), V(0.05, 0.4, 1), V(-0.05, 0, 1), V(1, 0, 0.05));
      const backZ = Math.max(rubberZ + 0.12, T.pelvis.z - 0.72);
      leg('R', V(-0.2, 0.235, backZ), V(0.12, -0.5, 1), V(-0.12, -0.86, 0.52), V(1, -0.1, 0.1));

      this.skin(Q, T, m < 0);
      this.group.scale.x = m; this.group.position.y = groundY;
      this.shoulder = V(shoulder.x * m, shoulder.y + groundY, shoulder.z);
    }
  }

  window.loadPitcher = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then((b) => new Pitcher(unpack(b)));
})();
