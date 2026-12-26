/**
 * The ballparks, each assembled from stadium-kit.js parts: decks, roofs, scoreboards, light towers, surroundings.
 * Wall distances and heights come from barrel-physics.js. Everything behind the wall (deck heights, board sizes,
 * colours) is modelled by eye from photos, so it is meant to be recognisable, not a survey.
 */
(function (root) {
  'use strict';

  const BASE = {
    grass: 0x4b8a3a, dirt: 0xb5794f, wall: 0x1f4d36, mow: 'cross', infield: 'grass',
    skyLow: 0xb9cfe2, skyHigh: 0x4f86bf, clouds: 0.8
  };
  const LOOK = {
    // Night game: the three ball paths stand out best against a black sky
    standard: { wall: 0x1f5a3c, skyLow: 0x0b1326, skyHigh: 0x05070e, clouds: 0, ambient: 0xe8eefc, ambientPower: 1.75, sun: [150, 66], sunColor: 0xf4f7ff, sunPower: 1.8, fill: 0.6, outside: 0x2c3230 },
    taipeidome: {
      grass: 0x7a8a48, dirt: 0x9e4c33, wall: 0x6b3a2c, line: 0xf2c21a, mow: 'plain', infield: 'turf', trackFoul: 9,
      skyLow: 0x3a3b3d, skyHigh: 0x1a1a1c, ambient: 0xf6f3ea, ambientPower: 2.5, sun: [90, 72], sunPower: 0.9, fill: 0.5,
      foul: { pole: 4, mid: 11, base: 17 }, fans: ['#1c1d22', '#23252c', '#2a2d36', '#3d4250', '#6d727b', '#c9c9c7', '#5a2c38', '#2c4468']
    },
    tokyodome: {
      grass: 0x5fa552, dirt: 0xb4673c, wall: 0x17452f, mow: 'plain', infield: 'turf',
      skyLow: 0xe4dccb, skyHigh: 0xe4dccb, ambient: 0xfff4e2, ambientPower: 2.4, sun: [120, 74], sunPower: 0.9, fill: 0.5,
      foul: { pole: 3, mid: 10, base: 16 }, fans: ['#f07a1f', '#f28c38', '#e86a12', '#f5a45c', '#f2f0ea', '#23252b', '#8c4a2a']
    },
    koshien: {
      grass: 0x4f8f3c, dirt: 0x5d4a3b, wall: 0x1c4a34, mow: 'plain', infield: 'dirt', pole: 0xf0a020,
      skyLow: 0xc4dcea, skyHigh: 0x5b9bd0, sun: [235, 52], foul: { pole: 3, mid: 11, base: 17 },
      fans: ['#ffffff', '#fafafa', '#eef2f5', '#dfe6ec', '#ffffff', '#4b5563', '#c3d3e4'], outside: 0x8b8d8a
    },
    jingu: {
      grass: 0x4c8f4a, dirt: 0xa9684a, wall: 0x1d5140, mow: 'plain', infield: 'turf',
      skyLow: 0xc9d8e6, skyHigh: 0x5f93c6, sun: [230, 46], foul: { pole: 3, mid: 9, base: 14 },
      fans: ['#3aa66f', '#7cc9a0', '#f2f2f0', '#27406e', '#c23b45', '#2a2c33', '#d9d4c4'], outside: 0x5f7a4c
    },
    chengcing: { sun: [210, 55], foul: { pole: 3, mid: 10, base: 16 }, outside: 0x4d7340 },
    taichung: { sun: [215, 50], foul: { pole: 3, mid: 10, base: 16 }, outside: 0x6d7d62 },
    fenway: {
      grass: 0x447a37, dirt: 0xb06a45, wall: 0x477a68, line: 0xd8d8d0, sun: [215, 50], clouds: 0.3,
      skyLow: 0xc3d3e2, skyHigh: 0x6a9bcb, foul: { pole: 1.2, mid: 4, base: 10 }, outside: 0x6e6a66,
      fans: ['#b3262e', '#8e1f27', '#eeeae4', '#23304a', '#3a3d46', '#c9c4b8']
    },
    yankee: {
      grass: 0x4c8a3c, dirt: 0xc79f73, wall: 0x1b2a48, sun: [240, 56], skyLow: 0xd5e2ee, skyHigh: 0x6f9fd2,
      foul: { pole: 2, mid: 8, base: 15 }, fans: ['#1f2c4c', '#2b3a5e', '#e9ebee', '#c8ced8', '#5b6679', '#8d2a33'], outside: 0x807d78
    },
    dodger: {
      grass: 0x5a9440, dirt: 0xd3a074, track: 0xb56a48, wall: 0x3cbcd4, sun: [250, 55], skyLow: 0xcfdce6, skyHigh: 0x6ea6d6, clouds: 0.25,
      foul: { pole: 4, mid: 10, base: 16 }, fans: ['#f4f4f2', '#dfe6ee', '#2f63ad', '#4d86cf', '#e6d7b8', '#a33a3a', '#3c4250'], outside: 0x8b8878
    },
    oracle: {
      grass: 0x44793a, dirt: 0xb98463, wall: 0x1f3f33, sun: [250, 48], skyLow: 0xa9c4dc, skyHigh: 0x3f78b5, clouds: 0,
      foul: { pole: 1.5, mid: 6, base: 12 }, fans: ['#23262c', '#3b3f48', '#e8762c', '#d9d9d6', '#6c727c', '#8b5a3c'], outside: 0x77756f
    },
    coors: {
      grass: 0x4d8a3c, dirt: 0xb4704a, wall: 0x1c4a34, sun: [255, 42], skyLow: 0xd8dbe0, skyHigh: 0x5b8fca, clouds: 0.9,
      foul: { pole: 3, mid: 9, base: 15 }, fans: ['#5b3a86', '#7a55a8', '#eceaf0', '#2a2c33', '#9aa0aa', '#c4b8a0'], outside: 0x8a867a
    }
  };
  const look = (id) => Object.assign({}, BASE, LOOK[id]);

  // ---------- Screens ----------
  const lineScore = (bg, fg, names) => (x, W, H) => {
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const cw = W / 14, ch = H / 3;
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `bold ${ch * 0.6}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
    for (let i = 1; i <= 9; i++) x.fillText(String(i), (i + 2.5) * cw, ch * 0.55);
    x.fillText('R', 12.9 * cw, ch * 0.55);
    [[names[0], '010020000', '3'], [names[1], '00130010', '5']].forEach(([n, s, t], r) => {
      const y = ch * (1.5 + r);
      x.fillText(n, 1.6 * cw, y, cw * 2.8);
      [...s].forEach((c, i) => x.fillText(c, (i + 3.5) * cw, y));
      x.fillText(t, 12.9 * cw, y);
    });
    x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = Math.max(1, H / 160);
    for (let r = 1; r < 3; r++) { x.beginPath(); x.moveTo(0, r * ch); x.lineTo(W, r * ch); x.stroke(); }
  };
  const lineup = (bg, fg) => (x, W, H) => {
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `bold ${H * 0.075}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
    const pos = ['中', '二', '左', '一', '右', '三', '指', '捕', '遊'];
    for (let r = 0; r < 9; r++) { x.fillText(String(r + 1), W * 0.18, H * (r + 0.7) / 9.4); x.fillText(pos[r], W * 0.45, H * (r + 0.7) / 9.4); x.fillText(`.${240 + (r * 37) % 80}`, W * 0.75, H * (r + 0.7) / 9.4); }
  };
  const video = (text, c0, c1) => (x, W, H) => {
    const g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, c0); g.addColorStop(1, c1);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `bold ${Math.min(H * 0.42, W / text.length * 1.3)}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
    x.fillText(text, W / 2, H / 2, W * 0.9);
  };
  const clock = (x, W, H) => {
    x.fillStyle = '#f6f4ec'; x.beginPath(); x.arc(W / 2, H / 2, W * 0.48, 0, 7); x.fill();
    x.strokeStyle = '#1b1d20'; x.lineWidth = W * 0.035;
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; x.beginPath(); x.moveTo(W / 2 + Math.cos(a) * W * 0.38, H / 2 + Math.sin(a) * W * 0.38); x.lineTo(W / 2 + Math.cos(a) * W * 0.45, H / 2 + Math.sin(a) * W * 0.45); x.stroke(); }
    x.lineWidth = W * 0.05; x.beginPath(); x.moveTo(W / 2, H * 0.24); x.lineTo(W / 2, H / 2); x.lineTo(W * 0.7, H * 0.62); x.stroke();
  };
  const WORDS = ['全壘打', 'BASEBALL', '安打', 'HOME RUN', '加油', 'PLAY BALL', '好球', 'STRIKE', '接殺', 'SAFE'];

  function build(kit, park, L) {
    const K = kit, T = K.T, { mat, glow, range, loft, lerp } = K;
    const out = { roof: null, rimY: 0 };
    const decks = [];
    const ALL = [-45, 315];
    const deck = (o) => { const t = K.tier(o); decks.push(Object.assign({ a: o.a, d0: o.d === undefined ? 0.6 : o.d, floor: o.floor, slope: (o.rise || 0.42) / (o.run || 0.85) }, t)); return t; };
    const wallTop = (p) => p.h;
    const strip = (a, d, y0, y1, m, o) => loft(range(a[0], a[1]), (p) => [[d, typeof y0 === 'function' ? y0(p) : y0], [d, typeof y1 === 'function' ? y1(p) : y1]], m, o);
    const slab = (a, d0, d1, y, t, m) => loft(range(a[0], a[1]), () => [[d0, y], [d1, y], [d1, y - t], [d0, y - t], [d0, y]], m);
    // Walkway behind the lower deck, closed by a dark back wall, so there is no gap under the deck above
    const concourse = (a, d0, d1, y0, y1) => { slab(a, d0, d1, y0, 0.5, mat(0x7d8080)); strip(a, d1, 0, y1, mat(0x4a5054)); };
    const signs = (a, d, y0, y1, colors, words, tile) => strip(a, d, y0, y1, glow(0xffffff, { map: K.signTex(words || WORDS, colors) }), { tile: tile || 70, cast: false });
    // Row of windows (press box, suites)
    const glass = (a, d, y0, y1, frame) => strip(a, d, y0, y1, mat(0xffffff, {
      map: K.canvasTex(256, 64, (x) => {
        x.fillStyle = frame || '#c9ced2'; x.fillRect(0, 0, 256, 64);
        for (let i = 0; i < 4; i++) { const g = x.createLinearGradient(0, 8, 0, 56); g.addColorStop(0, '#2b3a48'); g.addColorStop(1, '#5c7387'); x.fillStyle = g; x.fillRect(i * 64 + 4, 9, 56, 46); }
      }, true)
    }), { tile: 12 });
    // Screen with frame and posts, its lower edge at y
    const board = (a, back, y, w, h, draw, o) => {
      const r = K.wallR(Math.max(-45, Math.min(45, a))) + back, opt = o || {};
      K.block(a, r + 0.9, y + h / 2, w + 1.4, h + 1.4, 1.4, opt.frame || 0x20262b);
      const m = K.panel(a, r, y + h / 2, w, h, draw);
      if (opt.posts !== false) for (const s of [-0.34, 0.34]) K.block(a + s * w / r / K.DEG, r + 1.4, y / 2, 1, y, 1, opt.post || 0x4a545c);
      return m;
    };
    const eye = (a0, a1, d, h, color) => { // batter's eye: dark wall behind the pitcher
      strip([a0, a1], d, 0, h, mat(color || 0x16211c));
      loft(range(a0, a1), () => [[0.4, 0.2], [d, h * 0.25]], mat(color || 0x16211c));
    };
    const flags = (list, r, y, h) => {
      const seg = [], tone = [0xc0392b, 0xf4f4f0, 0x2456a4, 0xe8b730];
      list.forEach((a, i) => {
        const [x, z] = K.polar(a, r); seg.push([[x, y, z], [x, y + h, z]]);
        const f = K.place(new T.Mesh(new T.PlaneGeometry(2.6, 1.6, 6, 1), glow(tone[i % 4])), a, r, y + h - 0.9); f.translateX(1.3);
        const q = f.geometry.attributes.position; for (let k = 0; k < q.count; k++) q.setZ(k, Math.sin(q.getX(k) * 2.4) * 0.22);
      });
      K.beams(seg, 0.07, 0xd9dcdf);
    };
    const palm = (a, r, h) => {
      const [x, z] = K.polar(a, r);
      K.beams([[[x, 0, z], [x + 0.4, h, z]]], 0.28, 0x7d674c, { sides: 7 });
      const leaves = [];
      for (let k = 0; k < 13; k++) {
        const t = k * 2.4, len = 2.6 + (k % 3) * 0.4, rise = k % 2 ? 0.7 : -0.1, c = Math.cos(t), s = Math.sin(t);
        leaves.push([[x + 0.4, h, z], [x + 0.4 + c * len * 0.6, h + rise, z + s * len * 0.6]], [[x + 0.4 + c * len * 0.6, h + rise, z + s * len * 0.6], [x + 0.4 + c * len, h + rise - 1.3, z + s * len]]);
      }
      K.beams(leaves, 0.2, 0x4c7a3a, { sides: 3 });
    };
    // Warning track all the way round, and the low padded wall in foul territory
    const outfieldTrack = (p) => [[p.a > 46 && p.a < 314 ? -(L.trackFoul || 4) : -4.5, 0.004], [0, 0.004]];
    loft(range(-45, 315), outfieldTrack, mat(L.track || L.dirt), { cast: false });
    loft(range(45.001, 314.999), (p) => [[0, 0], [0, p.h], [0.35, p.h], [0.35, 0]], mat(L.side || L.wall));

    const PARK = {
      standard() {
        deck({ a: ALL, y: wallTop, rows: 16, seat: 0x2f7a57, crowd: 0.5 });
        board(0, 20, 13, 30, 9, lineScore('#10231b', '#f5e6b0', ['客隊', '主隊']));
        for (const a of [-32, 32, 118, 242]) K.lightTower({ a, r: a > 90 ? 62 : 138, h: 32, bank: [9, 5] });
        K.trees(Array.from({ length: 90 }, (_, i) => { const [x, z] = K.polar(-70 + i * 1.57, 160 + (i * 17) % 30); return [x, z, 8 + (i * 7) % 6]; }));
      },

      taipeidome() {
        // Lower bowl, black suite band, upper deck round the infield, high plain wall beyond the outfield, truss roof
        const gray = 0xb9bbb9;
        const rimAt = (p, d) => 50 + 13 * (K.at(p, d)[0] - 48) / 100; // the roof ring rises towards centre field
        deck({ a: [45, 315], y: wallTop, rows: 21, rise: 0.44, seat: gray, crowd: 0.8, concrete: 0x5d5e60, front: 0x8b8c89 });
        deck({ a: [-45, 45], y: wallTop, rows: 21, rise: 0.44, seat: 0xd2d4d3, crowd: 0.12, concrete: 0x77787a, front: 0x8b8c89 });
        eye(-6.5, 6.5, 14, 12.5, 0x141516);
        slab(ALL, 15, 23, 14.5, 0.8, mat(0x84857f));
        glass(ALL, 20.4, 10.8, 13.7, '#33363a');
        deck({ a: [58, 302], d: 15.5, y: 16.2, rows: 20, rise: 0.62, run: 0.82, seat: 0xd2d4d3, crowd: 0.25, floor: 14, concrete: 0x77787a, front: 0x90918c });
        // Outfield: a small raised section, then the panelled wall that leans back up to the roof
        deck({ a: [302, 418], d: 15.5, y: 15.4, rows: 5, rise: 0.5, seat: gray, crowd: 0.2, floor: 14, concrete: 0x9b9c98 });
        const seams = K.canvasTex(256, 256, (x) => { x.fillStyle = '#f0f0ec'; x.fillRect(0, 0, 256, 256); x.strokeStyle = 'rgba(0,0,0,0.16)'; x.lineWidth = 2; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, 256); x.moveTo(0, i * 64); x.lineTo(256, i * 64); x.stroke(); } }, true);
        loft(range(296, 424), (p) => { const y = rimAt(p, 34); return [[20.5, 17.5], [25, 28], [30, lerp(28, y, 0.6)], [34, y]]; }, mat(0xa7a69f, { map: seams }), { tile: 24, cast: false });
        loft(range(62, 298), (p) => [[32, 28.5], [34.5, rimAt(p, 34)]], mat(0x8f908b), { cast: false });
        board(0, 22.5, 32, 41, 18.5, video('大巨蛋', '#0f6a86', '#35c4c9'), { posts: false, frame: 0x111315 });
        board(0, 21, 26, 41, 5.4, lineScore('#0a1a3a', '#9fd0ff', ['客隊', '主隊']), { posts: false, frame: 0x111315 });
        for (const a of [-43, 43]) board(a, 3.5, 7.5, 9, 6, video('全壘打', '#0e4f79', '#2fa6b8'), { frame: 0x15181b });
        const roof = K.dome({ d: 36, rim: 50, crown: 78, tilt: 13, grid: 9.5, member: 0.24, hang: 0.4, gap: 0.8, color: 0x9ea2a3, skin: new T.MeshBasicMaterial({ color: 0x232425, side: T.DoubleSide }) });
        // Lamps on the ring at the foot of the roof
        const lamps = K.posts(range(-45, 315), 32, 5);
        const lm = new T.InstancedMesh(new T.BoxGeometry(2.4, 0.8, 0.8), glow(0xffffff), lamps.length), m4 = new T.Matrix4();
        lamps.forEach((p, i) => { const [x, z] = K.at(p, 32); m4.makeRotationY(-Math.atan2(p.nz, p.nx) - Math.PI / 2); m4.setPosition(x, rimAt(p, 32) - 1, z); lm.setMatrixAt(i, m4); });
        lm.frustumCulled = false; K.add(lm, false, false);
        out.roof = roof.H; out.rimY = 30;
      },

      tokyodome() {
        // Two decks of blue seats full of orange, a belt of signs, white fabric roof held by cables
        deck({ a: [-45, 45], y: wallTop, rows: 24, rise: 0.42, seat: 0x2b5ea8, crowd: 0.92, concrete: 0x6d6f74 });
        deck({ a: [45, 315], y: wallTop, rows: 40, rise: 0.25, seat: 0x2b5ea8, crowd: 0.88, concrete: 0x6d6f74 });
        eye(-8, 8, 20, 15, 0x123a2a);
        slab([52, 308], 24, 35, 16.8, 0.6, mat(0xb9b6ac));
        deck({ a: [52, 308], d: 24, y: 17.6, rows: 17, rise: 0.56, run: 0.82, seat: 0x2b5ea8, crowd: 0.85, floor: 14, concrete: 0x6d6f74, front: 0xe9e6dc });
        const ads = [['#f4f2ec', '#c0272d'], ['#c0272d', '#ffffff'], ['#1c4f9c', '#ffffff'], ['#f4f2ec', '#1c4f9c'], ['#0f6b4f', '#ffffff'], ['#f3c63a', '#23252b']];
        loft(range(305, 415), () => [[22, 12], [22.1, 23], [38, 29.5]], mat(0xcfcbbf), { cast: false });
        signs([308, 412], 21.9, 15.5, 22.5, ads, null, 90);
        signs([52, 308], 23.8, 16.6, 18.1, [['#e9e6dc', '#1c4f9c'], ['#e9e6dc', '#c0272d']], null, 80);
        loft(range(-45, 315), () => [[38.6, 26], [38.8, 29.5]], mat(0xcfcbbf), { cast: false });
        loft(range(-45, 45), () => [[-0.06, 1.0], [-0.06, 2.4]], glow(0xffffff, { map: K.signTex(WORDS, [['#17452f', '#e9ece4']]) }), { tile: 85, cast: false });
        board(0, 20, 17, 20, 9, lineScore('#0c0f14', '#ffd98a', ['客隊', '主隊']), { posts: false });
        board(-9.5, 20, 17, 12, 9, lineup('#0c0f14', '#ffd98a'), { posts: false });
        board(10, 20, 17, 14, 9, video('HOME RUN', '#d85a12', '#f7a03a'), { posts: false });
        const cloth = K.canvasTex(256, 256, (x) => { x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const q = x.createRadialGradient(i * 64 + 32, j * 64 + 32, 4, i * 64 + 32, j * 64 + 32, 46); q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(1, 'rgba(120,105,80,0.22)'); x.fillStyle = q; x.fillRect(i * 64, j * 64, 64, 64); } }, true);
        const roof = K.dome({ d: 39, rim: 29.5, crown: 60, power: 2.3, grid: 8.5, member: 0.13, hang: 0.25, gap: 0.3, color: 0xa79d88, skin: new T.MeshBasicMaterial({ color: 0xe9e0cd, map: cloth, side: T.DoubleSide }) });
        const lamps = K.posts(range(-45, 315), 37, 3.4);
        const lm = new T.InstancedMesh(new T.BoxGeometry(2.2, 1.1, 0.7), glow(0xffffff), lamps.length), m4 = new T.Matrix4();
        lamps.forEach((p, i) => { const [x, z] = K.at(p, 37); m4.makeRotationY(-Math.atan2(p.nz, p.nx) - Math.PI / 2); m4.setPosition(x, 29.2, z); lm.setMatrixAt(i, m4); });
        lm.frustumCulled = false; K.add(lm, false, false);
        out.roof = roof.H; out.rimY = 24;
      },

      koshien() {
        const green = 0x2f6b4c;
        deck({ a: [322, 398], y: wallTop, rows: 30, rise: 0.4, seat: green, crowd: 0.72, concrete: 0x64766c, back: 0x5b6a5f });
        deck({ a: [38, 118], y: wallTop, rows: 42, rise: 0.5, seat: green, crowd: 0.9, concrete: 0x64766c, back: 0x5b6a5f });
        deck({ a: [242, 322], y: wallTop, rows: 42, rise: 0.5, seat: green, crowd: 0.9, concrete: 0x64766c, back: 0x5b6a5f });
        deck({ a: [118, 242], y: wallTop, rows: 46, rise: 0.27, seat: green, crowd: 0.7, concrete: 0x64766c, back: 0x5b6a5f });
        // The "silver umbrella" over the infield seats
        K.canopy({ a: [116, 244], d0: 13, y0: 21, d1: 42, y1: 25, thick: 0.6, color: 0xc9d1d6, posts: { d: 33, y: 15, every: 11, color: 0x8b959b } });
        const ads = [['#f3f4ef', '#1f4aa0'], ['#f3f4ef', '#c4262e'], ['#c4262e', '#ffffff'], ['#1f4aa0', '#ffffff'], ['#f3f4ef', '#1d6b46']];
        signs([322, 352], 26, 15.6, 17.8, ads, null, 60); signs([8, 38], 26, 15.6, 17.8, ads, null, 60);
        loft(range(-45, 45), () => [[-0.05, 1.0], [-0.05, 2.1]], glow(0xffffff, { map: K.signTex(['全壘打', 'BASEBALL', '加油', 'PLAY BALL'], [['#1c4a34', '#d9dfce']]) }), { tile: 95, cast: false });
        // Black-green scoreboard with its clock tower, standing in a gap of the bleachers
        const r = K.wallR(0);
        K.block(0, r + 13, 7.5, 27, 15, 26, 0x1d3a2d);
        K.block(0, r + 14, 19, 40, 12, 8, 0x17251f);
        K.block(0, r + 13.5, 24.5, 7.5, 9, 7, 0x17251f);
        K.block(0, r + 13.5, 29.8, 5, 1.6, 5, 0x1d2e26);
        K.panel(-6.6, r + 9.9, 19, 14.5, 10, lineup('#0d1512', '#f3f3ea'));
        K.panel(6.6, r + 9.9, 19, 14.5, 10, video('甲子園', '#7a2030', '#d06a4a'));
        K.panel(0, r + 9.9, 19, 7.4, 10, lineup('#0d1512', '#f3f3ea'));
        K.panel(0, r + 9.9, 26, 4.2, 4.2, clock);
        K.panel(0, r + 9.8, 11.4, 25, 3.6, lineScore('#0d1512', '#f3f3ea', ['先攻', '後攻']));
        flags([-3, -1.5, 0, 1.5, 3], r + 15, 25, 11);
        for (const a of [-19, 19]) K.lightTower({ a, r: K.wallR(a) + 27, h: 34, w: 9, bank: [15, 11], color: 0xaab2b6, thick: 0.2 });
        for (const a of [74, 286]) K.lightTower({ a, r: 96, h: 32, w: 7, bank: [13, 9], color: 0xaab2b6, thick: 0.18 });
        for (const a of [128, 232]) K.lightTower({ a, r: 66, h: 34, w: 7, bank: [13, 9], color: 0xaab2b6, thick: 0.18 });
        K.city({ a: [-70, 70], r: [210, 330], h: [8, 38], n: 60, tones: [0xc9c4b8, 0xa8a59c, 0xd8d3c6, 0x9aa3ab] });
      },

      jingu() {
        const blue = 0x2f6aa3;
        deck({ a: [-45, 45], y: wallTop, rows: 22, rise: 0.36, seat: 0x3a7a66, crowd: 0.7, concrete: 0x6d7580 });
        const t = deck({ a: [45, 315], y: wallTop, rows: 38, rise: 0.4, seat: blue, crowd: 0.7, concrete: 0x6d7580, back: 0xc7b79c });
        eye(-6, 6, 12, 11, 0x17382c);
        K.canopy({ a: [140, 220], d0: 21, y0: 23, d1: 36, y1: 25, color: 0xd9d6cc, posts: { d: 33, y: 16, every: 12 } });
        glass([150, 210], 31, 17, 20.5);
        const r = K.wallR(0);
        K.block(0, r + 25, 9, 40, 18, 5, 0xb9ad96);
        board(0, 21, 14, 36, 11, lineScore('#0e1311', '#f1efdf', ['客隊', '主隊']), { posts: false, frame: 0x2b3a34 });
        K.panel(0, r + 21, 27.4, 3, 3, clock);
        // Arcade along the outside
        for (const p of K.posts(range(60, 300), t.d + 0.5, 6)) { const [x, z] = K.at(p, t.d + 0.6); K.beams([[[x, 0, z], [x, 13, z]]], 0.6, 0xc7b79c, { sides: 6 }); }
        for (const a of [-24, 24]) K.lightTower({ a, r: K.wallR(a) + 23, h: 27, w: 4, bank: [12, 7] });
        for (const a of [80, 280, 130, 230]) K.lightTower({ a, r: a === 80 || a === 280 ? 84 : 62, h: 32, w: 4, bank: [12, 7] });
        K.trees(Array.from({ length: 150 }, (_, i) => { const [x, z] = K.polar(-80 + i * 1.07, 150 + (i * 29) % 34); return [x, z, 15 + (i * 7) % 8]; }), { color: 0x3f6d3a });
        K.city({ a: [-65, 65], r: [230, 420], h: [18, 78], n: 56, w: [16, 30], tones: [0xb7bfc7, 0x8f9aa6, 0xd0d4d6, 0x7f8b99, 0xc4b9a8] });
      },

      chengcing() {
        const L1 = [0x2f6fb0, 0xd8a12d, 0xc7532f];
        deck({ a: [-45, 45], y: wallTop, rows: 18, rise: 0.38, seat: L1[0], crowd: 0.45, concrete: 0xb3b0a6 });
        deck({ a: [45, 315], y: wallTop, rows: 18, rise: 0.4, seat: L1[1], crowd: 0.55, concrete: 0xb3b0a6 });
        deck({ a: [60, 300], d: 14, y: 13, rows: 22, rise: 0.56, run: 0.82, seat: L1[0], crowd: 0.45, floor: 11, concrete: 0xb3b0a6 });
        concourse([60, 300], 15.6, 25, 9.2, 19.5);
        K.canopy({ a: [125, 235], d0: 18, y0: 30, d1: 38, y1: 32, color: 0xe4e7e6, posts: { d: 31, y: 24, every: 12 } });
        eye(-7, 7, 10, 9.5);
        board(0, 18, 12, 32, 12, lineScore('#0e1311', '#f1efdf', ['客隊', '主隊']));
        for (const a of [-30, 30]) K.lightTower({ a, r: K.wallR(a) + 20, h: 34, bank: [11, 7] });
        for (const a of [100, 260]) K.lightTower({ a, r: 78, h: 36, bank: [11, 7] });
        K.trees(Array.from({ length: 170 }, (_, i) => { const [x, z] = K.polar(-90 + i * 1.06, 155 + (i * 31) % 45); return [x, z, 8 + (i * 7) % 8]; }));
        K.hills({ a: [-100, 100], r: [260, 520], h: 34, color: 0x47703d, far: 0x6d8a72, seed: 1 });
      },

      taichung() {
        deck({ a: [-45, 45], y: wallTop, rows: 16, rise: 0.38, seat: 0x2f7a57, crowd: 0.45, concrete: 0xb3b0a6 });
        deck({ a: [45, 315], y: wallTop, rows: 17, rise: 0.4, seat: 0xc7532f, crowd: 0.55, concrete: 0xb3b0a6 });
        deck({ a: [72, 288], d: 13.5, y: 12, rows: 18, rise: 0.55, run: 0.82, seat: 0xc7532f, crowd: 0.45, floor: 10, concrete: 0xb3b0a6 });
        concourse([72, 288], 14.8, 23, 8.8, 17.5);
        // White tube trusses under the curved roof
        const roofY = (p, d) => { const c = Math.cos((p.a - 180) * K.DEG * 1.2), u = (d - 10) / 26; return lerp(26 + 6 * c, 25 + 3 * c, u) + 3 * Math.sin(Math.PI * u) - 0.8; };
        const ribs = [];
        for (const p of K.posts(range(105, 255), 23, 7)) for (let i = 0; i < 6; i++) {
          const v = (d, dy) => { const [x, z] = K.at(p, d); return [x, roofY(p, d) + dy, z]; }, d = 10 + i * 26 / 6, e = d + 26 / 6;
          ribs.push([v(d, i ? -2 : 0), v(e, i < 5 ? -2 : 0)], [v(d, 0), v((d + e) / 2, -2)], [v((d + e) / 2, -2), v(e, 0)]);
        }
        K.beams(ribs, 0.14, 0xf4f6f6);
        K.canopy({ a: [105, 255], d0: 10, y0: (p) => 26 + 6 * Math.cos((p.a - 180) * K.DEG * 1.2), d1: 36, y1: (p) => 25 + 3 * Math.cos((p.a - 180) * K.DEG * 1.2), bulge: 3, color: 0xf1f3f3, posts: { d: 30, y: 22, every: 14 } });
        eye(-7, 7, 10, 9.5);
        board(0, 17, 11, 32, 12, lineScore('#0e1311', '#f1efdf', ['客隊', '主隊']));
        for (const a of [-30, 30]) K.lightTower({ a, r: K.wallR(a) + 20, h: 34, bank: [11, 7] });
        for (const a of [92, 268]) K.lightTower({ a, r: 84, h: 36, bank: [11, 7] });
        K.city({ a: [-75, 75], r: [220, 380], h: [15, 70], n: 44, tones: [0xc9c4b8, 0xb3b7ba, 0xd6cfc2, 0x9aa3ab] });
      },

      fenway() {
        const green = 0x2f5c49, dark = 0x23463a;
        // The Green Monster: hand-operated scoreboard at its foot, seats and signs on top
        const mon = range(-44.6, -8.4);
        const wallTex = K.canvasTex(1024, 256, (x) => {
          x.fillStyle = '#4d8371'; x.fillRect(0, 0, 1024, 256);
          x.strokeStyle = 'rgba(0,0,0,0.18)'; x.lineWidth = 1.5;
          for (let i = 0; i <= 26; i++) { x.beginPath(); x.moveTo(i * 40, 0); x.lineTo(i * 40, 256); x.stroke(); }
          for (let i = 1; i < 6; i++) { x.beginPath(); x.moveTo(0, i * 43); x.lineTo(1024, i * 43); x.stroke(); }
          x.fillStyle = '#e8ebe2'; x.textAlign = 'center'; x.font = 'bold 34px sans-serif';
          x.strokeStyle = '#e8ebe2'; x.lineWidth = 4;
          x.strokeRect(400, 60, 190, 52); x.fillText('BASEBALL', 495, 98);
          x.beginPath(); x.arc(770, 84, 32, 0, 7); x.stroke(); x.fillText('9', 770, 96);
          x.save(); x.translate(240, 86); x.rotate(Math.PI / 4); x.strokeRect(-26, -26, 52, 52); x.restore();
        });
        const m = loft(mon, (p) => [[-0.05, 0], [-0.05, p.h]], mat(0xffffff, { map: wallTex }), { tile: 78 });
        const uv = m.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, Math.min(0.999, uv.getX(i)));
        const board37 = (x, W, H) => {
          x.fillStyle = '#3f7061'; x.fillRect(0, 0, W, H);
          x.strokeStyle = '#e8ebe2'; x.lineWidth = 3; x.strokeRect(4, 4, W - 8, H - 8);
          x.fillStyle = '#f1f0e4'; x.textAlign = 'center'; x.font = `bold ${H * 0.2}px sans-serif`;
          for (let i = 1; i <= 10; i++) x.fillText(i > 9 ? 'R' : String(i), W * (0.24 + i * 0.066), H * 0.26);
          ['VISITOR', 'BOSTON'].forEach((t, r) => {
            const y = H * (0.42 + r * 0.27);
            x.fillStyle = '#f1f0e4'; x.fillText(t, W * 0.15, y + H * 0.17);
            for (let i = 1; i <= 10; i++) { x.fillStyle = '#1c3a2d'; x.fillRect(W * (0.215 + i * 0.066), y, W * 0.05, H * 0.21); x.fillStyle = '#f4e9a6'; x.fillText(String([0, 1, 0, 0, 2, 0, 3, 0, 1, 4][(i + r * 3) % 10]), W * (0.24 + i * 0.066), y + H * 0.17); }
          });
        };
        loft(range(-37, -17), () => [[-0.12, 1], [-0.12, 5.6]], glow(0xffffff, { map: K.canvasTex(1536, 220, board37) }), { tile: 38.4, cast: false });
        strip([-44.6, -8.4], -0.1, 11.1, 11.4, glow(0xe5e5da), { cast: false });
        deck({ a: [-44.5, -8.4], d: 0.8, y: 11.2, rows: 4, rise: 0.75, run: 1, seat: green, crowd: 0.45, floor: 10, concrete: dark, front: dark });
        loft(mon, () => [[5, 0], [5, 13]], mat(dark));
        for (const [a, c, t] of [[-40, '#1b4a86', 'BOSTON'], [-26, '#f3f3ec', 'BASEBALL'], [-15, '#1d6b46', 'FENWAY']]) board(a, 9, 15.5, 13, 4, (x, W, H) => { x.fillStyle = c; x.fillRect(0, 0, W, H); x.fillStyle = c === '#f3f3ec' ? '#b3262e' : '#fff'; x.font = `bold ${H * 0.55}px sans-serif`; x.textAlign = 'center'; x.fillText(t, W / 2, H * 0.7); }, { frame: dark, post: dark });
        // Centre and right field: bleachers, green tarpaulin over the batter's eye, two video boards
        deck({ a: [-8.3, 9], y: wallTop, rows: 30, rise: 0.36, seat: 0x35503f, crowd: 0.15, concrete: 0x57675d, front: 0x33684f, back: dark });
        deck({ a: [9, 43], y: wallTop, rows: 34, rise: 0.38, seat: green, crowd: 0.7, concrete: 0x6e7a72, front: 0x33684f, back: dark });
        board(4, 32, 13, 30, 11, video('RED SOX', '#0f1c33', '#a3202c'), { frame: dark, post: dark });
        board(21, 36, 15, 24, 9, lineScore('#0f1512', '#f1efdf', ['客隊', '主隊']), { frame: dark, post: dark });
        // Old grandstand: red boxes in front, wooden seats under the green roof, posts in between
        deck({ a: [43, 317], y: wallTop, rows: 22, rise: 0.3, seat: 0xb02a30, crowd: 0.45, concrete: 0x6c6462, front: 0x33684f });
        deck({ a: [50, 312], d: 19.6, y: 8.2, rows: 17, rise: 0.4, seat: 0x33597f, crowd: 0.65, concrete: 0x5c6663, front: 0x33684f, back: 0x7a4433 });
        K.canopy({ a: [50, 312], d0: 20.5, y0: 16.4, d1: 36, y1: 17.6, thick: 0.9, color: dark, posts: { d: 23, y: 9, every: 8, r: 0.18, color: dark } });
        deck({ a: [70, 292], d: 22, y: 18.4, rows: 9, rise: 0.55, seat: 0x35503f, crowd: 0.7, floor: 17.4, concrete: 0x5c6663, front: dark });
        glass([152, 208], 29.5, 23.8, 28.5, '#2f5c49');
        K.canopy({ a: [150, 210], d0: 26, y0: 29, d1: 36, y1: 29.4, color: dark });
        // Lights behind the Monster, the neon triangle and Boston's brick blocks
        for (const a of [-37.5, -19]) K.lightTower({ a, r: K.wallR(a) + 7, h: 31, w: 3, bank: [12, 5], color: 0xe6e9ea, cols: 13 });
        for (const a of [27, 96, 264, 140, 220]) K.lightTower({ a, r: a === 27 ? 138 : a === 140 || a === 220 ? 56 : 66, h: 32, w: 3, bank: [12, 5], color: 0xe6e9ea, cols: 13 });
        const sr = 215, sa = -26.5;
        K.city({ a: [-75, 60], r: [150, 330], h: [14, 36], n: 86, w: [14, 30], tones: [0x9a5a45, 0x8a4a3a, 0xb58a68, 0xa39a8e, 0x74503f] });
        K.block(sa, sr, 20, 16, 40, 12, 0x8a6f5c);
        K.block(sa, sr - 5, 51, 18, 20, 1.4, 0xf2f2ec);
        K.place(new T.Mesh(new T.CircleGeometry(8.2, 3, Math.PI / 2), glow(0xd23a2a)), sa, sr - 5.9, 50.4);
        K.place(new T.Mesh(new T.CircleGeometry(4.4, 3, Math.PI / 2), glow(0xe8622a)), sa, sr - 6, 50);
        K.trees(Array.from({ length: 40 }, (_, i) => { const [x, z] = K.polar(-50 + i * 2.6, 146 + (i * 13) % 12); return [x, z, 9 + (i * 5) % 5]; }));
      },

      yankee() {
        const navy = 0x23365f, stone = 0xd4cdbd;
        deck({ a: [47, 313], y: wallTop, rows: 30, rise: 0.36, seat: navy, crowd: 0.9, concrete: 0x434b5e, front: 0x1b2a48 });
        glass([50, 310], 24.5, 12.8, 16, '#d4cdbd');
        deck({ a: [47, 313], d: 20, y: 17, rows: 10, rise: 0.5, seat: navy, crowd: 0.9, floor: 15.6, concrete: 0x434b5e, front: 0x22304f });
        deck({ a: [47, 313], d: 22, y: 23.4, rows: 25, rise: 0.66, run: 0.8, seat: navy, crowd: 0.9, floor: 21, concrete: 0x434b5e, front: 0xe4e2da, back: stone });
        deck({ a: [-45, -8], y: wallTop, rows: 22, rise: 0.4, seat: 0x4a5a78, crowd: 0.85, concrete: 0x5d6675, back: stone });
        deck({ a: [8, 45], y: wallTop, rows: 22, rise: 0.4, seat: 0x4a5a78, crowd: 0.85, concrete: 0x5d6675, back: stone });
        eye(-8, 8, 9, 7.5, 0x10151f);
        K.block(0, K.wallR(0) + 14, 5.5, 32, 11, 9, 0x1c2437);
        glass([-6.5, 6.5], 9.4, 7.7, 10.6, '#39455f');
        board(0, 24, 14.5, 30, 14, video('NEW YORK', '#12203f', '#4b6fae'), { post: 0xc9c6bd });
        const ads = [['#c0272d', '#ffffff'], ['#1f5fae', '#ffffff'], ['#f08a24', '#ffffff'], ['#1a2a55', '#ffffff'], ['#f4f4f0', '#1a2a55']];
        for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { const [bg, fg] = ads[(i + (s > 0 ? 2 : 0)) % 5]; board(s * (10.2 + i * 5.1), 24, 14.5, 11, 7.5, (x, W, H) => { x.fillStyle = bg; x.fillRect(0, 0, W, H); x.fillStyle = fg; x.font = `bold ${H * 0.34}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(WORDS[(i * 3 + (s > 0 ? 1 : 0)) % 10], W / 2, H / 2, W * 0.86); }, { post: 0xc9c6bd }); }
        // The white frieze on the roof edge
        const lace = K.canvasTex(256, 128, (x) => {
          x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 128);
          x.globalCompositeOperation = 'destination-out';
          x.beginPath(); x.arc(128, 128, 88, Math.PI, 0); x.fill();
          for (const cx of [20, 236]) { x.beginPath(); x.arc(cx, 48, 12, 0, 7); x.fill(); }
          for (let i = 0; i < 7; i++) { x.beginPath(); x.arc(44 + i * 28, 20, 7, 0, 7); x.fill(); }
          x.globalCompositeOperation = 'source-over';
        }, true);
        const fr = 34;
        strip([47, 313], fr, 41.5, 46.5, glow(0xf6f7f8, { map: lace, alphaTest: 0.5 }), { tile: 7 });
        K.canopy({ a: [47, 313], d0: fr, y0: 47, d1: 45, y1: 47.6, thick: 0.6, color: 0xe9ebec, posts: { d: 41, y: 38, every: 10, color: 0xdfe2e4 } });
        const poles = K.posts(range(47, 313), 41, 9).map((p) => K.at(p, 41));
        K.beams(poles.map(([x, z]) => [[x, 47, z], [x, 53, z]]), 0.07, 0xd9dcdf);
        const flagGeo = new T.PlaneGeometry(2.4, 1.4), tone = [0xc0392b, 0xf4f4f0, 0x2456a4, 0xe8b730, 0x2f7a57], fm = new T.InstancedMesh(flagGeo, glow(0xffffff), poles.length), q4 = new T.Matrix4();
        poles.forEach(([x, z], i) => { q4.makeRotationY(0.6 + (i % 3) * 0.15); q4.setPosition(x + 1, 52.2, z - 0.7); fm.setMatrixAt(i, q4); fm.setColorAt(i, new T.Color(tone[i % 5])); });
        fm.frustumCulled = false; K.add(fm, false, false);
        for (const a of [60, 100, 140, 220, 260, 300]) { const p = K.pointAt(a), [x, z] = K.at(p, 40); K.lightTower({ a, r: Math.hypot(x, z), h: 47.5, base: 47, w: 1, bank: [16, 3], color: 0xdfe2e4 }); }
        K.city({ a: [-55, 55], r: [190, 360], h: [18, 48], n: 64, w: [16, 32], tones: [0xa87a60, 0xc2a88e, 0x9c6a54, 0xcfc7ba, 0xb9b4ac] });
        for (const a of [6, 9, 12]) K.block(a, 330, 45, 17, 90, 15, 0xe3e1da);
      },

      dodger() {
        // Four pastel decks, wavy roofs over both pavilions, hexagonal boards, hills and palms
        const D = [[45.5, 314.5, 0.6, null, 24, 0.33, 0xe3b04a], [54, 306, 18, 12.2, 13, 0.5, 0xe0914f], [62, 298, 22, 20.5, 17, 0.62, 0x57aeb4], [96, 264, 28, 32.5, 12, 0.7, 0x78b4d8]];
        D.forEach(([a0, a1, d, y, rows, rise, seat], i) => deck({ a: [a0, a1], d, y: i ? y : wallTop, rows, rise, seat, crowd: [0.75, 0.75, 0.7, 0.6][i], floor: i ? y - 1.5 : undefined, concrete: 0x9c927a, front: i ? 0xd9ecef : 0x2f9fc0, back: 0xd8cdb2 }));
        glass([150, 210], 20.5, 18, 20, '#d8cdb2');
        concourse([54, 306], 20, 27, 10.4, 18); concourse([62, 298], 24, 31, 19, 28); concourse([96, 264], 33, 38, 31, 38);
        K.canopy({ a: [96, 264], d0: 32, y0: 44.5, d1: 40, y1: 45.5, color: 0xe9e4d4, posts: { d: 37, y: 38, every: 12 } });
        for (const [a, b] of [[-44, -8.5], [8.5, 44]]) {
          deck({ a: [a, b], y: wallTop, rows: 22, rise: 0.42, seat: 0xe3b04a, crowd: 0.92, concrete: 0xbfb9a8, back: 0xbfb9a8 });
          // Zig-zag roof: equally spaced folds, each half 2.4 m wide
          const pts = K.posts(range(a, b), 16, 2.6), pos = [], idx = [];
          pts.forEach((p, i) => { const up = i % 2 ? 1.5 : 0, y = p.h + 11.6; for (const [d, dy] of [[12.5, 0], [21, 0.9]]) { const [x, z] = K.at(p, d); pos.push(x, y + dy + up, z); } if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); } });
          const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
          const flat = geo.toNonIndexed(); flat.computeVertexNormals();
          K.add(new T.Mesh(flat, mat(0xdfe5e4)));
          K.beams(pts.filter((_, i) => i % 4 === 0).map((p) => { const [x, z] = K.at(p, 17.5); return [[x, p.h + 7, z], [x, p.h + 12, z]]; }), 0.14, 0x6f7a80);
        }
        eye(-8.4, 8.4, 11, 9.5, 0x1b2320);
        const hex = (a, text, c0, c1) => {
          const r = K.wallR(a) + 31, w = 27, h = 13.5, shape = (k) => { const s = new T.Shape(); s.moveTo(-w / 2 * k, 0); s.lineTo(-w * 0.4 * k, h / 2 * k); s.lineTo(w * 0.4 * k, h / 2 * k); s.lineTo(w / 2 * k, 0); s.lineTo(w * 0.4 * k, -h / 2 * k); s.lineTo(-w * 0.4 * k, -h / 2 * k); s.closePath(); return s; };
          const back = K.place(new T.Mesh(new T.ExtrudeGeometry(shape(1.09), { depth: 1.5, bevelEnabled: false }), mat(0xeef1f0)), a, r + 1.6, 22.5); back.castShadow = true;
          K.panel(a, r, 22.5, w * 0.8, h * 0.94, video(text, c0, c1));
          for (const s of [-0.28, 0.28]) K.block(a + s * w / r / K.DEG, r + 1.5, 8, 1, 16, 1, 0xd5d9d8);
        };
        hex(-19, 'LOS ANGELES', '#123a7a', '#3f86d0'); hex(19, 'DODGERS', '#0f2f66', '#2d6fc0');
        for (const a of [-20, 20]) K.lightTower({ a, r: K.wallR(a) + 42, h: 41, bank: [24, 5], kind: 'poles', poles: 5, color: 0x8f999f, cols: 22, rows: 4 });
        for (const a of [76, 284, 120, 240]) { const p = K.pointAt(a), [x, z] = K.at(p, 42); K.lightTower({ a, r: Math.hypot(x, z), h: 50, bank: [18, 5], kind: 'poles', poles: 4, color: 0x8f999f, cols: 16, rows: 4 }); }
        [-41, -36, -31, -13, -10.5, 10.5, 13, 31, 36, 41].forEach((a, i) => palm(a, K.wallR(a) + 30 + (i % 3) * 5, 16 + (i * 7) % 6));
        K.trees(Array.from({ length: 900 }, () => { const a = -66 + K.rnd() * 132, u = K.rnd(), [x, z] = K.polar(a, 196 + u * 190); return [x, z, 5 + K.rnd() * 6, 20 * Math.pow((11 + 190 * u) / 205, 1.4) - 1]; }), { color: 0x43582f });
        K.hills({ a: [-85, 85], r: [185, 390], h: 34, color: 0x7d7f50, far: 0x7f8a5a, seed: 0.4 });
        K.hills({ a: [-85, 85], r: [600, 980], h: 92, color: 0x8fa3b5, far: 0xa3b4c4, seed: 2.2, rough: 0.05 });
      },

      oracle() {
        const green = 0x26443a, brick = 0x9a5a42;
        const bricks = K.canvasTex(256, 128, (x) => { x.fillStyle = '#d8b9a6'; x.fillRect(0, 0, 256, 128); for (let j = 0; j < 16; j++) for (let i = -1; i < 9; i++) { const v = 200 + Math.round(K.rnd() * 55); x.fillStyle = `rgb(${v},${v - 6},${v - 12})`; x.fillRect(i * 30 + (j % 2) * 15 + 1, j * 8 + 1, 28, 6); } }, true);
        deck({ a: [47, 316], y: wallTop, rows: 28, rise: 0.34, seat: green, crowd: 0.7, concrete: 0x55605a, front: 0x1f3f33 });
        glass([52, 306], 23.4, 12.2, 15.6, '#2c4439');
        deck({ a: [52, 306], d: 19.5, y: 16.6, rows: 11, rise: 0.5, seat: green, crowd: 0.7, floor: 15, concrete: 0x55605a, front: 0x26443a });
        deck({ a: [56, 302], d: 23, y: 23.5, rows: 21, rise: 0.66, run: 0.8, seat: green, crowd: 0.65, floor: 21.5, concrete: 0x55605a, front: 0x26443a, back: brick });
        deck({ a: [-45, -9], y: wallTop, rows: 24, rise: 0.4, seat: 0x6d7a76, crowd: 0.55, concrete: 0x747c78, front: 0x1f3f33, back: brick });
        deck({ a: [9.5, 17.8], y: wallTop, rows: 18, rise: 0.4, seat: 0x6d7a76, crowd: 0.7, concrete: 0x747c78, back: brick });
        eye(-8.8, 9.3, 9, 9.5, 0x1c3a30);
        // Main board between two dark lattice towers, clock on top
        const r = K.wallR(0) + 17;
        K.block(0, r + 2.4, 19.5, 42, 18, 3, 0x1f332c);
        K.panel(0, r, 20, 24, 8, lineScore('#141a16', '#ffb35c', ['客隊', '主隊']));
        K.panel(0, r, 13, 38, 2.6, (x, W, H) => { x.fillStyle = '#12100c'; x.fillRect(0, 0, W, H); x.fillStyle = '#f2d8a0'; x.font = `bold ${H * 0.7}px serif`; x.textAlign = 'center'; x.fillText('SAN FRANCISCO', W / 2, H * 0.75); });
        const ads = [['#1b3f8f', 'BASEBALL'], ['#f1f1ea', '全壘打'], ['#c9262e', 'HOME RUN'], ['#e9e3d4', 'PLAY BALL'], ['#8d1f2c', 'STRIKE']];
        ads.forEach(([c, t], i) => K.panel(0 + (i - 2) * 3.6, r, 26.2, 7.4, 3.8, (x, W, H) => { x.fillStyle = c; x.fillRect(0, 0, W, H); x.fillStyle = i % 2 ? '#1b2a44' : '#fff'; x.font = `bold ${H * 0.4}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, W / 2, H / 2, W * 0.86); }));
        for (const [a, c] of [[-7.2, '#1b3f8f'], [7.2, '#20242b']]) K.panel(a, r, 18.6, 7, 10, video(a < 0 ? 'SF' : 'BAY', c, '#5b6b80'));
        K.block(0, r + 2, 31, 14, 1, 2, 0x1f332c);
        K.panel(0, r - 0.2, 32.6, 6, 6, clock).material.transparent = true;
        for (const a of [-9.6, 9.6]) K.lightTower({ a, r: r + 3, h: 43, w: 6, bank: [6.4, 9], color: 0x2c4740, thick: 0.2, cols: 5, rows: 7 });
        for (const a of [70, 110, 250, 290]) { const p = K.pointAt(a), [x, z] = K.at(p, 40); K.lightTower({ a, r: Math.hypot(x, z), h: 46, w: 5, bank: [9, 7], color: 0x2c4740, thick: 0.18 }); }
        // Right field: brick arcade wall, walkway on top, the bay right behind it
        const rf = range(18.3, 44.8);
        loft(rf, (p) => [[-0.06, 0], [-0.06, p.h]], mat(brick, { map: bricks }), { tile: 6 });
        loft(rf, (p) => [[0, p.h], [6, p.h], [6, p.h - 1], [6, 0]], mat(brick, { map: bricks }), { tile: 6 });
        const gate = K.canvasTex(128, 96, (x) => { x.fillStyle = '#1b1f22'; x.fillRect(0, 0, 128, 96); x.strokeStyle = '#58625f'; x.lineWidth = 3; for (let i = 0; i < 12; i++) { x.beginPath(); x.moveTo(i * 11, 0); x.lineTo(i * 11, 96); x.stroke(); } });
        K.posts(rf, 0, 6.4).forEach((p) => { const a = p.a, rr = Math.hypot(p.x, p.z) - 0.35; K.place(new T.Mesh(new T.PlaneGeometry(4.6, 3.4), mat(0xffffff, { map: gate })), a, rr, 1.8); });
        deck({ a: [18.3, 44.6], d: 0.6, y: 7.3, rows: 3, rise: 0.5, run: 1.1, seat: green, crowd: 0.9, floor: 6.8, concrete: 0x55605a, front: brick });
        for (const p of K.posts(rf, 5, 14)) { const [x, z] = K.at(p, 5); K.beams([[[x, 7, z], [x, 17, z]]], 0.16, 0x2c4740); }
        flags([20, 26, 32, 38, 44], 128, 7, 11);
        // Giant old-time glove and tilted bottle above the left-field bleachers
        const skin = mat(0x9a6a40), ga = -25, gr = K.wallR(ga) + 33, G = new T.Group(); K.place(G, ga, gr, 18);
        const part = (geo, x, y, z, rz, sx, sy, sz) => { const o = new T.Mesh(geo, skin); o.position.set(x, y, z); o.rotation.z = rz; o.scale.set(sx, sy, sz); o.castShadow = true; G.add(o); };
        part(new T.SphereGeometry(4.2, 20, 14), 0, 0, 0, 0, 1.05, 1, 0.42);
        [-3.1, -1.05, 1].forEach((x, i) => part(new T.CapsuleGeometry(1.25, 2.2 + (i === 1 ? 0.5 : 0), 5, 12), x, 3.9, 0, -x * 0.05, 1, 1, 0.7));
        part(new T.CapsuleGeometry(1.3, 2.4, 5, 12), 4.7, 2.2, 0.2, -0.45, 1, 1, 0.75);
        part(new T.BoxGeometry(1.9, 2.6, 0.5), 2.9, 3.4, 0, -0.2, 1, 1, 1);
        K.block(ga, gr + 1, 7, 2, 14, 2, 0x4b5a54);
        const bottle = K.place(new T.Mesh(new T.LatheGeometry([[0, 0], [2.3, 0.2], [2.4, 3], [2, 6], [2.35, 9], [2.1, 13], [1.1, 17], [0.85, 21], [1, 21.3], [1, 22], [0, 22]].map(([x, y]) => new T.Vector2(x, y)), 24), mat(0x3c7a5c)), -34.5, K.wallR(-34.5) + 34, 12);
        bottle.rotateZ(-0.95); bottle.castShadow = true;
        // Bay, boats, far shore
        const water = K.canvasTex(256, 256, (x) => { x.fillStyle = '#e6eef4'; x.fillRect(0, 0, 256, 256); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${K.rnd() < 0.5 ? '255,255,255' : '20,50,80'},0.12)`; x.fillRect(K.rnd() * 256, K.rnd() * 256, 10 + K.rnd() * 26, 2); } }, true);
        water.repeat.set(1 / 40, 1 / 40);
        const ring = new T.Shape(); const pts = K.range(18.3, 44.8).map((p) => K.at(p, 11));
        ring.moveTo(pts[0][0], -pts[0][1]); pts.slice(1).forEach(([x, z]) => ring.lineTo(x, -z));
        const far = (a, rr) => { const [x, z] = K.polar(a, rr); ring.lineTo(x, -z); };
        far(75, 160); for (let a = 90; a >= -95; a -= 6) far(a, 900); far(-70, 190); far(-45, 172); far(-20, 178); far(6, 168);
        const bay = K.add(new T.Mesh(new T.ShapeGeometry(ring), mat(0x3d6f97, { map: water })), false, false); bay.rotation.x = -Math.PI / 2; bay.position.y = -0.2;
        const masts = [];
        for (let i = 0; i < 46; i++) { const a = -48 + i * 0.95, rr = 205 + (i * 23) % 60, [x, z] = K.polar(a, rr); masts.push([[x, 0, z], [x, 13 + (i * 5) % 6, z]]); K.block(a, rr, 0.6, 7, 1.6, 2.4, 0xf1f2f0); }
        K.beams(masts, 0.12, 0xe9ebea);
        [[22, 250], [31, 200], [40, 280]].forEach(([a, rr]) => { K.block(a, rr, 0.8, 11, 1.8, 3, 0xf4f4f2); const s = K.place(new T.Mesh(new T.CircleGeometry(8, 3, Math.PI / 2), glow(0xfafafa)), a, rr, 8); s.scale.set(0.6, 1.2, 1); });
        K.trees(Array.from({ length: 50 }, (_, i) => { const [x, z] = K.polar(-46 + i * 1.1, 160 + (i * 7) % 9); return [x, z, 8 + i % 4]; }));
        K.hills({ a: [-95, 95], r: [880, 1080], h: 62, color: 0x8299ad, far: 0x93a8ba, seed: 0.8 });
      },

      coors() {
        const green = 0x24523e, brick = 0xa4644a;
        deck({ a: [45.5, 314.5], y: wallTop, rows: 28, rise: 0.34, seat: green, crowd: 0.65, concrete: 0x586860, front: 0x1c4a34 });
        glass([52, 308], 24, 12.4, 15.4, '#2c5242');
        deck({ a: [47, 313], d: 20, y: 16.6, rows: 11, rise: 0.5, seat: green, crowd: 0.6, floor: 15, concrete: 0x586860, front: 0x24523e });
        // Upper deck; its twentieth row is purple because it is exactly one mile above sea level
        const up = { a: [16, 313], d: 23.5, y: 23.6, rise: 0.66, run: 0.8, concrete: 0x586860, floor: 21.6 };
        deck(Object.assign({}, up, { rows: 19, seat: green, crowd: 0.55, front: 0x24523e }));
        deck(Object.assign({}, up, { d: 23.5 + 19 * 0.8, y: 23.6 + 19 * 0.66, rows: 1, seat: 0x7a3fb5, crowd: 0, floor: 34, front: 0x979a96 }));
        deck(Object.assign({}, up, { d: 23.5 + 20 * 0.8, y: 23.6 + 20 * 0.66, rows: 6, seat: green, crowd: 0.4, floor: 34, front: 0x979a96, back: brick }));
        deck({ a: [15, 45.5], y: wallTop, rows: 22, rise: 0.36, seat: green, crowd: 0.7, concrete: 0x586860, back: brick });
        deck({ a: [-45, -15], y: wallTop, rows: 26, rise: 0.4, seat: green, crowd: 0.7, concrete: 0x586860, back: brick });
        // The Rockpile: bleachers high above centre field, with the rock garden, fountains and pines in front
        deck({ a: [-14, 8], d: 24, y: 9.5, rows: 24, rise: 0.46, seat: 0x8b9299, crowd: 0.6, concrete: 0x586860, front: 0x1c4a34, back: brick });
        eye(-3, 5, 21, 9.4, 0x1c4a34);
        const rocks = new T.InstancedMesh(new T.DodecahedronGeometry(1, 0), mat(0xffffff), 90), m = new T.Matrix4(), c = new T.Color();
        for (let i = 0; i < 90; i++) { const a = 5 + K.rnd() * 9, d = 3 + K.rnd() * 17, [x, z] = K.polar(a, K.wallR(a) + d), s = 0.9 + K.rnd() * 1.6; m.compose(new T.Vector3(x, d * 0.3, z), new T.Quaternion().setFromEuler(new T.Euler(K.rnd() * 3, K.rnd() * 3, 0)), new T.Vector3(s, s * 0.8, s)); rocks.setMatrixAt(i, m); rocks.setColorAt(i, c.set(0x9a8a78).offsetHSL(0, 0, (K.rnd() - 0.5) * 0.2)); }
        rocks.frustumCulled = false; K.add(rocks);
        const jets = []; for (let i = 0; i < 7; i++) { const [x, z] = K.polar(6.5 + i, K.wallR(6.5 + i) + 6); jets.push([[x, 1, z], [x, 9 + (i % 2) * 3, z]]); }
        K.beams(jets, 0.3, 0xf2f8fb, { basic: true, cast: false });
        K.trees(Array.from({ length: 30 }, (_, i) => { const a = 3 + (i * 7) % 12, d = 5 + (i * 5) % 16, [x, z] = K.polar(a, K.wallR(a) + d); return [x, z, 7 + (i * 5) % 6, d * 0.25]; }), { color: 0x2b5a3c, cone: true });
        // Board above the left-field bleachers, topped by a mountain outline
        const br = K.wallR(-27) + 27;
        K.block(-27, br + 1.6, 22, 40, 20, 2.6, 0x24302b);
        K.panel(-27, br, 24.4, 36, 12.6, video('COLORADO', '#33225c', '#8a6cc0'));
        K.panel(-27, br, 14.8, 36, 4.6, lineScore('#141a16', '#ffcf7a', ['客隊', '主隊']));
        const peak = new T.Shape(); [[-20, 0], [-13, 4], [-9, 2.6], [-2, 7.5], [3, 4.5], [8, 6.2], [14, 2.4], [20, 0]].forEach(([x, y], i) => (i ? peak.lineTo(x, y) : peak.moveTo(x, y)));
        K.place(new T.Mesh(new T.ExtrudeGeometry(peak, { depth: 1, bevelEnabled: false }), mat(0x6a4a9c)), -27, br + 1.6, 32.2);
        for (const s of [-0.36, 0.36]) K.block(-27 + s * 38 / br / K.DEG, br + 2, 6, 1.6, 12, 1.6, 0x4a545c);
        for (const a of [-40, 62, 100, 140, 220, 260, 298]) { const p = K.pointAt(a), [x, z] = K.at(p, a < 0 ? 25 : 45); K.lightTower({ a, r: Math.hypot(x, z), h: a < 0 ? 38 : 47, w: 4, bank: [14, 6], color: 0x4d5a55 }); }
        K.city({ a: [15, 95], r: [260, 420], h: [16, 70], n: 26, tones: [0xa4644a, 0xb8a690, 0x8f989f] });
        // The Rocky Mountains behind left field
        K.hills({ a: [-110, 14], r: [420, 700], h: 60, color: 0x7d8468, far: 0x6c7c74, seed: 1.2 });
        K.hills({ a: [-110, 24], r: [820, 1080], h: 118, color: 0x5d7391, far: 0x9fb2c8, seed: 3.1, rough: 0.05 });
      }
    };
    (PARK[park.id] || PARK.standard)();

    const covers = (k, a) => [a, a + 360, a - 360].some((v) => v >= k.a[0] && v <= k.a[1]);
    const at = (a) => K.pointAt(a > 315 ? a - 360 : a);
    const seatY = (k, p, d) => k.y(p) - (k.d - d) * k.slope;
    // Is a camera at depth d behind the front wall buried in a deck, or outside the building?
    out.blocked = (a, d, y) => {
      const here = decks.filter((k) => covers(k, a)), p = at(a);
      if (!here.length || d > Math.max(...here.map((k) => k.d)) + 0.5) return true;
      return here.some((k) => d >= k.d0 - 0.3 && d <= k.d + 0.3 && y < seatY(k, p, d) + 0.7);
    };
    // Eye position on the seat row nearest to a point
    out.seatNear = (x, y, z) => {
      let p = K.P[0], best = Infinity;
      for (const q of K.P) { const l = (q.x - x) ** 2 + (q.z - z) ** 2; if (l < best) { best = l; p = q; } }
      const d = (x - p.x) * p.nx + (z - p.z) * p.nz;
      let r = null, cost = Infinity;
      for (const k of decks) if (covers(k, p.a)) for (let e = k.d0 + 1.2; e < k.d - 1; e += 0.85) {
        const c = Math.abs(e - d) + 1.5 * Math.abs(seatY(k, p, e) + 2 - y);
        // Not where the front edge of the deck above hides the view
        const eyeY = seatY(k, p, e) + 2, under = decks.some((q) => q !== k && covers(q, p.a) && q.d0 < e && seatY(q, p, q.d0) > eyeY - 2 && (seatY(q, p, q.d0) - 1.6 - eyeY) / (e - q.d0) < 0.3);
        if (c < cost && !under) { cost = c; r = [p.x + p.nx * e, seatY(k, p, e) + 2, p.z + p.nz * e]; }
      }
      return r || [x, y, z];
    };
    return out;
  }

  root.ParkModels = { build, look };
})(typeof self !== 'undefined' ? self : this);
