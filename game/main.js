// View for 回测幻境: a quant's desk. The equity chart is the world; the console switches and the
// investor are the objects you act on. Everything is drawn from state; hotspots follow objects.
(async function () {
  const t = await window.GAI18n;
  const K = window.GAKernel(window.GAME_RULES);
  const params = new URLSearchParams(location.search);
  const FAST = params.has('fast');
  const ZH = document.documentElement.lang === 'zh-CN';
  const canvas = document.getElementById('stage');
  const g = canvas.getContext('2d');
  const hotspots = document.getElementById('hotspots');
  const bubbles = document.getElementById('bubbles');
  const hud = document.getElementById('hud');
  const hudActions = document.getElementById('hud-actions');
  const ceremony = document.getElementById('ceremony');

  const C = {
    bg: '#0b1020', panel: '#121a30', line: '#24304f', ink: '#e8ecf7', dim: '#8a96b5',
    bt: '#7ee0a8', live: '#ff6b6b', liveUp: '#ffd166', accent: '#5aa9ff', warn: '#ffb347', off: '#3a4566',
  };
  const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",system-ui,sans-serif';
  const WORLD = { w: 1600, h: 960 };
  const cam = { s: 1, ox: 0, oy: 0, W: 0, H: 0 };
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cam.W = innerWidth; cam.H = innerHeight;
    canvas.width = Math.round(cam.W * dpr); canvas.height = Math.round(cam.H * dpr);
    canvas.style.width = `${cam.W}px`; canvas.style.height = `${cam.H}px`;
    cam.s = Math.min(cam.W / WORLD.w, cam.H / WORLD.h);
    cam.ox = (cam.W - WORLD.w * cam.s) / 2; cam.oy = (cam.H - WORLD.h * cam.s) / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const toScreen = (x, y) => ({ x: cam.ox + x * cam.s, y: cam.oy + y * cam.s });

  const pct = (x, sign = true) => `${sign && x > 0 ? '+' : ''}${(x * 100).toFixed(Math.abs(x) >= 10 ? 0 : 1)}%`;
  const money = (w) => ZH ? `${w.toLocaleString('zh-CN')} 万` : `¥${(w / 100).toFixed(1)}M`;

  // ---- world objects (console rows, buttons, investor) -------------------------------------
  const CX = 1040, CW = 520;
  const rows = [];
  (function buildRows() {
    let y = 128;
    const head = (key) => { rows.push({ head: key, y }); y += 40; };
    const row = (id, kind, key) => { rows.push({ id, kind, key, x: CX + 16, y, w: CW - 32, h: 50 }); y += 56; };
    head('sec.params');
    row('knob-lb', 'knob', 'lb'); row('knob-top', 'knob', 'top'); row('knob-freq', 'knob', 'freq');
    head('sec.data');
    row('switch-lookahead', 'switch', 'lookahead'); row('switch-survivors', 'switch', 'survivors');
    row('switch-costs', 'switch', 'costs'); row('switch-holdout', 'switch', 'holdout');
    head('sec.filters');
    row('filter-0', 'filter', 0); row('filter-1', 'filter', 1); row('filter-2', 'filter', 2);
  })();
  const BTN = {
    run: { id: 'run', x: CX + 16, y: 806, w: 240, h: 64 },
    tune: { id: 'tune', x: CX + 264, y: 806, w: 240, h: 64 },
    lp: { id: 'lp', x: 740, y: 760, w: 270, h: 96 },
  };
  const objects = () => [...rows.filter((r) => r.id), BTN.run, BTN.tune, BTN.lp];

  // ---- drawing helpers ----------------------------------------------------------------------
  function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }
  function text(s, x, y, size, color = C.ink, align = 'left', weight = 500) {
    g.font = `${weight} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
    g.fillText(s, x, y);
  }
  function fit(s, maxW, size, weight = 500) {
    g.font = `${weight} ${size}px ${FONT}`;
    while (size > 12 && g.measureText(s).width > maxW) { size -= 1; g.font = `${weight} ${size}px ${FONT}`; }
    return size;
  }

  const shown = new Map();
  const ease = (key, target, k = 0.12) => {
    const v = shown.has(key) ? shown.get(key) : target;
    const n = FAST ? target : v + (target - v) * k;
    shown.set(key, Math.abs(n - target) < 1e-3 ? target : n); return shown.get(key);
  };

  function drawChart(S, now) {
    const X = 40, Y = 90, W = 970, H = 500;
    rr(X, Y, W, H, 14); g.fillStyle = C.panel; g.fill();
    const inLive = S.phase !== 'lab';
    text(t(inLive ? 'chart.titleLive' : 'chart.title'), X + 22, Y + 30, 22, C.ink, 'left', 700);
    const px = X + 70, py = Y + 64, pw = W - 100, ph = H - 110;
    const bt = S.bt?.curve, lv = inLive ? S.liveRes.curve : null;
    if (!bt) {
      g.strokeStyle = C.line; g.lineWidth = 1;
      for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(px, py + ph * k / 4); g.lineTo(px + pw, py + ph * k / 4); g.stroke(); }
      text(t('chart.empty'), X + W / 2, Y + H / 2, 24, C.dim, 'center');
      return;
    }
    const split = inLive ? 0.62 : 1;
    const reveal = inLive ? ease('reveal', S.phase === 'done' ? 1 : S.quarter / 4, 0.06) : 0;
    // Each period gets its own scale so a fantasy backtest cannot flatten the live year.
    const scale = (vals, x0, w, labelSide) => {
      const lo = Math.min(1, ...vals), hi = Math.max(1, ...vals);
      const logY = hi / Math.max(lo, 0.01) > 6;
      const L = (v) => logY ? Math.log(Math.max(v, 0.01)) : v;
      const pad = (L(hi) - L(lo)) * 0.06 || 0.05;
      const fy = (v) => py + ph - ((L(v) - L(lo) + pad) / (L(hi) - L(lo) + 2 * pad)) * ph;
      g.strokeStyle = C.line; g.lineWidth = 1;
      for (let k = 0; k <= 4; k++) {
        const v = logY ? Math.exp(L(lo) + (L(hi) - L(lo)) * k / 4) : lo + (hi - lo) * k / 4;
        const y = fy(v); g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + w, y); g.stroke();
        if (labelSide === 'left') text(pct(v - 1), x0 - 10, y, 14, C.dim, 'right');
        else text(pct(v - 1), x0 + w - 6, y - 10, 13, C.live, 'right');
      }
      g.strokeStyle = '#3d4a70'; g.setLineDash([6, 6]); g.beginPath(); g.moveTo(x0, fy(1)); g.lineTo(x0 + w, fy(1)); g.stroke(); g.setLineDash([]);
      return { fy, logY };
    };
    const bw = pw * split;
    const left = scale(bt, px, bw, 'left');
    if (S.bt.split) {
      const sx = px + bw * S.bt.split;
      g.fillStyle = 'rgba(90,169,255,0.08)'; g.fillRect(sx, py, px + bw - sx, ph);
      text(t('chart.valid'), sx + 8, py + 14, 14, C.accent);
    }
    g.lineWidth = 3; g.strokeStyle = C.bt; g.beginPath();
    bt.forEach((v, k) => { const x = px + bw * k / (bt.length - 1); k ? g.lineTo(x, left.fy(v)) : g.moveTo(x, left.fy(v)); });
    g.stroke();
    const logY = left.logY;
    if (inLive) {
      const lx = px + bw + 14, lw = pw - bw - 14;
      g.fillStyle = 'rgba(255,107,107,0.07)'; g.fillRect(lx, py, lw, ph);
      const pr = Math.max(-0.99, S.promise);
      const prPath = Array.from({ length: 21 }, (_, k) => Math.pow(1 + pr, k / 20));
      const right = scale([...lv, ...prPath], lx, lw, 'right');
      text(t('chart.liveZone'), lx + 10, py + 14, 15, C.live, 'left', 700);
      g.strokeStyle = 'rgba(126,224,168,0.7)'; g.setLineDash([3, 6]); g.lineWidth = 2; g.beginPath();
      prPath.forEach((v, k) => { const x = lx + lw * k / 20; k ? g.lineTo(x, right.fy(v)) : g.moveTo(x, right.fy(v)); });
      g.stroke(); g.setLineDash([]);
      const ey = Math.min(py + ph - 10, Math.max(py + 36, right.fy(prPath[20]) - 14));
      text(t('chart.promise'), lx + lw - 6, ey, 13, C.bt, 'right');
      const lvShown = lv.slice(0, Math.max(1, Math.round((lv.length - 1) * reveal) + 1));
      if (lvShown.length > 1) {
        g.lineWidth = 3.5; g.strokeStyle = C.live; g.beginPath();
        lvShown.forEach((v, k) => { const x = lx + lw * k / (lv.length - 1); k ? g.lineTo(x, right.fy(v)) : g.moveTo(x, right.fy(v)); });
        g.stroke();
        const k = lvShown.length - 1, x = lx + lw * k / (lv.length - 1);
        g.fillStyle = C.live; g.beginPath(); g.arc(x, right.fy(lvShown[k]), 6 + Math.sin(now / 200) * 1.5, 0, Math.PI * 2); g.fill();
      }
    }
    text(t(logY ? 'chart.log' : 'chart.axis'), px + bw / 2, py + ph + 22, 14, C.dim, 'center');
  }

  function tile(x, y, w, label, value, color, sub) {
    rr(x, y, w, 92, 12); g.fillStyle = C.panel; g.fill();
    text(label, x + 16, y + 24, 15, C.dim);
    text(value, x + 16, y + 60, fit(value, w - 32, 34, 800), color, 'left', 800);
    if (sub) text(sub, x + w - 14, y + 24, 13, C.dim, 'right');
  }
  function drawTiles(S) {
    const y = 604, w = 236, gap = 9;
    const bt = S.bt;
    if (S.phase === 'lab') {
      tile(40, y, w, t('tile.ann'), bt ? pct(bt.ann) : '—', bt && bt.ann > 0 ? C.bt : C.ink);
      const sub = bt && bt.valid !== undefined ? t('tile.split', { a: bt.train.toFixed(1), b: bt.valid.toFixed(1) }) : '';
      tile(40 + (w + gap), y, w, t('tile.sharpe'), bt ? bt.sharpe.toFixed(2) : '—', C.ink, sub);
      tile(40 + 2 * (w + gap), y, w, t('tile.dd'), bt ? `-${(bt.dd * 100).toFixed(1)}%` : '—', C.ink);
      tile(40 + 3 * (w + gap), y, w, t('tile.capital'), bt ? money(S.capital) : '—', C.warn);
    } else {
      const cv = S.liveRes.curve, idx = Math.round((cv.length - 1) * S.quarter / 4);
      const sofar = cv[idx] - 1;
      tile(40, y, w, t('tile.promise'), pct(S.promise), C.bt);
      tile(40 + (w + gap), y, w, t('tile.live'), S.quarter ? pct(sofar) : '…', sofar >= 0 ? C.liveUp : C.live, t('tile.q', { q: S.quarter }));
      tile(40 + 2 * (w + gap), y, w, t('tile.capital'), money(S.capital), C.warn);
      tile(40 + 3 * (w + gap), y, w, t('tile.pnl'), S.phase === 'done' ? money(S.pnl) : S.quarter ? money(Math.round(S.capital * sofar)) : '…', sofar >= 0 ? C.liveUp : C.live);
    }
  }

  function drawConsole(S) {
    rr(CX, 90, CW, 790, 14); g.fillStyle = C.panel; g.fill();
    text(t('console.title'), CX + 22, 112, 22, C.ink, 'left', 700);
    text(t('console.points', { n: S.research }), CX + CW - 20, 112, 16, S.research > 2 ? C.dim : C.warn, 'right', 700);
    const legal = new Set(K.api.legalActions().map((a) => a.at));
    for (const r of rows) {
      if (r.head) { text(t(r.head), CX + 22, r.y + 12, 15, C.accent, 'left', 700); continue; }
      const hov = hover === r.id && legal.has(r.id);
      rr(r.x, r.y, r.w, r.h, 10); g.fillStyle = hov ? '#1d2848' : '#0f1628'; g.fill();
      let label, on, val;
      if (r.kind === 'knob') { label = t(`knob.${r.key}`); val = r.key === 'freq' ? t(`val.freq.${S.cfg.freq}`) : t(`val.${r.key}`, { v: S.cfg[r.key] }); }
      else if (r.kind === 'switch') { label = t(`sw.${r.key}`); on = S.cfg[r.key]; }
      else { label = t(`filter.${r.key}`); on = S.cfg.filters[r.key]; }
      text(label, r.x + 16, r.y + r.h / 2, fit(label, r.w - 150, 18), legal.size ? C.ink : C.dim);
      if (r.kind === 'knob') {
        rr(r.x + r.w - 128, r.y + 9, 116, 32, 8); g.fillStyle = '#1b2643'; g.fill();
        text(val, r.x + r.w - 70, r.y + r.h / 2, fit(val, 90, 18, 700), C.accent, 'center', 700);
        text('▸', r.x + r.w - 22, r.y + r.h / 2, 14, C.dim, 'center');
      } else {
        const sx = r.x + r.w - 74, sy = r.y + 12, k = ease(`${r.id}.k`, on ? 1 : 0, 0.3);
        rr(sx, sy, 60, 26, 13); g.fillStyle = on ? C.accent : C.off; g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(sx + 13 + k * 34, sy + 13, 10, 0, Math.PI * 2); g.fill();
      }
    }
    for (const b of [BTN.run, BTN.tune]) {
      const ok = legal.has(b.id), hov = hover === b.id && ok;
      rr(b.x, b.y, b.w, b.h, 12);
      g.fillStyle = !ok ? '#1a2138' : b.id === 'run' ? (hov ? '#3f95f5' : C.accent) : (hov ? '#34457a' : '#2a3760'); g.fill();
      text(t(`btn.${b.id}`), b.x + b.w / 2, b.y + 25, 20, ok ? '#fff' : C.dim, 'center', 700);
      text(t(`btn.${b.id}.cost`), b.x + b.w / 2, b.y + 48, 13, ok ? '#dbe6ff' : C.dim, 'center');
    }
  }

  function drawInvestor(S, now) {
    rr(40, 708, 970, 172, 14); g.fillStyle = C.panel; g.fill();
    // The investor: a round-faced LP with glasses whose mood follows the numbers.
    const mood = { 'lp.wow': 1, 'lp.qgood': 1, 'lp.won': 1, 'lp.ok': 0.5, 'lp.launch': 0.6, 'lp.qbehind': -0.4, 'lp.meh': -0.3, 'lp.weak': -0.4, 'lp.qloss': -1, 'lp.broken': -1 }[S.line] ?? 0;
    const cx = 120, cy = 790 + Math.sin(now / 500) * 3;
    g.fillStyle = '#2a3658'; rr(cx - 52, cy + 26, 104, 60, 28); g.fill();
    g.fillStyle = '#e8c39e'; g.beginPath(); g.arc(cx, cy - 10, 42, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3b2a20'; g.beginPath(); g.arc(cx, cy - 22, 43, Math.PI * 1.08, Math.PI * 1.92); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx - 16, cy - 10, 10, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx + 16, cy - 10, 10, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(cx - 6, cy - 10); g.lineTo(cx + 6, cy - 10); g.stroke();
    const my = cy + 14; g.beginPath(); g.moveTo(cx - 14, my); g.quadraticCurveTo(cx, my + mood * 12, cx + 14, my); g.stroke();
    if (mood <= -1) { g.fillStyle = '#7fc8ff'; g.beginPath(); g.arc(cx + 32, cy - 2 + (now / 40) % 18, 4, 0, Math.PI * 2); g.fill(); }
    text(t('lp.name'), cx, 868, 14, C.dim, 'center');
    const b = BTN.lp, ok = K.api.legalActions().some((a) => a.at === 'lp'), hov = hover === 'lp' && ok;
    rr(b.x, b.y, b.w, b.h, 14);
    g.fillStyle = !ok ? '#1a2138' : S.phase === 'live' ? (hov ? '#ff8585' : C.live) : (hov ? '#ffc56b' : C.warn); g.fill();
    const label = S.phase === 'live' ? t('btn.quarter', { q: S.quarter + 1 }) : S.phase === 'done' ? t('btn.settled') : t('btn.launch');
    text(label, b.x + b.w / 2, b.y + 36, fit(label, b.w - 24, 24, 800), ok ? '#111' : C.dim, 'center', 800);
    const sub = S.phase === 'lab' ? (S.bt ? (ok ? t('btn.launch.sub', { m: money(S.capital) }) : t('btn.launch.stale')) : t('btn.launch.need')) : S.phase === 'live' ? t('btn.quarter.sub') : '';
    if (sub) text(sub, b.x + b.w / 2, b.y + 68, fit(sub, b.w - 20, 15), ok ? '#222' : C.dim, 'center');
  }

  function drawVerdict(S) {
    if (S.phase !== 'done' || (shown.get('reveal') ?? 1) < 0.98) return;
    const X = 70, Y = 150, W = 520, H = 400;
    rr(X, Y, W, H, 14); g.fillStyle = 'rgba(8,12,26,0.95)'; g.fill();
    const won = K.api.status() === 'won';
    g.strokeStyle = won ? C.bt : C.live; g.lineWidth = 2; g.stroke();
    text(t('gap.title'), X + 20, Y + 30, 20, C.ink, 'left', 700);
    const sub = t('gap.sub', { a: pct(S.bt.ann), b: pct(S.liveRes.ann) });
    text(sub, X + 20, Y + 60, fit(sub, W - 40, 15), C.dim);
    const parts = ['lookahead', 'survivors', 'costs', 'overfit'];
    const max = Math.max(0.05, ...parts.map((k) => Math.abs(S.gap[k])));
    parts.forEach((k, i) => {
      const y = Y + 102 + i * 54, v = S.gap[k];
      text(t(`gap.${k}`), X + 20, y, fit(t(`gap.${k}`), 140, 16), C.ink);
      const bw = (W - 260) * Math.min(1, Math.abs(v) / max);
      rr(X + 170, y - 11, Math.max(3, bw), 22, 6); g.fillStyle = v > 0.005 ? C.live : v < -0.005 ? C.bt : C.off; g.fill();
      text(pct(v), X + W - 18, y, 16, v > 0.005 ? C.live : C.dim, 'right', 700);
    });
    g.save(); g.translate(X + W / 2, Y + H - 52); g.rotate(-0.04);
    rr(-170, -30, 340, 60, 10); g.strokeStyle = won ? C.bt : C.live; g.lineWidth = 4; g.stroke();
    const st = won ? t('ending.won') : S.kept ? t('ending.lost') : t('ending.broken');
    text(st, 0, 0, fit(st, 310, 26, 900), won ? C.bt : C.live, 'center', 900);
    g.restore();
  }

  function drawEnding() {
    const st = K.api.status();
    if (st === 'playing' || (shown.get('reveal') ?? 1) < 0.98) return;
    if (st === 'won') {
      const grd = g.createRadialGradient(cam.W / 2, cam.H * 0.35, 10, cam.W / 2, cam.H * 0.35, cam.W * 0.6);
      grd.addColorStop(0, 'rgba(126,224,168,0.20)'); grd.addColorStop(1, 'rgba(126,224,168,0)');
      g.fillStyle = grd; g.fillRect(0, 0, cam.W, cam.H);
    } else {
      g.fillStyle = 'rgba(120,0,0,0.16)'; g.fillRect(0, 0, cam.W, cam.H);
    }
  }

  let hover = null;
  function drawWorld(now) {
    const S = K.S;
    g.fillStyle = C.bg; g.fillRect(0, 0, cam.W, cam.H);
    g.save(); g.translate(cam.ox, cam.oy); g.scale(cam.s, cam.s);
    text(t('title'), 40, 48, 30, C.ink, 'left', 800);
    g.font = `800 30px ${FONT}`;
    text(t('tagline'), 40 + g.measureText(t('title')).width + 18, 50, 16, C.dim);
    drawChart(S, now); drawTiles(S); drawConsole(S); drawInvestor(S, now); drawVerdict(S);
    g.restore();
    drawEnding();
  }

  // ---- hotspots and HUD -----------------------------------------------------------------------
  function layout() {
    const S = K.S;
    const byId = new Map(objects().map((o) => [o.id, o]));
    hotspots.innerHTML = ''; hudActions.innerHTML = '';
    for (const a of K.api.legalActions()) {
      if (a.id === 'hint') {
        const h = document.createElement('button');
        h.setAttribute('data-ga-action', 'hint'); h.className = 'ga-button'; h.textContent = t('action.hint');
        hudActions.appendChild(h); continue;
      }
      const o = byId.get(a.at ?? (a.id === 'next-quarter' ? 'lp' : ''));
      if (!o) continue;
      const b = document.createElement('button');
      b.setAttribute('data-ga-action', a.id);
      b.className = 'hotspot';
      b.dataset.at = o.id;
      const c = toScreen(o.x, o.y);
      Object.assign(b.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${o.w * cam.s}px`, height: `${o.h * cam.s}px` });
      b.setAttribute('aria-label', t(`aria.${a.id.replace(/-\d$/, '')}`));
      hotspots.appendChild(b);
    }
    const lp = toScreen(196, 726);
    const bubble = document.createElement('div');
    bubble.className = 'bubble ga-dialogue';
    const vars = { tries: S.tried, cap: money(S.capital), q: S.quarter ?? 0, cum: S.qcum !== undefined ? pct(S.qcum) : '', p: S.promise !== undefined ? pct(S.promise) : '', pnl: S.pnl !== undefined ? money(S.pnl) : '' };
    bubble.textContent = t(S.line, vars);
    Object.assign(bubble.style, { left: `${lp.x}px`, top: `${lp.y}px`, maxWidth: `${520 * cam.s}px`, fontSize: `${Math.max(13, 19 * cam.s)}px` });
    bubbles.replaceChildren(bubble);
    hud.textContent = t('hud', { n: S.research, target: money(S.target) });
    if (K.api.status() !== 'playing') {
      const retry = document.createElement('button');
      retry.className = 'ga-button';
      retry.setAttribute('data-ga-restart', '');
      retry.setAttribute('data-ga-ui', 'restart');
      retry.textContent = t('action.retry');
      hudActions.replaceChildren(retry);
    }
  }
  hotspots.addEventListener('pointermove', (e) => { hover = e.target.closest('.hotspot')?.dataset.at ?? null; });
  hotspots.addEventListener('pointerleave', () => { hover = null; });
  document.body.addEventListener('pointerdown', (e) => e.target.closest('[data-ga-action]')?.setAttribute('aria-pressed', 'true'));
  let seed = Number(params.get('seed')) || 1;
  document.body.addEventListener('click', (e) => {
    const id = e.target.closest('[data-ga-action]')?.getAttribute('data-ga-action');
    if (e.target.closest('[data-ga-restart]')) { seed += 1; K.api.reset(seed); }
    else if (id) K.api.step(id);
  });

  function stamp(msg) {
    if (FAST) return;
    ceremony.textContent = msg;
    ceremony.classList.remove('go'); void ceremony.offsetWidth; ceremony.classList.add('go');
  }
  K.on((ev) => {
    if (ev === 'reset' || ev === 'restore') { shown.clear(); if (K.S.phase !== 'lab') shown.set('reveal', K.S.phase === 'done' ? 1 : K.S.quarter / 4); }
    layout();
    if (ev !== 'step') return;
    for (const e of K.S.events || []) {
      if (e.kind === 'tune') stamp(t('stamp.tune', { n: e.tries }));
      if (e.kind === 'launch') { shown.set('reveal', 0); stamp(t('stamp.launch')); }
    }
  });

  function frame(now) { drawWorld(now); requestAnimationFrame(frame); }
  addEventListener('resize', () => { resize(); layout(); });
  resize();
  K.api.reset(seed);
  window.__GA__ = K.api;
  layout();
  requestAnimationFrame(frame);
})();
