/* ChartX app: chart, live data, overlays, drawing tools, UI */
(() => {
'use strict';
const LW = window.LightweightCharts, CX = window.CX;
const $ = s => document.querySelector(s);
const store = { get(k, d) { try { const v = localStorage.getItem('cx.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('cx.' + k, JSON.stringify(v)); } catch (e) { } } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isMob = () => innerWidth <= 900;
const ADMIN = window.CX_ROLE === 'admin';

if (!LW) { $('#loader').innerHTML = '<div style="text-align:center;padding:20px">Chart library failed to load.<br>Check your internet and reload.</div>'; return; }

/* ---------- config ---------- */
const EX = {
  bns: { rest: ['https://api.binance.com/api/v3/klines', 'https://data-api.binance.vision/api/v3/klines'], ws: ['wss://stream.binance.com:9443/ws', 'wss://data-stream.binance.vision/ws'], max: 1000, tag: 'Binance Spot' },
  bnf: { rest: ['https://fapi.binance.com/fapi/v1/klines'], ws: ['wss://fstream.binance.com/market/ws'], max: 1500, tag: 'Binance Futures' },
};
const SYMS = {
  XAU: { name: 'XAU/USD', label: 'Gold', dp: 2, src: [['bnf', 'XAUUSDT'], ['bns', 'PAXGUSDT']] },
  BTC: { name: 'BTC/USD', label: 'Bitcoin', dp: 1, src: [['bns', 'BTCUSDT'], ['bnf', 'BTCUSDT']] },
};
const TFS = [['1m', 60], ['3m', 180], ['5m', 300], ['15m', 900], ['30m', 1800], ['1h', 3600], ['4h', 14400], ['1d', 86400], ['1w', 604800]];
const TFSEC = Object.fromEntries(TFS);
const TZ = -new Date().getTimezoneOffset() * 60;
const C = { bull: '#16c784', bear: '#ea3943', gold: '#f3ba2f', blue: '#4ea1ff', mut: '#7d8698', bg: '#0b0e14', grid: '#131823' };
const PALETTE = ['#f3ba2f', '#4ea1ff', '#16c784', '#ea3943', '#c77dff', '#ffffff'];

const DEF = {
  sym: 'XAU', tf: '15m', ctype: 'candle', side: true, vol: true, magnet: true, keepTool: false, hideDraw: false,
  inds: [{ id: 1, t: 'ema', p: { len: 21 }, c: ['#f3ba2f'], on: true }, { id: 2, t: 'ema', p: { len: 50 }, c: ['#4ea1ff'], on: true }, { id: 3, t: 'ema', p: { len: 200 }, c: ['#c77dff'], on: true }, { id: 4, t: 'rsi', p: { len: 14 }, c: ['#b48cff'], on: true }],
  smc: { on: true, struct: true, swings: false, ob: true, fvg: true, liq: true, pd: false, sess: true, len: 5 },
  lv: { sr: true, day: true, asia: true }, vp: false,
  sig: { on: true, sens: 3, rr1: 1.5, rr2: 3, sound: true, notify: false, best: true },
  cost: { xau: 0.3, btc: 0.06 }, news: { on: true, chart: true, alert: true, before: 15, med: false }, fwdKeys: ['XAU|15m', 'BTC|15m'],
  nextId: 10, cleanBackup: null,
};
const saved = store.get('set', {});
const S = Object.assign({}, DEF, saved);
S.smc = { ...DEF.smc, ...(saved.smc || {}) }; S.lv = { ...DEF.lv, ...(saved.lv || {}) }; S.sig = { ...DEF.sig, ...(saved.sig || {}) };
S.cost = { ...DEF.cost, ...(saved.cost || {}) }; S.news = { ...DEF.news, ...(saved.news || {}) };
S.inds = (S.inds || []).filter(i => CX.IND[i.t]);
const save = () => store.set('set', { ...S, inds: S.inds.map(({ _s, _out, ...r }) => r) });

/* ---------- state ---------- */
let bars = [], src = null, loading = false, exhausted = false, reqId = 0;
const symSrc = { XAU: SYMS.XAU.src[0], BTC: SYMS.BTC.src[0] };
const tick = { XAU: {}, BTC: {} };
let eng = { sigs: [], active: null, smc: null, stats: null, atr: [] };
let levels = [], dayLv = null, priceLines = [], indSeries = [], lastPx = null;
const seen = new Set();
const dp = () => SYMS[S.sym].dp;
const fmt = (p, d = dp()) => p == null || !isFinite(p) ? '—' : Number(p).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const tfs = () => TFSEC[S.tf];

/* ---------- chart ---------- */
const wrap = $('#chartwrap'), chartEl = $('#chart');
const chart = LW.createChart(chartEl, {
  autoSize: true,
  layout: { background: { type: 'solid', color: C.bg }, textColor: '#8b94a7', fontFamily: 'Geist, system-ui, sans-serif', fontSize: 11, panes: { separatorColor: '#1b2130', separatorHoverColor: '#2c3548', enableResize: true } },
  grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
  crosshair: { mode: LW.CrosshairMode.Normal, vertLine: { color: '#5a6479', labelBackgroundColor: '#272e3e' }, horzLine: { color: '#5a6479', labelBackgroundColor: '#272e3e' } },
  rightPriceScale: { borderColor: '#1b2130', scaleMargins: { top: 0.08, bottom: 0.1 } },
  timeScale: { borderColor: '#1b2130', timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 8, minBarSpacing: 1 },
  localization: { priceFormatter: p => fmt(p) },
});
const ts = chart.timeScale();
let main = null, markers = null, volS = null;

function makeMain() {
  if (main) chart.removeSeries(main);
  if (volS) chart.removeSeries(volS);
  volS = chart.addSeries(LW.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false, visible: S.vol }, 0);
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
  const pf = { type: 'price', precision: dp(), minMove: 1 / 10 ** dp() };
  const o = { priceFormat: pf, priceLineColor: '#8b94a7' };
  const cd = { upColor: C.bull, downColor: C.bear, borderUpColor: C.bull, borderDownColor: C.bear, wickUpColor: C.bull, wickDownColor: C.bear };
  const t = S.ctype;
  if (t === 'candle' || t === 'ha') main = chart.addSeries(LW.CandlestickSeries, { ...o, ...cd }, 0);
  else if (t === 'hollow') main = chart.addSeries(LW.CandlestickSeries, { ...o, ...cd, upColor: 'rgba(0,0,0,0)' }, 0);
  else if (t === 'bar') main = chart.addSeries(LW.BarSeries, { ...o, upColor: C.bull, downColor: C.bear, thinBars: false }, 0);
  else if (t === 'line') main = chart.addSeries(LW.LineSeries, { ...o, color: C.gold, lineWidth: 2 }, 0);
  else main = chart.addSeries(LW.AreaSeries, { ...o, lineColor: C.gold, topColor: 'rgba(243,186,47,.28)', bottomColor: 'rgba(243,186,47,0)', lineWidth: 2 }, 0);
  markers = LW.createSeriesMarkers(main, []);
  priceLines = [];
}

let ha = [];
function heikin() { ha = []; for (let i = 0; i < bars.length; i++) ha.push(haAt(i)); return ha; }
function haAt(i) { const b = bars[i], c = (b.open + b.high + b.low + b.close) / 4, p = ha[i - 1]; const o = p ? (p.open + p.close) / 2 : (b.open + b.close) / 2; return { time: b.time, open: o, high: Math.max(b.high, o, c), low: Math.min(b.low, o, c), close: c }; }
const lineT = () => S.ctype === 'line' || S.ctype === 'area';
function mainData() { if (lineT()) return bars.map(b => ({ time: b.time, value: b.close })); if (S.ctype === 'ha') return heikin(); return bars.map(b => ({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close })); }
const volPt = b => ({ time: b.time, value: b.volume, color: b.close >= b.open ? 'rgba(22,199,132,.32)' : 'rgba(234,57,67,.32)' });
function updateLast() {
  const i = bars.length - 1, b = bars[i];
  if (lineT()) main.update({ time: b.time, value: b.close });
  else if (S.ctype === 'ha') { ha[i] = haAt(i); main.update(ha[i]); }
  else main.update({ time: b.time, open: b.open, high: b.high, low: b.low, close: b.close });
  volS.update(volPt(b));
}

/* ---------- indicators ---------- */
function buildInds() {
  for (const s of indSeries) { try { chart.removeSeries(s); } catch (e) { } }
  indSeries = []; let pane = 1;
  for (const it of S.inds) {
    it._s = []; if (!it.on) continue;
    const def = CX.IND[it.t], pi = def.pane ? pane++ : 0;
    def.lines.forEach((ln, li) => {
      const color = it.c[li] || def.dc[li] || '#aaa';
      const pf = def.pane ? { type: 'price', precision: 2, minMove: 0.01 } : { type: 'price', precision: dp(), minMove: 1 / 10 ** dp() };
      const s = def.hist === li
        ? chart.addSeries(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: pf }, pi)
        : chart.addSeries(LW.LineSeries, { color, lineWidth: (it.t === 'bb' || it.t === 'dc') && li ? 1 : 2, lineStyle: it.t === 'dc' && li === 1 ? 2 : 0, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, priceFormat: pf }, pi);
      it._s.push(s); indSeries.push(s);
    });
    if (def.levels && it._s[0]) def.levels.forEach(v => it._s[0].createPriceLine({ price: v, color: '#3a4357', lineWidth: 1, lineStyle: 2, axisLabelVisible: false }));
  }
  const ps = chart.panes();
  ps.forEach((p, i) => { if (i > 0) { try { p.setHeight(isMob() ? 84 : 120); } catch (e) { } } });
  computeInds(true); renderLegend();
}
function computeInds(full) {
  if (!bars.length) return;
  for (const it of S.inds) {
    if (!it.on || !it._s || !it._s.length) continue;
    const def = CX.IND[it.t], out = def.calc(bars, it.p, TZ); it._out = out;
    out.forEach((arr, li) => {
      const s = it._s[li]; if (!s) return;
      const pt = i => { const v = arr[i]; if (v == null || !isFinite(v)) return { time: bars[i].time }; const p = { time: bars[i].time, value: v }; if (def.hist === li) { const pv = arr[i - 1] ?? 0; p.color = v >= 0 ? (v >= pv ? '#16c784' : '#16c78466') : (v <= pv ? '#ea3943' : '#ea394366'); } else if (out.colors && li === 0) p.color = out.colors[i]; return p; };
      if (full) s.setData(bars.map((_, i) => pt(i))); else s.update(pt(bars.length - 1));
    });
  }
}
let indT = 0;
const indThrottle = () => { if (indT) return; indT = setTimeout(() => { indT = 0; computeInds(false); renderLegend(hoverIdx); }, 200); };

/* ---------- engine / levels ---------- */
function runAll(notify) {
  eng = CX.runEngine(bars, { ...S.sig, len: S.smc.len, ...costCfg(S.sym) });
  newsTag(); recordFwd(); if (bestOn()) applyBest();
  levels = S.lv.sr && eng.atr ? CX.srLevels(bars.slice(0, -1), eng.atr) : [];
  cur = CX.analyze(bars, S.smc.len); if (MTF_TFS.includes(S.tf) && mtfSym === S.sym) mtf[S.tf] = cur;
  setMarkers(); setPriceLines(); renderSide();
  const last = eng.sigs[eng.sigs.length - 1];
  for (const s of eng.sigs) {
    const k = `${S.sym}|${S.tf}|${bars[s.idx].time}`;
    if (!seen.has(k)) { seen.add(k); if (notify && S.sig.on && !s.setup && s === last && s.idx >= bars.length - 3) alertSignal(s); }
  }
}
/* Admin chart shows exactly the trades the final setups alert on (same replay as the paper test), so chart and alerts cannot disagree */
const bestOn = () => ADMIN && S.sig.best;
const BEST = Object.entries(CX.SETUPS).filter(([, d]) => d.best).map(([k]) => k), bestTr = {};
let bestAt = 0, bestBusy = null;
async function refreshBest() {
  const sym = S.sym; if (!bestOn() || bestBusy === sym) return;
  bestBusy = sym; bestAt = Date.now();
  try {
    const r = await Promise.all(BEST.filter(k => CX.SETUPS[k].sym === sym).map(async k => (await paperRun(k)).map(t => ({ ...t, k }))));
    bestTr[sym] = r.flat().sort((a, b) => a.t - b.t);
    if (S.sym === sym && bars.length) { runAll(false); requestDraw(); }
  } catch (e) { bestAt = 0; } finally { if (bestBusy === sym) bestBusy = null; }
}
// new trades and exits appear on candle close; the shortest setup is 5m
setInterval(() => { if (!document.hidden && Date.now() - 4000 > Math.floor(Date.now() / 3e5) * 3e5 && bestAt < Math.floor(Date.now() / 3e5) * 3e5 + 4000) refreshBest(); }, 5000);
function applyBest() {
  const n = bars.length - 1, at = t => { if (t < bars[0].time) return -1; let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].time <= t) lo = m; else hi = m - 1; } return lo; };
  eng.sigs = (bestTr[S.sym] || []).map(t => {
    const d = CX.SETUPS[t.k], sec = TFSEC[d.tf], idx = at(t.t + sec - 1 + TZ); if (idx < 0) return null;
    return { setup: t.k, dir: t.dir, idx, entry: t.entry, sl: t.sl, sl0: t.sl, tp1: t.tp, tp2: t.tp, risk: t.risk, grade: d.sh, score: 5, reasons: (t.why || d.rule).split(', '), hit1: false, exitIdx: t.exit ? at(t.x + sec - 1 + TZ) : null, exit: t.exit, R: t.R };
  }).filter(Boolean);
  eng.opens = eng.sigs.filter(s => s.exitIdx == null); eng.active = eng.opens[eng.opens.length - 1] || null;
  eng.stats = CX.tradeStats(eng.sigs.filter(s => s.exitIdx != null));
}
function setMarkers() {
  if (!markers) return;
  if (!S.sig.on) { markers.setMarkers([]); return; }
  const m = [];
  for (const s of eng.sigs.slice(-60)) {
    if (!ADMIN) { m.push({ time: bars[s.idx].time, position: s.dir > 0 ? 'belowBar' : 'aboveBar', color: s.dir > 0 ? 'rgba(22,199,132,.85)' : 'rgba(234,57,67,.85)', shape: 'circle', text: `${s.dir > 0 ? 'Bull' : 'Bear'} setup ${s.score}` }); continue; }
    m.push({ time: bars[s.idx].time, position: s.dir > 0 ? 'belowBar' : 'aboveBar', color: s.dir > 0 ? C.bull : C.bear, shape: s.dir > 0 ? 'arrowUp' : 'arrowDown', text: (s.dir > 0 ? 'BUY ' : 'SELL ') + s.grade });
    if (s.exitIdx != null) m.push({ time: bars[s.exitIdx].time, position: s.dir > 0 ? 'aboveBar' : 'belowBar', color: s.R > 0 ? C.bull : s.R === 0 ? C.mut : C.bear, shape: 'circle', text: s.exit });
  }
  m.sort((a, b) => a.time - b.time);
  markers.setMarkers(m);
}
function setPriceLines() {
  for (const l of priceLines) { try { main.removePriceLine(l); } catch (e) { } }
  priceLines = [];
  if (!S.lv.day || !dayLv) return;
  const add = (price, title, color) => { if (price) priceLines.push(main.createPriceLine({ price, title, color, lineWidth: 1, lineStyle: 2, axisLabelVisible: true })); };
  add(dayLv.pdh, 'PDH', '#4ea1ff'); add(dayLv.pdl, 'PDL', '#4ea1ff'); add(dayLv.pwh, 'PWH', '#c77dff'); add(dayLv.pwl, 'PWL', '#c77dff'); add(dayLv.dop, 'D Open', '#8b94a7');
}

/* ---------- data ---------- */
/* a host that hangs (common on mobile networks) must not freeze the app: time out and try the next one; remember which host works */
function tfetch(url, ms = 8000) { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); return fetch(url, { signal: c.signal }).then(async r => { const b = await r.text(); return new Response(b, { status: r.status, headers: r.headers }); }).finally(() => clearTimeout(t)); }
const goodHost = {};
async function fetchK(ex, sym, tf, limit, endTime) {
  let err;
  const list = EX[ex].rest, g = goodHost[ex], order = g ? [g, ...list.filter(u => u !== g)] : list;
  for (const u of order) {
    try {
      const r = await tfetch(`${u}?symbol=${sym}&interval=${tf}&limit=${limit}${endTime ? '&endTime=' + endTime : ''}`);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      goodHost[ex] = u;
      const j = await r.json();
      return j.map(k => ({ time: k[0] / 1000 + TZ, open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
    } catch (e) { err = e; }
  }
  throw err;
}
async function load() {
  const my = ++reqId; showLoader(true); setStatus('wait', 'Loading');
  exhausted = false; selId = null; temp = null; measure = null; pending = false;
  let got = null;
  const order = [symSrc[S.sym], ...SYMS[S.sym].src.filter(s => s !== symSrc[S.sym])];
  for (const [ex, sym] of order) { try { const d = await fetchK(ex, sym, S.tf, EX[ex].max); if (d.length > 20) { got = { ex, sym, d }; break; } } catch (e) { } }
  if (my !== reqId) return;
  if (!got) { setStatus('err', 'Offline'); showLoader(false); toast('Data load failed', 'Internet check karo — retrying in 5s'); setTimeout(() => { if (my === reqId) load(); }, 5000); return; }
  const changed = !src || symSrc[S.sym][0] !== got.ex || symSrc[S.sym][1] !== got.sym;
  symSrc[S.sym] = SYMS[S.sym].src.find(s => s[0] === got.ex && s[1] === got.sym);
  src = { ex: got.ex, sym: got.sym }; bars = got.d;
  // dragging the price axis locks its range; a lock left from BTC (48,000) would hide Gold (3,600), so every load starts on auto scale
  for (const p of chart.panes()) { try { p.priceScale('right').applyOptions({ autoScale: true }); } catch (e) { } }
  try { makeMain(); fullRender(true); } finally { showLoader(false); }
  if (feeds[S.sym].ws?.readyState === 1) setStatus('live', 'Live');
  if (changed) { feeds[S.sym].connect(); fetch24h(S.sym); Object.keys(mon).filter(k => k.startsWith(S.sym + '|')).forEach(monLoad); }
  renderSyms();
  subscribeKline();
  loadDaily();
  loadMTF();
  refreshBest();
}
function fullRender(resetView) {
  main.setData(mainData()); volS.setData(bars.map(volPt));
  buildInds(); runAll(false); loadDrawings();
  if (resetView) ts.setVisibleLogicalRange({ from: bars.length - (isMob() ? 90 : 160), to: bars.length + 10 });
  requestDraw(); renderLegend();
}
async function loadMore() {
  if (loading || exhausted || !bars.length) return;
  loading = true; const my = reqId, from = src;
  try {
    const end = (bars[0].time - TZ) * 1000 - 1;
    const d = await fetchK(src.ex, src.sym, S.tf, 1000, end);
    if (my !== reqId || src !== from) return;
    const fresh = d.filter(x => x.time < bars[0].time);
    if (!fresh.length || bars.length > 6000) { exhausted = true; return; }
    const r = ts.getVisibleLogicalRange();
    bars = fresh.concat(bars);
    main.setData(mainData()); volS.setData(bars.map(volPt)); computeInds(true); runAll(false);
    if (r) ts.setVisibleLogicalRange({ from: r.from + fresh.length, to: r.to + fresh.length });
    requestDraw();
  } catch (e) { } finally { loading = false; }
}
async function gapFill() {
  if (!src || !bars.length) return;
  const my = reqId, from = src;
  try {
    const d = await fetchK(src.ex, src.sym, S.tf, 500);
    if (my !== reqId || src !== from) return;
    const idx = new Map(bars.map((b, i) => [b.time, i]));
    for (const x of d) { const i = idx.get(x.time); if (i != null) bars[i] = x; else if (x.time > bars[bars.length - 1].time) bars.push(x); }
    main.setData(mainData()); volS.setData(bars.map(volPt)); computeInds(true); runAll(false); requestDraw();
  } catch (e) { }
}
async function loadDaily() {
  if (!src) return; const my = reqId;
  try {
    const [d, w] = await Promise.all([fetchK(src.ex, src.sym, '1d', 3), fetchK(src.ex, src.sym, '1w', 2)]);
    if (my !== reqId) return;
    dayLv = { pdh: d[d.length - 2]?.high, pdl: d[d.length - 2]?.low, dop: d[d.length - 1]?.open, pwh: w[w.length - 2]?.high, pwl: w[w.length - 2]?.low };
    setPriceLines(); renderSide();
  } catch (e) { }
}
setInterval(loadDaily, 10 * 60 * 1000);

async function fetch24h(key) {
  const [ex, sym] = symSrc[key];
  const u = ex === 'bnf' ? 'https://fapi.binance.com/fapi/v1/ticker/24hr' : (goodHost.bns || EX.bns.rest[0]).replace('/klines', '/ticker/24hr');
  try { const j = await (await tfetch(`${u}?symbol=${sym}`)).json(); const t = tick[key]; if (t.c == null) t.c = +j.lastPrice; t.o = +j.openPrice; t.h = +j.highPrice; t.l = +j.lowPrice; renderSyms(); if (key === S.sym) renderMarket(); } catch (e) { }
}
/* ---------- multi-timeframe analysis ---------- */
const MTF_TFS = ['5m', '15m', '1h', '4h', '1d'], MTF_W = { '5m': .1, '15m': .2, '1h': .25, '4h': .25, '1d': .2 };
let mtf = {}, mtfSym = null, cur = null;
async function loadMTF() {
  if (!src) return; const key = S.sym, my = src.sym, res = {};
  await Promise.all(MTF_TFS.map(async tf => { try { const d = tf === S.tf ? bars : await fetchK(src.ex, src.sym, tf, 400); res[tf] = CX.analyze(d, S.smc.len); } catch (e) { } }));
  if (!src || src.sym !== my || S.sym !== key) return;
  mtf = res; mtfSym = key; renderAnalysis();
}
setInterval(loadMTF, 60000);
const biasTxt = v => v >= 50 ? ['Strong buy', 'up'] : v >= 20 ? ['Buy', 'up'] : v > -20 ? ['Neutral', ''] : v > -50 ? ['Sell', 'dn'] : ['Strong sell', 'dn'];
function sessionNow() { const h = new Date().getUTCHours() + new Date().getUTCMinutes() / 60; const a = []; if (h < 8) a.push('Asia'); if (h >= 7 && h < 16) a.push('London'); if (h >= 13 && h < 22) a.push('New York'); return a.length ? a.join(' + ') : 'Off-session (low liquidity)'; }
function renderAnalysis() {
  const el = $('#ana'); if (!el) return;
  const rows = MTF_TFS.filter(t => mtf[t] && mtfSym === S.sym);
  let tot = 0, w = 0; rows.forEach(t => { tot += mtf[t].score * MTF_W[t]; w += MTF_W[t]; });
  const score = w ? Math.round(tot / w) : (cur ? cur.score : 0), [bt, bc] = biasTxt(score);
  const bull = rows.filter(t => mtf[t].score >= 20).length, bear = rows.filter(t => mtf[t].score <= -20).length;
  const arrow = v => v > 0 ? '<span class="up">▲</span>' : v < 0 ? '<span class="dn">▼</span>' : '<span>•</span>';
  const read = [];
  if (cur) {
    const px = cur.px, s = eng.smc || cur.smc;
    if (rows.length) read.push(bull >= 4 ? `${bull} of ${rows.length} timeframes bullish — strong alignment, buys favoured` : bear >= 4 ? `${bear} of ${rows.length} timeframes bearish — strong alignment, sells favoured` : `Timeframes mixed (${bull} bull · ${bear} bear) — wait for confirmation, reduce size`);
    if (cur.lastBrk) read.push(`Last ${S.tf} structure: ${cur.lastBrk.type} ${cur.lastBrk.dir > 0 ? 'bullish' : 'bearish'} at ${fmt(cur.lastBrk.price)}`);
    if (s && s.range) { const p = (px - s.range.lo) / ((s.range.hi - s.range.lo) || 1) * 100; read.push(`Price at ${p.toFixed(0)}% of range → ${p > 55 ? 'premium (better for sells)' : p < 45 ? 'discount (better for buys)' : 'equilibrium'}`); }
    const R1 = levels.find(l => l.k === 'R1'), S1 = levels.find(l => l.k === 'S1');
    if (R1) read.push(`Resistance ${fmt(R1.p)} (+${((R1.p / px - 1) * 100).toFixed(2)}%, ${R1.n} touches)`);
    if (S1) read.push(`Support ${fmt(S1.p)} (${((S1.p / px - 1) * 100).toFixed(2)}%, ${S1.n} touches)`);
    if (s) {
      const eqh = s.eqs.filter(e => e.hi && e.swept == null && e.price > px).sort((a, b) => a.price - b.price)[0], eql = s.eqs.filter(e => !e.hi && e.swept == null && e.price < px).sort((a, b) => b.price - a.price)[0];
      if (eqh) read.push(`Buy-side liquidity (EQH) resting at ${fmt(eqh.price)}`);
      if (eql) read.push(`Sell-side liquidity (EQL) resting at ${fmt(eql.price)}`);
      const ob = s.obs.filter(o => o.mit == null && o.dir > 0 && o.top < px).sort((a, b) => b.top - a.top)[0], obs = s.obs.filter(o => o.mit == null && o.dir < 0 && o.bottom > px).sort((a, b) => a.bottom - b.bottom)[0];
      if (ob) read.push(`Nearest bull OB below: ${fmt(ob.bottom)} – ${fmt(ob.top)}`);
      if (obs) read.push(`Nearest bear OB above: ${fmt(obs.bottom)} – ${fmt(obs.top)}`);
    }
    const vr = cur.atrAvg ? cur.atr / cur.atrAvg : 1;
    read.push(`ATR ${S.tf}: ${fmt(cur.atr)} (${cur.atrPct.toFixed(2)}%) — ${vr > 1.4 ? 'high volatility, widen stops' : vr < 0.7 ? 'low volatility, breakout may come' : 'normal volatility'}`);
    read.push(`RSI ${cur.rsi.toFixed(0)} — ${cur.rsi > 70 ? 'overbought' : cur.rsi < 30 ? 'oversold' : cur.rsi > 50 ? 'bullish momentum' : 'bearish momentum'}`);
    read.push(`Session: ${sessionNow()}`);
  }
  el.innerHTML = `<h3><span>Market analysis</span><span>${rows.length ? 'Multi-timeframe' : 'Loading…'}</span></h3>
  <div style="display:flex;justify-content:space-between;align-items:baseline"><b class="${bc}" style="font-size:20px">${bt}</b><span class="num note">Score ${score > 0 ? '+' : ''}${score}</span></div>
  <div style="position:relative;height:8px;border-radius:4px;margin:8px 0 12px;background:linear-gradient(90deg,#ea3943,#3a4254 50%,#16c784)"><span style="position:absolute;top:-3px;left:calc(${(score + 100) / 2}% - 7px);width:14px;height:14px;border-radius:50%;background:#fff;border:3px solid #0b0e14"></span></div>
  <div class="mtf num">${rows.map(t => { const a = mtf[t], [x, c] = biasTxt(a.score); return `<div><b>${t}</b><span class="${c}">${x}</span><span>EMA ${arrow(a.ema)}</span><span>SMC ${arrow(a.bias)}</span><span>ST ${arrow(a.st)}</span><span>RSI ${a.rsi.toFixed(0)}</span></div>`; }).join('')}</div>
  <ul class="reasons">${read.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
}

/* ---------- websocket feeds ---------- */
class Feed {
  constructor(key) { this.key = key; this.subs = new Set(); this.ws = null; this.retry = 0; this.wi = 0; this.opened = false; }
  get ex() { return symSrc[this.key][0]; }
  get sym() { return symSrc[this.key][1].toLowerCase(); }
  connect() {
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch (e) { } }
    clearTimeout(this.rt);
    this.subs = new Set([...this.subs].filter(s => s.startsWith(this.sym + '@')));
    this.subs.add(this.sym + '@miniTicker');
    const urls = EX[this.ex].ws, ws = new WebSocket(urls[this.wi % urls.length]);
    this.ws = ws;
    // a socket stuck in CONNECTING never fires close: give up after 8s and rotate
    this.ot = setTimeout(() => { if (ws.readyState === 0) { try { ws.close(); } catch (e) { } if (this.ws === ws && ws.onclose) ws.onclose(); } }, 8000);
    ws.onopen = () => { clearTimeout(this.ot); this.retry = 0; this.send('SUBSCRIBE', [...this.subs]); if (this.key === S.sym) setStatus('live', 'Live'); if (this.opened) { if (this.key === S.sym) gapFill(); Object.keys(mon).filter(k => k.startsWith(this.key + '|')).forEach(monLoad); } this.opened = true; };
    ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } if (m.e === 'kline') onKline(this.key, m); else if (m.e === '24hrMiniTicker') onTicker(this.key, m); };
    ws.onclose = () => { clearTimeout(this.ot); ws.onclose = null; if (this.key === S.sym) setStatus('wait', 'Reconnecting'); this.retry++; if (this.retry > 2) this.wi++; this.rt = setTimeout(() => this.connect(), Math.min(10000, 400 * 2 ** this.retry)); };
    ws.onerror = () => { try { ws.close(); } catch (e) { } };
  }
  send(method, params) { if (params.length && this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ method, params, id: Math.floor(Math.random() * 1e8) })); }
  sub(s) { if (this.subs.has(s)) return; this.subs.add(s); this.send('SUBSCRIBE', [s]); }
  unsub(s) { if (!this.subs.delete(s)) return; this.send('UNSUBSCRIBE', [s]); }
  alive() { return this.ws && this.ws.readyState <= 1; }
}
const feeds = { XAU: new Feed('XAU'), BTC: new Feed('BTC') };
function subscribeKline() { syncSubs(); }
function onKline(key, m) {
  const k = m.k;
  monKline(key, m);
  if (key !== S.sym || !src || k.i !== S.tf || k.s !== src.sym || !bars.length) return;
  const b = { time: k.t / 1000 + TZ, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v };
  const last = bars[bars.length - 1]; let nb = false;
  if (b.time === last.time) Object.assign(last, b); else if (b.time > last.time) { bars.push(b); nb = true; } else return;
  updateLast();
  checkAlerts(b.close);
  if (nb) { computeInds(false); runAll(true); } else indThrottle();
  updateLive();
  setStatus('live', 'Live');
  requestDraw();
}
function onTicker(key, m) {
  const t = tick[key]; const prev = t.c; t.c = +m.c; t.o = +m.o; t.h = +m.h; t.l = +m.l; t.v = +m.q;
  t.dirFlash = prev == null ? 0 : t.c > prev ? 1 : t.c < prev ? -1 : t.dirFlash;
  renderSyms();
  if (key === S.sym) { document.title = `${fmt(t.c)} ${SYMS[key].name} · ChartX`; renderMarket(); }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { for (const k in feeds) if (!feeds[k].alive()) feeds[k].connect(); gapFill(); } });
addEventListener('online', () => { for (const k in feeds) feeds[k].connect(); gapFill(); });

/* ---------- coordinate helpers ---------- */
function tToL(t) {
  const b = bars, n = b.length - 1; if (n < 0) return 0;
  const f = tfs();
  if (t <= b[0].time) return (t - b[0].time) / f;
  if (t >= b[n].time) return n + (t - b[n].time) / f;
  let lo = 0, hi = n; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m].time <= t) lo = m; else hi = m; }
  return lo + (t - b[lo].time) / (b[lo + 1].time - b[lo].time);
}
function lToT(l) {
  const b = bars, n = b.length - 1, f = tfs();
  if (l <= 0) return b[0].time + l * f;
  if (l >= n) return b[n].time + (l - n) * f;
  const i = Math.floor(l); return b[i].time + (l - i) * (b[i + 1].time - b[i].time);
}
const XL = l => ts.logicalToCoordinate(l);
const X = t => XL(tToL(t));
const Y = p => main.priceToCoordinate(p);
let area = { w: 0, h: 0 };

/* ---------- overlay ---------- */
const ov = $('#ov'), ctx = ov.getContext('2d');
let drawReq = 0;
const requestDraw = () => { if (!drawReq) drawReq = requestAnimationFrame(draw); };
const rgba = (hex, a) => { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function draw() {
  drawReq = 0;
  const w = wrap.clientWidth, h = wrap.clientHeight, dpr = devicePixelRatio || 1;
  if (ov.width !== Math.round(w * dpr) || ov.height !== Math.round(h * dpr)) { ov.width = Math.round(w * dpr); ov.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  if (!bars.length || !main) return;
  const psw = chart.priceScale('right').width(), panes = chart.panes();
  area = { w: w - psw, h: panes[0] ? panes[0].getHeight() : h };
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, area.w, area.h); ctx.clip();
  ctx.font = '600 44px Geist, system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(255,255,255,0.025)';
  ctx.fillText(`${SYMS[S.sym].name}  ${S.tf}`, area.w / 2, area.h / 2);
  ctx.textAlign = 'left';
  if (S.smc.sess && tfs() <= 3600) drawSessions();
  if (S.lv.sr) drawSR();
  if (S.smc.on && eng.smc) drawSMC();
  if (ADMIN && S.sig.on) for (const a of eng.opens || (eng.active ? [eng.active] : [])) drawTrade(a);
  if (S.lv.asia && tfs() <= 3600) drawAsia();
  if (S.vp) drawVP();
  drawNews();
  if (!S.hideDraw) for (const d of drawings) drawShape(d, d.id === selId);
  if (temp) drawShape(temp, true);
  if (measure) drawMeasure();
  ctx.restore();
  placePaneLegends();
  $('#gotoRT').classList.toggle('show', (ts.getVisibleLogicalRange()?.to ?? 1e9) < bars.length - 3);
}
function label(txt, x, y, col, bg, align = 'left') {
  ctx.font = '600 10.5px Geist, system-ui'; const w = ctx.measureText(txt).width + 8;
  const lx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  if (bg) { ctx.fillStyle = bg; rr(lx, y - 8, w, 16, 3); ctx.fill(); }
  ctx.fillStyle = col; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(txt, lx + 4, y + 0.5);
}
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function seg(x1, y1, x2, y2, col, w = 1, dash) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]); }
function box(x1, y1, x2, y2, fill, stroke) { const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1); ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w, h); } }
const SESS = [{ k: 'Asia', a: 0, b: 8, c: '#4ea1ff' }, { k: 'London', a: 7, b: 16, c: '#f3ba2f' }, { k: 'New York', a: 13, b: 22, c: '#c77dff' }];
function drawSessions() {
  const vr = ts.getVisibleLogicalRange(); if (!vr) return;
  const i0 = Math.max(0, Math.floor(vr.from) - 40), i1 = Math.min(bars.length - 1, Math.ceil(vr.to)), g = new Map();
  for (let i = i0; i <= i1; i++) {
    const u = bars[i].time - TZ, h = (((u % 86400) + 86400) % 86400) / 3600, day = Math.floor(u / 86400);
    for (const s of SESS) if (h >= s.a && h < s.b) { const k = day + s.k; let o = g.get(k); if (!o) g.set(k, o = { s, f: i, l: i, hi: -Infinity, lo: Infinity }); o.l = i; o.hi = Math.max(o.hi, bars[i].high); o.lo = Math.min(o.lo, bars[i].low); }
  }
  for (const o of g.values()) { const x1 = XL(o.f - 0.5), x2 = XL(o.l + 0.5), y1 = Y(o.hi), y2 = Y(o.lo); if ([x1, x2, y1, y2].some(v => v == null)) continue; box(x1, y1, x2, y2, rgba(o.s.c, 0.05), rgba(o.s.c, 0.3)); label(o.s.k, x1 + 2, y1 - 8, rgba(o.s.c, 0.9)); }
}
function drawSR() {
  const A = eng.atr?.[bars.length - 2] || 0;
  for (const l of levels) {
    const y1 = Y(l.hi + A * 0.08), y2 = Y(l.lo - A * 0.08); if (y1 == null || y2 == null) continue;
    const res = l.k[0] === 'R', col = res ? C.bear : C.bull;
    box(0, y1, area.w, y2, rgba(col, 0.07)); seg(0, Y(l.p), area.w, Y(l.p), rgba(col, 0.45), 1, [2, 4]);
    label(`${l.k} · ${l.n}x`, 6, Y(l.p), col, 'rgba(11,14,20,.85)');
  }
}
function drawSMC() {
  const s = eng.smc, R = area.w, vr = ts.getVisibleLogicalRange(); if (!vr) return;
  const from = vr.from - 5;
  if (S.smc.pd && s.range) {
    const { hi, lo, start } = s.range, x = XL(start), eq = (hi + lo) / 2;
    box(x, Y(hi), R, Y(lo + (hi - lo) * 0.75), 'rgba(234,57,67,.07)'); box(x, Y(lo + (hi - lo) * 0.25), R, Y(lo), 'rgba(22,199,132,.07)');
    seg(x, Y(eq), R, Y(eq), 'rgba(200,200,200,.35)', 1, [4, 4]);
    label('Premium', R - 4, Y(hi) + 10, C.bear, null, 'right'); label('Equilibrium', R - 4, Y(eq) - 9, '#9aa3b5', null, 'right'); label('Discount', R - 4, Y(lo) - 10, C.bull, null, 'right');
  }
  if (S.smc.fvg) {
    const act = s.fvgs.filter(f => f.fill == null);
    for (const f of [...act.filter(f => f.dir > 0).slice(-5), ...act.filter(f => f.dir < 0).slice(-5)]) {
      const col = f.dir > 0 ? '#4ea1ff' : '#ff9f43', x = XL(f.idx);
      box(x, Y(f.top), R, Y(f.bottom), rgba(col, 0.12), rgba(col, 0.35)); label('FVG', x + 2, (Y(f.top) + Y(f.bottom)) / 2, col);
    }
  }
  if (S.smc.ob) {
    const act = s.obs.filter(o => o.mit == null);
    for (const o of [...act.filter(o => o.dir > 0).slice(-3), ...act.filter(o => o.dir < 0).slice(-3)]) {
      const col = o.dir > 0 ? C.bull : C.bear, x = XL(o.idx);
      box(x, Y(o.top), R, Y(o.bottom), rgba(col, 0.14), rgba(col, 0.55)); label(o.dir > 0 ? 'Bull OB' : 'Bear OB', x + 2, (Y(o.top) + Y(o.bottom)) / 2, col);
    }
  }
  if (S.smc.liq) {
    for (const e of s.eqs.filter(e => e.swept == null).slice(-5)) {
      const col = '#e0a2ff', y = Y(e.price), x = XL(e.a);
      seg(x, y, R, y, rgba(col, 0.7), 1, [1, 3]); label(e.hi ? 'EQH $$$' : 'EQL $$$', XL(e.b) + 4, y + (e.hi ? -9 : 9), col);
    }
    for (const e of s.eqs.filter(e => e.swept != null && e.swept > from).slice(-4)) {
      const y = Y(e.price); seg(XL(e.a), y, XL(e.swept), y, 'rgba(224,162,255,.35)', 1, [1, 3]); label('Sweep', XL(e.swept) + 3, y + (e.hi ? -9 : 9), 'rgba(224,162,255,.8)');
    }
  }
  if (S.smc.liq && s.sweeps) {
    for (const w of s.sweeps.filter(w => w.idx > from && w.k.startsWith('swing')).slice(-5)) {
      const x = XL(w.idx), y = Y(w.price); if (x == null || y == null) continue;
      seg(x - 14, y, x + 14, y, 'rgba(224,162,255,.8)', 1.5);
      label('Sweep', x, y + (w.dir > 0 ? -10 : 10), 'rgba(224,162,255,.95)', null, 'center');
    }
  }
  if (S.smc.struct) {
    for (const b of s.breaks.slice(-14)) {
      if (b.to < from) continue;
      const col = b.dir > 0 ? C.bull : C.bear, x1 = XL(b.from), x2 = XL(b.to), y = Y(b.price);
      seg(x1, y, x2, y, col, 1, [4, 3]);
      label(b.type, (x1 + x2) / 2, y + (b.dir > 0 ? -9 : 9), col, null, 'center');
    }
  }
  if (S.smc.swings) {
    for (const w of s.swings.slice(-40)) { if (w.idx < from) continue; const y = Y(w.price) + (w.hi ? -10 : 10); label(w.lab, XL(w.idx), y, w.lab === 'HH' || w.lab === 'HL' ? C.bull : w.lab === 'H' || w.lab === 'L' ? C.mut : C.bear, null, 'center'); }
  }
}
function drawAsia() {
  let i = bars.length - 1, day = null, hi = -Infinity, lo = Infinity, f = null;
  for (; i >= 0 && i > bars.length - 2000; i--) {
    const u = bars[i].time - TZ, h = (((u % 86400) + 86400) % 86400) / 3600, d = Math.floor(u / 86400);
    if (h < 8) { if (day == null) day = d; if (d !== day) break; hi = Math.max(hi, bars[i].high); lo = Math.min(lo, bars[i].low); f = i; }
    else if (day != null) break;
  }
  if (f == null) return;
  const x = Math.max(0, XL(f) ?? 0), col = '#4ea1ff';
  for (const [p, n] of [[hi, 'Asia high $$$'], [lo, 'Asia low $$$']]) { const y = Y(p); if (y == null) continue; seg(x, y, area.w, y, rgba(col, 0.75), 1, [6, 4]); label(n, area.w - 4, y + (n.includes('high') ? -9 : 9), col, 'rgba(11,14,20,.85)', 'right'); }
}
function drawVP() {
  const vr = ts.getVisibleLogicalRange(); if (!vr) return;
  const i0 = Math.max(0, Math.floor(vr.from)), i1 = Math.min(bars.length - 1, Math.ceil(vr.to)); if (i1 - i0 < 5) return;
  const p = CX.vprofile(bars, i0, i1, 48); if (!p) return;
  const W = area.w * 0.2, R = area.w;
  p.bins.forEach((b, k) => {
    const y1 = Y(b.hi), y2 = Y(b.lo); if (y1 == null || y2 == null) return;
    const w = W * b.v / p.max, h = Math.max(1, y2 - y1 - 1), inVA = b.lo >= p.val - 1e-9 && b.hi <= p.vah + 1e-9, a = inVA ? 0.32 : 0.14;
    const wu = w * (b.v ? b.up / b.v : 0);
    ctx.fillStyle = k === p.poc ? 'rgba(243,186,47,.55)' : rgba(C.bull, a); ctx.fillRect(R - w, y1, wu, h);
    ctx.fillStyle = k === p.poc ? 'rgba(243,186,47,.55)' : rgba(C.bear, a); ctx.fillRect(R - w + wu, y1, w - wu, h);
  });
  const yp = Y(p.pocPx); if (yp != null) { seg(0, yp, R, yp, 'rgba(243,186,47,.55)', 1, [2, 3]); label('POC ' + fmt(p.pocPx), R - W - 4, yp, '#f3ba2f', 'rgba(11,14,20,.85)', 'right'); }
  for (const [v, n] of [[p.vah, 'VAH'], [p.val, 'VAL']]) { const y = Y(v); if (y != null) { seg(R - W, y, R, y, 'rgba(200,200,200,.5)', 1, [3, 3]); label(n, R - W - 4, y, '#9aa3b5', null, 'right'); } }
}
function posBox(x1, x2, yE, yT, yS, longDir, info) {
  box(x1, yE, x2, yT, 'rgba(22,199,132,.16)'); box(x1, yE, x2, yS, 'rgba(234,57,67,.16)');
  seg(x1, yE, x2, yE, '#c9d1de', 1);
  if (info) {
    label(info.t, (x1 + x2) / 2, yT + (longDir ? -10 : 10), C.bull, 'rgba(11,14,20,.85)', 'center');
    label(info.s, (x1 + x2) / 2, yS + (longDir ? 10 : -10), C.bear, 'rgba(11,14,20,.85)', 'center');
    label(info.e, x2 + 4, yE, '#0b0e14', '#c9d1de');
  }
}
function drawTrade(a) {
  const x1 = XL(a.idx), x2 = Math.max(XL(bars.length - 1 + 12), x1 + 60);
  const L = a.dir > 0, yE = Y(a.entry);
  if (a.setup) { posBox(x1, x2, yE, Y(a.tp2), Y(a.sl), L, { t: `TP ${fmt(a.tp2)}`, s: `SL ${fmt(a.sl)}`, e: `${L ? 'BUY' : 'SELL'} ${a.grade} ${fmt(a.entry)}` }); return; }
  posBox(x1, x2, yE, Y(a.tp2), Y(a.hit1 ? a.entry - a.dir * a.risk * 0.02 : a.sl), L, { t: `TP2 ${fmt(a.tp2)}`, s: `${a.hit1 ? 'SL at BE' : 'SL'} ${fmt(a.hit1 ? a.entry : a.sl)}`, e: `${L ? 'LONG' : 'SHORT'} ${fmt(a.entry)}` });
  seg(x1, Y(a.tp1), x2, Y(a.tp1), 'rgba(22,199,132,.8)', 1, [4, 3]); label(`TP1 ${fmt(a.tp1)}`, x1 + 4, Y(a.tp1) + (L ? -9 : 9), C.bull);
}

/* ---------- drawings ---------- */
let drawings = [], selId = null, temp = null, drag = null, measure = null, pending = false, tool = 'cursor', downPt = null, undoStack = [];
const dkey = () => 'draw.' + S.sym;
function loadDrawings() { drawings = store.get(dkey(), []); undoStack = []; renderSelTb(); }
const saveDrawings = () => store.set(dkey(), drawings);
const pushUndo = () => { undoStack.push(JSON.stringify(drawings)); if (undoStack.length > 60) undoStack.shift(); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const defColor = t => t === 'long' ? C.bull : t === 'short' ? C.bear : t === 'alert' ? '#ff9f43' : t === 'fib' ? '#9aa3b5' : C.gold;
const FIB = [[0, '#9aa3b5'], [0.236, '#ea3943'], [0.382, '#ff9f43'], [0.5, '#16c784'], [0.618, '#26c6da'], [0.786, '#4ea1ff'], [1, '#9aa3b5'], [1.618, '#c77dff']];
function sp(d) { return d.pts.map(p => ({ x: X(p.t), y: Y(p.p) })); }
function lineEnds(d, a, b) {
  if (d.t === 'trend') return [a, b];
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, k = 6000 / len;
  const far = { x: a.x + dx * k, y: a.y + dy * k };
  return d.t === 'ray' ? [a, far] : [{ x: a.x - dx * k, y: a.y - dy * k }, far];
}
function drawShape(d, sel) {
  const P = sp(d); if (P.some(p => p.x == null || p.y == null)) return;
  const col = d.c, w = d.w || 2;
  ctx.lineCap = 'round';
  switch (d.t) {
    case 'trend': case 'ray': case 'ext': { const [a, b] = lineEnds(d, P[0], P[1]); seg(a.x, a.y, b.x, b.y, col, w); break; }
    case 'hline': seg(0, P[0].y, area.w, P[0].y, col, w); label(fmt(d.pts[0].p), area.w - 4, P[0].y, '#0b0e14', col, 'right'); break;
    case 'hray': seg(P[0].x, P[0].y, area.w, P[0].y, col, w); label(fmt(d.pts[0].p), area.w - 4, P[0].y, '#0b0e14', col, 'right'); break;
    case 'vline': seg(P[0].x, 0, P[0].x, area.h, col, w); break;
    case 'alert': { const trg = d.trig; seg(0, P[0].y, area.w, P[0].y, trg ? '#5a6479' : col, 1.5, [6, 4]); label(`${trg ? 'Triggered' : 'Alert'} ${fmt(d.pts[0].p)}`, area.w - 4, P[0].y, '#0b0e14', trg ? '#5a6479' : col, 'right'); break; }
    case 'rect': box(P[0].x, P[0].y, P[1].x, P[1].y, rgba(col, 0.14), col); break;
    case 'fib': {
      const x1 = Math.min(P[0].x, P[1].x), x2 = Math.max(P[0].x, P[1].x), p0 = d.pts[0].p, p1 = d.pts[1].p;
      seg(P[0].x, P[0].y, P[1].x, P[1].y, 'rgba(154,163,181,.5)', 1, [3, 3]);
      for (const [lv, c] of FIB) { const pr = p1 + (p0 - p1) * lv, y = Y(pr); seg(x1, y, x2, y, c, 1); label(`${lv} (${fmt(pr)})`, x1 + 2, y - 8, c); }
      break;
    }
    case 'long': case 'short': {
      const L = d.t === 'long', E = d.pts[0].p, T = d.pts[1].p, Sl = d.pts[2].p, r = Math.abs(T - E) / (Math.abs(E - Sl) || 1);
      posBox(P[0].x, P[1].x, P[0].y, P[1].y, P[2].y, L, { t: `Target ${fmt(T)} (${((T - E) / E * 100).toFixed(2)}%)`, s: `Stop ${fmt(Sl)} (${((Sl - E) / E * 100).toFixed(2)}%)`, e: `R:R ${r.toFixed(2)}` });
      break;
    }
    case 'text': ctx.font = '600 14px Geist, system-ui'; ctx.fillStyle = col; ctx.textBaseline = 'middle'; ctx.fillText(d.text || '', P[0].x, P[0].y); break;
    case 'brush': ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); break;
  }
  if (sel) for (const h of handles(d, P)) { ctx.fillStyle = '#0b0e14'; ctx.strokeStyle = C.gold; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(h.x, h.y, 5, 0, 7); ctx.fill(); ctx.stroke(); }
}
function handles(d, P) {
  if (d.t === 'brush' || d.t === 'text') return [];
  if (d.t === 'hline' || d.t === 'alert') return [{ x: Math.min(area.w - 60, area.w / 2), y: P[0].y, i: 0 }];
  if (d.t === 'long' || d.t === 'short') return [{ x: P[0].x, y: P[0].y, i: 0 }, { x: P[1].x, y: P[1].y, i: 1 }, { x: P[1].x, y: P[2].y, i: 2 }];
  return P.map((p, i) => ({ ...p, i }));
}
function dSeg(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy; let t = l ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }
const inBox = (p, x1, y1, x2, y2, pad = 0) => p.x >= Math.min(x1, x2) - pad && p.x <= Math.max(x1, x2) + pad && p.y >= Math.min(y1, y2) - pad && p.y <= Math.max(y1, y2) + pad;
function hitTest(pt, touch) {
  const tol = touch ? 16 : 8;
  const sel = drawings.find(d => d.id === selId);
  const order = sel ? [sel, ...drawings.filter(d => d !== sel).reverse()] : [...drawings].reverse();
  for (const d of order) {
    const P = sp(d); if (P.some(p => p.x == null || p.y == null)) continue;
    if (d === sel) for (const h of handles(d, P)) if (Math.hypot(h.x - pt.x, h.y - pt.y) <= tol + 2) return { d, mode: 'pt', i: h.i };
    let hit = false;
    switch (d.t) {
      case 'trend': case 'ray': case 'ext': { const [a, b] = lineEnds(d, P[0], P[1]); hit = dSeg(pt, a, b) <= tol; break; }
      case 'hline': case 'alert': hit = Math.abs(pt.y - P[0].y) <= tol; break;
      case 'hray': hit = pt.x >= P[0].x - tol && Math.abs(pt.y - P[0].y) <= tol; break;
      case 'vline': hit = Math.abs(pt.x - P[0].x) <= tol; break;
      case 'rect': case 'fib': hit = inBox(pt, P[0].x, P[0].y, P[1].x, P[1].y, tol / 2); break;
      case 'long': case 'short': hit = inBox(pt, P[0].x, P[1].y, P[1].x, P[2].y); break;
      case 'text': { ctx.font = '600 14px Geist, system-ui'; const w = ctx.measureText(d.text || '').width; hit = inBox(pt, P[0].x, P[0].y - 10, P[0].x + w, P[0].y + 10, 4); break; }
      case 'brush': for (let i = 1; i < P.length && !hit; i++) hit = dSeg(pt, P[i - 1], P[i]) <= tol; break;
    }
    if (hit) return { d, mode: 'move' };
  }
  return null;
}
function toTP(pt, snap) {
  const l = ts.coordinateToLogical(pt.x), p0 = main.coordinateToPrice(pt.y); if (l == null || p0 == null) return null;
  let p = p0; const li = Math.round(l);
  if (S.magnet && snap && li >= 0 && li < bars.length) {
    const b = bars[li]; let bd = 1e9, best = p;
    for (const v of [b.open, b.high, b.low, b.close]) { const dy = Math.abs(Y(v) - pt.y); if (dy < bd) { bd = dy; best = v; } }
    if (bd < 28) p = best;
  }
  return { t: lToT(snap ? li : l), p };
}
function initPos(d, E, P) {
  const A = eng.atr?.[bars.length - 2] || (E.p * 0.002), f = tfs();
  let tT, dist;
  if (!P || (Math.abs(X(P.t) - X(E.t)) < 6 && Math.abs(Y(P.p) - Y(E.p)) < 6)) { tT = E.t + 24 * f; dist = 2 * A; }
  else { tT = P.t > E.t ? P.t : E.t + 24 * f; dist = Math.abs(P.p - E.p) || 2 * A; }
  const L = d.t === 'long';
  d.pts = [E, { t: tT, p: E.p + (L ? dist : -dist) }, { t: tT, p: E.p - (L ? dist : -dist) / 2 }];
}
function addDrawing(d) { pushUndo(); drawings.push(d); saveDrawings(); select(d.id); }
function select(id) { selId = id; renderSelTb(); requestDraw(); }
function afterDraw() { pending = false; temp = null; if (!S.keepTool) setTool('cursor'); requestDraw(); }

let capturing = false;
const evPt = e => { const r = wrap.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function grab(e) { capturing = true; e.stopPropagation(); e.preventDefault(); }
const release = () => { setTimeout(() => { capturing = false; }, 0); };
['mousedown', 'touchstart', 'touchmove', 'mousemove'].forEach(t => wrap.addEventListener(t, e => { if (capturing) { e.stopPropagation(); if (e.cancelable) e.preventDefault(); } }, { capture: true, passive: false }));
wrap.addEventListener('pointerdown', e => {
  if (e.target.closest('.ui') || e.target.closest('.lgtap') || e.button > 0) return;
  unlockAudio();
  const pt = evPt(e), inMain = pt.x < area.w && pt.y < area.h, touch = e.pointerType !== 'mouse';
  if (measure && !measure.live && tool !== 'measure') { measure = null; requestDraw(); }
  if (tool !== 'cursor' && inMain) { grab(e); startTool(pt); return; }
  if (tool === 'cursor' && inMain && !S.hideDraw) {
    const h = hitTest(pt, touch);
    if (h) { grab(e); select(h.d.id); pushUndo(); drag = { ...h, start: pt, orig: JSON.parse(JSON.stringify(h.d.pts)) }; return; }
  }
  if (selId) select(null);
}, { capture: true });
addEventListener('pointermove', e => {
  if (!drag && !temp && !(measure && measure.live)) return;
  const pt = evPt(e);
  if (drag) { applyDrag(pt); requestDraw(); return; }
  if (measure && measure.live) { const tp = toTP(pt, false); if (tp) measure.b = tp; requestDraw(); return; }
  if (temp && (capturing || pending)) { updateTemp(pt); requestDraw(); }
});
addEventListener('pointerup', e => {
  if (drag) { drag = null; saveDrawings(); release(); return; }
  if (measure && measure.live) { measure.live = false; if (!S.keepTool) setTool('cursor'); release(); requestDraw(); return; }
  if (temp && capturing) {
    const moved = Math.hypot(evPt(e).x - downPt.x, evPt(e).y - downPt.y) > 6;
    if (temp.t === 'brush') { if (temp.pts.length > 1) { addDrawing(temp); } afterDraw(); release(); return; }
    if (moved) { addDrawing(temp); afterDraw(); } else pending = true;
    release(); return;
  }
  if (capturing) release();
});
function startTool(pt) {
  const tp = toTP(pt, tool !== 'brush' && tool !== 'measure'); if (!tp) return;
  if (tool === 'measure') { measure = { a: tp, b: tp, live: true }; requestDraw(); return; }
  if (pending && temp) { updateTemp(pt); addDrawing(temp); afterDraw(); return; }
  if (['hline', 'hray', 'vline', 'alert', 'text'].includes(tool)) {
    const d = { id: uid(), t: tool, pts: [tp], c: defColor(tool), w: 2 };
    if (tool === 'text') { const t0 = tool; askText('Add text', '', txt => { if (txt) { d.text = txt; addDrawing(d); } if (!S.keepTool) setTool('cursor'); }); release(); return; }
    if (tool === 'alert') { d.above = tp.p > (bars[bars.length - 1]?.close || 0); toast('Alert set', `${SYMS[S.sym].name} @ ${fmt(tp.p)}`); }
    addDrawing(d); afterDraw(); return;
  }
  temp = { id: uid(), t: tool, pts: tool === 'brush' ? [tp] : [tp, { ...tp }], c: defColor(tool), w: 2 };
  if (tool === 'long' || tool === 'short') initPos(temp, tp, null);
  downPt = pt; requestDraw();
}
function updateTemp(pt) {
  const tp = toTP(pt, temp.t !== 'brush'); if (!tp) return;
  if (temp.t === 'brush') { const l = temp.pts[temp.pts.length - 1]; if (Math.abs(X(l.t) - pt.x) + Math.abs(Y(l.p) - pt.y) > 3) temp.pts.push(tp); }
  else if (temp.t === 'long' || temp.t === 'short') initPos(temp, temp.pts[0], tp);
  else temp.pts[1] = tp;
}
function applyDrag(pt) {
  const d = drag.d;
  if (drag.mode === 'pt') {
    const tp = toTP(pt, true); if (!tp) return; const i = drag.i;
    if (d.t === 'long' || d.t === 'short') { if (i === 0) d.pts[0] = tp; else if (i === 1) { d.pts[1] = tp; d.pts[2].t = tp.t; } else d.pts[2].p = tp.p; }
    else if (d.t === 'hline' || d.t === 'alert') { d.pts[0].p = tp.p; d.trig = false; }
    else d.pts[i] = tp;
    return;
  }
  const l0 = ts.coordinateToLogical(drag.start.x), l1 = ts.coordinateToLogical(pt.x), p0 = main.coordinateToPrice(drag.start.y), p1 = main.coordinateToPrice(pt.y);
  if (l0 == null || l1 == null || p0 == null || p1 == null) return;
  const dL = d.t === 'brush' ? l1 - l0 : Math.round(l1 - l0), dP = p1 - p0;
  d.pts = drag.orig.map(o => ({ ...o, t: lToT(tToL(o.t) + dL), p: o.p + dP }));
  if (d.t === 'alert') d.trig = false;
}
function drawMeasure() {
  const a = measure.a, b = measure.b, xa = X(a.t), xb = X(b.t), ya = Y(a.p), yb = Y(b.p); if ([xa, xb, ya, yb].some(v => v == null)) return;
  const up = b.p >= a.p, col = up ? C.bull : C.bear;
  box(xa, ya, xb, yb, rgba(col, 0.15), rgba(col, 0.6));
  seg(xa, (ya + yb) / 2, xb, (ya + yb) / 2, rgba(col, 0.7), 1, [3, 3]); seg((xa + xb) / 2, ya, (xa + xb) / 2, yb, rgba(col, 0.7), 1, [3, 3]);
  const dPx = b.p - a.p, nb = Math.round(tToL(b.t) - tToL(a.t)), secs = Math.abs(nb) * tfs();
  const tm = secs >= 86400 ? `${(secs / 86400).toFixed(1)}d` : secs >= 3600 ? `${(secs / 3600).toFixed(1)}h` : `${Math.round(secs / 60)}m`;
  ctx.font = '600 11px Geist, system-ui';
  const t1 = `${dPx >= 0 ? '+' : ''}${fmt(dPx)} (${(dPx / a.p * 100).toFixed(2)}%)`, t2 = `${nb} bars · ${tm}`;
  const w = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width) + 16, cx = (xa + xb) / 2, cy = up ? Math.min(ya, yb) - 26 : Math.max(ya, yb) + 26;
  ctx.fillStyle = col; rr(cx - w / 2, cy - 18, w, 36, 6); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t1, cx, cy - 7); ctx.fillText(t2, cx, cy + 8); ctx.textAlign = 'left';
}

/* ---------- alerts / notifications ---------- */
let actx = null;
function unlockAudio() { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } } else if (actx.state === 'suspended') actx.resume(); loadSounds(); }
/* three alert kinds, three sounds: signal (BUY/SELL), alert (custom + price), news */
const SND = {};
const sndP = {};
function loadSounds() { if (!actx) return; for (const k of ['signal', 'alert', 'news']) if (!sndP[k]) sndP[k] = fetch('sounds/cx_' + k + '.wav').then(r => r.arrayBuffer()).then(b => actx.decodeAudioData(b)).then(buf => { SND[k] = buf; }).catch(() => { delete sndP[k]; }); }
async function testSound(kind) { unlockAudio(); try { await sndP[kind]; } catch (e) { } const was = S.sig.sound; S.sig.sound = true; play(kind, true); S.sig.sound = was; }
function play(kind, up) {
  if (!S.sig.sound || !actx) return;
  if (actx.state === 'suspended') actx.resume();
  const buf = SND[kind];
  if (buf) { try { const src = actx.createBufferSource(), g = actx.createGain(); g.gain.value = 0.8; src.buffer = buf; src.connect(g).connect(actx.destination); src.start(); return; } catch (e) { } }
  beep(up);
}
function beep(up) {
  if (!S.sig.sound || !actx) return;
  try { const t = actx.currentTime; [0, 0.16].forEach((d, i) => { const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = up ? (i ? 1046 : 784) : (i ? 523 : 784); g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.14); o.connect(g).connect(actx.destination); o.start(t + d); o.stop(t + d + 0.15); }); } catch (e) { }
}
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const LN = NATIVE ? window.Capacitor.Plugins.LocalNotifications : null;
let nid = 1;
const CHAN = { signal: 'cx_signal_v1', alert: 'cx_alert_v2', news: 'cx_news_v1' };
function sysNotify(title, body, kind = 'alert') {
  if (LN) { if (S.sig.notify) LN.schedule({ notifications: [{ id: nid++, title, body, channelId: CHAN[kind] || CHAN.alert, smallIcon: 'ic_stat_chartx', iconColor: '#f3ba2f' }] }).catch(() => { }); return; }
  if (!S.sig.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const opt = { body, icon: 'icon.svg', badge: 'icon.svg', tag: 'cx-' + Date.now() };
  if (navigator.serviceWorker?.controller) navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)).catch(() => { });
  else { try { new Notification(title, opt); } catch (e) { } }
}
function alertSignal(s) {
  const L = s.dir > 0, t = ADMIN ? `${L ? 'BUY' : 'SELL'} ${SYMS[S.sym].name} · ${S.tf}` : `${L ? 'Bullish' : 'Bearish'} setup · ${SYMS[S.sym].name} ${S.tf}`, b = ADMIN ? `Entry ${fmt(s.entry)} · SL ${fmt(s.sl)} · TP ${fmt(s.tp2)}` : `Confluence ${s.score}: ${s.reasons.slice(0, 3).join(', ')}`;
  toast(t, b, L ? 'long' : 'short'); play('signal', L); navigator.vibrate?.([500, 150, 500, 150, 500]); sysNotify(t, b, 'signal');
}
function checkAlerts(px) {
  if (lastPx != null) {
    let ch = false;
    for (const d of drawings) if (d.t === 'alert' && !d.trig) {
      const p = d.pts[0].p;
      if ((lastPx < p && px >= p) || (lastPx > p && px <= p)) { d.trig = true; ch = true; const t = `Price alert · ${SYMS[S.sym].name}`, b = `Crossed ${fmt(p)} (now ${fmt(px)})`; toast(t, b); play('alert', px >= p); navigator.vibrate?.([300, 100, 300]); sysNotify(t, b, 'alert'); }
    }
    if (ch) saveDrawings();
  }
  lastPx = px;
}

/* ---------- UI: icons ---------- */
const I = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const IC = {
  cursor: I('<path d="M5 3l14 8-6 1.5L10 19z"/>'), trend: I('<path d="M4 19L20 5"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="5" r="1.8"/>'),
  ray: I('<path d="M4 19l17-15"/><circle cx="4" cy="19" r="1.8"/><circle cx="11" cy="13" r="1.8"/>'), ext: I('<path d="M2 21L22 3"/><circle cx="9" cy="15" r="1.8"/><circle cx="15" cy="9" r="1.8"/>'),
  hline: I('<path d="M2 12h20"/><circle cx="12" cy="12" r="1.8"/>'), hray: I('<path d="M6 12h16"/><circle cx="6" cy="12" r="1.8"/>'), vline: I('<path d="M12 2v20"/><circle cx="12" cy="12" r="1.8"/>'),
  rect: I('<rect x="4" y="6" width="16" height="12" rx="1"/>'), fib: I('<path d="M3 5h18M3 9.5h18M3 14h18M3 19h18"/><path d="M5 19L19 5" stroke-dasharray="2 2"/>'),
  long: I('<rect x="4" y="4" width="16" height="8" fill="currentColor" fill-opacity=".18"/><rect x="4" y="12" width="16" height="6"/><path d="M8 9l2-2 2 2"/>'),
  short: I('<rect x="4" y="12" width="16" height="8" fill="currentColor" fill-opacity=".18"/><rect x="4" y="6" width="16" height="6"/><path d="M8 15l2 2 2-2"/>'),
  text: I('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'), brush: I('<path d="M3 17c3-1 4-6 7-6s3 5 6 5 4-4 5-6"/>'),
  measure: I('<path d="M4 20L20 4M7 17l2 2M10 14l2 2M13 11l2 2M16 8l2 2"/>'), alert: I('<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>'),
  magnet: I('<path d="M6 3v8a6 6 0 0012 0V3h-4v8a2 2 0 01-4 0V3z"/>'), lock: I('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  eye: I('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'), eyeoff: I('<path d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.6 6.6A17 17 0 002 12s4 7 10 7a9.6 9.6 0 004.4-1"/>'),
  undo: I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>'), trash: I('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  ind: I('<path d="M3 17l5-6 4 3 8-9"/><path d="M3 21h18"/>'), smc: I('<rect x="3" y="4" width="8" height="6" rx="1"/><rect x="13" y="14" width="8" height="6" rx="1"/><path d="M7 10v4h6M17 14v-4h-6" stroke-dasharray="2 2"/>'),
  sig: I('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'), clean: I('<path d="M4 20h16M7 16l9-12 4 3-9 12H7z"/>'), full: I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  side: I('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>'), draw: I('<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  more: I('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'), gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7 1.1V21a2 2 0 01-4 0v-.1A1.6 1.6 0 009 19.4a1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00-1.1-2.7H3a2 2 0 010-4h.1A1.6 1.6 0 004.6 9a1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1A1.6 1.6 0 009 4.6 1.6 1.6 0 0010 3.1V3a2 2 0 014 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 010 4h-.1a1.6 1.6 0 00-1.5 1z"/>'),
  x: I('<path d="M6 6l12 12M18 6L6 18"/>'), news: I('<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M7 14h4M7 17h7"/>'), lab: I('<path d="M9 3h6M10 3v6L4 19a1.5 1.5 0 001.3 2h13.4A1.5 1.5 0 0020 19l-6-10V3"/><path d="M7 15h10"/>'), candle: I('<path d="M8 3v3M8 16v5M16 6v3M16 18v3"/><rect x="5.5" y="6" width="5" height="10" rx="1"/><rect x="13.5" y="9" width="5" height="9" rx="1" fill="currentColor" fill-opacity=".25"/>'),
};
const TOOLS = [['cursor', 'Cursor'], ['trend', 'Trend line'], ['ray', 'Ray'], ['ext', 'Extended line'], ['hline', 'Horizontal line'], ['hray', 'Horizontal ray'], ['vline', 'Vertical line'], ['rect', 'Rectangle'], ['fib', 'Fib retracement'], ['long', 'Long position'], ['short', 'Short position'], ['text', 'Text'], ['brush', 'Brush'], ['measure', 'Measure'], ['alert', 'Price alert']];

function renderDrawbar() {
  $('#drawbar').innerHTML = TOOLS.map(([k, n]) => `<button class="tb${tool === k ? ' on' : ''}" data-tool="${k}" title="${n}" aria-label="${n}">${IC[k]}</button>`).join('') +
    `<div class="tsep"></div><button class="tb${S.magnet ? ' on' : ''}" data-act="magnet" title="Magnet (snap to OHLC)" aria-label="Magnet">${IC.magnet}</button>` +
    `<button class="tb${S.keepTool ? ' on' : ''}" data-act="keep" title="Keep drawing tool active" aria-label="Keep tool">${IC.lock}</button>` +
    `<button class="tb${S.hideDraw ? ' on' : ''}" data-act="hide" title="Hide drawings" aria-label="Hide drawings">${S.hideDraw ? IC.eyeoff : IC.eye}</button>` +
    `<button class="tb" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo">${IC.undo}</button>` +
    `<button class="tb" data-act="clear" title="Remove all drawings" aria-label="Remove all drawings">${IC.trash}</button>`;
}
$('#drawbar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tool) { setTool(b.dataset.tool === tool && tool !== 'cursor' ? 'cursor' : b.dataset.tool); if (isMob() && b.dataset.tool !== 'cursor') toast(TOOLS.find(t => t[0] === b.dataset.tool)[1], 'Chart pe tap ya drag karo', '', 1600); return; }
  const a = b.dataset.act;
  if (a === 'magnet') S.magnet = !S.magnet;
  if (a === 'keep') S.keepTool = !S.keepTool;
  if (a === 'hide') { S.hideDraw = !S.hideDraw; select(null); }
  if (a === 'undo') undo();
  if (a === 'clear') { if (drawings.length) { pushUndo(); drawings = []; saveDrawings(); select(null); toast('Drawings cleared', 'Undo se wapas la sakte ho'); } }
  save(); renderDrawbar(); requestDraw();
});
function setTool(t) { tool = t; temp = null; pending = false; if (t !== 'measure') measure = null; renderDrawbar(); requestDraw(); }
function undo() { const s = undoStack.pop(); if (s == null) return; drawings = JSON.parse(s); saveDrawings(); select(null); }
function renderSelTb() {
  const el = $('#seltb'), d = drawings.find(x => x.id === selId);
  if (!d) { el.classList.remove('show'); return; }
  el.innerHTML = PALETTE.map(c => `<button class="c${d.c === c ? ' on' : ''}" data-c="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('') +
    (['trend', 'ray', 'ext', 'hline', 'hray', 'vline', 'brush'].includes(d.t) ? `<button class="i" data-w title="Line width" aria-label="Line width"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${d.w || 2}"><path d="M4 12h16"/></svg></button>` : '') +
    (d.t === 'long' || d.t === 'short' ? `<button class="i" data-size title="Position size" aria-label="Position size" style="width:auto;padding:0 8px;font-size:12px;font-weight:700">Size</button>` : '') +
    (d.t === 'text' ? `<button class="i" data-edit title="Edit text" aria-label="Edit text">${IC.text}</button>` : '') +
    `<button class="i" data-del title="Delete" aria-label="Delete drawing">${IC.trash}</button>`;
  el.classList.add('show');
}
$('#seltb').addEventListener('click', e => {
  const b = e.target.closest('button'), d = drawings.find(x => x.id === selId); if (!b || !d) return;
  if (b.dataset.size !== undefined) { openRisk({ entry: d.pts[0].p, stop: d.pts[2].p, target: d.pts[1].p }); return; }
  pushUndo();
  if (b.dataset.c) d.c = b.dataset.c;
  if (b.dataset.w !== undefined) d.w = (d.w || 2) % 4 + 1;
  if (b.dataset.edit !== undefined) askText('Edit text', d.text, t => { if (t) { d.text = t; saveDrawings(); requestDraw(); } });
  if (b.dataset.del !== undefined) { drawings = drawings.filter(x => x !== d); selId = null; }
  saveDrawings(); renderSelTb(); requestDraw();
});

/* ---------- header ---------- */
function renderSyms() {
  $('#syms').innerHTML = Object.entries(SYMS).map(([k, s]) => {
    const t = tick[k], px = t.c ?? (k === S.sym ? bars[bars.length - 1]?.close : null), ch = t.c && t.o ? (t.c / t.o - 1) * 100 : null;
    return `<button class="sym${S.sym === k ? ' on' : ''}" data-sym="${k}"><span class="n">${s.name.split('/')[0]}<span class="lb"> ${s.label}</span></span><span class="px num ${t.dirFlash > 0 ? 'up' : t.dirFlash < 0 ? 'dn' : ''}">${px ? fmt(px, s.dp) : '—'}</span><span></span><span class="ch num ${ch >= 0 ? 'up' : 'dn'}">${ch == null ? '' : (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%'}</span></button>`;
  }).join('');
}
$('#syms').addEventListener('click', e => { const b = e.target.closest('[data-sym]'); if (!b || b.dataset.sym === S.sym) return; S.sym = b.dataset.sym; save(); renderSyms(); lastPx = null; dayLv = null; load(); });
function renderTfs() { $('#tfs').innerHTML = TFS.map(([k]) => `<button class="tf${S.tf === k ? ' on' : ''}" data-tf="${k}">${k}</button>`).join(''); }
$('#tfs').addEventListener('click', e => { const b = e.target.closest('[data-tf]'); if (!b || b.dataset.tf === S.tf) return; S.tf = b.dataset.tf; save(); renderTfs(); load(); });
const CTYPES = [['candle', 'Candles'], ['hollow', 'Hollow'], ['ha', 'Heikin Ashi'], ['bar', 'Bars'], ['line', 'Line'], ['area', 'Area']];
function renderHbtns() {
  $('#hbtns').innerHTML = `<button class="hb" data-h="ctype" title="Chart type">${IC.candle}<span class="t">${CTYPES.find(c => c[0] === S.ctype)[1]}</span></button>` +
    `<button class="hb" data-h="ind">${IC.ind}<span class="t">Indicators</span></button><button class="hb${S.smc.on ? ' on' : ''}" data-h="smc">${IC.smc}<span class="t">SMC</span></button>` +
    `<button class="hb" data-h="alerts" title="Alerts">${IC.alert}<span class="t">Alerts</span></button><button class="hb" data-h="news" title="News calendar">${IC.news}<span class="t">News</span></button>${ADMIN ? `<button class="hb" data-h="lab" title="Strategy lab">${IC.lab}<span class="t">Lab</span></button>` : ''}<button class="hb${S.cleanBackup ? ' on' : ''}" data-h="clean" title="Clean chart">${IC.clean}<span class="t">Clean</span></button>` +
    `<button class="hb" data-h="full" title="Fullscreen" aria-label="Fullscreen">${IC.full}</button><button class="hb" data-h="more" title="Tools">${IC.more}<span class="t">Tools</span></button><button class="hb${S.side ? ' on' : ''}" data-h="side" title="${ADMIN ? 'Signals' : 'Analysis'} panel" aria-label="${ADMIN ? 'Signals' : 'Analysis'} panel">${IC.side}</button>`;
  $('#bnav').innerHTML = [['draw', 'Draw', IC.draw], ['ind', 'Indicators', IC.ind], ['smc', 'SMC', IC.smc], ['alerts', 'Alerts', IC.alert], ['sig', ADMIN ? 'Signals' : 'Analysis', IC.sig], ['more', 'More', IC.more]]
    .map(([k, n, ic]) => `<button data-h="${k}" class="${(k === 'draw' && $('#drawbar').classList.contains('show')) || (k === 'smc' && S.smc.on) ? 'on' : ''}">${ic}${n}</button>`).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-h]'); if (!b) return;
  const h = b.dataset.h;
  if (h === 'ind') openInd();
  else if (h === 'smc') openSmc();
  else if (h === 'ctype') openCtype();
  else if (h === 'news') openNews();
  else if (h === 'lab') openLab();
  else if (h === 'clean') toggleClean();
  else if (h === 'full') { const d = document; if (!d.fullscreenElement) d.documentElement.requestFullscreen?.().catch(() => { }); else d.exitFullscreen?.(); }
  else if (h === 'side') { S.side = !S.side; save(); $('#main').classList.toggle('noside', !S.side); }
  else if (h === 'draw') { $('#drawbar').classList.toggle('show'); if (!$('#drawbar').classList.contains('show')) setTool('cursor'); }
  else if (h === 'sig') { $('#side').classList.add('open'); $('#scrim').classList.add('show'); }
  else if (h === 'more') openMore();
  else if (h === 'alerts') openAlerts();
  renderHbtns();
});
function toggleClean() {
  if (S.cleanBackup) {
    const b = S.cleanBackup; S.inds.forEach(it => { if (b.inds[it.id] != null) it.on = b.inds[it.id]; });
    S.smc.on = b.smc; S.lv = b.lv; S.sig.on = b.sig; S.vol = b.vol; S.vp = !!b.vp; S.cleanBackup = null; toast('Chart restored', 'Sab indicators wapas on');
  } else {
    S.cleanBackup = { inds: Object.fromEntries(S.inds.map(i => [i.id, i.on])), smc: S.smc.on, lv: { ...S.lv }, sig: S.sig.on, vol: S.vol, vp: S.vp };
    S.inds.forEach(i => { i.on = false; }); S.smc.on = false; S.lv = { sr: false, day: false, asia: false }; S.sig.on = false; S.vol = false; S.vp = false;
    toast('Clean chart', 'Ab Indicators se jo chahiye add karo (e.g. EMA 5). Clean dobara dabao to restore.');
  }
  save(); applyAll();
}
function applyAll() { volS.applyOptions({ visible: S.vol }); buildInds(); runAll(false); renderHbtns(); requestDraw(); }

/* ---------- status / legend ---------- */
function setStatus(k, t) { const d = $('#dot'); d.className = 'dot' + (k === 'live' ? ' live' : k === 'err' ? ' err' : ''); $('#stxt').textContent = t; }
const showLoader = on => $('#loader').classList.toggle('hide', !on);
let hoverIdx = null;
chart.subscribeCrosshairMove(p => { hoverIdx = p && p.logical != null && p.point ? Math.round(p.logical) : null; if (hoverIdx != null && (hoverIdx < 0 || hoverIdx >= bars.length)) hoverIdx = null; renderLegend(hoverIdx); });
function indName(it) { const def = CX.IND[it.t], ps = Object.values(it.p); return def.n + (ps.length ? ' ' + ps.join(' ') : ''); }
function lgItem(it, i) {
  const def = CX.IND[it.t], vals = it._out ? it._out.map((a, li) => `<span class="v" style="color:${it.c[li] || def.dc[li]}">${a[i] == null ? '—' : def.pane ? a[i].toFixed(2) : fmt(a[i])}</span>`).join(' ') : '';
  return `<div class="lgi${it.on ? '' : ' off'}" data-id="${it.id}"><span class="sw" style="background:${it.c[0] || def.dc[0]}"></span><span class="lgtap" data-lg="tap">${esc(indName(it))}</span> ${it.on ? vals : ''}<span class="act"><button data-lg="eye" aria-label="Toggle">${it.on ? IC.eye : IC.eyeoff}</button><button data-lg="gear" aria-label="Settings">${IC.gear}</button><button data-lg="del" aria-label="Remove">${IC.x}</button></span></div>`;
}
function renderLegend(idx) {
  if (!bars.length) return;
  const i = idx ?? bars.length - 1, b = bars[i], pb = bars[i - 1], ch = pb ? (b.close / pb.close - 1) * 100 : 0, cls = b.close >= b.open ? 'up' : 'dn';
  const head = `<div class="lg-h"><b>${SYMS[S.sym].name}</b><span>${S.tf}</span><span class="src">${EX[src.ex].tag} · ${src.sym}</span><span class="ohlc num">O<i class="${cls}">${fmt(b.open)}</i>H<i class="${cls}">${fmt(b.high)}</i>L<i class="${cls}">${fmt(b.low)}</i>C<i class="${cls}">${fmt(b.close)}</i><i class="${ch >= 0 ? 'up' : 'dn'}">${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%</i></span></div>`;
  $('#legend').innerHTML = head + S.inds.filter(it => !CX.IND[it.t].pane).map(it => lgItem(it, i)).join('');
  let pi = 1; const pl = [];
  for (const it of S.inds) { if (!CX.IND[it.t].pane || !it.on) continue; pl.push(`<div class="plg" data-pane="${pi++}">${lgItem(it, i)}</div>`); }
  $('#plegs').innerHTML = pl.join('');
  placePaneLegends();
}
function placePaneLegends() {
  const ps = chart.panes(); let top = 0; const tops = ps.map(p => { const t = top; top += p.getHeight() + 1; return t; });
  document.querySelectorAll('.plg').forEach(el => { const t = tops[+el.dataset.pane]; if (t != null) el.style.top = (t + 4) + 'px'; else el.style.display = 'none'; });
}
wrap.addEventListener('click', e => {
  const b = e.target.closest('[data-lg]'); if (!b) return;
  const row = b.closest('.lgi'), it = S.inds.find(x => x.id === +row.dataset.id); if (!it) return;
  const a = b.dataset.lg;
  if (a === 'tap') { row.classList.toggle('tap'); return; }
  if (a === 'eye') { it.on = !it.on; save(); buildInds(); }
  if (a === 'del') { S.inds = S.inds.filter(x => x !== it); save(); buildInds(); }
  if (a === 'gear') openInd();
});
setInterval(() => {
  if (!bars.length) return;
  const f = tfs(), now = Date.now() / 1000 + TZ, end = bars[bars.length - 1].time + f, left = Math.max(0, Math.floor(end - now));
  const h = Math.floor(left / 3600), m = Math.floor(left % 3600 / 60), s = left % 60;
  $('#cd').textContent = `Bar closes in ${h ? h + ':' : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}, 1000);
$('#gotoRT').addEventListener('click', () => ts.scrollToRealTime());
ts.subscribeVisibleLogicalRangeChange(r => { requestDraw(); if (r && r.from < 20) loadMore(); });
new ResizeObserver(() => requestDraw()).observe(wrap);
chart.subscribeClick(() => requestDraw());

/* ---------- side panel ---------- */
function renderMarket() {
  const t = tick[S.sym], el = $('#mk'); if (!el) return;
  const ch = t.c && t.o ? (t.c / t.o - 1) * 100 : null;
  el.innerHTML = `<h3><span>${SYMS[S.sym].name} · ${SYMS[S.sym].label}</span><span>${src ? EX[src.ex].tag : ''}</span></h3><div class="mk-px num ${t.dirFlash > 0 ? 'up' : t.dirFlash < 0 ? 'dn' : ''}">${fmt(t.c ?? bars[bars.length - 1]?.close)}</div>
  <div class="mk-row"><span>24h change</span><b class="num ${ch >= 0 ? 'up' : 'dn'}">${ch == null ? '—' : (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%'}</b></div>
  <div class="mk-row"><span>24h high / low</span><b class="num">${fmt(t.h)} / ${fmt(t.l)}</b></div>`;
}
function liveR(a) { const px = bars[bars.length - 1].close; return (px - a.entry) * a.dir / a.risk; }
function updateLive() { document.querySelectorAll('[data-live]').forEach(el => { const s = eng.sigs[+el.dataset.live]; if (!s) return; const r = liveR(s); el.textContent = `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`; el.className = 'num ' + (r >= 0 ? 'up' : 'dn'); }); const el = $('#liveR'); if (el && eng.active) { const r = liveR(eng.active); el.textContent = `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`; el.className = 'num ' + (r >= 0 ? 'up' : 'dn'); } }
function ago(i) { const s = Math.max(0, (bars.length - 1 - i)) * tfs(); return s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${(s / 3600).toFixed(1)}h ago` : `${(s / 86400).toFixed(1)}d ago`; }
function renderSide() {
  const a = eng.active, last = eng.sigs[eng.sigs.length - 1], st = eng.stats;
  const show = a || last;
  let sigCard;
  if (!S.sig.on) sigCard = `<div class="empty">Auto signals off hai. Neeche toggle karo.</div>`;
  else if (!show) sigCard = `<div class="empty">Abhi koi setup nahi bana. Engine har candle close pe check karta hai.</div>`;
  else {
    const s = show, L = s.dir > 0;
    sigCard = `<div style="display:flex;justify-content:space-between;align-items:center"><span><span class="sig-dir ${L ? 'long' : 'short'}">${L ? '▲ BUY' : '▼ SELL'}</span> <span class="grade g${s.grade.replace('+', 'p')}">${s.grade}</span></span><span class="note">${a ? 'Active · ' : 'Closed · '}${ago(s.idx)}</span></div>
    <div class="kv num"><span>Entry</span><b>${fmt(s.entry)}</b><span>Stop loss</span><b class="dn">${fmt(s.hit1 ? s.entry : s.sl)}${s.hit1 ? ' (BE)' : ''}</b><span>TP1 · ${S.sig.rr1}R</span><b class="up">${fmt(s.tp1)}</b><span>TP2 · ${S.sig.rr2}R</span><b class="up">${fmt(s.tp2)}</b><span>Risk</span><b>${fmt(s.risk)} pts</b>
    <span>${a ? 'Live P&L' : 'Result'}</span><b id="${a ? 'liveR' : ''}" class="${a ? '' : (s.R > 0 ? 'up' : s.R < 0 ? 'dn' : '')}">${a ? '' : `${s.exit} ${s.R >= 0 ? '+' : ''}${s.R.toFixed(2)}R`}</b></div>
    <ul class="reasons">${s.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`;
  }
  const pf = st ? (st.pf === Infinity ? '∞' : st.pf.toFixed(2)) : '—';
  const lv = [...levels.map(l => ({ k: l.k, p: l.p, n: `${l.n} touches` }))];
  if (dayLv && S.lv.day) [['PDH', dayLv.pdh], ['PDL', dayLv.pdl], ['PWH', dayLv.pwh], ['PWL', dayLv.pwl], ['Day open', dayLv.dop]].forEach(([k, p]) => p && lv.push({ k, p, n: '' }));
  const px = bars[bars.length - 1]?.close || 1;
  lv.sort((x, y) => y.p - x.p);
  if (!ADMIN) { renderSideUser(lv, px); return; }
  const best = bestOn();
  if (best && S.sig.on) sigCard = !bestTr[S.sym] ? '<div class="empty">Signals load ho rahe hain…</div>' : [...(eng.opens.length ? [...eng.opens].reverse() : last ? [last] : [])].map(s => `<div style="margin-bottom:12px"><div style="display:flex;justify-content:space-between;align-items:center"><span class="sig-dir ${s.dir > 0 ? 'long' : 'short'}">${s.dir > 0 ? '▲ BUY' : '▼ SELL'}</span><span class="note">${s.exit ? 'Khatam' : 'Khula'} · ${ago(s.idx)}</span></div>
    <div class="note">${esc(CX.SETUPS[s.setup].n)}</div><div class="sub" style="margin:8px 0 4px">Kyun liya</div><ul class="reasons">${s.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
    <div class="kv num"><span>Entry</span><b>${fmt(s.entry)}</b><span>Stop loss</span><b class="dn">${fmt(s.sl)}</b><span>Target</span><b class="up">${fmt(s.tp2)}</b>${s.exit ? `<span>Result</span><b class="${s.R > 0 ? 'up' : 'dn'}">${s.exit === 'TP' ? '✅ TP hit' : '❌ SL hit'} ${s.R >= 0 ? '+' : ''}${s.R.toFixed(2)}R</b>` : `<span>Live P&L</span><b data-live="${eng.sigs.indexOf(s)}"></b>`}</div></div>`).join('') || '<div class="empty">Abhi koi final signal nahi. Aate hi yahan aur notification mein dikhega.</div>';
  $('#side').innerHTML = `<div class="card" id="mk"></div><div class="card" id="ana"></div>
  <div class="card"><h3><span>${best ? 'Final signals' : 'Auto signal · ' + S.tf}</span><span class="tg${S.sig.on ? ' on' : ''}" data-s="sig" role="switch" aria-checked="${S.sig.on}" tabindex="0"></span></h3>${sigCard}</div>
  <div class="card"><h3><span>${best ? 'Live paper record (cost ke baad)' : 'Backtest · loaded chart (after cost)'}</span><span>${best ? SYMS[S.sym].label : bars.length + ' bars'}</span></h3><div class="stats num">
   <div class="stat"><span>Trades</span><b>${st ? st.n : '—'}</b></div><div class="stat"><span>Win rate</span><b class="${st && st.win >= .5 ? 'up' : ''}">${st && st.n ? (st.win * 100).toFixed(0) + '%' : '—'}</b></div>
   <div class="stat"><span>Net result</span><b class="${st && st.net >= 0 ? 'up' : 'dn'}">${st && st.n ? (st.net >= 0 ? '+' : '') + st.net.toFixed(1) + 'R' : '—'}</b></div><div class="stat"><span>Profit factor</span><b>${st && st.n ? pf : '—'}</b></div>
   <div class="stat"><span>${best ? 'TP / SL' : 'Full TP2 / BE / SL'}</span><b>${!st ? '—' : best ? eng.sigs.filter(s => s.exit === 'TP').length + ' / ' + st.sl : st.tp2 + ' / ' + st.be + ' / ' + st.sl}</b></div><div class="stat"><span>Max drawdown</span><b class="dn">${st && st.n ? '-' + st.dd.toFixed(1) + 'R' : '—'}</b></div></div>
   <p class="note" style="margin:8px 0">${best ? 'Ye sirf asli candles ka record hai, 25-26 Dec 2026 se. Har setup ke 50 trades hone tak faisla mat karo.' : `Sirf ${bars.length} candles = chhota sample, aur ye number har din badalta hai. TP1 pe aadha book + SL entry pe, isliye TP1→BE bhi "win" ginta hai. Asli sach lambi history aur live record mein hai:`}</p>
   <button class="btn" data-tool2="lab" style="width:100%">Strategy Lab · lambi history + live record</button></div>
  <div class="card"><h3><span>Signal settings</span></h3>
   <div class="sw-row"><span>Sirf final signals<small>Band karo to purane A+ / B signals dikhenge</small></span><span class="tg${best ? ' on' : ''}" data-s="best" role="switch" tabindex="0"></span></div>
   <div${best ? ' hidden' : ''}>
   <div class="sub" style="margin:0 0 6px">Sensitivity</div><div class="seg">${[[2, 'Aggressive'], [3, 'Balanced'], [4, 'Strict']].map(([v, n]) => `<button data-sens="${v}" class="${S.sig.sens === v ? 'on' : ''}">${n}</button>`).join('')}</div>
   <div class="sw-row" style="margin-top:6px"><span>TP1 / TP2 (R)</span><span style="display:flex;gap:6px"><input type="number" step="0.5" min="0.5" id="rr1" value="${S.sig.rr1}"><input type="number" step="0.5" min="1" id="rr2" value="${S.sig.rr2}"></span></div></div>
   <div class="sw-row"><span>Sound</span><span class="tg${S.sig.sound ? ' on' : ''}" data-s="sound" role="switch" tabindex="0"></span></div>
   <div class="sw-row"><span>Phone notifications<small>Signal ya alert aaye to notify</small></span><span class="tg${S.sig.notify ? ' on' : ''}" data-s="notify" role="switch" tabindex="0"></span></div></div>
  <div class="card"><h3><span>Key levels</span><span class="tg${S.lv.sr ? ' on' : ''}" data-s="sr" role="switch" tabindex="0"></span></h3>${lv.length ? lv.map(l => `<div class="lvl num"><span><b style="color:${l.k[0] === 'R' ? 'var(--bear)' : l.k[0] === 'S' ? 'var(--bull)' : 'var(--blue)'}">${l.k}</b> <em>${l.n}</em></span><span>${fmt(l.p)} <em>${((l.p / px - 1) * 100).toFixed(2)}%</em></span></div>`).join('') : '<div class="empty">Levels off</div>'}</div>
  <div class="card"><h3><span>Recent signals</span></h3><div class="hist num">${eng.sigs.slice(-12).reverse().map(s => `<div><span class="tag ${s.dir > 0 ? 'l' : 's'}">${s.dir > 0 ? 'BUY' : 'SELL'}</span><span>${fmt(s.entry)} <span class="note">${ago(s.idx)}</span></span><b class="${s.R > 0 ? 'up' : s.R < 0 ? 'dn' : ''}">${s.exitIdx == null ? 'Open' : (s.R >= 0 ? '+' : '') + s.R.toFixed(2) + 'R'}</b></div>`).join('') || '<span class="empty">None yet</span>'}</div></div>
  <p class="note">Signals algorithm se bante hain (trend + SMC + momentum). Ye financial advice nahi hai — apna risk khud manage karo.</p>`;
  renderMarket(); updateLive(); renderAnalysis();
}
function renderSideUser(lv, px) {
  const a = eng.active, last = eng.sigs[eng.sigs.length - 1], s = a || last, st = eng.stats, done = eng.sigs.filter(x => x.exitIdx != null);
  const ft = done.length ? done.filter(x => x.hit1 || x.R > 0).length / done.length : null;
  let card;
  if (!S.sig.on) card = '<div class="empty">Setup scanner off hai. Upar toggle karo.</div>';
  else if (!s) card = '<div class="empty">Abhi koi confluence setup nahi bana. Scanner har candle close pe check karta hai.</div>';
  else { const L = s.dir > 0, mx = 6; card = `<div style="display:flex;justify-content:space-between;align-items:center"><span class="sig-dir ${L ? 'long' : 'short'}">${L ? '▲ Bullish' : '▼ Bearish'} confluence</span><span class="note">${ago(s.idx)}</span></div>
    <div class="conf">${Array.from({ length: mx }, (_, k) => `<i class="${k < s.score ? 'on ' + (L ? 'l' : 's') : ''}"></i>`).join('')}<b>${s.score}/${mx}</b></div>
    <div class="kv num"><span>Formed at</span><b>${fmt(s.entry)}</b><span>Structure invalidation</span><b>${fmt(s.sl0 ?? s.sl)}</b><span>Volatility (ATR)</span><b>${fmt(s.risk / 1.2)}</b></div>
    <div class="sub" style="margin:8px 0 4px">Kya match hua</div><ul class="reasons">${s.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`; }
  $('#side').innerHTML = `<div class="card" id="mk"></div><div class="card" id="ana"></div>
  <div class="card"><h3><span>Confluence scanner · ${S.tf}</span><span class="tg${S.sig.on ? ' on' : ''}" data-s="sig" role="switch" aria-checked="${S.sig.on}" tabindex="0"></span></h3>${card}
   <div class="sub" style="margin:10px 0 6px">Scanner sensitivity</div><div class="seg">${[[2, 'More setups'], [3, 'Balanced'], [4, 'Only strong']].map(([v, n]) => `<button data-sens="${v}" class="${S.sig.sens === v ? 'on' : ''}">${n}</button>`).join('')}</div></div>
  <div class="card"><h3><span>Setup history · this chart</span><span>${bars.length} bars</span></h3><div class="stats num">
   <div class="stat"><span>Setups formed</span><b>${eng.sigs.length}</b></div><div class="stat"><span>Follow-through</span><b>${ft == null ? '—' : (ft * 100).toFixed(0) + '%'}</b></div></div>
   <p class="note" style="margin:8px 0 0">Follow-through = setup ke baad price ne invalidation todne se pehle ${S.sig.rr1}× ATR move kiya. Ye pichla data hai, future ki guarantee nahi.</p></div>
  <div class="card"><h3><span>Key levels</span><span class="tg${S.lv.sr ? ' on' : ''}" data-s="sr" role="switch" tabindex="0"></span></h3>${lv.length ? lv.map(l => `<div class="lvl num"><span><b style="color:${l.k[0] === 'R' ? 'var(--bear)' : l.k[0] === 'S' ? 'var(--bull)' : 'var(--blue)'}">${l.k}</b> <em>${l.n}</em></span><span>${fmt(l.p)} <em>${((l.p / px - 1) * 100).toFixed(2)}%</em></span></div>`).join('') : '<div class="empty">Levels off</div>'}</div>
  <div class="card"><h3><span>Recent setups</span></h3><div class="hist num">${eng.sigs.slice(-12).reverse().map(x => `<div><span class="tag ${x.dir > 0 ? 'l' : 's'}">${x.dir > 0 ? 'Bull' : 'Bear'} ${x.score}</span><span>${fmt(x.entry)} <span class="note">${ago(x.idx)}</span></span><b class="${x.exitIdx == null ? '' : x.hit1 || x.R > 0 ? 'up' : 'dn'}">${x.exitIdx == null ? 'Live' : x.hit1 || x.R > 0 ? 'Followed' : 'Failed'}</b></div>`).join('') || '<span class="empty">None yet</span>'}</div></div>
  <div class="card"><h3><span>Tools</span></h3><div class="grid-add"><button class="chip gold" data-tool2="risk">Position size</button><button class="chip gold" data-tool2="journal">Trade journal</button><button class="chip gold" data-tool2="news">News calendar</button></div></div>
  <p class="note">ChartX ek analysis tool hai — trade ka faisla aapka hai. Ye financial advice nahi hai.</p>`;
  renderMarket(); renderAnalysis();
}
$('#side').addEventListener('click', e => { const t = e.target.closest('[data-tool2]'); if (t) { closeSheets(); const k = t.dataset.tool2; k === 'risk' ? openRisk() : k === 'lab' ? openLab() : k === 'news' ? openNews() : openJournal(); } });
$('#side').addEventListener('click', e => {
  const t = e.target.closest('[data-s]'), sn = e.target.closest('[data-sens]');
  if (sn) { S.sig.sens = +sn.dataset.sens; save(); runAll(false); requestDraw(); return; }
  if (!t) return;
  const k = t.dataset.s;
  if (k === 'sig') { S.sig.on = !S.sig.on; S.cleanBackup = null; }
  if (k === 'best') { S.sig.best = !S.sig.best; syncBg(); refreshBest(); }
  if (k === 'sound') { S.sig.sound = !S.sig.sound; unlockAudio(); if (S.sig.sound) setTimeout(() => play('signal', true), 150); }
  if (k === 'sr') { S.lv.sr = !S.lv.sr; }
  if (k === 'notify') {
    if (!S.sig.notify && LN) LN.requestPermissions().then(p => { S.sig.notify = p.display === 'granted'; if (!S.sig.notify) toast('Notifications blocked', 'Phone settings me ChartX ko allow karo'); save(); renderSide(); });
    else if (!S.sig.notify && 'Notification' in window) Notification.requestPermission().then(p => { S.sig.notify = p === 'granted'; if (!S.sig.notify) toast('Notifications blocked', 'Browser settings me allow karo'); save(); renderSide(); });
    else S.sig.notify = false;
  }
  save(); runAll(false); renderHbtns(); requestDraw();
});
$('#side').addEventListener('change', e => { if (e.target.id === 'rr1' || e.target.id === 'rr2') { S.sig[e.target.id] = Math.max(0.5, +e.target.value || 1); save(); runAll(false); requestDraw(); } });

/* ---------- sheets ---------- */
function openSheet(title, html, bind) { $('#shT').textContent = title; const ob = $('#shB'), nb = ob.cloneNode(false); ob.replaceWith(nb); nb.innerHTML = html; $('#sheet').classList.add('show'); $('#scrim').classList.add('show'); bind && bind($('#shB')); }
/* Android back button: close whatever is open first; return false when nothing is (the app then goes to background, it is not killed) */
window.cxBack = function () {
  if ($('#sheet').classList.contains('show') || $('#side').classList.contains('open')) { closeSheets(); return true; }
  if (tool !== 'cursor' || temp || selId != null) { setTool('cursor'); select(null); requestDraw(); return true; }
  if ($('#drawbar').classList.contains('show')) { $('#drawbar').classList.remove('show'); renderHbtns(); return true; }
  if (document.fullscreenElement) { document.exitFullscreen?.(); return true; }
  return false;
};
function closeSheets() { $('#sheet').classList.remove('show'); $('#side').classList.remove('open'); $('#scrim').classList.remove('show'); }
$('#shX').onclick = closeSheets; $('#scrim').onclick = closeSheets;
function openInd() {
  const presets = [['EMA 5', [['ema', 5, '#f3ba2f']]], ['EMA 9 / 21', [['ema', 9, '#4ea1ff'], ['ema', 21, '#f3ba2f']]], ['EMA 50 / 200', [['ema', 50, '#4ea1ff'], ['ema', 200, '#c77dff']]], ['EMA 20 / 50 / 100', [['ema', 20, '#f3ba2f'], ['ema', 50, '#4ea1ff'], ['ema', 100, '#16c784']]]];
  const html = `<div class="sub">Quick add</div><div class="grid-add">${presets.map((p, i) => `<button class="chip gold" data-pre="${i}">${p[0]}</button>`).join('')}</div>
   <div class="sub">All indicators</div><div class="grid-add">${Object.entries(CX.IND).map(([k, d]) => `<button class="chip" data-add="${k}">${d.n}</button>`).join('')}</div>
   <div class="sub">On chart (${S.inds.length})</div><div id="ilist" style="display:grid;gap:8px"></div>`;
  openSheet('Indicators', html, el => {
    const list = () => {
      el.querySelector('#ilist').innerHTML = S.inds.map(it => { const def = CX.IND[it.t]; return `<div class="irow" data-id="${it.id}"><div class="t"><span>${def.n}</span><span style="display:flex;gap:6px;align-items:center"><span class="tg${it.on ? ' on' : ''}" data-i="on" role="switch" tabindex="0"></span><button class="del" data-i="del" aria-label="Remove">${IC.trash}</button></span></div>
      <div class="ps">${Object.entries(it.p).map(([k, v]) => `<label>${k}<input type="number" step="${k === 'mult' ? 0.1 : 1}" data-p="${k}" value="${v}"></label>`).join('')}${def.lines.map((n, li) => def.hist === li ? '' : `<label>${n}<input type="color" data-c="${li}" value="${it.c[li] || def.dc[li]}"></label>`).join('')}</div></div>`; }).join('') || '<div class="empty">Chart clean hai. Upar se add karo.</div>';
    };
    list();
    const add = (t, len, color) => { const def = CX.IND[t], p = { ...def.p }; if (len) p.len = len; S.inds.push({ id: S.nextId++, t, p, c: color ? [color] : [...def.dc], on: true }); save(); buildInds(); list(); };
    el.addEventListener('click', e => {
      const b = e.target.closest('button,[data-i]'); if (!b) return;
      if (b.dataset.pre) { presets[+b.dataset.pre][1].forEach(([t, l, c]) => add(t, l, c)); toast('Added', presets[+b.dataset.pre][0]); return; }
      if (b.dataset.add) { add(b.dataset.add); return; }
      const row = b.closest('.irow'); if (!row) return; const it = S.inds.find(x => x.id === +row.dataset.id);
      if (b.dataset.i === 'on') it.on = !it.on; if (b.dataset.i === 'del') S.inds = S.inds.filter(x => x !== it);
      save(); buildInds(); list();
    });
    let deb = 0;
    el.addEventListener('input', e => {
      const row = e.target.closest('.irow'); if (!row) return; const it = S.inds.find(x => x.id === +row.dataset.id);
      if (e.target.dataset.p) { const v = +e.target.value; if (!(v > 0)) return; it.p[e.target.dataset.p] = e.target.dataset.p === 'mult' ? v : Math.round(v); }
      if (e.target.dataset.c) it.c[+e.target.dataset.c] = e.target.value;
      clearTimeout(deb); deb = setTimeout(() => { save(); buildInds(); }, 250);
    });
  });
}
function openSmc() {
  const rows = [['on', 'Smart Money Concepts', 'Master switch'], ['struct', 'Market structure', 'BOS / CHoCH breaks'], ['swings', 'Swing labels', 'HH · HL · LH · LL'], ['ob', 'Order blocks', 'Active bull / bear OBs'], ['fvg', 'Fair value gaps', 'Unfilled imbalances'], ['liq', 'Liquidity', 'Equal highs / lows and sweeps'], ['pd', 'Premium / discount', 'Zones of the current range'], ['sess', 'Sessions', 'Asia · London · New York high / low (intraday)']];
  const html = rows.map(([k, n, s]) => `<div class="sw-row"><span>${n}<small>${s}</small></span><span class="tg${S.smc[k] ? ' on' : ''}" data-k="${k}" role="switch" tabindex="0"></span></div>`).join('') +
    `<div class="sw-row"><span>Swing length<small>Bade number = bade swings</small></span><input type="number" min="2" max="30" id="slen" value="${S.smc.len}"></div>
    <div class="sub">Auto levels</div>
    <div class="sw-row"><span>Support / resistance zones<small>Pivot clusters se auto draw</small></span><span class="tg${S.lv.sr ? ' on' : ''}" data-l="sr" role="switch" tabindex="0"></span></div>
    <div class="sw-row"><span>Daily / weekly levels<small>PDH · PDL · PWH · PWL · Day open</small></span><span class="tg${S.lv.day ? ' on' : ''}" data-l="day" role="switch" tabindex="0"></span></div>
    <div class="sw-row"><span>Asia high / low<small>Liquidity pools (intraday)</small></span><span class="tg${S.lv.asia ? ' on' : ''}" data-l="asia" role="switch" tabindex="0"></span></div>
    <div class="sw-row"><span>Volume profile<small>Visible range · POC · value area</small></span><span class="tg${S.vp ? ' on' : ''}" data-l="vp" role="switch" tabindex="0"></span></div>`;
  openSheet('SMC & levels', html, el => {
    el.addEventListener('click', e => {
      const t = e.target.closest('.tg'); if (!t) return;
      if (t.dataset.k) S.smc[t.dataset.k] = !S.smc[t.dataset.k]; else if (t.dataset.l === 'vp') S.vp = !S.vp; else S.lv[t.dataset.l] = !S.lv[t.dataset.l];
      t.classList.toggle('on'); S.cleanBackup = null; save(); runAll(false); renderHbtns(); requestDraw();
    });
    el.querySelector('#slen').addEventListener('change', e => { S.smc.len = Math.max(2, Math.min(30, Math.round(+e.target.value) || 5)); save(); runAll(false); requestDraw(); });
  });
}
function openCtype() {
  openSheet('Chart type', `<div class="grid-add">${CTYPES.map(([k, n]) => `<button class="chip${S.ctype === k ? ' gold' : ''}" data-ct="${k}">${n}</button>`).join('')}</div>`, el => {
    el.addEventListener('click', e => { const b = e.target.closest('[data-ct]'); if (!b) return; S.ctype = b.dataset.ct; save(); makeMain(); main.setData(mainData()); volS.setData(bars.map(volPt)); buildInds(); runAll(false); renderHbtns(); requestDraw(); closeSheets(); });
  });
}
function openMore() {
  const html = `<div class="sub">Trading tools</div><div class="grid-add">${ADMIN ? '<button class="chip gold" data-m="lab">Strategy lab</button>' : ''}<button class="chip gold" data-m="news">News calendar</button><button class="chip gold" data-m="risk">Position size calculator</button><button class="chip gold" data-m="journal">Trade journal</button></div>
   <div class="sw-row"><span>Volume profile<small>POC · value area</small></span><span class="tg${S.vp ? ' on' : ''}" data-m="vp" role="switch" tabindex="0"></span></div>
   <div class="sub">Chart type</div><div class="grid-add">${CTYPES.map(([k, n]) => `<button class="chip${S.ctype === k ? ' gold' : ''}" data-ct="${k}">${n}</button>`).join('')}</div>
   <div class="sw-row"><span>Clean chart<small>Sab hata do, phir sirf apna indicator lagao</small></span><span class="tg${S.cleanBackup ? ' on' : ''}" data-m="clean" role="switch" tabindex="0"></span></div>
   <div class="sw-row"><span>Volume</span><span class="tg${S.vol ? ' on' : ''}" data-m="vol" role="switch" tabindex="0"></span></div>
   <div class="sw-row"><span>Fullscreen</span><button class="btn ghost" data-m="full">Open</button></div>
   <p class="note">Phone pe app ki tarah use karne ke liye: browser menu → “Add to Home screen” / “Install app”.</p>
   ${window.CX_ROLE_FIXED ? '' : ADMIN ? '<div class="sw-row"><span>Admin mode on<small>Buy / sell signals dikh rahe hain</small></span><button class="btn ghost" data-m="lock">Lock</button></div>' : '<button class="btn ghost" data-m="admin" style="opacity:.5;font-size:12px">Admin</button>'}`;
  openSheet('More', html, el => {
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-ct],[data-m]'); if (!b) return;
      if (b.dataset.ct) { S.ctype = b.dataset.ct; save(); makeMain(); main.setData(mainData()); volS.setData(bars.map(volPt)); buildInds(); runAll(false); requestDraw(); closeSheets(); return; }
      const m = b.dataset.m;
      if (m === 'admin') { openAdmin(); return; }
      if (m === 'lock') { localStorage.removeItem('cx.role'); location.reload(); return; }
      if (m === 'risk') { openRisk(); return; }
      if (m === 'journal') { openJournal(); return; }
      if (m === 'lab') { openLab(); return; }
      if (m === 'news') { openNews(); return; }
      if (m === 'vp') { S.vp = !S.vp; save(); b.classList.toggle('on'); requestDraw(); }
      if (m === 'clean') { toggleClean(); closeSheets(); }
      if (m === 'vol') { S.vol = !S.vol; S.cleanBackup = null; save(); volS.applyOptions({ visible: S.vol }); b.classList.toggle('on'); }
      if (m === 'full') { document.documentElement.requestFullscreen?.().catch(() => { }); closeSheets(); }
    });
  });
}
/* ---------- position size + journal ---------- */
function openRisk(pre) {
  const r = S.risk || (S.risk = { bal: 1000, pct: 1 }), px = bars[bars.length - 1]?.close || 0, A = eng.atr?.[bars.length - 2] || px * 0.003;
  const v = pre || { entry: px, stop: px - 1.5 * A, target: px + 3 * A }, d = dp();
  const html = `<div class="seg">${Object.keys(SYMS).map(k => `<button data-rs="${k}" class="${k === S.sym ? 'on' : ''}">${SYMS[k].label}</button>`).join('')}</div>
   <div class="ps rk"><label>Account balance ($)<input type="number" id="rbal" value="${r.bal}"></label><label>Risk per trade (%)<input type="number" step="0.1" id="rpct" value="${r.pct}"></label>
   <label>Entry<input type="number" step="any" id="ren" value="${v.entry.toFixed(d)}"></label><label>Stop<input type="number" step="any" id="rsl" value="${v.stop.toFixed(d)}"></label><label>Target (optional)<input type="number" step="any" id="rtp" value="${v.target ? v.target.toFixed(d) : ''}"></label></div>
   <div class="card" id="rout" style="margin-top:10px"></div>
   <p class="note">Gold: 1 lot = 100 oz (standard XAUUSD). BTC: size coins mein. Apne broker ka contract size check kar lena.</p>`;
  openSheet('Position size', html, el => {
    let sym = S.sym;
    const calc = () => {
      const q = id => +el.querySelector(id).value, bal = q('#rbal'), pct = q('#rpct'), en = q('#ren'), sl = q('#rsl'), tp = q('#rtp');
      S.risk = { bal, pct }; save();
      const dist = Math.abs(en - sl), riskAmt = bal * pct / 100, o = el.querySelector('#rout');
      if (!(dist > 0) || !(riskAmt > 0)) { o.innerHTML = '<div class="empty">Entry aur stop alag hone chahiye.</div>'; return; }
      const units = riskAmt / dist, rr = tp ? Math.abs(tp - en) / dist : null, isG = sym === 'XAU';
      o.innerHTML = `<div class="kv num"><span>Risk amount</span><b class="dn">$${riskAmt.toFixed(2)}</b><span>Stop distance</span><b>${fmt(dist, SYMS[sym].dp)}</b>
       <span>Position size</span><b class="up">${isG ? (units / 100).toFixed(2) + ' lots' : units.toFixed(4) + ' BTC'}</b><span>${isG ? 'Ounces' : 'Notional'}</span><b>${isG ? units.toFixed(1) + ' oz' : '$' + (units * en).toFixed(0)}</b>
       ${rr != null ? `<span>Reward : risk</span><b class="${rr >= 2 ? 'up' : ''}">${rr.toFixed(2)} R</b><span>Potential reward</span><b class="up">$${(riskAmt * rr).toFixed(2)}</b>` : ''}</div>`;
    };
    el.addEventListener('input', calc);
    el.addEventListener('click', e => { const b = e.target.closest('[data-rs]'); if (!b) return; sym = b.dataset.rs; el.querySelectorAll('[data-rs]').forEach(x => x.classList.toggle('on', x === b)); calc(); });
    calc();
  });
}
let journal = store.get('journal', []);
const SETUPS = ['Sweep → CHoCH', 'EMA 5 continuation', 'OB retest', 'FVG fill', 'Breakout / BOS', 'Range S/R', 'Other'];
function jR(j) { const risk = Math.abs(j.entry - j.sl); return risk ? (j.exit - j.entry) * (j.dir > 0 ? 1 : -1) / risk : 0; }
function openJournal() {
  const px = bars[bars.length - 1]?.close || 0;
  const html = `<div id="jstats"></div>
   <div class="sub">Add trade</div><div class="irow">
    <div class="seg"><button data-jd="1" class="on">Long</button><button data-jd="-1">Short</button></div>
    <div class="seg">${Object.keys(SYMS).map(k => `<button data-js="${k}" class="${k === S.sym ? 'on' : ''}">${SYMS[k].label}</button>`).join('')}</div>
    <div class="ps rk"><label>Entry<input type="number" step="any" id="jen" value="${px.toFixed(dp())}"></label><label>Stop<input type="number" step="any" id="jsl"></label><label>Exit<input type="number" step="any" id="jex"></label>
    <label>Setup<select class="sel" id="jset">${SETUPS.map(x => `<option>${x}</option>`).join('')}</select></label></div>
    <input type="text" id="jnote" maxlength="140" placeholder="Note (kyun liya, kya seekha)">
    <button class="btn" id="jadd">Save trade</button></div>
   <div class="sub">Trades</div><div class="hist num" id="jlist"></div>
   <button class="btn ghost" id="jcsv" style="margin-top:10px">Export CSV</button>`;
  openSheet('Trade journal', html, el => {
    let dir = 1, sym = S.sym;
    const render = () => {
      const n = journal.length, Rs = journal.map(jR), w = Rs.filter(r => r > 0).length, net = Rs.reduce((a, b) => a + b, 0);
      const by = {}; journal.forEach((j, k) => { const o = by[j.setup] || (by[j.setup] = { n: 0, r: 0, w: 0 }); o.n++; o.r += Rs[k]; if (Rs[k] > 0) o.w++; });
      const best = Object.entries(by).sort((a, b) => b[1].r - a[1].r);
      el.querySelector('#jstats').innerHTML = `<div class="stats num"><div class="stat"><span>Trades</span><b>${n}</b></div><div class="stat"><span>Win rate</span><b>${n ? (w / n * 100).toFixed(0) + '%' : '—'}</b></div>
        <div class="stat"><span>Net</span><b class="${net >= 0 ? 'up' : 'dn'}">${n ? (net >= 0 ? '+' : '') + net.toFixed(2) + 'R' : '—'}</b></div><div class="stat"><span>Avg / trade</span><b>${n ? (net / n).toFixed(2) + 'R' : '—'}</b></div></div>
        ${best.length ? `<div class="sub">By setup</div><div class="hist num">${best.map(([k, o]) => `<div><span>${esc(k)}</span><span class="note">${o.n} trades · ${(o.w / o.n * 100).toFixed(0)}% win</span><b class="${o.r >= 0 ? 'up' : 'dn'}">${o.r >= 0 ? '+' : ''}${o.r.toFixed(2)}R</b></div>`).join('')}</div>` : ''}`;
      el.querySelector('#jlist').innerHTML = journal.slice().reverse().map(j => { const r = jR(j); return `<div data-jid="${j.id}"><span class="tag ${j.dir > 0 ? 'l' : 's'}">${SYMS[j.sym].label} ${j.dir > 0 ? 'L' : 'S'}</span><span>${esc(j.setup)}<br><span class="note">${new Date(j.t).toLocaleDateString([], { day: '2-digit', month: 'short' })} · ${fmt(j.entry, SYMS[j.sym].dp)} → ${fmt(j.exit, SYMS[j.sym].dp)}${j.note ? ' · ' + esc(j.note) : ''}</span></span><span style="display:flex;gap:6px;align-items:center"><b class="${r >= 0 ? 'up' : 'dn'}">${r >= 0 ? '+' : ''}${r.toFixed(2)}R</b><button class="del" data-jdel aria-label="Delete trade">${IC.trash}</button></span></div>`; }).join('') || '<span class="empty">Abhi koi trade nahi. Upar se add karo.</span>';
    };
    render();
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.jd) { dir = +b.dataset.jd; el.querySelectorAll('[data-jd]').forEach(x => x.classList.toggle('on', x === b)); }
      if (b.dataset.js) { sym = b.dataset.js; el.querySelectorAll('[data-js]').forEach(x => x.classList.toggle('on', x === b)); }
      if (b.id === 'jadd') {
        const q = id => +el.querySelector(id).value, j = { id: uid(), t: Date.now(), sym, dir, entry: q('#jen'), sl: q('#jsl'), exit: q('#jex'), setup: el.querySelector('#jset').value, note: el.querySelector('#jnote').value.trim() };
        if (!(j.entry > 0 && j.sl > 0 && j.exit > 0) || j.entry === j.sl) { toast('Entry, stop aur exit teeno bharo', ''); return; }
        journal.push(j); store.set('journal', journal); el.querySelector('#jnote').value = ''; el.querySelector('#jex').value = ''; render(); toast('Trade saved', `${j.setup} · ${jR(j).toFixed(2)}R`);
      }
      if (b.dataset.jdel !== undefined) { const id = b.closest('[data-jid]').dataset.jid; journal = journal.filter(x => x.id !== id); store.set('journal', journal); render(); }
      if (b.id === 'jcsv') {
        const rows = [['date', 'symbol', 'side', 'entry', 'stop', 'exit', 'R', 'setup', 'note'], ...journal.map(j => [new Date(j.t).toISOString(), j.sym, j.dir > 0 ? 'long' : 'short', j.entry, j.sl, j.exit, jR(j).toFixed(2), j.setup, j.note])];
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(c => '"' + String(c ?? '').replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' })); a.download = 'chartx-journal.csv'; a.click();
      }
    });
  });
}
const ADMIN_HASH = '4fc10fa62242fde73de097b5f7d5a9b37fec990f3b75a84d1ab21a75d98ce2fb';
function openAdmin() {
  openSheet('Admin unlock', '<input type="password" id="acode" placeholder="Admin code" autocomplete="off"><button class="btn" id="aok">Unlock</button>', el => {
    const inp = el.querySelector('#acode'); setTimeout(() => inp.focus(), 50);
    const go = async () => {
      const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inp.value.trim())))).map(b => b.toString(16).padStart(2, '0')).join('');
      if (h === ADMIN_HASH) { localStorage.setItem('cx.role', 'admin'); location.reload(); } else { inp.value = ''; toast('Galat code', ''); }
    };
    el.querySelector('#aok').onclick = go; inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  });
}
function askText(title, val, cb) {
  openSheet(title, `<input type="text" id="txin" maxlength="80" value="${esc(val || '')}" placeholder="Type…"><button class="btn" id="txok">Save</button>`, el => {
    const inp = el.querySelector('#txin'); setTimeout(() => inp.focus(), 50);
    const ok = () => { const v = inp.value.trim(); closeSheets(); cb(v); };
    el.querySelector('#txok').onclick = ok; inp.onkeydown = e => { if (e.key === 'Enter') ok(); };
  });
}
function toast(t, b, cls = '', ms = 4200) {
  const el = document.createElement('div'); el.className = 'toast ' + cls; el.innerHTML = `<b>${esc(t)}</b>${esc(b || '')}`;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), ms);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
}

/* ---------- condition alerts ---------- */
const SETUP_PRE = Object.entries(CX.SETUPS).map(([k, d]) => [d.n + (d.htf ? ' (paper)' : ''), d.tf, [{ t: 'setup', p: { setup: k } }], d.sym]);
const PRESETS = [
  ['Liquidity sweep → CHoCH', '15m', [{ t: 'sweep_choch', p: {} }]],
  ['Price × EMA 5', '1h', [{ t: 'ema_cross', p: { len: 5 } }]],
  ['EMA 5 touch continuation', '15m', [{ t: 'ema_pullback', p: { len: 5 } }]],
  ['Sweep → CHoCH · London/NY', '15m', [{ t: 'sweep_choch', p: {} }, { t: 'session', p: { s: 'london_ny' } }]],
  [ADMIN ? 'A+ signal' : 'High-confluence setup', '15m', [{ t: 'signal', p: { grade: 'A+' } }]],
  ['CHoCH', '15m', [{ t: 'structure', p: { type: 'CHoCH' } }]],
  ['BOS', '1h', [{ t: 'structure', p: { type: 'BOS' } }]],
  ['Liquidity sweep', '15m', [{ t: 'sweep', p: {} }]],
  ['Price enters OB / FVG', '15m', [{ t: 'zone', p: { zone: 'any' } }]],
  ['PDH / PDL break', '15m', [{ t: 'pdhl', p: {} }]],
  ['EMA 9 × EMA 21', '15m', [{ t: 'ema_ema', p: { fast: 9, slow: 21 } }]],
  ['RSI below 30', '15m', [{ t: 'rsi', p: { level: 30, dir: 'down' } }]],
  ['RSI above 70', '15m', [{ t: 'rsi', p: { level: 70, dir: 'up' } }]],
  ['Supertrend flip', '1h', [{ t: 'st_flip', p: {} }]],
  ['MACD cross', '1h', [{ t: 'macd', p: {} }]],
  ['Bull CHoCH in discount + trend up', '15m', [{ t: 'structure', p: { type: 'CHoCH', dir: 'up' } }, { t: 'pd', p: { zone: 'discount' } }, { t: 'trend', p: { dir: 'up' } }]],
  ...(ADMIN ? SETUP_PRE : []),
];
const mkAlert = (name, sym, tf, conds) => ({ id: uid(), name, sym, tf, conds: JSON.parse(JSON.stringify(conds)), on: true, every: true });
let alerts = store.get('alerts', null);
if (!alerts) alerts = PRESETS.slice(0, 3).map(([n, tf, c]) => mkAlert(n, 'both', tf, c));
// the two paper-test setups are added once for admin; deleting them afterwards sticks
for (const [flag, htf] of [['setups1', false], ['setups2', true]]) if (ADMIN && !store.get(flag, 0)) { for (const [n, tf, c, sy] of SETUP_PRE) if (CX.needsHtf({ conds: c }) === htf) alerts.push(mkAlert(n, sy, tf, c)); store.set('alerts', alerts); store.set(flag, 1); }
if (ADMIN && !store.get('setups3', 0)) { for (const [n, tf, c, sy] of SETUP_PRE) if (c[0].p.setup === 'gold_ride' && !alerts.some(a => a.name === n)) alerts.push(mkAlert(n, sy, tf, c)); store.set('alerts', alerts); store.set('setups3', 1); }
// v1.9: keep only the final setups on; the ones that lost in the backtest, and the unfiltered A+ alert that ignores the open trade, are switched off (not deleted)
if (ADMIN && !store.get('best1', 0)) {
  const su = a => a.conds.find(q => q.t === 'setup')?.p?.setup;
  for (const a of alerts) { const k = su(a); if (k ? !CX.SETUPS[k]?.best : a.conds.some(q => q.t === 'signal')) a.on = false; else if (k) { a.on = true; a.every = true; } }
  for (const [n, tf, c, sy] of SETUP_PRE) if (CX.SETUPS[c[0].p.setup].best && !alerts.some(a => su(a) === c[0].p.setup)) alerts.push(mkAlert(n, sy, tf, c));
  store.set('alerts', alerts); store.set('best1', 1);
}
let alog = store.get('alog', []);
const saveAlerts = () => { store.set('alerts', alerts); syncBg(); };
const MP = NATIVE ? window.Capacitor?.Plugins?.Monitor : null;
const bgOn = () => !!(MP && S.bg24);
function syncBg() { if (MP) MP.sync({ enabled: !!S.bg24, cfg: JSON.stringify({ alerts, len: S.smc.len, role: ADMIN ? 'admin' : 'user', news: S.news, sig: { sens: S.sig.sens, rr1: S.sig.rr1, rr2: S.sig.rr2 }, best: !!S.sig.best, cost: S.cost, fwd: ADMIN && S.sig.on ? (S.fwdKeys || []) : [] }) }).catch(() => { }); }
const logKey = l => [l.name, l.sym, l.tf, l.bt].join('|');
async function pullBg() {
  if (!MP) return;
  try {
    const r = await MP.get(); let ch = false;
    const keys = new Set(alog.map(logKey));
    const lg = JSON.parse(r.log || '[]'); fwdImport(lg);
    for (const l of lg) if (!l.fwd && !keys.has(logKey(l))) { alog.push(l); keys.add(logKey(l)); ch = true; }
    if (ch) { alog.sort((a, b) => b.t - a.t); alog = alog.slice(0, 60); store.set('alog', alog); renderAlog(); }
    const off = new Set((JSON.parse(r.cfg || '{}').alerts || []).filter(a => !a.on).map(a => a.id));
    let ac = false; for (const a of alerts) if (a.on && !a.every && off.has(a.id)) { a.on = false; ac = true; }
    if (ac) { store.set('alerts', alerts); syncSubs(); }
    return r;
  } catch (e) { }
}
async function enableBg(on) {
  S.bg24 = on; save();
  if (on && LN) { try { const p = await LN.requestPermissions(); if (p.display === 'granted') { S.sig.notify = true; save(); } } catch (e) { } }
  syncBg();
  if (on && MP) { const r = await pullBg(); if (r && !r.battery) MP.battery().catch(() => { }); }
}
const mon = {};
const symList = a => a.sym === 'both' ? ['XAU', 'BTC'] : [a.sym];
function monKeys() { const k = new Set(); for (const a of alerts) if (a.on) for (const sy of symList(a)) k.add(sy + '|' + a.tf); return k; }
async function monLoad(key) {
  const [sym, tf] = key.split('|'), m = mon[key] || (mon[key] = { bars: [], lastEval: 0 });
  m.loading = true;
  try { const [ex, sy] = symSrc[sym]; const d = await fetchK(ex, sy, tf, Math.min(EX[ex].max, 1000)); m.bars = d; m.src = sy; m.lastEval = d.length > 1 ? d[d.length - 2].time : 0; }
  catch (e) { setTimeout(() => { if (mon[key]) monLoad(key); }, 15000); }
  m.loading = false;
}
function syncSubs() {
  const want = { XAU: new Set(), BTC: new Set() };
  if (src) want[S.sym].add(`${src.sym.toLowerCase()}@kline_${S.tf}`);
  const keys = monKeys();
  for (const k of keys) { const [sym, tf] = k.split('|'); want[sym].add(`${symSrc[sym][1].toLowerCase()}@kline_${tf}`); if (!mon[k]) monLoad(k); }
  for (const k of Object.keys(mon)) if (!keys.has(k)) delete mon[k];
  for (const sym in feeds) { const f = feeds[sym]; for (const x of [...f.subs]) if (x.includes('@kline_') && !want[sym].has(x)) f.unsub(x); for (const x of want[sym]) f.sub(x); }
}
function monKline(sym, m) {
  const k = m.k, st = mon[sym + '|' + k.i];
  if (!st || st.loading || !st.bars.length || k.s !== st.src) return;
  const b = { time: k.t / 1000 + TZ, open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v }, B = st.bars, last = B[B.length - 1];
  if (b.time === last.time) Object.assign(last, b);
  else if (b.time > last.time) { B.push(b); if (B.length > 1500) B.splice(0, B.length - 1200); const p = B[B.length - 2]; if (p.time > st.lastEval) { st.lastEval = p.time; runAlerts(sym, k.i, B.length - 2); } }
  else return;
  if (k.x && b.time > st.lastEval) { st.lastEval = b.time; runAlerts(sym, k.i, B.length - 1); }
}
// 1h and 4h candles for setups that filter by the higher-timeframe trend; reloaded once an hour
const htfC = {};
async function htfLoad(sym) {
  const hr = Math.floor(Date.now() / 3600e3); if (htfC[sym]?.hr === hr) return htfC[sym].b;
  try { const [ex, sy] = symSrc[sym], [a, b] = await Promise.all(['1h', '4h'].map(t => fetchK(ex, sy, t, 1000))); htfC[sym] = { hr, b: { '1h': a, '4h': b } }; } catch (e) { }
  return htfC[sym]?.b;
}
async function runAlerts(sym, tf, i) {
  const st = mon[sym + '|' + tf]; if (!st) return;
  const c = CX.actx(st.bars.slice(0, i + 1), TZ, S.smc.len); let ch = false;
  const bar = c.b[i];
  if (alerts.some(a => a.on && a.tf === tf && symList(a).includes(sym) && CX.needsHtf(a))) c.htf = await htfLoad(sym);
  for (const a of alerts) {
    if (!a.on || a.tf !== tf || !symList(a).includes(sym)) continue;
    let res = false; try { res = CX.evalAlert(c, i, a.conds); } catch (e) { res = false; }
    if (!res) continue;
    fireAlert(a, sym, tf, res, bar);
    if (!a.every) { a.on = false; ch = true; }
  }
  if (ch) { saveAlerts(); syncSubs(); }
}
function fireAlert(a, sym, tf, res, bar) {
  const arrow = res.dir > 0 ? '▲ ' : res.dir < 0 ? '▼ ' : '';
  const title = res.title || `${arrow}${a.name} · ${SYMS[sym].name} ${tf}`, body = res.title ? res.msg : (res.msg ? res.msg + " · " : "") + "price " + fmt(bar.close, SYMS[sym].dp);
  toast(title, body, res.dir > 0 ? 'long' : res.dir < 0 ? 'short' : '', 9000);
  if (res.title) setTimeout(refreshBest, 1500);
  // with 24/7 on, the background service sends the phone notification, so don't send a second one
  if (!bgOn()) { const kind = a.conds?.some(c => c.t === 'signal' || c.t === 'setup') ? 'signal' : 'alert'; play(kind, res.dir >= 0); navigator.vibrate?.(kind === 'signal' ? [500, 150, 500, 150, 500] : [300, 120, 300]); sysNotify(title, body, kind); }
  const l = { t: Date.now(), bt: bar.time - TZ, name: a.name, sym, tf, msg: res.msg, dir: res.dir, px: bar.close };
  if (alog.some(x => logKey(x) === logKey(l))) return;
  alog.unshift(l); alog = alog.slice(0, 60); store.set('alog', alog);
  if ($('#alog')) renderAlog();
}
const OPTS = { setup: Object.entries(CX.SETUPS).map(([k, d]) => [k, d.n]), dir: [['both', 'Both'], ['up', 'Bullish / up'], ['down', 'Bearish / down']], type: [['any', 'Any'], ['BOS', 'BOS'], ['CHoCH', 'CHoCH']], grade: [['A+', 'A+ only'], ['A', 'A or better'], ['B', 'B or better']], s: [['london_ny', 'London + NY'], ['london', 'London'], ['ny', 'New York'], ['asia', 'Asia']] };
const optFor = (t, k) => k === 'zone' ? (t === 'pd' ? [['discount', 'Discount'], ['premium', 'Premium']] : [['any', 'OB or FVG'], ['OB', 'Order block'], ['FVG', 'FVG']]) : OPTS[k];
const PLAB = { setup: 'Setup', len: 'EMA', fast: 'Fast', slow: 'Slow', level: 'Level', mult: 'Mult', win: 'Within bars', dir: 'Direction', type: 'Type', zone: 'Zone', grade: 'Grade', s: 'Session' };
const condTxt = q => { const d = CX.COND[q.t], p = { ...d.p, ...q.p }; const ex = Object.entries(p).filter(([k, v]) => !(k === 'dir' && v === 'both') && !(k === 'type' && v === 'any')).map(([k, v]) => (optFor(q.t, k)?.find(o => o[0] === v)?.[1]) || v).join(' '); return d.n + (ex ? ' (' + ex + ')' : ''); };
const symTxt = x => x === 'both' ? 'Gold + BTC' : SYMS[x].label;
function renderAlog() {
  const el = $('#alog'); if (!el) return;
  el.innerHTML = alog.slice(0, 20).map(l => `<div><span class="tag ${l.dir > 0 ? 'l' : l.dir < 0 ? 's' : ''}">${SYMS[l.sym].name.split('/')[0]} ${l.tf}</span><span>${esc(l.name)}<br><span class="note">${esc(l.msg)}</span></span><span class="note">${new Date(l.t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>`).join('') || '<span class="empty">Abhi koi alert trigger nahi hua.</span>';
}
function openAlerts() {
  const draft = { sym: 'both', tf: '15m', conds: [{ t: 'sweep_choch', p: {} }], every: true, name: '' };
  let qsym = 'both';
  const html = `${MP ? `<div class="sw-row" style="background:var(--p2);border:1px solid var(--gold);border-radius:10px;padding:10px 12px"><span><b>24/7 alerts</b><small>App band ho tab bhi notification aayega</small></span><span class="tg${S.bg24 ? ' on' : ''}" data-a="bg" role="switch" tabindex="0"></span></div>` : ''}<div class="sw-row"><span>Phone notifications<small>Alert aaye to notification + vibration</small></span><span class="tg${S.sig.notify ? ' on' : ''}" data-a="notify" role="switch" tabindex="0"></span></div>
   <div class="sw-row"><span>Sound<small>Har type ki alag awaaz</small></span><span class="tg${S.sig.sound ? ' on' : ''}" data-a="sound" role="switch" tabindex="0"></span></div>
   <div class="grid-add" style="grid-template-columns:repeat(3,1fr)">${[['signal', '🔔 Signal', 'BUY/SELL'], ['alert', '🛎 Alert', 'Custom + price'], ['news', '📰 News', 'USD high-impact']].map(([k, n, d]) => `<button class="chip${k === 'signal' ? ' gold' : ''}" data-snd="${k}">${n}<br><span class="note">${d} · ▶ test</span></button>`).join('')}</div>
   ${MP ? '<p class="note">Phone pe har type ka apna notification channel hai — Android Settings → Apps → ChartX → Notifications me kisi bhi type ki sound ya vibration badal sakte ho.</p>' : ''}
   <div class="sub">Your alerts</div><div id="alist" style="display:grid;gap:8px"></div>
   <div class="sub">Quick add</div><div class="seg" id="qsym">${[['both', 'Gold + BTC'], ['XAU', 'Gold'], ['BTC', 'BTC']].map(([k, n]) => `<button data-qs="${k}" class="${k === 'both' ? 'on' : ''}">${n}</button>`).join('')}</div>
   <div class="grid-add">${PRESETS.map((p, i) => `<button class="chip${i < 3 ? ' gold' : ''}" data-pre="${i}">${p[0]}<br><span class="note">${p[1]}</span></button>`).join('')}</div>
   <div class="sub">Build custom alert</div><div class="irow" id="builder"></div>
   <div class="sub">Alert history</div><div class="hist" id="alog"></div>
   <p class="note">Alerts candle close pe confirm hote hain. ${MP ? '24/7 on rakho to app band hone pe bhi ChartX notification bhejega (upar ek chhoti "24/7 alerts on" notification dikhegi). Phone restart ke baad apne aap shuru ho jaata hai.' : 'Website pe alert tabhi aata hai jab page khula ho — 24/7 ke liye Android app use karo.'} Price level alert ke liye drawing tools ka ghanti wala tool use karo.</p>`;
  openSheet('Alerts', html, el => {
    const list = () => {
      el.querySelector('#alist').innerHTML = alerts.map(a => `<div class="irow" data-id="${a.id}"><div class="t"><span>${esc(a.name)}</span><span style="display:flex;gap:6px;align-items:center"><span class="tg${a.on ? ' on' : ''}" data-x="on" role="switch" tabindex="0"></span><button class="del" data-x="del" aria-label="Delete alert">${IC.trash}</button></span></div>
        <div class="note">${symTxt(a.sym)} · ${a.tf} · ${a.every ? 'every time' : 'once'}<br>${a.conds.map(condTxt).map(esc).join(' + ')}</div></div>`).join('') || '<div class="empty">Koi alert nahi. Neeche se add karo.</div>';
    };
    const builder = () => {
      const b = el.querySelector('#builder');
      b.innerHTML = `<div class="seg">${[['both', 'Gold + BTC'], ['XAU', 'Gold'], ['BTC', 'BTC']].map(([k, n]) => `<button data-bs="${k}" class="${draft.sym === k ? 'on' : ''}">${n}</button>`).join('')}</div>
       <div class="seg" style="flex-wrap:wrap">${TFS.map(([k]) => `<button data-btf="${k}" class="${draft.tf === k ? 'on' : ''}">${k}</button>`).join('')}</div>
       ${draft.conds.map((q, ci) => { const d = CX.COND[q.t], p = { ...d.p, ...q.p }; return `<div style="display:grid;gap:6px;border-top:1px solid var(--bd);padding-top:8px"><div style="display:flex;gap:6px;align-items:center">${ci ? '<b class="note">AND</b>' : ''}<select data-ct="${ci}" class="sel">${Object.entries(CX.COND).filter(([, v]) => ADMIN || !v.admin).map(([k, v]) => `<option value="${k}"${k === q.t ? ' selected' : ''}>${v.n}</option>`).join('')}</select>${draft.conds.length > 1 ? `<button class="del" data-rc="${ci}" aria-label="Remove condition">${IC.x}</button>` : ''}</div>
         <div class="ps">${Object.entries(p).map(([k, v]) => { const o = optFor(q.t, k); return `<label>${PLAB[k] || k}${o ? `<select class="sel" data-cp="${ci}" data-k="${k}">${o.map(([ov, on]) => `<option value="${ov}"${ov === v ? ' selected' : ''}>${on}</option>`).join('')}</select>` : `<input type="number" data-cp="${ci}" data-k="${k}" value="${v}">`}</label>`; }).join('')}</div></div>`; }).join('')}
       <button class="chip" data-addc>+ Add condition (AND)</button>
       <div class="sw-row"><span>Repeat every time</span><span class="tg${draft.every ? ' on' : ''}" data-bev role="switch" tabindex="0"></span></div>
       <input type="text" id="aname" placeholder="Alert name (optional)" value="${esc(draft.name)}" maxlength="40">
       <button class="btn" data-bsave>Create alert</button>`;
    };
    list(); builder(); renderAlog();
    el.addEventListener('click', e => {
      const t = e.target.closest('button,[data-a],[data-x],[data-bev]'); if (!t) return;
      if (t.dataset.a === 'notify') { if (!S.sig.notify && LN) LN.requestPermissions().then(p => { S.sig.notify = p.display === 'granted'; save(); t.classList.toggle('on', S.sig.notify); }); else if (!S.sig.notify && 'Notification' in window) Notification.requestPermission().then(p => { S.sig.notify = p === 'granted'; save(); t.classList.toggle('on', S.sig.notify); }); else { S.sig.notify = false; save(); t.classList.remove('on'); } return; }
      if (t.dataset.a === 'bg') { const on = !S.bg24; t.classList.toggle('on', on); enableBg(on).then(() => toast(on ? '24/7 alerts on' : '24/7 alerts off', on ? 'App band hone pe bhi notification aayega' : 'Ab sirf app khula hone pe alert aayega')); return; }
      if (t.dataset.snd) { testSound(t.dataset.snd); return; }
      if (t.dataset.a === 'sound') { S.sig.sound = !S.sig.sound; unlockAudio(); if (S.sig.sound) setTimeout(() => play('signal', true), 150); save(); t.classList.toggle('on', S.sig.sound); return; }
      if (t.dataset.qs) { qsym = t.dataset.qs; el.querySelectorAll('[data-qs]').forEach(x => x.classList.toggle('on', x === t)); return; }
      if (t.dataset.pre) { const [n, tf, c, only] = PRESETS[+t.dataset.pre], sy = only || qsym; alerts.push(mkAlert(n, sy, tf, c)); saveAlerts(); syncSubs(); list(); toast('Alert added', `${n} · ${symTxt(sy)} ${tf}`); return; }
      const row = t.closest('#alist .irow');
      if (row && t.dataset.x) { const a = alerts.find(x => x.id === row.dataset.id); if (t.dataset.x === 'on') a.on = !a.on; else alerts = alerts.filter(x => x !== a); saveAlerts(); syncSubs(); list(); return; }
      if (t.dataset.bs) { draft.sym = t.dataset.bs; builder(); return; }
      if (t.dataset.btf) { draft.tf = t.dataset.btf; builder(); return; }
      if (t.dataset.addc !== undefined) { draft.conds.push({ t: 'session', p: {} }); builder(); return; }
      if (t.dataset.rc) { draft.conds.splice(+t.dataset.rc, 1); builder(); return; }
      if (t.dataset.bev !== undefined) { draft.every = !draft.every; builder(); return; }
      if (t.dataset.bsave !== undefined) { const nm = el.querySelector('#aname').value.trim() || draft.conds.map(q => CX.COND[q.t].n).join(' + '); const a = mkAlert(nm, draft.sym, draft.tf, draft.conds); a.every = draft.every; alerts.push(a); saveAlerts(); syncSubs(); list(); toast('Alert created', `${nm} · ${symTxt(draft.sym)} ${draft.tf}`); return; }
    });
    el.addEventListener('change', e => {
      const x = e.target;
      if (x.dataset.ct) { draft.conds[+x.dataset.ct] = { t: x.value, p: {} }; builder(); }
      else if (x.dataset.cp) { const q = draft.conds[+x.dataset.cp], k = x.dataset.k, def = CX.COND[q.t].p[k]; q.p[k] = typeof def === 'number' ? (+x.value || def) : x.value; }
      else if (x.id === 'aname') draft.name = x.value;
    });
  });
}

/* ---------- costs ---------- */
function costCfg(sym) { return sym === 'XAU' ? { cost: Math.max(0, +S.cost.xau || 0), costPct: 0 } : { cost: 0, costPct: Math.max(0, +S.cost.btc || 0) }; }
const costR = (sym, entry, risk) => { const c = costCfg(sym); return (c.cost + entry * c.costPct / 100) / risk; };

/* ---------- economic news (USD high impact) ---------- */
const FF_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json', PAGES_NEWS = 'https://somendra33-glitch.github.io/chartx/news.json';
let NEWS = store.get('news', []);
const newsRel = x => x.cur === 'USD' && (x.imp === 'High' || (S.news.med && x.imp === 'Medium'));
const parseNews = d => d.map(x => ({ t: Date.parse(x.date) / 1000, title: String(x.title || ''), cur: x.country, imp: x.impact, fc: x.forecast || '', pv: x.previous || '' })).filter(x => isFinite(x.t)).sort((a, b) => a.t - b.t);
async function loadNews() {
  let data = null;
  const CH = NATIVE && window.Capacitor?.Plugins?.CapacitorHttp;
  if (CH) { try { const r = await CH.get({ url: FF_URL }); data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data; } catch (e) { } }
  const urls = NATIVE ? [PAGES_NEWS] : (location.protocol.startsWith('http') ? ['news.json', PAGES_NEWS] : [PAGES_NEWS]);
  for (const u of urls) { if (Array.isArray(data)) break; try { const r = await fetch(u + '?t=' + Math.floor(Date.now() / 6e5), { cache: 'no-store' }); if (r.ok) data = await r.json(); } catch (e) { } }
  if (!Array.isArray(data) || !data.length) return;
  NEWS = parseNews(data); store.set('news', NEWS); newsTick(); requestDraw(); if (eng.sigs?.length) runAll(false);
}
// events that share a release time are grouped (CPI m/m + Core CPI m/m = one alert)
function newsGroups(list) { const g = []; for (const x of list) { const l = g[g.length - 1]; if (l && l.t === x.t) l.items.push(x); else g.push({ t: x.t, items: [x] }); } return g; }
const gTitle = g => g.items[0].title + (g.items.length > 1 ? ` +${g.items.length - 1}` : '');
const hm = s => { s = Math.max(0, Math.round(s)); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
let newsFired = new Set(store.get('newsFired', []));
function newsTick() {
  const now = Date.now() / 1000, rel = NEWS.filter(newsRel), groups = newsGroups(rel);
  if (S.news.alert) {
    let ch = false;
    for (const g of groups) {
      const pre = g.t - S.news.before * 60, k1 = g.t + '|pre', k2 = g.t + '|now', det = g.items.map(x => `${x.title}${x.fc ? ' (f ' + x.fc + ')' : ''}`).join(', ');
      const fire = (k, t, b) => { newsFired.add(k); ch = true; toast(t, b, 'short', 12000); if (!bgOn()) { play('news', false); navigator.vibrate?.([800]); sysNotify(t, b, 'news'); } };
      if (now >= pre && now < g.t && now - pre < 900 && !newsFired.has(k1)) fire(k1, `⚠ USD news in ${hm(g.t - now)}`, det + ' · Gold/BTC mein volatility aa sakti hai');
      if (now >= g.t && now - g.t < 600 && !newsFired.has(k2)) fire(k2, '⚡ USD news out now', det);
    }
    if (ch) { newsFired = new Set([...newsFired].slice(-80)); store.set('newsFired', [...newsFired]); }
  }
  const nx = groups.find(g => g.t + 600 > now), el = $('#newsPill');
  if (!el) return;
  if (!S.news.on || !nx || nx.t - now > 86400 * 2) { el.classList.remove('show'); return; }
  const soon = nx.t - now < 3600;
  el.className = 'show' + (soon ? ' hot' : '');
  el.innerHTML = `<b>USD</b> ${esc(gTitle(nx))} <span class="num">${nx.t <= now ? 'live' : 'in ' + hm(nx.t - now)}</span>`;
}
// signals formed within 30 min of a high-impact release get a warning
function newsTag() {
  const hi = NEWS.filter(x => x.cur === 'USD' && x.imp === 'High'); if (!hi.length) return;
  for (const s of eng.sigs) {
    const t = bars[s.idx].time - TZ + tfs(), n = hi.find(x => Math.abs(x.t - t) <= 1800);
    if (n && !s.news) { s.news = n.title; s.reasons.push(`⚠ High-impact news ±30m: ${n.title}`); }
  }
}
function drawNews() {
  if (!S.news.on || !S.news.chart || tfs() > 14400 || !NEWS.length) return;
  const last = bars.length - 1, lt = bars[last].time, ft = bars[0].time, f = tfs();
  for (const g of newsGroups(NEWS.filter(newsRel))) {
    const t = g.t + TZ; if (t < ft) continue;
    let l; if (t > lt) l = last + (t - lt) / f; else { let lo = 0, hi = last; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].time <= t) lo = m; else hi = m - 1; } l = lo + (t - bars[lo].time) / f; }
    const x = XL(l); if (x == null || x < 0 || x > area.w) continue;
    const col = g.items.some(i => i.imp === 'High') ? '#ff6b6b' : '#ff9f43';
    seg(x, 0, x, area.h, rgba(col, 0.55), 1, [3, 3]);
    const d = new Date(g.t * 1000);
    label(`USD ${gTitle(g)} · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, x + 3, 26, col, 'rgba(11,14,20,.9)');
  }
}
function openNews() {
  const html = `<div class="sw-row"><span>News alerts<small>Release se pehle aur release pe notification</small></span><span class="tg${S.news.alert ? ' on' : ''}" data-n="alert" role="switch" tabindex="0"></span></div>
   <div class="sw-row"><span>Kitna pehle alert</span><span class="seg" style="margin:0">${[5, 15, 30, 60].map(v => `<button data-nb="${v}" class="${S.news.before === v ? 'on' : ''}">${v}m</button>`).join('')}</span></div>
   <div class="sw-row"><span>Chart pe news lines<small>Intraday timeframes</small></span><span class="tg${S.news.chart ? ' on' : ''}" data-n="chart" role="switch" tabindex="0"></span></div>
   <div class="sw-row"><span>Medium impact bhi<small>Default: sirf high impact</small></span><span class="tg${S.news.med ? ' on' : ''}" data-n="med" role="switch" tabindex="0"></span></div>
   <div class="sub">Is hafte ki USD news</div><div class="hist num" id="nlist"></div>
   <p class="note">Source: ForexFactory calendar. Time aapke phone/laptop ke local time mein. Gold aur BTC dono USD news pe sabse zyada hilte hain — release ke ±15 min spread bhi badh jaata hai.</p>`;
  openSheet('News calendar', html, el => {
    const list = () => {
      const now = Date.now() / 1000, rel = NEWS.filter(x => x.cur === 'USD' && (x.imp === 'High' || x.imp === 'Medium'));
      let day = '';
      el.querySelector('#nlist').innerHTML = rel.map(x => { const d = new Date(x.t * 1000), dl = d.toLocaleDateString([], { weekday: 'short', day: '2-digit', month: 'short' }); const hd = dl !== day ? `<div class="sub" style="margin:8px 0 2px">${dl}</div>` : ''; day = dl;
        return hd + `<div style="${x.t < now - 600 ? 'opacity:.45' : ''}"><span class="tag ${x.imp === 'High' ? 's' : ''}">${x.imp === 'High' ? 'HIGH' : 'MED'}</span><span>${esc(x.title)}<br><span class="note">${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${x.fc ? ' · forecast ' + esc(x.fc) : ''}${x.pv ? ' · prev ' + esc(x.pv) : ''}</span></span><span class="note">${x.t > now ? 'in ' + hm(x.t - now) : x.t > now - 600 ? 'live' : 'done'}</span></div>`; }).join('') || '<span class="empty">News load nahi hui. Internet check karo.</span>';
    };
    list();
    el.addEventListener('click', e => {
      const t = e.target.closest('[data-n],[data-nb]'); if (!t) return;
      if (t.dataset.nb) { S.news.before = +t.dataset.nb; el.querySelectorAll('[data-nb]').forEach(b => b.classList.toggle('on', b === t)); }
      else { S.news[t.dataset.n] = !S.news[t.dataset.n]; t.classList.toggle('on'); }
      save(); syncBg(); newsTick(); requestDraw(); list();
    });
  });
}

/* ---------- live forward record (admin): signals logged the moment they form, then tracked ---------- */
let fwd = store.get('fwd', []);
const fwdOn = (sym, tf) => (S.fwdKeys || []).includes(sym + '|' + tf);
function resolveRec(f, B, tz) {
  // B: closed bars ascending; same exit rules as the engine (half at TP1, stop to entry, rest at TP2)
  for (const x of B) {
    if (x.time - tz <= f.t) continue;
    const L = f.dir > 0, stop = f.hit1 ? f.entry : f.sl;
    if (L ? x.low <= stop : x.high >= stop) { f.exit = f.hit1 ? 'BE' : 'SL'; f.gross = f.hit1 ? 0.5 * f.rr1 : -1; break; }
    if (L ? x.high >= f.tp2 : x.low <= f.tp2) { f.exit = 'TP2'; f.gross = 0.5 * f.rr1 + 0.5 * f.rr2; break; }
    if (L ? x.high >= f.tp1 : x.low <= f.tp1) f.hit1 = true;
  }
  if (f.exit) f.R = f.gross - costR(f.sym, f.entry, f.risk);
}
function recordFwd() {
  if (!ADMIN || !S.sig.on || !fwdOn(S.sym, S.tf) || bars.length < 3) return;
  const nowS = Date.now() / 1000 + TZ, f = tfs(); let ch = false;
  for (const s of eng.sigs.slice(-3)) {
    const bt = bars[s.idx].time; if (nowS - (bt + f) > 1.5 * f) continue;
    const k = `${S.sym}|${S.tf}|${bt - TZ}`; if (fwd.some(r => r.k === k)) continue;
    fwd.push({ k, sym: S.sym, tf: S.tf, t: bt - TZ, dir: s.dir, entry: s.entry, sl: s.sl, tp1: s.tp1, tp2: s.tp2, risk: s.risk, grade: s.grade, rr1: S.sig.rr1, rr2: S.sig.rr2, hit1: false, exit: null, R: null, news: s.news || '', src: 'app' }); ch = true;
  }
  const closedB = bars.slice(0, -1);
  for (const r of fwd) if (!r.exit && r.sym === S.sym && r.tf === S.tf) { const was = r.exit; r.hit1 = false; resolveRec(r, closedB, TZ); if (r.exit !== was) ch = true; }
  if (ch) { fwd = fwd.slice(-300); store.set('fwd', fwd); }
}
function fwdImport(list) {
  let ch = false;
  for (const l of list) { const r = l.fwd; if (!r || fwd.some(x => x.k === r.k)) continue; fwd.push({ ...r, hit1: false, exit: null, R: null, src: '24/7' }); ch = true; }
  if (ch) { fwd.sort((a, b) => a.t - b.t); store.set('fwd', fwd); }
}
// resolve open records for other symbols / timeframes too (Lab opens fetch their bars)
async function fwdRefresh() {
  const keys = [...new Set(fwd.filter(r => !r.exit).map(r => r.sym + '|' + r.tf))];
  for (const k of keys) {
    const [sym, tf] = k.split('|');
    try { const [ex, sy] = symSrc[sym]; const d = await fetchK(ex, sy, tf, Math.min(EX[ex].max, 1000)); const B = d.slice(0, -1);
      for (const r of fwd) if (!r.exit && r.sym === sym && r.tf === tf) { r.hit1 = false; resolveRec(r, B, TZ); } } catch (e) { }
  }
  store.set('fwd', fwd);
}

/* ---------- strategy lab (admin): long-history test with costs ---------- */
const labCache = {};
async function labHistory(sym, tf, want) {
  const ck = sym + '|' + tf, c = labCache[ck]; if (c && Date.now() - c.at < 6e5) return c.bars;
  const [ex, sy] = symSrc[sym], mx = EX[ex].max; let out = [], end;
  for (let p = 0; p < Math.ceil(want / mx); p++) {
    const d = await fetchK(ex, sy, tf, mx, end); if (!d.length) break;
    out = d.filter(x => !out.length || x.time < out[0].time).concat(out); end = (d[0].time - TZ) * 1000 - 1; if (d.length < mx) break;
  }
  out = out.slice(0, -1); labCache[ck] = { at: Date.now(), bars: out }; return out;
}
const fR = v => (v >= 0 ? '+' : '') + v.toFixed(1) + 'R';
const fPF = st => !st.n ? '—' : st.pf === Infinity ? '∞' : st.pf.toFixed(2);
function spark(curve, w = 300, h = 70) {
  if (curve.length < 2) return '';
  const mn = Math.min(0, ...curve), mx = Math.max(0, ...curve), sx = w / (curve.length - 1), sy = (h - 8) / ((mx - mn) || 1), Yp = v => h - 4 - (v - mn) * sy;
  const pts = curve.map((v, i) => `${(i * sx).toFixed(1)},${Yp(v).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;display:block"><line x1="0" x2="${w}" y1="${Yp(0)}" y2="${Yp(0)}" stroke="#3a4357" stroke-dasharray="3 3"/><polyline points="${pts}" fill="none" stroke="${curve[curve.length - 1] >= 0 ? '#16c784' : '#ea3943'}" stroke-width="1.6"/></svg>`;
}
function verdict(st, h1, h2) {
  if (st.n < 30) return ['warn', 'Sample bahut chhota hai', `Sirf ${st.n} trades — isse koi nateeja nahi nikalta. Lamba timeframe ya zyada history chahiye.`];
  if (st.net <= 0) return ['bad', 'Is setting pe edge nahi mila', 'Cost ke baad result negative hai. Is setup pe blindly paisa mat lagao — sirf confluence/analysis ke liye use karo.'];
  if (h1.net <= 0 || h2.net <= 0 || st.pf < 1.15) return ['warn', 'Positive, lekin consistent nahi', 'Ek hisse mein profit, doosre mein loss (ya profit factor patla). Ye luck bhi ho sakta hai — pehle forward test karo.'];
  return ['good', 'Positive aur dono halves mein consistent', 'Achha sign hai, lekin ye pichla data hai. Pehle 30+ forward trades demo/chhote size pe check karo, phir size badhao.'];
}
function fwdHtml(list) {
  const done = list.filter(r => r.exit), st = CX.tradeStats(done), open = list.filter(r => !r.exit);
  const since = list.length ? new Date(list[0].t * 1000).toLocaleDateString([], { day: '2-digit', month: 'short' }) : null;
  return `<div class="stats num"><div class="stat"><span>Closed</span><b>${st.n}</b></div><div class="stat"><span>Win (after cost)</span><b>${st.n ? (st.win * 100).toFixed(0) + '%' : '—'}</b></div>
   <div class="stat"><span>Net</span><b class="${st.net >= 0 ? 'up' : 'dn'}">${st.n ? fR(st.net) : '—'}</b></div><div class="stat"><span>Open</span><b>${open.length}</b></div></div>
   <p class="note" style="margin:6px 0">${since ? `${since} se, live bante hi record hue signals. Ye repaint nahi hota — yahi asli test hai.` : 'Abhi tak koi live signal record nahi hua. Signal bante hi yahan aa jayega (24/7 on ho to app band hone pe bhi).'}</p>
   <div class="hist num">${list.slice(-15).reverse().map(r => `<div><span class="tag ${r.dir > 0 ? 'l' : 's'}">${r.sym} ${r.tf} ${r.dir > 0 ? 'BUY' : 'SELL'}</span><span>${fmt(r.entry, SYMS[r.sym].dp)} <span class="note">${new Date(r.t * 1000).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${r.news ? ' · ⚠ news' : ''}</span></span><b class="${r.R > 0 ? 'up' : r.R < 0 ? 'dn' : ''}">${r.exit ? r.exit + ' ' + (r.R >= 0 ? '+' : '') + r.R.toFixed(2) + 'R' : 'Open'}</b></div>`).join('')}</div>`;
}
/* Paper test: the frozen rules are replayed on real candles from PAPER_START, so nothing is missed while the app is closed */
async function pageK(sym, tf, need) {
  const [ex, sy] = SYMS[sym].src[0], mx = EX[ex].max, sec = TFSEC[tf], top = (Math.floor(Date.now() / 1000 / sec) + 1) * sec, n = Math.ceil(need / mx), parts = [];
  // pages are cut by time, so several can load together (markets here trade 24/7, without gaps)
  let q = 1; parts[0] = await fetchK(ex, sy, tf, mx, top * 1000 - 1);
  const w = async () => { while (q < n) { const k = q++; parts[k] = await fetchK(ex, sy, tf, mx, (top - k * mx * sec) * 1000 - 1); } };
  await Promise.all([w(), w(), w(), w()]);
  const B = []; for (const x of parts.reverse().flat()) if (!B.length || x.time > B[B.length - 1].time) B.push(x);
  const now = Date.now() / 1000 + TZ; return B.filter(x => x.time + sec <= now);
}
/* A+ setups run on fast candles, so finished trades are kept on the device and only new candles are replayed.
   After a long gap (or reinstall) at most 40,000 candles are replayed: 27 days of 1m. */
async function paperRunA(key) {
  const d = CX.SETUPS[key], sec = TFSEC[d.tf], now = Date.now() / 1000, all = store.get('paperA', {}), rec = all[key] && all[key].start === d.start ? all[key] : { start: d.start, upto: d.start - 1, done: [] };
  const from = Math.max(rec.upto, now - 40000 * sec), age = s => (now - from) / s;
  const [B, h1, h4] = await Promise.all([pageK(d.sym, d.tf, age(sec) + 1300), pageK(d.sym, '1h', age(3600) + 1000), pageK(d.sym, '4h', age(14400) + 1000)]);
  const c = CX.actx(B, TZ, 5); c.htf = { '1h': h1, '4h': h4 };
  const tr = CX.simSetup(c, key, CX.paperIdx(B, TZ, 210, from + 1), 0, 0).map(({ t, dir, entry, risk, sl, tp, exit, R, exitIdx, why }) => ({ t, dir, entry, risk, sl, tp, exit, R, why, x: exit ? B[exitIdx].time - TZ : null }));
  const fin = tr.filter(t => t.exit), op = tr.find(t => !t.exit), done = rec.done.concat(fin);
  if (B.length) { const last = B[B.length - 1].time - TZ, s = store.get('paperA', {}); s[key] = { start: d.start, upto: Math.max(rec.upto, op ? op.t - 1 : last), done, gap: rec.gap || from > rec.upto }; store.set('paperA', s); }
  const k = costCfg(d.sym); return done.concat(op || []).map(t => { const costR = ((k.cost || 0) + t.entry * (k.costPct || 0) / 100) / t.risk; return { ...t, costR, R: t.exit ? t.R - costR : null }; });
}
async function paperRun(key) {
  if (CX.SETUPS[key].htf) return paperRunA(key);
  const d = CX.SETUPS[key], B = await pageK(d.sym, d.tf, (Date.now() / 1000 - CX.PAPER_START) / 3600 + 620);
  const c = costCfg(d.sym); return CX.simSetup(CX.actx(B, TZ, S.smc.len), key, CX.paperIdx(B, TZ, 210), c.cost, c.costPct).map(t => ({ ...t, x: t.exit ? B[t.exitIdx].time - TZ : null }));
}
function paperHtml(key, tr) {
  const d = CX.SETUPS[key], done = tr.filter(t => t.exit), n = done.length, w = done.filter(t => t.exit === 'TP').length, net = done.reduce((a, t) => a + t.R, 0), op = tr.find(t => !t.exit), dp = SYMS[d.sym].dp;
  const need = n ? (1 + done.reduce((a, t) => a + t.costR, 0) / n) / (1 + d.tp) : d.need, wr = n ? w / n : 0, pc = v => (v * 100).toFixed(0) + '%';
  const [cl, head, txt] = n < 50 ? ['warn', `${n}/50 trades`, 'Abhi faisla karna jaldi hai. Kam se kam 50 trades hone do.'] : wr > need && net > 0 ? ['good', `${n} trades · abhi tak plus`, 'Win rate zaroori had se upar hai. 100 trades tak dekhte raho.'] : ['bad', `${n} trades · fail ho raha hai`, 'Win rate zaroori had se neeche hai. Isme real paisa mat lagao.'];
  let eq = 0; const curve = [0, ...done.map(t => eq += t.R)];
  return `<div class="irow" data-paper="${key}"><div class="t"><span>${d.n}</span><span class="note">SL ${d.sl}×ATR · TP ${d.tp}R</span></div><div class="note">${d.rule}</div>${d.warn ? `<div class="note dn">${d.warn}</div>` : ''}
   <div class="verdict ${cl}"><b>${head}</b><span>${txt}</span></div>
   <div class="stats num"><div class="stat"><span>Win rate</span><b>${n ? pc(wr) : '—'}</b></div><div class="stat"><span>Zaroori win rate</span><b>${(need * 100).toFixed(1)}%</b></div>
   <div class="stat"><span>Net (cost ke baad)</span><b class="${net >= 0 ? 'up' : 'dn'}">${n ? (net >= 0 ? '+' : '') + net.toFixed(2) + 'R' : '—'}</b></div><div class="stat"><span>Backtest win rate</span><b>~${pc(d.bt)}</b></div></div>
   ${op ? `<div class="note num"><b class="${op.dir > 0 ? 'up' : 'dn'}">${op.dir > 0 ? 'BUY' : 'SELL'} open</b> · entry ${fmt(op.entry, dp)} · SL ${fmt(op.sl, dp)} · TP ${fmt(op.tp, dp)}</div>` : '<div class="note">Abhi koi trade open nahi.</div>'}
   ${n > 1 ? spark(curve) : ''}
   <div class="hist num">${done.slice(-8).reverse().map(t => `<div><span class="tag ${t.dir > 0 ? 'l' : 's'}">${t.dir > 0 ? 'BUY' : 'SELL'}</span><span>${fmt(t.entry, dp)} <span class="note">${new Date(t.t * 1000).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span><b class="${t.R > 0 ? 'up' : 'dn'}">${t.exit} ${(t.R >= 0 ? '+' : '') + t.R.toFixed(2)}R</b></div>`).join('')}</div></div>`;
}
function openLab() {
  const L = { sym: S.sym, tf: ['5m', '15m', '1h', '4h'].includes(S.tf) ? S.tf : '15m' };
  const html = `<div class="sub">Live paper test · nakli paisa</div><div id="paper" style="display:grid;gap:8px"><div class="empty">Loading…</div></div>
   <p class="note" style="margin:6px 0">${new Date(CX.PAPER_START * 1000).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })} se asli candles pe chal raha hai. App band ho tab bhi koi trade miss nahi hota.</p>
   <div class="sub">ChartX signal backtest</div><div class="seg">${Object.keys(SYMS).map(k => `<button data-ls="${k}" class="${k === L.sym ? 'on' : ''}">${SYMS[k].label}</button>`).join('')}</div>
   <div class="seg">${['5m', '15m', '1h', '4h'].map(k => `<button data-lt="${k}" class="${k === L.tf ? 'on' : ''}">${k}</button>`).join('')}</div>
   <div class="ps rk"><label>Gold cost / trade ($ per oz)<input type="number" step="0.05" min="0" id="cxau" value="${S.cost.xau}"></label><label>BTC cost / trade (%)<input type="number" step="0.01" min="0" id="cbtc" value="${S.cost.btc}"></label></div>
   <p class="note" style="margin:4px 0 10px">Cost = spread + commission + slippage (aane-jaane ka total). Apne broker ke hisaab se daalo.</p>
   <div id="labout"><div class="empty">Loading history…</div></div>
   <div class="sub">Live forward record</div><div id="fwdout"></div>
   <div class="sub">Forward record kin charts pe chale</div><div class="grid-add" id="fkeys"></div>`;
  openSheet('Strategy lab', html, el => {
    const keys = () => { el.querySelector('#fkeys').innerHTML = ['XAU', 'BTC'].flatMap(s => ['5m', '15m', '1h', '4h'].map(t => `<button class="chip${fwdOn(s, t) ? ' gold' : ''}" data-fk="${s}|${t}">${SYMS[s].label} ${t}</button>`)).join(''); };
    const fw = () => { el.querySelector('#fwdout').innerHTML = fwdHtml(fwd); };
    let run = 0;
    const go = async () => {
      const my = ++run, out = el.querySelector('#labout'); out.innerHTML = '<div class="empty">Lambi history load ho rahi hai…</div>';
      let B; try { B = await labHistory(L.sym, L.tf, 6000); } catch (e) { if (my === run) out.innerHTML = '<div class="empty">History load nahi hui. Internet check karo.</div>'; return; }
      if (my !== run) return;
      const cfg = { ...S.sig, len: S.smc.len, ...costCfg(L.sym), allClosed: true };
      const e = CX.runEngine(B, cfg), done = e.sigs.filter(s => s.exitIdx != null), st = CX.tradeStats(done);
      const mid = B[Math.floor(B.length / 2)].time, h1 = CX.tradeStats(done.filter(s => B[s.idx].time < mid)), h2 = CX.tradeStats(done.filter(s => B[s.idx].time >= mid));
      const grp = (fn) => { const m = {}; for (const s of done) { const k = fn(s); (m[k] = m[k] || []).push(s); } return Object.entries(m).map(([k, v]) => [k, CX.tradeStats(v)]); };
      const sess = s => { const h = new Date((B[s.idx].time - TZ) * 1000).getUTCHours(); return h < 7 ? 'Asia' : h < 13 ? 'London' : h < 17 ? 'London+NY' : h < 22 ? 'New York' : 'Late'; };
      const mon = s => new Date((B[s.idx].time - TZ) * 1000).toISOString().slice(0, 7);
      const sens = [2, 3, 4].map(v => [v, CX.tradeStats(CX.runEngine(B, { ...cfg, sens: v }).sigs.filter(s => s.exitIdx != null))]);
      const days = ((B[B.length - 1].time - B[0].time) / 86400).toFixed(0), [vc, vt, vb] = verdict(st, h1, h2);
      const row = (k, s) => `<div><span>${esc(k)}</span><span class="note">${s.n} trades · ${s.n ? (s.win * 100).toFixed(0) : 0}% win · PF ${fPF(s)}</span><b class="${s.net >= 0 ? 'up' : 'dn'}">${fR(s.net)}</b></div>`;
      out.innerHTML = `<div class="verdict ${vc}"><b>${vt}</b><span>${vb}</span></div>
       <p class="note" style="margin:8px 0">${SYMS[L.sym].name} ${L.tf} · ${B.length} candles (~${days} din) · aapki current settings (sensitivity ${S.sig.sens}, TP ${S.sig.rr1}R / ${S.sig.rr2}R)</p>
       <div class="stats num"><div class="stat"><span>Trades</span><b>${st.n}</b></div><div class="stat"><span>Win (after cost)</span><b>${st.n ? (st.win * 100).toFixed(0) + '%' : '—'}</b></div>
        <div class="stat"><span>Net after cost</span><b class="${st.net >= 0 ? 'up' : 'dn'}">${fR(st.net)}</b></div><div class="stat"><span>Profit factor</span><b>${fPF(st)}</b></div>
        <div class="stat"><span>Max drawdown</span><b class="dn">-${st.dd.toFixed(1)}R</b></div><div class="stat"><span>Cost paid</span><b>${st.cost.toFixed(1)}R</b></div></div>
       ${spark(st.curve)}
       <p class="note" style="margin:6px 0">Full TP2: ${st.tp2} · TP1 phir breakeven: ${st.be} · Stop loss: ${st.sl}. "Win" mein TP1+BE wale bhi gine jaate hain — asli full winners sirf ${st.n ? (st.tp2 / st.n * 100).toFixed(0) : 0}%.</p>
       <div class="sub">Consistency (pehla half vs doosra half)</div><div class="hist num">${row('Pehla half', h1)}${row('Doosra half', h2)}</div>
       <div class="sub">Grade ke hisaab se</div><div class="hist num">${grp(s => s.grade).sort().map(([k, s]) => row(k, s)).join('')}</div>
       <div class="sub">Session ke hisaab se (UTC)</div><div class="hist num">${grp(sess).map(([k, s]) => row(k, s)).join('')}</div>
       <div class="sub">Mahine ke hisaab se</div><div class="hist num">${grp(mon).sort().map(([k, s]) => row(k, s)).join('')}</div>
       <div class="sub">Sensitivity compare</div><div class="hist num">${sens.map(([v, s]) => row(['', '', 'Aggressive (2)', 'Balanced (3)', 'Strict (4)'][v], s)).join('')}</div>
       <p class="note">Same data pe sabse achha number chun lena = overfitting. Wahi setting rakho jo dono halves aur forward record mein bhi tike.</p>`;
    };
    const paper = async () => {
      const p = el.querySelector('#paper'); if (!p) return;
      p.innerHTML = Object.entries(CX.SETUPS).map(([k, d]) => `<div data-slot="${k}"><div class="empty">${d.n} load ho raha hai…</div></div>`).join('');
      await Promise.all(Object.keys(CX.SETUPS).map(async k => { let h; try { h = paperHtml(k, await paperRun(k)); } catch (e) { h = `<div class="empty">${CX.SETUPS[k].n}: data load nahi hua. Internet check karo.</div>`; } const x = p.querySelector(`[data-slot="${k}"]`); if (x) x.innerHTML = h; }));
    };
    keys(); fw(); go(); paper(); fwdRefresh().then(fw);
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.ls) { L.sym = b.dataset.ls; el.querySelectorAll('[data-ls]').forEach(x => x.classList.toggle('on', x === b)); go(); }
      if (b.dataset.lt) { L.tf = b.dataset.lt; el.querySelectorAll('[data-lt]').forEach(x => x.classList.toggle('on', x === b)); go(); }
      if (b.dataset.fk) { const k = b.dataset.fk, a = new Set(S.fwdKeys || []); a.has(k) ? a.delete(k) : a.add(k); S.fwdKeys = [...a]; save(); syncBg(); keys(); }
    });
    el.addEventListener('change', e => { if (e.target.id === 'cxau' || e.target.id === 'cbtc') { S.cost[e.target.id === 'cxau' ? 'xau' : 'btc'] = Math.max(0, +e.target.value || 0); save(); syncBg(); runAll(false); go(); paper(); } });
  });
}

/* ---------- keyboard ---------- */
addEventListener('keydown', e => {
  if (e.target.matches('input')) return;
  if (e.key === 'Escape') { setTool('cursor'); select(null); closeSheets(); }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && selId) { pushUndo(); drawings = drawings.filter(d => d.id !== selId); saveDrawings(); select(null); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if (e.altKey) { const m = { t: 'trend', h: 'hline', f: 'fib', r: 'rect', v: 'vline', l: 'long', s: 'short', m: 'measure', a: 'alert' }[e.key.toLowerCase()]; if (m) { e.preventDefault(); setTool(m); } }
});

/* ---------- boot ---------- */
$('#main').classList.toggle('noside', !S.side);
renderSyms(); renderTfs(); renderDrawbar(); renderHbtns();
makeMain();
feeds.XAU.connect(); feeds.BTC.connect(); fetch24h('XAU'); fetch24h('BTC');
load();
syncSubs();
{ const p = document.createElement('button'); p.id = 'newsPill'; p.dataset.h = 'news'; wrap.appendChild(p); }
loadNews(); setInterval(loadNews, 30 * 60e3); setInterval(newsTick, 20e3);
if (MP) {
  if (S.bg24 === undefined) enableBg(true); else { syncBg(); pullBg(); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pullBg(); });
}
if ('serviceWorker' in navigator && !NATIVE && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
window.__cx = { get NEWS() { return NEWS; }, set NEWS(v) { NEWS = v; }, newsTick, get fwd() { return fwd; }, openLab, openNews, S, get bars() { return bars; }, get eng() { return eng; }, chart, mon, runAlerts, syncSubs, get alerts() { return alerts; }, feeds };
})();
