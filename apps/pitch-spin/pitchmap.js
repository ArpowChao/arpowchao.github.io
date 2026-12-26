'use strict';
/* 球種地圖 + 打者決定時刻：two pitches from the same hand, drawn from league-average speed and movement.
 * Paths use the shared flight model with the measured movement, the same release point and the same release
 * direction, so every difference comes from speed (gravity gets more time) and movement (the push of the air). */
(() => {
  const P = window.PitchPhysics, PL = window.PitchUI, $ = (id) => document.getElementById(id);
  if (!P || !$('pitch-map')) return;
  const KEYS = Object.keys(P.PRESETS);
  const COLOR = { fourSeam: '#1f3140', sinker: '#d97a12', cutter: '#a98a00', slider: '#5f9420', sweeper: '#0f9a85', curveball: '#2f6fdb', changeup: '#d3357f', splitter: '#8248c8' };
  const SHORT = { fourSeam: '四縫線', sinker: '伸卡', cutter: '卡特', slider: '滑球', sweeper: '橫掃', curveball: '曲球', changeup: '變速', splitter: '指叉' };
  // label offset on the map: [dx, dy, anchor]
  const LABEL = { fourSeam: [0, -11, 'middle'], sinker: [-10, -4, 'end'], cutter: [0, -11, 'middle'], slider: [2, 20, 'middle'], sweeper: [0, 20, 'middle'], curveball: [0, 20, 'middle'], changeup: [-10, 7, 'end'], splitter: [9, 16, 'start'] };
  const QUIZ = [['sinker', 'changeup'], ['cutter', 'slider'], ['fourSeam', 'splitter'], ['fourSeam', 'curveball']];
  const PLAYBACK = 6;
  const st = { a: 'sinker', b: 'changeup', quiz: true, phase: 'idle', t: 0, guess: null, swing: 0.175 };

  const cache = {}, pairOf = (a, b) => cache[a + b] || (cache[a + b] = P.leaguePair(a, b));
  let flights = {};
  const at = P.positionAt;
  const pair = (a, b, swing) => P.comparePitches(...pairOf(a, b), swing);
  const shown = () => !st.quiz || st.phase === 'done';
  const nameOf = (id) => (shown() ? `${id}　${P.PRESETS[st[id.toLowerCase()]].name}` : `${id} 球`);

  /* ---------- map (catcher's view, right-handed pitcher) ---------- */
  const svg = $('pm-map'), S = 3.1, X = (v) => v * S, Y = (v) => -v * S;
  function drawMap() {
    let g = '';
    for (let v = -40; v <= 40; v += 20) {
      if (v) g += `<path d="M${X(v)} -150V108M-150 ${Y(v)}H150" stroke="#e6ecee"/><text x="${X(v)}" y="12" class="tick">${Math.abs(v)}</text><text x="-4" y="${Y(v) + 3}" class="tick" text-anchor="end">${Math.abs(v)}</text>`;
    }
    g += '<path d="M0 -150V108M-150 0H150" stroke="#9fb0b8"/><text x="4" y="-141" class="ax">↑ 掉得比較少</text><text x="-4" y="105" class="ax" text-anchor="end">掉得比較多 ↓</text><text x="-150" y="24" class="ax">← 往投手的手臂側</text><text x="150" y="-140" class="ax" text-anchor="end">往手套側 →</text>';
    g += '<circle r="5" fill="#fff" stroke="#5d7080" stroke-width="1.6"/><text x="-8" y="-7" class="ax" text-anchor="end">不轉的球</text>';
    if (shown()) {
      const [p, q] = [st.a, st.b].map((k) => P.PRESETS[k].observed);
      g += `<path d="M${X(p[0])} ${Y(p[1])}L${X(q[0])} ${Y(q[1])}" stroke="#c4472f" stroke-width="2" stroke-dasharray="5 4"/>`;
    }
    for (const k of KEYS) {
      const [h, v] = P.PRESETS[k].observed, id = shown() ? (k === st.a ? 'A' : k === st.b ? 'B' : '') : '', [dx, dy, anchor] = LABEL[k];
      g += `<g class="pm-dot" data-k="${k}" tabindex="0" role="button" aria-label="${P.PRESETS[k].name}${id ? `，目前是 ${id}` : ''}" transform="translate(${X(h)} ${Y(v)})">
        <circle r="17" fill="transparent"/>${id ? '<circle r="12.5" fill="none" stroke="#c4472f" stroke-width="2"/>' : ''}<circle r="8.5" fill="${COLOR[k]}"/>
        ${id ? `<text y="4" text-anchor="middle" class="id">${id}</text>` : ''}<text x="${dx}" y="${dy - (id && dy < 0 && !dx ? 4 : 0) + (id && dy > 10 ? 4 : 0)}" text-anchor="${anchor}" class="nm" fill="${COLOR[k]}">${SHORT[k]}</text></g>`;
    }
    svg.innerHTML = g;
  }
  let nextSlot = 'a';
  function pick(k) {
    if (k === st.a || k === st.b) return;
    st[nextSlot] = k; nextSlot = nextSlot === 'a' ? 'b' : 'a';
    st.quiz = false; restart();
  }
  svg.addEventListener('click', (e) => { const d = e.target.closest('.pm-dot'); if (d) pick(d.dataset.k); });
  svg.addEventListener('keydown', (e) => { const d = e.target.closest('.pm-dot'); if (d && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const k = d.dataset.k; pick(k); const n = svg.querySelector(`[data-k="${k}"]`); if (n) n.focus(); } });

  /* ---------- batter's view ---------- */
  const cv = $('pm-view');
  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pr = PL.catcherView(w, h);
    const hz = pr([0, 90, 0]).y;
    let g = c.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, '#17262f'); g.addColorStop(1, '#2d4a50'); c.fillStyle = g; c.fillRect(0, 0, w, hz);
    g = c.createLinearGradient(0, hz, 0, h); g.addColorStop(0, '#3f7a4a'); g.addColorStop(1, '#569a5c'); c.fillStyle = g; c.fillRect(0, hz, w, h - hz);
    const m = pr([0, 18.4, 0]); c.fillStyle = '#b98a5c'; c.beginPath(); c.ellipse(m.x, m.y, m.s * 2.74, m.s * .45, 0, 0, 7); c.fill();
    const d0 = pr([0, 1.1, 0]); c.beginPath(); c.ellipse(d0.x, d0.y + h * .02, d0.s * 2.6, h * .15, 0, 0, 7); c.fill();
    const rub = [[-.305, 18.36, .254], [.305, 18.36, .254], [.305, 18.5, .254], [-.305, 18.5, .254]].map(pr); c.fillStyle = '#fff'; c.beginPath(); rub.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.fill();
    const R = pr(flights[st.a].path[0].p); c.strokeStyle = 'rgba(245,197,66,.9)'; c.lineWidth = 1.5; c.beginPath(); c.arc(R.x, R.y, 9, 0, 7); c.stroke();
    if (st.phase === 'idle') { c.fillStyle = '#f5c542'; c.font = '600 12.5px sans-serif'; c.textAlign = 'right'; c.fillText('出手點', R.x - 15, R.y + 4); }
    // plate and strike zone
    c.fillStyle = '#fff'; c.beginPath(); [[-.216, .43, 0], [.216, .43, 0], [.216, .216, 0], [0, 0, 0], [-.216, .216, 0]].map(pr).forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); c.fill();
    const z1 = pr([-PL.ZONE.half, P.PLATE_Y, PL.ZONE.high]), z2 = pr([PL.ZONE.half, P.PLATE_Y, PL.ZONE.low]); c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 1.5; c.strokeRect(z1.x, z1.y, z2.x - z1.x, z2.y - z1.y);
    c.fillStyle = 'rgba(255,255,255,.85)'; c.font = '12px sans-serif'; c.textAlign = 'left'; c.fillText('八種球往同一個方向丟', 12, 20);
    // balls (the slower one is behind, so draw the farther one first)
    const list = [['A', st.a], ['B', st.b]].map(([id, k]) => ({ id, k, f: flights[k], p: at(flights[k].path, st.t) })).sort((u, v) => v.p[1] - u.p[1]);
    for (const o of list) {
      const col = shown() ? COLOR[o.k] : '#dfe7ea';
      c.strokeStyle = shown() && o.k !== 'fourSeam' ? col : '#eef3f4'; c.globalAlpha = .75; c.lineWidth = 2.5; c.beginPath();
      for (let i = 0; i <= 60; i++) { const p = pr(at(o.f.path, Math.min(st.t, o.f.flightTime) * i / 60)); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
      c.stroke(); c.globalAlpha = 1;
    }
    for (const o of list) {
      const p = pr(o.p), r = Math.max(3, P.BALL.radius * p.s);
      c.fillStyle = '#fff'; c.strokeStyle = shown() ? COLOR[o.k] : '#6b7c86'; c.lineWidth = 2; c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.fill(); c.stroke();
      if (st.phase === 'done') { c.fillStyle = '#fff'; c.font = '700 15px sans-serif'; c.textAlign = 'center'; c.fillText(o.id, p.x + (o.p[0] < 0 ? -1 : 1) * (r + 10), p.y + 5); }
    }
    // magnifier: the two balls at true relative size and offset when the batter must decide
    if (st.phase === 'decide' || st.phase === 'done') {
      const cmp = pair(st.a, st.b, st.swing), rr = Math.min(w * .17, h * .24), mx = w - rr - 14, my = rr + 14, k = rr / .17;
      c.fillStyle = 'rgba(13,24,31,.88)'; c.strokeStyle = '#f5c542'; c.lineWidth = 2; c.beginPath(); c.arc(mx, my, rr, 0, 7); c.fill(); c.stroke();
      const mid = [(cmp.decideA[0] + cmp.decideB[0]) / 2, (cmp.decideA[2] + cmp.decideB[2]) / 2];
      [['B', st.b, cmp.decideB], ['A', st.a, cmp.decideA]].forEach(([id, key, p]) => {
        const x = mx + (p[0] - mid[0]) * k, y = my - (p[2] - mid[1]) * k;
        c.globalAlpha = .85; c.fillStyle = '#f6f3ea'; c.strokeStyle = shown() ? COLOR[key] : '#7b8a92'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, P.BALL.radius * k, 0, 7); c.fill(); c.stroke(); c.globalAlpha = 1;
        const s = id === 'A' ? -1 : 1; c.fillStyle = '#1f3140'; c.font = '700 13px sans-serif'; c.textAlign = 'center'; c.fillText(id, x + s * P.BALL.radius * k * .45, y + 5);
      });
      c.fillStyle = '#f5c542'; c.font = '600 12px sans-serif'; c.textAlign = 'center'; c.fillText(`差 ${(cmp.decideGapM * 100).toFixed(cmp.decideGapM < .1 ? 1 : 0)} 公分`, mx, my + rr * .82);
      c.fillStyle = '#e8eef0'; c.font = '11.5px sans-serif'; c.fillText('決定揮棒時（放大）', mx, my + rr + 16);
    }
  }

  /* ---------- text around the view ---------- */
  function sync() {
    const cmp = pair(st.a, st.b, st.swing), ask = $('pm-ask'), done = st.phase === 'done', A = P.PRESETS[st.a], B = P.PRESETS[st.b];
    document.querySelectorAll('#pm-pairs button').forEach((b) => b.classList.toggle('active', st.quiz && b.dataset.pair === `${st.a},${st.b}`));
    $('pm-guess').hidden = !(st.phase === 'decide' && st.quiz);
    $('pm-go').textContent = st.phase === 'idle' ? '▶ 投這兩球' : st.phase === 'decide' ? '▶ 看它們進壘' : done ? '↺ 再投一次' : '投球中…';
    $('pm-go').disabled = st.phase === 'fly' || st.phase === 'fly2';
    const low = flights[st.a].plate[2] < flights[st.b].plate[2] ? 'A' : 'B';
    ask.textContent = st.phase === 'decide' ? (st.quiz ? '現在就要決定揮不揮。哪一顆會掉下去？' : '打者現在就要決定揮不揮。')
      : done ? (st.guess ? `${st.guess === low ? '看對了' : '被騙了'}：掉下去的是 ${low}，${P.PRESETS[low === 'A' ? st.a : st.b].name}。` : `${nameOf('A')}，${nameOf('B')}`)
        : '同一隻手，往同一個方向投出兩顆球。';
    $('pm-out').classList.toggle('on', done);
    const set = (id, v) => { $(id).textContent = done ? v : '？'; };
    $('pm-gap0').textContent = done || st.phase === 'decide' ? `${(cmp.decideGapM * 100).toFixed(cmp.decideGapM < .1 ? 1 : 0)} 公分` : '？';
    set('pm-gap1', `${(cmp.plateGapM * 100).toFixed(0)} 公分`);
    set('pm-late', `${(Math.abs(cmp.lateS) * 1000).toFixed(0)} 毫秒`);
    const dv = Math.abs(A.speedKmh - B.speedKmh), dh = Math.abs(A.observed[0] - B.observed[0]), dz = Math.abs(A.observed[1] - B.observed[1]);
    $('pm-why').textContent = done ? `共軌到本壘前 ${cmp.tunnelM.toFixed(1)} 公尺。三個線索：球速差 ${dv} km/h，左右差 ${dh} 公分，上下差 ${dz} 公分。${dv >= 8 && dz < 15 ? '球慢，重力多拉一段時間，也會讓球掉得更低。' : ''}` : '';
    drawTunnel(cmp); drawMap(); draw();
  }
  // The two flights as bands one ball wide: overlapping = still one path to the batter, forked = he can tell them apart.
  function drawTunnel(cmp) {
    const box = $('pm-tunnel'), el = $('pm-tunnel-svg'); box.hidden = st.phase !== 'done'; if (box.hidden) return;
    const W = Math.max(280, box.clientWidth), H = 122, L = 8, R = W - 8, mid = 58, [fa, fb] = pairOf(st.a, st.b), D = 2 * P.BALL.radius;
    const first = fa.flightTime <= fb.flightTime ? fa : fb, far = Math.min(fa.path[0].p[1], fb.path[0].p[1]) - P.PLATE_Y;
    const x = (m) => R - (R - L) * m / far, pts = [];
    for (let i = 0; i <= 80; i++) { const m = far * (1 - i / 80); pts.push([x(m), P.pathGap(fa, fb, m + P.PLATE_Y)]); }
    const top = pts[pts.length - 1][1], k = Math.min(110, 80 / (top + D)), up = flights[st.a].plate[2] >= flights[st.b].plate[2] ? 1 : -1;
    const line = (s) => pts.map(([px, g], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${(mid - s * up * g * k / 2).toFixed(1)}`).join('');
    const xt = x(cmp.tunnelM), xd = x(at(first.path, cmp.decideS)[1] - P.PLATE_Y), band = (s, key) => `<path d="${line(s)}" fill="none" stroke="${COLOR[key]}" stroke-width="${(D * k).toFixed(1)}" opacity=".62"/>`;
    const right = xd > W * .7;
    el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.setAttribute('aria-label', `共軌到本壘前 ${cmp.tunnelM.toFixed(1)} 公尺`);
    el.innerHTML = `<rect x="${L}" y="14" width="${(xt - L).toFixed(1)}" height="88" rx="6" fill="#f5c542" opacity=".28"/><text x="${L + 8}" y="30" class="on">共軌</text>${xt < R - 40 ? `<text x="${R - 4}" y="${top * k > 45 ? 62 : 30}" text-anchor="end" class="off">分開</text>` : ''}`
      + band(1, st.a) + band(-1, st.b)
      + `<path d="M${xd.toFixed(1)} 14V102" stroke="#c4472f" stroke-width="1.6" stroke-dasharray="4 3"/><text x="${(xd + (right ? -5 : 5)).toFixed(1)}" y="98" text-anchor="${right ? 'end' : 'start'}" class="cut">打者決定</text>`
      + `<text x="${L}" y="117" class="ax">出手</text><text x="${R}" y="117" text-anchor="end" class="ax">本壘</text>`;
  }
  function restart() { const [fa, fb] = pairOf(st.a, st.b); flights = { [st.a]: fa, [st.b]: fb }; Object.assign(st, { phase: 'idle', t: 0, guess: null }); sync(); }
  function cont() { st.phase = 'fly2'; sync(); }
  $('pm-go').addEventListener('click', () => {
    if (st.phase === 'decide') { cont(); return; }
    restart(); st.phase = 'fly'; sync();
  });
  $('pm-guess').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { st.guess = b.dataset.g; cont(); } });
  $('pm-pairs').innerHTML = QUIZ.map((q, i) => `<button type="button" data-pair="${q}">第 ${i + 1} 組</button>`).join('');
  $('pm-pairs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; [st.a, st.b] = b.dataset.pair.split(','); st.quiz = true; restart(); });
  $('pm-swing').addEventListener('input', (e) => { st.swing = Number(e.target.value); $('pm-swing-out').textContent = `進壘前 ${st.swing.toFixed(3)} 秒`; rank(); restart(); });

  function rank() {
    const rows = [];
    KEYS.forEach((a, i) => KEYS.slice(i + 1).forEach((b) => rows.push({ a, b, c: pair(a, b, st.swing) })));
    rows.sort((u, v) => u.c.decideGapM - v.c.decideGapM);
    $('pm-rank').innerHTML = '<tr><th>球種</th><th>決定時</th><th>共軌到</th><th>進壘時</th><th>到達差</th></tr>' + rows.map((r) => `<tr><td>${SHORT[r.a]} × ${SHORT[r.b]}</td><td>${(r.c.decideGapM * 100).toFixed(1)}</td><td>${r.c.tunnelM.toFixed(1)}</td><td>${(r.c.plateGapM * 100).toFixed(0)}</td><td>${(Math.abs(r.c.lateS) * 1000).toFixed(0)}</td></tr>`).join('');
  }

  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (st.phase !== 'fly' && st.phase !== 'fly2') return;
    st.t += dt / PLAYBACK;
    const cmp = pair(st.a, st.b, st.swing), end = Math.max(flights[st.a].flightTime, flights[st.b].flightTime);
    if (st.phase === 'fly' && st.t >= cmp.decideS) { st.t = cmp.decideS; st.phase = 'decide'; sync(); } else if (st.t >= end) { st.t = end; st.phase = 'done'; sync(); } else draw();
  }
  if (window.ResizeObserver) new ResizeObserver(() => { draw(); drawTunnel(pair(st.a, st.b, st.swing)); }).observe(cv); else window.addEventListener('resize', draw);
  rank(); restart(); requestAnimationFrame(frame);
  window.__pitchMap = { st, pairOf };
})();
