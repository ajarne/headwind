import type { Kind } from '../data/types';
import type { Ground } from './ground';
import type { Expected } from './picks';
import type { Hazard, Walk } from './planner';
import { segmentsCross, type Wire } from './wires';

/** Metres around a device that set it off, see you, or burn. Rounded from the game's own ranges. Things that are thrown
 * or shot are not listed: the feed does not say where they land. */
const REACHES: Partial<Record<Kind, number>> = { trap: 4.5, eye: 6, stall: 4.5 };

/** Half seconds it takes to cross such a zone at a run. The price is spread over them, so crossing costs it once. */
const CROSSING = 4;

/** Below this chance a setup is not worth a detour or a warning. */
export const LIKELY = 0.25;

/** About as long as a Toxic Screen gets, in metres. */
export const WALL = 50;

const waits = (s: Pick<Expected, 'kind'>) => s.kind in REACHES;

/** Spots found once per map and place: the planner and every comparison of sites ask again and again. */
const known = new WeakMap<Ground, Map<string, number[]>>();

/** Spots where an expected setup would notice or hurt you. */
export function reached(ground: Ground, { x, y, kind }: Pick<Expected, 'x' | 'y' | 'kind'>): number[] {
  const reach = REACHES[kind] ?? 0;
  const mine = known.get(ground) ?? new Map<string, number[]>();
  known.set(ground, mine);
  const key = `${kind} ${x} ${y}`;
  const kept = mine.get(key);
  if (kept) return kept;
  const out: number[] = [];
  for (let i = 0; i < ground.spots; i++) {
    const [u, v] = [ground.xs[i]! + 0.5, ground.ys[i]! + 0.5];
    if ((u - x) ** 2 + (v - y) ** 2 <= reach ** 2 && ground.sight(x, y, u, v) > 0.4) out.push(i);
  }
  mine.set(key, out);
  return out;
}

/** What to steer around: every likely setup that waits somewhere, priced at the chance that it is there. */
export function hazards(ground: Ground, setups: Expected[]): Hazard[] {
  return setups
    .filter((s) => waits(s) && s.chance >= 0.1)
    .map((s) => ({ spots: reached(ground, s), from: 0, to: 100, chance: 1 - (1 - s.chance) ** (1 / CROSSING) }));
}

/** The part of the map a place belongs to: "B" for "B Link", "Mid" for "Mid Doors". */
export const part = (zone: string) => zone.split(' ')[0]!;

/** Places a setup is listed under: where it stands or comes from, and what a wall runs across. */
const places = (s: Expected) => [s.zone, ...(s.covers ?? [])];

/** Does any step intersect the wall drawn on the map? Test the actual segments:
 * the crossing may be on a sample, or near a tip with the next sample beyond it. */
function through(ground: Ground, s: Expected, path: ArrayLike<number>): boolean {
  if (s.kind !== 'wall' || !s.aim) return false;
  const [ax, ay] = s.aim;
  if (!ax && !ay) return false;
  const wall: Wire = [s.x, s.y, s.x + WALL * ax, s.y + WALL * ay];
  for (let t = 1; t < path.length; t++) {
    const a = path[t - 1]!,
      b = path[t]!;
    if (a === b) continue;
    if (segmentsCross(wall, [ground.xs[a]! + 0.5, ground.ys[a]! + 0.5, ground.xs[b]! + 0.5, ground.ys[b]! + 0.5])) return true;
  }
  return false;
}

/** Likely setups that a walk runs into: devices that notice or hurt whoever passes there, and walls it goes through. */
export function crossed(ground: Ground, setups: Expected[], path: ArrayLike<number>): Expected[] {
  const on = new Set(Array.from(path));
  return setups.filter(
    (s) => s.chance >= LIKELY && (waits(s) ? reached(ground, s).some((spot) => on.has(spot)) : through(ground, s, path)),
  );
}

/** Likely setups around a site, by the names they are listed under: whatever the list says is at B counts for B. */
export function guarding(setups: Expected[], site: string): Expected[] {
  return setups.filter((s) => s.chance >= LIKELY && places(s).some((zone) => part(zone) === site));
}

/** What a setup counts for when sites are compared, in contact: running into it, or finding it around the site. */
export const IN_THE_WAY = 0.3;
export const AROUND = 0.1;

export const expectedOf = (setups: Expected[]) => setups.reduce((sum, s) => sum + s.chance, 0);

/** How hard a way in is: contact on it, and what they are likely to have set up there. */
export const effort = (walk: Walk, met: Expected[], waiting: Expected[]) =>
  walk.chance + IN_THE_WAY * expectedOf(met) + AROUND * expectedOf(waiting);
