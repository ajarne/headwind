import { expect, test } from 'vitest';
import { onceLocked } from '../../src/engine/picks';
import { Planner } from '../../src/engine/planner';
import { expected, twoRooms } from './toy';

test('the browser plans the same walks as the pipeline that scored them', () => {
  const planner = new Planner(twoRooms());
  [0, 1, 5].forEach((size, i) => {
    const walks = planner.plan(0, 49, size);
    for (const [steps, chances] of Object.entries(expected.plans)) {
      const walk = walks.find((w) => w.arrive === Number(steps) / 2)!;
      expect(walk.path).toHaveLength(Number(steps) + 1);
      expect(walk.chance).toBeCloseTo(chances[i]!, 3);
    }
  });
});

test('the browser sees through the same walls', () => {
  const ground = twoRooms();
  expected.rays.forEach((ray, i) => {
    const clear = ground.sight(...ray);
    // the pipeline adds up walls without end, the browser stops once a line is hopeless
    expect(Math.abs(clear - expected.clear[i]!)).toBeLessThan(0.02);
  });
});

test('the browser updates the other agents like the pipeline that checked it', () => {
  const { chances, normal, pairs, cases } = expected.locks;
  for (const { locked, chances: then } of cases) {
    onceLocked(chances, normal, pairs, locked).forEach((p, i) => expect(p).toBeCloseTo(then[i]!, 4));
  }
});
