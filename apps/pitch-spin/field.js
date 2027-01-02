'use strict';
/* Three balls thrown together: cards, controls and timing. The picture itself is drawn by field-view.js, started when the section is near the screen. */
(() => {
  const PL = window.PitchUI, P = window.PitchPhysics, $ = (id) => document.getElementById(id);
  if (!$('field')) return;
  const { unit } = P.vec;

  const st = { useMeasured: true, elev: 0, azim: 0, hand: 'R', aim: 'real', slow: 10, playing: false, t: 0, paused02: false, view: 'batter', swingAt: null };
  const CSS = { A: '#e5484d', B: '#2f6fdb', C: '#1f9d55' };
  const balls = [{ id: 'A', on: true, src: 'sinker' }, { id: 'B', on: true, src: 'changeup' }, { id: 'C', on: true, src: 'fourSeam' }].map((b) => ({ ...b, relH: 1.78, relS: 0.55, ext: 1.74 }));
  function loadLeague(b, k) { const p = P.PRESETS[k]; Object.assign(b, { src: k, kph: p.speedKmh, rpm: p.rpm, tilt: st.hand === 'R' ? p.tilt : (12 - p.tilt) % 12, gyro: +PL.gyroFromEff(p.efficiency).toFixed(1), name: null, typeKey: k }); }
  const measuredOf = (b) => { if (b.src === 'custom') return null; const [x, v] = P.PRESETS[b.src].observed, h = -x; return { v, h: st.hand === 'R' ? h : -h }; };
  balls.forEach((b) => loadLeague(b, b.src));

  function simulate(b) {
    const eff = PL.effFromGyro(b.gyro);
    const res = P.simulate({ rho: PL.rho, hand: st.hand, speedKmh: b.kph, rpm: b.rpm, tilt: b.tilt, efficiency: eff, release: PL.releaseOf(st.hand, b.relH, b.relS, b.ext), target: { x: 0, z: 0.76 },
      aimMode: st.aim, pitchType: b.typeKey, elevationDeg: st.elev, azimuthDeg: st.azim,
      measured: (st.useMeasured && measuredOf(b)) || undefined });
    const wh = res.spinRate > 0 ? unit(res.omega) : unit(res.transverseAxis);
    return { eff, active: b.rpm * eff, rate: res.spinRate, omegaHat: wh, axisXYZ: [-wh[1], wh[2], -wh[0]], real: { path: res.path }, ghost: { path: res.ghostPath },
      time: res.flightTime, plate: res.plate, plateKmh: res.plateSpeedKmh, vb: res.releaseMovementCm.z, hb: -res.releaseMovementCm.x,
      angles: res.angles, ground: res.ground, call: P.zoneCall(res), measured: res.measured, pred: { vb: res.predictedMovementCm.z, hb: -res.predictedMovementCm.x }, liftScale: res.liftScale };
  }

  /* ---------- cards ---------- */
  const options = '<optgroup label="大聯盟平均">' + Object.entries(P.PRESETS).map(([k, p]) => `<option value="${k}">${p.name}　${p.speedKmh} km/h</option>`).join('') + '</optgroup><option value="custom">自訂（自己輸入／從上方送來）</option>';
  const T = PL.term;
  for (const b of balls) {
    const el = document.createElement('article');
    el.className = 'fcard'; el.style.setProperty('--c', CSS[b.id]); el.id = 'fcard-' + b.id;
    el.innerHTML = `
      <div class="fc-head"><span class="fc-name"><i></i>球 ${b.id}</span><select data-k="src" aria-label="球 ${b.id} 資料來源">${options}</select><label><input type="checkbox" data-k="on" checked>顯示</label></div>
      <div class="fc-grid in">
        <div>${T('kph')}<input type="number" class="num" data-k="kph" min="60" max="170" step="0.1" inputmode="decimal"><small>kph</small></div>
        <div>${T('rpm')}<input type="number" class="num" data-k="rpm" min="0" max="3500" step="1" inputmode="numeric"><small>rpm</small></div>
        <div>${T('clock', '轉軸')}<input type="text" class="num" data-k="clock" inputmode="numeric" aria-label="轉軸幾點鐘"><span class="fc-steps"><button type="button" data-step="-0.25">−15</button><button type="button" data-step="0.25">+15</button></span></div>
        <div>${T('gyro', '陀螺')}<input type="number" class="num" data-k="gyro" min="0" max="90" step="0.1" inputmode="decimal"><small>°</small></div>
      </div>
      <input type="range" class="fc-gyro" data-k="gyroR" min="0" max="90" step="0.1" aria-label="陀螺角滑桿">
      <div class="fc-grid auto">
        <div>${T('active', '啟用中')}<b data-o="active"></b></div>
        <div>${T('eff')}<b data-o="eff"></b></div>
        <div class="span2">${T('vec')}<b data-o="vec" class="fc-vec"></b></div>
      </div>
      <div class="fc-grid out">
        <div>${T('vb', '垂直')}<b data-o="vb"></b></div>
        <div>${T('hb', '水平')}<b data-o="hb"></b></div>
        <div><span class="term plain">到本壘</span><b data-o="time"></b></div>
        <div><span class="term plain">進壘球速</span><b data-o="pkph"></b></div>
      </div>
      <div class="fc-release">
        <div><span class="term plain">出手</span><select data-k="slot" aria-label="球 ${b.id} 出手方式">${PL.SLOTS.map((s) => `<option value="${s.key}">${s.name}</option>`).join('')}<option value="custom">自訂</option></select></div>
        <div>${T('relH', '高度')}<input type="number" class="num" data-k="relH" min="0.5" max="2.3" step="0.01" inputmode="decimal"></div>
        <div>${T('relS', '左右')}<input type="number" class="num" data-k="relS" min="0" max="1.3" step="0.01" inputmode="decimal"></div>
        <div>${T('ext', '延伸')}<input type="number" class="num" data-k="ext" min="0.8" max="2.4" step="0.01" inputmode="decimal"></div>
      </div>
      <p class="fc-angle" data-o="angle"></p>
      <p class="fc-actual" data-o="actual"></p>`;
    $('f-cards').appendChild(el);
    b.el = el;
    const q = (s) => el.querySelector(s);
    b.q = q;
    q('[data-k=src]').addEventListener('change', (e) => { const v = e.target.value; if (v === 'custom') b.src = 'custom'; else loadLeague(b, v); fill(b); recompute(true); });
    q('[data-k=on]').addEventListener('change', (e) => { b.on = e.target.checked; recompute(true); });
    const custom = () => { b.src = 'custom'; b.name = null; q('[data-k=src]').value = 'custom'; };
    const num = (k, lo, hi) => q(`[data-k=${k}]`).addEventListener('input', (e) => {
      const v = Number(e.target.value), ok = e.target.value !== '' && v >= lo && v <= hi;
      e.target.classList.toggle('bad', !ok); if (!ok) return;
      b[k] = v; custom(); if (k === 'gyro') q('[data-k=gyroR]').value = v; recompute(false);
    });
    num('kph', 60, 170); num('rpm', 0, 3500); num('gyro', 0, 90);
    const relNum = (k, lo, hi) => { const el = q(`[data-k=${k}]`); el.addEventListener('input', (e) => { const v = Number(e.target.value), ok = e.target.value !== '' && v >= lo && v <= hi; e.target.classList.toggle('bad', !ok); if (!ok) return; b[k] = v; q('[data-k=slot]').value = slotOf(b); recompute(false); }); el.addEventListener('change', () => recompute(true)); };
    relNum('relH', 0.5, 2.3); relNum('relS', 0, 1.3); relNum('ext', 0.8, 2.4);
    q('[data-k=slot]').addEventListener('change', (e) => { const s = PL.SLOTS.find((x) => x.key === e.target.value); if (!s) return; Object.assign(b, { relH: s.h, relS: s.s, ext: s.e }); fill(b); recompute(true); });
    q('[data-k=gyroR]').addEventListener('input', (e) => { b.gyro = Number(e.target.value); q('[data-k=gyro]').value = b.gyro; custom(); recompute(false); });
    q('[data-k=clock]').addEventListener('input', (e) => { const t = PL.parseClock(e.target.value); e.target.classList.toggle('bad', t === null); if (t === null) return; b.tilt = t; custom(); recompute(false); });
    q('[data-k=clock]').addEventListener('blur', (e) => { e.target.value = PL.clockText(b.tilt); e.target.classList.remove('bad'); });
    el.querySelectorAll('[data-step]').forEach((btn) => btn.addEventListener('click', () => { b.tilt = (((b.tilt + Number(btn.dataset.step)) % 12) + 12) % 12; q('[data-k=clock]').value = PL.clockText(b.tilt); custom(); recompute(true); }));
    ['kph', 'rpm', 'gyro', 'gyroR', 'clock'].forEach((k) => q(`[data-k=${k}]`).addEventListener('change', () => recompute(true)));
  }
  function slotOf(b) { const s = PL.SLOTS.find((x) => Math.abs(x.h - b.relH) < .005 && Math.abs(x.s - b.relS) < .005 && Math.abs(x.e - b.ext) < .005); return s ? s.key : 'custom'; }
  function fill(b) {
    const q = b.q;
    q('[data-k=src]').value = String(b.src);
    q('[data-k=kph]').value = b.kph; q('[data-k=rpm]').value = b.rpm; q('[data-k=clock]').value = PL.clockText(b.tilt);
    q('[data-k=gyro]').value = b.gyro; q('[data-k=gyroR]').value = b.gyro;
    q('[data-k=relH]').value = b.relH.toFixed(2); q('[data-k=relS]').value = b.relS.toFixed(2); q('[data-k=ext]').value = b.ext.toFixed(2); q('[data-k=slot]').value = slotOf(b);
    b.el.querySelectorAll('.bad').forEach((x) => x.classList.remove('bad'));
  }
  balls.forEach(fill);
  function updateCard(b) {
    const r = b.res, q = (k) => b.el.querySelector(`[data-o=${k}]`);
    b.el.classList.toggle('off', !b.on);
    q('active').innerHTML = `${Math.round(r.active)}<small>rpm</small>`;
    q('eff').innerHTML = `${Math.round(r.eff * 100)}<small>%</small>`;
    q('vec').textContent = `(${r.axisXYZ.map((v) => v.toFixed(2)).join(', ')})`;
    q('vb').innerHTML = `${r.vb.toFixed(1)}<small>cm</small>`;
    q('hb').innerHTML = `${r.hb.toFixed(1)}<small>cm</small>`;
    q('time').innerHTML = `${r.time.toFixed(2)}<small>s</small>`;
    q('pkph').innerHTML = `${r.plateKmh.toFixed(1)}<small>kph</small>`;
    const sg = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
    q('angle').innerHTML = `${T('elev', '出手仰角')} ${sg(r.angles.elevation)}°　${T('azim', '偏角')} ${sg(r.angles.azimuth)}°　${st.aim === 'real' ? `（${PL.TYPE_NAME[b.typeKey]}平常的角度）` : ''}　→ <b class="call-${r.call}">${r.call === 'ground' ? `落地（離本壘 ${r.ground.toPlate.toFixed(1)} m）` : r.call === 'strike' ? '好球' : '壞球'}</b>`;
    const act = q('actual');
    if (b.src !== 'custom') {
      const p = measuredOf(b), obsH = p.h, src = '大聯盟平均';
      act.hidden = false;
      act.innerHTML = r.measured
        ? `球路照${src}${st.hand === 'L' ? '（左投鏡像）' : ''}：垂直 <b>${p.v}</b>、水平 <b>${obsH}</b> cm　·　只用轉速預測：${r.pred.vb.toFixed(1)}、${r.pred.hb.toFixed(1)} cm`
        : `${src}：垂直 <b>${p.v}</b>、水平 <b>${obsH}</b> cm`;
    }
    else if (b.name) { act.hidden = false; act.textContent = `從上方 3D 球送來：${b.name}`; }
    else act.hidden = true;
  }

  /* ---------- movement chart ---------- */
  const mv = $('f-move');
  function drawMove() {
    const dpr = Math.min(2, devicePixelRatio || 1), W = mv.clientWidth, H = mv.clientHeight;
    if (!W || !H) return;
    if (mv.width !== Math.round(W * dpr) || mv.height !== Math.round(H * dpr)) { mv.width = Math.round(W * dpr); mv.height = Math.round(H * dpr); }
    const c = mv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const Rr = 70, sc = (Math.min(W, H) / 2 - 22) / Rr, cx = W / 2, cy = H / 2, X = (h) => cx + h * sc, Y = (v) => cy - v * sc;
    c.font = '10.5px sans-serif'; c.lineWidth = 1;
    for (let g = -60; g <= 60; g += 20) {
      c.strokeStyle = g ? '#e6ecee' : '#b8c4ca';
      c.beginPath(); c.moveTo(X(g), Y(-Rr)); c.lineTo(X(g), Y(Rr)); c.moveTo(X(-Rr), Y(g)); c.lineTo(X(Rr), Y(g)); c.stroke();
      c.fillStyle = '#8796a0'; c.textAlign = 'center'; if (g) { c.fillText(g, X(g), cy + 12); c.textAlign = 'right'; c.fillText(g, cx - 4, Y(g) + 3); }
    }
    c.fillStyle = '#5d7080'; c.textAlign = 'left'; c.fillText('← 一壘側', 4, cy - 6); c.textAlign = 'right'; c.fillText('三壘側 →', W - 4, cy - 6);
    c.textAlign = 'left'; c.fillText('↑ 掉得少（cm）', cx + 4, 12);
    for (const b of balls) {
      if (!b.on || !b.res) continue;
      const col = CSS[b.id], cl = (v) => Math.max(-Rr, Math.min(Rr, v));
      if (b.src !== 'custom') {
        const p = measuredOf(b), obsH = p.h;
        c.strokeStyle = col; c.lineWidth = 2.4; c.beginPath(); c.arc(X(cl(obsH)), Y(cl(p.v)), 8, 0, 2 * Math.PI); c.stroke();
        c.setLineDash([3, 3]); c.lineWidth = 1.2; c.beginPath(); c.moveTo(X(cl(obsH)), Y(cl(p.v))); c.lineTo(X(cl(b.res.hb)), Y(cl(b.res.vb))); c.stroke(); c.setLineDash([]);
      }
      c.fillStyle = col; c.beginPath(); c.arc(X(cl(b.res.hb)), Y(cl(b.res.vb)), 7, 0, 2 * Math.PI); c.fill();
      c.fillStyle = '#fff'; c.font = 'bold 10px sans-serif'; c.textAlign = 'center'; c.fillText(b.id, X(cl(b.res.hb)), Y(cl(b.res.vb)) + 3.5); c.font = '10.5px sans-serif';
    }
  }

  /* ---------- full screen ---------- */
  const fs = PL.fullscreenLab($('field-wrap'), [
    { el: $('fcard-A'), title: '球 A', icon: '🔴', place: { left: 12, top: 60, width: 330 }, open: true },
    { el: $('fcard-B'), title: '球 B', icon: '🔵', place: { left: 354, top: 60, width: 330 }, open: false },
    { el: $('fcard-C'), title: '球 C', icon: '🟢', place: { left: 696, top: 60, width: 330 }, open: false },
    { el: $('f-move-win'), title: '位移圖', icon: '📈', place: { right: 12, bottom: 12, width: 320 }, open: true },
    { el: $('f-opts'), title: '選項', icon: '⚙', place: { right: 12, top: 60, width: 300 }, open: false }
  ], { title: '3D 球場 · 三顆球比較' });
  $('fs-field').addEventListener('click', () => { fs.toggle(true); boot(); });

  /* ---------- the field (lazy) ---------- */
  let booting = false, recompute = () => { balls.forEach((b) => { b.res = simulate(b); updateCard(b); }); drawMove(); };
  recompute();
  function boot() {
    if (booting) return; booting = true;
    try { initScene(); $('field-loading').hidden = true; } catch (e) { console.warn(e); $('field-loading').textContent = '3D 球場載入失敗：這台裝置的瀏覽器可能沒有開啟 3D 繪圖。'; booting = false; }
  }
  if (window.IntersectionObserver) new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) boot(); }, { rootMargin: '600px' }).observe($('field'));
  else boot();
  window.addEventListener('field-send', () => { boot(); takeQueue(); });
  window.addEventListener('air-change', () => recompute(true));
  function takeQueue() {
    const q = window.__fieldQueue || []; window.__fieldQueue = [];
    for (const [id, p] of q) {
      const b = balls.find((x) => x.id === id); if (!b) continue;
      Object.assign(b, { kph: p.kph, rpm: p.rpm, tilt: p.tilt, gyro: +(+p.gyro).toFixed(1), src: 'custom', name: p.name, on: true, typeKey: p.typeKey || b.typeKey });
      if (p.relH != null) Object.assign(b, { relH: p.relH, relS: p.relS, ext: p.ext });
      b.q('[data-k=on]').checked = true; fill(b);
    }
    if (q.length) recompute(true);
  }

  function initScene() {
    const stageEl = $('field-stage');
    const size = () => (fs.isOn() ? [innerWidth, innerHeight] : [stageEl.clientWidth, Math.round(stageEl.clientWidth < 600 ? 460 : Math.min(620, stageEl.clientWidth * 0.56))]);
    const view = new window.FieldView(stageEl, CSS), own = () => st.view === 'batter'; view.resize(...size());
    const AXIS = (a) => [a[0], a[2], -a[1]]; // ball axes -> scene axes
    const at = (path, t) => { if (t >= path[path.length - 1].t) return path[path.length - 1].p; let i = 1; while (path[i].t < t) i++; const a = path[i - 1], c = path[i], u = (t - a.t) / (c.t - a.t); return [0, 1, 2].map((k) => a.p[k] + (c.p[k] - a.p[k]) * u); };
    const draw = () => {
      const on = balls.filter((b) => b.on), a = on[0] || balls[0];
      view.render({ t: st.t, hand: st.hand, armAngle: Math.atan2(a.relH - 1.45, Math.max(0.05, a.relS - 0.15)) * 180 / Math.PI, swingAt: st.swingAt, done: ended,
        show: { path: $('f-trail').checked, axis: $('f-axis').checked, ghost: $('f-ghost').checked, dist: $('f-markers').checked },
        balls: on.map((b) => ({ id: b.id, path: b.res.real.path, ghost: b.res.ghost.path, time: b.res.time, rate: b.res.rate, axis: AXIS(b.res.omegaHat) })) });
    };
    view.loadPeople().then(draw).catch((e) => console.warn('人物模型讀不到', e));
    const swing = () => {
      if (ended || (!st.playing && st.t === 0)) { throwAll(); return; }
      if (st.swingAt !== null) return;
      st.swingAt = st.t; st.playing = true; $('f-pause').textContent = '❚❚ 暫停'; $('f-pause-note').style.display = 'none'; $('f-swing').disabled = true;
    };
    const swingResult = () => {
      if (st.swingAt === null) return '沒有揮棒。再投一次，試試看什麼時候要揮？';
      return '揮棒時機　' + balls.filter((b) => b.on).map((b) => { const j = window.FieldView.judge(st.swingAt + window.FieldView.SWING, b.res), s = Math.abs(j.late).toFixed(2); return `球 ${b.id}：${j.call === 'hit' ? '剛好' : j.call === 'early' ? `早了 ${s} 秒` : `晚了 ${s} 秒`}`; }).join('　');
    };
    $('f-swing').addEventListener('click', swing);
    // hitter's view: tap to swing; other views: drag to look from another side, Ctrl + wheel (or the wheel in full screen) to come closer
    let drag = null;
    view.el.addEventListener('pointerdown', (e) => { if (own()) { swing(); return; } drag = [e.clientX, e.clientY]; view.el.setPointerCapture(e.pointerId); });
    view.el.addEventListener('pointermove', (e) => { if (!drag) return; view.orbit((e.clientX - drag[0]) * 0.006, (e.clientY - drag[1]) * -0.005); drag = [e.clientX, e.clientY]; draw(); });
    ['pointerup', 'pointercancel'].forEach((k) => view.el.addEventListener(k, () => { drag = null; }));
    view.el.addEventListener('wheel', (e) => { if (own() || !(e.ctrlKey || fs.isOn())) return; e.preventDefault(); view.orbit(0, 0, Math.exp(e.deltaY * 0.001)); draw(); }, { passive: false });
    const setView = (k) => {
      st.view = k; view.setSeat(k); stageEl.classList.toggle('batter-on', own());
      ['f-axis', 'f-ghost', 'f-markers'].forEach((id) => { $(id).disabled = own(); });
      $('f-pause-note').style.display = 'none';
      document.querySelectorAll('#f-views button').forEach((x) => x.classList.toggle('on', x.dataset.view === k));
    };
    $('f-views').addEventListener('click', (e) => { const btn = e.target.closest('button'); if (btn) { setView(btn.dataset.view); draw(); } });

    let maxT = 1, ended = false;
    const hud = () => {
      const L = [`t = ${st.t.toFixed(3)} s${st.slow > 1 ? `（放慢 ${st.slow} 倍）` : ''}`];
      for (const b of balls) if (b.on) { const r = b.res; L.push(`球 ${b.id}  ${st.t >= r.time ? (r.ground ? `落地：離本壘 ${r.ground.toPlate.toFixed(1)} m` : `到本壘 ${r.time.toFixed(2)} s　進壘高 ${r.plate[2].toFixed(2)} m　${r.call === 'strike' ? '好球' : '壞球'}`) : `距本壘 ${Math.max(0, at(r.real.path, st.t)[1] - P.PLATE_Y).toFixed(1)} m`}`); }
      $('f-hud').textContent = L.join('\n');
    };
    const throwAll = () => {
      st.t = 0; st.playing = true; st.paused02 = false; ended = false; st.swingAt = null; $('f-swing').disabled = false; $('f-pause-note').style.display = 'none'; $('f-pause').textContent = '❚❚ 暫停';
    };
    recompute = (replay) => {
      for (const b of balls) { b.res = simulate(b); updateCard(b); }
      maxT = Math.max(0.3, ...balls.filter((b) => b.on).map((b) => b.res.time));
      drawMove();
      if (replay) throwAll(); else hud();
      draw();
    };
    let last = performance.now();
    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!st.playing) return;
      const t0 = st.t; let t1 = t0 + dt / st.slow;
      if ($('f-pause02').checked && !st.paused02 && t0 < 0.2 && t1 >= 0.2) {
        t1 = 0.2; st.paused02 = true; st.playing = false;
        const activeBalls = balls.filter((b) => b.on);
        let noteText = 't = 0.2 s 暫停：這時候打者必須決定要不要揮棒了';
        if (activeBalls.length >= 2) {
          let d02 = 0, dEnd = 0;
          for (let i = 0; i < activeBalls.length; i++) {
            for (let j = i + 1; j < activeBalls.length; j++) {
              const pA = at(activeBalls[i].res.real.path, 0.2), pB = at(activeBalls[j].res.real.path, 0.2);
              d02 = Math.max(d02, Math.hypot(pA[0] - pB[0], pA[2] - pB[2])); // side to side and up-down, which is all the hitter can see
              const eA = activeBalls[i].res.plate, eB = activeBalls[j].res.plate;
              dEnd = Math.max(dEnd, Math.hypot(eA[0] - eB[0], eA[2] - eB[2]));
            }
          }
          noteText = `t = 0.2 s 暫停（揮棒決策點）：在打者眼前最多只差 ${(d02 * 100).toFixed(0)} cm，到本壘會差 ${(dEnd * 100).toFixed(0)} cm。`;
        }
        $('f-pause-note').textContent = noteText;
        $('f-pause-note').style.display = 'block';
        $('f-pause').textContent = '▶ 繼續';
      }
      st.t = t1;
      hud(); draw();
      const over = st.swingAt === null ? maxT + 0.05 : Math.max(maxT + 0.05, st.swingAt + window.FieldView.SWING + window.FieldView.FOLLOW);
      if (st.t >= over) { st.playing = false; ended = true; draw(); $('f-swing').disabled = false; if (own() || st.swingAt !== null) { $('f-pause-note').textContent = swingResult(); $('f-pause-note').style.display = 'block'; } }
    };
    $('f-play').addEventListener('click', throwAll);
    $('f-pause').addEventListener('click', () => {
      if (ended) { throwAll(); return; }
      st.playing = !st.playing; if (st.playing) $('f-pause-note').style.display = 'none';
      $('f-pause').textContent = st.playing ? '❚❚ 暫停' : '▶ 繼續';
    });
    $('f-slow').addEventListener('change', (e) => { st.slow = Number(e.target.value); hud(); });
    ['f-trail', 'f-axis', 'f-ghost', 'f-markers'].forEach((id) => $(id).addEventListener('change', draw));
    $('f-measured').addEventListener('change', (e) => { st.useMeasured = e.target.checked; recompute(true); });
    $('f-hand').addEventListener('change', (e) => {
      st.hand = e.target.value;
      for (const b of balls) { b.tilt = ((12 - b.tilt) % 12 + 12) % 12; fill(b); }
      recompute(true);
    });
    $('f-aim').addEventListener('change', (e) => {
      if (e.target.value === 'manual') { const a = balls[0].res.angles; st.elev = +a.elevation.toFixed(2); st.azim = +a.azimuth.toFixed(2); $('f-elev').value = st.elev; $('f-azim').value = st.azim; }
      st.aim = e.target.value; $('f-manual').hidden = st.aim !== 'manual'; recompute(true);
    });
    for (const [k, id, lo, hi] of [['elev', 'f-elev', -10, 15], ['azim', 'f-azim', -8, 8]]) $(id).addEventListener('input', (e) => { const v = Number(e.target.value), ok = e.target.value !== '' && v >= lo && v <= hi; e.target.classList.toggle('bad', !ok); if (ok) { st[k] = v; recompute(false); } });
    ['f-elev', 'f-azim'].forEach((id) => $(id).addEventListener('change', () => recompute(true)));
    const resize = () => { view.resize(...size()); draw(); };
    window.addEventListener('resize', () => { resize(); drawMove(); });
    setView('batter');
    takeQueue();
    recompute(true);
    requestAnimationFrame(frame);
    window.__field = { st, balls, setView, recompute, fs };
  }
  window.addEventListener('resize', drawMove);
  if (window.ResizeObserver) new ResizeObserver(drawMove).observe(mv);
})();
