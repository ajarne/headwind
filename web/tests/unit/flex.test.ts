import { test, expect } from 'vitest';
import { bestRoute, price, type RouteCost } from '../../src/engine/call';
import { flex, challenge } from '../../src/engine/flex';

const site = (name: string, absent: number, present: number): RouteCost => ({ site: name, contact: absent, absent, present });
test('a later route must beat the best existing site, stay first and fit the clock', () => {
  const r = [site('A', 4851, 4851), site('B', 4442, 5442)];
  const options = [site('A', 4300, 4300), site('B', 4700, 5700)];
  const from = { seconds: 13, r };
  expect(
    flex(from, [
      { seconds: 19, r: options },
      { seconds: 13, r: options },
    ]),
  ).toBeNull();
  expect(flex(from, [{ seconds: 14, r: [site('A', 4390, 4390)] }])).toBeNull();
  expect(
    flex(from, [
      { seconds: 16, r: options },
      { seconds: 15, r: options },
    ]),
  ).toMatchObject({ site: 'A', seconds: 15, margin: 142 });
  expect(flex(from, [{ seconds: 15, r: [site('A', 3000, 6000), site('B', 3900, 3900)] }])).toBeNull();
});
test('check both endpoints against every whole rate on independent two and three site costs', () => {
  let seed = 973184;
  function draw(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  }
  for (let k = 0; k < 400; k++) {
    const count = 2 + draw(2);
    const choices = Array.from({ length: 6 }, (_, seconds) => ({
      seconds,
      r: Array.from({ length: count }, (_, i) => {
        const fee = draw(8000);
        return site('ABC'[i]!, fee, fee + [0, 1000, 3000][draw(3)]!);
      }),
    }));
    const start = choices.shift()!;
    const result = flex(start, choices);
    const brute = choices
      .map(({ seconds, r }) => {
        const sites = new Set<string>();
        let margin = Infinity;
        for (let p = 0; p <= 100; p++) {
          const best = bestRoute(r, p);
          sites.add(best.site);
          margin = Math.min(margin, (price(bestRoute(start.r, p), p) - price(best, p)) / 100);
        }
        return { seconds, margin, count: sites.size };
      })
      .filter((x) => x.margin >= 100 && x.count === 1)
      .sort((a, b) => b.margin - a.margin)[0];
    expect(result?.seconds).toBe(brute?.seconds);
    expect(result?.margin).toBe(brute?.margin);
  }
});

test('a different setup can erase the saving or make a different later site cheaper', () => {
  const selected = { chance: 0.6 },
    other = { chance: 0.25 };
  const result = challenge([selected, other, { chance: 0.249 }], selected, 'A', (ss) => {
    expect(ss[0]).toBe(selected);
    const fee = ss[1]!.chance * 1000;
    return { now: [site('A', 900, 1200), site('B', 1050, 900)], later: [site('A', 450 + fee, 550 + fee), site('B', 700, 700)] };
  });
  expect(result.checked).toBe(1);
  expect(result.worst).toEqual({ other, present: true, main: true, margin: -650, current: 'B', leader: 'B', gap: 850 });
  expect(result.switchSite).toEqual(result.worst);
  expect(other.chance).toBe(0.25);
});
