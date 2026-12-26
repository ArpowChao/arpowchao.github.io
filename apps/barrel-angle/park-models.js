/**
 * Landmark geometry for each ballpark (scoreboards, roofs, arches, scenery) in simple shapes.
 * Positions follow the measured outfield wall; sizes are approximate and only meant to make a park recognisable.
 */
(function (root) {
  'use strict';
  const DEG = Math.PI / 180;

  // wall colour, how the infield is surfaced ('grass' | 'dirt' = no grass at all | 'turf' = dirt only at the bases)
  const LOOK = {
    standard: {}, taipeidome: { wall: 0x1d3f66 }, chengcing: {}, taichung: {},
    koshien: { wall: 0x1f4d33, infield: 'dirt' }, tokyodome: { infield: 'turf' }, jingu: { infield: 'turf' },
    fenway: { wall: 0x2a6349 }, yankee: { wall: 0x1c2f52 }, dodger: { wall: 0x2b6cb0 },
    oracle: { wall: 0x24513c }, coors: { wall: 0x1e4a35 }
  };

  function build(T, park, tools) {
    const g = new T.Group();
    const { dist, height } = tools;
    const mat = (color, o) => new T.MeshStandardMaterial(Object.assign({ color, roughness: 0.75, side: T.DoubleSide }, o));
    const put = (mesh, d, r, y) => {
      mesh.position.set(r * Math.cos(d * DEG), y, r * Math.sin(d * DEG));
      mesh.rotation.y = -d * DEG;
      g.add(mesh);
      return mesh;
    };
    // A box facing home plate: w across, h tall, t thick
    const box = (d, r, y, w, h, t, color, o) => put(new T.Mesh(new T.BoxGeometry(t, h, w), mat(color, o)), d, r, y);

    const boardTexture = () => {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 224;
      const x = c.getContext('2d');
      x.fillStyle = '#10161d'; x.fillRect(0, 0, 512, 224);
      x.strokeStyle = '#3a4754'; x.lineWidth = 2;
      for (let i = 0; i <= 12; i++) { x.beginPath(); x.moveTo(100 + i * 33, 24); x.lineTo(100 + i * 33, 100); x.stroke(); }
      for (const yy of [24, 62, 100]) { x.beginPath(); x.moveTo(16, yy); x.lineTo(496, yy); x.stroke(); }
      x.fillStyle = '#f5e6b0'; x.font = 'bold 26px sans-serif'; x.textAlign = 'center';
      [['客', '010020000'], ['主', '00130010']].forEach(([n, s], r) => {
        x.fillText(n, 56, 53 + r * 38);
        [...s].forEach((ch, i) => x.fillText(ch, 116 + i * 33, 53 + r * 38));
      });
      for (let i = 0; i < 9; i++) for (let r = 0; r < 2; r++) { x.fillStyle = r ? '#5a6875' : '#8b98a5'; x.fillRect(20 + i * 53, 122 + r * 44, 42, 28); }
      const t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      return t;
    };
    const board = (d, w, h, base, back, frame) => {
      const r = dist(d) + back, y = base + h / 2;
      box(d, r + 1, y, w + 1.6, h + 1.6, 1.6, frame || 0x22303c);
      const face = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: boardTexture() }));
      put(face, d, r, y);
      face.rotation.y = -d * DEG - Math.PI / 2;
      for (const s of [-0.36, 0.36]) {
        const a = d + (s * w / r) / DEG;
        box(a, r + 1.6, base / 2, 1, base, 1, 0x46535f);
      }
    };
    // Strip along an arc: top and bottom edges as functions of direction
    const band = (from, to, step, edgeA, edgeB, material) => {
      const degs = [];
      for (let d = from; d <= to + 1e-6; d += step) degs.push(d);
      const m = tools.sweepStrip(degs, edgeA, edgeB, material);
      g.add(m);
      return m;
    };
    const ridge = (from, to, r, base, amp, color, seed) => band(from, to, 1.5, () => [r, 0],
      (d) => [r, base + amp * (0.5 + 0.28 * Math.sin(d * 0.21 + seed) + 0.16 * Math.sin(d * 0.53 + seed * 2) + 0.06 * Math.sin(d * 1.7))],
      new T.MeshBasicMaterial({ color, side: T.DoubleSide, fog: false }));
    // Seating bowl all the way round, covered with a photo of a real crowd
    const crowd = new T.TextureLoader().load('photos/crowd.jpg');
    crowd.colorSpace = T.SRGBColorSpace;
    crowd.wrapS = crowd.wrapT = T.RepeatWrapping;
    crowd.anisotropy = 8;
    const crowdMat = new T.MeshBasicMaterial({ map: crowd, color: park.dome ? 0xb9b9b9 : 0x9aa0a8, side: T.DoubleSide });
    const near = new T.Group(); // first-base side, between the side camera and the field
    near.name = 'near';
    g.add(near);
    const bowl = (from, to, into = g) => {
      const pos = [], uv = [], idx = [];
      let run = 0, last = null;
      for (let d = from, i = 0; d <= to + 1e-6; d += 1.5, i++) {
        const o = tools.outline(d), c = Math.cos(d * DEG), n = Math.sin(d * DEG), r0 = o.r + 1.5, r1 = o.r + 30;
        const mid = [(r0 + 14) * c, (r0 + 14) * n];
        if (last) run += Math.hypot(mid[0] - last[0], mid[1] - last[1]);
        last = mid;
        pos.push(r0 * c, o.h + 0.3, r0 * n, r1 * c, o.h + 14, r1 * n, r1 * c, 0, r1 * n);
        uv.push(run / 24, 0, run / 24, 2, run / 24, 0);
        if (i) { const k = i * 3; idx.push(k - 3, k - 2, k, k, k - 2, k + 1); }
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      into.add(new T.Mesh(geo, crowdMat));
      const outer = [];
      for (let k = 0; k + 5 < pos.length / 3; k += 3) outer.push(k + 1, k + 2, k + 4, k + 4, k + 2, k + 5);
      const back = geo.clone();
      back.setIndex(outer);
      back.computeVertexNormals();
      into.add(new T.Mesh(back, mat(0x3a444e)));
    };
    bowl(45, 135, near);
    bowl(135, 360 + Math.min(45, tools.seaFrom));
    const standTop = (d) => height(d) + 14;
    const palms = (list, back) => list.forEach((d, i) => {
      const r = dist(d) + back, h = 17 + (i * 7) % 5;
      put(new T.Mesh(new T.CylinderGeometry(0.25, 0.4, h, 6), mat(0x7a6248)), d, r, h / 2);
      for (let k = 0; k < 7; k++) {
        const leaf = new T.Mesh(new T.ConeGeometry(0.5, 4.4, 4), mat(0x3f7d3a));
        const a = k * Math.PI * 2 / 7;
        leaf.position.set(r * Math.cos(d * DEG) + 1.7 * Math.cos(a), h - 0.4, r * Math.sin(d * DEG) + 1.7 * Math.sin(a));
        leaf.rotation.set(1.95 * Math.sin(a), 0, -1.95 * Math.cos(a));
        g.add(leaf);
      }
    });
    const buildings = (from, to, r, color) => {
      for (let d = from, i = 0; d < to; d += 5, i++) {
        const h = 24 + (i * 37) % 26;
        box(d, r + (i * 13) % 18, h / 2, 11, h, 11, i % 3 ? color : 0x8a94a0, { emissive: 0x2a2618, emissiveIntensity: 0.6 });
      }
    };
    // Closed roof seen from below: radius grows with depth, ribs radiate from the crown
    const roof = (color, rib, crown, rim) => {
      const seg = 72, rings = 10, pos = [], idx = [], line = [];
      const at = (i, k) => {
        const a = i / seg * Math.PI * 2, u = k / rings;
        const R = 34 + (Math.abs(((a / DEG + 180) % 360) - 180) <= 60 ? 128 : 96);
        return [52 * (1 - u) + u * R * Math.cos(a), rim + (crown - rim) * Math.cos(u * Math.PI / 2), u * R * Math.sin(a)];
      };
      for (let k = 0; k <= rings; k++) for (let i = 0; i <= seg; i++) {
        pos.push(...at(i, k));
        if (i < seg && k < rings) { const p = k * (seg + 1) + i; idx.push(p, p + seg + 1, p + 1, p + 1, p + seg + 1, p + seg + 2); }
        if (k < rings && i % 4 === 0) line.push(...at(i, k), ...at(i, k + 1));
        if (i < seg && k % 2 === 1) line.push(...at(i, k), ...at(i + 1, k));
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ color, side: T.FrontSide, fog: false }));
      // Only the inside is drawn, so the top view still sees the field.
      const n = geo.attributes.normal.getY(0);
      if (n > 0) mesh.material.side = T.BackSide;
      g.add(mesh);
      const lg = new T.BufferGeometry();
      lg.setAttribute('position', new T.Float32BufferAttribute(line, 3));
      g.add(new T.LineSegments(lg, new T.LineBasicMaterial({ color: rib, transparent: true, opacity: 0.55, fog: false })));
    };

    const F = {
      taipeidome() { roof(0x59636d, 0xaab4bd, 72, 12); board(0, 46, 11, 17, 20); },
      tokyodome() { roof(0xd9dcd8, 0x9aa2a6, 60, 12); board(0, 50, 10, 16, 20); },
      chengcing() { board(0, 34, 11, 16, 26); ridge(-70, 70, 290, 8, 26, 0x1d2f2a, 1); },
      taichung() {
        board(0, 34, 11, 15, 26);
        // White roof sweeping over the infield stand
        const w = (a) => Math.cos((a - 180) * DEG * 0.75);
        band(112, 248, 4, (a) => [25, 17 + 5 * w(a)], (a) => [49, 23 + 9 * w(a)], mat(0xe8ecef));
      },
      koshien() {
        board(0, 42, 12, 15, 26, 0x14181c);
        box(0, dist(0) + 27, 29.6, 46, 2.4, 6, 0x20262b);
        band(130, 230, 4, () => [22, 17], () => [47, 21], mat(0xb9c2c9)); // the "silver umbrella" roof
      },
      jingu() { board(0, 36, 11, 15, 26); buildings(-62, 62, 190, 0x5d6975); },
      fenway() {
        // Hand-operated scoreboard at the foot of the Green Monster, seats on top, CITGO-style sign beyond
        band(-38, -20, 1, (d) => [dist(d) - 0.25, 1.2], (d) => [dist(d) - 0.25, 5.2], mat(0x16382a));
        for (let i = 0; i < 26; i++) for (let r = 0; r < 2; r++) {
          const d = -37.3 + i * 0.66;
          box(d, dist(d) - 0.4, 2.3 + r * 1.7, 0.75, 1.1, 0.1, (i * 5 + r) % 4 ? 0xe9e4d2 : 0x2a6349);
        }
        band(-45, -8, 1.5, (d) => [dist(d), 11.5], (d) => [dist(d) + 6, 14.5], mat(0x2a6349));
        board(6, 32, 10, 18, 34);
        const sign = -14, r = dist(sign) + 95;
        box(sign, r, 40, 17, 17, 1, 0xf4f4f0);
        const tri = new T.Mesh(new T.CircleGeometry(7.4, 3, Math.PI / 2), new T.MeshBasicMaterial({ color: 0xd8432e, side: T.DoubleSide }));
        put(tri, sign, r - 1, 39.5); tri.rotation.y = -sign * DEG - Math.PI / 2;
        box(sign, r + 1, 16, 3, 32, 3, 0x57626c);
      },
      yankee() {
        board(2, 32, 14, 17, 28);
        // White frieze: a row of arches around the upper deck
        for (let a = 48; a <= 312; a += 3) {
          const o = tools.outline(a > 180 ? a - 360 : a), r = o.r + 29;
          const w = r * 3 * DEG;
          const s = new T.Shape();
          s.moveTo(-w / 2, 0); s.lineTo(-w / 2, 4.2); s.lineTo(w / 2, 4.2); s.lineTo(w / 2, 0);
          s.absarc(0, 0, w / 2 * 0.86, 0, Math.PI, false);
          const m = put(new T.Mesh(new T.ShapeGeometry(s, 8), new T.MeshBasicMaterial({ color: 0xf3f5f7, side: T.DoubleSide })), a, r, o.h + 13.5);
          m.rotation.y = -a * DEG - Math.PI / 2;
          if (a <= 135) near.add(m);
        }
        buildings(-40, 40, 215, 0x6b5a4c);
      },
      dodger() {
        // Zig-zag roofs over the outfield pavilions, twin hexagonal boards, palms and hills
        for (const [a, b] of [[-41, -8], [8, 41]]) {
          let up = true;
          const n = Math.round((b - a) / 1.5), y = [];
          for (let i = 0; i <= n; i++) { y.push(up ? 2.2 : 0); up = !up; }
          const deg = (i) => a + i * 1.5, idx = (d) => Math.round((d - a) / 1.5);
          band(a, deg(n), 1.5, (d) => [dist(d) + 19, standTop(d) + 2 + y[idx(d)]], (d) => [dist(d) + 32, standTop(d) + 3 + y[idx(d)]], mat(0xe9eef2));
        }
        board(-24, 26, 13, 21, 38, 0xdfe6ea);
        board(24, 26, 13, 21, 38, 0xdfe6ea);
        palms([-34, -13, -10, 10, 13, 34], 42);
        ridge(-75, 75, 300, 26, 34, 0x3d4a35, 0.4);
        ridge(-75, 75, 340, 44, 40, 0x59657a, 2.2);
      },
      oracle() {
        // Brick arcade of the right-field wall, bay water, the giant glove and bottle beyond left field
        band(18, 45, 0.75, (d) => [dist(d) - 0.12, 0], (d) => [dist(d) - 0.12, height(d) - 0.2], mat(0x9a5238));
        for (let d = 20; d < 44; d += 2.6) box(d, dist(d) - 0.3, 1.9, 2.6, 3.6, 0.15, 0x2a2f35);
        for (const d of [26, 32, 38, 43]) box(d, dist(d) + 2, 9, 0.5, 18, 0.5, 0xd9dee2);
        board(0, 30, 12, 17, 28);
        const gd = -24, gr = dist(gd) + 40, skin = mat(0x9b6a3c);
        for (let i = 0; i < 4; i++) {
          const f = put(new T.Mesh(new T.CapsuleGeometry(1.5, 6, 4, 10), skin), gd + (i - 1.5) * 1.15, gr, 25 - Math.abs(i - 1.5) * 0.8);
          f.rotation.x = (i - 1.5) * 0.09;
        }
        const palm = put(new T.Mesh(new T.SphereGeometry(5.4, 16, 12), skin), gd, gr, 18.5); palm.scale.set(0.45, 0.9, 1.05);
        const bd = -31, br = dist(bd) + 40;
        const bottle = put(new T.Mesh(new T.LatheGeometry([[0, 0], [2.4, 0], [2.5, 8], [2, 11], [1, 15], [0.9, 19], [0, 19]].map(([x, y]) => new T.Vector2(x, y)), 18), mat(0x3f7a5a)), bd, br, 13);
        bottle.rotation.z = 0.5;
      },
      coors() {
        // Purple seat row marks one mile above sea level; pines and fountains beyond centre, Rockies behind left
        band(110, 250, 2, () => [38, 11.2], () => [40, 12], new T.MeshBasicMaterial({ color: 0x7a3fb0, side: T.DoubleSide }));
        board(-24, 34, 16, 20, 32, 0x2f3b46);
        for (let i = 0; i < 16; i++) {
          const d = 1 + (i * 7) % 15, h = 8 + (i * 5) % 7;
          put(new T.Mesh(new T.ConeGeometry(2.2, h, 7), mat(0x1f4b34)), d, dist(d) + 5 + (i % 4) * 5, h / 2 + 2);
        }
        ridge(-90, 20, 330, 22, 70, 0x4b5b77, 1.1);
        ridge(-90, 30, 300, 12, 40, 0x36455c, 3);
      }
    };
    if (F[park.id]) F[park.id]();
    return g;
  }

  root.ParkModels = { build, LOOK };
})(typeof self !== 'undefined' ? self : this);
