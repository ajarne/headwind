import { LIKELY } from './hazards';
import type { Ground } from './ground';
import type { Expected } from './picks';
import type { Walk } from './planner';
import { priceRoute, bestRoute, type RouteCost } from './call';

export interface TimedRoutes {
  seconds: number;
  r: RouteCost[];
}

/**
 * The coach grants up to five extra seconds. A single later route must beat every old route
 * by a full point and stay best at its new time, for any rate of the selected setup.
 * The difference between two fixed paths is affine. Its minimum is at 0% or 100%.
 * Compare every challenger against both endpoint winners, then prefer the largest floor.
 */
export function flex(start: TimedRoutes, choices: TimedRoutes[]) {
  const absent = bestRoute(start.r, 0).absent;
  const present = bestRoute(start.r, 100).present;
  let found: { seconds: number; site: string; margin: number; route: RouteCost } | null = null;
  for (const { seconds, r } of choices) {
    if (seconds <= start.seconds || seconds > start.seconds + 5) continue;
    const route = bestRoute(r, 0);
    if (route !== bestRoute(r, 100)) continue;
    const margin = Math.min(absent - route.absent, present - route.present);
    if (margin < 100 || (found && (margin < found.margin || (margin === found.margin && seconds >= found.seconds)))) continue;
    found = { seconds, site: route.site, margin, route };
  }
  return found;
}

/** What could undo a timing suggestion? Compare the same walks while one more
 * likely setup is either absent or certain. Preserve the worst counterexample
 * against today's best route, then check whether the later site could switch.
 */
export function challenge<T extends { chance: number }>(
  setups: T[],
  selected: T,
  site: string,
  reprice: (adjusted: T[]) => { now: RouteCost[]; later: RouteCost[] },
) {
  type Case = { other: T; present: boolean; main: boolean; margin: number; current: string; leader: string; gap: number };
  let worst: Case | undefined;
  let switchSite: Case | undefined;
  let checked = 0;
  for (const other of setups) {
    if (other === selected || other.chance < LIKELY) continue;
    checked++;
    for (const present of [false, true]) {
      const { now, later } = reprice(setups.map((s) => (s === other ? { ...s, chance: Number(present) } : s)));
      const fixed = later.find((r) => r.site === site)!;
      for (const main of [false, true]) {
        const p = main ? 100 : 0;
        const key = main ? 'present' : 'absent';
        const before = bestRoute(now, p),
          best = bestRoute(later, p);
        const row = {
          other,
          present,
          main,
          margin: before[key] - fixed[key],
          current: before.site,
          leader: best.site,
          gap: fixed[key] - best[key],
        };
        if (!worst || row.margin < worst.margin) worst = row;
        if (best !== fixed && (!switchSite || row.gap > switchSite.gap)) switchSite = row;
      }
    }
  }
  return { checked, worst, switchSite };
}

type Clock = { seconds: number; walks: Walk[] };
type Option = NonNullable<ReturnType<typeof flex>>;
type Stress = ReturnType<typeof challenge<Expected>>;

/** Maximize the weakest saving across the forecast and each extra setup test.
 * The forecast caps each candidate's minimum, so a losing bound can be skipped.
 * If none passes, preserve the original warning with its exact counterexample.
 */
export function resilient(
  ground: Ground,
  times: Clock[],
  timing: number,
  setups: Expected[],
  selected: Expected,
  routes?: RouteCost[],
) {
  const start = times[timing]!;
  const cost = (t: Clock, ss: Expected[]) =>
    t.walks.map((w, i) => priceRoute(ground, w, ground.meta.sites[i]!.site, ss, selected));
  const now = { seconds: start.seconds, r: routes ?? cost(start, setups) };
  const options = times
    .slice(timing + 1, timing + 6)
    .flatMap((t) => {
      const offer = flex(now, [{ seconds: t.seconds, r: cost(t, setups) }]);
      return offer ? [{ offer, t }] : [];
    })
    .sort((a, b) => b.offer.margin - a.offer.margin || a.t.seconds - b.t.seconds);
  let picked: { offer: Option; risk: Stress; floor: number } | null = null;
  let warning: Stress | null = null;
  const before = new Map<number, RouteCost[]>();
  for (const { offer, t } of options) {
    if (picked && offer.margin < picked.floor) break;
    let panel = 0;
    const risk = challenge(setups, selected, offer.site, (ss) => {
      // challenge visits the same fixed panel in setup order at each time.
      const current = before.get(panel) ?? cost(start, ss);
      before.set(panel++, current);
      return { now: current, later: cost(t, ss) };
    });
    warning ??= risk;
    const floor = Math.min(offer.margin, risk.worst?.margin ?? Infinity);
    if (floor < 100 || risk.switchSite) continue;
    if (!picked || floor > picked.floor || (floor === picked.floor && t.seconds < picked.offer.seconds))
      picked = { offer, risk, floor };
  }
  const original = options[0]?.offer ?? null;
  const replaced = !!picked && picked.offer !== original;
  const recovered = replaced && !!(warning?.switchSite || (warning?.worst && warning.worst.margin < 100));
  return {
    offer: picked?.offer ?? original,
    risk: picked?.risk ?? warning,
    floor: picked?.floor ?? null,
    recovered,
    replaced,
    original,
    warning,
  };
}
