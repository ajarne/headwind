import { test, expect } from 'vitest';
import { bestRoute, worstMiss, price } from '../../src/engine/call';
import { jointGap } from '../../src/engine/joint';

test('a middle-band leader can lose badly at either extreme and ties prefer 0%', () => {
  const rows = [
    { site: 'A', contact: 0, absent: 0, present: 3000 },
    { site: 'B', contact: 400, absent: 400, present: 1400 },
    { site: 'C', contact: 1000, absent: 1000, present: 1000 },
  ];
  const middle = bestRoute(rows, 50);
  expect(middle.site).toBe('B');
  expect(worstMiss(rows, middle)).toEqual({ p: 0, site: 'A', extra: 400 });
  expect(worstMiss(rows, rows[0]!)).toEqual({ p: 100, site: 'C', extra: 2000 });
  expect(worstMiss([middle], middle).extra).toBe(0);
});

test('holding each site agrees with all whole rates including singleton winners', () => {
  for (const a of [200, 205, 600, 850]) {
    for (const b of [105, 410, 820]) {
      const r = [
        { site: 'A', contact: a, absent: a, present: a + 1000 },
        { site: 'B', contact: b, absent: b, present: b + 3000 },
        { site: 'C', contact: 999, absent: 999, present: 999 },
      ];
      for (const held of r) {
        const gaps = Array.from({ length: 101 }, (_, p) => price(held, p) - Math.min(...r.map((x) => price(x, p))));
        const miss = worstMiss(r, held);
        expect(miss.extra * 100).toBe(Math.max(...gaps));
        expect(gaps[miss.p]).toBe(Math.max(...gaps));
      }
    }
  }
});
test('a jointly adverse pair can defeat a one-at-a-time pass', () => {
  const fixed = { site: 'B', base: 1200, weights: [1000, 1000, 0] };
  const rival = { site: 'A', base: 2500, weights: [0, 0, 1000] };
  expect(jointGap(rival, fixed)).toEqual({ site: 'A', margin: -700, active: [0, 1] });
});
test('pairwise joint gap and witness equal a full corner search', () => {
  let seed = 317;
  const next = () => (seed = (16807 * seed) % 2147483647);
  for (let i = 0; i < 200; i++) {
    const n = next() % 10;
    const make = (site: string) => ({
      site,
      base: next() % 10000,
      weights: Array.from({ length: n }, () => [0, 1000, 3000][next() % 3]!),
    });
    const a = make('A'),
      b = make('B');
    const at = (mask: number) =>
      a.base - b.base + a.weights.reduce((v, w, j) => v + (mask & (1 << j) ? w - b.weights[j]! : 0), 0);
    const x = jointGap(a, b);
    expect(x.margin).toBe(Math.min(...Array.from({ length: 1 << n }, (_, k) => at(k))));
    expect(at(x.active.reduce((v, k) => v | (1 << k), 0))).toBe(x.margin);
  }
});
