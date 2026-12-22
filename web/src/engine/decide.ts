import { AROUND, IN_THE_WAY, LIKELY } from './hazards';
import type { Expected } from './picks';

/** What a decision needs to know about the way to one site. */
interface Option {
  /** contact and setups in one number (hazards.ts) */
  effort: number;
  crossed: Expected[];
  waiting: Expected[];
}

/** One setup that decides where to go: is it there or not, and which site is easier then? */
export interface Switch {
  setup: Expected;
  /** the call changes when it is `there`, or when it is `missing` */
  when: 'there' | 'missing';
  site: number;
  /** by how much the other site is easier then, in chance of contact */
  gain: number;
}

/** What one setup adds to the effort of a way if it is there for sure. */
const weight = ({ crossed, waiting }: Option, s: Expected) =>
  crossed.includes(s) ? IN_THE_WAY : waiting.includes(s) ? AROUND : 0;

const least = (efforts: number[]) => efforts.reduce((b, e, i) => (e < efforts[b]! ? i : b), 0);

/** Players see these from afar when the barrier drops. A wire or a bot has to be found first. */
const PLAIN = new Set<Expected['kind']>(['wall', 'smoke', 'eye']);

/** Below this a change of plan is not worth the words, in chance of contact. */
const WORTH = 0.03;

/**
 * The call is the easiest way in. What would change it? Take every likely setup on its own, once as certain and once as
 * missing, leave the ways as they are, and look which site is the easiest then. Of the setups that change the call, the one
 * that counts most is worth telling a team: things they can see as the round begins before things they have to look for.
 */
export function pivot(ways: Option[], setups: Expected[]): Switch | null {
  const call = least(ways.map((w) => w.effort));
  let best: Switch | null = null;
  for (const setup of setups) {
    if (setup.chance < LIKELY) break; // likeliest first
    for (const when of ['missing', 'there'] as const) {
      const now = when === 'there' ? 1 : 0;
      const efforts = ways.map((w) => w.effort + weight(w, setup) * (now - setup.chance));
      const site = least(efforts);
      const gain = efforts[call]! - efforts[site]!;
      if (site === call || gain < WORTH) continue;
      const plain = PLAIN.has(setup.kind);
      const better = !best || (plain === PLAIN.has(best.setup.kind) ? gain > best.gain : plain);
      if (better) best = { setup, when, site, gain };
    }
  }
  return best;
}
