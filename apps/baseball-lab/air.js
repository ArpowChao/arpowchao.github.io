'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const video = $('smoke'), tunnel = $('tunnel');
  // Ball centre and radius inside the 960x540 frame (see tools/baseball-airflow/render_smoke.py).
  const CX = 231.8, CY = 270, R = 96;
  const state = { stage: 0, spin: 'back', rate: 'fast', guess: null };
  const clip = () => (state.spin === 'none' ? 'none' : state.rate);

  function play() {
    if ($('pause').getAttribute('aria-pressed') === 'true') return;
    const p = video.play();
    if (p) p.catch(() => setPaused(true));
  }
  function setPaused(on) {
    $('pause').setAttribute('aria-pressed', String(on));
    $('pause').textContent = on ? '播放' : '暫停';
    if (on) video.pause(); else play();
  }

  function marks() {
    const up = state.spin === 'top' ? -1 : 1, still = state.spin === 'none', strong = state.rate === 'fast';
    // Backspin with the ball flying left: the top moves right, with the air.
    const r = R + 24, a = 0.75, dy = r * Math.cos(a), dx = r * Math.sin(a);
    $('turn').setAttribute('d', still ? '' : `M${CX - dx} ${CY - up * dy}A${r} ${r} 0 0 ${up > 0 ? 1 : 0} ${CX + dx} ${CY - up * dy}`);
    const drop = still ? 0 : up * (strong ? 88 : 40), y0 = CY + (still ? 0 : up * 10);
    $('air-line').setAttribute('d', `M470 ${y0}Q640 ${y0} 800 ${y0 + drop}`);
    $('air-text').textContent = still ? '平均來說，空氣沒有偏' : `平均來說，空氣被甩向${up > 0 ? '下' : '上'}`;
    $('air-text').setAttribute('y', up > 0 ? y0 - 34 : y0 + 58);
    const len = still ? 0 : strong ? 150 : 84;
    $('push-line').setAttribute('d', still ? '' : `M${CX} ${CY - up * 20}V${CY - up * (20 + len)}`);
    $('push-text').textContent = still ? '' : '球被推向' + (up > 0 ? '上' : '下');
    $('push-text').setAttribute('y', CY - up * (20 + len) + (up > 0 ? 6 : 12));
  }

  const SCRIPT = [
    { step: '先猜', ask: '這顆球往左飛，帶著下旋。它後面的空氣，會被甩去哪裡？', options: [['up', '往上'], ['none', '不偏'], ['down', '往下']] },
    { step: '再猜', ask: () => (state.guess === 'down' ? '猜中了，空氣往下偏。' : '看，空氣往下偏。') + '那球會被推去哪裡？', options: [['up', '往上'], ['down', '往下']] },
    { step: '換你試', ask: '改成上旋，或讓它不轉，先說會怎樣，再按。', options: [] }
  ];

  function draw() {
    const s = SCRIPT[state.stage];
    $('step').textContent = s.step;
    $('ask').textContent = typeof s.ask === 'function' ? s.ask() : s.ask;
    const box = $('choices');
    box.replaceChildren();
    for (const [value, label] of s.options) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.addEventListener('click', () => { state.guess = value; state.stage += 1; draw(); });
      box.append(b);
    }
    if (state.stage === 2) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'quiet'; b.textContent = '重新猜一次';
      b.addEventListener('click', reset);
      box.append(b);
    }
    $('cover').classList.toggle('open', state.stage > 0);
    $('air').classList.toggle('on', state.stage > 0);
    $('push').classList.toggle('on', state.stage > 1);
    $('try').hidden = state.stage < 2;
    $('rate').disabled = state.spin === 'none';
    tunnel.classList.toggle('flip', state.spin === 'top');
    marks();
  }

  function load() {
    const name = clip();
    if (!video.src.endsWith(`/${name}.mp4`)) {
      video.poster = `smoke/${name}.jpg`;
      video.src = `smoke/${name}.mp4`;
    }
    play();
  }

  function reset() {
    Object.assign(state, { stage: 0, spin: 'back', rate: 'fast', guess: null });
    document.querySelector('[name=spin][value=back]').checked = true;
    document.querySelector('[name=rate][value=fast]').checked = true;
    load(); draw();
  }

  for (const input of document.querySelectorAll('.try input')) {
    input.addEventListener('change', () => { state[input.name] = input.value; load(); draw(); });
  }
  $('pause').addEventListener('click', () => setPaused($('pause').getAttribute('aria-pressed') !== 'true'));
  draw();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true); else play();
})();
