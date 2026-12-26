/**
 * Building blocks for the 3D ballparks: a path that follows the real outfield wall and foul territory, and
 * functions that sweep stands, roofs, walls and signs along it. Everything is geometry made in code; no photos.
 *
 * A position on the path is given by its direction from home plate `a` in degrees:
 * -45 left-field pole, 0 centre field, 45 right-field pole, 180 behind home plate, 315 back at the left pole.
 * `d` is the distance outwards from the front wall, `y` the height, both in metres.
 */
(function (root) {
  'use strict';
  const DEG = Math.PI / 180;
  const lerp = (a, b, t) => a + (b - a) * t;
  // Repeatable random numbers, so a park looks the same every time
  const seeded = (n) => () => { n = (n * 16807) % 2147483647; return (n - 1) / 2147483646; };

  // ---------- Front wall of the stands, all the way round ----------
  function makePath(park, wallAt, backstopM, foul) {
    const f = Object.assign({ pole: 3, mid: 9, base: 15 }, foul);
    const raw = [];
    for (let a = -45; a <= 45; a += 1.25) {
      const w = wallAt(park, a);
      raw.push({ a, x: w.distanceM * Math.cos(a * DEG), z: w.distanceM * Math.sin(a * DEG), h: w.heightM });
    }
    const side = (sign) => {
      const w = wallAt(park, sign * 45), R = w.distanceM, c = Math.SQRT1_2;
      const ctl = [[R + 0.5, f.pole], [R * 0.72, f.mid], [42, f.base], [20, Math.min(backstopM, f.base + 1.2)], [0, backstopM]]
        .map(([t, o]) => [(t - o) * c, sign * (t + o) * c]);
      ctl.push([-backstopM * Math.sin(67.5 * DEG), sign * backstopM * Math.cos(67.5 * DEG)], [-backstopM, 0]);
      const pts = [];
      const g = (i) => ctl[Math.max(0, Math.min(ctl.length - 1, i))];
      for (let i = 0; i < ctl.length - 1; i++) {
        const n = Math.max(3, Math.round(Math.hypot(g(i + 1)[0] - g(i)[0], g(i + 1)[1] - g(i)[1]) / 3));
        for (let k = 0; k < n; k++) {
          const u = k / n, u2 = u * u, u3 = u2 * u;
          const m = i === ctl.length - 2 ? [ctl[i][0], -ctl[i][1]] : g(i + 2); // mirror behind home plate
          pts.push([0, 1].map((j) => 0.5 * (2 * g(i)[j] + (g(i + 1)[j] - g(i - 1)[j]) * u +
            (2 * g(i - 1)[j] - 5 * g(i)[j] + 4 * g(i + 1)[j] - m[j]) * u2 + (3 * g(i)[j] - g(i - 1)[j] - 3 * g(i + 1)[j] + m[j]) * u3)));
        }
      }
      return pts.map(([x, z]) => {
        const a = Math.abs(Math.atan2(z, x) / DEG);
        return { a: sign > 0 ? a : 360 - a, x, z, h: Math.max(1.2, Math.min(w.heightM, 3.2) - (a - 45) * 0.12) };
      });
    };
    const right = side(1), left = side(-1).reverse();
    raw.push(...right, { a: 180, x: -backstopM, z: 0, h: 1.2 }, ...left);
    raw.push(Object.assign({}, raw[0], { a: 315 }));

    // Outward normals; sharp corners (the poles) are rounded by turning the normal in several steps on the spot.
    const pts = [];
    const nrm = (p, q) => { const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1; return Math.atan2(-dx / l, dz / l); };
    const N = raw.length;
    for (let i = 0; i < N; i++) {
      const before = nrm(raw[i === 0 ? N - 2 : i - 1], raw[i]);
      let after = nrm(raw[i], raw[i === N - 1 ? 1 : i + 1]);
      let turn = after - before;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      const add = (ang, da) => pts.push({ a: raw[i].a + da, x: raw[i].x, z: raw[i].z, h: raw[i].h, nx: Math.cos(ang), nz: Math.sin(ang) });
      if (Math.abs(turn) < 0.35) add(before + turn / 2, 0);
      else if (i === 0) for (let k = 3; k <= 6; k++) add(before + turn * k / 6, 0.0001 * (k - 3));
      else if (i === N - 1) for (let k = 0; k <= 3; k++) add(before + turn * k / 6, 0.0001 * (k - 3));
      else for (let k = 0; k <= 6; k++) add(before + turn * k / 6, 0.0001 * k);
    }
    // Even out the directions of neighbouring normals so that rows of seats run smoothly
    for (let pass = 0; pass < 2; pass++) {
      const c = pts.map((p) => [p.nx, p.nz]);
      for (let i = 1; i < pts.length - 1; i++) {
        const x = c[i - 1][0] + 2 * c[i][0] + c[i + 1][0], z = c[i - 1][1] + 2 * c[i][1] + c[i + 1][1], l = Math.hypot(x, z);
        pts[i].nx = x / l; pts[i].nz = z / l;
      }
    }
    return pts;
  }

  function create(T, park, opts) {
    const P = makePath(park, opts.wallAt, opts.backstopM, opts.foul);
    const g = new T.Group();
    const rnd = seeded(park.id.length * 7919 + park.id.charCodeAt(0) * 31);
    const at = (p, d) => [p.x + p.nx * d, p.z + p.nz * d];

    const mat = (color, o) => new T.MeshLambertMaterial(Object.assign({ color, side: T.DoubleSide }, o));
    const glow = (color, o) => new T.MeshBasicMaterial(Object.assign({ color, side: T.DoubleSide }, o));
    const add = (mesh, cast, receive) => {
      mesh.castShadow = cast !== false; mesh.receiveShadow = receive !== false; g.add(mesh); return mesh;
    };
    const canvasTex = (w, h, draw, repeat) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      t.anisotropy = 8;
      if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
      return t;
    };

    // ---------- Stations along the path ----------
    function pointAt(a) {
      let i = 0;
      while (i < P.length - 2 && P[i + 1].a < a) i++;
      const p = P[i], q = P[i + 1], t = Math.min(1, Math.max(0, (a - p.a) / ((q.a - p.a) || 1)));
      const nx = lerp(p.nx, q.nx, t), nz = lerp(p.nz, q.nz, t), l = Math.hypot(nx, nz);
      return { a, x: lerp(p.x, q.x, t), z: lerp(p.z, q.z, t), h: lerp(p.h, q.h, t), nx: nx / l, nz: nz / l };
    }
    // Points from a0 to a1 (a range may run past 315, for example [300, 380] for left field)
    function range(a0, a1) {
      const out = [];
      const wrap = (a) => { while (a > 315) a -= 360; while (a < -45) a += 360; return a; };
      if (a1 > 315 && a0 < 315) return [...range(a0, 315), ...range(-45, a1 - 360).slice(1)];
      const w0 = wrap(a0), w1 = a1 - a0 + w0;
      out.push(pointAt(w0));
      for (const p of P) if (p.a > w0 + 1e-7 && p.a < w1 - 1e-7) out.push(p);
      out.push(pointAt(w1));
      return out;
    }
    // Split a range into seating blocks with narrow stairways between them, measured at depth d
    function blocks(st, d, block, stair) {
      const s = [0];
      for (let i = 1; i < st.length; i++) {
        const [x0, z0] = at(st[i - 1], d), [x1, z1] = at(st[i], d);
        s.push(s[i - 1] + Math.hypot(x1 - x0, z1 - z0));
      }
      const total = s[s.length - 1], n = Math.max(1, Math.round((total + stair) / (block + stair))), len = (total - (n - 1) * stair) / n;
      let i = 0;
      const mid = (v) => {
        while (i < s.length - 2 && s[i + 1] < v) i++;
        const t = Math.min(1, Math.max(0, (v - s[i]) / ((s[i + 1] - s[i]) || 1))), p = st[i], q = st[i + 1];
        const nx = lerp(p.nx, q.nx, t), nz = lerp(p.nz, q.nz, t), l = Math.hypot(nx, nz) || 1;
        return { a: lerp(p.a, q.a, t), x: lerp(p.x, q.x, t), z: lerp(p.z, q.z, t), h: lerp(p.h, q.h, t), nx: nx / l, nz: nz / l };
      };
      const out = [];
      const parts = Math.max(2, Math.round(len / 3.2));
      for (let k = 0; k < n; k++) {
        const s0 = k * (len + stair);
        for (let j = 0; j <= parts; j++) out.push(Object.assign(mid(s0 + len * j / parts), { stair: j === parts }));
      }
      return out;
    }

    function geometry(pos, uv, idx) {
      const geo = new T.BufferGeometry();
      geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      if (uv) geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    }
    // Sweep a cross-section along the stations. `section(p)` returns [[d, y], ...]; each edge becomes one strip.
    function loft(st, section, material, o) {
      const { tile = 10, cast = true, receive = true, caps = false } = o || {};
      const pos = [], uv = [], idx = [];
      const secs = st.map(section), edges = secs[0].length - 1;
      for (let e = 0; e < edges; e++) {
        let run = 0;
        st.forEach((p, i) => {
          const [d0, y0] = secs[i][e], [d1, y1] = secs[i][e + 1];
          const [xa, za] = at(p, d0), [xb, zb] = at(p, d1);
          if (i) { const [px, pz] = at(st[i - 1], secs[i - 1][e][0]); run += Math.hypot(xa - px, za - pz); }
          const k = pos.length / 3;
          pos.push(xa, y0, za, xb, y1, zb);
          uv.push(run / tile, 0, run / tile, 1);
          if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
        });
      }
      const mesh = add(new T.Mesh(geometry(pos, uv, idx), material), cast, receive);
      if (caps) for (const i of [0, st.length - 1]) cap(st[i], secs[i], material);
      return mesh;
    }
    function cap(p, sec, material) {
      const pts = sec.map(([d, y]) => new T.Vector2(d, y));
      const tri = T.ShapeUtils.triangulateShape(T.ShapeUtils.isClockWise(pts) ? pts.slice().reverse() : pts, []);
      const use = T.ShapeUtils.isClockWise(pts) ? pts.slice().reverse() : pts;
      const pos = [];
      for (const v of use) { const [x, z] = at(p, v.x); pos.push(x, v.y, z); }
      add(new T.Mesh(geometry(pos, null, tri.flat()), material));
    }

    // ---------- Seats and people ----------
    const seatTex = canvasTex(512, 32, (x) => {
      x.fillStyle = '#5c5c5c'; x.fillRect(0, 0, 512, 32);
      for (let i = 0; i < 16; i++) {
        const v = 205 + Math.round(rnd() * 50);
        x.fillStyle = `rgb(${v},${v},${v})`;
        x.beginPath(); x.roundRect(i * 32 + 3, 2, 26, 26, 6); x.fill();
      }
    }, true);
    const crowdTex = (palette, share) => {
      const W = 2048, H = 64, n = 80, c = document.createElement('canvas');
      c.width = W; c.height = H;
      const x = c.getContext('2d', { willReadFrequently: true });
      const skin = ['#e8b98f', '#d9a27a', '#f0c8a2', '#b67f58'], hair = ['#1d1a18', '#2b2320', '#4a3527', '#15161a'];
      const pick = (l) => l[Math.floor(rnd() * l.length)];
      for (let i = 0; i < n; i++) {
        if (rnd() > share) continue;
        const cx = (i + 0.5) * W / n + (rnd() - 0.5) * 5, top = 6 + rnd() * 9;
        x.fillStyle = pick(palette);
        x.beginPath(); x.roundRect(cx - 11, top + 14, 22, H - top - 14, 8); x.fill();
        x.fillStyle = pick(skin);
        x.beginPath(); x.arc(cx, top + 8, 7, 0, 7); x.fill();
        x.fillStyle = rnd() < 0.35 ? pick(palette) : pick(hair);
        x.beginPath(); x.arc(cx, top + 6, 7.4, Math.PI, 0); x.fill();
      }
      // Give the transparent pixels an average colour, otherwise distant rows get dark edges
      const px = x.getImageData(0, 0, W, H).data, sum = [0, 0, 0]; let m = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) { m++; for (let j = 0; j < 3; j++) sum[j] += px[i + j]; }
      const out = new Uint8Array(px.length);
      for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) {
        const s = (y * W + i) * 4, t = ((H - 1 - y) * W + i) * 4, on = px[s + 3] > 40;
        for (let j = 0; j < 3; j++) out[t + j] = on ? px[s + j] : sum[j] / Math.max(1, m);
        out[t + 3] = px[s + 3];
      }
      const t = new T.DataTexture(out, W, H, T.RGBAFormat);
      t.colorSpace = T.SRGBColorSpace;
      t.wrapS = T.RepeatWrapping;
      t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
      return t;
    };
    const crowdMats = {};
    const crowdMat = (share) => {
      const key = share.toFixed(1);
      return crowdMats[key] || (crowdMats[key] = mat(0xffffff, { map: crowdTex(opts.fans || ['#e8e8ea', '#c9ccd2', '#3c4a66', '#9d2f35', '#2e6b4f', '#d9b13b', '#22252b'], share), alphaTest: 0.35 }));
    };

    /**
     * One deck of seats, built row by row: floor, seat backs, people, front parapet, underside and back wall.
     * a [from, to], d/y front edge (y may be a function of the station), rows, rise, run, seat colour,
     * crowd share 0–1, floor = height where the structure below starts (default: ground).
     */
    function tier(o) {
      const { rows, rise = 0.42, run = 0.85, d = 0.6, seat = 0x2f5d8a, crowd = 0.6, block = 13 } = o;
      const st = blocks(range(o.a[0], o.a[1]), d + rows * run / 2, block, 1.3);
      const y0 = typeof o.y === 'function' ? o.y : o.y === undefined ? (p) => p.h : () => o.y;
      const concrete = mat(o.concrete || 0x9aa0a3);
      const floor = { pos: [], uv: [], idx: [] }, seats = { pos: [], uv: [], idx: [] }, step = { pos: [], uv: [], idx: [] }, fans = { pos: [], uv: [], idx: [] };
      const put = (b, p, q, dA, yA, dB, yB, u0, u1, yA2, yB2) => {
        const k = b.pos.length / 3;
        const [x0, z0] = at(p, dA), [x1, z1] = at(p, dB), [x2, z2] = at(q, dA), [x3, z3] = at(q, dB);
        b.pos.push(x0, yA, z0, x1, yB, z1, x2, yA2, z2, x3, yB2, z3);
        b.uv.push(u0, 0, u0, 1, u1, 0, u1, 1);
        b.idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      };
      for (let r = 0; r < rows; r++) {
        const da = d + r * run, up = r * rise;
        let u = rnd() * 7;
        const shift = rnd() * 40;
        for (let i = 0; i + 1 < st.length; i++) {
          const p = st[i], q = st[i + 1], ya = y0(p) + up, yb = y0(q) + up;
          const [x0, z0] = at(p, da), [x1, z1] = at(q, da), len = Math.hypot(x1 - x0, z1 - z0);
          put(floor, p, q, da, ya, da + run, ya, 0, 1, yb, yb);
          if (p.stair) put(step, p, q, da + run, ya, da + run, ya + rise, 0, 1, yb, yb + rise);
          else {
            put(seats, p, q, da + run * 0.9, ya, da + run * 0.96, ya + 0.8, u / 8, (u + len) / 8, yb, yb + 0.8);
            if (crowd > 0) put(fans, p, q, da + run * 0.62, ya + 0.3, da + run * 0.66, ya + 1.5, (u + shift) / 40, (u + shift + len) / 40, yb + 0.3, yb + 1.5);
          }
          u += len;
        }
      }
      const mesh = (b, m, cast) => b.pos.length && add(new T.Mesh(geometry(b.pos, b.uv, b.idx), m), cast);
      mesh(floor, concrete);
      mesh(step, concrete, false);
      mesh(seats, mat(seat, { map: seatTex }), false);
      if (crowd > 0) mesh(fans, crowdMat(crowd), false);
      const dEnd = d + rows * run, yEnd = (p) => y0(p) + rows * rise;
      const base = o.floor;
      const front = mat(o.front || o.concrete || 0x8d9396);
      const body = base === undefined
        ? (p) => [[d, 0], [d - 0.1, y0(p) + 0.15], [d - 0.1, y0(p) + 0.9], [d + 0.1, y0(p) + 0.9], [d + 0.1, y0(p)]]
        : (p) => [[dEnd, yEnd(p) - 1.6], [d, y0(p) - 0.9], [d - 0.1, y0(p) + 0.9], [d + 0.1, y0(p) + 0.9], [d + 0.1, y0(p)]];
      loft(st, body, front);
      loft(st, (p) => [[dEnd, base === undefined ? 0 : yEnd(p) - 1.6], [dEnd, yEnd(p) + 1.1], [dEnd + 0.3, yEnd(p) + 1.1], [dEnd + 0.3, base === undefined ? 0 : yEnd(p) - 1.6]], mat(o.back || o.concrete || 0x7d8488));
      if (o.a[1] - o.a[0] < 359) for (const p of [st[0], st[st.length - 1]]) {
        cap(p, [[d, base === undefined ? 0 : y0(p) - 0.9], [d, y0(p) + 0.9], [dEnd, yEnd(p) + 1.1], [dEnd, base === undefined ? 0 : yEnd(p) - 1.6]], front);
      }
      return { d: dEnd, y: yEnd, rows, st };
    }

    // Thin roof over a deck from (d0, y0) at the front to (d1, y1) at the back, on columns
    function canopy(o) {
      const st = range(o.a[0], o.a[1]);
      const fy = (v, p, i) => (typeof v === 'function' ? v(p, i) : v);
      const t = o.thick || 0.5;
      loft(st, (p) => {
        const a = fy(o.y0, p), b = fy(o.y1, p), m = o.bulge ? [[lerp(o.d0, o.d1, 0.5), lerp(a, b, 0.5) + o.bulge]] : [];
        return [[o.d0, a], ...m, [o.d1, b], [o.d1, b - t], ...m.map(([x, y]) => [x, y - t]), [o.d0, a - t], [o.d0, a]];
      }, o.mat || mat(o.color || 0xc3cad0), { caps: !o.bulge });
      if (o.posts) {
        const seg = [];
        posts(st, o.posts.d, o.posts.every || 9).forEach((p) => {
          const [x, z] = at(p, o.posts.d), k = (o.posts.d - o.d0) / (o.d1 - o.d0);
          seg.push([[x, o.posts.y, z], [x, lerp(fy(o.y0, p), fy(o.y1, p), k) - t, z]]);
        });
        beams(seg, o.posts.r || 0.22, o.posts.color || 0x59636b);
      }
    }
    // Stations every `every` metres at depth d
    function posts(st, d, every) {
      const out = [];
      let run = every / 2;
      for (let i = 1; i < st.length; i++) {
        const [x0, z0] = at(st[i - 1], d), [x1, z1] = at(st[i], d), len = Math.hypot(x1 - x0, z1 - z0);
        while (run < len) {
          const t = run / len, p = st[i - 1], q = st[i];
          out.push({ a: lerp(p.a, q.a, t), x: lerp(p.x, q.x, t), z: lerp(p.z, q.z, t), h: lerp(p.h, q.h, t), nx: lerp(p.nx, q.nx, t), nz: lerp(p.nz, q.nz, t) });
          run += every;
        }
        run -= len;
      }
      return out;
    }

    // Many straight members [[x,y,z],[x,y,z]] drawn at once: trusses, columns, light towers
    function beams(list, r, color, o) {
      const { basic = false, sides = 5, cast = true } = o || {};
      if (!list.length) return null;
      const m = new T.InstancedMesh(new T.CylinderGeometry(r, r, 1, sides, 1, true), basic ? glow(color) : mat(color), list.length);
      const mx = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), a = new T.Vector3(), b = new T.Vector3(), v = new T.Vector3();
      list.forEach(([s, e], i) => {
        a.fromArray(s); b.fromArray(e); v.subVectors(b, a);
        const len = v.length() || 0.001;
        q.setFromUnitVectors(up, v.clone().divideScalar(len));
        mx.compose(a.add(b).multiplyScalar(0.5), q, new T.Vector3(1, len, 1));
        m.setMatrixAt(i, mx);
      });
      m.frustumCulled = false;
      return add(m, cast);
    }

    // ---------- Things that stand somewhere, turned towards home plate ----------
    const place = (mesh, a, r, y, parent) => {
      mesh.position.set(r * Math.cos(a * DEG), y, r * Math.sin(a * DEG));
      mesh.rotation.y = -a * DEG - Math.PI / 2; // local +z looks at home plate, +x to the right
      (parent || g).add(mesh);
      return mesh;
    };
    const wallR = (a) => opts.wallAt(park, a).distanceM;
    function block(a, r, y, w, h, t, color, o) {
      const m = place(new T.Mesh(new T.BoxGeometry(w, h, t), o && o.isMaterial ? o : mat(color, o)), a, r, y);
      m.castShadow = m.receiveShadow = true;
      return m;
    }
    function panel(a, r, y, w, h, draw, px) {
      const k = px || 14;
      const tex = canvasTex(Math.min(2048, Math.round(w * k)), Math.round(h * k * Math.min(1, 2048 / (w * k))), draw);
      return place(new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: tex })), a, r, y);
    }

    // Light tower: a lattice mast, or a row of poles, with a bank of lamps on top
    function lightTower(o) {
      const { a, r, h, w = 4.5, color = 0x6c757c, bank = [12, 7], kind = 'lattice', base = 0, tilt = 0 } = o;
      const t = new T.Group();
      place(t, a, r, 0);
      t.updateMatrixWorld();
      const seg = [], P3 = (x, y, z) => new T.Vector3(x, y, z).applyMatrix4(t.matrixWorld).toArray();
      const [bw, bh] = bank, top = h;
      if (kind === 'lattice') {
        const n = Math.round((top - base) / w), half = (y) => w / 2 * (1 - 0.25 * (y - base) / (top - base));
        for (let i = 0; i < n; i++) {
          const y0 = lerp(base, top, i / n), y1 = lerp(base, top, (i + 1) / n), h0 = half(y0), h1 = half(y1);
          const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
          c.forEach(([x, z], k) => {
            const [x2, z2] = c[(k + 1) % 4];
            seg.push([P3(x * h0, y0, z * h0), P3(x * h1, y1, z * h1)], [P3(x * h1, y1, z * h1), P3(x2 * h1, y1, z2 * h1)]);
            seg.push(i % 2 ? [P3(x * h0, y0, z * h0), P3(x2 * h1, y1, z2 * h1)] : [P3(x2 * h0, y0, z2 * h0), P3(x * h1, y1, z * h1)]);
          });
        }
      } else {
        const n = o.poles || 4;
        for (let i = 0; i < n; i++) { const x = (i / (n - 1) - 0.5) * bw * 0.86; seg.push([P3(x, base, 0), P3(x, top + bh, 0)]); }
      }
      beams(seg, o.thick || 0.16, color);
      const rowsN = o.rows || Math.round(bh / 1.1), cols = o.cols || Math.round(bw / 1.1), bars = [];
      for (let i = 0; i <= rowsN; i++) { const y = top + bh * i / rowsN; bars.push([P3(-bw / 2, y, 0.3), P3(bw / 2, y, 0.3)]); }
      for (const x of [-bw / 2, -bw / 6, bw / 6, bw / 2]) bars.push([P3(x, top, 0.3), P3(x, top + bh, 0.3)]);
      beams(bars, 0.13, color);
      const lamp = new T.InstancedMesh(new T.CylinderGeometry(0.42, 0.28, 0.4, 10), glow(o.lamp || 0xfdfcf2), rowsN * cols);
      const m = new T.Matrix4(), q = new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2 + tilt, 0, 0));
      for (let i = 0; i < rowsN; i++) for (let k = 0; k < cols; k++) {
        m.compose(new T.Vector3((k + 0.5) / cols * bw - bw / 2, top + (i + 0.5) / rowsN * bh, 0.55), q, new T.Vector3(1, 1, 1));
        lamp.setMatrixAt(i * cols + k, m);
      }
      lamp.frustumCulled = false;
      t.add(lamp);
      return t;
    }

    // ---------- Closed roof: height above any point, zero slope at the crown ----------
    function dome(o) {
      const rim = range(-45, 315).map((p) => at(p, o.d)), cx = o.cx || 48;
      const rimR = [];
      for (let i = 0; i < 360; i++) rimR.push(0);
      rim.forEach(([x, z]) => { rimR[Math.round((Math.atan2(z, x - cx) / DEG + 360)) % 360] = Math.hypot(x - cx, z); });
      const known = rimR.map((v, i) => [i, v]).filter(([, v]) => v);
      for (let i = 0; i < 360; i++) if (!rimR[i]) {
        const next = known.find(([k]) => k > i) || [known[0][0] + 360, known[0][1]];
        const prev = [...known].reverse().find(([k]) => k < i) || [known[known.length - 1][0] - 360, known[known.length - 1][1]];
        rimR[i] = lerp(prev[1], next[1], (i - prev[0]) / (next[0] - prev[0]));
      }
      for (let pass = 0; pass < 12; pass++) { const c = rimR.slice(); for (let i = 0; i < 360; i++) rimR[i] = (c[(i + 359) % 360] + 2 * c[i] + c[(i + 1) % 360]) / 4; }
      const R = (ang) => { const v = ((ang / DEG) % 360 + 360) % 360, i = Math.floor(v); return lerp(rimR[i], rimR[(i + 1) % 360], v - i); };
      const rho = (x, z) => Math.hypot(x - cx, z) / R(Math.atan2(z, x - cx));
      const H = (x, z) => { const u = Math.min(1, rho(x, z)); return o.rim + (o.crown - o.rim) * (1 - Math.pow(u, o.power || 2.1)) + (o.tilt || 0) * (x - cx) / 100; };
      const pos = [], uv = [], idx = [], rings = 22, seg = 96;
      for (let k = 0; k <= rings; k++) for (let i = 0; i <= seg; i++) {
        const ang = i / seg * 2 * Math.PI, u = k / rings, x = cx + u * R(ang) * Math.cos(ang), z = u * R(ang) * Math.sin(ang);
        pos.push(x, H(x, z) + (o.gap || 0), z);
        uv.push(x / 20, z / 20);
        if (k < rings && i < seg) { const p = k * (seg + 1) + i; idx.push(p, p + seg + 1, p + 1, p + 1, p + seg + 1, p + seg + 2); }
      }
      const skin = add(new T.Mesh(geometry(pos, uv, idx), o.skin), false, false);
      // Two families of crossing members
      const list = [], step = o.grid;
      for (const ang of [45 * DEG, -45 * DEG]) for (let k = -30; k <= 30; k++) {
        let prev = null;
        for (let j = -60; j <= 60; j++) {
          const s = j * step / 2, t = k * step;
          const x = cx + s * Math.cos(ang) - t * Math.sin(ang), z = s * Math.sin(ang) + t * Math.cos(ang);
          const p = rho(x, z) < 1 ? [x, H(x, z) - (o.hang || 0), z] : null;
          if (p && prev) list.push([prev, p]);
          prev = p;
        }
      }
      beams(list, o.member || 0.3, o.color, { basic: true, cast: false });
      return { H, rho, skin };
    }

    // ---------- Surroundings ----------
    function trees(list, o) {
      const { color = 0x3c6b38, cone = false } = o || {};
      const crown = new T.InstancedMesh(cone ? new T.ConeGeometry(0.42, 1, 7) : new T.IcosahedronGeometry(0.5, 1), mat(0xffffff), list.length);
      const m = new T.Matrix4(), q = new T.Quaternion(), c = new T.Color();
      list.forEach(([x, z, h, y = 0], i) => {
        m.compose(new T.Vector3(x, y + h * 0.55, z), q, new T.Vector3(h * (cone ? 0.55 : 0.8), h, h * (cone ? 0.55 : 0.8)));
        crown.setMatrixAt(i, m);
        crown.setColorAt(i, c.set(color).offsetHSL(0, 0, (rnd() - 0.5) * 0.09));
      });
      crown.frustumCulled = false;
      add(crown);
    }
    const polar = (a, r) => [r * Math.cos(a * DEG), r * Math.sin(a * DEG)];
    // Rows of buildings with windows between two directions
    function city(o) {
      const n = o.n || 40, tones = o.tones || [0x9a5a45, 0xb08a6b, 0x8c8f94, 0xc3b9a8, 0x6f4a3c];
      const win = canvasTex(128, 128, (x) => {
        x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.fillStyle = rnd() < 0.2 ? '#d8cba4' : '#8a929a'; x.fillRect(i * 32 + 8, j * 32 + 7, 16, 19); }
      }, true);
      const by = tones.map(() => []);
      for (let i = 0; i < n; i++) by[i % tones.length].push([lerp(o.a[0], o.a[1], (i + rnd() * 0.8) / n), lerp(o.r[0], o.r[1], rnd()), lerp(o.h[0], o.h[1], rnd() * rnd()), lerp(o.w ? o.w[0] : 12, o.w ? o.w[1] : 26, rnd())]);
      by.forEach((l, k) => l.forEach(([a, r, h, w]) => {
        const geo = new T.BoxGeometry(w, h, 14), u = geo.attributes.uv;
        for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * w / 12, u.getY(i) * h / 12);
        const m = place(new T.Mesh(geo, mat(tones[k], { map: win })), a, r, h / 2 - 0.3);
        m.castShadow = false;
      }));
    }
    // Hills: a ridge line with a slope running down towards the park
    function hills(o) {
      const pos = [], idx = [], n = Math.round((o.a[1] - o.a[0]) / 1.5), rows = 7, col = [], c = new T.Color(o.color), e = new T.Color(o.far || o.color), w = new T.Color();
      for (let i = 0; i <= n; i++) {
        const a = lerp(o.a[0], o.a[1], i / n), s = o.seed || 0;
        const top = o.h * (0.62 + 0.24 * Math.sin(a * 0.11 + s) + 0.12 * Math.sin(a * 0.31 + s * 2) + (o.rough || 0.04) * Math.sin(a * 1.3 + s) + (o.rough || 0.04) * Math.sin(a * 2.9));
        const edge = Math.min(1, i / 8, (n - i) / 8);
        for (let k = 0; k <= rows; k++) {
          const u = k / rows, r = lerp(o.r[0], o.r[1], u);
          const [x, z] = polar(a, r);
          pos.push(x, top * edge * Math.pow(u, 1.4) + (k && k < rows ? Math.sin(a * 0.9 + k * 2.1) * o.h * 0.04 : 0) - 0.4, z);
          w.copy(c).lerp(e, u).offsetHSL(0, 0, (rnd() - 0.5) * 0.03);
          col.push(w.r, w.g, w.b);
          if (i && k) { const p = i * (rows + 1) + k; idx.push(p - rows - 2, p - rows - 1, p - 1, p - 1, p - rows - 1, p); }
        }
      }
      const geo = geometry(pos, null, idx);
      geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      return add(new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, fog: o.fog !== false })), false, false);
    }
    const signTex = (words, colors, h) => canvasTex(2048, h || 64, (x, W, H) => {
      const n = words.length, w = W / n;
      words.forEach((t, i) => {
        const [bg, fg] = colors[i % colors.length];
        x.fillStyle = bg; x.fillRect(i * w, 0, w, H);
        x.fillStyle = fg; x.font = `bold ${Math.round(H * 0.6)}px "Segoe UI", "Microsoft JhengHei", sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(t, (i + 0.5) * w, H * 0.54, w * 0.86);
      });
    }, true);

    return { T, g, P, DEG, lerp, rnd, mat, glow, add, at, range, pointAt, posts, loft, tier, canopy, beams, place, block, panel, wallR, lightTower, dome, trees, city, hills, polar, canvasTex, signTex };
  }

  root.StadiumKit = { create, makePath };
  if (typeof module === 'object' && module.exports) module.exports = root.StadiumKit;
})(typeof self !== 'undefined' ? self : this);
