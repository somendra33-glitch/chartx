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
    const r = await fetch(`${u}?symbol=${s}&interval=${tf}&limit=${limit}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return parse(await r.json());
  }
  async function full(sym, tf) {
    let err;
    for (let i = 0; i < SRC[sym].length; i++) { try { const [u, s] = SRC[sym][i]; return { src: i, bars: await get(u, s, tf, u.includes('fapi') ? 1500 : 1000) }; } catch (e) { err = e; } }
    throw err;
  }
  const fmt = (p, d) => Number(p).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  function evaluate(sym, tf, m, i, alerts, len) {
    const c = CX.actx(m.bars.slice(0, i + 1), 0, len), bar = m.bars[i];
    for (const a of alerts) {
      if (a.tf !== tf || !(a.sym === 'both' || a.sym === sym)) continue;
      let res = false; try { res = CX.evalAlert(c, i, a.conds); } catch (e) { res = false; }
      if (!res) continue;
      const arrow = res.dir > 0 ? '▲ ' : res.dir < 0 ? '▼ ' : '';
      const title = `${arrow}${a.name} · ${NAME[sym][0]} ${tf}`, body = (res.msg ? res.msg + " · " : "") + "price " + fmt(bar.close, NAME[sym][1]);
      CXN.notify(title, body);
      CXN.log(JSON.stringify({ t: Date.now(), bt: bar.time, name: a.name, sym, tf, msg: res.msg, dir: res.dir, px: bar.close }));
      if (!a.every) { a.on = false; CXN.disable(a.id); }
    }
  }
  window.cxTick = async function () {
    if (busy) return; busy = true;
    try {
      const cfg = JSON.parse(CXN.config() || '{}'), len = cfg.len || 5;
      const alerts = (cfg.alerts || []).filter(a => a.on), keys = new Set();
      for (const a of alerts) for (const s of (a.sym === 'both' ? ['XAU', 'BTC'] : [a.sym])) keys.add(s + '|' + a.tf);
      for (const k of Object.keys(st)) if (!keys.has(k)) delete st[k];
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
            if (b.time > m.last && b.time + sec <= now) { m.last = b.time; evaluate(sym, tf, m, i, alerts, len); }
          }
        } catch (e) { if (m) { m.err = (m.err || 0) + 1; if (m.err > 8) delete st[k]; } else delete st[k]; }
      }
      CXN.status(JSON.stringify(Object.keys(st)));
    } catch (e) { } finally { busy = false; }
  };
})();
