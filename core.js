/* ChartX core: indicator math, Smart Money Concepts engine, auto levels, signal engine */
(() => {
'use strict';
const N = (n) => new Array(n).fill(null);
const cl = b => b.map(x => x.close);

function sma(a, n) { const o = N(a.length); let s = 0; const q = []; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; q.push(v); s += v; if (q.length > n) s -= q.shift(); if (q.length === n) o[i] = s / n; } return o; }
function emaK(a, n, k) { const o = N(a.length); let e = null, s = 0, c = 0; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v == null) continue; if (e === null) { s += v; c++; if (c === n) { e = s / n; o[i] = e; } } else { e = v * k + e * (1 - k); o[i] = e; } } return o; }
const ema = (a, n) => emaK(a, n, 2 / (n + 1));
const rma = (a, n) => emaK(a, n, 1 / n);
function wma(a, n) { const o = N(a.length); const d = n * (n + 1) / 2; for (let i = n - 1; i < a.length; i++) { let s = 0, ok = true; for (let j = 0; j < n; j++) { const v = a[i - j]; if (v == null) { ok = false; break; } s += v * (n - j); } if (ok) o[i] = s / d; } return o; }
function stdev(a, n) { const o = N(a.length); for (let i = n - 1; i < a.length; i++) { let s = 0, s2 = 0; for (let j = i - n + 1; j <= i; j++) { s += a[j]; s2 += a[j] * a[j]; } const m = s / n; o[i] = Math.sqrt(Math.max(0, s2 / n - m * m)); } return o; }
function highest(a, n) { const o = N(a.length); for (let i = n - 1; i < a.length; i++) { let m = -Infinity; for (let j = i - n + 1; j <= i; j++) if (a[j] != null && a[j] > m) m = a[j]; o[i] = m === -Infinity ? null : m; } return o; }
function lowest(a, n) { const o = N(a.length); for (let i = n - 1; i < a.length; i++) { let m = Infinity; for (let j = i - n + 1; j <= i; j++) if (a[j] != null && a[j] < m) m = a[j]; o[i] = m === Infinity ? null : m; } return o; }
function rsi(a, n) { const o = N(a.length); let ag = 0, al = 0; for (let i = 1; i < a.length; i++) { const d = a[i] - a[i - 1], g = d > 0 ? d : 0, l = d < 0 ? -d : 0; if (i <= n) { ag += g; al += l; if (i === n) { ag /= n; al /= n; o[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); } } else { ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; o[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); } } return o; }
const tr = b => b.map((x, i) => i ? Math.max(x.high - x.low, Math.abs(x.high - b[i - 1].close), Math.abs(x.low - b[i - 1].close)) : x.high - x.low);
const atr = (b, n) => rma(tr(b), n);
function supertrend(b, n, m) {
  const a = atr(b, n), v = N(b.length), d = new Array(b.length).fill(1);
  let up = null, dn = null, dir = 1;
  for (let i = 0; i < b.length; i++) {
    if (a[i] == null) continue;
    const hl = (b[i].high + b[i].low) / 2; let u = hl - m * a[i], l = hl + m * a[i];
    const pc = i ? b[i - 1].close : b[i].close;
    if (up !== null) { if (pc > up) u = Math.max(u, up); if (pc < dn) l = Math.min(l, dn); }
    if (up !== null) { if (dir === -1 && b[i].close > dn) dir = 1; else if (dir === 1 && b[i].close < up) dir = -1; }
    up = u; dn = l; v[i] = dir === 1 ? up : dn; d[i] = dir;
  }
  return { v, d };
}
function vwap(b, tz) { const o = []; let pv = 0, vv = 0, day = -1; for (const x of b) { const dd = Math.floor((x.time - tz) / 86400); if (dd !== day) { day = dd; pv = 0; vv = 0; } const tp = (x.high + x.low + x.close) / 3; pv += tp * x.volume; vv += x.volume; o.push(vv ? pv / vv : tp); } return o; }
function adx(b, n) {
  const pdm = [0], mdm = [0];
  for (let i = 1; i < b.length; i++) { const u = b[i].high - b[i - 1].high, d = b[i - 1].low - b[i].low; pdm.push(u > d && u > 0 ? u : 0); mdm.push(d > u && d > 0 ? d : 0); }
  const t = rma(tr(b), n), p = rma(pdm, n), m = rma(mdm, n);
  const pdi = t.map((x, i) => x ? 100 * p[i] / x : null), mdi = t.map((x, i) => x ? 100 * m[i] / x : null);
  const dx = pdi.map((x, i) => x == null || mdi[i] == null ? null : (x + mdi[i] ? 100 * Math.abs(x - mdi[i]) / (x + mdi[i]) : 0));
  return [rma(dx, n), pdi, mdi];
}

/* Indicator registry: pane 0 = on price, 1 = own pane */
const IND = {
  ema: { n: 'EMA', p: { len: 21 }, dc: ['#f3ba2f'], lines: ['EMA'], calc: (b, p) => [ema(cl(b), p.len)] },
  sma: { n: 'SMA', p: { len: 50 }, dc: ['#4ea1ff'], lines: ['SMA'], calc: (b, p) => [sma(cl(b), p.len)] },
  wma: { n: 'WMA', p: { len: 20 }, dc: ['#ff8a65'], lines: ['WMA'], calc: (b, p) => [wma(cl(b), p.len)] },
  vwap: { n: 'VWAP', p: {}, dc: ['#e0a2ff'], lines: ['VWAP'], calc: (b, p, tz) => [vwap(b, tz)] },
  bb: { n: 'Bollinger', p: { len: 20, mult: 2 }, dc: ['#4ea1ff', '#4ea1ff', '#4ea1ff'], lines: ['Basis', 'Upper', 'Lower'], calc: (b, p) => { const c = cl(b), m = sma(c, p.len), s = stdev(c, p.len); return [m, m.map((x, i) => x == null || s[i] == null ? null : x + p.mult * s[i]), m.map((x, i) => x == null || s[i] == null ? null : x - p.mult * s[i])]; } },
  st: { n: 'Supertrend', p: { len: 10, mult: 3 }, dc: ['#16c784'], lines: ['ST'], calc: (b, p) => { const r = supertrend(b, p.len, p.mult); const o = [r.v]; o.colors = r.d.map(x => x === 1 ? '#16c784' : '#ea3943'); return o; } },
  dc: { n: 'Donchian', p: { len: 20 }, dc: ['#26c6da', '#26c6da', '#26c6da'], lines: ['Upper', 'Mid', 'Lower'], calc: (b, p) => { const h = highest(b.map(x => x.high), p.len), l = lowest(b.map(x => x.low), p.len); return [h, h.map((x, i) => x == null ? null : (x + l[i]) / 2), l]; } },
  rsi: { n: 'RSI', pane: 1, p: { len: 14 }, dc: ['#b48cff'], lines: ['RSI'], levels: [70, 50, 30], calc: (b, p) => [rsi(cl(b), p.len)] },
  macd: { n: 'MACD', pane: 1, p: { fast: 12, slow: 26, sig: 9 }, dc: ['#4ea1ff', '#ff9f43', '#16c784'], lines: ['MACD', 'Signal', 'Hist'], hist: 2, calc: (b, p) => { const c = cl(b), f = ema(c, p.fast), s = ema(c, p.slow); const m = f.map((x, i) => x == null || s[i] == null ? null : x - s[i]); const g = ema(m, p.sig); return [m, g, m.map((x, i) => x == null || g[i] == null ? null : x - g[i])]; } },
  stoch: { n: 'Stoch RSI', pane: 1, p: { len: 14, k: 3, d: 3 }, dc: ['#4ea1ff', '#ff9f43'], lines: ['K', 'D'], levels: [80, 20], calc: (b, p) => { const r = rsi(cl(b), p.len); const hi = highest(r, p.len), lo = lowest(r, p.len); const st = r.map((x, i) => x == null || hi[i] == null ? null : (hi[i] - lo[i] ? 100 * (x - lo[i]) / (hi[i] - lo[i]) : 50)); const k = sma(st, p.k); return [k, sma(k, p.d)]; } },
  atr: { n: 'ATR', pane: 1, p: { len: 14 }, dc: ['#ff6b81'], lines: ['ATR'], calc: (b, p) => [atr(b, p.len)] },
  adx: { n: 'ADX', pane: 1, p: { len: 14 }, dc: ['#f3ba2f', '#16c784', '#ea3943'], lines: ['ADX', '+DI', '-DI'], levels: [25], calc: (b, p) => adx(b, p.len) },
};

function isPH(b, p, L) { const h = b[p].high; for (let k = p - L; k <= p + L; k++) { if (k === p) continue; if (b[k].high > h || (k > p && b[k].high === h)) return false; } return true; }
function isPL(b, p, L) { const l = b[p].low; for (let k = p - L; k <= p + L; k++) { if (k === p) continue; if (b[k].low < l || (k > p && b[k].low === l)) return false; } return true; }

/* Smart Money Concepts — no lookahead: a pivot is only used once it is confirmed (L bars later) */
function computeSMC(b, end, L, at) {
  const n = Math.min(end, b.length);
  const R = { swings: [], sweeps: [], breaks: [], obs: [], fvgs: [], eqs: [], bias: new Int8Array(b.length), range: null };
  let lastH = null, lastL = null, prevH = null, prevL = null, trend = 0;
  const actOB = [], actFV = [], actEQ = [];
  for (let j = 0; j < n; j++) {
    const x = b[j], A = at[j] || (x.high - x.low);
    const p = j - L;
    if (p >= L) {
      if (isPH(b, p, L)) {
        const sw = { idx: p, price: b[p].high, hi: true, broken: false, lab: prevH ? (b[p].high > prevH.price ? 'HH' : 'LH') : 'H' };
        if (prevH && Math.abs(sw.price - prevH.price) < 0.12 * (at[p] || A)) { const e = { hi: true, a: prevH.idx, b: p, price: Math.max(sw.price, prevH.price), swept: null }; R.eqs.push(e); actEQ.push(e); }
        prevH = sw; lastH = sw; R.swings.push(sw);
      }
      if (isPL(b, p, L)) {
        const sw = { idx: p, price: b[p].low, hi: false, broken: false, lab: prevL ? (b[p].low < prevL.price ? 'LL' : 'HL') : 'L' };
        if (prevL && Math.abs(sw.price - prevL.price) < 0.12 * (at[p] || A)) { const e = { hi: false, a: prevL.idx, b: p, price: Math.min(sw.price, prevL.price), swept: null }; R.eqs.push(e); actEQ.push(e); }
        prevL = sw; lastL = sw; R.swings.push(sw);
      }
    }
    if (lastL && !lastL.broken && !lastL.swept && x.low < lastL.price && x.close > lastL.price) { lastL.swept = true; R.sweeps.push({ dir: -1, idx: j, price: lastL.price, k: 'swing low' }); }
    if (lastH && !lastH.broken && !lastH.swept && x.high > lastH.price && x.close < lastH.price) { lastH.swept = true; R.sweeps.push({ dir: 1, idx: j, price: lastH.price, k: 'swing high' }); }
    let brk = 0;
    if (lastH && !lastH.broken && x.close > lastH.price) {
      lastH.broken = true; R.breaks.push({ type: trend === -1 ? 'CHoCH' : 'BOS', dir: 1, from: lastH.idx, to: j, price: lastH.price }); trend = 1; brk = 1;
      let k0 = lastH.idx, mn = Infinity; for (let k = lastH.idx; k < j; k++) if (b[k].low < mn) { mn = b[k].low; k0 = k; }
      const o = { dir: 1, idx: k0, top: b[k0].high, bottom: b[k0].low, created: j, mit: null }; R.obs.push(o); actOB.push(o);
    }
    if (lastL && !lastL.broken && x.close < lastL.price) {
      lastL.broken = true; R.breaks.push({ type: trend === 1 ? 'CHoCH' : 'BOS', dir: -1, from: lastL.idx, to: j, price: lastL.price }); trend = -1; brk = -1;
      let k0 = lastL.idx, mx = -Infinity; for (let k = lastL.idx; k < j; k++) if (b[k].high > mx) { mx = b[k].high; k0 = k; }
      const o = { dir: -1, idx: k0, top: b[k0].high, bottom: b[k0].low, created: j, mit: null }; R.obs.push(o); actOB.push(o);
    }
    if (j >= 2) {
      const a2 = b[j - 2];
      if (x.low > a2.high && x.low - a2.high > 0.15 * A) { const f = { dir: 1, idx: j - 2, top: x.low, bottom: a2.high, created: j, fill: null }; R.fvgs.push(f); actFV.push(f); }
      else if (x.high < a2.low && a2.low - x.high > 0.15 * A) { const f = { dir: -1, idx: j - 2, top: a2.low, bottom: x.high, created: j, fill: null }; R.fvgs.push(f); actFV.push(f); }
    }
    for (let i = actOB.length - 1; i >= 0; i--) { const o = actOB[i]; if (o.created >= j) continue; if ((o.dir > 0 && x.close < o.bottom) || (o.dir < 0 && x.close > o.top)) { o.mit = j; actOB.splice(i, 1); } }
    for (let i = actFV.length - 1; i >= 0; i--) { const f = actFV[i]; if (f.created >= j) continue; if ((f.dir > 0 && x.low <= f.bottom) || (f.dir < 0 && x.high >= f.top)) { f.fill = j; actFV.splice(i, 1); } }
    for (let i = actEQ.length - 1; i >= 0; i--) { const e = actEQ[i]; if (e.b + L >= j) continue; if ((e.hi && x.high > e.price) || (!e.hi && x.low < e.price)) { e.swept = j; actEQ.splice(i, 1); R.sweeps.push({ dir: e.hi ? 1 : -1, idx: j, price: e.price, k: e.hi ? 'EQH' : 'EQL' }); } }
    R.bias[j] = trend; if (brk) R.bias[j] = brk;
  }
  const w = Math.min(n, 150); let hi = -Infinity, lo = Infinity, hiI = 0, loI = 0;
  for (let i = n - w; i < n; i++) { if (b[i].high > hi) { hi = b[i].high; hiI = i; } if (b[i].low < lo) { lo = b[i].low; loI = i; } }
  if (n > 10) R.range = { hi, lo, start: Math.min(hiI, loI) };
  return R;
}

/* Auto support / resistance: clustered pivots */
function srLevels(b, at) {
  const n = b.length; if (n < 50) return [];
  const L = n > 600 ? 10 : 6, A = at[n - 1] || 0, pts = [];
  for (let p = L; p < n - L; p++) { if (isPH(b, p, L)) pts.push(b[p].high); if (isPL(b, p, L)) pts.push(b[p].low); }
  pts.sort((x, y) => x - y);
  const cs = [];
  for (const v of pts) { const c = cs[cs.length - 1]; if (c && v - c.max <= A * 0.4) { c.sum += v; c.n++; c.max = v; } else cs.push({ sum: v, n: 1, min: v, max: v }); }
  const px = b[n - 1].close;
  const lv = cs.filter(c => c.n >= 2).map(c => ({ p: c.sum / c.n, n: c.n, lo: c.min, hi: c.max }));
  const up = lv.filter(l => l.p > px).sort((a, c) => a.p - c.p).slice(0, 3);
  const dn = lv.filter(l => l.p <= px).sort((a, c) => c.p - a.p).slice(0, 3);
  return [...up.map((l, i) => ({ ...l, k: 'R' + (i + 1) })), ...dn.map((l, i) => ({ ...l, k: 'S' + (i + 1) }))];
}

/* Signal engine: confluence of trend, SMC structure, zone rejection, momentum. Uses closed bars only. */
function runEngine(b, cfg) {
  const n = b.length, closed = cfg.allClosed ? n : n - 1;
  const out = { sigs: [], active: null, smc: null, stats: null, atr: null };
  if (n < 60) return out;
  const C = cl(b), at = atr(b, 14), e50 = ema(C, 50), e200 = ema(C, Math.min(200, Math.floor(n / 3))), r = rsi(C, 14), st = supertrend(b, 10, 3).d;
  const smc = computeSMC(b, closed, cfg.len || 5, at);
  out.smc = smc; out.atr = at;
  const brkAt = new Map(); smc.breaks.forEach(x => brkAt.set(x.to, x));
  const zones = [...smc.obs.map(o => ({ ...o, k: 'OB', end: o.mit })), ...smc.fvgs.map(f => ({ ...f, k: 'FVG', end: f.fill }))].sort((a, c) => a.created - c.created);
  let act = null; const sigs = [];
  const resolve = (s, j) => {
    const x = b[j];
    if (s.dir > 0) {
      if (!s.hit1) { if (x.low <= s.sl) return fin(s, j, 'SL', -1); if (x.high >= s.tp2) return fin(s, j, 'TP2', 0.5 * cfg.rr1 + 0.5 * cfg.rr2); if (x.high >= s.tp1) { s.hit1 = true; s.hit1Idx = j; } }
      else { if (x.low <= s.entry) return fin(s, j, 'BE', 0.5 * cfg.rr1); if (x.high >= s.tp2) return fin(s, j, 'TP2', 0.5 * cfg.rr1 + 0.5 * cfg.rr2); }
    } else {
      if (!s.hit1) { if (x.high >= s.sl) return fin(s, j, 'SL', -1); if (x.low <= s.tp2) return fin(s, j, 'TP2', 0.5 * cfg.rr1 + 0.5 * cfg.rr2); if (x.low <= s.tp1) { s.hit1 = true; s.hit1Idx = j; } }
      else { if (x.high >= s.entry) return fin(s, j, 'BE', 0.5 * cfg.rr1); if (x.low <= s.tp2) return fin(s, j, 'TP2', 0.5 * cfg.rr1 + 0.5 * cfg.rr2); }
    }
    return false;
  };
  // trading cost (spread + commission + slippage) in price units, charged once per trade, expressed in R
  const costOf = s => (cfg.cost || 0) + s.entry * (cfg.costPct || 0) / 100;
  const fin = (s, j, ex, R) => { s.exitIdx = j; s.exit = ex; s.gross = R; s.costR = costOf(s) / s.risk; s.R = R - s.costR; return true; };
  const start = Math.max(30, (cfg.len || 5) * 2 + 5);
  let zi = 0; const live = [], open = [];
  for (let i = start; i < closed; i++) {
    while (zi < zones.length && zones[zi].created < i) live.push(zones[zi++]);
    // every open trade is resolved on its own, so noBlock mode does not drop overlapping trades
    for (let q = open.length - 1; q >= 0; q--) if (resolve(open[q], i)) open.splice(q, 1);
    act = open.length ? open[open.length - 1] : null;
    if (act && !cfg.noBlock) continue;
    const A = at[i]; if (!A || e200[i] == null) continue;
    const x = b[i];
    for (const dir of [1, -1]) {
      const rs = []; let trig = 0;
      const trend = dir > 0 ? (x.close > e200[i] && e50[i] > e50[i - 5]) : (x.close < e200[i] && e50[i] < e50[i - 5]);
      const bias = smc.bias[i] === dir;
      const bk = brkAt.get(i);
      if (bk && bk.dir === dir) { trig++; rs.push(`${bk.type} ${dir > 0 ? 'bullish' : 'bearish'} break`); }
      for (let q = live.length - 1; q >= 0 && q >= live.length - 40; q--) {
        const z = live[q]; if (z.dir !== dir) continue; if (z.end != null && z.end <= i) continue; if (i - z.created > 300) continue;
        if (dir > 0 && x.low <= z.top && x.low >= z.bottom - 0.25 * A && x.close > x.open && x.close > (z.top + z.bottom) / 2) { trig++; rs.push(`Rejection from bullish ${z.k}`); break; }
        if (dir < 0 && x.high >= z.bottom && x.high <= z.top + 0.25 * A && x.close < x.open && x.close < (z.top + z.bottom) / 2) { trig++; rs.push(`Rejection from bearish ${z.k}`); break; }
      }
      if (st[i] === dir && st[i - 1] === -dir) { trig++; rs.push('Supertrend flip'); }
      if (!trig) continue;
      let sc = trig;
      if (trend) { sc++; rs.push(dir > 0 ? 'Above EMA 200, EMA 50 rising' : 'Below EMA 200, EMA 50 falling'); }
      if (bias) { sc++; rs.push(`SMC bias ${dir > 0 ? 'bullish' : 'bearish'}`); }
      const mom = dir > 0 ? (r[i] > 50 && r[i] < 72) : (r[i] < 50 && r[i] > 28);
      if (mom) { sc++; rs.push(`RSI ${r[i].toFixed(0)} momentum`); }
      if (sc < cfg.sens) continue;
      let lo = Infinity, hi = -Infinity; for (let k = i - 4; k <= i; k++) { lo = Math.min(lo, b[k].low); hi = Math.max(hi, b[k].high); }
      let risk = dir > 0 ? x.close - (lo - 0.2 * A) : (hi + 0.2 * A) - x.close;
      risk = Math.min(Math.max(risk, 0.6 * A), 3 * A);
      const e = x.close;
      act = { dir, idx: i, entry: e, sl: e - dir * risk, sl0: e - dir * risk, tp1: e + dir * risk * cfg.rr1, tp2: e + dir * risk * cfg.rr2, risk, score: sc, grade: sc >= 5 ? 'A+' : sc >= 4 ? 'A' : sc >= 3 ? 'B' : 'C', reasons: rs, hit1: false, exitIdx: null, exit: null, R: null };
      sigs.push(act); open.push(act); break;
    }
  }
  if (!cfg.allClosed) for (let q = open.length - 1; q >= 0; q--) if (closed > open[q].idx && resolve(open[q], closed)) open.splice(q, 1);
  act = open.length ? open[open.length - 1] : null;
  out.sigs = sigs; out.active = act;
  out.stats = tradeStats(sigs.filter(s => s.exitIdx != null));
  return out;
}

/* Honest trade statistics: R after costs, outcome split, drawdown */
function tradeStats(done) {
  const wins = done.filter(s => s.R > 0), gw = wins.reduce((a, s) => a + s.R, 0), gl = -done.filter(s => s.R < 0).reduce((a, s) => a + s.R, 0);
  let eq = 0, pk = 0, dd = 0; const curve = [0];
  for (const s of done) { eq += s.R; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); curve.push(eq); }
  const cnt = k => done.filter(s => s.exit === k).length;
  return { n: done.length, win: done.length ? wins.length / done.length : 0, net: gw - gl, pf: gl ? gw / gl : (gw ? Infinity : 0), avg: done.length ? (gw - gl) / done.length : 0,
    tp2: cnt('TP2'), be: cnt('BE'), sl: cnt('SL'), dd, curve, cost: done.reduce((a, s) => a + (s.costR || 0), 0) };
}

/* Timeframe read: trend, structure, momentum → score -100..100 (closed bars only) */
function analyze(b, len) {
  const n = b.length; if (n < 60) return null;
  const c = b.slice(0, -1), m = c.length, C = cl(c);
  const e20 = ema(C, 20), e50 = ema(C, 50), e200 = ema(C, Math.min(200, Math.floor(m / 2))), r = rsi(C, 14), at = atr(c, 14), st = supertrend(c, 10, 3).d;
  const smc = computeSMC(c, m, len || 5, at), i = m - 1, px = C[i];
  const emaS = (px > e50[i] ? 1 : -1) + (e50[i] > (e200[i] ?? e50[i]) ? 1 : -1) + (e20[i] > e20[i - 3] ? 1 : -1);
  const bias = smc.bias[i] || 0, sd = st[i], rv = r[i];
  const mom = rv > 55 ? 1 : rv < 45 ? -1 : 0;
  const score = Math.round((emaS / 3) * 35 + bias * 30 + sd * 20 + mom * 15);
  const lastBrk = smc.breaks[smc.breaks.length - 1];
  return { score, ema: emaS, bias, st: sd, rsi: rv, atr: at[i], atrPct: at[i] / px * 100, atrAvg: sma(at.map(x => x ?? 0), 50)[i], px, smc, lastBrk, e50: e50[i], e200: e200[i] };
}

/* ---------- fixed setups under live paper test. Rules are frozen: changing them makes the record meaningless ---------- */
const PAPER_START = Date.UTC(2026, 11, 25, 16) / 1000;
const trendUp = (c, i) => c.C()[i] > c.E(200)[i] && c.E(50)[i] > c.E(200)[i], trendDn = (c, i) => c.C()[i] < c.E(200)[i] && c.E(50)[i] < c.E(200)[i];
/* Trend on a higher timeframe, read from its last candle closed by time t. c.htf = { '1h': bars, '4h': bars } is attached by the caller. */
function htfTrend(c, tf, t) {
  const b = c.htf && c.htf[tf]; if (!b || b.length < 210) return 0;
  const sec = tf === '4h' ? 14400 : 3600, d = c.g('htf' + tf, () => { const C = cl(b), a = ema(C, 50), e = ema(C, 200); return C.map((x, i) => e[i] == null ? 0 : x > e[i] && a[i] > e[i] ? 1 : x < e[i] && a[i] < e[i] ? -1 : 0); });
  let lo = 0, hi = b.length; while (lo < hi) { const m = (lo + hi) >> 1; if (b[m].time + sec <= t) lo = m + 1; else hi = m; }
  return lo ? d[lo - 1] : 0;
}
/* A+ filtered: score 5+, 1h and 4h trend agree, signal candle body under 1 ATR */
const APLUS_START = Date.UTC(2026, 11, 26, 12) / 1000, TFS_SEC = { '1m': 60, '5m': 300, '15m': 900 };
const aplus = (n, sym, tf, sl, tp, need, bt, warn) => ({ n, sym, tf, sl, tp, need, bt, warn, start: APLUS_START, htf: true, rule: 'A+ signal + 1h aur 4h trend same direction + candle 1 ATR se chhoti',
  sig(c, i) {
    const s = c.g('aplus', () => new Map(runEngine(c.b, { sens: 5, rr1: 1.5, rr2: 3, len: 5, allClosed: true, noBlock: true }).sigs.map(x => [x.idx, x]))).get(i); if (!s) return 0;
    const x = c.b[i], t = x.time + TFS_SEC[tf]; if (Math.abs(x.close - x.open) >= c.at()[i]) return 0;
    return htfTrend(c, '1h', t) === s.dir && htfTrend(c, '4h', t) === s.dir ? s.dir : 0; },
  why: (c, i) => { const s = c.g('aplus').get(i); return `1h aur 4h trend ${s.dir > 0 ? 'upar' : 'neeche'}, ` + s.reasons.join(', '); } });
const needsHtf = a => a.conds.some(q => q.t === 'setup' && SETUPS[(q.p || {}).setup] && SETUPS[(q.p || {}).setup].htf);
const SETUPS = {
  /* Always in the trend: a new trade as soon as the last one ends. Which bar comes next depends on where the replay began,
     so alerts restart it on a fixed time grid (chain) instead of at the edge of the loaded window. */
  gold_ride: { n: 'Gold 1h Trend Rider', sh: 'Trend 1h', best: true, sym: 'XAU', tf: '1h', sl: 4, tp: 0.3, need: 0.77, bt: 0.82, start: Date.UTC(2026, 11, 26, 12) / 1000, htf: true, chain: 250,
    rule: '1h aur 4h trend (EMA 50/200) same direction mein ho, to trend ki taraf entry. Ek time pe ek hi trade.',
    sig(c, i) { const d = trendUp(c, i) ? 1 : trendDn(c, i) ? -1 : 0; return d && htfTrend(c, '4h', c.b[i].time + 3600) === d ? d : 0; },
    why: (c, i) => `1h aur 4h dono trend ${trendUp(c, i) ? 'upar' : 'neeche'}` },
  ap_xau15: { ...aplus('A+ Gold 15m', 'XAU', '15m', 6, 0.5, 0.68, 0.77, ''), sh: 'A+ 15m', best: true },
  ap_xau5: { ...aplus('A+ Gold 5m', 'XAU', '5m', 4, 0.3, 0.82, 0.84, 'Backtest mein munafa lagbhag zero tha.'), sh: 'A+ 5m', best: true },
  ap_btc15: aplus('A+ BTC 15m', 'BTC', '15m', 6, 0.5, 0.70, 0.65, 'Backtest mein loss tha. Sirf seekhne ke liye.'),
  ap_xau1: aplus('A+ Gold 1m', 'XAU', '1m', 4, 0.2, 0.92, 0.77, 'Backtest mein loss tha. Sirf seekhne ke liye.'),
  ap_btc1: aplus('A+ BTC 1m', 'BTC', '1m', 4, 0.2, 1.2, 0.83, 'Backtest mein loss tha. Sirf seekhne ke liye.'),
  gold_dip: { n: 'Gold 1h trend dip', sh: 'Dip 1h', best: true, start: PAPER_START, chain: 250, sym: 'XAU', tf: '1h', sl: 4, tp: 0.3, need: 0.775, bt: 0.82, rule: 'Trend (EMA 50/200) ke saath, RSI 14 ka dip: 40 se neeche BUY, 60 se upar SELL',
    sig(c, i) { const r = c.g('rsi14', () => rsi(c.C(), 14))[i]; return r < 40 && trendUp(c, i) ? 1 : r > 60 && trendDn(c, i) ? -1 : 0; },
    why: (c, i) => { const r = c.g('rsi14').at(i).toFixed(0); return trendUp(c, i) ? `1h trend upar, RSI ${r} tak dip aaya` : `1h trend neeche, RSI ${r} tak uchhla`; } },
  btc_ema5: { n: 'BTC 1h EMA 5 continuation', sh: 'EMA 5 1h', best: true, start: PAPER_START, chain: 250, sym: 'BTC', tf: '1h', sl: 4, tp: 0.5, need: 0.685, bt: 0.70, rule: 'Trend (EMA 50/200) ke saath, EMA 5 touch ke baad continuation candle',
    sig(c, i) { const r = COND.ema_pullback.f(c, i, { len: 5, dir: 'both' }); return !r ? 0 : r.dir > 0 ? (trendUp(c, i) ? 1 : 0) : (trendDn(c, i) ? -1 : 0); },
    why: (c, i) => `1h trend ${trendUp(c, i) ? 'upar' : 'neeche'}, EMA 5 chhoo kar candle trend ki taraf band hui` },
};
/* Replays a setup over closed bars from bar i0: one trade at a time, stop checked before target. Risk = sl x ATR, target = tp x risk. */
function simSetup(c, key, i0, cost, costPct) {
  const d = SETUPS[key], b = c.b, at = c.at(), out = []; let o = null;
  for (let i = i0; i < b.length; i++) {
    if (o) {
      const x = b[i], L = o.dir > 0; let g = null;
      if (L ? x.low <= o.sl : x.high >= o.sl) { const f = L ? Math.min(o.sl, x.open) : Math.max(o.sl, x.open); g = (f - o.entry) * o.dir / o.risk; o.exit = 'SL'; }
      else if (L ? x.high >= o.tp : x.low <= o.tp) { g = d.tp; o.exit = 'TP'; }
      if (g != null) { o.exitIdx = i; o.costR = ((cost || 0) + o.entry * (costPct || 0) / 100) / o.risk; o.R = g - o.costR; o = null; }
      continue;
    }
    const dir = at[i] ? d.sig(c, i) : 0; if (!dir) continue;
    const e = b[i].close, risk = d.sl * at[i];
    o = { idx: i, t: b[i].time - (c.tz || 0), dir, entry: e, risk, sl: e - dir * risk, tp: e + dir * risk * d.tp, exit: null, R: null, why: d.why ? d.why(c, i) : '' }; out.push(o);
  }
  return out;
}
const chainStart = (d, t) => { if (!d.chain) return d.start; const g = d.chain * 3600; return Math.max(d.start, (Math.floor(t / g) - 1) * g); };
const paperIdx = (b, tz, warm, start) => { const k = b.findIndex(x => x.time - (tz || 0) >= (start || PAPER_START)); return k < 0 ? b.length : Math.max(warm, k); };

/* ---------- alert conditions: each returns false or { dir, msg } for closed bar i ---------- */
function actx(b, tz, len) {
  const m = {}, g = (k, f) => (k in m ? m[k] : (m[k] = f()));
  const c = { b, tz, len: len || 5, g, C: () => g('C', () => cl(b)), at: () => g('at', () => atr(b, 14)), E: n => g('e' + n, () => ema(c.C(), n)), smc: () => g('smc', () => computeSMC(b, b.length, c.len, c.at())) };
  return c;
}
const up = x => x.close > x.open, dn = x => x.close < x.open;
const okDir = (p, d) => !p.dir || p.dir === 'both' || (p.dir === 'up') === (d > 0);
const f2 = v => Math.abs(v) >= 1000 ? v.toFixed(1) : v.toFixed(2);
const COND = {
  sweep_choch: { n: 'Liquidity sweep → CHoCH', p: { dir: 'both', win: 20 }, f(c, i, p) {
    const s = c.smc(), br = s.breaks.find(x => x.to === i && x.type === 'CHoCH'); if (!br || !okDir(p, br.dir)) return false;
    const sw = s.sweeps.filter(w => w.dir === -br.dir && w.idx <= i && w.idx >= i - p.win).pop(); if (!sw) return false;
    return { dir: br.dir, msg: `${br.dir > 0 ? 'Bullish' : 'Bearish'} CHoCH at ${f2(br.price)} after ${sw.k} sweep ${f2(sw.price)}` }; } },
  sweep: { n: 'Liquidity sweep', p: { dir: 'both' }, f(c, i, p) { const w = c.smc().sweeps.find(x => x.idx === i); if (!w || !okDir(p, -w.dir)) return false; return { dir: -w.dir, msg: `${w.dir > 0 ? 'Buy-side' : 'Sell-side'} liquidity swept (${w.k} ${f2(w.price)})` }; } },
  structure: { n: 'BOS / CHoCH', p: { type: 'any', dir: 'both' }, f(c, i, p) { const br = c.smc().breaks.find(x => x.to === i); if (!br || (p.type !== 'any' && br.type !== p.type) || !okDir(p, br.dir)) return false; return { dir: br.dir, msg: `${br.type} ${br.dir > 0 ? 'bullish' : 'bearish'} at ${f2(br.price)}` }; } },
  ema_cross: { n: 'Price crosses EMA', p: { len: 5, dir: 'both' }, f(c, i, p) { const e = c.E(p.len), C = c.C(); if (e[i] == null || e[i - 1] == null) return false; const d = C[i - 1] <= e[i - 1] && C[i] > e[i] ? 1 : C[i - 1] >= e[i - 1] && C[i] < e[i] ? -1 : 0; if (!d || !okDir(p, d)) return false; return { dir: d, msg: `Price crossed ${d > 0 ? 'above' : 'below'} EMA ${p.len} (${f2(e[i])})` }; } },
  ema_ema: { n: 'EMA crosses EMA', p: { fast: 9, slow: 21, dir: 'both' }, f(c, i, p) { const a = c.E(p.fast), b = c.E(p.slow); if (a[i - 1] == null || b[i - 1] == null) return false; const d = a[i - 1] <= b[i - 1] && a[i] > b[i] ? 1 : a[i - 1] >= b[i - 1] && a[i] < b[i] ? -1 : 0; if (!d || !okDir(p, d)) return false; return { dir: d, msg: `EMA ${p.fast} crossed ${d > 0 ? 'above' : 'below'} EMA ${p.slow}` }; } },
  ema_pullback: { n: 'EMA touch continuation', p: { len: 5, dir: 'both' }, f(c, i, p) {
    if (i < 3) return false; const b = c.b, e = c.E(p.len), tol = 0.05 * (c.at()[i] || 0); if (e[i - 1] == null) return false;
    const x0 = b[i - 2], x1 = b[i - 1], x2 = b[i];
    if (okDir(p, -1) && dn(x0) && up(x1) && x1.high >= e[i - 1] - tol && dn(x2) && x2.close < x1.low && x2.close < e[i]) return { dir: -1, msg: `Red → green touched EMA ${p.len} → red continuation down` };
    if (okDir(p, 1) && up(x0) && dn(x1) && x1.low <= e[i - 1] + tol && up(x2) && x2.close > x1.high && x2.close > e[i]) return { dir: 1, msg: `Green → red touched EMA ${p.len} → green continuation up` };
    return false; } },
  rsi: { n: 'RSI crosses level', p: { len: 14, level: 30, dir: 'down' }, f(c, i, p) { const r = c.g('rsi' + p.len, () => rsi(c.C(), p.len)); if (r[i - 1] == null) return false; const d = r[i - 1] <= p.level && r[i] > p.level ? 1 : r[i - 1] >= p.level && r[i] < p.level ? -1 : 0; if (!d || !okDir(p, d)) return false; return { dir: d, msg: `RSI ${p.len} crossed ${d > 0 ? 'above' : 'below'} ${p.level} (${r[i].toFixed(1)})` }; } },
  st_flip: { n: 'Supertrend flip', p: { len: 10, mult: 3, dir: 'both' }, f(c, i, p) { const d = c.g('st' + p.len + p.mult, () => supertrend(c.b, p.len, p.mult).d); if (d[i] === d[i - 1] || !okDir(p, d[i])) return false; return { dir: d[i], msg: `Supertrend flipped ${d[i] > 0 ? 'bullish' : 'bearish'}` }; } },
  macd: { n: 'MACD cross', p: { dir: 'both' }, f(c, i, p) { const [m, g] = c.g('macd', () => IND.macd.calc(c.b, IND.macd.p)); if (m[i - 1] == null || g[i - 1] == null) return false; const d = m[i - 1] <= g[i - 1] && m[i] > g[i] ? 1 : m[i - 1] >= g[i - 1] && m[i] < g[i] ? -1 : 0; if (!d || !okDir(p, d)) return false; return { dir: d, msg: `MACD crossed ${d > 0 ? 'above' : 'below'} signal` }; } },
  zone: { n: 'Price enters OB / FVG', p: { zone: 'any', dir: 'both' }, f(c, i, p) {
    const s = c.smc(), b = c.b, x = b[i], pv = b[i - 1];
    const zs = [...(p.zone !== 'FVG' ? s.obs.map(o => ({ ...o, k: 'OB', end: o.mit })) : []), ...(p.zone !== 'OB' ? s.fvgs.map(f => ({ ...f, k: 'FVG', end: f.fill })) : [])];
    for (const z of zs) { if (z.created >= i || (z.end != null && z.end < i) || !okDir(p, z.dir)) continue; const inN = x.low <= z.top && x.high >= z.bottom, inP = pv.low <= z.top && pv.high >= z.bottom; if (inN && !inP) return { dir: z.dir, msg: `Price entered ${z.dir > 0 ? 'bullish' : 'bearish'} ${z.k} ${f2(z.bottom)}–${f2(z.top)}` }; }
    return false; } },
  pdhl: { n: 'PDH / PDL break', p: { dir: 'both' }, f(c, i, p) {
    const b = c.b, day = t => Math.floor((t - c.tz) / 86400), d0 = day(b[i].time); let hi = -Infinity, lo = Infinity, k = i;
    while (k >= 0 && day(b[k].time) === d0) k--; if (k < 0) return false; const d1 = day(b[k].time); let seen = 0;
    while (k >= 0 && day(b[k].time) === d1) { hi = Math.max(hi, b[k].high); lo = Math.min(lo, b[k].low); k--; seen++; }
    if (k < 0 && seen < 3) return false;
    const pc = b[i - 1].close, cc = b[i].close;
    if (okDir(p, 1) && pc <= hi && cc > hi) return { dir: 1, msg: `Closed above PDH ${f2(hi)}` };
    if (okDir(p, -1) && pc >= lo && cc < lo) return { dir: -1, msg: `Closed below PDL ${f2(lo)}` };
    return false; } },
  signal: { n: (typeof window !== 'undefined' && window.CX_ROLE === 'admin') ? 'ChartX signal' : 'High-confluence setup', p: { grade: 'A+', dir: 'both' }, f(c, i, p) {
    const e = c.g('eng', () => runEngine(c.b.slice(0, i + 1), { sens: 2, rr1: 1.5, rr2: 3, len: c.len, allClosed: true, noBlock: true }));
    const s = e.sigs.find(x => x.idx === i); if (!s || !okDir(p, s.dir)) return false;
    const rank = { 'A+': 4, A: 3, B: 2, C: 1 }; if (rank[s.grade] < rank[p.grade]) return false;
    if (typeof window !== 'undefined' && window.CX_ROLE === 'admin') return { dir: s.dir, sig: { dir: s.dir, entry: s.entry, sl: s.sl, tp1: s.tp1, tp2: s.tp2, risk: s.risk, grade: s.grade, score: s.score }, msg: `${s.grade} ${s.dir > 0 ? 'BUY' : 'SELL'} · entry ${f2(s.entry)} · SL ${f2(s.sl)} · TP ${f2(s.tp2)}` };
    return { dir: s.dir, msg: `${s.dir > 0 ? 'Bullish' : 'Bearish'} confluence ${s.score} · ${s.reasons.slice(0, 3).join(', ')}` }; } },
  setup: { n: 'Paper-test setup', admin: true, p: { setup: 'gold_dip' }, f(c, i, p) {
    if (!SETUPS[p.setup]) return false;
    const s = c.g('setup' + p.setup, () => simSetup(c, p.setup, paperIdx(c.b, c.tz, 400, chainStart(SETUPS[p.setup], c.b[i].time - (c.tz || 0))))).find(x => x.idx === i || x.exitIdx === i); if (!s) return false;
    const D = SETUPS[p.setup], side = s.dir > 0 ? 'BUY' : 'SELL', win = s.exit === 'TP';
    if (s.idx !== i) return { dir: 0, title: `${win ? '✅ TP hit' : '❌ SL hit'} · ${D.n} ${side}`, msg: `${s.R >= 0 ? '+' : ''}${s.R.toFixed(2)}R · entry ${f2(s.entry)} → ${win ? 'TP ' + f2(s.tp) : 'SL ' + f2(s.sl)}\nLiya kyun tha: ${s.why}` };
    return { dir: s.dir, title: `${s.dir > 0 ? '▲' : '▼'} ${side} · ${D.n}`, msg: `Kyun: ${s.why}\nEntry ${f2(s.entry)} · SL ${f2(s.sl)} · TP ${f2(s.tp)}\nPaper signal` }; } },
  trend: { n: 'Filter: trend', filter: true, p: { dir: 'up' }, f(c, i, p) { const C = c.C(), a = c.E(50), b = c.E(200); if (b[i] == null) return false; const d = C[i] > b[i] && a[i] > b[i] ? 1 : C[i] < b[i] && a[i] < b[i] ? -1 : 0; return d && okDir(p, d) ? { dir: d, msg: `Trend ${d > 0 ? 'up' : 'down'} (EMA 50/200)` } : false; } },
  pd: { n: 'Filter: premium / discount', filter: true, p: { zone: 'discount' }, f(c, i, p) { const r = c.smc().range; if (!r) return false; const pct = (c.b[i].close - r.lo) / ((r.hi - r.lo) || 1); const ok = p.zone === 'discount' ? pct < 0.5 : pct > 0.5; return ok ? { dir: 0, msg: `In ${p.zone} (${(pct * 100).toFixed(0)}% of range)` } : false; } },
  session: { n: 'Filter: session', filter: true, p: { s: 'london_ny' }, f(c, i, p) { const h = ((((c.b[i].time - c.tz) % 86400) + 86400) % 86400) / 3600; const L = h >= 7 && h < 16, N = h >= 13 && h < 22, A = h < 8; const ok = p.s === 'london_ny' ? (L || N) : p.s === 'london' ? L : p.s === 'ny' ? N : A; return ok ? { dir: 0, msg: '' } : false; } },
};
function evalAlert(c, i, conds) {
  const parts = []; let dir = 0, sig = null, title = '';
  for (const q of conds) { const d = COND[q.t]; if (!d) return false; const r = d.f(c, i, { ...d.p, ...q.p }); if (!r) return false; if (r.msg) parts.push(r.msg); if (r.dir) dir = dir || r.dir; if (r.sig) sig = r.sig; if (r.title) title = r.title; }
  return { dir, msg: parts.join(' · '), sig, title };
}

function vprofile(b, i0, i1, rows) {
  let hi = -Infinity, lo = Infinity;
  for (let i = i0; i <= i1; i++) { if (b[i].high > hi) hi = b[i].high; if (b[i].low < lo) lo = b[i].low; }
  if (!(hi > lo)) return null;
  const step = (hi - lo) / rows, bins = Array.from({ length: rows }, (_, k) => ({ lo: lo + k * step, hi: lo + (k + 1) * step, v: 0, up: 0 }));
  for (let i = i0; i <= i1; i++) {
    const x = b[i], r0 = Math.min(rows - 1, Math.floor((x.low - lo) / step)), r1 = Math.min(rows - 1, Math.floor((x.high - lo) / step)), sh = (x.volume || 0) / (r1 - r0 + 1), up = x.close >= x.open;
    for (let r = r0; r <= r1; r++) { bins[r].v += sh; if (up) bins[r].up += sh; }
  }
  let poc = 0, tot = 0; bins.forEach((x, k) => { tot += x.v; if (x.v > bins[poc].v) poc = k; });
  let a = poc, z = poc, acc = bins[poc].v;
  while (acc < tot * 0.7 && (a > 0 || z < rows - 1)) { const dn = a > 0 ? bins[a - 1].v : -1, upv = z < rows - 1 ? bins[z + 1].v : -1; if (upv >= dn) acc += bins[++z].v; else acc += bins[--a].v; }
  return { bins, poc, max: bins[poc].v, vah: bins[z].hi, val: bins[a].lo, pocPx: (bins[poc].lo + bins[poc].hi) / 2 };
}
window.CX = { APLUS_START, needsHtf, SETUPS, PAPER_START, simSetup, paperIdx, vprofile, COND, actx, evalAlert, sma, ema, rma, rsi, atr, supertrend, IND, computeSMC, srLevels, runEngine, tradeStats, isPH, isPL, analyze };
})();
