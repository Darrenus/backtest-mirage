// Pure rules for 回测幻境 / Backtest Mirage. No DOM, no Math.random, no Date.
// The market is a deterministic function of the seed: a factor model with persistent,
// hidden per-stock drift (the real, weak momentum edge), idiosyncratic noise and sudden
// blow-ups that delist a stock. Every number on screen is computed from those prices.
// The four classic backtest traps are real switches of the backtest engine:
//   lookahead  – the signal includes today's close and the trade earns today's return
//   survivors  – the universe drops every stock that later blew up
//   no costs   – turnover is free
//   overfit    – noise filters and a grid search tuned on the same history
// Going live always trades tomorrow, always pays costs and can never see the future.
(() => {
  const N = 40, PRE = 120, IS = 500, OOS = 250, T = PRE + IS + OOS;
  const COST = 0.0015;              // one-way cost per unit of turnover (fees + slippage)
  const BASE_CAPITAL = 1000;        // 万元 raised per unit of backtest Sharpe
  const TARGET = 50;                // 万元 live profit needed to keep the fund
  const PROMISE = 0.7;              // live annual return must reach 70% of the backtest's promise
  const RESEARCH = 10;              // research points per run
  const LBS = [5, 10, 20, 40, 60, 120];
  const TOPS = [3, 5, 10, 20];
  const FREQS = [1, 5, 21];
  const FILTERS = 3;

  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) {
    let u = 0, v = 0;
    while (u === 0) u = r();
    while (v === 0) v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  const cache = new Map();
  function market(seed) {
    if (cache.has(seed)) return cache.get(seed);
    const r = mulberry(Math.imul(seed ^ 0x9e3779b9, 2654435761) >>> 0);
    const ret = Array.from({ length: N }, () => new Float64Array(T));
    const dead = new Int32Array(N).fill(T);       // first day a stock is gone (after its crash day)
    const drift = new Float64Array(N);
    const rho = P.rho, sd = P.dsd * Math.sqrt(1 - rho * rho);
    for (let i = 0; i < N; i++) drift[i] = gauss(r) * P.dsd;
    const beta = Array.from({ length: N }, () => 0.7 + r() * 0.6);
    const hazard = P.haz / (T - PRE);              // share of stocks that blow up over the sample
    for (let t = 0; t < T; t++) {
      const m = P.mu + gauss(r) * 0.009;
      for (let i = 0; i < N; i++) {
        drift[i] = rho * drift[i] + sd * gauss(r);
        if (t < dead[i]) {
          let x = beta[i] * m + drift[i] + gauss(r) * P.idio;
          if (t >= PRE && r() < hazard) { x = -0.6 - r() * 0.3; dead[i] = t + 1; }
          ret[i][t] = Math.max(-0.95, x);
        }
      }
    }
    const csum = ret.map((row) => {
      const c = new Float64Array(T + 1);
      for (let t = 0; t < T; t++) c[t + 1] = c[t] + row[t];
      return c;
    });
    const mk = { ret, dead, csum };
    cache.set(seed, mk);
    if (cache.size > 6) cache.delete(cache.keys().next().value);
    return mk;
  }
  const P = { rho: 0.99, dsd: 0.002, haz: 0.30, mu: 0.0002, idio: 0.018 };

  const filterOn = (f, t) =>
    (f[0] && t % 5 === 0) || (f[1] && t % 21 >= 11) || (f[2] && [2, 6, 10].includes(Math.floor(t / 21) % 12));

  // Run a strategy on days [from, to). Returns the daily return series.
  function run(mk, c, from, to) {
    const out = new Float64Array(to - from);
    let held = [], exposure = 0;
    const survCut = PRE + IS;
    for (let t = from; t < to; t++) {
      let turnover = 0;
      if ((t - from) % c.freq === 0) {
        const cand = [];
        for (let i = 0; i < N; i++) {
          if (mk.dead[i] <= t) continue;
          if (c.survivors && mk.dead[i] <= survCut) continue;
          const hi = c.lookahead ? t + 1 : t;
          cand.push([mk.csum[i][hi] - mk.csum[i][hi - c.lb], i]);
        }
        cand.sort((a, b) => b[0] - a[0]);
        const next = cand.slice(0, c.top).map((x) => x[1]);
        const wN = next.length ? 1 / next.length : 0, wO = held.length ? 1 / held.length : 0;
        const keep = next.filter((i) => held.includes(i)).length;
        turnover += Math.abs(wN - wO) * keep + wN * (next.length - keep) + wO * (held.length - keep);
        held = next;
      }
      held = held.filter((i) => mk.dead[i] > t);
      const want = held.length && !filterOn(c.filters, t) ? 1 : 0;
      if (want !== exposure) { turnover += 1; exposure = want; }
      let day = 0;
      if (exposure) { for (const i of held) day += mk.ret[i][t]; day /= held.length; }
      if (c.costs) day -= turnover * COST;
      out[t - from] = day;
    }
    return out;
  }

  function stats(d) {
    const n = d.length || 1;
    let s = 0, s2 = 0, eq = 1, peak = 1, dd = 0;
    for (const x of d) {
      s += x; s2 += x * x; eq *= 1 + x;
      peak = Math.max(peak, eq); dd = Math.max(dd, 1 - eq / peak);
    }
    const mean = s / n, sdv = Math.sqrt(Math.max(1e-12, s2 / n - mean * mean));
    return { ann: Math.pow(Math.max(eq, 1e-6), 252 / n) - 1, cum: eq - 1, sharpe: (mean / sdv) * Math.sqrt(252), dd };
  }
  function curve(d, points = 100) {
    const eq = [1]; let e = 1;
    for (const x of d) { e *= 1 + x; eq.push(e); }
    const step = Math.max(1, Math.floor(eq.length / points));
    const out = [];
    for (let k = 0; k < eq.length; k += step) out.push(+eq[k].toFixed(4));
    if ((eq.length - 1) % step) out.push(+eq[eq.length - 1].toFixed(4));
    return out;
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  const r3 = (x) => Math.round(x * 1000) / 1000;

  function backtest(seed, c) {
    const mk = market(seed);
    const full = run(mk, c, PRE, PRE + IS);
    const st = stats(full);
    const split = Math.floor(IS * 0.7);
    const out = { ann: r3(st.ann), sharpe: r2(st.sharpe), dd: r3(st.dd), curve: curve(full) };
    if (c.holdout) {
      out.train = r2(stats(full.subarray(0, split)).sharpe);
      out.valid = r2(stats(full.subarray(split)).sharpe);
      out.split = split / IS;
    }
    return out;
  }
  const liveCfg = (c) => ({ ...c, lookahead: false, survivors: false, costs: true });
  function live(seed, c) {
    const mk = market(seed);
    const d = run(mk, liveCfg(c), PRE + IS, T);
    const st = stats(d);
    return { ann: r3(st.ann), cum: r3(st.cum), sharpe: r2(st.sharpe), dd: r3(st.dd), curve: curve(d, 125) };
  }
  // Where did the backtest's promise go? Remove each trap in turn and measure the drop.
  function gap(seed, c, bt, lv) {
    const a1 = { ...c, lookahead: false }, a2 = { ...a1, survivors: false }, a3 = { ...a2, costs: true };
    const b1 = backtest(seed, a1).ann, b2 = backtest(seed, a2).ann, b3 = backtest(seed, a3).ann;
    return {
      lookahead: r3(bt.ann - b1), survivors: r3(b1 - b2), costs: r3(b2 - b3), overfit: r3(b3 - lv.ann),
    };
  }
  function autotune(seed, c) {
    const mk = market(seed);
    const end = c.holdout ? PRE + Math.floor(IS * 0.7) : PRE + IS;
    let best = null, tries = 0;
    for (const lb of LBS) for (const top of TOPS) for (const freq of FREQS) for (let m = 0; m < 8; m++) {
      const cand = { ...c, lb, top, freq, filters: [!!(m & 1), !!(m & 2), !!(m & 4)] };
      const s = stats(run(mk, cand, PRE, end)).sharpe; tries += 1;
      if (!best || s > best.s) best = { s, cand };
    }
    return { cfg: best.cand, tries };
  }
  const capitalFor = (sharpe) => Math.round(BASE_CAPITAL * Math.max(0.2, Math.min(3, sharpe)));

  const keyOf = (c) => JSON.stringify(c);
  const CYCLE = { lb: LBS, top: TOPS, freq: FREQS };

  window.MIRAGE = { PROMISE, N, PRE, IS, OOS, COST, TARGET, RESEARCH, LBS, TOPS, FREQS, P, cache, market, run, stats, backtest, live, gap, autotune, capitalFor, liveCfg };

  window.GAME_RULES = {
    init() {
      return {
        cfg: { lb: 5, top: 3, freq: 1, lookahead: true, survivors: true, costs: false, holdout: false, filters: [false, false, false] },
        research: RESEARCH, target: TARGET, tests: 0, tried: 0,
        bt: null, btKey: null, capital: 0, liveRes: null, gap: null, phase: 'lab', line: 'lp.start', events: [],
      };
    },
    actions(S) {
      if (S.phase === 'live') return [{ id: 'next-quarter', idle: true }];
      if (S.phase !== 'lab') return [];
      const a = [];
      for (const k of ['lb', 'top', 'freq']) a.push({ id: `cycle-${k}`, at: `knob-${k}` });
      for (const k of ['lookahead', 'survivors', 'costs', 'holdout']) a.push({ id: `toggle-${k}`, at: `switch-${k}` });
      for (let f = 0; f < FILTERS; f++) a.push({ id: `toggle-filter-${f}`, at: `filter-${f}` });
      if (S.research >= 1) a.push({ id: 'backtest', at: 'run' });
      if (S.research >= 3) a.push({ id: 'autotune', at: 'tune' });
      if (S.bt && S.btKey === keyOf(S.cfg)) a.push({ id: 'launch', at: 'lp' });
      a.push({ id: 'hint', idle: true });
      return a;
    },
    apply(S, a) {
      S.events = [];
      const c = S.cfg;
      if (a.id.startsWith('cycle-')) {
        const k = a.id.slice(6), list = CYCLE[k];
        c[k] = list[(list.indexOf(c[k]) + 1) % list.length];
      } else if (a.id.startsWith('toggle-filter-')) {
        const f = +a.id.slice(14); c.filters[f] = !c.filters[f];
      } else if (a.id.startsWith('toggle-')) {
        const k = a.id.slice(7); c[k] = !c[k];
      } else if (a.id === 'hint') {
        S.hints = ((S.hints ?? -1) + 1) % 4;
        S.line = `hint.${S.hints}`;
      } else if (a.id === 'autotune') {
        S.research -= 3;
        const res = autotune(S.seed, c);
        S.cfg = res.cfg; S.tried += res.tries;
        runBacktest(S);
        S.events.push({ kind: 'tune', tries: res.tries });
      } else if (a.id === 'backtest') {
        S.research -= 1; S.tried += 1;
        runBacktest(S);
      } else if (a.id === 'launch') {
        S.liveRes = live(S.seed, c);
        S.gap = gap(S.seed, c, S.bt, S.liveRes);
        S.promise = S.bt.ann;
        S.phase = 'live'; S.quarter = 0; S.line = 'lp.launch';
        S.events.push({ kind: 'launch' });
      } else if (a.id === 'next-quarter') {
        S.quarter += 1;
        const cv = S.liveRes.curve, idx = Math.round((cv.length - 1) * S.quarter / 4);
        const cum = cv[idx] - 1, pace = Math.pow(1 + Math.max(-0.99, S.promise), S.quarter / 4) - 1;
        S.qcum = Math.round(cum * 1000) / 1000;
        S.line = cum < 0 ? 'lp.qloss' : cum < PROMISE * pace ? 'lp.qbehind' : 'lp.qgood';
        S.events.push({ kind: 'quarter', q: S.quarter });
        if (S.quarter >= 4) {
          S.pnl = Math.round(S.capital * S.liveRes.cum);
          S.kept = S.liveRes.ann >= PROMISE * S.bt.ann;
          S.phase = 'done';
          S.line = !S.kept ? 'lp.broken' : S.pnl >= TARGET ? 'lp.won' : 'lp.meh';
          S.events.push({ kind: 'settle' });
        }
      }
      if (S.phase === 'lab' && S.bt && S.btKey !== keyOf(S.cfg)) S.line = 'lp.rerun';
    },
    status(S) {
      if (S.phase !== 'done') {
        if (S.phase === 'lab' && S.research < 1 && !(S.bt && S.btKey === keyOf(S.cfg))) return 'lost';
        return 'playing';
      }
      return S.kept && S.pnl >= S.target ? 'won' : 'lost';
    },
    progress(S) { return S.phase === 'done' ? (window.GAME_RULES.status(S) === 'won' ? 1 : 0.8) : S.phase === 'live' ? 0.6 + S.quarter * 0.05 : S.bt ? 0.3 : 0.1; },
    tags(S, a) {
      const t = [];
      if (a.id === 'toggle-lookahead') t.push(S.cfg.lookahead ? 'fix-lookahead' : 'add-lookahead');
      if (a.id === 'toggle-survivors') t.push(S.cfg.survivors ? 'fix-survivors' : 'add-survivors');
      if (a.id === 'toggle-costs') t.push(S.cfg.costs ? 'drop-costs' : 'add-costs');
      if (a.id === 'autotune') t.push('grid-search');
      return t;
    },
    phase(S) { return S.phase; },
    env: {
      observe(S) {
        return {
          lb: S.cfg.lb, top: S.cfg.top, freq: S.cfg.freq,
          lookahead: S.cfg.lookahead, survivors: S.cfg.survivors, costs: S.cfg.costs, holdout: S.cfg.holdout,
          filters: S.cfg.filters.slice(), research: S.research, target: S.target,
          backtestSharpe: S.bt ? S.bt.sharpe : null,
          validSharpe: S.bt && S.bt.valid !== undefined ? S.bt.valid : null,
          fresh: !!(S.bt && S.btKey === keyOf(S.cfg)), capital: S.capital, phase: S.phase, quarter: S.quarter ?? 0,
        };
      },
      task({ difficulty }) { return { research: [10, 7, 5][difficulty - 1] }; },
      setup(S, { spec }) { S.research = spec.research; },
      verify(S) {
        const outcome = window.GAME_RULES.status(S);
        return { success: outcome === 'won', outcome, score: S.pnl ?? 0 };
      },
      counterfactual(S) {
        return [{ ...S, seed: (S.seed ^ 1) >>> 0 }, { ...S, _rng: (S._rng ^ 1) >>> 0 }];
      },
    },
  };

  function runBacktest(S) {
    S.bt = backtest(S.seed, S.cfg);
    S.btKey = keyOf(S.cfg);
    S.tests += 1;
    S.capital = capitalFor(S.bt.sharpe);
    S.line = S.bt.sharpe >= 3 ? 'lp.wow' : S.bt.sharpe >= 1 ? 'lp.ok' : 'lp.weak';
    S.events.push({ kind: 'backtest' });
  }
})();
