// Remove every backtest trap, use a medium momentum lookback with monthly rebalancing,
// validate on a holdout, then pitch and ride out the live year.
export function act({ observation: o, legal }) {
  const can = (id) => legal.some((a) => a.id === id);
  if (o.phase === 'live') return 'next-quarter';
  if (o.lookahead && can('toggle-lookahead')) return 'toggle-lookahead';
  if (o.survivors && can('toggle-survivors')) return 'toggle-survivors';
  if (!o.costs && can('toggle-costs')) return 'toggle-costs';
  for (let f = 0; f < 3; f++) if (o.filters[f] && can(`toggle-filter-${f}`)) return `toggle-filter-${f}`;
  if (o.lb !== 40 && can('cycle-lb')) return 'cycle-lb';
  if (o.top !== 10 && can('cycle-top')) return 'cycle-top';
  if (o.freq !== 21 && can('cycle-freq')) return 'cycle-freq';
  if (!o.fresh && can('backtest')) return 'backtest';
  if (can('launch')) return 'launch';
  return legal[0].id;
}
