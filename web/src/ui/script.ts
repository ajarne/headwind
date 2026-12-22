import type { MapMeta } from '../data/types';
import type { Ground } from '../engine/ground';
import { directions } from '../engine/legs';
import type { Expected } from '../engine/picks';
import type { Walk } from '../engine/planner';
import type { Wire } from '../engine/wires';
import { clock, list, mapName, NUMBERS, percent } from './format';
import { spoken, type Climate } from './outlook';

/** One sentence of the spoken report and what the map does meanwhile. */
export interface Line {
  text: string;
  /** stretch of the round to play, in seconds */
  run: [from: number, to: number];
  /** places to point at, by zone number */
  zones?: number[];
  /** setup to point at */
  setup?: Expected;
  /** number of the site to which the way in is drawn */
  route?: number;
  /** line to string */
  wire?: Wire;
}

function expected(setups: Expected[]): Line[] {
  return setups.map((s, i) => ({ text: spoken(s, i === 0), run: [4 + i * 4, 8 + i * 4], setup: s }));
}

/** The weather report for an attack, in the order a presenter would walk through the map. About half a minute. */
export function attackScript(ground: Ground, team: string, top: Expected[], said: Climate, plan: Plan | null): Line[] {
  const lines: Line[] = [
    { text: `Attacking into ${team} on ${mapName(ground.meta.name)}.`, run: [0, 4] },
    ...expected(top),
    { text: said.text, run: [Math.max(0, said.second - 4), said.second + 5], zones: [said.zone] },
  ];
  if (!plan) return lines;
  const { walk, site, usual, size, goal, turn } = plan;
  const steps = directions(ground, walk.path, site);
  const leave = steps[0]!.at;
  const through = steps.flatMap((s) => s.zone ?? []);
  const who = size > 1 ? `${NUMBERS[size]} together` : 'one player alone';
  return [
    ...lines,
    {
      text: `The quiet way to ${site}: ${leave ? `wait, and leave at ${clock(leave)}` : 'go right away'}${through.length ? `, through ${list(through)}` : ''}. On the site at ${clock(walk.arrive)}.`,
      run: [0, walk.arrive],
      route: goal,
    },
    {
      text: `For ${who} that is ${percent(walk.chance)} contact${usual === null ? '' : `, against ${percent(usual)} on the usual ways`}.${turn ? '' : ' Good luck.'}`,
      run: [Math.max(0, walk.arrive - 12), walk.arrive],
      route: goal,
    },
    ...(turn
      ? [{ text: `${turn.text} Good luck.`, run: [0, turn.arrive] as Line['run'], route: turn.goal, setup: turn.setup }]
      : []),
  ];
}

interface Plan {
  site: string;
  walk: Walk;
  /** what so many people would meet on the ways teams usually take to this site */
  usual: number | null;
  size: number;
  /** number of the site */
  goal: number;
  /** "No wall? Go A through A Lobby and A Sewer." */
  turn: { text: string; arrive: number; goal: number; setup: Expected } | null;
}

/** The same for the other half: what they open with and where to listen. */
export function defenceScript(meta: MapMeta, team: string, top: Expected[], said: Climate): Line[] {
  const [best] = meta.stations;
  const lines: Line[] = [
    { text: `Defending ${mapName(meta.name)} against ${team}.`, run: [0, 4] },
    ...expected(top),
    { text: said.text, run: [Math.max(0, said.second - 4), said.second + 5], zones: [said.zone] },
  ];
  if (!best) return lines;
  const [side] = Object.entries(best.sites).sort((a, b) => b[1] - a[1]);
  const early = best.lead === null ? '' : `, typically ${Math.round(best.lead)} seconds before they reach a site`;
  const target = side ? ` Of the ones it catches with a known target, ${percent(side[1])} go ${side[0]}.` : '';
  return [
    ...lines,
    {
      text: `Listen at ${best.name}. A wire there notices ${percent(best.catches)} of all attacks${early}.${target} Good luck.`,
      run: [0, 35],
      wire: best.line,
    },
  ];
}
