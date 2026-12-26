/**
 * Paints a real photo onto a 3D shell of the ballpark: wall, sloped stands, skyline and sky (or dome roof).
 * Every point of the shell is looked up in the photo through the photo's own camera, so the picture lines up with
 * the measured wall and poles. Where the photo does not reach, plain modelled colours take over.
 */
(function (root) {
  'use strict';
  const DEG = Math.PI / 180;

  const VERT = `varying vec3 wp; attribute float zone; varying float vz;
    void main(){ vec4 w = modelMatrix * vec4(position, 1.0); wp = w.xyz; vz = zone; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const FRAG = `precision highp float;
    varying vec3 wp; varying float vz;
    uniform sampler2D map, crowd; uniform vec3 eye; uniform vec4 pose; uniform float asp, cy, cyl, dim, dome;
    uniform vec3 skyLow, skyHigh, seat, wall;
    void main(){
      vec3 d = wp - eye; float c = cos(pose.x), s = sin(pose.x);
      float fw = d.x * c + d.z * s, rt = -d.x * s + d.z * c, up = d.y, u, v, ok = 1.0;
      if (cyl > 0.5) { u = pose.w * atan(rt, fw); v = pose.w * up / length(vec2(rt, fw)) - pose.y; }
      else { float cp = cos(pose.y), sp = sin(pose.y), F = fw * cp + up * sp; ok = step(1.0, F); F = max(F, 1.0); u = pose.w * rt / F; v = pose.w * (up * cp - fw * sp) / F; }
      float cr = cos(pose.z), sr = sin(pose.z);
      vec2 q = vec2(0.5 + u * cr - v * sr, 1.0 + (u * sr + v * cr - cy) / asp);
      vec2 e = smoothstep(vec2(0.0), vec2(0.03), q) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - q);
      if (vz > 1.5) e = smoothstep(vec2(0.0), vec2(0.10, 0.08), vec2(min(q.x, 1.0 - q.x), 1.0 - q.y)); // sky and roof fade out over a wider band
      float a = e.x * e.y * ok;
      vec3 base;
      if (vz < 0.5) base = wall;
      else if (vz < 1.5) base = texture2D(crowd, vec2(atan(wp.z, wp.x) * 4.6155, wp.y / 7.0)).rgb * seat;
      else base = mix(skyLow, skyHigh, dome > 0.5 ? smoothstep(20.0, 60.0, wp.y) : smoothstep(12.0, 150.0, wp.y));
      vec3 col = a > 0.001 ? mix(base, texture2D(map, q).rgb, a) : base;
      gl_FragColor = vec4(col * dim, 1.0);
      #include <colorspace_fragment>
    }`;

  // Radius and height where the stands begin, all the way round home plate.
  function outline(park, wallAt, backstopM, sideOffsetM) {
    return (dir) => {
      const deg = dir > 180 ? dir - 360 : dir;
      const a = Math.abs(deg);
      if (a <= 45) { const w = wallAt(park, deg); return { r: w.distanceM, h: w.heightM }; }
      const pole = wallAt(park, Math.sign(deg) * 45), t = (a - 45) * DEG;
      const side = t < Math.PI / 2 ? sideOffsetM / Math.sin(t) : Infinity;
      return { r: Math.max(backstopM, Math.min(pole.distanceM + 1.5, side)), h: Math.max(1.4, pole.heightM - (a - 45) * 1.5) };
    };
  }

  function build(T, park, photo, texture, opts) {
    const at = outline(park, opts.wallAt, opts.backstopM, opts.sideOffsetM);
    const col = (hex) => new T.Color(hex);
    const [x, y, z, yaw, pitch, roll, f] = photo.cam;
    const crowd = new T.TextureLoader().load('photos/crowd.jpg');
    crowd.colorSpace = T.SRGBColorSpace;
    crowd.wrapS = crowd.wrapT = T.RepeatWrapping;
    const uniforms = {
      crowd: { value: crowd },
      map: { value: texture }, eye: { value: new T.Vector3(x, y, z) }, pose: { value: new T.Vector4(yaw, pitch, roll, f) },
      asp: { value: photo.asp }, cy: { value: photo.cy === undefined ? photo.asp / 2 : photo.cy }, cyl: { value: photo.kind === 'cyl' ? 1 : 0 }, dim: { value: photo.dim || 0.8 }, dome: { value: park.dome ? 1 : 0 },
      skyLow: { value: col(photo.skyLow || (park.dome ? 0x6f7276 : 0xbcd2e2)) }, skyHigh: { value: col(photo.skyHigh || (park.dome ? 0x33363a : 0x5f93c4)) }, seat: { value: col(photo.seat || 0xd8dce2) }, wall: { value: col(photo.wall || 0x1f4a38) }
    };
    const material = () => new T.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: T.DoubleSide });

    const degs = [];
    for (let d = -180; d <= 180; d += 1.5) degs.push(d);
    [...park.points, ...park.heights].forEach(([d]) => degs.push(d - 0.01, d + 0.01));
    for (const d of [45.6, 46.3, 47, 48, 49.3, 50.8, 52]) degs.push(d, -d);
    degs.sort((a, b) => a - b);

    const deep = photo.standDepthM || 30, rise = photo.standRiseM || 14, tall = photo.skylineM || 42;
    // rings of the shell: [radius, height] for one direction
    const rings = (d) => {
      const o = at(d), a = Math.abs(d), k = Math.min(1, Math.max(0, (a - 45) / 12)), r1 = o.r + deep, y1 = o.h + rise;
      const back = r1 + 1 + k * Math.max(0, 155 - r1);
      const list = [[o.r, 0], [o.r, o.h], [o.r + 1.5, o.h + 0.2], [r1, y1], [back, y1 - k * 4], [back + 1, y1 + tall]];
      if (park.dome) list.push([70, 66], [0.5, 74]); else list.push([330, 250]);
      return list;
    };
    const ZONES = [0, 1, 1, 1, 2, 2, 2]; // wall, ledge, seats, ground behind, skyline, sky or roof
    const sweep = (from, to) => {
      const pos = [], zone = [], idx = [];
      degs.forEach((d, i) => {
        const R = rings(d);
        for (let k = from; k < Math.min(to, R.length - 1); k++) {
          for (const [r, h] of [R[k], R[k + 1]]) { pos.push(r * Math.cos(d * DEG), h, r * Math.sin(d * DEG)); zone.push(ZONES[k]); }
        }
        const n = 2 * (Math.min(to, R.length - 1) - from);
        if (i) for (let k = 0; k < n; k += 2) { const b = i * n + k, p = b - n; idx.push(p, p + 1, b, b, p + 1, b + 1); }
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('zone', new T.Float32BufferAttribute(zone, 1));
      g.setIndex(idx);
      return new T.Mesh(g, material());
    };
    const shell = new T.Group();
    shell.add(sweep(0, 5));
    const top = sweep(5, 7);
    if (park.dome) { top.material.side = T.BackSide; } // a roof is seen from inside only
    shell.add(top);

    // The field itself, painted only for the real-seat view
    const pos = [0, 0.04, 0], zone = [0], idx = [];
    degs.forEach((d, i) => { const r = at(d).r; pos.push(r * Math.cos(d * DEG), 0.04, r * Math.sin(d * DEG)); zone.push(0); if (i) idx.push(0, i + 1, i); });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('zone', new T.Float32BufferAttribute(zone, 1)); g.setIndex(idx);
    const field = new T.Mesh(g, material());
    field.material.uniforms = { ...uniforms, wall: { value: col(0x3f7d3f) } };
    return { shell, field };
  }

  // Where to stand and look so the screen shows what the photographer saw.
  function seat(photo, aspect) {
    const [x, y, z, yaw, pitch, , f] = photo.cam;
    // look at the middle of the picture, also when its top was cropped off
    const mid = photo.cy === undefined ? 0 : photo.cy - photo.asp / 2;
    const pit = photo.kind === 'cyl' ? Math.atan(pitch / f) : pitch + Math.atan(mid / f);
    const full = photo.kind === 'cyl' ? 2 * Math.atan((photo.asp / 2) / f) : 2 * Math.atan(photo.asp / 2 / f);
    const wide = photo.kind === 'cyl' ? 78 * DEG : 2 * Math.atan(0.5 / f);
    const fov = Math.min(full * (photo.kind === 'cyl' ? 0.8 : 0.9), 2 * Math.atan(Math.tan(wide / 2) * 0.88 / aspect));
    return { pos: [x, y, z], look: [x + 80 * Math.cos(yaw) * Math.cos(pit), y + 80 * Math.sin(pit), z + 80 * Math.sin(yaw) * Math.cos(pit)], fov: fov / DEG };
  }

  const api = { build, seat, outline };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.ParkShell = api;
})(typeof self !== 'undefined' ? self : this);
