import type { Ground } from './ground';

export interface Leg {
  zone: string;
  /** seconds after the barrier drops */
  from: number;
  to: number;
  /** stands more or less still here for this long, in seconds */
  wait: number;
}

const SHORT = 1.5;

/** Turn a planned walk into directions: places in order, when to enter them and where to hold. */
export function legs(ground: Ground, path: ArrayLike<number>): Leg[] {
  const raw: Leg[] = [];
  for (let t = 0; t < path.length; t++) {
    const zone = ground.zoneName(path[t]!);
    const last = raw.at(-1);
    if (last?.zone === zone) last.to = t / 2;
    else raw.push({ zone, from: t / 2, to: t / 2, wait: 0 });
  }
  // brushing a corner of a place is not worth a line; the last place always is
  const out: Leg[] = [];
  raw.forEach((leg, i) => {
    const last = out.at(-1);
    if (last && (last.zone === leg.zone || (leg.to - leg.from < SHORT && i < raw.length - 1))) last.to = leg.to;
    else out.push({ ...leg });
  });
  for (const leg of out) leg.wait = longestStop(ground, path, Math.round(leg.from * 2), Math.round(leg.to * 2));
  return out;
}

/** Longest time spent within 2.5 m of one point, in seconds; below three seconds it does not count as waiting. */
function longestStop(ground: Ground, path: ArrayLike<number>, from: number, to: number): number {
  let best = 0;
  for (let a = from, b = from; a <= to; a++) {
    b = Math.max(a, b);
    while (
      b < to &&
      Math.hypot(ground.xs[path[b + 1]!]! - ground.xs[path[a]!]!, ground.ys[path[b + 1]!]! - ground.ys[path[a]!]!) <= 2.5
    )
      b++;
    best = Math.max(best, b - a);
  }
  return best >= 6 ? best / 2 : 0;
}

/** Doors that turn when somebody opens them, which everybody hears. The storm map learned from rounds in which people did. */
const LOUD: Record<string, string[]> = { lotus: ['A Door', 'C Door'] };

export interface Step {
  /** seconds after the barrier drops */
  at: number;
  text: string;
  loud: boolean;
  /** the place it leads to, if that is worth naming */
  zone: string | null;
  /** how long to stay, in seconds, 0 for running on */
  hold: number;
}

/** The same as calls one can give: when to leave, what to pass and when to be there. */
export function directions(ground: Ground, path: ArrayLike<number>, site: string): Step[] {
  const home = path[0]!;
  const far = (t: number) => Math.hypot(ground.xs[path[t]!]! - ground.xs[home]!, ground.ys[path[t]!]! - ground.ys[home]!) > 2.5;
  let leave = 0;
  while (leave < path.length - 1 && !far(leave)) leave++;
  const here = ground.zoneName(home);
  const first: Step = {
    at: leave < 6 ? 0 : leave / 2,
    text: `Leave ${/spawn/i.test(here) ? 'spawn' : here}`,
    zone: null,
    hold: 0,
    loud: false,
  };
  const steps = [first];
  const doors = LOUD[ground.meta.name] ?? [];
  // wandering across a border while waiting is not a step on the way
  for (const leg of legs(ground, path).slice(0, -1)) {
    const last = steps.at(-1)!;
    if (leg.to <= last.at || (last === first && leg.zone === here)) continue;
    if (last === first && leg.from <= first.at + 0.5) first.zone = leg.zone;
    else {
      const loud = doors.includes(leg.zone);
      steps.push({ at: leg.from, text: leg.zone, zone: leg.zone, hold: Math.round(leg.wait), loud });
    }
  }
  steps.push({ at: (path.length - 1) / 2, text: `On ${site}`, zone: null, hold: 0, loud: false });
  return steps;
}
