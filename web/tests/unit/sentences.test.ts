import { expect, test } from 'vitest';
import { effort } from '../../src/engine/hazards';
import { verdict } from '../../src/ui/FlightPlan';
import { headline, spoken } from '../../src/ui/outlook';
import { audit, headlineFaults, spokenFaults, verdictFaults } from '../audit/check';
import { setup, taped } from './toy';

test('in the practice league no sentence says what the numbers beside it do not', { timeout: 120_000 }, () => {
  const { complaints, headlines, spoken: lines, verdicts } = audit('practice');
  expect(complaints).toEqual([]);
  // and the league is rich enough to have something to say
  expect(headlines).toBeGreaterThan(50);
  expect(lines).toBeGreaterThan(300);
  expect(verdicts).toBeGreaterThan(1000);
});

test('the audit notices a headline that its rows deny', () => {
  // on tape in 60% of rounds with Cypher, who is 80% likely to come: 40% is the forecast
  const rows = [setup({ chance: 0.4, own: taped({ hits: 36, rounds: 60 }) })];
  const said = headline('They', 'haven', true, 3, rows);
  const faults = (change: Partial<typeof said>) => headlineFaults({ ...said, ...change }, rows, new Set(['cypher']), false);
  expect(said.detail).toBe(
    'On their tape it was 60% with Cypher (other teams: 10%). But Cypher is 80% likely to come and habits fade, so expect less next match.',
  );
  expect(faults({})).toEqual([]);
  expect(faults({ text: said.text.replace('40%', '45%') })).toEqual(['the number differs from its row']);
  expect(faults({ detail: said.detail.replace('80% likely', '90% likely') })).toEqual([
    '"likely to come" differs from the list of agents',
  ]);
  expect(faults({ detail: said.detail.replace('60% with', '70% with') })).toEqual(['the tape as quoted differs from the rows']);
  expect(faults({ detail: said.detail.replace('other teams: 10%', 'other teams: 30%') })).toEqual([
    'other teams as quoted differ from the rows',
  ]);
  expect(faults({ detail: said.detail.replace(/ But.*$/, '') })).toEqual(['a number below its tape without a word']);
  expect(faults({ detail: said.detail.replace(' and habits fade', '') })).toEqual(['a habit that fades, left unsaid']);
  expect(faults({ detail: said.detail.replace(/ But.*$/, ' Expect more next match.') })).toContain(
    '"expect more" beside a number that is not above its tape',
  );
  // two numbers: the second sentence must then be about rounds with the agent, where the picks pull nothing down
  expect(faults({ text: 'If they bring Cypher (80% likely), expect a Trapwire at East in 50% of rounds.' })).toEqual([
    'two numbers for an agent that is nearly sure to come',
    'the number for all rounds differs from the rows',
    '"Cypher is likely to come" where that does not pull a number down',
  ]);
  // "habits fade" where the forecast with the agent is what the tape shows: the picks alone pull it down
  const steady = [setup({ chance: 0.48, given: 0.6, own: taped({ hits: 36, rounds: 60 }) })];
  const steadily = headline('They', 'haven', true, 3, steady);
  expect(steadily.detail).toMatch(/But Cypher is 80% likely to come, so expect less next match\.$/);
  expect(
    headlineFaults(
      { ...steadily, detail: steadily.detail.replace('to come,', 'to come and habits fade,') },
      steady,
      new Set(['cypher']),
      false,
    ),
  ).toEqual(['"habits fade" where a forecast with the agent is not below the tape']);
});

test('the audit asks every number far from its tape for a reason, and only for true ones', () => {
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
    'On their tape it was 45% with Viper (other teams: 44%). Lately they have done it more, so expect more next match.',
  );
  expect(headlineFaults(said, [wall], new Set(['viper']), false)).toEqual([]);
  expect(headlineFaults({ ...said, detail: said.detail.replace(/ Lately.*$/, '') }, [wall], new Set(['viper']), false)).toEqual([
    'a number above its tape without a word',
  ]);
  expect(
    headlineFaults(
      { ...said, detail: said.detail.replace(/ Lately.*$/, ' Expect more next match.') },
      [wall],
      new Set(['viper']),
      false,
    ),
  ).toEqual(['far above its tape without a reason']);
  expect(
    headlineFaults(
      { ...said, detail: said.detail.replace(/ Lately.*$/, ' That is less than other teams do, so expect more next match.') },
      [wall],
      new Set(['viper']),
      false,
    ),
  ).toEqual(['"other teams do more" where they do not']);
});

test('the audit reads the spoken report the same way', () => {
  const row = setup({ chance: 0.4, own: taped({ hits: 36, rounds: 60 }) });
  const line = spoken(row, true);
  expect(line).toBe(
    'Expect a Trapwire at East in 40% of rounds. With Cypher on tape it was 60%, but Cypher is 80% likely to come and habits fade.',
  );
  expect(spokenFaults(line, row, true)).toEqual([]);
  expect(spokenFaults(line.replace(' and habits fade', ''), row, true)).toEqual(['a spoken habit that fades, left unsaid']);
  expect(spokenFaults(line.replace('40%', '45%'), row, true)).toEqual(['a spoken number differs from its row']);
  expect(spokenFaults(line.replace('East', 'West'), row, true)).toContain('a spoken setup differs from its row');
  expect(spokenFaults(line.replace('With Cypher', 'With Viper'), row, true)).toContain(
    'the agent on the spoken tape differs from its row',
  );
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
    'the agents on tape differ from the rows',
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
