import { readFileSync } from 'node:fs';
import { test, expect } from 'vitest';
import { inspection, matchesHarbour, reviewFile } from '../../src/data/harbourReview';
import { bands, bestRoute, readReview, revise, score, sharedClocks, type Card } from '../../src/engine/call';
const sample = JSON.parse(readFileSync(new URL('../../../examples/harbour.headwind.json', import.meta.url), 'utf8')) as Card;
test('the exported practice card switches at exactly 41%', () => {
  expect(bands(sample.routes)).toEqual([
    { site: 'B', from: 0, to: 40 },
    { site: 'A', from: 41, to: 100 },
  ]);
  expect(score(sample.routes[1]!, 20)).toBe('46.42');
  expect(bestRoute(sample.routes, 58).site).toBe('A');
  expect(bestRoute(sample.routes, 40).site).toBe('B');
  expect(bestRoute(sample.routes, 41).site).toBe('A');
});
test('with three sites, honour every change and settle ties by site order', () => {
  const routes = [
    { site: 'A', contact: 2500, absent: 2500, present: 5500 },
    { site: 'B', contact: 3000, absent: 3000, present: 4000 },
    { site: 'C', contact: 3500, absent: 3800, present: 3800 },
  ];
  expect(bands(routes)).toEqual([
    { site: 'A', from: 0, to: 25 },
    { site: 'B', from: 26, to: 80 },
    { site: 'C', from: 81, to: 100 },
  ]);
  expect(bands([routes[2]!, routes[2]!])).toEqual([{ site: 'C', from: 0, to: 100 }]);
});
test('the timing list cannot silently substitute a slower path', () => {
  const path = (arrive: number) => ({ arrive, path: Int32Array.of(0), chance: 0, trouble: 0 });
  expect(
    sharedClocks([
      [path(6), path(9)],
      [path(7), path(9)],
    ]),
  ).toHaveLength(1);
  expect(sharedClocks([[path(6)], [path(9)]])).toEqual([]);
  expect(sharedClocks([])).toEqual([]);
});
test('match the entire practice card and recalculate every call after review', () => {
  for (let p = 0; p <= 100; p++) {
    const edited = revise(sample, p, 'Pair the entry.');
    expect(readReview(JSON.stringify(edited), sample)).toEqual(edited);
    expect(() => readReview(JSON.stringify({ ...edited, call: edited.call === 'A' ? 'B' : 'A' }), sample)).toThrow('stale');
  }
});
test('reject changed evidence, extra fields, invalid rates, unsafe text and oversize cards', () => {
  for (const payload of [
    { chancePct: -1 },
    { chancePct: 1.9 },
    { chancePct: 101 },
    { chancePct: null },
    { practice: false },
    { version: 2 },
    { team: 'Other' },
    { routes: sample.routes.slice(1) },
    { routes: [{ ...sample.routes[0], absent: 1000 }, sample.routes[1]] },
    { note: '\u0000' },
    { note: 'a\nb' },
    { note: 'z'.repeat(181) },
    { note: false },
    { extra: 'unknown' },
  ]) {
    expect(() => readReview(JSON.stringify({ ...sample, ...payload }), sample)).toThrow();
  }
  for (const raw of ['null', '[', ' '.repeat(17000)]) expect(() => readReview(raw, sample)).toThrow();
});

test('the browser example reproduces the inspected WebStorm cards and line 25 finding', async () => {
  const evidence = new URL('../../../jetbrains/evidence/', import.meta.url);
  expect(matchesHarbour(sample)).toBe(true);
  expect(matchesHarbour({ ...sample, hits: sample.hits + 1 })).toBe(false);
  for (const edit of ['changed', 'corrected'] as const) {
    const file = reviewFile(edit);
    expect(await file.text()).toBe(readFileSync(new URL(file.name, evidence), 'utf8'));
  }
  const findings = readFileSync(new URL('HeadwindCall.xml', evidence), 'utf8').split('<problem>');
  const changed = findings.find((problem) => problem.includes('/changed.headwind.json</file>'));
  expect(changed).toContain('<line>25</line>');
  expect(changed).toContain('<description>' + inspection + '</description>');
});

test('reject duplicate fields like the WebStorm inspection, even on a nested route', () => {
  const edited = { ...sample, note: 'Watch "B": take the second clear.' };
  const clean = JSON.stringify(edited);
  expect(readReview(clean, sample)).toEqual(edited);
  for (const text of [clean.replace('"hits":', '"hits":0,"hits":'), clean.replace('"site":', '"s\\u0069te":"C","site":')])
    expect(() => readReview(text, sample)).toThrow('Duplicate');
});

test('the browser checks the original digits even when JSON.parse rounded the edit away', () => {
  const clean = JSON.stringify(sample);
  for (const text of [
    clean.replace('"chancePct":58', '"chancePct":58.0000000000000001'),
    clean.replace('"hits":56', '"hits":55.9999999999999999'),
    clean.replace('"contact":4851', '"contact":485100000000000000000001e-20'),
    clean.replace('"chancePct":58', '"chancePct":58.' + '0'.repeat(62)),
  ]) {
    expect(JSON.parse(text)).toEqual(sample);
    expect(() => readReview(text, sample)).toThrow('exact whole numbers');
  }
  const atZero = JSON.stringify(revise(sample, 0, 'At spawn.'));
  expect(() => readReview(atZero.replace('"chancePct":0', '"chancePct":1e-500'), sample)).toThrow('exact whole numbers');
  for (const exact of ['58.0', '5.800e1', '5800e-2', '58e+0'])
    expect(readReview(clean.replace('"chancePct":58', '"chancePct":' + exact), sample)).toEqual(sample);
});

test('accept multilingual notes, reject hidden direction changes, broken Unicode and oversize UTF-8', () => {
  for (const note of ['ملاحظة · 歩く 🧭', 'A "rate": 58.1 or 1e-500', '😀'.repeat(90)]) {
    const card = { ...sample, note };
    expect(readReview(JSON.stringify(card), sample)).toEqual(card);
  }
  for (const special of ['\u007f', '\u0085', '\u2028', '\u2029', '\u202e', '\u2066', '\ud800', '\udc00']) {
    const text = JSON.stringify({ ...sample, note: 'Call ' + special + 'B' });
    expect(() => readReview(text, sample)).toThrow('single line');
  }
  const tooLarge = JSON.stringify({ ...sample, note: '歩'.repeat(100) }).padEnd(16300);
  expect(() => readReview(tooLarge, sample)).toThrow('16 KB');
});

test('match route order and every immutable field while accepting equivalent property order', () => {
  const edited = revise(sample, 20, 'Keep the wire clear.');
  expect(readReview(JSON.stringify(Object.fromEntries(Object.entries(edited).reverse())), sample)).toEqual(edited);
  for (const change of [
    { rounds: sample.rounds + 1 },
    { hits: sample.hits + 1 },
    { forecastPct: sample.forecastPct + 1 },
    { setup: sample.setup + ' ' },
    { map: sample.map.toLowerCase() },
    { routes: edited.routes.toReversed() },
    { routes: edited.routes.map((route) => ({ ...route, contact: route.contact - 1 })) },
  ]) {
    expect(() => readReview(JSON.stringify({ ...edited, ...change }), sample)).toThrow('evidence');
  }
});
