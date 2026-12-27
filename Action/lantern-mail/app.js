/* ==========================================================================
   星空天燈祈願牆（Lantern Wish）主程式
   - 平溪星空／暮霞夜空 + 山巒剪影 + 湖面即時暖光倒影 + 緩緩升空的祈願天燈
   - 點選天燈 → 暖光天燈升起展開和紙祈願箋 → 看完「放飛天燈升空」飄進星海
   - 支援 Demo＋本機試寫模式，與 Google Apps Script 試算表即時同步
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.LANTERN_CONFIG || {};
  var LS_GAS_URL = 'lantern_wish_gas_url_v2';
  var LS_GAS_URL_OLD = 'lantern_wish_gas_url_v1';  // 舊版會把連結帶來的網址存在這裡，不再使用
  var LS_LOCAL_ITEMS = 'lantern_wish_local_items_v1';
  var LS_CLIENT_ID = 'lantern_wish_client_id_v1';
  var LS_SYNC_PING = 'lantern_wish_sync_ping_v1';

  var state = {
    view: 'stage',
    gasUrl: '',
    isLive: false,
    letters: [],
    knownIds: new Set(),
    activeGroup: 'ALL',
    duskMode: false,
    duskMix: 0,
    autoPlay: false,
    autoTimer: null,
    currentLetterId: null,
    modalOpen: false,
    isAnimating: false,
    animTimers: [],
    selectedAvatar: 'lantern',
    selectedGroup: (CFG.groups && CFG.groups[0] && CFG.groups[0].name) || '學業金榜',
    hoveredLantern: null,
    pollTimer: null,
    fetchPromise: null
  };

  function $(id) { return document.getElementById(id); }

  function safeStorageGet(k, fb) {
    try { var v = localStorage.getItem(k); return v !== null ? v : fb; } catch (e) { return fb; }
  }
  function safeStorageSet(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { /* ignore */ }
  }
  function safeStorageRemove(k) {
    try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
  }

  function getClientId() {
    var id = safeStorageGet(LS_CLIENT_ID, '');
    if (!id) {
      id = 'lt-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      safeStorageSet(LS_CLIENT_ID, id);
    }
    return id;
  }

  function getGroupMeta(name) {
    var groups = CFG.groups || [];
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].name === name || groups[i].id === name) return groups[i];
    }
    return groups[0] || { id: 'study', name: '學業金榜', color: '#f59e0b', glow: '#fde68a', stamp: '勝' };
  }

  function formatRelativeTime(iso) {
    if (!iso) return '剛剛';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '剛剛';
    var diff = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diff < 60) return '剛剛';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分鐘前';
    if (diff < 86400) return Math.floor(diff / 3600) + ' 小時前';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function normalizeLetter(raw) {
    raw = raw || {};
    return {
      id: String(raw.id || ('lt-' + Math.random().toString(36).slice(2, 8))),
      timestamp: String(raw.timestamp || new Date().toISOString()),
      group: String(raw.group || '學業金榜').trim() || '學業金榜',
      recipient: String(raw.recipient || '全班同學').trim() || '全班同學',
      sender: String(raw.sender || '星空旅人').trim() || '星空旅人',
      avatar: String(raw.avatar || 'lantern').trim() || 'lantern',
      message: String(raw.message || '').trim()
    };
  }

  function clearAnimTimers() {
    for (var i = 0; i < state.animTimers.length; i++) clearTimeout(state.animTimers[i]);
    state.animTimers = [];
  }
  function scheduleAnim(fn, ms) {
    var t = setTimeout(fn, ms);
    state.animTimers.push(t);
    return t;
  }

  /* ------------------------------------------------------------------------
     Cute Lantern & Festival Charm SVGs
     ------------------------------------------------------------------------ */
  function getAvatarSVG(id) {
    var map = {
      lantern:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#1e293b"/>' +
          '<path d="M22 25 C22 12 58 12 58 25 L51 60 C51 64 29 64 29 60 Z" fill="#f97316" stroke="#1e2338" stroke-width="2.6"/>' +
          '<path d="M26 26 C26 17 54 17 54 26 L48 56 C48 59 32 59 32 56 Z" fill="#fde68a" opacity="0.55"/>' +
          '<ellipse cx="40" cy="60" rx="11" ry="3.5" fill="#fef08a" stroke="#1e2338" stroke-width="2"/>' +
          '<circle cx="40" cy="57" r="4" fill="#ffffff"/>' +
        '</svg>',
      cat:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#fef3c7"/>' +
          '<path d="M22 36 L20 18 L34 26 Z M58 36 L60 18 L46 26 Z" fill="#ffffff" stroke="#1e2338" stroke-width="2.6" stroke-linejoin="round"/>' +
          '<circle cx="40" cy="46" r="21" fill="#ffffff" stroke="#1e2338" stroke-width="2.6"/>' +
          '<circle cx="32" cy="44" r="2.6" fill="#1e2338"/><circle cx="48" cy="44" r="2.6" fill="#1e2338"/>' +
          '<path d="M36 49 Q40 53 44 49" fill="none" stroke="#1e2338" stroke-width="2.2" stroke-linecap="round"/>' +
          '<path d="M23 62 Q40 68 57 62" fill="none" stroke="#d94436" stroke-width="6" stroke-linecap="round"/>' +
          '<circle cx="40" cy="66" r="5" fill="#fbbf24" stroke="#1e2338" stroke-width="2"/>' +
        '</svg>',
      owl:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#dbeafe"/>' +
          '<ellipse cx="40" cy="48" rx="22" ry="23" fill="#8d6e63" stroke="#1e2338" stroke-width="2.6"/>' +
          '<circle cx="31" cy="41" r="9" fill="#fffaf0" stroke="#1e2338" stroke-width="2.2"/>' +
          '<circle cx="49" cy="41" r="9" fill="#fffaf0" stroke="#1e2338" stroke-width="2.2"/>' +
          '<circle cx="31" cy="41" r="3.5" fill="#1e2338"/><circle cx="49" cy="41" r="3.5" fill="#1e2338"/>' +
          '<path d="M36 47 L44 47 L40 54 Z" fill="#f59e0b" stroke="#1e2338" stroke-width="2" stroke-linejoin="round"/>' +
          '<path d="M22 26 L40 16 L58 26 L40 32 Z" fill="#1e2338"/>' +
        '</svg>',
      star:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#1e1b4b"/>' +
          '<path d="M40 14 L47 31 L65 33 L51 45 L55 63 L40 53 L25 63 L29 45 L15 33 L33 31 Z" fill="#fde047" stroke="#1e2338" stroke-width="2.6" stroke-linejoin="round"/>' +
          '<circle cx="35" cy="40" r="2.2" fill="#1e2338"/><circle cx="45" cy="40" r="2.2" fill="#1e2338"/>' +
          '<path d="M36 46 Q40 49 44 46" fill="none" stroke="#1e2338" stroke-width="2" stroke-linecap="round"/>' +
        '</svg>',
      crane:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#fce7f3"/>' +
          '<path d="M14 48 L38 36 L66 26 L48 54 Z" fill="#fb7185" stroke="#1e2338" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<path d="M24 30 L42 44 L36 62 L24 46 Z" fill="#f43f5e" stroke="#1e2338" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<path d="M44 40 L58 18 L66 22 L50 44 Z" fill="#fda4af" stroke="#1e2338" stroke-width="2.4" stroke-linejoin="round"/>' +
        '</svg>'
    };
    return map[id] || map.lantern;
  }

  /* ------------------------------------------------------------------------
     Data Layer
     ------------------------------------------------------------------------ */
  function loadLocalItems() {
    try {
      var raw = localStorage.getItem(LS_LOCAL_ITEMS);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.map(normalizeLetter) : [];
    } catch (e) { return []; }
  }
  function saveLocalItem(it) {
    var arr = loadLocalItems();
    arr.unshift(it);
    safeStorageSet(LS_LOCAL_ITEMS, JSON.stringify(arr.slice(0, 120)));
  }

  // 收件網址只認老師在這台裝置設定的，或 config.js 內建的。連結的 ?gas= 不能改掉內建網址，
  // 否則別人用一條連結就能收走學生寫的內容；沒有內建網址時才詢問，而且只用這一次、不儲存。
  function resolveGasUrl() {
    safeStorageRemove(LS_GAS_URL_OLD);
    var saved = safeStorageGet(LS_GAS_URL, '').trim();
    if (saved) return saved;
    var builtIn = String(CFG.gasUrl || '').trim();
    if (builtIn) return builtIn;
    var fromUrl = (new URLSearchParams(window.location.search).get('gas') || '').trim();
    if (/^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(fromUrl) && window.confirm('這個連結指定了網站沒有內建的收件位置。\n\n只有老師當場給你的連結或 QR code，才按「確定」。\n不確定就按「取消」。')) return fromUrl;
    return '';
  }

  function buildWriteUrl() {
    var base = CFG.publicUrl || (window.location.origin + window.location.pathname);
    if (!/^https?:/i.test(base)) base = 'https://arpowchao.github.io/Action/lantern-mail/';
    var url = new URL(base);
    url.searchParams.set('mode', 'write');
    if (state.gasUrl && !String(CFG.gasUrl || '').trim()) {
      url.searchParams.set('gas', state.gasUrl);
    }
    return url.toString();
  }

  function updateConnectionBadge(status, text) {
    var btn = $('conn-status');
    var pill = $('gas-mode-pill');
    if (!btn) return;
    btn.classList.remove('is-live', 'is-error');
    if (status === 'live') btn.classList.add('is-live');
    if (status === 'error') btn.classList.add('is-error');
    var sp = btn.querySelector('.conn-label');
    if (sp) sp.textContent = text;
    if (pill) {
      pill.textContent = status === 'live'
        ? '目前：已連線 Google 試算表即時同步'
        : '目前：展示模式（Demo + 本機試寫）';
    }
  }

  function getFilteredLetters() {
    if (state.activeGroup === 'ALL') return state.letters.slice();
    return state.letters.filter(function (it) { return it.group === state.activeGroup; });
  }

  function applyLetters(list, isInitial) {
    var normalized = list.map(normalizeLetter);
    normalized.sort(function (a, b) {
      return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    });

    var newlyArrived = [];
    for (var i = 0; i < normalized.length; i++) {
      if (!isInitial && !state.knownIds.has(normalized[i].id)) newlyArrived.push(normalized[i]);
      state.knownIds.add(normalized[i].id);
    }
    state.letters = normalized;
    var countEl = $('letter-count');
    if (countEl) countEl.textContent = String(normalized.length);
    syncCanvasLanterns(newlyArrived);
  }

  async function refreshLetters(isInitial) {
    if (state.fetchPromise) return state.fetchPromise;
    state.fetchPromise = (async function () {
      if (!state.gasUrl) {
        state.isLive = false;
        updateConnectionBadge('demo', '展示模式（點此接 GAS）');
        applyLetters(loadLocalItems().concat((CFG.demoLetters || []).map(normalizeLetter)), isInitial);
        return;
      }
      try {
        var sep = state.gasUrl.indexOf('?') === -1 ? '?' : '&';
        var res = await fetch(state.gasUrl + sep + 'action=list&_t=' + Date.now(), { method: 'GET' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var data = await res.json();
        if (!data || data.ok === false) throw new Error((data && data.error) || 'GAS 錯誤');
        state.isLive = true;
        updateConnectionBadge('live', '試算表即時連線中');
        if (data.eventTitle && $('event-title')) $('event-title').textContent = data.eventTitle;
        applyLetters(Array.isArray(data.items) ? data.items : [], isInitial);
      } catch (err) {
        updateConnectionBadge('error', 'GAS 連線失敗（點此重設）');
        if (isInitial) {
          applyLetters(loadLocalItems().concat((CFG.demoLetters || []).map(normalizeLetter)), true);
        }
      }
    })();
    try { await state.fetchPromise; } finally { state.fetchPromise = null; }
  }

  async function submitLetter(payload) {
    var item = normalizeLetter({
      id: 'lt-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      group: payload.group,
      recipient: payload.recipient,
      sender: payload.sender || '星空旅人',
      avatar: payload.avatar || 'lantern',
      message: payload.message
    });

    if (!state.gasUrl) {
      saveLocalItem(item);
      safeStorageSet(LS_SYNC_PING, String(Date.now()));
      await refreshLetters(false);
      return { ok: true, status: 'approved', item: item };
    }

    var res = await fetch(state.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        group: item.group,
        recipient: item.recipient,
        sender: item.sender,
        avatar: item.avatar,
        message: item.message,
        clientId: getClientId()
      })
    });
    if (!res.ok) throw new Error('連線失敗（HTTP ' + res.status + '）');
    var data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || '送出失敗');
    safeStorageSet(LS_SYNC_PING, String(Date.now()));
    return { ok: true, status: data.status || 'approved', item: data.item ? normalizeLetter(data.item) : item };
  }

  /* ------------------------------------------------------------------------
     Modal: Rise Lantern -> Open Washi Card -> Release to the Sky
     ------------------------------------------------------------------------ */
  function makeEmptyHintLetter() {
    return normalizeLetter({
      id: 'lt-empty',
      timestamp: new Date().toISOString(),
      group: state.activeGroup === 'ALL' ? '學業金榜' : state.activeGroup,
      recipient: '等待第一盞天燈',
      sender: '平溪星空站長',
      avatar: 'lantern',
      message: '這個分類目前還沒有天燈喔！掃描右下角 QR Code，成為第一個把祝福送上夜空的人吧 🏮✨'
    });
  }

  function populateCardUI(letter) {
    var meta = getGroupMeta(letter.group);
    $('card-recipient').textContent = letter.recipient;
    $('card-sender').textContent = letter.sender;
    $('card-group').textContent = letter.group;
    $('card-group').style.background = meta.color;
    $('card-time').textContent = formatRelativeTime(letter.timestamp);
    $('card-avatar').innerHTML = getAvatarSVG(letter.avatar);
    $('card-body').textContent = letter.message;

    var seal = document.querySelector('#card-seal .seal-char');
    if (seal) seal.textContent = meta.stamp || '願';
    var flStamp = $('fl-stamp');
    if (flStamp) flStamp.textContent = meta.stamp || '願';
    var flBody = $('fl-body');
    if (flBody) {
      flBody.style.background = 'radial-gradient(circle at 50% 68%, #fffbeb 0%, ' + meta.glow + ' 45%, ' + meta.color + ' 100%)';
    }
  }

  function openLanternCard(letter) {
    if (!letter) return;
    clearAnimTimers();
    stopAutoProgress();
    state.currentLetterId = letter.id;
    state.modalOpen = true;
    state.isAnimating = true;

    populateCardUI(letter);

    var modal = $('letter-modal');
    var fl = $('flying-lantern');
    var card = $('wish-card');

    modal.hidden = false;
    card.classList.remove('is-entering', 'is-folding');
    card.classList.add('is-hidden-phase');

    fl.hidden = false;
    fl.classList.remove('anim-rise', 'anim-release');
    void fl.offsetWidth;
    fl.classList.add('anim-rise');

    scheduleAnim(function () {
      fl.hidden = true;
      fl.classList.remove('anim-rise');
      card.classList.remove('is-hidden-phase');
      card.classList.add('is-entering');
      state.isAnimating = false;
      if (state.autoPlay) startAutoProgress();
    }, 640);
  }

  function releaseLanternAndProceed(afterAction, nextLetter) {
    if (!state.modalOpen || state.isAnimating) return;
    clearAnimTimers();
    stopAutoProgress();
    state.isAnimating = true;

    var modal = $('letter-modal');
    var fl = $('flying-lantern');
    var card = $('wish-card');

    card.classList.remove('is-entering');
    card.classList.add('is-folding');

    scheduleAnim(function () {
      card.classList.add('is-hidden-phase');
      card.classList.remove('is-folding');
      fl.hidden = false;
      fl.classList.remove('anim-rise', 'anim-release');
      void fl.offsetWidth;
      fl.classList.add('anim-release');
    }, 260);

    scheduleAnim(function () {
      fl.hidden = true;
      fl.classList.remove('anim-release');
      state.isAnimating = false;
      if (afterAction === 'next' && nextLetter) {
        openLanternCard(nextLetter);
      } else {
        modal.hidden = true;
        state.modalOpen = false;
      }
    }, 1150);
  }

  function closeModalImmediately() {
    clearAnimTimers();
    stopAutoProgress();
    state.isAnimating = false;
    state.modalOpen = false;
    $('flying-lantern').hidden = true;
    $('letter-modal').hidden = true;
  }

  function getAdjacentLetter(step) {
    var list = getFilteredLetters();
    if (list.length === 0) return makeEmptyHintLetter();
    var idx = list.findIndex(function (it) { return it.id === state.currentLetterId; });
    idx = idx === -1 ? 0 : (idx + step + list.length) % list.length;
    return list[idx];
  }

  function startAutoProgress() {
    stopAutoProgress();
    var sec = Math.max(4, Number(CFG.autoRotateSec) || 9);
    var bar = $('card-progress');
    if (bar) {
      bar.style.transition = 'none';
      bar.style.width = '0%';
      void bar.offsetWidth;
      bar.style.transition = 'width ' + sec + 's linear';
      bar.style.width = '100%';
    }
    state.autoTimer = setTimeout(function () {
      if (!state.autoPlay || !state.modalOpen) return;
      releaseLanternAndProceed('next', getAdjacentLetter(1));
    }, sec * 1000);
  }

  function stopAutoProgress() {
    if (state.autoTimer) { clearTimeout(state.autoTimer); state.autoTimer = null; }
    var bar = $('card-progress');
    if (bar) { bar.style.transition = 'none'; bar.style.width = '0%'; }
  }

  function setAutoPlay(on) {
    state.autoPlay = !!on;
    var btn = $('btn-auto');
    if (btn) {
      btn.setAttribute('aria-pressed', state.autoPlay ? 'true' : 'false');
      btn.textContent = state.autoPlay ? '⏸ 停止輪播' : '🔄 自動輪播';
    }
    if (state.autoPlay) {
      if (!state.modalOpen) {
        var list = getFilteredLetters();
        openLanternCard(list[0] || makeEmptyHintLetter());
      } else if (!state.isAnimating) {
        startAutoProgress();
      }
    } else {
      stopAutoProgress();
    }
  }

  /* ------------------------------------------------------------------------
     Pingxi Starry Sky + Mountain + Reflective Lake + Floating Lanterns Canvas
     ------------------------------------------------------------------------ */
  var canvas, ctx;
  var W = 1280, H = 720, DPR = 1;
  var stars = [];
  var lanterns = [];
  var pointer = { x: -999, y: -999 };
  var lastTime = performance.now();

  function initStars() {
    stars = [];
    for (var i = 0; i < 110; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random() * 0.65,
        r: 0.7 + Math.random() * 1.9,
        phase: Math.random() * Math.PI * 2,
        speed: 1.1 + Math.random() * 2.2
      });
    }
  }

  function resizeCanvas() {
    if (!canvas) return;
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function createLanternActor(letter, isNew) {
    var meta = getGroupMeta(letter.group);
    return {
      letter: letter,
      color: meta.color,
      glow: meta.glow,
      stamp: meta.stamp || '願',
      x: 70 + Math.random() * Math.max(200, W - 140),
      y: isNew ? H * 0.80 : (H * 0.14 + Math.random() * H * 0.58),
      vy: -(11 + Math.random() * 14),
      driftPhase: Math.random() * Math.PI * 2,
      driftAmp: 12 + Math.random() * 18,
      scale: 0.72 + Math.random() * 0.36,
      flickerPhase: Math.random() * Math.PI * 2,
      isNew: !!isNew,
      newTimer: isNew ? 16 : 0
    };
  }

  function syncCanvasLanterns(newlyArrived) {
    var list = getFilteredLetters();
    var maxCount = Math.min(24, list.length);
    var byId = {};
    for (var i = 0; i < lanterns.length; i++) byId[lanterns[i].letter.id] = lanterns[i];
    var newSet = new Set((newlyArrived || []).map(function (x) { return x.id; }));

    var next = [];
    for (var j = 0; j < maxCount; j++) {
      var item = list[j];
      if (byId[item.id]) {
        byId[item.id].letter = item;
        next.push(byId[item.id]);
      } else {
        next.push(createLanternActor(item, newSet.has(item.id)));
      }
    }
    lanterns = next;
  }

  function drawSkyAndMountains(t) {
    var lakeY = H * 0.78;
    var g = ctx.createLinearGradient(0, 0, 0, lakeY);
    if (state.duskMix < 0.05) {
      g.addColorStop(0, '#070e1f');
      g.addColorStop(0.55, '#122244');
      g.addColorStop(1, '#223862');
    } else {
      g.addColorStop(0, '#17153b');
      g.addColorStop(0.5, '#4c2a59');
      g.addColorStop(1, '#c96b4b');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, lakeY);

    // Stars
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var a = (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase))) * (1 - state.duskMix * 0.45);
      ctx.fillStyle = 'rgba(255, 246, 214, ' + a.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layered Pingxi Mountain Ridges
    ctx.fillStyle = '#0d1930';
    ctx.beginPath();
    ctx.moveTo(0, lakeY);
    ctx.quadraticCurveTo(W * 0.18, H * 0.58, W * 0.38, H * 0.70);
    ctx.quadraticCurveTo(W * 0.62, H * 0.54, W * 0.84, H * 0.69);
    ctx.quadraticCurveTo(W * 0.94, H * 0.64, W, H * 0.70);
    ctx.lineTo(W, lakeY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#091224';
    ctx.beginPath();
    ctx.moveTo(0, lakeY);
    ctx.quadraticCurveTo(W * 0.25, H * 0.68, W * 0.50, H * 0.74);
    ctx.quadraticCurveTo(W * 0.76, H * 0.66, W, H * 0.74);
    ctx.lineTo(W, lakeY);
    ctx.closePath();
    ctx.fill();

    // Tiny warm village lights along shoreline
    for (var v = 0; v < 22; v++) {
      var vx = (W / 22) * v + 18;
      var vy = lakeY - 5 - (v % 3) * 4;
      var va = 0.5 + 0.4 * Math.sin(t * 2 + v * 1.7);
      ctx.fillStyle = 'rgba(253, 224, 71, ' + va.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(vx, vy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Lake Surface
    var lg = ctx.createLinearGradient(0, lakeY, 0, H);
    lg.addColorStop(0, '#0c1830');
    lg.addColorStop(1, '#060c1a');
    ctx.fillStyle = lg;
    ctx.fillRect(0, lakeY, W, H - lakeY);

    // Subtle Water Ripples
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.08)';
    ctx.lineWidth = 1.2;
    for (var r = 0; r < 8; r++) {
      var ry = lakeY + 12 + r * 18;
      ctx.beginPath();
      ctx.moveTo(0, ry);
      ctx.lineTo(W, ry);
      ctx.stroke();
    }
  }

  function drawSingleLantern(x, y, s, l, flicker, isHit) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    // Warm outer halo
    var haloR = 54 + flicker * 8 + (isHit ? 14 : 0);
    var halo = ctx.createRadialGradient(0, 6, 4, 0, 6, haloR);
    halo.addColorStop(0, 'rgba(255, 245, 200, 0.45)');
    halo.addColorStop(0.5, 'rgba(249, 115, 22, 0.18)');
    halo.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 6, haloR, 0, Math.PI * 2);
    ctx.fill();

    // Lantern Paper Silhouette
    var bodyGrad = ctx.createRadialGradient(0, 14, 3, 0, -4, 38);
    bodyGrad.addColorStop(0, '#fffbeb');
    bodyGrad.addColorStop(0.42, l.glow);
    bodyGrad.addColorStop(1, l.color);
    ctx.fillStyle = bodyGrad;
    ctx.strokeStyle = '#1e2338';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-18, -16);
    ctx.quadraticCurveTo(-22, -30, 0, -30);
    ctx.quadraticCurveTo(22, -30, 18, -16);
    ctx.lineTo(13, 20);
    ctx.quadraticCurveTo(0, 24, -13, 20);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Ribs
    ctx.strokeStyle = 'rgba(30, 35, 56, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-6, -29); ctx.quadraticCurveTo(-9, -4, -5, 21);
    ctx.moveTo(6, -29); ctx.quadraticCurveTo(9, -4, 5, 21);
    ctx.stroke();

    // Stamp Character
    ctx.fillStyle = 'rgba(42, 16, 12, 0.8)';
    ctx.font = '900 14px "Zen Maru Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(l.stamp, 0, -4);

    // Inner Candle Flame
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 18, 5 + flicker * 1.4, 3.5 + flicker, 0, 0, Math.PI * 2);
    ctx.fill();

    // NEW Badge
    if (l.isNew) {
      ctx.fillStyle = '#fde047';
      ctx.strokeStyle = '#1e2338';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(10, -34, 32, 14, 7);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#991b1b';
      ctx.font = '900 8.5px sans-serif';
      ctx.fillText('NEW!', 26, -27);
    }

    ctx.restore();
  }

  function drawLanternsAndReflections(dt, t) {
    var lakeY = H * 0.78;
    var hovered = null;

    for (var i = 0; i < lanterns.length; i++) {
      var l = lanterns[i];
      l.y += l.vy * dt;
      if (l.newTimer > 0) {
        l.newTimer = Math.max(0, l.newTimer - dt);
        if (l.newTimer === 0) l.isNew = false;
      }
      if (l.y < -60) {
        l.y = lakeY + 10;
        l.x = 70 + Math.random() * Math.max(200, W - 140);
      }

      var lx = l.x + Math.sin(t * 0.8 + l.driftPhase) * l.driftAmp;
      var flicker = 0.5 + 0.5 * Math.sin(t * 7.5 + l.flickerPhase);

      // Lake Reflection
      var distAboveLake = lakeY - l.y;
      if (distAboveLake > 0 && distAboveLake < H * 0.65) {
        var ry = lakeY + distAboveLake * 0.28;
        if (ry < H + 20) {
          var reflAlpha = Math.max(0.05, 0.26 * (1 - distAboveLake / (H * 0.65)));
          ctx.save();
          ctx.fillStyle = 'rgba(251, 191, 36, ' + reflAlpha.toFixed(2) + ')';
          ctx.beginPath();
          ctx.ellipse(lx + Math.sin(t * 3 + i) * 4, ry, 14 * l.scale, 5 * l.scale, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      var dx = pointer.x - lx;
      var dy = pointer.y - l.y;
      var isHit = Math.abs(dx) < 30 * l.scale && Math.abs(dy) < 34 * l.scale;
      if (isHit) hovered = { actor: l, x: lx, y: l.y };

      drawSingleLantern(lx, l.y, l.scale * (isHit ? 1.18 : 1), l, flicker, isHit);
    }

    state.hoveredLantern = hovered;
    var tip = $('lantern-tip');
    if (hovered && !state.modalOpen) {
      canvas.style.cursor = 'pointer';
      var lt = hovered.actor.letter;
      var preview = lt.message.length > 26 ? lt.message.slice(0, 26) + '…' : lt.message;
      tip.textContent = '🏮 給 ' + lt.recipient + '（' + lt.sender + '）：' + preview;
      tip.style.left = Math.max(150, Math.min(W - 150, hovered.x)) + 'px';
      tip.style.top = Math.max(80, hovered.y - 26) + 'px';
      tip.hidden = false;
    } else {
      canvas.style.cursor = 'default';
      if (tip) tip.hidden = true;
    }
  }

  function renderLoop(now) {
    var dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    var t = now / 1000;

    if (state.view === 'stage' && ctx) {
      var target = state.duskMode ? 1 : 0;
      state.duskMix += (target - state.duskMix) * Math.min(1, dt * 3);
      drawSkyAndMountains(t);
      drawLanternsAndReflections(dt, t);
    }
    requestAnimationFrame(renderLoop);
  }

  /* ------------------------------------------------------------------------
     UI Builders & Event Bindings
     ------------------------------------------------------------------------ */
  function renderGroupFilters() {
    var wrap = $('group-filters');
    if (!wrap) return;
    wrap.innerHTML = '';

    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'filter-chip' + (state.activeGroup === 'ALL' ? ' is-active' : '');
    allBtn.textContent = '✨ 全部天燈';
    allBtn.addEventListener('click', function () {
      state.activeGroup = 'ALL';
      renderGroupFilters();
      syncCanvasLanterns([]);
    });
    wrap.appendChild(allBtn);

    (CFG.groups || []).forEach(function (g) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-chip' + (state.activeGroup === g.name ? ' is-active' : '');
      var dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = g.color;
      btn.appendChild(dot);
      btn.appendChild(document.createTextNode(g.name));
      btn.addEventListener('click', function () {
        state.activeGroup = g.name;
        renderGroupFilters();
        syncCanvasLanterns([]);
      });
      wrap.appendChild(btn);
    });
  }

  function renderQRCode() {
    var box = $('qr-box');
    var linkBtn = $('btn-open-write-tab');
    var writeUrl = buildWriteUrl();
    if (linkBtn) linkBtn.href = writeUrl;
    if (!box) return;
    box.innerHTML = '';
    if (typeof window.QRCode === 'function') {
      new window.QRCode(box, {
        text: writeUrl,
        width: 132,
        height: 132,
        colorDark: '#1e2338',
        colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel.M
      });
    }
  }

  function renderWriteFormPickers() {
    var avWrap = $('avatar-picker');
    if (avWrap) {
      avWrap.innerHTML = '';
      (CFG.avatars || []).forEach(function (av) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'avatar-option' + (state.selectedAvatar === av.id ? ' is-selected' : '');
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', state.selectedAvatar === av.id ? 'true' : 'false');
        btn.innerHTML = getAvatarSVG(av.id) + '<span>' + av.name + '</span>';
        btn.addEventListener('click', function () {
          state.selectedAvatar = av.id;
          renderWriteFormPickers();
          $('write-mascot').innerHTML = getAvatarSVG(av.id);
        });
        avWrap.appendChild(btn);
      });
    }

    var grWrap = $('write-group-picker');
    if (grWrap) {
      grWrap.innerHTML = '';
      (CFG.groups || []).forEach(function (g) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'group-option' + (state.selectedGroup === g.name ? ' is-selected' : '');
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', state.selectedGroup === g.name ? 'true' : 'false');
        btn.textContent = g.name;
        btn.addEventListener('click', function () {
          state.selectedGroup = g.name;
          renderWriteFormPickers();
        });
        grWrap.appendChild(btn);
      });
    }

    var qtWrap = $('quick-targets');
    if (qtWrap) {
      qtWrap.innerHTML = '';
      (CFG.quickTargets || []).forEach(function (t) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'quick-chip';
        chip.textContent = '+ ' + t;
        chip.addEventListener('click', function () {
          $('input-recipient').value = t;
          $('input-message').focus();
        });
        qtWrap.appendChild(chip);
      });
    }

    $('write-mascot').innerHTML = getAvatarSVG(state.selectedAvatar);
  }

  function updateCharCount() {
    var max = CFG.maxBodyLength || 100;
    var len = ($('input-message').value || '').length;
    var el = $('char-count');
    if (el) {
      el.textContent = len + ' / ' + max;
      el.classList.toggle('is-near', len >= max - 12);
    }
  }

  function setView(v) {
    state.view = v === 'write' ? 'write' : 'stage';
    document.body.setAttribute('data-view', state.view);
    $('stage-view').hidden = state.view !== 'stage';
    $('write-view').hidden = state.view !== 'write';
    if (state.view === 'write') {
      setAutoPlay(false);
      closeModalImmediately();
      $('write-form').hidden = false;
      $('write-success').hidden = true;
      $('write-feedback').hidden = true;
      renderWriteFormPickers();
      updateCharCount();
    } else {
      resizeCanvas();
      refreshLetters(false);
    }
  }

  function bindEvents() {
    canvas.addEventListener('pointermove', function (e) {
      var rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
    });
    canvas.addEventListener('pointerleave', function () { pointer.x = -999; pointer.y = -999; });
    canvas.addEventListener('click', function () {
      if (!state.modalOpen && state.hoveredLantern) {
        openLanternCard(state.hoveredLantern.actor.letter);
      }
    });

    $('btn-pick').addEventListener('click', async function () {
      if (state.isAnimating) return;
      await refreshLetters(false);
      var list = getFilteredLetters();
      if (list.length === 0) { openLanternCard(makeEmptyHintLetter()); return; }
      openLanternCard(list[Math.floor(Math.random() * list.length)]);
    });

    $('btn-auto').addEventListener('click', async function () {
      if (!state.autoPlay) await refreshLetters(false);
      setAutoPlay(!state.autoPlay);
    });

    $('btn-open-write').addEventListener('click', function () { setView('write'); });
    $('btn-scene-mood').addEventListener('click', function () {
      state.duskMode = !state.duskMode;
      this.setAttribute('aria-pressed', state.duskMode ? 'true' : 'false');
      this.textContent = state.duskMode ? '🌌 切換星空' : '🌇 切換暮霞';
    });

    $('btn-fullscreen').addEventListener('click', function () {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      else document.exitFullscreen && document.exitFullscreen();
    });
    document.addEventListener('fullscreenchange', function () {
      var isFs = !!document.fullscreenElement;
      $('btn-fullscreen').setAttribute('aria-pressed', isFs ? 'true' : 'false');
      $('btn-fullscreen').textContent = isFs ? '✕ 退出全螢幕' : '⛶ 全螢幕';
    });

    $('counter-ticket').addEventListener('click', function () { refreshLetters(false); });
    $('btn-qr-toggle').addEventListener('click', function () {
      var c = $('qr-card').classList.toggle('is-collapsed');
      this.setAttribute('aria-expanded', c ? 'false' : 'true');
      this.textContent = c ? '展開' : '收合';
    });
    $('btn-copy-link').addEventListener('click', function () {
      var btn = this;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(buildWriteUrl()).then(function () {
          btn.textContent = '已複製！';
          setTimeout(function () { btn.textContent = '複製連結'; }, 1600);
        });
      }
    });

    $('btn-close-modal').addEventListener('click', function () { setAutoPlay(false); releaseLanternAndProceed('close'); });
    $('btn-release-close').addEventListener('click', function () { setAutoPlay(false); releaseLanternAndProceed('close'); });
    $('btn-next-letter').addEventListener('click', function () { releaseLanternAndProceed('next', getAdjacentLetter(1)); });
    $('btn-prev-letter').addEventListener('click', function () { releaseLanternAndProceed('next', getAdjacentLetter(-1)); });
    $('letter-modal').addEventListener('click', function (e) {
      if (e.target === $('letter-modal')) { setAutoPlay(false); releaseLanternAndProceed('close'); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!$('gas-modal').hidden) $('gas-modal').hidden = true;
        else if (state.modalOpen) { setAutoPlay(false); closeModalImmediately(); }
      }
    });

    $('btn-back-stage').addEventListener('click', function () { setView('stage'); });
    $('btn-go-stage').addEventListener('click', function () { setView('stage'); });
    $('input-message').addEventListener('input', updateCharCount);

    $('write-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var recipient = ($('input-recipient').value || '').trim() || '全班同學';
      var sender = ($('input-sender').value || '').trim() || '星空旅人';
      var message = ($('input-message').value || '').trim();
      var fb = $('write-feedback');

      if (!message) {
        fb.textContent = '請寫下想放飛的祝福或願望！';
        fb.hidden = false;
        $('input-message').focus();
        return;
      }
      fb.hidden = true;
      var btn = $('btn-submit-letter');
      btn.disabled = true;
      btn.textContent = '🏮 正在點亮天燈⋯⋯';

      try {
        var res = await submitLetter({
          group: state.selectedGroup,
          recipient: recipient,
          sender: sender,
          avatar: state.selectedAvatar,
          message: message
        });
        $('write-form').hidden = true;
        $('write-success').hidden = false;
        $('success-mascot-wrap').innerHTML = getAvatarSVG(state.selectedAvatar);
        $('success-note').textContent = res.status === 'pending'
          ? '天燈祈願已送出，待管理者審核後就會升上星空大螢幕！'
          : '你的祈願天燈已經點亮升空囉！幾秒後就會漂浮在夜空與湖面倒影中。';
      } catch (err) {
        fb.textContent = err.message || '送出失敗，請稍後再試！';
        fb.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = '🏮 點火放飛天燈！';
      }
    });

    $('btn-write-again').addEventListener('click', function () {
      $('input-message').value = '';
      $('write-form').hidden = false;
      $('write-success').hidden = true;
      updateCharCount();
      $('input-message').focus();
    });

    $('conn-status').addEventListener('click', function () {
      $('input-gas-url').value = state.gasUrl;
      $('gas-modal').hidden = false;
    });
    $('btn-close-gas').addEventListener('click', function () { $('gas-modal').hidden = true; });
    $('gas-modal').addEventListener('click', function (e) { if (e.target === $('gas-modal')) $('gas-modal').hidden = true; });
    $('btn-save-gas').addEventListener('click', async function () {
      var url = ($('input-gas-url').value || '').trim();
      if (url && !/^https:\/\/script\.google\.com\//i.test(url)) {
        alert('請貼上正確的 Google Apps Script Web App 網址（https://script.google.com/.../exec）');
        return;
      }
      state.gasUrl = url;
      if (url) safeStorageSet(LS_GAS_URL, url);
      else safeStorageRemove(LS_GAS_URL);
      $('gas-modal').hidden = true;
      if (url && CFG.gasUrl && url !== String(CFG.gasUrl).trim()) alert('已儲存，只有這台裝置會用這個網址。\n\n為了避免假連結收走學生資料，QR code 不會帶這個網址，學生仍會送到網站內建的位置。要讓全班一起用，請改 config.js 的 gasUrl。');
      renderQRCode();
      await refreshLetters(true);
    });
    $('btn-clear-gas').addEventListener('click', async function () {
      state.gasUrl = '';
      safeStorageRemove(LS_GAS_URL);
      $('input-gas-url').value = '';
      $('gas-modal').hidden = true;
      renderQRCode();
      await refreshLetters(true);
    });

    window.addEventListener('storage', function (e) {
      if (e.key === LS_SYNC_PING || e.key === LS_LOCAL_ITEMS) refreshLetters(false);
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.view === 'stage') refreshLetters(false);
    });
    window.addEventListener('focus', function () {
      if (state.view === 'stage') refreshLetters(false);
    });
    window.addEventListener('resize', resizeCanvas);
  }

  function init() {
    canvas = $('lantern-canvas');
    ctx = canvas.getContext('2d');
    if (CFG.eventTitle) $('event-title').textContent = CFG.eventTitle;
    if (CFG.eventSubtitle) $('event-subtitle').textContent = CFG.eventSubtitle;
    if (CFG.maxBodyLength) $('input-message').maxLength = CFG.maxBodyLength;

    state.gasUrl = resolveGasUrl();
    resizeCanvas();
    initStars();
    renderGroupFilters();
    renderWriteFormPickers();
    renderQRCode();
    bindEvents();

    var params = new URLSearchParams(window.location.search);
    setView(params.get('mode') === 'write' ? 'write' : 'stage');
    refreshLetters(true);

    var interval = Math.max(5000, Number(CFG.pollIntervalMs) || 6000);
    state.pollTimer = setInterval(function () {
      if (state.view === 'stage' && !document.hidden) refreshLetters(false);
    }, interval);

    requestAnimationFrame(renderLoop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
