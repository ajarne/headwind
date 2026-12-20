import type { Ground } from './ground';
import { AROUND, crossed, effort, guarding, IN_THE_WAY } from './hazards';
import type { Expected } from './picks';
import type { Walk } from './planner';

/** Hundredths of a point. Only contact is a risk. Utility prices are the analyst's policy. */
export interface RouteCost {
  site: string;
  contact: number;
  absent: number;
  present: number;
}

export interface Card {
  version: 1;
  practice: true;
  team: string;
  map: string;
  setup: string;
  hits: number;
  rounds: number;
  forecastPct: number;
  chancePct: number;
  routes: RouteCost[];
  call: string;
  note: string;
}

/** One decision at one shared arrival. Holding paths fixed makes the sweep about just one assumption. */
export function priceRoute(ground: Ground, walk: Walk, site: string, all: Expected[], selected: Expected): RouteCost {
  const others = all.filter((s) => s !== selected);
  const met = crossed(ground, others, walk.path);
  const near = guarding(others, site).filter((s) => !met.includes(s));
  const absent = Math.round(10000 * effort(walk, met, near));
  // Once selected for a stress test we vary this item continuously through the usual 25% cut-off.
  const forced = [{ ...selected, chance: 1 }];
  const weight = crossed(ground, forced, walk.path).length ? IN_THE_WAY : guarding(forced, site).length ? AROUND : 0;
  return { site, contact: Math.round(10000 * walk.chance), absent, present: absent + Math.round(weight * 10000) };
}

/** A slow approach cannot be compared to an impossible early arrival. Intersect the actual clocks. */
export function sharedClocks(walks: Walk[][]) {
  const byTime = walks.map((site) => new Map(site.map((w) => [w.arrive, w])));
  return (walks[0] ?? []).flatMap((w) =>
    byTime.every((m) => m.has(w.arrive)) ? [{ seconds: w.arrive, walks: byTime.map((m) => m.get(w.arrive)!) }] : [],
  );
}

export const price = (r: RouteCost, p: number) => r.absent * (100 - p) + r.present * p;
export const score = (r: RouteCost, p: number) => (price(r, p) / 10000).toFixed(2);
export function bestRoute(routes: RouteCost[], p: number) {
  return routes.reduce((best, row) => (price(row, p) < price(best, p) ? row : best));
}
export function bands(routes: RouteCost[]) {
  const slices: { site: string; from: number; to: number }[] = [];
  for (let p = 0; p <= 100; p++) {
    const site = bestRoute(routes, p).site;
    const prev = slices.at(-1);
    if (prev?.site === site) prev.to = p;
    else slices.push({ site, from: p, to: p });
  }
  return slices;
}
export function revise(card: Card, chancePct: number, note: string): Card {
  return { ...card, chancePct, call: bestRoute(card.routes, chancePct).site, note };
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => Object.hasOwn(b, k) && same(Reflect.get(a, k), Reflect.get(b, k)))
  );
}

// JSON.parse rounds to binary floats. A fractional edit such as 58.0000000000000001
// can otherwise look like the original integer. Check the original digits once the
// JSON and shape are known, retaining exact integers written as 58.0 or 5.8e1.
function checkLiterals(raw: string, expected: Card) {
  const syntax = raw.replace(/"(?:[^"\\]|\\.)*"/g, '');
  const fields = Object.keys(expected).length + expected.routes.reduce((sum, r) => sum + Object.keys(r).length, 0);
  if (syntax.split(':').length - 1 !== fields) throw new Error('Duplicate field. Keep one value.');
  for (const [literal, whole, fraction = '', exponent = '0'] of syntax.matchAll(/-?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?/g)) {
    // Match the IDE's 64-character literal limit and signed 32-bit decimal scale.
    const power = Number(exponent);
    const scale = fraction.length - power;
    if (
      literal.length > 64 ||
      power > 2147483647 ||
      scale > 2147483647 ||
      !Number.isSafeInteger(Number(literal)) ||
      (scale > 0 && /[1-9]/.test((whole! + fraction).slice(-scale)))
    )
      throw new Error('Use exact whole numbers in the practice card.');
  }
}

/** Never execute, merge or accept route scores from a file. Rebuild the card from this screen and compare every field. */
export function readReview(raw: string, original: Card): Card {
  if (raw.length > 16384 || new TextEncoder().encode(raw).length > 16384)
    throw new Error('Choose a Headwind practice card under 16 KB.');
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('This file is not valid JSON. Download the practice card again.');
  }
  if (!value || typeof value !== 'object') throw new Error('Choose a Headwind practice card.');
  const { chancePct, note, call } = value as Partial<Card>;
  if (typeof chancePct !== 'number' || !Number.isInteger(chancePct) || chancePct < 0 || chancePct > 100)
    throw new Error('Use a whole percentage from 0 to 100.');
  if (typeof note !== 'string' || note.length > 180 || /[\p{Cc}\p{Zl}\p{Zp}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(note))
    throw new Error('Use a single line of up to 180 characters without hidden formatting controls for the call.');
  const next = revise(original, chancePct, note);
  if (!same(value, { ...next, call }))
    throw new Error(
      'The evidence doesn’t match these routes. Restore the original team, setup, group size and arrival, then try again.',
    );
  checkLiterals(raw, next);
  if (call !== next.call)
    throw new Error(
      `The call is stale. At ${chancePct}% the recommended site is ${next.call}. Fix the call in WebStorm and reload the card.`,
    );
  return next;
}

/** Cost of holding a call instead of taking the best alternative. The maximum
 * of affine differences is convex, hence an endpoint is sufficient. Earlier
 * endpoint wins a tie, just as in the WebStorm inspection. */
export function worstMiss(routes: RouteCost[], held: RouteCost) {
  const at = (p: number) => {
    const best = bestRoute(routes, p);
    return { p, site: best.site, extra: (price(held, p) - price(best, p)) / 100 };
  };
  const low = at(0),
    high = at(100);
  return high.extra > low.extra ? high : low;
}
