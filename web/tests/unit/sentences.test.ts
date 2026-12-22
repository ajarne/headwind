import { expect, test } from 'vitest';
import { effort } from '../../src/engine/hazards';
import { verdict } from '../../src/ui/FlightPlan';
import { headline, spoken } from '../../src/ui/outlook';
import { audit, headlineFaults, spokenFaults, verdictFaults } from '../audit/check';
import { setup, taped } from './toy';

test('in the practice league no sentence says what the numbers beside it do not', { timeout: 120_000 }, () => {
  const { complaints, headlines, spoken: lines, verdicts, calls } = audit('practice');
  expect(complaints).toEqual([]);
  // and the league is rich enough to have something to say
  expect(headlines).toBeGreaterThan(50);
  expect(lines).toBeGreaterThan(300);
  expect(verdicts).toBeGreaterThan(1000);
  expect(calls).toBeGreaterThan(1000);
});

test('the audit notices a headline that its rows deny', () => {
  // on tape in 60% of rounds with Cypher, who is 80% likely to come: 40% is the forecast
  const rows = [setup({ chance: 0.4, own: taped({ hits: 36, rounds: 60 }) })];
  const said = headline('They', 'haven', true, 3, rows);
  const faults = (change: Partial<typeof said>) => headlineFaults({ ...said, ...change }, rows, new Set(['cypher']), false);
  expect(faults({})).toEqual([]);
  expect(faults({ text: said.text.replace('4 of 10', '5 of 10') })).toEqual(['the rounds in ten differ from the row']);
  expect(faults({ text: said.text.replace('East', 'West') })).toEqual(['"a Trapwire at West" names no row']);
  expect(faults({ detail: said.detail.replace('80% likely', '90% likely') })).toEqual([
    '"likely to come" differs from the list of agents',
  ]);
  expect(faults({ detail: said.detail.replace('36 of 60', '46 of 60') })).toEqual(['the rounds on tape differ from the row']);
  expect(faults({ detail: said.detail.replace('Other teams: 10%', 'Other teams: 30%') })).toEqual([
    'other teams as quoted differ from the row',
  ]);
  expect(faults({ detail: said.detail.replace('on 40%', 'on 45%') })).toEqual(['the number to plan on differs from the row']);
  expect(faults({ detail: said.detail.replace('not 60%', 'not 65%') })).toEqual(['the number on tape differs from the row']);
  expect(faults({ detail: said.detail.replace(' and habits fade', '') })).toEqual(['a habit that fades, left unsaid']);
  expect(faults({ detail: said.detail.replace(/ Cypher is .*$/, ' Expect about as much next match.') })).toEqual([
    '"about as much" beside a number that differs',
  ]);
  expect(faults({ text: said.text.replace('Expect', 'If they bring Cypher, expect') })).toEqual([
    '"If they bring" an agent that is nearly sure to come',
  ]);
  // "habits fade" where the forecast with the agent is what the tape shows: the picks alone pull it down
  const steady = [setup({ chance: 0.48, given: 0.6, own: taped({ hits: 36, rounds: 60 }) })];
  const steadily = headline('They', 'haven', true, 3, steady);
  const claimed = { ...steadily, detail: steadily.detail.replace('to come,', 'to come and habits fade,') };
  expect(headlineFaults(claimed, steady, new Set(['cypher']), false)).toEqual(['"habits fade" where nothing fades']);
});

test('the audit asks a number above the tape for a reason, and only for a true one', () => {
  // Ghost Gaming on Split: 45% on tape, 44% for everybody, 76% forecast, and the newest match had the wall in every round
  const wall = setup({
    chance: 0.76,
    given: 0.78,
    brought: 0.98,
    normal: 0.44,
    lately: 1,
    agent: 'viper',
    kind: 'wall',
    label: 'Toxic Screen',
    zone: 'B Stairs',
    own: taped({ hits: 27, rounds: 60 }),
  });
  const said = headline('They', 'split', false, 3, [wall]);
  expect(said.detail).toBe(
    'On their tape it came in 27 of 60 rounds with Viper. Other teams: 44%. Lately they have done it more, so plan on 76%, not 45%.',
  );
  const faults = (last: string) =>
    headlineFaults({ ...said, detail: said.detail.replace(/ Lately.*$/, last) }, [wall], new Set(['viper']), false);
  expect(faults(' Lately they have done it more, so plan on 76%, not 45%.')).toEqual([]);
  expect(faults(' Plan on 76%, not 45%.')).toEqual([
    'their newest match shows more, left unsaid',
    'a number above the tape without its reason',
  ]);
  expect(faults(' Other teams do it more, so plan on 76%, not 45%.')).toEqual([
    'their newest match shows more, left unsaid',
    '"other teams do it more" where they do not',
  ]);
});

test('the audit reads the spoken report the same way', () => {
  const row = setup({ chance: 0.4, own: taped({ hits: 36, rounds: 60 }) });
  const line = spoken(row, true);
  expect(line).toBe(
    'Expect a Trapwire at East in 4 of 10 rounds. Cypher is 80% likely to come and habits fade, so plan on 40%, not 60%.',
  );
  expect(spokenFaults(line, row, true)).toEqual([]);
  expect(spokenFaults(line.replace(' and habits fade', ''), row, true)).toEqual(['a habit that fades, left unsaid']);
  expect(spokenFaults(line.replace('4 of 10', '6 of 10'), row, true)).toEqual(['a spoken number differs from its row']);
  expect(spokenFaults(line.replace('East', 'West'), row, true)).toEqual(['a spoken setup differs from its row']);
  expect(spokenFaults(line.replace('Cypher is', 'Viper is'), row, true)).toEqual([
    '"likely to come" differs from the list of agents',
  ]);
  expect(spokenFaults(spoken(row, false), row, false)).toEqual([]);
  const conditional = setup({ brought: 0.6, chance: 0.3 });
  expect(spokenFaults(spoken(conditional, false).replace('bring Cypher', 'bring Viper'), conditional, false)).toContain(
    'the spoken agent differs from its row',
  );
});

test('the audit checks headline agent names and claims on pages without a likely setup', () => {
  const known = new Set(['cypher']);
  const rows = [setup()];
  const said = headline('They', 'haven', true, 3, rows);
  expect(headlineFaults({ ...said, detail: said.detail.replace('with Cypher', 'with Sage') }, rows, known, false)).toContain(
    'the rounds on tape differ from the row',
  );
  const small = [setup({ chance: 0.15 })];
  const low = headline('They', 'haven', true, 3, small);
  expect(headlineFaults(low, small, known, false)).toEqual([]);
  expect(headlineFaults({ ...low, detail: low.detail.replace('15%', '20%') }, small, known, false)).toContain(
    'the likeliest setup differs from its row',
  );
  expect(headlineFaults(low, rows, known, false)).toContain('a likely setup was overlooked');
  const old = headline('They', 'haven', true, 140, small);
  expect(headlineFaults(old, small, known, false, 35)).toContain('the age of the tape is wrong');
});

test('the audit notices a verdict that the buttons deny', () => {
  const way = (chance: number, met: number[], waiting: number[]) => {
    const all = (chances: number[]) => chances.map((c) => setup({ chance: c }));
    const walk = { path: new Int32Array(), arrive: 30, chance, trouble: 0 };
    return { walk, usual: null, crossed: all(met), waiting: all(waiting), effort: effort(walk, all(met), all(waiting)) };
  };
  const names = ['A', 'B', 'C'];
  // the three sites a reviewer found: 23%, 24% and 22% on the buttons, and an old sentence called A the quietest
  const ways = [way(0.226, [], []), way(0.24, [], []), way(0.224, [], [0.3])];
  const said = verdict(names, ways);
  expect(said).toBe('A costs 1 point more contact than C, but less waits around the site. A close call.');
  expect(verdictFaults(said, names, ways)).toEqual([]);
  expect(verdictFaults('A is the quietest way in and the least guarded site.', names, ways)).toEqual([
    '"the quietest" beside a number that is no higher',
    '"the least guarded" beside a button that shows no more',
    'a rival within five points and no "close call"',
  ]);
  expect(verdictFaults(said.replace('1 point', '2 points'), names, ways)).toEqual(['the points differ from the buttons']);
  expect(verdictFaults(said.replace('than C', 'than B'), names, ways)).toContain('compared with a site that is not the quietest');
  expect(verdictFaults(said.replace(' A close call.', ''), names, ways)).toEqual([
    'a rival within five points and no "close call"',
  ]);
  // FURIA on Haven: "they set up less at C" beside C with three setups and B with one
  const furia = [way(0.28, [], [0.5, 0.5]), way(0.21, [0.4], []), way(0.39, [], [0.3, 0.3, 0.3])];
  const fair = verdict(names, furia);
  expect(fair).toBe('B is the quietest way in. No likely setup stands in the way to C, for 18 points more contact.');
  expect(verdictFaults(fair, names, furia)).toEqual([]);
  expect(verdictFaults(fair.replace('No likely setup stands in the way to C', 'Less waits around C'), names, furia)).toEqual([
    '"Less waits around C" is not what the buttons show',
  ]);
  // two sites with nothing on file and one with setups: "no site is less guarded than another" is false
  const level = [way(0.2, [], []), way(0.2, [], []), way(0.2, [0.3], [0.3])];
  expect(verdict(names, level)).toBe('The ways in are equally quiet.');
  expect(verdictFaults('The ways in are equally quiet, with similar setup costs.', names, level)).toEqual([
    '"similar setup costs" beside buttons that differ',
  ]);
});
