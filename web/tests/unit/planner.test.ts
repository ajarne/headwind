import { expect, test } from 'vitest';
import { crossed, effort, guarding, hazards, reached } from '../../src/engine/hazards';
import { directions, legs } from '../../src/engine/legs';
import { verdict } from '../../src/ui/FlightPlan';
import { arriving, Planner, REACH } from '../../src/engine/planner';
import { shots } from '../../src/scene/lines';
import { setup, twoRooms } from './toy';

const ground = twoRooms();
const planner = new Planner(ground);

test('every step is one a player can make, and the last one is on the site', () => {
  const walk = planner.plan(0, 45).at(-1)!;
  for (let t = 1; t < walk.path.length; t++) {
    const [a, b] = [walk.path[t - 1]!, walk.path[t]!];
    expect(Math.hypot(ground.xs[a]! - ground.xs[b]!, ground.ys[a]! - ground.ys[b]!)).toBeLessThanOrEqual(REACH);
  }
  expect(ground.onSite(0, walk.path.at(-1)!)).toBe(true);
});

test('nobody is sent back where they came from', () => {
  for (const { path } of planner.plan(0, 45, 5)) {
    for (let t = 1; t < path.length; t++) {
      const [a, b] = [path[t - 1]!, path[t]!];
      const closer = ground.toSite(0, b) <= ground.toSite(0, a);
      expect(closer || ground.fromSpawn[b]! >= ground.fromSpawn[a]!).toBe(true);
    }
  }
});

test('a walk with time to spare waits until the corridor has calmed down', () => {
  const walks = planner.plan(0, 45);
  const inCorridor = (path: Int32Array) => Array.from(path).findIndex((s) => ground.xs[s]! > 20) / 2;
  expect(inCorridor(walks.at(-1)!.path)).toBeGreaterThanOrEqual(11.5);
  expect(walks.at(-1)!.chance).toBeLessThan(walks[0]!.chance);
});

test('five together are found more often than one, on the same walk', () => {
  const { path } = planner.plan(0, 30).at(-1)!;
  expect(planner.chance(path, 1)).toBeLessThan(planner.chance(path, 5));
  expect(planner.chance(path, 5)).toBeLessThan(1);
});

test('the way around a trap is taken when there is one', () => {
  // two ways past the block in the western room: the trap sits in the northern one
  const trap = setup({ x: 11, y: 4, chance: 0.9 });
  const careful = planner.plan(0, 45, 0, hazards(ground, [trap])).at(-1)!;
  expect(crossed(ground, [trap], careful.path)).toHaveLength(0);
  expect(careful.trouble).toBeCloseTo(careful.chance, 6);
});

test('a trap reaches as far as it can see, not through walls', () => {
  const spots = reached(ground, setup({ x: 19.5, y: 4 }));
  expect(spots.length).toBeGreaterThan(10);
  expect(spots.every((s) => ground.xs[s]! <= 21)).toBe(true);
});

test('whatever the list says is at a site counts there: devices, clouds and walls across it, nothing unlikely', () => {
  const there = setup({ zone: 'A Site', ability: 'there' });
  const wall = setup({ zone: 'B Main', kind: 'wall', covers: ['Mid', 'A Main'], aim: [1, 0], ability: 'wall' });
  const cloud = setup({ zone: 'A', kind: 'smoke', aim: [1, 0], ability: 'cloud' });
  const away = setup({ zone: 'B Site', ability: 'away' });
  const rare = setup({ zone: 'A Site', chance: 0.1, ability: 'rare' });
  expect(guarding([there, wall, cloud, away, rare], 'A').map((s) => s.ability)).toEqual(['there', 'wall', 'cloud']);
});

test('a walk through a wall runs into it, one beside it does not', () => {
  const { path } = planner.plan(0, 45).at(-1)!;
  // the corridor runs from west to east at y = 9 to 13; a wall from the south cuts it, one further north does not
  const across = setup({ x: 26, y: 20, kind: 'wall', aim: [0, -1] });
  const beside = setup({ x: 22, y: 2, kind: 'wall', aim: [1, 0] });
  expect(crossed(ground, [across, beside], path)).toEqual([across]);
  expect(crossed(ground, [{ ...across, chance: 0.1 }], path)).toEqual([]);
});

test('a wall is drawn and counted even when it follows an axis or touches a sampled step', () => {
  const down = setup({ x: 26.5, y: 10, kind: 'wall', aim: [0, 1] });
  const right = setup({ x: 26, y: 11.5, kind: 'wall', aim: [1, 0] });
  expect(shots([down, right], 52, 22).map((s) => s.line)).toEqual([
    [26.5, 10, 26.5, 22],
    [26, 11.5, 52, 11.5],
  ]);
  const path = [25, 26, 27].map((x) => ground.spotAt(x + 0.5, 11.5));
  expect(crossed(ground, [down], path)).toEqual([down]);
  // The last sample is past the tip. Reversing the step must give the same answer.
  const diagonal = [ground.spotAt(25.5, 11.5), ground.spotAt(27.5, 10.5)];
  const meets = { ...down, y: 11 };
  const misses = { ...down, y: 11.25 };
  expect(crossed(ground, [meets, misses], diagonal)).toEqual([meets]);
  expect(crossed(ground, [meets, misses], diagonal.reverse())).toEqual([meets]);
});

test('setups make a way in harder, and contact does, too', () => {
  const walk = planner.plan(0, 30).at(-1)!;
  const [one, two] = [setup({ chance: 0.5 }), setup({ chance: 0.5 })];
  expect(effort(walk, [], [])).toBeCloseTo(walk.chance);
  expect(effort(walk, [], [one, two])).toBeCloseTo(walk.chance + 0.1);
  // what stands in the way counts three times as much as what waits around the site
  expect(effort(walk, [one], [two])).toBeCloseTo(walk.chance + 0.2);
});

const way = (chance: number, met: number[], waiting: number[]) => {
  const all = (chances: number[]) => chances.map((c) => setup({ chance: c }));
  const walk = { path: new Int32Array(), arrive: 30, chance, trouble: 0 };
  return { walk, usual: null, crossed: all(met), waiting: all(waiting), effort: effort(walk, all(met), all(waiting)) };
};
const say = (...ways: ReturnType<typeof way>[]) => verdict(['A', 'B', 'C'], ways);

test('the verdict says why a site with more contact can be the better one, in what its buttons count', () => {
  expect(say(way(0.2, [0.7], []), way(0.3, [], [0.5]))).toBe(
    'B costs 10 points more contact than A, but no likely setup stands in the way.',
  );
  // one setup in the way of each: the buttons cannot show the difference, the chances can
  expect(say(way(0.2, [0.9], []), way(0.3, [0.3], []))).toBe(
    'B costs 10 points more contact than A, but setups cost fewer points there.',
  );
  expect(say(way(0.28, [], [0.9, 0.9]), way(0.3, [], []))).toBe(
    'B costs 2 points more contact than A, but less waits around the site.',
  );
  expect(say(way(0.2, [], [0.5]), way(0.4, [], []))).toBe(
    'A is the quietest way in. Less waits around B, for 20 points more contact.',
  );
  expect(say(way(0.2, [], []), way(0.4, [], [0.5]))).toBe('A is the quietest way in and the least guarded site.');
});

test('a site with more setups on its button is never called less guarded', () => {
  // FURIA on Haven: B 21% with a wall in the way, C 39% with three setups around and nothing in the way
  expect(say(way(0.28, [], [0.5, 0.5]), way(0.21, [0.4], []), way(0.39, [], [0.3, 0.3, 0.3]))).toBe(
    'B is the quietest way in. No likely setup stands in the way to C, for 18 points more contact.',
  );
  // two in the way of A, one of B, and A weighs less: say so in chances, not in numbers of setups
  expect(say(way(0.3, [0.25, 0.25], []), way(0.2, [0.9], []))).toBe(
    'A costs 10 points more contact than B, but setups cost fewer points there. A close call.',
  );
  // Two setups around A, only one on the way to B. The total cost favours A.
  expect(say(way(0.2, [], [0.5, 0.5]), way(0.3, [0.8], []))).toBe(
    'A is the quietest way in, and setups cost the fewest points at A.',
  );
});

test('where our own weights decide between two sites, the verdict calls it close', () => {
  // a setup in the way against ten points of contact: how to weigh them is a judgement, and here it decides
  expect(say(way(0.2, [0.45], []), way(0.3, [], []))).toBe(
    'B costs 10 points more contact than A, but no likely setup stands in the way. A close call.',
  );
  expect(say(way(0.2, [], [0.3]), way(0.24, [], []))).toBe(
    'A is the quietest way in. Less waits around B, for 4 points more contact. A close call.',
  );
  // the rival may be the third site, not the one that the sentence names first
  expect(say(way(0.24, [], []), way(0.23, [0.2], [0.2]), way(0.23, [], [0.3]))).toBe(
    'A costs 1 point more contact than C, but less waits around the site. A close call.',
  );
});

test('the verdict compares contact as the buttons show it', () => {
  // 23, 24 and 22 percent on the buttons: A is not the quietest, whatever the decimals say
  expect(say(way(0.226, [], []), way(0.24, [], []), way(0.224, [], [0.3]))).toBe(
    'A costs 1 point more contact than C, but less waits around the site. A close call.',
  );
  // Cloud9 on Haven, alone, on B at 1:12: B and C show 18%, so B is not "the quietest"
  expect(say(way(0.24, [], [0.4]), way(0.18, [0.3], []), way(0.18, [0.5], []))).toBe(
    'No way in is quieter than B. No likely setup stands in the way to A, for 6 points more contact. A close call.',
  );
  // both show 23%
  expect(say(way(0.2251, [], [0.12]), way(0.2349, [], [0.04]))).toBe(
    'A and B are equally quiet, and setups cost fewer points at B. A close call.',
  );
  expect(say(way(0.201, [], []), way(0.203, [], [0.5]))).toBe('A and B are equally quiet, and A is the least guarded site.');
  expect(say(way(0.2, [], []), way(0.2, [], []))).toBe('A and B are equally quiet, with similar setup costs.');
  expect(say(way(0.2, [], []), way(0.2, [], []), way(0.3, [], []))).toBe(
    'No way in is quieter than A, with similar setup costs.',
  );
  expect(say(way(0.2, [], []), way(0.2, [], [0.5]), way(0.3, [], [0.5]))).toBe(
    'No way in is quieter than A, and it is the least guarded site.',
  );
  // two sites with nothing on file and one with setups: not "no site is less guarded than another"
  expect(say(way(0.2, [], []), way(0.2, [], []), way(0.2, [0.3], [0.3]))).toBe('The ways in are equally quiet.');
});

test('the walk for an arrival is the closest one there is', () => {
  const walk = (arrive: number) => ({ path: new Int32Array(), arrive, chance: 0.1, trouble: 0.1 });
  expect(arriving([walk(5), walk(14), walk(20)], 16)!.arrive).toBe(14);
  expect(arriving([], 16)).toBeUndefined();
});

test('directions say when to leave, what to pass and when to be there', () => {
  const { path } = planner.plan(0, 45).at(-1)!;
  const route = legs(ground, path);
  expect(route.map((l) => l.zone)).toEqual(['West', 'East']);
  const calls = directions(ground, path, 'A');
  expect(calls[0]!.text).toMatch(/^Leave West/);
  expect(calls.at(-1)).toEqual({ at: 45, text: 'On A', zone: null, hold: 0, loud: false });
  expect(new Set(calls.map((c) => c.at)).size).toBe(calls.length);
  expect(calls.map((c) => c.at)).toEqual(calls.map((c) => c.at).sort((a, b) => a - b));
});

test('a door that everybody hears is called out', () => {
  const { path } = planner.plan(0, 45).at(-1)!;
  const named = (map: string) => {
    const meta = { ...ground.meta, name: map };
    // the middle of the way is the door, whatever it is called on the toy map
    const zoneName = (spot: number) => (ground.xs[spot]! > 20 && ground.xs[spot]! < 32 ? 'A Door' : ground.zoneName(spot));
    return directions(Object.assign(Object.create(ground) as typeof ground, { meta, zoneName }), path, 'A');
  };
  expect(
    named('lotus')
      .filter((s) => s.loud)
      .map((s) => s.text),
  ).toEqual(['A Door']);
  expect(named('haven').some((s) => s.loud)).toBe(false);
});
