/* ChartX 24/7 monitor: runs inside the Android background service (headless WebView).
   The service calls cxTick() every few seconds; alerts come from CXN.config(), hits go to CXN.notify(). */
(function () {
  const SRC = {
    XAU: [['https://fapi.binance.com/fapi/v1/klines', 'XAUUSDT'], ['https://api.binance.com/api/v3/klines', 'PAXGUSDT']],
    BTC: [['https://api.binance.com/api/v3/klines', 'BTCUSDT'], ['https://data-api.binance.vision/api/v3/klines', 'BTCUSDT'], ['https://fapi.binance.com/fapi/v1/klines', 'BTCUSDT']],
  };
  const NAME = { XAU: ['XAU/USD', 2], BTC: ['BTC/USD', 1] };
  const TFS = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800 };
  const st = {}; let busy = false;
  const parse = j => j.map(k => ({ time: k[0] / 1000, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
  async function get(u, s, tf, limit) {
    // timeout: a hung request would keep `busy` set and stop every alert
    const c = new AbortController(), to = setTimeout(() => c.abort(), 10000);
    let r; try { r = await fetch(`${u}?symbol=${s}&interval=${tf}&limit=${limit}`, { cache: 'no-store', signal: c.signal }); } finally { clearTimeout(to); }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return parse(await r.json());
  }
  async function full(sym, tf) {
    let err;
    for (let i = 0; i < SRC[sym].length; i++) { try { const [u, s] = SRC[sym][i]; return { src: i, bars: await get(u, s, tf, u.includes('fapi') ? 1500 : 1000) }; } catch (e) { err = e; } }
    throw err;
  }
  // ---- USD news alerts (feed fetched natively, no CORS) ----
  const FF = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json', PAGES = 'https://somendra33-glitch.github.io/chartx/news.json';
  let news = [], newsAt = 0, newsInit = false; const fired = new Set();
  async function newsLoad() {
    if (Date.now() - newsAt < 30 * 60e3 && news.length) return;
    let txt = '';
    try { if (window.CXN && CXN.http) txt = CXN.http(FF); } catch (e) { }
    if (!txt) { try { const r = await fetch(PAGES + '?t=' + Math.floor(Date.now() / 6e5), { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined }); if (r.ok) txt = await r.text(); } catch (e) { } }
    try { const d = JSON.parse(txt); if (Array.isArray(d) && d.length) { news = d.map(x => ({ t: Date.parse(x.date) / 1000, title: x.title, cur: x.country, imp: x.impact, fc: x.forecast })).filter(x => isFinite(x.t)); newsAt = Date.now(); } } catch (e) { }
  }
  function newsCheck(p) {
    const now = Date.now() / 1000, rel = news.filter(x => x.cur === 'USD' && (x.imp === 'High' || (p.med && x.imp === 'Medium'))), g = {};
    for (const x of rel) (g[x.t] = g[x.t] || []).push(x);
    for (const t of Object.keys(g).map(Number)) {
      const pre = t - (p.before || 15) * 60, k1 = t + 'pre', k2 = t + 'now';
      if (!newsInit) { if (now >= pre) fired.add(k1); if (now >= t) fired.add(k2); continue; }
      const det = g[t].map(x => x.title + (x.fc ? ' (f ' + x.fc + ')' : '')).join(', ');
      if (now >= pre && now < t && !fired.has(k1)) { fired.add(k1); NOTE('news', '⚠ USD news in ' + Math.max(1, Math.round((t - now) / 60)) + ' min', det + ' · Gold/BTC volatility'); }
      if (now >= t && now - t < 600 && !fired.has(k2)) { fired.add(k2); NOTE('news', '⚡ USD news out now', det); }
    }
    newsInit = true;
  }
  // ---- live forward record of engine signals (admin) ----
  function fwdCheck(sym, tf, m, i, cfg, len) {
    const cost = sym === 'XAU' ? { cost: +(cfg.cost && cfg.cost.xau) || 0, costPct: 0 } : { cost: 0, costPct: +(cfg.cost && cfg.cost.btc) || 0 };
    const sg = cfg.sig || { sens: 3, rr1: 1.5, rr2: 3 };
    const e = CX.runEngine(m.bars.slice(0, i + 1), { ...sg, len, ...cost, allClosed: true }), s = e.sigs.find(x => x.idx === i);
    if (!s) return;
    const bar = m.bars[i], k = sym + '|' + tf + '|' + bar.time, dpp = NAME[sym][1];
    CXN.log(JSON.stringify({ t: Date.now(), bt: bar.time, name: 'fwd', sym, tf, fwd: { k, sym, tf, t: bar.time, dir: s.dir, entry: s.entry, sl: s.sl, tp1: s.tp1, tp2: s.tp2, risk: s.risk, grade: s.grade, rr1: sg.rr1, rr2: sg.rr2 } }));
    if (!cfg.best) NOTE('signal', (s.dir > 0 ? '▲ BUY ' : '▼ SELL ') + NAME[sym][0] + ' ' + tf + ' · ' + s.grade, 'Entry ' + fmt(s.entry, dpp) + ' · SL ' + fmt(s.sl, dpp) + ' · TP1 ' + fmt(s.tp1, dpp) + ' · TP2 ' + fmt(s.tp2, dpp));
  }
  // each kind has its own Android channel, so its own sound
  const NOTE = (kind, t, b) => { if (CXN.notifyK) CXN.notifyK(kind, t, b); else CXN.notify(t, b); };
  const fmt = (p, d) => Number(p).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  // 1h and 4h candles for setups that filter by the higher-timeframe trend; reloaded once an hour
  const hb = {};
  async function htfLoad(sym) {
    const hr = Math.floor(Date.now() / 3600e3); if (hb[sym] && hb[sym].hr === hr) return;
    try { const [a, b] = await Promise.all([full(sym, '1h'), full(sym, '4h')]); hb[sym] = { hr, b: { '1h': a.bars, '4h': b.bars } }; } catch (e) { }
  }
  function evaluate(sym, tf, m, i, alerts, len) {
    const c = CX.actx(m.bars.slice(0, i + 1), 0, len), bar = m.bars[i]; c.htf = hb[sym] && hb[sym].b;
    for (const a of alerts) {
      if (a.tf !== tf || !(a.sym === 'both' || a.sym === sym)) continue;
      let res = false; try { res = CX.evalAlert(c, i, a.conds); } catch (e) { res = false; }
      if (!res) continue;
      const arrow = res.dir > 0 ? '▲ ' : res.dir < 0 ? '▼ ' : '';
      const title = res.title || `${arrow}${a.name} · ${NAME[sym][0]} ${tf}`, body = res.title ? res.msg : (res.msg ? res.msg + " · " : "") + "price " + fmt(bar.close, NAME[sym][1]);
      NOTE(a.conds.some(c => c.t === 'signal' || c.t === 'setup') ? 'signal' : 'alert', title, body);
      CXN.log(JSON.stringify({ t: Date.now(), bt: bar.time, name: a.name, sym, tf, msg: res.msg, dir: res.dir, px: bar.close }));
      if (!a.every) { a.on = false; CXN.disable(a.id); }
    }
  }
  window.cxTick = async function () {
    if (busy) return; busy = true;
    try {
      const cfg = JSON.parse(CXN.config() || '{}'), len = cfg.len || 5;
      if (cfg.role && !window.CX_ROLE_FIXED) window.CX_ROLE = cfg.role === 'admin' ? 'admin' : 'user';
      const admin = window.CX_ROLE === 'admin', fk = new Set(admin ? (cfg.fwd || []) : []);
      if (cfg.news && cfg.news.alert !== false) { await newsLoad(); newsCheck(cfg.news); }
      const alerts = (cfg.alerts || []).filter(a => a.on), keys = new Set(fk);
      for (const a of alerts) for (const s of (a.sym === 'both' ? ['XAU', 'BTC'] : [a.sym])) keys.add(s + '|' + a.tf);
      for (const k of Object.keys(st)) if (!keys.has(k)) delete st[k];
      for (const s of new Set(alerts.filter(CX.needsHtf).map(a => a.sym))) await htfLoad(s);
      const now = Date.now() / 1000;
      for (const k of keys) {
        const [sym, tf] = k.split('|'), sec = TFS[tf]; let m = st[k];
        try {
          if (!m || !m.bars) {
            const r = await full(sym, tf);
            const closed = r.bars.filter(b => b.time + sec <= now);
            st[k] = { src: r.src, bars: r.bars, last: closed.length ? closed[closed.length - 1].time : 0, err: 0 };
            continue;
          }
          const lastBar = m.bars[m.bars.length - 1];
          if (now < lastBar.time + sec + 1) continue; // forming candle has not closed yet
          const [u, s] = SRC[sym][m.src], d = await get(u, s, tf, 3);
          for (const b of d) {
            const B = m.bars, L = B[B.length - 1];
            if (b.time === L.time) B[B.length - 1] = b; else if (b.time > L.time) B.push(b);
          }
          if (m.bars.length > 1600) m.bars.splice(0, m.bars.length - 1200);
          m.err = 0;
          for (let i = Math.max(0, m.bars.length - 4); i < m.bars.length; i++) {
            const b = m.bars[i];
            if (b.time > m.last && b.time + sec <= now) { m.last = b.time; evaluate(sym, tf, m, i, alerts, len); if (fk.has(k)) { try { fwdCheck(sym, tf, m, i, cfg, len); } catch (e) { } } }
          }
        } catch (e) { if (m) { m.err = (m.err || 0) + 1; if (m.err > 8) delete st[k]; } else delete st[k]; }
      }
      CXN.status(JSON.stringify(Object.keys(st)));
    } catch (e) { } finally { busy = false; }
  };
})();
