import { expect, test } from 'vitest';
import type { Ability, Side, TrackRecord } from '../../src/data/types';
import { answer, asked, gun, uses, type Question, type Used } from '../../src/engine/used';
import { finding, firstKills, gunFinding, naming } from '../../src/ui/spots';
import { twoRooms } from './toy';

const ground = twoRooms();
const abilities: Ability[] = [
  ['trapwire', 'cypher', 'Trapwire', 'trap', true],
  ['dark-cover', 'omen', 'Dark Cover', 'smoke', false],
  ['toxic-screen', 'viper', 'Toxic Screen', 'wall', false],
  ['devour', 'reyna', 'Devour', 'other', false],
];
const five = (agents: string[]) => agents.map((agent, i): [string, string] => [`${agent} ${i}`, agent]);
const theirs = [five(['cypher', 'omen', 'jett', 'sova', 'reyna']), five(['viper', 'omen', 'jett', 'sova', 'reyna'])];
const side = {
  matches: theirs.map((players, i) => ({
    date: `2030-01-0${i + 1}`,
    event: 'Practice',
    patch: i ? '12.11' : '12.10',
    minutes: 40,
    vs: i ? 'Gulls' : 'Crabs',
    players: [...five(['a', 'b', 'c', 'd', 'e']), ...players],
  })),
  // four rounds in the first match, two in the second; the second round sees a plant at 30 s
  rounds: [0, 0, 0, 0, 1, 1].map((match, n) => ({
    match,
    n,
    won: true,
    first: 20,
    plant: n === 1 ? [30, 1, 1] : null,
    deaths: [],
    gear: [],
  })),
  setups: [],
  check: null,
} as unknown as Side;

const [x, y] = [ground.xs[40]!, ground.ys[40]!];
const zone = ground.zone[40]!;
const cast = (round: number, player: number, ability: number, second: number) => [
  round,
  player,
  ability,
  second + 60,
  x,
  y,
  zone,
];
const used: Used = {
  casts: new Uint8Array(
    [
      cast(0, 0, 0, -20),
      cast(0, 0, 0, -18), // two wires in the same place are one round
      cast(1, 0, 0, -5),
      cast(1, 1, 1, 12),
      cast(1, 1, 1, 45), // after the plant
      cast(3, 1, 1, 60),
      cast(4, 0, 2, 2),
      cast(5, 4, 3, 50), // what players do for themselves is not asked for
    ].flat(),
  ),
  guns: new Uint8Array(18),
  shots: new Uint8Array(),
};
const ask = (change: Partial<Question> = {}) =>
  answer(ground, abilities, side, used, 5, { show: 'placed', only: '', who: '', when: 'any', among: '', ...change });

test('a use is unpacked where and when it happened', () => {
  expect(uses(used.casts)[0]).toEqual({ round: 0, player: 0, ability: 0, second: -20, x: x + 0.5, y: y + 0.5, zone });
});

test('counts rounds, not uses, and only rounds in which they had the agent', () => {
  const { spots, marks, any } = ask();
  expect(marks).toHaveLength(4);
  expect(any).toBe(3);
  const wire = spots.find((s) => s.id.startsWith('trapwire'))!;
  expect([wire.hits, wire.of]).toEqual([
    [0, 1],
    [0, 1, 2, 3],
  ]);
  expect(wire.who).toEqual(['cypher 0']);
  const wall = spots.find((s) => s.id.startsWith('toxic-screen'))!;
  expect([wall.hits, wall.of]).toEqual([[4], [4, 5]]);
  expect(naming(wire)).toBe(`Cypher’s Trapwire at ${ground.meta.zones[zone]}`);
  expect(finding(ask(), 'placed').text).toBe(`Cypher’s Trapwire at ${ground.meta.zones[zone]} in 2 of 4 rounds.`);
});

test('every filter leaves what it says', () => {
  const smokes = (change: Partial<Question> = {}) => ask({ show: 'smoke', ...change }).marks.map((m) => [m.round, m.second]);
  expect(smokes()).toEqual([
    [1, 12],
    [1, 45],
    [3, 60],
  ]);
  expect(smokes({ when: 'early' })).toEqual([[1, 12]]);
  expect(smokes({ when: 'late' })).toEqual([[3, 60]]);
  expect(smokes({ when: 'plant' })).toEqual([[1, 45]]);
  expect(smokes({ when: 'before' })).toEqual([]);
  expect(smokes({ who: 'viper' })).toEqual([]);
  expect(smokes({ who: '@omen 1' })).toHaveLength(3);
  expect(smokes({ among: 'match:1' })).toEqual([]);
  expect(asked(side, 5, 'patch:12.11')).toEqual([4, 5]);
  expect(asked(side, 5, 'with:cypher')).toEqual([0, 1, 2, 3]);
  expect(asked(side, 5, 'last:1')).toEqual([4, 5]);
  expect(asked(side, 5, 'five:jett,omen,reyna,sova,viper')).toEqual([4, 5]);
  expect(asked(side, 5, 'nonsense')).toHaveLength(6);
  expect(finding(ask({ show: 'flash' }), 'flash').text).toBe('No flashes in 6 rounds.');
});

test('heat is the share of rounds with something near, however much of it', () => {
  const { heat } = ask({ among: 'match:0' });
  expect(heat[40]).toBe(Math.round(255 / 2)); // two rounds of four, although one had two wires
  const far = Array.from({ length: ground.spots }, (_, i) => i).find(
    (i) => Math.hypot(ground.xs[i]! - x, ground.ys[i]! - y) > 6,
  )!;
  expect(heat[far]).toBe(0);
});

test('follows the Operator: who has it, in how many full buys, and whether the holder goes to meet them', () => {
  const nobody = 255;
  const guns = new Uint8Array([
    ...[2, nobody, 1], // the third player has one on a full buy
    ...[2, nobody, 0], // and keeps it when they cannot buy everything
    ...[nobody, nobody, 1],
    ...[1, nobody, 1],
    ...[nobody, 2, 1],
    ...[nobody, nobody, 0],
  ]);
  // everybody stands on one spot all round: inside what defenders hold before the barrier drops, or beyond it
  const at = (reach: number) => Array.from({ length: ground.spots }, (_, i) => i).find((i) => ground.reach[i] === reach)!;
  const walks = new Uint8Array(6 * 10 * 100 * 2);
  for (let r = 0; r < 6; r++)
    for (let p = 0; p < 10; p++)
      for (let s = 0; s < 100; s++) {
        const spot = at(r === 0 ? 0 : 1);
        walks[((r * 10 + p) * 100 + s) * 2] = ground.xs[spot]!;
        walks[((r * 10 + p) * 100 + s) * 2 + 1] = ground.ys[spot]!;
      }
  const held = gun(ground, side, { ...used, guns }, walks, 5, { show: 'operator', who: '', among: '' });
  expect([held.any, held.full, held.bought]).toEqual([3, 4, 2]);
  expect(held.holders.map((h) => [h.name, h.rounds])).toEqual([
    ['jett 2', [0, 1]],
    ['omen 1', [3]],
  ]);
  expect(held.past).toEqual([0]);
  expect(held.spots.reduce((n, s) => n + s.hits.length, 0)).toBe(3);
  expect(gunFinding(held, 'operator', 20)).toEqual({
    text: 'An Operator in 2 of 4 full buys.',
    detail:
      'It changes hands: jett 2 2 and omen 1 1 of 3 rounds. The holder goes past their own barrier before 1:20 in 1 of 3: sometimes aggressive, sometimes not.',
  });
  const odin = gun(ground, side, { ...used, guns }, walks, 5, { show: 'odin', who: '', among: 'match:1' });
  expect(gunFinding(odin, 'odin', 20).text).toBe('An Odin in 1 of 1 full buy.');
  expect(gun(ground, side, { ...used, guns }, walks, 0, { show: 'odin', who: '', among: '' }).past).toBeNull();
});

test('says who had the first kill with an Operator and without, and whom it killed from where', () => {
  const nobody = 255;
  const guns = new Uint8Array([
    ...[2, nobody, 1],
    ...[2, nobody, 0],
    ...[nobody, nobody, 1],
    ...[1, nobody, 1],
    ...[nobody, 2, 1], // an Odin is no Operator
    ...[nobody, nobody, 0], // and here they could not have bought one
  ]);
  // who died, in half-seconds: 0-4 are the others, 5-9 are theirs
  const deaths = [[[6, 90], [1, 20]], [[7, 30], [0, 31]], [[3, 44]], [], [[9, 12]], [[2, 9]]]; // prettier-ignore
  const fought = { ...side, rounds: side.rounds.map((r, i) => ({ ...r, deaths: deaths[i]! })) } as unknown as Side;
  const shots = new Uint8Array([
    ...[0, 2, 10, 1, 2, 3, 4, 1],
    ...[1, 2, 15, 5, 6, 7, 8, 0],
    ...[1, 3, 15, 5, 6, 7, 8, 0], // picked up by somebody else
    ...[2, 2, 22, 9, 9, 1, 1, 1], // nobody had one when the barrier dropped
  ]);
  const walks = new Uint8Array(6 * 10 * 100 * 2).fill(255);
  const seen = gun(ground, fought, { ...used, guns, shots }, walks, 5, { show: 'operator', who: '', among: '' });
  expect(seen.armed).toEqual({ rounds: 2, first: 1 }); // nobody died in the fourth round
  expect(seen.bare).toEqual({ rounds: 2, first: 1 });
  expect(seen.kills).toEqual([
    { round: 0, second: 10, line: [1, 2, 3, 4], opens: true },
    { round: 1, second: 15, line: [5, 6, 7, 8], opens: false },
  ]);
  expect(gun(ground, fought, { ...used, guns, shots }, walks, 5, { show: 'odin', who: '', among: '' }).kills).toEqual([]);

  const record = {
    dfn: { with: { first: 0.59 }, without: { first: 0.53 } },
    atk: { with: { first: 0.51 }, without: { first: 0.47 } },
    left: { survives: 0.126 },
  } as TrackRecord['firstKill'];
  const all = 'Over all defenders it is 59% with an Operator and 53% without.';
  expect(firstKills(seen, record, true)).toBe(all); // two rounds say nothing
  const more = { ...seen, armed: { rounds: 36, first: 17 }, bare: { rounds: 40, first: 26 } };
  expect(firstKills(more, record, true)).toBe(
    `With it the first kill was theirs in 17 of 36 rounds, without it in 26 of 40 full buys. Do not plan on that: of such a lead 13% is left in the next match. ${all}`,
  );
  expect(firstKills(more, undefined, true)).toBe(
    'With it the first kill was theirs in 17 of 36 rounds, without it in 26 of 40 full buys.',
  );
});
