// 105 班抽籤＋實際座位圖（共用：獨立抽籤頁、老師投影頁）
// window.SeatDraw.mount(root, { names, groups, key, scopes?, onView? })
//   scopes()：回傳 [{ id, label, seats:Set(座號) }]，可只抽「已送出某一題」的人
//   onView(seat, scopeId)：抽到的人有作答時，按「看他的作答」
(() => {
  'use strict';
  // 依黑板上的座位圖：上排 A、B、（空）、C 三張桌；下排 X（不用）、D、E、F；每張桌左右各坐一組
  const TABLES = [
    [{ L: 5, R: null }, { L: 4, R: 3 }, null, { L: 2, R: 1 }],
    [{ L: null, R: null, x: true }, { L: 11, R: 10 }, { L: 9, R: 8 }, { L: 7, R: 6 }]
  ];
  const CSS = `
.sd{--sd-ink:#153f4d;--sd-muted:#6b8790;--sd-line:#e4dcc8;--sd-teal:#087c91;--sd-tsoft:#e3f3f5;--sd-gold:#e9b93a;--sd-gsoft:#fff3cf;color:var(--sd-ink);font-family:"Microsoft JhengHei","Noto Sans TC",sans-serif}
.sd button{font:inherit;cursor:pointer;border:2px solid var(--sd-line);background:#fff;color:var(--sd-ink);border-radius:12px;padding:6px 12px;min-height:40px}
.sd button:hover:not(:disabled){border-color:var(--sd-teal)}.sd button:disabled{opacity:.4;cursor:default}
.sd .sd-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:14px}
.sd .sd-tools label{display:flex;align-items:center;gap:5px;cursor:pointer}.sd .sd-tools input{width:17px;height:17px;accent-color:var(--sd-teal)}
.sd .sd-tools select{font:inherit;font-size:14px;padding:6px 8px;border:2px solid var(--sd-line);border-radius:10px;max-width:260px}
.sd .sd-main{display:grid;grid-template-columns:minmax(300px,.8fr) minmax(0,1.4fr);gap:18px;margin-top:12px;align-items:start}
.sd .sd-draws{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.sd .sd-draws button{font-size:18px;font-weight:700;min-height:62px;border-radius:16px;white-space:nowrap;padding:6px 8px}
.sd .sd-go{background:var(--sd-teal)!important;border-color:var(--sd-teal)!important;color:#fff!important}
.sd .sd-res{margin-top:12px;min-height:280px;border-radius:20px;background:var(--sd-gsoft);border:3px dashed var(--sd-gold);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:4px;text-align:center}
.sd .sd-res .ic{font-size:38px;line-height:1}.sd .sd-res .hint{color:var(--sd-muted);font-size:17px}
.sd .sd-res .big{font-size:68px;font-weight:800;line-height:1.15;letter-spacing:.05em}
.sd .sd-res .sub{font-size:24px;color:var(--sd-teal);font-weight:700}
.sd .sd-res .mem{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px}
.sd .sd-res .mem span{background:#fff;border:2px solid var(--sd-gold);border-radius:999px;padding:3px 14px;font-size:22px;font-weight:700}
.sd .sd-res .mem span.out{opacity:.35;text-decoration:line-through}
.sd .sd-res.rolling .big{color:var(--sd-muted)}.sd .sd-res.done{animation:sdpop .45s ease-out}
.sd .sd-res .view{margin-top:8px;background:var(--sd-teal);color:#fff;border-color:var(--sd-teal);font-size:17px}
@keyframes sdpop{0%{transform:scale(.93)}60%{transform:scale(1.04)}100%{transform:scale(1)}}
.sd .sd-counts{margin-top:10px;font-size:13px;color:var(--sd-muted);text-align:center}
.sd .sd-room{background:#fff;border:2px solid var(--sd-line);border-radius:22px;padding:12px 14px}
.sd .sd-front{text-align:center;font-size:13px;color:var(--sd-muted);letter-spacing:.4em;background:#f3efe4;border-radius:8px;padding:3px 0;margin:0 0 12px}
.sd .sd-rows{display:grid;gap:22px}
.sd .sd-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.sd .sd-tb{display:grid;grid-template-columns:minmax(0,1fr) 26px minmax(0,1fr);gap:4px;align-items:stretch}
.sd .sd-tb .desk{background:repeating-linear-gradient(0deg,#e8cf9a 0 6px,#efd9a8 6px 12px);border:2px solid #c9a865;border-radius:6px;min-height:118px}
.sd .sd-tb.x .desk{background:#f2f0ea;border-color:#ddd8cc;display:flex;align-items:center;justify-content:center;color:#c3bba8;font-weight:700}
.sd .sd-side{display:flex;flex-direction:column;gap:3px;border-radius:10px;padding:3px;transition:.2s}
.sd .sd-side h4{margin:0;text-align:center;font-size:13px;color:var(--sd-teal)}
.sd .sd-side.hit{background:var(--sd-gsoft);box-shadow:0 0 0 3px var(--sd-gold)}
.sd .sd-side.used h4::after{content:" ✓";color:var(--sd-gold)}
.sd .chip{position:relative;display:block;width:100%;border:0!important;background:var(--sd-tsoft);border-radius:9px;padding:2px 3px;min-height:30px;font-size:14px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sd .chip b{font-weight:400;color:var(--sd-muted);font-size:11px;margin-right:2px}
.sd .chip.used{background:#ece4cf;color:#9a8a68}.sd .chip.out{background:#f1f1f1;color:#aaa;text-decoration:line-through}
.sd .chip.hit{background:var(--sd-gold);color:var(--sd-ink);font-weight:700}
.sd .chip.dim{opacity:.4}
.sd .chip i{position:absolute;right:4px;top:4px;width:7px;height:7px;border-radius:50%;background:var(--sd-teal)}
.sd .sd-note{font-size:12px;color:var(--sd-muted);margin:8px 2px 0}
.sd dialog{border:2px solid var(--sd-line);border-radius:18px;padding:20px;max-width:500px;width:92vw;color:var(--sd-ink)}
.sd dialog textarea{width:100%;height:280px;font:15px/1.7 Consolas,monospace;border:1px solid var(--sd-line);border-radius:10px;padding:10px}
.sd dialog .btns{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}.sd dialog .err{color:#c2412d;font-size:13px;min-height:18px}
@media(max-width:1000px){.sd .sd-main{grid-template-columns:minmax(0,1fr)}.sd .sd-res .big{font-size:52px}}
@media(max-width:600px){.sd .sd-row{grid-template-columns:repeat(2,minmax(0,1fr))}.sd .sd-draws{grid-template-columns:minmax(0,1fr)}}
`;
  function mount(root, opt) {
    if (!document.getElementById('sd-css')) { const st = document.createElement('style'); st.id = 'sd-css'; st.textContent = CSS; document.head.append(st); }
    const NAMES = opt.names, DEFAULT = opt.groups, KEY = opt.key || 'seatdraw-v1';
    const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (_) { return {}; } };
    const sv = load();
    const S = { groups: sv.groups || DEFAULT, out: new Set(sv.out || []), used: new Set(sv.used || []), usedG: new Set(sv.usedG || []),
      norep: sv.norep !== false, sound: sv.sound !== false, flip: !!sv.flip, scope: 'all', curG: null, hitP: null, busy: false };
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ groups: S.groups, out: [...S.out], used: [...S.used], usedG: [...S.usedG], norep: S.norep, sound: S.sound, flip: S.flip })); } catch (_) {} };
    const pad = n => String(n).padStart(2, '0'), nm = n => NAMES[n] || ('座號 ' + n);
    const groupOf = n => +Object.keys(S.groups).find(g => S.groups[g].includes(n));
    root.classList.add('sd');
    root.innerHTML = `
<div class="sd-tools">
  ${opt.scopes ? '<label>抽籤範圍 <select data-k="scope"></select></label>' : ''}
  <label><input type="checkbox" data-k="norep"> 抽過的不再抽</label>
  <label><input type="checkbox" data-k="sound"> 聲音</label>
  <label><input type="checkbox" data-k="flip"> 從學生方向看</label>
  <button type="button" data-a="reset">↺ 重新開始</button>
  <button type="button" data-a="edit">✎ 編輯分組</button>
</div>
<div class="sd-main">
  <div>
    <div class="sd-draws">
      <button type="button" class="sd-go" data-a="g">抽一組</button>
      <button type="button" class="sd-go" data-a="p">抽一個人</button>
      <button type="button" data-a="gp" disabled>這組抽一人</button>
    </div>
    <div class="sd-res" aria-live="polite"><div class="ic">🐥</div><div class="hint">按上面的按鈕開始抽</div></div>
    <div class="sd-counts"></div>
  </div>
  <div class="sd-room"><div class="sd-front">黑　板</div><div class="sd-rows"></div>
    <p class="sd-note">點名字＝標示缺席（不會被抽到）${opt.scopes ? '；名字右上角的小點＝已送出所選的題目' : ''}</p></div>
</div>
<dialog><h3 style="margin:0 0 6px">編輯分組</h3><p style="margin:0 0 8px;font-size:13px;color:#6b8790">一行一組：「組別: 座號 座號 座號」，只存在這台電腦的這個瀏覽器。</p>
<textarea spellcheck="false"></textarea><div class="err"></div>
<div class="btns"><button type="button" data-a="restore">恢復預設</button><button type="button" data-a="cancel">取消</button><button type="button" data-a="save" class="sd-go">儲存</button></div></dialog>`;
    const q = s => root.querySelector(s), R = q('.sd-res');
    q('[data-k=norep]').checked = S.norep; q('[data-k=sound]').checked = S.sound; q('[data-k=flip]').checked = S.flip;

    // 聲音
    let ac = null;
    const audio = () => { try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); } catch (_) {} return ac; };
    const tick = () => { const c = S.sound && audio(); if (!c) return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle'; o.frequency.value = 880; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .06); };
    const quack = () => { const c = S.sound && audio(); if (!c) return; [0, .26].forEach(d => {
      const t = c.currentTime + d, o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(360, t); o.frequency.exponentialRampToValueAtTime(170, t + .22);
      f.type = 'bandpass'; f.Q.value = 1.6; f.frequency.setValueAtTime(1100, t); f.frequency.exponentialRampToValueAtTime(650, t + .22);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5, t + .012); g.gain.exponentialRampToValueAtTime(.002, t + .24);
      o.connect(f); f.connect(g); g.connect(c.destination); o.start(t); o.stop(t + .26); }); };

    // 範圍（老師投影頁：只抽已送出某一題的人）
    let scopes = [];
    const scopeSeats = () => { const s = scopes.find(x => x.id === S.scope); return s ? s.seats : null; };
    function refreshScopes() {
      if (!opt.scopes) return;
      scopes = opt.scopes() || [];
      const sel = q('[data-k=scope]');
      if (S.scope !== 'all' && !scopes.some(s => s.id === S.scope)) S.scope = 'all';
      const html = '<option value="all">全班</option>' + scopes.map(s => `<option value="${s.id}">已送出：${s.label}（${s.seats.size} 人）</option>`).join('');
      if (sel.innerHTML !== html) sel.innerHTML = html;
      sel.value = S.scope;
    }

    // 座位圖
    function renderMap() {
      const ss = scopeSeats();
      const side = (g, dir) => {
        if (!g) return '<div class="sd-side"></div>';
        let mem = (S.groups[g] || []).slice(); if (S.flip) mem.reverse();
        return `<div class="sd-side${S.curG === g ? ' hit' : ''}${S.usedG.has(g) ? ' used' : ''}"><h4>第 ${g} 組</h4>` + mem.map(n =>
          `<button type="button" class="chip${S.out.has(n) ? ' out' : S.used.has(n) ? ' used' : ''}${S.hitP === n ? ' hit' : ''}${ss && !ss.has(n) && !S.out.has(n) ? ' dim' : ''}" data-n="${n}" title="點一下標示缺席"><b>${pad(n)}</b>${nm(n)}${ss && ss.has(n) ? '<i></i>' : ''}</button>`).join('') + '</div>';
      };
      let rows = TABLES.map(r => r.slice());
      if (S.flip) rows = rows.reverse().map(r => r.reverse().map(t => t && { L: t.R, R: t.L, x: t.x }));
      q('.sd-rows').innerHTML = rows.map(r => '<div class="sd-row">' + r.map(t => !t ? '<div></div>' :
        `<div class="sd-tb${t.x ? ' x' : ''}">${side(t.L)}<div class="desk">${t.x ? '✕' : ''}</div>${side(t.R)}</div>`).join('') + '</div>').join('');
      const room = q('.sd-room'); room.style.display = 'flex'; room.style.flexDirection = 'column'; q('.sd-front').style.order = S.flip ? 2 : 0; q('.sd-rows').style.order = 1; q('.sd-note').style.order = 3; q('.sd-front').style.margin = S.flip ? '12px 0 0' : '0 0 12px';
      const all = Object.values(S.groups).flat(), here = all.filter(n => !S.out.has(n)).length;
      q('.sd-counts').textContent = `出席 ${here} 人（缺席 ${S.out.size}）｜已抽 ${S.used.size} 人、${S.usedG.size} 組`;
      const b = q('[data-a=gp]'); b.disabled = S.curG === null; b.textContent = S.curG === null ? '這組抽一人' : `第 ${S.curG} 組抽一人`;
    }

    // 抽籤
    const inScope = n => { const ss = scopeSeats(); return !ss || ss.has(n); };
    function poolGroups() {
      let p = Object.keys(S.groups).map(Number).filter(g => S.groups[g].some(n => !S.out.has(n) && inScope(n)));
      if (S.norep) { const r = p.filter(g => !S.usedG.has(g)); if (r.length) p = r; else S.usedG.clear(); }
      return p;
    }
    function poolPeople(g) {
      let p = (g ? S.groups[g] : Object.values(S.groups).flat()).filter(n => !S.out.has(n) && inScope(n));
      if (S.norep) { const r = p.filter(n => !S.used.has(n)); if (r.length) p = r; else p.forEach(n => S.used.delete(n)); }
      return p;
    }
    function roll(pool, show, done) {
      if (S.busy) return;
      if (!pool.length) { R.className = 'sd-res'; R.innerHTML = '<div class="ic">🙈</div><div class="hint">這個範圍裡沒有人可以抽</div>'; return; }
      S.busy = true; R.classList.remove('done'); R.classList.add('rolling');
      const pick = pool[Math.floor(Math.random() * pool.length)];
      let k = 0, delay = 45; const steps = 18;
      const step = () => {
        show(k < steps ? pool[Math.floor(Math.random() * pool.length)] : pick, k < steps); tick();
        if (k++ < steps) { delay *= 1.1; setTimeout(step, delay); }
        else { S.busy = false; R.classList.remove('rolling'); void R.offsetWidth; R.classList.add('done'); quack(); done(pick); }
      };
      step();
    }
    const showGroup = (g, rolling) => {
      R.innerHTML = `<div class="ic">${rolling ? '🎲' : '🦢'}</div><div class="big">第 ${g} 組</div>` + (rolling ? '' :
        '<div class="mem">' + S.groups[g].map(n => `<span class="${S.out.has(n) ? 'out' : ''}">${nm(n)}</span>`).join('') + '</div>');
    };
    const showPerson = (n, rolling) => {
      const can = !rolling && opt.onView && S.scope !== 'all' && scopeSeats() && scopeSeats().has(n);
      R.innerHTML = `<div class="ic">${rolling ? '🎲' : '🐥'}</div><div class="big">${nm(n)}</div><div class="sub">${pad(n)} 號｜第 ${groupOf(n)} 組</div>` +
        (can ? `<button type="button" class="view" data-a="view" data-n="${n}">📄 看他的作答</button>` : '');
    };
    const drawP = g => roll(poolPeople(g), showPerson, n => { S.hitP = n; S.used.add(n); if (!g) S.curG = null; save(); renderMap(); });
    const act = {
      g: () => { S.hitP = null; renderMap(); roll(poolGroups(), showGroup, g => { S.curG = g; S.usedG.add(g); save(); renderMap(); }); },
      p: () => { S.curG = null; S.hitP = null; renderMap(); drawP(null); },
      gp: () => { if (S.curG !== null) drawP(S.curG); },
      view: b => opt.onView(+b.dataset.n, S.scope),
      reset: () => { if (!confirm('清除「已抽過」的紀錄？（缺席標示會保留）')) return; S.used.clear(); S.usedG.clear(); S.curG = null; S.hitP = null; save(); renderMap();
        R.className = 'sd-res'; R.innerHTML = '<div class="ic">🐥</div><div class="hint">按上面的按鈕開始抽</div>'; },
      edit: () => { q('textarea').value = toText(S.groups); q('.err').textContent = ''; q('dialog').showModal(); },
      cancel: () => q('dialog').close(),
      restore: () => { q('textarea').value = toText(DEFAULT); },
      save: () => {
        const gs = {}, seen = new Set(); let bad = '';
        q('textarea').value.split('\n').forEach(line => {
          if (!line.trim()) return;
          const m = line.match(/^\s*(\d+)\s*[:：]\s*(.*)$/); if (!m) { bad ||= '看不懂這一行：' + line; return; }
          const nums = (m[2].match(/\d+/g) || []).map(Number);
          nums.forEach(n => { if (seen.has(n)) bad ||= `座號 ${n} 重複出現`; if (!NAMES[n]) bad ||= `沒有座號 ${n}`; seen.add(n); });
          gs[+m[1]] = nums;
        });
        if (!bad) { const miss = Object.keys(NAMES).map(Number).filter(n => !seen.has(n)); if (miss.length) bad = '還沒分到組：' + miss.join('、'); }
        if (!bad && TABLES.flat().filter(Boolean).flatMap(t => [t.L, t.R]).filter(Boolean).some(g => !gs[g])) bad = '需要第 1～11 組';
        if (bad) { q('.err').textContent = bad; return; }
        S.groups = gs; S.curG = null; S.hitP = null; save(); renderMap(); q('dialog').close();
      }
    };
    const toText = gs => Object.keys(gs).map(Number).sort((a, b) => a - b).map(g => `${g}: ${gs[g].join(' ')}`).join('\n');
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (b && act[b.dataset.a]) return act[b.dataset.a](b);
      const c = e.target.closest('.chip'); if (!c || S.busy) return;
      const n = +c.dataset.n; S.out.has(n) ? S.out.delete(n) : S.out.add(n); save(); renderMap();
    });
    root.addEventListener('change', e => {
      const k = e.target.dataset.k; if (!k) return;
      if (k === 'scope') S.scope = e.target.value; else S[k] = e.target.checked;
      save(); renderMap();
    });
    refreshScopes(); renderMap();
    return {
      refresh() { refreshScopes(); if (!S.busy) renderMap(); },
      key(e) { if (q('dialog').open) return false; if (e.code === 'Space') { act.p(); return true; } if (e.key === 'g' || e.key === 'G') { act.g(); return true; } return false; }
    };
  }
  window.SeatDraw = { mount };
})();
