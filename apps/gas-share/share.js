// GAS 線上互動：共用設定與連線
(function () {
  const GAS = 'https://script.google.com/macros/s/AKfycbxI3R56Z2VBh6qN2gkNjSlZtJ8Q8FWe50Lj8lW7T9AUaJztKpbcJk5fOd5Q21URZQmj/exec';
  async function get(params) {
    const r = await fetch(GAS + '?' + new URLSearchParams(params), { cache: 'no-store' });
    return r.json();
  }
  async function post(body) {
    const r = await fetch(GAS, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
    return JSON.parse(await r.text());
  }
  window.ShareAPI = {
    state: () => get({ view: 'share', t: Date.now() }),
    results: (key, q) => get({ view: 'shareres', key, q, t: Date.now() }),
    submit: (q, dev, opts, text) => post({ kind: 'share', q, dev, opts, text }),
    open: (key, q) => post({ kind: 'sharectl', key, q }),
    clear: (key, q) => post({ kind: 'sharectl', key, clear: q }),
  };
})();
