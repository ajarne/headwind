import type { Ability, Kind, MapMeta, Placement, Side } from '../data/types';
import type { Ground } from './ground';

/** One use of an ability on their tape. */
export interface Use {
  /** index into the rounds on tape */
  round: number;
  /** 0-4, the one of their five who did it */
  player: number;
  /** place in the list of abilities */
  ability: number;
  /** seconds after the barrier dropped, negative before */
  second: number;
  x: number;
  y: number;
  zone: number;
}

/** Everything on their tape as the pipeline packs it (pipeline/headwind/casts.py). */
export interface Used {
  /** [use, 7]: round, player, ability, second + 60, x, y, place */
  casts: Uint8Array;
  /** [round, 3]: who has an Operator and who an Odin when the barrier drops, 255 for nobody, and whether it is a full buy */
  guns: Uint8Array;
  /** [kill, 8]: everybody they killed with an Operator: round, player, second, from x and y, to x and y, first of the round? */
  shots: Uint8Array;
}

const EARLIEST = -60;
const NOBODY = 255;

export function uses(casts: Uint8Array): Use[] {
  return Array.from({ length: casts.length / 7 }, (_, i) => {
    const [round, player, ability, second, x, y, zone] = casts.subarray(i * 7, i * 7 + 7);
    return {
      round: round!,
      player: player!,
      ability: ability!,
      second: second! + EARLIEST,
      x: x! + 0.5,
      y: y! + 0.5,
      zone: zone!,
    };
  });
}

/** What they used in one round, without what players do for themselves. */
export const gearOf = (abilities: Ability[], used: Used | undefined, round: number) =>
  (used ? uses(used.casts) : []).flatMap(({ round: r, ability, x, y, second }) => {
    const kind = abilities[ability]![3];
    return r === round && kind !== 'other' ? [{ kind, x, y, second }] : [];
  });

/** What to look for, in the order in which a scout asks for it. */
export const SHOWS = [
  { id: 'placed', name: 'Placed', sign: 'trap', of: ([, , , kind, stays]) => stays || kind === 'trap' || kind === 'wall' },
  { id: 'recon', name: 'Recon', sign: 'recon', of: ([, , , kind]) => kind === 'recon' },
  { id: 'smoke', name: 'Smokes', sign: 'smoke', of: ([, , , kind]) => kind === 'smoke' },
  { id: 'stall', name: 'Stall', sign: 'stall', of: ([, , , kind]) => kind === 'stall' || kind === 'strike' },
  { id: 'flash', name: 'Flashes', sign: 'flash', of: ([, , , kind]) => kind === 'flash' },
  { id: 'move', name: 'Movement', sign: 'move', of: ([, , , kind]) => kind === 'move' },
  { id: 'ult', name: 'Ultimates', sign: 'ult', of: ([, , , kind]) => kind === 'ult' },
  { id: 'operator', name: 'Operator', sign: 'operator', of: () => false },
  { id: 'odin', name: 'Odin', sign: 'odin', of: () => false },
] as const satisfies { id: string; name: string; sign: Kind | 'operator' | 'odin'; of: (ability: Ability) => boolean }[];
export type Show = (typeof SHOWS)[number]['id'];

export const WHENS = ['any', 'before', 'early', 'late', 'plant'] as const;
export type When = (typeof WHENS)[number];
/** "Early" ends here, in seconds after the barrier drops. */
export const EARLY = 20;

export interface Question {
  show: Show;
  /** one ability by its id, or '' for all of that kind */
  only: string;
  /** an agent, or a player as "@name", or '' for anybody */
  who: string;
  when: When;
  /** '' for all matches, "match:3", "last:3", "patch:12.11", "with:viper" or "five:omen,sova,…" */
  among: string;
}

/** Rounds on tape that a question is about. */
export function asked(side: Side, from: number, among: string): number[] {
  const [what, value = ''] = among.split(/:(.*)/);
  const wanted = side.matches.map((m, i) => {
    const agents = m.players.slice(from, from + 5).map(([, agent]) => agent);
    if (what === 'match') return i === Number(value);
    if (what === 'last') return i >= side.matches.length - Number(value);
    if (what === 'patch') return m.patch === value;
    if (what === 'with') return agents.includes(value);
    if (what === 'five') return [...agents].sort().join() === value;
    return true;
  });
  return side.rounds.flatMap((r, i) => (wanted[r.match] ? [i] : []));
}

/** One thing in one place, and the rounds it was there. */
export interface Spot {
  id: string;
  kind: Kind | 'operator' | 'odin';
  /** "Turret"; for a gun, nothing */
  label: string;
  /** it stands there; everything else was thrown or shot from there */
  stays: boolean;
  agent: string;
  zone: string;
  /** where it was most of the time, in metres */
  x: number;
  y: number;
  /** who did it, most often first */
  who: string[];
  /** rounds with it, and rounds in which it was possible: with the agent on the team, or with the gun in hand */
  hits: number[];
  of: number[];
  /** usual moment, in seconds after the barrier dropped */
  second: number;
  /** share of rounds in which other teams with the agent do this here, if that is known */
  usual: number | null;
  /** places a wall runs across, and its direction */
  covers?: string[];
  aim?: [number, number] | null;
}

export interface Answer {
  rounds: number[];
  spots: Spot[];
  /** what is behind the spots, one mark each */
  marks: { x: number; y: number; second: number; round: number }[];
  /** share of the rounds with something within `REACH`, per square metre of floor, as bytes */
  heat: Uint8Array;
  /** rounds with any of it at all */
  any: number;
}

/** Heat counts a round for every place this near, in metres. */
export const REACH = 4;

const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!;

function heatOf(ground: Ground, marks: Answer['marks'], rounds: number): Uint8Array {
  const seen = new Int32Array(ground.spots).fill(-1);
  const count = new Uint16Array(ground.spots);
  const near: [number, number][] = [];
  for (let dy = -REACH; dy <= REACH; dy++)
    for (let dx = -REACH; dx <= REACH; dx++) if (dx * dx + dy * dy <= REACH * REACH) near.push([dx, dy]);
  // round by round, so that a round counts once however much of it is near
  for (const { x, y, round } of [...marks].sort((a, b) => a.round - b.round)) {
    const at = ground.spotAt(x, y, 2);
    if (at < 0) continue;
    for (const [dx, dy] of near) {
      const spot = ground.neighbour(at, dx, dy);
      if (spot < 0 || seen[spot] === round) continue;
      seen[spot] = round;
      count[spot]!++;
    }
  }
  return Uint8Array.from(count, (n) => (rounds ? Math.round((255 * n) / rounds) : 0));
}

const usualOf = (meta: MapMeta, defending: boolean) =>
  new Map((defending ? meta.usual.dfn : meta.usual.atk).map((s) => [`${s.ability} ${s.zone}`, s.normal]));

/**
 * What they did with something, how often and where. `from` is the first of their players in a round, 0 when they attack
 * and 5 when they defend.
 */
export function answer(ground: Ground, abilities: Ability[], side: Side, used: Used, from: number, q: Question): Answer {
  const rounds = asked(side, from, q.among);
  const inside = new Set(rounds);
  const { meta } = ground;
  const player = (round: number, p: number) => side.matches[side.rounds[round]!.match]!.players[from + p]!;
  const wanted = (round: number, p: number) => {
    if (!q.who) return true;
    const [name, agent] = player(round, p);
    return q.who.startsWith('@') ? name === q.who.slice(1) : agent === q.who;
  };
  const show = SHOWS.find((s) => s.id === q.show)!;
  const found = uses(used.casts).filter((u) => {
    const ability = abilities[u.ability]!;
    if (!inside.has(u.round) || (q.only ? ability[0] !== q.only : !show.of(ability)) || !wanted(u.round, u.player)) return false;
    const plant = side.rounds[u.round]!.plant?.[0] ?? Infinity;
    if (q.when === 'before') return u.second < 0;
    if (q.when === 'early') return u.second >= 0 && u.second <= Math.min(EARLY, plant);
    if (q.when === 'late') return u.second > EARLY && u.second <= plant;
    if (q.when === 'plant') return u.second > plant;
    return true;
  });

  const played = new Map<string, number[]>(); // rounds with each agent
  for (const r of rounds)
    for (let p = 0; p < 5; p++) {
      if (!wanted(r, p)) continue;
      const agent = player(r, p)[1];
      const those = played.get(agent);
      if (those) those.push(r);
      else played.set(agent, [r]);
    }
  const usual = usualOf(meta, from === 5);
  const planned = new Map<string, Placement>(side.setups.map((s) => [`${s.ability} ${s.zone}`, s]));
  const groups = new Map<string, Use[]>();
  for (const u of found) {
    const id = `${abilities[u.ability]![0]} ${meta.zones[u.zone]!}`;
    const group = groups.get(id);
    if (group) group.push(u);
    else groups.set(id, [u]);
  }
  const spots = [...groups].map(([id, all]): Spot => {
    const [, agent, label, kind, stays] = abilities[all[0]!.ability]!;
    const names = new Map<string, number>();
    for (const u of all) names.set(player(u.round, u.player)[0], (names.get(player(u.round, u.player)[0]) ?? 0) + 1);
    return {
      id,
      kind,
      label,
      stays,
      agent,
      zone: meta.zones[all[0]!.zone]!,
      ...middle(all),
      who: [...names].sort((a, b) => b[1] - a[1]).map(([name]) => name),
      hits: [...new Set(all.map((u) => u.round))],
      of: played.get(agent) ?? [],
      second: median(all.map((u) => u.second)),
      // the usual share is counted over whole rounds, so it says nothing about a part of them
      usual: q.when === 'any' ? (usual.get(id) ?? null) : null,
      covers: planned.get(id)?.covers,
      aim: planned.get(id)?.aim,
    };
  });
  spots.sort((a, b) => b.hits.length - a.hits.length || a.id.localeCompare(b.id));
  const marks = found.map(({ x, y, second, round }) => ({ x, y, second, round }));
  return { rounds, spots, marks, heat: heatOf(ground, marks, rounds.length), any: new Set(found.map((u) => u.round)).size };
}

/** The place most of them are close to: the one with the smallest distance to all others. */
function middle(all: { x: number; y: number }[]): { x: number; y: number } {
  const some = all.length > 60 ? all.filter((_, i) => i % Math.ceil(all.length / 60) === 0) : all;
  const far = (a: { x: number; y: number }) => some.reduce((sum, b) => sum + Math.hypot(a.x - b.x, a.y - b.y), 0);
  const best = some.reduce((a, b) => (far(b) < far(a) ? b : a));
  return { x: best.x, y: best.y };
}

/** A gun is followed for this long, in seconds, or until the first shot that hurt somebody. */
export const WATCH = 20;

export interface GunAnswer extends Answer {
  /** rounds in which they could buy everything, and in how many of those they had the gun */
  full: number;
  bought: number;
  /** who has it, most often first */
  holders: { name: string; agent: string; rounds: number[] }[];
  /** rounds in which the holder went past the barrier that held the team back, within `WATCH`; null for attackers */
  past: number[] | null;
  /** which of the five has it, per round on tape, 255 for nobody */
  holder: Uint8Array;
  /** how the rounds with it began, and those in which they could buy everything and had none */
  armed: Beginning;
  bare: Beginning;
  /** everybody the holders killed with it. Only for the Operator */
  kills: Kill[];
}

/** Rounds in which somebody died, and in how many of them the first one was not theirs. */
export interface Beginning {
  rounds: number;
  first: number;
}

/** From the holder to the one who fell, in metres. */
export interface Kill {
  round: number;
  /** after the barrier dropped */
  second: number;
  line: [number, number, number, number];
  opens: boolean;
}

/** Was the first of the ten to die one of the others? Null if nobody died. */
function drewFirst(round: Side['rounds'][number], from: number): boolean | null {
  const [first] = [...round.deaths].sort((a, b) => a[1] - b[1]);
  return first ? first[0] < from || first[0] >= from + 5 : null;
}

const beginning = (side: Side, rounds: number[], from: number): Beginning => {
  const known = rounds.map((r) => drewFirst(side.rounds[r]!, from)).filter((theirs) => theirs !== null);
  return { rounds: known.length, first: known.filter(Boolean).length };
};

/** The same for an Operator or an Odin: who has it, in how many full buys, and where the holder stands. */
export function gun(
  ground: Ground,
  side: Side,
  used: Used,
  walks: Uint8Array,
  from: number,
  q: Pick<Question, 'show' | 'who' | 'among'>,
): GunAnswer {
  const rounds = asked(side, from, q.among);
  const column = q.show === 'odin' ? 1 : 0;
  const { zones } = ground.meta;
  const holder = new Uint8Array(side.rounds.length).fill(NOBODY);
  const holders = new Map<string, GunAnswer['holders'][number]>();
  const posts = new Map<string, { zone: string; hits: number[]; who: string[]; at: { x: number; y: number }[] }>();
  const marks: Answer['marks'] = [];
  const past: number[] = [];
  let [full, bought] = [0, 0];
  for (const r of rounds) {
    full += used.guns[r * 3 + 2]!;
    const p = used.guns[r * 3 + column]!;
    if (p === NOBODY) continue;
    const [name, agent] = side.matches[side.rounds[r]!.match]!.players[from + p]!;
    if (q.who && q.who !== agent && q.who !== `@${name}`) continue;
    holder[r] = p;
    bought += used.guns[r * 3 + 2]!;
    const seen = holders.get(name) ?? { name, agent, rounds: [] };
    holders.set(name, { ...seen, agent, rounds: [...seen.rounds, r] });
    const until = Math.min(WATCH, side.rounds[r]!.first ?? WATCH);
    const stays = new Map<number, { x: number; y: number }[]>();
    let out = false;
    for (let s = 0; s <= until; s++) {
      const at = (r * 10 + from + p) * 200 + s * 2;
      if (walks[at] === 255) break;
      const [x, y] = [walks[at]! + 0.5, walks[at + 1]! + 0.5];
      const spot = ground.spotAt(x, y);
      if (spot < 0) continue;
      out ||= !ground.reach[spot];
      if (s < 5) continue; // still on the way
      marks.push({ x, y, second: s, round: r });
      const zone = ground.zone[spot]!;
      stays.set(zone, [...(stays.get(zone) ?? []), { x, y }]);
    }
    if (out) past.push(r);
    const [longest] = [...stays].sort((a, b) => b[1].length - a[1].length);
    if (!longest) continue;
    const zone = zones[longest[0]]!;
    const post = posts.get(zone) ?? { zone, hits: [], who: [], at: [] };
    posts.set(zone, { ...post, hits: [...post.hits, r], who: [...post.who, name], at: [...post.at, middle(longest[1])] });
  }
  const held = rounds.filter((r) => holder[r] !== NOBODY);
  const bare = rounds.filter((r) => used.guns[r * 3 + 2] && used.guns[r * 3 + column] === NOBODY);
  const asks = new Set(held);
  const kills = Array.from({ length: q.show === 'operator' ? used.shots.length / 8 : 0 }, (_, i) => {
    const [round, player, second, ax, ay, bx, by, opens] = used.shots.subarray(i * 8, i * 8 + 8);
    const line: Kill['line'] = [ax!, ay!, bx!, by!];
    return { player: player!, kill: { round: round!, second: second!, line, opens: opens === 1 } };
  }).filter(({ player, kill }) => asks.has(kill.round) && holder[kill.round] === player);
  const spots = [...posts.values()].map((post): Spot => {
    const often = new Map<string, number>();
    for (const name of post.who) often.set(name, (often.get(name) ?? 0) + 1);
    return {
      id: `${q.show} ${post.zone}`,
      kind: q.show === 'odin' ? 'odin' : 'operator',
      label: '',
      stays: true,
      agent: '',
      zone: post.zone,
      ...middle(post.at),
      who: [...often].sort((a, b) => b[1] - a[1]).map(([name]) => name),
      hits: post.hits,
      of: held,
      second: 5,
      usual: null,
    };
  });
  spots.sort((a, b) => b.hits.length - a.hits.length || a.zone.localeCompare(b.zone));
  return {
    rounds,
    spots,
    marks,
    heat: heatOf(ground, marks, held.length),
    any: held.length,
    full,
    bought,
    holders: [...holders.values()].sort((a, b) => b.rounds.length - a.rounds.length),
    past: from === 5 ? past : null,
    holder,
    armed: beginning(side, held, from),
    bare: beginning(side, bare, from),
    kills: kills.map(({ kill }) => kill),
  };
}
