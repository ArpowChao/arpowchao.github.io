/* ==========================================================================
   聖誕雪橇小卡牆（Christmas Sleigh Mail）主程式
   - 雪夜小鎮 Canvas（極光/星空切換、積雪小屋與紅磚煙囪、可愛互動雪人、
     多層飄雪、遠方巡航雪橇、漂浮聖誕小卡）
   - 4 段完整故事動畫：聖誕老人坐雪橇進畫面 → 打開聖誕小卡 → 看完丟進煙囪 → 再坐雪橇飛離
   - 支援「老師寄給不同學生」連續快寄與「學生掃碼寫給某某某」
   - 支援 Demo＋本機試寫模式，與 Google Apps Script 試算表即時同步
   ========================================================================== */
(function () {
  'use strict';

  var CFG = window.CHRISTMAS_CONFIG || {};
  var LS_GAS_URL = 'xmas_mail_gas_url_v2';
  var LS_GAS_URL_OLD = 'xmas_mail_gas_url_v1';  // 舊版會把連結帶來的網址存在這裡，不再使用
  var LS_LOCAL_CARDS = 'xmas_mail_local_cards_v1';
  var LS_CLIENT_ID = 'xmas_mail_client_id_v1';
  var LS_SYNC_PING = 'xmas_mail_sync_ping_v1';
  var LS_LAST_SENDER = 'xmas_mail_last_sender_v1';
  var LS_LAST_GROUP = 'xmas_mail_last_group_v1';
  var LS_LAST_AVATAR = 'xmas_mail_last_avatar_v1';

  var SNOWMAN_QUOTES = [
    '☃️ 聖誕快樂！掃碼寫張小卡給想感謝的人吧！',
    '❄️ 紅磚煙囪已經準備好收下大家的祝福囉！',
    '🎅 聽說老師偷偷寫了好多聖誕悄悄話給大家喔！',
    '🎁 點天空漂浮的小卡，聖誕老人就會坐雪橇飛過來！',
    '🧣 雖然在雪地裡站著，但看到大家的祝福心暖呼呼的！'
  ];

  var state = {
    view: 'stage',
    gasUrl: '',
    isLive: false,
    letters: [],
    knownIds: new Set(),
    activeGroup: 'ALL',
    searchQuery: '',
    auroraMode: false,
    auroraMix: 0,
    autoPlay: false,
    autoTimer: null,
    autoStartAt: 0,
    currentLetterId: null,
    modalOpen: false,
    isAnimating: false,
    animTimers: [],
    selectedAvatar: 'santa',
    selectedGroup: (CFG.groups && CFG.groups[0] && CFG.groups[0].name) || '老師的悄悄話',
    hoveredCard: null,
    snowmanHovered: false,
    pollTimer: null,
    fetchPromise: null,
    lastTimestamp: '',
    quoteIdx: 0
  };

  /* ------------------------------------------------------------------------
     Utility Helpers
     ------------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }

  function getClientId() {
    try {
      var id = localStorage.getItem(LS_CLIENT_ID);
      if (!id) {
        id = 'xm-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        localStorage.setItem(LS_CLIENT_ID, id);
      }
      return id;
    } catch (e) {
      return 'xm-guest';
    }
  }

  function safeStorageGet(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v !== null ? v : fallback;
    } catch (e) { return fallback; }
  }

  function safeStorageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* ignore */ }
  }

  function safeStorageRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  function getGroupMeta(name) {
    var groups = CFG.groups || [];
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].name === name || groups[i].id === name) return groups[i];
    }
    return groups[0] || { id: 'teacher', name: '老師的悄悄話', color: '#d9383a', stamp: '師', ribbon: '#f5b942' };
  }

  function formatRelativeTime(iso) {
    if (!iso) return '剛剛';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '剛剛';
    var diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
    if (diffSec < 60) return '剛剛';
    if (diffSec < 3600) return Math.floor(diffSec / 60) + ' 分鐘前';
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + ' 小時前';
    var mm = String(d.getMonth() + 1).padStart(2, '0');
    var dd = String(d.getDate()).padStart(2, '0');
    var hh = String(d.getHours()).padStart(2, '0');
    var mi = String(d.getMinutes()).padStart(2, '0');
    return mm + '/' + dd + ' ' + hh + ':' + mi;
  }

  function parseRecipientFromItem(raw) {
    var group = String(raw.group || '給全班大家').trim();
    var recipient = String(raw.recipient || '').trim();
    // Backward compatibility if sharing a GAS sheet without recipient column:
    // supports "老師的悄悄話｜To: 小明"
    if (!recipient && group.indexOf('｜To:') !== -1) {
      var parts = group.split('｜To:');
      group = parts[0].trim() || '給全班大家';
      recipient = parts.slice(1).join('｜To:').trim();
    }
    if (!recipient) recipient = '全班同學';
    return { group: group, recipient: recipient };
  }

  function normalizeLetter(raw) {
    var parsed = parseRecipientFromItem(raw || {});
    return {
      id: String(raw.id || ('xm-' + Math.random().toString(36).slice(2, 8))),
      timestamp: String(raw.timestamp || new Date().toISOString()),
      group: parsed.group,
      recipient: parsed.recipient,
      sender: String(raw.sender || '神祕小天使').trim() || '神祕小天使',
      avatar: String(raw.avatar || 'santa').trim() || 'santa',
      message: String(raw.message || '').trim()
    };
  }

  function clearAnimTimers() {
    for (var i = 0; i < state.animTimers.length; i++) {
      clearTimeout(state.animTimers[i]);
    }
    state.animTimers = [];
  }

  function scheduleAnim(fn, ms) {
    var t = setTimeout(fn, ms);
    state.animTimers.push(t);
    return t;
  }

  /* ------------------------------------------------------------------------
     Cute Christmas SVG Illustrations (Sleigh + 5 Character Avatars)
     ------------------------------------------------------------------------ */
  function getSantaSleighSVG() {
    return (
      '<svg viewBox="0 0 360 155" xmlns="http://www.w3.org/2000/svg">' +
        '<!-- Golden Harness Reins -->' +
        '<path d="M155 76 Q205 92 252 68" fill="none" stroke="#f5b942" stroke-width="3.2" stroke-linecap="round"/>' +
        '<path d="M158 84 Q208 100 250 76" fill="none" stroke="#f5b942" stroke-width="2.2" stroke-dasharray="5 4"/>' +

        '<!-- Gift Sack inside Sleigh -->' +
        '<ellipse cx="70" cy="64" rx="28" ry="26" fill="#1b8a5a" stroke="#1a2740" stroke-width="3"/>' +
        '<rect x="52" y="34" width="18" height="18" rx="3" fill="#f5b942" stroke="#1a2740" stroke-width="2.4" transform="rotate(-12 61 43)"/>' +
        '<path d="M61 34 V52 M52 43 H70" stroke="#d9383a" stroke-width="2.4" transform="rotate(-12 61 43)"/>' +
        '<rect x="70" y="38" width="16" height="16" rx="3" fill="#60a5fa" stroke="#1a2740" stroke-width="2.4" transform="rotate(14 78 46)"/>' +

        '<!-- Santa Claus -->' +
        '<g>' +
          '<!-- Body -->' +
          '<ellipse cx="118" cy="76" rx="22" ry="22" fill="#d9383a" stroke="#1a2740" stroke-width="3"/>' +
          '<rect x="97" y="75" width="42" height="7" fill="#1a2740"/>' +
          '<rect x="114" y="73" width="9" height="11" rx="2" fill="#f5b942" stroke="#1a2740" stroke-width="1.8"/>' +
          '<!-- Waving Arm -->' +
          '<path d="M134 66 Q150 52 156 44" fill="none" stroke="#d9383a" stroke-width="11" stroke-linecap="round"/>' +
          '<path d="M134 66 Q150 52 156 44" fill="none" stroke="#1a2740" stroke-width="2.6" stroke-linecap="round" opacity="0.25"/>' +
          '<circle cx="158" cy="42" r="6.5" fill="#1b8a5a" stroke="#1a2740" stroke-width="2.4"/>' +
          '<!-- Head -->' +
          '<circle cx="118" cy="48" r="15" fill="#ffe0c2" stroke="#1a2740" stroke-width="2.8"/>' +
          '<!-- Fluffy Beard -->' +
          '<path d="M103 50 C102 68 134 68 133 50 C128 56 123 54 118 57 C113 54 108 56 103 50 Z" fill="#ffffff" stroke="#1a2740" stroke-width="2.4"/>' +
          '<!-- Rosy Cheeks & Eyes -->' +
          '<circle cx="113" cy="45" r="2" fill="#1a2740"/>' +
          '<circle cx="124" cy="45" r="2" fill="#1a2740"/>' +
          '<circle cx="109" cy="49" r="3" fill="#f87171" opacity="0.65"/>' +
          '<circle cx="128" cy="49" r="3" fill="#f87171" opacity="0.65"/>' +
          '<circle cx="118.5" cy="48.5" r="2.6" fill="#e85d5d"/>' +
          '<!-- Santa Hat -->' +
          '<path d="M102 40 C104 22 126 18 136 34 L132 41 Z" fill="#d9383a" stroke="#1a2740" stroke-width="2.6" stroke-linejoin="round"/>' +
          '<rect x="100" y="36" width="35" height="7" rx="3.5" fill="#ffffff" stroke="#1a2740" stroke-width="2.4"/>' +
          '<circle cx="139" cy="34" r="5" fill="#ffffff" stroke="#1a2740" stroke-width="2.2"/>' +
        '</g>' +

        '<!-- Crimson Sleigh Body -->' +
        '<path d="M36 74 C36 58 54 58 60 72 L138 72 C146 58 164 58 168 72 C170 84 162 104 140 108 L58 108 C42 108 36 92 36 74 Z" fill="#d9383a" stroke="#1a2740" stroke-width="3.2" stroke-linejoin="round"/>' +
        '<path d="M44 82 H158" stroke="#f5b942" stroke-width="4" stroke-linecap="round"/>' +
        '<circle cx="88" cy="94" r="4.2" fill="#f5b942"/>' +
        '<circle cx="116" cy="94" r="4.2" fill="#f5b942"/>' +
        '<circle cx="142" cy="92" r="4.2" fill="#f5b942"/>' +

        '<!-- Sleigh Gold Runners -->' +
        '<path d="M62 108 V122 M136 108 V122" stroke="#1a2740" stroke-width="3.5" stroke-linecap="round"/>' +
        '<path d="M26 116 C32 124 46 124 60 124 L156 124 C174 124 186 114 188 100 C189 94 180 92 178 98" fill="none" stroke="#f5b942" stroke-width="6" stroke-linecap="round"/>' +
        '<path d="M26 116 C32 124 46 124 60 124 L156 124 C174 124 186 114 188 100" fill="none" stroke="#1a2740" stroke-width="2.2" stroke-linecap="round"/>' +

        '<!-- Cute Prancing Rudolph Reindeer -->' +
        '<g transform="translate(222, 26)">' +
          '<!-- Back & Front Legs -->' +
          '<path d="M26 70 L10 92" stroke="#8d5524" stroke-width="7.5" stroke-linecap="round"/>' +
          '<path d="M36 72 L28 96" stroke="#a4642f" stroke-width="7.5" stroke-linecap="round"/>' +
          '<path d="M64 68 L82 88" stroke="#8d5524" stroke-width="7.5" stroke-linecap="round"/>' +
          '<path d="M72 64 L96 76" stroke="#a4642f" stroke-width="7.5" stroke-linecap="round"/>' +
          '<!-- Cute Tail -->' +
          '<ellipse cx="14" cy="54" rx="7" ry="5" fill="#fffdf7" stroke="#1a2740" stroke-width="2.2" transform="rotate(-25 14 54)"/>' +
          '<!-- Body -->' +
          '<ellipse cx="48" cy="58" rx="30" ry="18" fill="#b87338" stroke="#1a2740" stroke-width="3"/>' +
          '<ellipse cx="48" cy="64" rx="18" ry="9" fill="#e8c39e"/>' +
          '<!-- Festive Scarf/Collar with Bell -->' +
          '<path d="M64 42 Q76 50 74 64" fill="none" stroke="#d9383a" stroke-width="8" stroke-linecap="round"/>' +
          '<circle cx="77" cy="62" r="5" fill="#f5b942" stroke="#1a2740" stroke-width="2"/>' +
          '<!-- Neck & Head -->' +
          '<ellipse cx="78" cy="36" rx="17" ry="14" fill="#b87338" stroke="#1a2740" stroke-width="3"/>' +
          '<!-- Ear -->' +
          '<ellipse cx="64" cy="26" rx="7" ry="4" fill="#b87338" stroke="#1a2740" stroke-width="2.4" transform="rotate(-25 64 26)"/>' +
          '<!-- Antlers -->' +
          '<path d="M72 22 L68 6 M69 14 L60 11 M82 22 L88 6 M85 13 L95 10" fill="none" stroke="#5c3a21" stroke-width="3.6" stroke-linecap="round"/>' +
          '<!-- Eye & Smile -->' +
          '<circle cx="81" cy="33" r="2.6" fill="#1a2740"/>' +
          '<circle cx="82" cy="32" r="0.9" fill="#ffffff"/>' +
          '<path d="M84 41 Q89 44 92 40" fill="none" stroke="#1a2740" stroke-width="2" stroke-linecap="round"/>' +
          '<!-- Glowing Red Nose -->' +
          '<circle cx="96" cy="36" r="8" fill="#ff3b3b" opacity="0.32"/>' +
          '<circle cx="96" cy="36" r="5" fill="#e11d48" stroke="#1a2740" stroke-width="2"/>' +
          '<circle cx="94.5" cy="34.5" r="1.4" fill="#ffffff"/>' +
        '</g>' +
      '</svg>'
    );
  }

  function getAvatarSVG(avatarId) {
    var map = {
      santa:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#fee2e2"/>' +
          '<circle cx="40" cy="46" r="20" fill="#ffe0c2" stroke="#1a2740" stroke-width="2.8"/>' +
          '<path d="M21 48 C21 70 59 70 59 48 C52 56 46 53 40 57 C34 53 28 56 21 48 Z" fill="#ffffff" stroke="#1a2740" stroke-width="2.5"/>' +
          '<circle cx="33" cy="42" r="2.6" fill="#1a2740"/><circle cx="47" cy="42" r="2.6" fill="#1a2740"/>' +
          '<circle cx="28" cy="47" r="3.4" fill="#f87171" opacity="0.65"/><circle cx="52" cy="47" r="3.4" fill="#f87171" opacity="0.65"/>' +
          '<circle cx="40" cy="46" r="3.2" fill="#e85d5d"/>' +
          '<path d="M20 35 C22 14 52 10 62 28 L57 36 Z" fill="#d9383a" stroke="#1a2740" stroke-width="2.6" stroke-linejoin="round"/>' +
          '<rect x="18" y="31" width="43" height="8" rx="4" fill="#ffffff" stroke="#1a2740" stroke-width="2.4"/>' +
          '<circle cx="64" cy="28" r="5.5" fill="#ffffff" stroke="#1a2740" stroke-width="2.2"/>' +
        '</svg>',
      reindeer:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#fef3c7"/>' +
          '<path d="M28 28 L20 11 M24 19 L14 18 M52 28 L60 11 M56 19 L66 18" stroke="#5c3a21" stroke-width="4" stroke-linecap="round"/>' +
          '<ellipse cx="21" cy="36" rx="8" ry="5" fill="#b87338" stroke="#1a2740" stroke-width="2.4" transform="rotate(-20 21 36)"/>' +
          '<ellipse cx="59" cy="36" rx="8" ry="5" fill="#b87338" stroke="#1a2740" stroke-width="2.4" transform="rotate(20 59 36)"/>' +
          '<circle cx="40" cy="47" r="21" fill="#b87338" stroke="#1a2740" stroke-width="2.8"/>' +
          '<ellipse cx="40" cy="55" rx="14" ry="10" fill="#f3d5b5"/>' +
          '<circle cx="32" cy="43" r="2.8" fill="#1a2740"/><circle cx="48" cy="43" r="2.8" fill="#1a2740"/>' +
          '<circle cx="40" cy="51" r="6" fill="#e11d48" stroke="#1a2740" stroke-width="2.2"/>' +
          '<circle cx="38" cy="49" r="1.6" fill="#ffffff"/>' +
          '<path d="M34 60 Q40 64 46 60" fill="none" stroke="#1a2740" stroke-width="2.2" stroke-linecap="round"/>' +
        '</svg>',
      snowman:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#dbeafe"/>' +
          '<circle cx="40" cy="49" r="21" fill="#ffffff" stroke="#1a2740" stroke-width="2.8"/>' +
          '<path d="M24 34 C26 18 54 18 56 34 Z" fill="#1b8a5a" stroke="#1a2740" stroke-width="2.5"/>' +
          '<rect x="21" y="30" width="38" height="7" rx="3.5" fill="#d9383a" stroke="#1a2740" stroke-width="2.2"/>' +
          '<circle cx="40" cy="17" r="5" fill="#ffffff" stroke="#1a2740" stroke-width="2.2"/>' +
          '<circle cx="33" cy="45" r="2.6" fill="#1a2740"/><circle cx="47" cy="45" r="2.6" fill="#1a2740"/>' +
          '<path d="M40 48 L54 51 L40 54 Z" fill="#f97316" stroke="#1a2740" stroke-width="2" stroke-linejoin="round"/>' +
          '<circle cx="28" cy="52" r="3.2" fill="#fda4af" opacity="0.8"/><circle cx="52" cy="52" r="3.2" fill="#fda4af" opacity="0.8"/>' +
          '<path d="M24 64 Q40 70 56 64" fill="none" stroke="#d9383a" stroke-width="6" stroke-linecap="round"/>' +
        '</svg>',
      gingerbread:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#ffedd5"/>' +
          '<circle cx="40" cy="44" r="22" fill="#c67c3b" stroke="#1a2740" stroke-width="2.8"/>' +
          '<path d="M24 31 Q32 25 40 31 Q48 25 56 31" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>' +
          '<circle cx="32" cy="43" r="3" fill="#1a2740"/><circle cx="48" cy="43" r="3" fill="#1a2740"/>' +
          '<circle cx="33" cy="42" r="1" fill="#ffffff"/><circle cx="49" cy="42" r="1" fill="#ffffff"/>' +
          '<circle cx="27" cy="49" r="3.2" fill="#f87171" opacity="0.7"/><circle cx="53" cy="49" r="3.2" fill="#f87171" opacity="0.7"/>' +
          '<path d="M32 52 Q40 59 48 52" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>' +
          '<path d="M31 66 L40 62 L49 66 L49 72 L40 68 L31 72 Z" fill="#d9383a" stroke="#1a2740" stroke-width="2" stroke-linejoin="round"/>' +
        '</svg>',
      penguin:
        '<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">' +
          '<rect width="80" height="80" rx="40" fill="#e0f2fe"/>' +
          '<circle cx="40" cy="48" r="22" fill="#2b3d59" stroke="#1a2740" stroke-width="2.8"/>' +
          '<path d="M26 50 C26 36 36 38 40 43 C44 38 54 36 54 50 C54 64 26 64 26 50 Z" fill="#ffffff"/>' +
          '<circle cx="33" cy="45" r="2.6" fill="#1a2740"/><circle cx="47" cy="45" r="2.6" fill="#1a2740"/>' +
          '<path d="M36 49 L44 49 L40 55 Z" fill="#f59e0b" stroke="#1a2740" stroke-width="2" stroke-linejoin="round"/>' +
          '<path d="M24 33 C28 18 52 18 56 33 Z" fill="#d9383a" stroke="#1a2740" stroke-width="2.4"/>' +
          '<rect x="22" y="30" width="36" height="6" rx="3" fill="#ffffff" stroke="#1a2740" stroke-width="2.2"/>' +
          '<circle cx="40" cy="18" r="4.5" fill="#ffffff" stroke="#1a2740" stroke-width="2"/>' +
        '</svg>'
    };
    return map[avatarId] || map.santa;
  }

  /* ------------------------------------------------------------------------
     Data Layer (Demo + Local Storage + Live GAS)
     ------------------------------------------------------------------------ */
  function loadLocalCards() {
    try {
      var raw = localStorage.getItem(LS_LOCAL_CARDS);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.map(normalizeLetter) : [];
    } catch (e) { return []; }
  }

  function saveLocalCard(item) {
    var arr = loadLocalCards();
    arr.unshift(item);
    safeStorageSet(LS_LOCAL_CARDS, JSON.stringify(arr.slice(0, 120)));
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
    if (!/^https?:/i.test(base)) {
      base = 'https://arpowchao.github.io/Action/christmas-mail/';
    }
    var url = new URL(base);
    url.searchParams.set('mode', 'write');
    if (state.gasUrl && !String(CFG.gasUrl || '').trim()) {
      url.searchParams.set('gas', state.gasUrl);
    }
    return url.toString();
  }

  function updateConnectionBadge(status, labelText) {
    var btn = $('conn-status');
    var pill = $('gas-mode-pill');
    if (!btn) return;
    btn.classList.remove('is-live', 'is-error');
    if (status === 'live') btn.classList.add('is-live');
    if (status === 'error') btn.classList.add('is-error');
    var span = btn.querySelector('.conn-label');
    if (span) span.textContent = labelText;
    if (pill) {
      pill.textContent = status === 'live'
        ? '目前：已連線 Google 試算表即時同步'
        : '目前：展示模式（Demo + 本機試寫）';
    }
  }

  function getFilteredLetters() {
    var q = state.searchQuery.trim().toLowerCase();
    return state.letters.filter(function (it) {
      if (state.activeGroup !== 'ALL' && it.group !== state.activeGroup) return false;
      if (q) {
        var hay = (it.recipient + ' ' + it.sender + ' ' + it.message).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function applyLetters(list, isInitial) {
    var normalized = list.map(normalizeLetter);
    normalized.sort(function (a, b) {
      return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    });

    var newlyArrived = [];
    for (var i = 0; i < normalized.length; i++) {
      var item = normalized[i];
      if (!isInitial && !state.knownIds.has(item.id)) {
        newlyArrived.push(item);
      }
      state.knownIds.add(item.id);
    }

    state.letters = normalized;
    if (normalized.length > 0) {
      state.lastTimestamp = normalized[0].timestamp;
    }

    var countEl = $('letter-count');
    if (countEl) countEl.textContent = String(normalized.length);

    syncCanvasCards(newlyArrived);
  }

  async function refreshLetters(isInitial) {
    if (state.fetchPromise) return state.fetchPromise;

    state.fetchPromise = (async function () {
      if (!state.gasUrl) {
        state.isLive = false;
        updateConnectionBadge('demo', '展示模式（點此接 GAS）');
        var demo = (CFG.demoLetters || []).map(normalizeLetter);
        var local = loadLocalCards();
        var merged = local.concat(demo);
        applyLetters(merged, isInitial);
        return;
      }

      try {
        var sep = state.gasUrl.indexOf('?') === -1 ? '?' : '&';
        var reqUrl = state.gasUrl + sep + 'action=list&_t=' + Date.now();
        var res = await fetch(reqUrl, { method: 'GET' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        var data = await res.json();
        if (!data || data.ok === false) throw new Error((data && data.error) || 'GAS 回傳異常');
        state.isLive = true;
        updateConnectionBadge('live', '試算表即時連線中');
        if (data.eventTitle && $('event-title')) {
          $('event-title').textContent = data.eventTitle;
        }
        applyLetters(Array.isArray(data.items) ? data.items : [], isInitial);
      } catch (err) {
        updateConnectionBadge('error', 'GAS 連線失敗（點此重設）');
        if (isInitial) {
          var fallback = loadLocalCards().concat((CFG.demoLetters || []).map(normalizeLetter));
          applyLetters(fallback, true);
        }
      }
    })();

    try {
      await state.fetchPromise;
    } finally {
      state.fetchPromise = null;
    }
  }

  async function submitLetter(payload) {
    var newItem = normalizeLetter({
      id: 'xm-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      group: payload.group,
      recipient: payload.recipient,
      sender: payload.sender || '神祕小天使',
      avatar: payload.avatar || 'santa',
      message: payload.message
    });

    if (!state.gasUrl) {
      saveLocalCard(newItem);
      safeStorageSet(LS_SYNC_PING, String(Date.now()));
      await refreshLetters(false);
      return { ok: true, status: 'approved', item: newItem, mode: 'demo' };
    }

    // Send both dedicated `recipient` AND compatible payload
    var body = {
      group: newItem.group,
      recipient: newItem.recipient,
      sender: newItem.sender,
      avatar: newItem.avatar,
      message: newItem.message,
      clientId: getClientId()
    };

    var res = await fetch(state.gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });
    if (!res.ok) throw new Error('連線失敗（HTTP ' + res.status + '）');
    var data = await res.json();
    if (!data || !data.ok) {
      throw new Error((data && data.error) || '送出失敗，請稍後再試');
    }
    safeStorageSet(LS_SYNC_PING, String(Date.now()));
    return {
      ok: true,
      status: data.status || 'approved',
      item: data.item ? normalizeLetter(data.item) : newItem,
      mode: 'live'
    };
  }

  /* ------------------------------------------------------------------------
     4-Step Sleigh + Card Open + Toss into Chimney + Sleigh Exit Storyboard
     ------------------------------------------------------------------------ */
  function makeEmptyHintLetter() {
    var msg = state.searchQuery.trim()
      ? '目前還沒有寫給「' + state.searchQuery.trim() + '」的聖誕小卡喔！點右下角掃碼，成為第一個寄給他的人吧 🎁'
      : '這個分類目前還沒有聖誕小卡！快掃描右下角 QR Code，讓聖誕老人坐雪橇幫你送第一張小卡進煙囪 🎄';
    return normalizeLetter({
      id: 'hint-empty',
      timestamp: new Date().toISOString(),
      group: state.activeGroup === 'ALL' ? '給全班大家' : state.activeGroup,
      recipient: state.searchQuery.trim() || '等待第一張祝福',
      sender: '聖誕雪橇站長',
      avatar: 'santa',
      message: msg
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

    var ring = document.querySelector('#card-postmark .postmark-ring');
    if (ring) ring.textContent = meta.stamp || '雪';
    var fcStamp = $('fc-stamp');
    if (fcStamp) fcStamp.textContent = meta.stamp || '雪';
  }

  function resetSleighStageClasses() {
    var sleigh = $('sleigh-actor');
    var flying = $('flying-card');
    var chimney = $('chimney-target');
    var climber = $('santa-climber');
    var toast = $('chimney-toast');
    var card = $('xmas-card');

    sleigh.classList.remove('phase-enter', 'phase-parked', 'phase-exit', 'show-speech');
    flying.classList.remove('anim-drop', 'anim-toss');
    flying.hidden = true;
    if (climber) {
      climber.classList.remove('anim-climb');
      climber.hidden = true;
    }
    chimney.classList.remove('is-gulp');
    toast.hidden = true;
    card.classList.remove('is-entering', 'is-folding', 'is-hidden-phase');
  }

  function openCardWithSleigh(letter, options) {
    if (!letter) return;
    options = options || {};
    clearAnimTimers();
    stopAutoProgress();

    state.currentLetterId = letter.id;
    state.modalOpen = true;
    state.isAnimating = true;

    populateCardUI(letter);

    var modal = $('letter-modal');
    var sleigh = $('sleigh-actor');
    var speech = $('sleigh-speech');
    var flying = $('flying-card');
    var chimney = $('chimney-target');
    var card = $('xmas-card');

    resetSleighStageClasses();
    modal.hidden = false;
    card.classList.add('is-hidden-phase');
    chimney.classList.add('is-visible');

    // Step 1: Santa rides sleigh into the frame!
    speech.textContent = 'Ho Ho Ho! 給「' + letter.recipient + '」的小卡 🎄';
    void sleigh.offsetWidth;
    sleigh.classList.add('phase-enter');

    scheduleAnim(function () {
      sleigh.classList.add('show-speech');
    }, 360);

    // Step 2: Sleigh parks & drops folded Christmas card -> opens into full card!
    scheduleAnim(function () {
      sleigh.classList.remove('phase-enter');
      sleigh.classList.add('phase-parked');
      flying.hidden = false;
      void flying.offsetWidth;
      flying.classList.add('anim-drop');
    }, 960);

    scheduleAnim(function () {
      flying.hidden = true;
      flying.classList.remove('anim-drop');
      card.classList.remove('is-hidden-phase');
      card.classList.add('is-entering');
      state.isAnimating = false;
      if (state.autoPlay) {
        startAutoProgress();
      }
    }, 1480);
  }

  function tossIntoChimneyAndExit(afterAction, nextLetter) {
    if (!state.modalOpen || state.isAnimating) return;
    clearAnimTimers();
    stopAutoProgress();
    state.isAnimating = true;

    var modal = $('letter-modal');
    var sleigh = $('sleigh-actor');
    var speech = $('sleigh-speech');
    var flying = $('flying-card');
    var chimney = $('chimney-target');
    var climber = $('santa-climber');
    var toast = $('chimney-toast');
    var card = $('xmas-card');

    var recipientName = $('card-recipient').textContent || '大家';

    // Step 3A: Fold card and toss it toward the Christmas cottage chimney!
    card.classList.remove('is-entering');
    card.classList.add('is-folding');

    scheduleAnim(function () {
      card.classList.add('is-hidden-phase');
      card.classList.remove('is-folding');
      flying.hidden = false;
      flying.classList.remove('anim-drop', 'anim-toss');
      void flying.offsetWidth;
      flying.classList.add('anim-toss');
    }, 240);

    // Step 3B: Santa hops down to the brick chimney and climbs in to deliver the card!
    scheduleAnim(function () {
      speech.textContent = '我來爬進煙囪放禮物囉！🎅';
      if (climber) {
        climber.hidden = false;
        climber.classList.remove('anim-climb');
        void climber.offsetWidth;
        climber.classList.add('anim-climb');
      }
    }, 520);

    // Impact inside chimney -> house glows, stockings wiggle, sparkles burst + snowman cheers!
    scheduleAnim(function () {
      flying.hidden = true;
      flying.classList.remove('anim-toss');
      chimney.classList.remove('is-gulp');
      void chimney.offsetWidth;
      chimney.classList.add('is-gulp');
      toast.textContent = '🎅 聖誕老人爬進煙囪送給「' + recipientName + '」囉！';
      toast.hidden = false;
      triggerCanvasChimneyCelebration();
    }, 1020);

    // Step 4: Santa pops back out of chimney, hops on his big sleigh, and rides away!
    scheduleAnim(function () {
      if (climber) {
        climber.hidden = true;
        climber.classList.remove('anim-climb');
      }
      speech.textContent = afterAction === 'next' ? '送進煙囪囉！坐雪橇拿下一張 🛷✨' : '祝福送進屋子囉！Merry Christmas! 🎅';
      sleigh.classList.add('show-speech');
      sleigh.classList.remove('phase-parked');
      void sleigh.offsetWidth;
      sleigh.classList.add('phase-exit');
    }, 2050);

    scheduleAnim(function () {
      state.isAnimating = false;
      if (afterAction === 'next' && nextLetter) {
        openCardWithSleigh(nextLetter);
      } else {
        chimney.classList.remove('is-visible');
        modal.hidden = true;
        state.modalOpen = false;
        resetSleighStageClasses();
      }
    }, 3020);
  }

  function closeModalImmediately() {
    clearAnimTimers();
    stopAutoProgress();
    state.isAnimating = false;
    state.modalOpen = false;
    $('chimney-target').classList.remove('is-visible');
    $('letter-modal').hidden = true;
    resetSleighStageClasses();
  }

  function getAdjacentLetter(step) {
    var list = getFilteredLetters();
    if (list.length === 0) return makeEmptyHintLetter();
    var idx = list.findIndex(function (it) { return it.id === state.currentLetterId; });
    if (idx === -1) idx = 0;
    else idx = (idx + step + list.length) % list.length;
    return list[idx];
  }

  function startAutoProgress() {
    stopAutoProgress();
    var sec = Math.max(4, Number(CFG.autoRotateSec) || 9);
    state.autoStartAt = performance.now();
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
      var next = getAdjacentLetter(1);
      tossIntoChimneyAndExit('next', next);
    }, sec * 1000);
  }

  function stopAutoProgress() {
    if (state.autoTimer) {
      clearTimeout(state.autoTimer);
      state.autoTimer = null;
    }
    var bar = $('card-progress');
    if (bar) {
      bar.style.transition = 'none';
      bar.style.width = '0%';
    }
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
        openCardWithSleigh(list[0] || makeEmptyHintLetter());
      } else if (!state.isAnimating) {
        startAutoProgress();
      }
    } else {
      stopAutoProgress();
    }
  }

  /* ------------------------------------------------------------------------
     Snowy Village Interactive Canvas
     ------------------------------------------------------------------------ */
  var canvas, ctx;
  var W = 1280, H = 720, DPR = 1, S = 1;
  var stars = [];
  var snowflakes = [];
  var smokePuffs = [];
  var celebrateSparks = [];
  var floatingCards = [];
  var bgSleigh = { x: -240, y: 110, speed: 64, active: false, cooldown: 2 };
  var snowman = {
    x: 0,
    y: 0,
    scale: 1,
    jumpTimer: 0,
    cheerTimer: 0,
    blinkTimer: 2.5,
    blinking: false
  };
  var pointer = { x: -999, y: -999 };
  var lastFrameTime = performance.now();

  function triggerCanvasChimneyCelebration() {
    snowman.cheerTimer = 2.6;
    snowman.jumpTimer = 0.7;
    var cx = W * 0.74 + 34;
    var cy = H * 0.72 - 92;
    for (var i = 0; i < 18; i++) {
      celebrateSparks.push({
        x: cx + (Math.random() - 0.5) * 26,
        y: cy,
        vx: (Math.random() - 0.5) * 95,
        vy: -70 - Math.random() * 110,
        life: 1,
        color: i % 3 === 0 ? '#fde047' : (i % 3 === 1 ? '#fb7185' : '#ffffff'),
        size: 3 + Math.random() * 4
      });
    }
  }

  function initCanvasEntities() {
    stars = [];
    for (var i = 0; i < 95; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random() * 0.58,
        r: 0.8 + Math.random() * 2.1,
        phase: Math.random() * Math.PI * 2,
        speed: 1.2 + Math.random() * 2.4
      });
    }

    snowflakes = [];
    for (var j = 0; j < 110; j++) {
      snowflakes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1.4 + Math.random() * 3.2,
        vy: 20 + Math.random() * 44,
        vx: -14 - Math.random() * 22,
        sway: Math.random() * Math.PI * 2,
        alpha: 0.45 + Math.random() * 0.5
      });
    }
  }

  function resizeCanvas() {
    if (!canvas) return;
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    S = Math.max(0.95, Math.min(1.9, Math.min(W / 1150, H / 620)));
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    snowman.x = Math.min(W * 0.61, W - 260);
    snowman.y = H * 0.85;
    snowman.scale = S * 1.15;
  }

  function createFloatingCardActor(letter, isNew, slotIdx, slotTotal) {
    var meta = getGroupMeta(letter.group);
    var bandTop = Math.max(125, H * 0.17);
    var bandBot = Math.max(bandTop + 120, H * 0.56);
    var startX;
    if (isNew) {
      startX = -95;
    } else if (typeof slotIdx === 'number' && slotTotal > 0) {
      var seg = Math.max(240, W - 160) / slotTotal;
      startX = 80 + seg * (slotIdx + 0.5) + (Math.random() - 0.5) * seg * 0.65;
    } else {
      startX = 80 + Math.random() * Math.max(240, W - 160);
    }
    return {
      letter: letter,
      color: meta.color,
      ribbon: meta.ribbon || '#f5b942',
      stamp: meta.stamp || '雪',
      x: startX,
      y: bandTop + Math.random() * (bandBot - bandTop),
      vx: (22 + Math.random() * 24) * (Math.random() < 0.3 ? -1 : 1),
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 12 + Math.random() * 14,
      scale: (0.94 + Math.random() * 0.24) * Math.max(1, S * 0.96),
      isNew: !!isNew,
      newTimer: isNew ? 16 : 0
    };
  }

  function syncCanvasCards(newlyArrived) {
    var list = getFilteredLetters();
    var maxOnScreen = Math.min(24, list.length);
    var existingById = {};
    for (var i = 0; i < floatingCards.length; i++) {
      existingById[floatingCards[i].letter.id] = floatingCards[i];
    }

    var newIds = new Set((newlyArrived || []).map(function (it) { return it.id; }));
    var nextActors = [];

    for (var j = 0; j < maxOnScreen; j++) {
      var item = list[j];
      if (existingById[item.id]) {
        existingById[item.id].letter = item;
        nextActors.push(existingById[item.id]);
      } else {
        var actor = createFloatingCardActor(item, newIds.has(item.id), j, maxOnScreen);
        if (newIds.has(item.id)) {
          actor.vx = Math.abs(actor.vx) + 18;
        }
        nextActors.push(actor);
      }
    }
    floatingCards = nextActors;
  }

  function drawSkyAndAurora(t) {
    // Interpolate between Cozy Christmas Eve Night and Shimmering Aurora Night
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    if (state.auroraMix < 0.02) {
      grad.addColorStop(0, '#0b1830');
      grad.addColorStop(0.55, '#193663');
      grad.addColorStop(1, '#2d5284');
    } else {
      grad.addColorStop(0, '#061529');
      grad.addColorStop(0.45, '#0e3554');
      grad.addColorStop(1, '#1d4f6e');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Aurora Ribbons
    if (state.auroraMix > 0.02) {
      ctx.save();
      ctx.globalAlpha = state.auroraMix * 0.48;
      for (var band = 0; band < 3; band++) {
        ctx.beginPath();
        var baseY = H * (0.14 + band * 0.09);
        ctx.moveTo(0, baseY);
        for (var x = 0; x <= W; x += 40) {
          var wave = Math.sin(x * 0.0045 + t * (0.6 + band * 0.2) + band * 1.8) * 34;
          ctx.lineTo(x, baseY + wave);
        }
        ctx.lineTo(W, baseY - 90);
        ctx.lineTo(0, baseY - 90);
        ctx.closePath();
        var ag = ctx.createLinearGradient(0, baseY - 80, 0, baseY + 40);
        ag.addColorStop(0, 'rgba(52, 211, 153, 0)');
        ag.addColorStop(0.5, band === 1 ? 'rgba(96, 165, 250, 0.55)' : 'rgba(52, 211, 153, 0.55)');
        ag.addColorStop(1, 'rgba(167, 139, 250, 0)');
        ctx.fillStyle = ag;
        ctx.fill();
      }
      ctx.restore();
    }

    // Twinkling Stars
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.fillStyle = 'rgba(255, 248, 220, ' + a.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Warm Crescent Moon
    var mx = W * 0.82;
    var my = H * 0.17;
    var moonGlow = ctx.createRadialGradient(mx, my, 12, mx, my, 92);
    moonGlow.addColorStop(0, 'rgba(255, 244, 198, 0.35)');
    moonGlow.addColorStop(1, 'rgba(255, 244, 198, 0)');
    ctx.fillStyle = moonGlow;
    ctx.beginPath();
    ctx.arc(mx, my, 92, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff5cc';
    ctx.beginPath();
    ctx.arc(mx, my, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = state.auroraMix > 0.4 ? '#0a2540' : '#12294e';
    ctx.beginPath();
    ctx.arc(mx + 12, my - 8, 29, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBackgroundSleigh(dt, t) {
    if (state.modalOpen) return;
    if (!bgSleigh.active) {
      bgSleigh.cooldown -= dt;
      if (bgSleigh.cooldown <= 0) {
        bgSleigh.active = true;
        bgSleigh.x = -260;
        bgSleigh.y = H * (0.14 + Math.random() * 0.13);
      }
      return;
    }

    bgSleigh.x += (bgSleigh.speed + 16) * dt;
    var sy = bgSleigh.y + Math.sin(t * 2.5) * 11;
    if (bgSleigh.x > W + 280) {
      bgSleigh.active = false;
      bgSleigh.cooldown = 7 + Math.random() * 6;
      return;
    }

    ctx.save();
    ctx.translate(bgSleigh.x, sy);
    ctx.scale(S * 1.45, S * 1.45);

    // Sparkling Golden Stardust Trail
    for (var i = 0; i < 9; i++) {
      ctx.fillStyle = 'rgba(253, 224, 71, ' + (0.78 - i * 0.08).toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(-16 - i * 12, 16 + Math.sin(t * 6 + i) * 5, 3.2 - i * 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // Gift Sack
    ctx.fillStyle = '#1b8a5a';
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(16, 6, 13, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute Santa sitting in Sleigh
    ctx.fillStyle = '#d9383a';
    ctx.beginPath();
    ctx.arc(36, 6, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe0c2';
    ctx.beginPath();
    ctx.arc(38, -5, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(40, -1, 5, 0, Math.PI);
    ctx.fill();
    // Santa Hat
    ctx.fillStyle = '#d9383a';
    ctx.beginPath();
    ctx.moveTo(31, -9); ctx.lineTo(39, -20); ctx.lineTo(45, -9);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(39, -20, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Big Crimson Sleigh Body + Gold Runners
    ctx.fillStyle = '#d9383a';
    ctx.beginPath();
    ctx.roundRect(2, 8, 52, 17, 7);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#f5b942';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-4, 30);
    ctx.lineTo(58, 30);
    ctx.quadraticCurveTo(68, 30, 69, 20);
    ctx.stroke();

    // Golden Reins
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(52, 14);
    ctx.quadraticCurveTo(82, 22, 118, 10);
    ctx.stroke();

    // Two Prancing Reindeer!
    var deerXs = [92, 130];
    for (var d = 0; d < deerXs.length; d++) {
      var dx = deerXs[d];
      var dy = Math.sin(t * 7 + d * 1.4) * 3;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.strokeStyle = '#7c4720';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-6, 16); ctx.lineTo(-12, 27);
      ctx.moveTo(8, 16); ctx.lineTo(14, 26);
      ctx.stroke();
      ctx.fillStyle = '#b87338';
      ctx.strokeStyle = '#1a2740';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(0, 14, 14, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(13, 6, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Antlers
      ctx.strokeStyle = '#5c3a21';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(12, 0); ctx.lineTo(10, -9);
      ctx.moveTo(15, 0); ctx.lineTo(19, -8);
      ctx.stroke();
      // Lead Reindeer Rudolph Glowing Red Nose
      if (d === 1) {
        ctx.fillStyle = 'rgba(255, 59, 59, 0.45)';
        ctx.beginPath(); ctx.arc(21, 6, 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(21, 6, 2.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawStocking(x, y, s, color, sway) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sway || 0);
    ctx.scale(s, s);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(5, 0);
    ctx.lineTo(5, 13);
    ctx.quadraticCurveTo(5, 19, -3, 19);
    ctx.quadraticCurveTo(-11, 19, -11, 13);
    ctx.quadraticCurveTo(-11, 9, -5, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Fluffy white cuff
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(-6.5, -3, 13, 5, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawGiftBox(x, y, w, h, boxColor, ribbonColor) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = boxColor;
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h, w, h, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ribbonColor;
    ctx.fillRect(-3, -h, 6, h);
    ctx.fillRect(-w / 2, -h * 0.56, w, 5);
    // Cute Bow
    ctx.beginPath();
    ctx.ellipse(-5, -h - 3, 5, 3, -0.4, 0, Math.PI * 2);
    ctx.ellipse(5, -h - 3, 5, 3, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawDecoratedChristmasTree(x, y, s, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    // Shadow
    ctx.fillStyle = 'rgba(26, 39, 64, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 56, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Trunk
    ctx.fillStyle = '#6b4226';
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2.4;
    ctx.fillRect(-10, -18, 20, 24);
    ctx.strokeRect(-10, -18, 20, 24);

    // 4 Rich Pine Tiers
    var tiers = [
      { y: -14, w: 64, h: 44, c: '#166534' },
      { y: -44, w: 54, h: 42, c: '#15803d' },
      { y: -72, w: 42, h: 38, c: '#1b8a5a' },
      { y: -98, w: 28, h: 34, c: '#229968' }
    ];
    for (var i = 0; i < tiers.length; i++) {
      var tr = tiers[i];
      ctx.fillStyle = tr.c;
      ctx.beginPath();
      ctx.moveTo(0, tr.y - tr.h);
      ctx.lineTo(-tr.w, tr.y);
      ctx.lineTo(tr.w, tr.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Snow trim on bough
      ctx.fillStyle = '#f8fbff';
      ctx.beginPath();
      ctx.moveTo(0, tr.y - tr.h);
      ctx.lineTo(-tr.w * 0.38, tr.y - tr.h * 0.56);
      ctx.lineTo(0, tr.y - tr.h * 0.66);
      ctx.lineTo(tr.w * 0.38, tr.y - tr.h * 0.56);
      ctx.closePath();
      ctx.fill();
    }

    // Glowing Star Topper
    var starGlow = ctx.createRadialGradient(0, -138, 3, 0, -138, 28);
    starGlow.addColorStop(0, 'rgba(253, 224, 71, 0.85)');
    starGlow.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = starGlow;
    ctx.beginPath();
    ctx.arc(0, -138, 28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    for (var p = 0; p < 10; p++) {
      var ang = (p * Math.PI) / 5 - Math.PI / 2;
      var rad = p % 2 === 0 ? 15 : 6.5;
      var px = Math.cos(ang) * rad;
      var py = -138 + Math.sin(ang) * rad;
      if (p === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Blinking Colorful Ornaments & Lights
    var bulbs = [
      [-28, -24, '#ef4444'], [0, -28, '#fde047'], [28, -22, '#60a5fa'],
      [-34, -52, '#f472b6'], [-10, -56, '#fde047'], [16, -54, '#ef4444'], [32, -48, '#34d399'],
      [-22, -82, '#60a5fa'], [4, -84, '#ef4444'], [22, -78, '#fde047'],
      [-10, -108, '#fde047'], [10, -104, '#f472b6']
    ];
    for (var b = 0; b < bulbs.length; b++) {
      var pulse = 0.6 + 0.4 * Math.sin(t * 4.5 + b * 1.1);
      ctx.fillStyle = bulbs[b][2];
      ctx.globalAlpha = pulse;
      ctx.beginPath();
      ctx.arc(bulbs[b][0], bulbs[b][1], 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#1a2740';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Pile of Wrapped Gifts under the Christmas Tree!
    drawGiftBox(-34, 8, 26, 20, '#d9383a', '#fde047');
    drawGiftBox(-6, 10, 22, 18, '#2563eb', '#f87171');
    drawGiftBox(24, 8, 28, 22, '#f59e0b', '#d9383a');
    drawGiftBox(46, 10, 18, 15, '#1b8a5a', '#ffffff');

    ctx.restore();
  }

  function drawStreetLamp(x, y, s, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    var glow = 0.62 + 0.16 * Math.sin(t * 3 + x);
    var lg = ctx.createRadialGradient(0, -68, 4, 0, -68, 48);
    lg.addColorStop(0, 'rgba(254, 240, 138, ' + glow.toFixed(2) + ')');
    lg.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(0, -68, 48, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -62); ctx.stroke();
    ctx.fillStyle = '#fef08a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(-8, -78, 16, 18, 4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1a2740';
    ctx.beginPath(); ctx.moveTo(-11, -78); ctx.lineTo(0, -87); ctx.lineTo(11, -78); ctx.closePath(); ctx.fill();
    // Tiny Red Bow on Lamp Post
    ctx.fillStyle = '#d9383a';
    ctx.beginPath(); ctx.arc(0, -48, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawCandyCane(x, y, s, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.scale(s, s);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, -24);
    ctx.arc(7, -24, 7, Math.PI, 0, false);
    ctx.stroke();
    ctx.strokeStyle = '#d9383a';
    ctx.lineWidth = 4;
    ctx.setLineDash([4, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  function drawPineTree(x, y, s, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = '#4a3222';
    ctx.fillRect(-5, 0, 10, 18);
    var tiers = [
      { y: -6, w: 34, h: 28 },
      { y: -24, w: 28, h: 26 },
      { y: -42, w: 21, h: 24 }
    ];
    for (var i = 0; i < tiers.length; i++) {
      var tr = tiers[i];
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, tr.y - tr.h);
      ctx.lineTo(-tr.w, tr.y);
      ctx.lineTo(tr.w, tr.y);
      ctx.closePath();
      ctx.fill();
      // Snow cap on tree tip
      ctx.fillStyle = '#f1f5f9';
      ctx.beginPath();
      ctx.moveTo(0, tr.y - tr.h);
      ctx.lineTo(-tr.w * 0.45, tr.y - tr.h * 0.5);
      ctx.lineTo(0, tr.y - tr.h * 0.62);
      ctx.lineTo(tr.w * 0.45, tr.y - tr.h * 0.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawSnowyVillage(dt, t) {
    // Distant Mountain Silhouettes
    ctx.fillStyle = '#1b355c';
    ctx.beginPath();
    ctx.moveTo(0, H * 0.78);
    ctx.quadraticCurveTo(W * 0.22, H * 0.60, W * 0.46, H * 0.74);
    ctx.quadraticCurveTo(W * 0.72, H * 0.56, W, H * 0.72);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();

    // Back Snowy Hill
    ctx.fillStyle = '#dce9f7';
    ctx.beginPath();
    ctx.moveTo(0, H * 0.80);
    ctx.quadraticCurveTo(W * 0.30, H * 0.72, W * 0.62, H * 0.79);
    ctx.quadraticCurveTo(W * 0.84, H * 0.72, W, H * 0.77);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();

    // Pine Forest
    var treeXs = [0.06, 0.13, 0.20, 0.31, 0.44, 0.52, 0.89, 0.95];
    for (var i = 0; i < treeXs.length; i++) {
      var tx = W * treeXs[i];
      var ty = H * (0.77 + (i % 3) * 0.025);
      drawPineTree(tx, ty, (0.85 + (i % 2) * 0.32) * S, i % 2 === 0 ? '#185442' : '#1f6b53');
    }

    // Cozy Left Chalet so the village feels warm and full
    var lx = W * 0.11;
    var ly = H * 0.80;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.scale(S * 1.1, S * 1.1);
    ctx.fillStyle = '#fae8cf';
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2.2;
    ctx.fillRect(-38, -42, 76, 46);
    ctx.strokeRect(-38, -42, 76, 46);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(-24, -28, 18, 16);
    ctx.strokeRect(-24, -28, 18, 16);
    ctx.fillRect(6, -28, 18, 16);
    ctx.strokeRect(6, -28, 18, 16);
    ctx.fillStyle = '#b83b3b';
    ctx.beginPath();
    ctx.moveTo(-48, -38); ctx.lineTo(0, -74); ctx.lineTo(48, -38);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-51, -37); ctx.lineTo(0, -77); ctx.lineTo(51, -37);
    ctx.lineTo(43, -32); ctx.lineTo(0, -66); ctx.lineTo(-43, -32);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Hero Cozy Christmas Cottage with Prominent Brick Chimney + Stockings + Lights
    var cx = W * 0.74;
    var cy = H * 0.81;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(S * 1.12, S * 1.12);

    // Emit gentle chimney smoke puffs
    if (Math.random() < dt * 2.8) {
      smokePuffs.push({
        x: cx + 48 * S * 1.12,
        y: cy - 118 * S * 1.12,
        r: (8 + Math.random() * 6) * S,
        vy: -24 - Math.random() * 14,
        vx: 8 + Math.random() * 12,
        alpha: 0.72
      });
    }

    // Wide Brick Chimney
    ctx.fillStyle = '#b83b3b';
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2.6;
    ctx.fillRect(30, -112, 36, 54);
    ctx.strokeRect(30, -112, 36, 54);
    // Chimney Lip + Thick Snow Cap
    ctx.fillStyle = '#9c2c2c';
    ctx.fillRect(25, -118, 46, 10);
    ctx.strokeRect(25, -118, 46, 10);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(23, -124, 50, 8, 4);
    ctx.fill();
    ctx.stroke();

    // House Wall (Larger, Timber-framed)
    ctx.fillStyle = '#fff5e4';
    ctx.fillRect(-78, -68, 156, 76);
    ctx.strokeRect(-78, -68, 156, 76);

    // Warm Glowing Windows
    var glowPulse = 0.85 + 0.15 * Math.sin(t * 3.2);
    ctx.fillStyle = 'rgba(253, 214, 91, ' + glowPulse.toFixed(2) + ')';
    ctx.fillRect(-60, -46, 36, 30);
    ctx.strokeRect(-60, -46, 36, 30);
    ctx.fillRect(24, -46, 36, 30);
    ctx.strokeRect(24, -46, 36, 30);
    ctx.beginPath();
    ctx.moveTo(-42, -46); ctx.lineTo(-42, -16);
    ctx.moveTo(-60, -31); ctx.lineTo(-24, -31);
    ctx.moveTo(42, -46); ctx.lineTo(42, -16);
    ctx.moveTo(24, -31); ctx.lineTo(60, -31);
    ctx.stroke();

    // Cozy Arched Door + Wreath
    ctx.fillStyle = '#8b4513';
    ctx.fillRect(-14, -44, 28, 52);
    ctx.strokeRect(-14, -44, 28, 52);
    ctx.strokeStyle = '#1b8a5a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, -25, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(0, -32, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Snowy Pitched Roof
    ctx.fillStyle = '#c83737';
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(-94, -62);
    ctx.lineTo(0, -124);
    ctx.lineTo(94, -62);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Roof Snow Mantle
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-98, -60);
    ctx.lineTo(0, -128);
    ctx.lineTo(98, -60);
    ctx.lineTo(86, -52);
    ctx.lineTo(0, -110);
    ctx.lineTo(-86, -52);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Blinking Fairy Lights + Hanging Christmas Stockings under Cottage Eaves!
    var eaveColors = ['#ef4444', '#fde047', '#34d399', '#60a5fa', '#f472b6', '#fde047', '#ef4444'];
    for (var el = 0; el < eaveColors.length; el++) {
      var ex = -68 + el * 22.5;
      ctx.fillStyle = eaveColors[el];
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(t * 4.2 + el);
      ctx.beginPath();
      ctx.arc(ex, -56, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawStocking(-50, -16, 0.72, '#d9383a', Math.sin(t * 2.2) * 0.08);
    drawStocking(-34, -16, 0.72, '#1b8a5a', Math.sin(t * 2.2 + 0.8) * 0.08);
    drawStocking(34, -16, 0.72, '#d9383a', Math.sin(t * 2.2 + 1.5) * 0.08);
    drawStocking(50, -16, 0.72, '#1b8a5a', Math.sin(t * 2.2 + 2.3) * 0.08);

    ctx.restore();

    // Foreground Snow Drift
    ctx.fillStyle = '#f8fbff';
    ctx.beginPath();
    ctx.moveTo(0, H * 0.85);
    ctx.quadraticCurveTo(W * 0.32, H * 0.79, W * 0.66, H * 0.85);
    ctx.quadraticCurveTo(W * 0.85, H * 0.88, W, H * 0.82);
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(26, 39, 64, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Rich Foreground Village Elements (Scaled proportionally for large screens!)
    // 1. Giant Decorated Christmas Tree + Gift Pile on Left-Center Plaza
    drawDecoratedChristmasTree(W * 0.25, H * 0.90, S * 1.18, t);

    // 2. Cozy Wooden Fence with Hanging Christmas Stockings Garland!
    var fStartX = W * 0.35;
    var fEndX = W * 0.53;
    var fY = H * 0.88;
    if (fEndX - fStartX > 90) {
      ctx.save();
      ctx.strokeStyle = '#7c4720';
      ctx.lineWidth = 4 * S;
      for (var fp = 0; fp <= 4; fp++) {
        var px = fStartX + ((fEndX - fStartX) / 4) * fp;
        ctx.beginPath(); ctx.moveTo(px, fY + 14 * S); ctx.lineTo(px, fY - 18 * S); ctx.stroke();
      }
      ctx.lineWidth = 3 * S;
      ctx.beginPath();
      ctx.moveTo(fStartX - 8 * S, fY - 9 * S); ctx.lineTo(fEndX + 8 * S, fY - 9 * S);
      ctx.moveTo(fStartX - 8 * S, fY + 4 * S); ctx.lineTo(fEndX + 8 * S, fY + 4 * S);
      ctx.stroke();
      // Hanging Stockings along the Fence!
      var stColors = ['#d9383a', '#1b8a5a', '#e66a2c', '#d9383a', '#1b8a5a'];
      for (var st = 0; st < 5; st++) {
        var sx = fStartX + 14 * S + ((fEndX - fStartX - 28 * S) / 4) * st;
        drawStocking(sx, fY - 8 * S, 0.96 * S, stColors[st], Math.sin(t * 2.4 + st) * 0.1);
      }
      ctx.restore();
    }

    // 3. Glowing Vintage Streetlamps + Candy Canes + Extra Gifts near Cottage
    drawStreetLamp(W * 0.37, H * 0.88, 1.05 * S, t);
    drawStreetLamp(W * 0.54, H * 0.88, 1.05 * S, t);
    drawCandyCane(W * 0.15, H * 0.91, 1.15 * S, -0.14);
    drawCandyCane(W * 0.49, H * 0.92, 1.1 * S, 0.12);
    drawCandyCane(W * 0.84, H * 0.91, 1.15 * S, -0.1);
    drawGiftBox(W * 0.69, H * 0.91, 26 * S, 20 * S, '#d9383a', '#fde047');
    drawGiftBox(W * 0.725, H * 0.92, 22 * S, 17 * S, '#1b8a5a', '#f87171');

    // Chimney Smoke Puffs
    for (var k = smokePuffs.length - 1; k >= 0; k--) {
      var p = smokePuffs[k];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += 7 * dt;
      p.alpha -= 0.26 * dt;
      if (p.alpha <= 0) {
        smokePuffs.splice(k, 1);
        continue;
      }
      ctx.fillStyle = 'rgba(255, 255, 255, ' + p.alpha.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Chimney Celebration Sparks
    for (var s = celebrateSparks.length - 1; s >= 0; s--) {
      var sp = celebrateSparks[s];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 120 * dt;
      sp.life -= 0.85 * dt;
      if (sp.life <= 0) {
        celebrateSparks.splice(s, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = sp.life;
      ctx.fillStyle = sp.color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCuteSnowman(dt, t) {
    if (snowman.jumpTimer > 0) snowman.jumpTimer = Math.max(0, snowman.jumpTimer - dt);
    if (snowman.cheerTimer > 0) snowman.cheerTimer = Math.max(0, snowman.cheerTimer - dt);

    snowman.blinkTimer -= dt;
    if (snowman.blinkTimer <= 0) {
      snowman.blinking = !snowman.blinking;
      snowman.blinkTimer = snowman.blinking ? 0.14 : (2.4 + Math.random() * 2.5);
    }

    var jumpY = snowman.jumpTimer > 0 ? Math.sin((snowman.jumpTimer / 0.7) * Math.PI) * -28 : 0;
    var sway = Math.sin(t * (snowman.cheerTimer > 0 ? 8 : 2.1)) * (snowman.cheerTimer > 0 ? 0.08 : 0.03);
    var armWave = Math.sin(t * (snowman.cheerTimer > 0 ? 12 : 3.2)) * (snowman.cheerTimer > 0 ? 0.55 : 0.24);

    ctx.save();
    ctx.translate(snowman.x, snowman.y + jumpY);
    ctx.scale(snowman.scale, snowman.scale);
    ctx.rotate(sway);

    // Soft Shadow
    ctx.fillStyle = 'rgba(26, 39, 64, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 26 - jumpY * 0.4, 34, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Twig Arms (waving!)
    ctx.strokeStyle = '#6b4226';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    // Left arm
    ctx.save();
    ctx.translate(-24, -14);
    ctx.rotate(-0.45 + armWave);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(-26, -14);
    ctx.moveTo(-18, -10); ctx.lineTo(-24, -22);
    ctx.stroke();
    ctx.restore();
    // Right arm
    ctx.save();
    ctx.translate(24, -14);
    ctx.rotate(0.45 - armWave);
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(26, -14);
    ctx.moveTo(18, -10); ctx.lineTo(24, -22);
    ctx.stroke();
    ctx.restore();

    // Lower Snowball
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#1a2740';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Coal Buttons
    ctx.fillStyle = '#1a2740';
    ctx.beginPath(); ctx.arc(0, -6, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 6, 3.2, 0, Math.PI * 2); ctx.fill();

    // Head Snowball
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -40, 21, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cozy Red Scarf + Fluttering Tail
    ctx.fillStyle = '#d9383a';
    ctx.beginPath();
    ctx.roundRect(-20, -25, 40, 10, 5);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(8, -18);
    ctx.quadraticCurveTo(18 + Math.sin(t * 4) * 5, -8, 14 + Math.sin(t * 4) * 7, 8);
    ctx.lineTo(4 + Math.sin(t * 4) * 5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Eyes (with blink)
    ctx.fillStyle = '#1a2740';
    if (snowman.blinking) {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-11, -43); ctx.lineTo(-5, -43);
      ctx.moveTo(5, -43); ctx.lineTo(11, -43);
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(-8, -43, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(8, -43, 2.8, 0, Math.PI * 2); ctx.fill();
    }

    // Rosy Cheeks
    ctx.fillStyle = 'rgba(251, 113, 133, 0.58)';
    ctx.beginPath(); ctx.arc(-13, -38, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(13, -38, 3.6, 0, Math.PI * 2); ctx.fill();

    // Carrot Nose
    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.moveTo(0, -40);
    ctx.lineTo(16, -37);
    ctx.lineTo(0, -34);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cheerful Dotted Smile
    ctx.fillStyle = '#1a2740';
    var smilePts = [[-7, -32], [-3.5, -30], [0, -29.5], [3.5, -30], [7, -32]];
    for (var m = 0; m < smilePts.length; m++) {
      ctx.beginPath();
      ctx.arc(smilePts[m][0], smilePts[m][1], 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Knit Santa Beanie + Pom-Pom
    ctx.fillStyle = '#1b8a5a';
    ctx.beginPath();
    ctx.arc(0, -54, 18, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d9383a';
    ctx.beginPath();
    ctx.roundRect(-20, -58, 40, 8, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -73, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cute Hover Ring Hint
    if (snowmanHovered()) {
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, -22, 52, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  function snowmanHovered() {
    var dx = pointer.x - snowman.x;
    var dy = pointer.y - (snowman.y - 22 * snowman.scale);
    return (dx * dx + dy * dy) <= (52 * snowman.scale) * (52 * snowman.scale);
  }

  function drawFloatingCards(dt, t) {
    var hovered = null;

    for (var i = 0; i < floatingCards.length; i++) {
      var c = floatingCards[i];
      c.x += c.vx * dt;
      if (c.newTimer > 0) {
        c.newTimer = Math.max(0, c.newTimer - dt);
        if (c.newTimer === 0) c.isNew = false;
      }

      if (c.vx > 0 && c.x > W + 75) c.x = -75;
      if (c.vx < 0 && c.x < -75) c.x = W + 75;

      var cy = c.y + Math.sin(t * 1.45 + c.swayPhase) * c.swayAmp;
      var tilt = Math.sin(t * 1.3 + c.swayPhase) * 0.08;
      var dx = pointer.x - c.x;
      var dy = pointer.y - cy;
      var isHit = Math.abs(dx) < 42 * c.scale && Math.abs(dy) < 34 * c.scale;
      if (isHit) hovered = { actor: c, x: c.x, y: cy };

      var drawScale = c.scale * (isHit ? 1.18 : 1);

      ctx.save();
      ctx.translate(c.x, cy);
      ctx.rotate(tilt);
      ctx.scale(drawScale, drawScale);

      // Cute Mini Parachute above card
      ctx.strokeStyle = 'rgba(255, 253, 247, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-18, -28); ctx.lineTo(-10, -14);
      ctx.moveTo(18, -28); ctx.lineTo(10, -14);
      ctx.stroke();

      ctx.fillStyle = c.color;
      ctx.strokeStyle = '#1a2740';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -28, 20, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // White stripe on parachute
      ctx.fillStyle = '#fffdf7';
      ctx.beginPath();
      ctx.moveTo(-7, -28);
      ctx.quadraticCurveTo(0, -48, 7, -28);
      ctx.closePath();
      ctx.fill();

      // Glow if NEW or Hovered
      if (c.isNew || isHit) {
        ctx.shadowColor = '#fde047';
        ctx.shadowBlur = 16;
      }

      // Christmas Card Envelope Body
      ctx.fillStyle = '#fffdf7';
      ctx.strokeStyle = '#1a2740';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-30, -16, 60, 40, 7);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Ribbon Cross
      ctx.fillStyle = c.color;
      ctx.fillRect(-3.5, -16, 7, 40);
      ctx.fillRect(-30, 0, 60, 7);

      // Center Stamp Dot
      ctx.fillStyle = c.ribbon;
      ctx.beginPath();
      ctx.arc(0, 3.5, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#1a2740';
      ctx.font = '900 10px "Zen Maru Gothic", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.stamp, 0, 4);

      // Mini Recipient Pill below Card
      var label = 'To ' + c.letter.recipient;
      if (label.length > 9) label = label.slice(0, 8) + '…';
      ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
      var tw = Math.min(86, ctx.measureText(label).width + 12);
      ctx.fillStyle = 'rgba(26, 39, 64, 0.85)';
      ctx.beginPath();
      ctx.roundRect(-tw / 2, 27, tw, 17, 8);
      ctx.fill();
      ctx.fillStyle = '#fffdf7';
      ctx.fillText(label, 0, 36);

      // NEW! Badge
      if (c.isNew) {
        ctx.fillStyle = '#fde047';
        ctx.strokeStyle = '#1a2740';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.roundRect(14, -26, 34, 15, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#a82325';
        ctx.font = '900 9px sans-serif';
        ctx.fillText('NEW!', 31, -18.5);
      }

      ctx.restore();
    }

    state.hoveredCard = hovered;
    state.snowmanHovered = snowmanHovered();

    var tip = $('card-tip');
    if (hovered && !state.modalOpen) {
      canvas.style.cursor = 'pointer';
      var lt = hovered.actor.letter;
      var preview = lt.message.length > 26 ? lt.message.slice(0, 26) + '…' : lt.message;
      tip.textContent = '🎁 To ' + lt.recipient + '（From ' + lt.sender + '）：' + preview;
      tip.style.left = Math.max(150, Math.min(W - 150, hovered.x)) + 'px';
      tip.style.top = Math.max(80, hovered.y - 24) + 'px';
      tip.hidden = false;
    } else if (state.snowmanHovered && !state.modalOpen) {
      canvas.style.cursor = 'pointer';
      tip.textContent = '⛄ 點點雪人打招呼！';
      tip.style.left = Math.max(120, Math.min(W - 120, snowman.x)) + 'px';
      tip.style.top = Math.max(80, snowman.y - 82 * snowman.scale) + 'px';
      tip.hidden = false;
    } else {
      canvas.style.cursor = 'default';
      if (tip && !tip.dataset.sticky) tip.hidden = true;
    }
  }

  function drawSnowflakes(dt, t) {
    for (var i = 0; i < snowflakes.length; i++) {
      var f = snowflakes[i];
      f.y += f.vy * dt;
      f.x += (f.vx + Math.sin(t + f.sway) * 14) * dt;
      if (f.y > H + 10) {
        f.y = -10;
        f.x = Math.random() * W;
      }
      if (f.x < -10) f.x = W + 10;
      if (f.x > W + 10) f.x = -10;

      ctx.fillStyle = 'rgba(255, 255, 255, ' + f.alpha.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function renderLoop(now) {
    var dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    var t = now / 1000;

    if (state.view === 'stage' && ctx) {
      var targetMix = state.auroraMode ? 1 : 0;
      state.auroraMix += (targetMix - state.auroraMix) * Math.min(1, dt * 3.5);

      drawSkyAndAurora(t);
      drawBackgroundSleigh(dt, t);
      drawSnowyVillage(dt, t);
      drawCuteSnowman(dt, t);
      drawFloatingCards(dt, t);
      drawSnowflakes(dt, t);
    }

    requestAnimationFrame(renderLoop);
  }

  /* ------------------------------------------------------------------------
     UI Builders (Filters, QR, Write Form, View Switching)
     ------------------------------------------------------------------------ */
  function renderGroupFilters() {
    var wrap = $('group-filters');
    if (!wrap) return;
    wrap.innerHTML = '';

    var allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'filter-chip' + (state.activeGroup === 'ALL' ? ' is-active' : '');
    allBtn.textContent = '✨ 全部小卡';
    allBtn.addEventListener('click', function () {
      state.activeGroup = 'ALL';
      renderGroupFilters();
      syncCanvasCards([]);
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
        syncCanvasCards([]);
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
        colorDark: '#1a2740',
        colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel.M
      });
    } else {
      box.textContent = 'QR 載入中';
    }
  }

  function renderWriteFormPickers() {
    var avatarWrap = $('avatar-picker');
    if (avatarWrap) {
      avatarWrap.innerHTML = '';
      (CFG.avatars || []).forEach(function (av) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'avatar-option' + (state.selectedAvatar === av.id ? ' is-selected' : '');
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', state.selectedAvatar === av.id ? 'true' : 'false');
        btn.innerHTML = getAvatarSVG(av.id) + '<span>' + av.name + '</span>';
        btn.addEventListener('click', function () {
          state.selectedAvatar = av.id;
          safeStorageSet(LS_LAST_AVATAR, av.id);
          renderWriteFormPickers();
          $('write-mascot').innerHTML = getAvatarSVG(av.id);
        });
        avatarWrap.appendChild(btn);
      });
    }

    var groupWrap = $('write-group-picker');
    if (groupWrap) {
      groupWrap.innerHTML = '';
      (CFG.groups || []).forEach(function (g) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'group-option' + (state.selectedGroup === g.name ? ' is-selected' : '');
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', state.selectedGroup === g.name ? 'true' : 'false');
        btn.textContent = g.name;
        btn.addEventListener('click', function () {
          state.selectedGroup = g.name;
          safeStorageSet(LS_LAST_GROUP, g.name);
          renderWriteFormPickers();
        });
        groupWrap.appendChild(btn);
      });
    }

    var chipsWrap = $('quick-recipients');
    if (chipsWrap) {
      chipsWrap.innerHTML = '';
      (CFG.quickRecipients || []).forEach(function (name) {
        var chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'quick-chip';
        chip.textContent = '+ ' + name;
        chip.addEventListener('click', function () {
          $('input-recipient').value = name;
          $('input-message').focus();
        });
        chipsWrap.appendChild(chip);
      });
    }

    $('write-mascot').innerHTML = getAvatarSVG(state.selectedAvatar);
  }

  function resetWriteForm(keepSender) {
    $('write-form').hidden = false;
    $('write-success').hidden = true;
    $('write-feedback').hidden = true;
    $('input-recipient').value = '';
    $('input-message').value = '';
    if (!keepSender) {
      var savedSender = safeStorageGet(LS_LAST_SENDER, '');
      if (savedSender && !$('input-sender').value) {
        $('input-sender').value = savedSender;
      }
    }
    updateCharCount();
  }

  function updateCharCount() {
    var max = CFG.maxBodyLength || 120;
    var len = ($('input-message').value || '').length;
    var el = $('char-count');
    if (!el) return;
    el.textContent = len + ' / ' + max;
    el.classList.toggle('is-near', len >= max - 15);
  }

  function setView(view) {
    state.view = view === 'write' ? 'write' : 'stage';
    document.body.setAttribute('data-view', state.view);
    $('stage-view').hidden = state.view !== 'stage';
    $('write-view').hidden = state.view !== 'write';

    if (state.view === 'write') {
      setAutoPlay(false);
      closeModalImmediately();
      resetWriteForm(false);
      renderWriteFormPickers();
    } else {
      resizeCanvas();
      refreshLetters(false);
    }
  }

  function showSnowmanBubble() {
    snowman.jumpTimer = 0.7;
    snowman.cheerTimer = 1.6;
    var tip = $('card-tip');
    var quote = SNOWMAN_QUOTES[state.quoteIdx % SNOWMAN_QUOTES.length];
    state.quoteIdx++;
    tip.textContent = quote;
    tip.dataset.sticky = '1';
    tip.style.left = Math.max(150, Math.min(W - 150, snowman.x)) + 'px';
    tip.style.top = Math.max(90, snowman.y - 84 * snowman.scale) + 'px';
    tip.hidden = false;

    clearTimeout(showSnowmanBubble._t);
    showSnowmanBubble._t = setTimeout(function () {
      delete tip.dataset.sticky;
      tip.hidden = true;
    }, 3200);
  }

  /* ------------------------------------------------------------------------
     Event Bindings & Bootstrap
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // Canvas Pointer Events
    canvas.addEventListener('pointermove', function (e) {
      var rect = canvas.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
    });

    canvas.addEventListener('pointerleave', function () {
      pointer.x = -999;
      pointer.y = -999;
    });

    canvas.addEventListener('click', function () {
      if (state.modalOpen) return;
      if (state.hoveredCard) {
        openCardWithSleigh(state.hoveredCard.actor.letter);
      } else if (state.snowmanHovered) {
        showSnowmanBubble();
      }
    });

    // Recipient Search
    var searchInput = $('recipient-search');
    var clearSearchBtn = $('btn-clear-search');
    searchInput.addEventListener('input', function () {
      state.searchQuery = searchInput.value;
      clearSearchBtn.hidden = !state.searchQuery;
      syncCanvasCards([]);
    });
    clearSearchBtn.addEventListener('click', function () {
      searchInput.value = '';
      state.searchQuery = '';
      clearSearchBtn.hidden = true;
      syncCanvasCards([]);
    });

    // Control Dock Buttons
    $('btn-pick').addEventListener('click', async function () {
      if (state.isAnimating) return;
      await refreshLetters(false);
      var list = getFilteredLetters();
      if (list.length === 0) {
        openCardWithSleigh(makeEmptyHintLetter());
        return;
      }
      var pick = list[Math.floor(Math.random() * list.length)];
      openCardWithSleigh(pick);
    });

    $('btn-auto').addEventListener('click', async function () {
      if (!state.autoPlay) {
        await refreshLetters(false);
      }
      setAutoPlay(!state.autoPlay);
    });

    $('btn-open-write').addEventListener('click', function () {
      setView('write');
    });

    $('btn-scene-mood').addEventListener('click', function () {
      state.auroraMode = !state.auroraMode;
      this.setAttribute('aria-pressed', state.auroraMode ? 'true' : 'false');
      this.textContent = state.auroraMode ? '🌙 切換平安夜' : '🌌 切換極光夜';
    });

    $('btn-fullscreen').addEventListener('click', function () {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
      } else {
        document.exitFullscreen && document.exitFullscreen();
      }
    });

    document.addEventListener('fullscreenchange', function () {
      var isFs = !!document.fullscreenElement;
      $('btn-fullscreen').setAttribute('aria-pressed', isFs ? 'true' : 'false');
      $('btn-fullscreen').textContent = isFs ? '✕ 退出全螢幕' : '⛶ 全螢幕';
    });

    // Counter Ticket -> Instant Sync
    $('counter-ticket').addEventListener('click', function () {
      refreshLetters(false);
    });

    // QR Card Toggle & Copy Link
    $('btn-qr-toggle').addEventListener('click', function () {
      var card = $('qr-card');
      var collapsed = card.classList.toggle('is-collapsed');
      this.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      this.textContent = collapsed ? '展開' : '收合';
    });

    $('btn-copy-link').addEventListener('click', function () {
      var btn = this;
      var url = buildWriteUrl();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () {
          btn.textContent = '已複製！';
          setTimeout(function () { btn.textContent = '複製連結'; }, 1600);
        });
      }
    });

    // Modal Navigation (All exit / next actions toss card into chimney + sleigh exit!)
    $('btn-close-modal').addEventListener('click', function () {
      setAutoPlay(false);
      tossIntoChimneyAndExit('close');
    });

    $('btn-toss-close').addEventListener('click', function () {
      setAutoPlay(false);
      tossIntoChimneyAndExit('close');
    });

    $('btn-next-letter').addEventListener('click', function () {
      var next = getAdjacentLetter(1);
      tossIntoChimneyAndExit('next', next);
    });

    $('btn-prev-letter').addEventListener('click', function () {
      var prev = getAdjacentLetter(-1);
      tossIntoChimneyAndExit('next', prev);
    });

    $('letter-modal').addEventListener('click', function (e) {
      if (e.target === $('letter-modal')) {
        setAutoPlay(false);
        tossIntoChimneyAndExit('close');
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!$('gas-modal').hidden) {
          $('gas-modal').hidden = true;
        } else if (state.modalOpen) {
          setAutoPlay(false);
          closeModalImmediately();
        }
      }
    });

    // Write View
    $('btn-back-stage').addEventListener('click', function () { setView('stage'); });
    $('btn-go-stage').addEventListener('click', function () { setView('stage'); });
    $('input-message').addEventListener('input', updateCharCount);

    $('write-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var recipient = ($('input-recipient').value || '').trim();
      var sender = ($('input-sender').value || '').trim();
      var message = ($('input-message').value || '').trim();
      var fb = $('write-feedback');

      if (!recipient) {
        fb.textContent = '請填寫收件人（這張聖誕小卡要寄給誰呢？）';
        fb.hidden = false;
        $('input-recipient').focus();
        return;
      }
      if (!message) {
        fb.textContent = '請寫下想對「' + recipient + '」說的聖誕祝福喔！';
        fb.hidden = false;
        $('input-message').focus();
        return;
      }

      fb.hidden = true;
      if (sender) safeStorageSet(LS_LAST_SENDER, sender);

      var btn = $('btn-submit-letter');
      btn.disabled = true;
      btn.textContent = '🛷 正在裝上雪橇⋯⋯';

      try {
        var result = await submitLetter({
          group: state.selectedGroup,
          recipient: recipient,
          sender: sender || '神祕小天使',
          avatar: state.selectedAvatar,
          message: message
        });
        $('write-form').hidden = true;
        $('write-success').hidden = false;
        $('success-mascot-wrap').innerHTML = getAvatarSVG(state.selectedAvatar);
        $('success-note').textContent = result.status === 'pending'
          ? '給「' + recipient + '」的聖誕小卡已送出，待老師／管理者審核後就會登上雪橇大螢幕！'
          : '給「' + recipient + '」的聖誕小卡已經放進雪橇禮物袋囉！幾秒後就會飛上雪夜大螢幕。';
      } catch (err) {
        fb.textContent = err.message || '寄出失敗，請稍後再試！';
        fb.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = '🛷 裝上聖誕老人雪橇！';
      }
    });

    $('btn-write-next-student').addEventListener('click', function () {
      resetWriteForm(true);
      $('input-recipient').focus();
    });

    // GAS Config Modal
    $('conn-status').addEventListener('click', function () {
      $('input-gas-url').value = state.gasUrl;
      $('gas-modal').hidden = false;
    });
    $('btn-close-gas').addEventListener('click', function () {
      $('gas-modal').hidden = true;
    });
    $('gas-modal').addEventListener('click', function (e) {
      if (e.target === $('gas-modal')) $('gas-modal').hidden = true;
    });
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

    // Cross-tab & Visibility Instant Sync
    window.addEventListener('storage', function (e) {
      if (e.key === LS_SYNC_PING || e.key === LS_LOCAL_CARDS) {
        refreshLetters(false);
      }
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
    canvas = $('winter-canvas');
    ctx = canvas.getContext('2d');

    if (CFG.eventTitle) $('event-title').textContent = CFG.eventTitle;
    if (CFG.eventSubtitle) $('event-subtitle').textContent = CFG.eventSubtitle;
    if (CFG.maxBodyLength) $('input-message').maxLength = CFG.maxBodyLength;

    $('sleigh-svg-wrap').innerHTML = getSantaSleighSVG();

    // Restore saved teacher/student defaults
    var savedAvatar = safeStorageGet(LS_LAST_AVATAR, '');
    if (savedAvatar) state.selectedAvatar = savedAvatar;
    var savedGroup = safeStorageGet(LS_LAST_GROUP, '');
    if (savedGroup) state.selectedGroup = savedGroup;

    // Support URL presets like ?mode=write&role=teacher&to=小明
    var params = new URLSearchParams(window.location.search);
    if (params.get('role') === 'teacher') {
      state.selectedGroup = '老師的悄悄話';
      state.selectedAvatar = 'santa';
    }
    if (params.get('to')) {
      $('input-recipient').value = params.get('to');
    }

    state.gasUrl = resolveGasUrl();
    resizeCanvas();
    initCanvasEntities();
    renderGroupFilters();
    renderWriteFormPickers();
    renderQRCode();
    bindEvents();

    var initialMode = params.get('mode') === 'write' ? 'write' : 'stage';
    setView(initialMode);
    refreshLetters(true);

    var interval = Math.max(5000, Number(CFG.pollIntervalMs) || 6000);
    state.pollTimer = setInterval(function () {
      if (state.view === 'stage' && !document.hidden) {
        refreshLetters(false);
      }
    }, interval);

    requestAnimationFrame(renderLoop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
