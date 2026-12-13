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
  const R = { swings: [], breaks: [], obs: [], fvgs: [], eqs: [], bias: new Int8Array(b.length), range: null };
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
    for (let i = actEQ.length - 1; i >= 0; i--) { const e = actEQ[i]; if (e.b + L >= j) continue; if ((e.hi && x.high > e.price) || (!e.hi && x.low < e.price)) { e.swept = j; actEQ.splice(i, 1); } }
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
  const n = b.length, closed = n - 1;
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
  const fin = (s, j, ex, R) => { s.exitIdx = j; s.exit = ex; s.R = R; return true; };
  const start = Math.max(30, (cfg.len || 5) * 2 + 5);
  let zi = 0; const live = [];
  for (let i = start; i < closed; i++) {
    while (zi < zones.length && zones[zi].created < i) live.push(zones[zi++]);
    if (act) { if (resolve(act, i)) act = null; continue; }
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
      act = { dir, idx: i, entry: e, sl: e - dir * risk, sl0: e - dir * risk, tp1: e + dir * risk * cfg.rr1, tp2: e + dir * risk * cfg.rr2, risk, score: sc, reasons: rs, hit1: false, exitIdx: null, exit: null, R: null };
      sigs.push(act); break;
    }
  }
  if (act) { if (closed > act.idx) resolve(act, closed); if (act.exitIdx != null) act = null; }
  out.sigs = sigs; out.active = act;
  const done = sigs.filter(s => s.exitIdx != null);
  const wins = done.filter(s => s.R > 0), gw = wins.reduce((a, s) => a + s.R, 0), gl = -done.filter(s => s.R < 0).reduce((a, s) => a + s.R, 0);
  out.stats = { n: done.length, win: done.length ? wins.length / done.length : 0, net: gw - gl, pf: gl ? gw / gl : (gw ? Infinity : 0) };
  return out;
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

window.CX = { sma, ema, rma, rsi, atr, supertrend, IND, computeSMC, srLevels, runEngine, isPH, isPL, analyze };
})();
