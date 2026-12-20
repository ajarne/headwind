import { resilient } from './flex';
import type { RouteCost } from './call';
import type { Ground } from './ground';
import { AROUND, crossed, guarding, IN_THE_WAY, LIKELY } from './hazards';
import type { Expected } from './picks';
import type { Walk } from './planner';

interface Costs {
  site: string;
  base: number;
  weights: number[];
}

/** Minimise challenger minus incumbent. Turn on exactly those setups that hurt
 * the incumbent more. This witnesses the worst gap without enumerating 2^n
 * combinations. Contact is rounded first, all weights are whole hundredths. */
export function jointGap(other: Costs, fixed: Costs) {
  const active: number[] = [];
  let margin = other.base - fixed.base;
  other.weights.forEach((v, i) => {
    const difference = v - fixed.weights[i]!;
    if (difference < 0) {
      margin += difference;
      active.push(i);
    }
  });
  return { site: other.site, margin, active };
}

/** This describes a deliberately severe what-if. Some combinations may be
 * incompatible with actual lineups. Never treat it as a probability. */
export function joint(
  ground: Ground,
  times: { seconds: number; walks: Walk[] }[],
  timing: number,
  setups: Expected[],
  selected: Expected,
  offer: Pick<RouteCost, 'site'> & { seconds: number },
) {
  const tested = [selected, ...setups.filter((s) => s !== selected && s.chance >= LIKELY)];
  const forced = tested.map((s) => ({ ...s, chance: 1 }));
  const row = (w: Walk, i: number): Costs => {
    const site = ground.meta.sites[i]!.site;
    const met = new Set(crossed(ground, forced, w.path));
    const near = new Set(guarding(forced, site));
    const weights = forced.map((s) => Math.round(10000 * (met.has(s) ? IN_THE_WAY : near.has(s) ? AROUND : 0)));
    return { site, base: Math.round(10000 * w.chance), weights };
  };
  const now = times[timing]!.walks.map(row);
  const later = times.find((t) => t.seconds === offer.seconds)!.walks.map(row);
  const index = later.findIndex((r) => r.site === offer.site);
  const fixed = later[index]!;
  const worst = now.map((r) => jointGap(r, fixed)).reduce((a, b) => (a.margin <= b.margin ? a : b));
  const loss = later
    .map((r) => jointGap(r, fixed))
    .filter((gap, i) => gap.margin < 0 || (gap.margin === 0 && i < index))
    .sort((a, b) => a.margin - b.margin)[0];
  return { margin: worst.margin, stable: !loss, n: tested.length, worst, loss, tested };
}

/** When overlap could overturn the first target, try the remaining clocks
 * under both policies. A fallback must also pass the original checks. */
export function fallback(
  ground: Ground,
  times: { seconds: number; walks: Walk[] }[],
  timing: number,
  setups: Expected[],
  selected: Expected,
  offer: { seconds: number },
) {
  const start = times[timing]!;
  let result: { site: string; seconds: number; margin: number } | null = null;
  for (const later of times.slice(timing + 1, timing + 6)) {
    if (later.seconds === offer.seconds) continue;
    const pair = [start, later];
    const trial = resilient(ground, pair, 0, setups, selected);
    if (!trial.offer || trial.floor === null) continue;
    const check = joint(ground, pair, 0, setups, selected, trial.offer);
    const margin = Math.min(trial.floor, check.margin);
    if (!check.stable || margin < 100 || (result && margin <= result.margin)) continue;
    result = { site: trial.offer.site, seconds: later.seconds, margin };
  }
  return result;
}
