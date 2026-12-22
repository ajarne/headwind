import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { Check, Side } from '../../src/data/types';
import { Hindcast } from '../../src/ui/Hindcast';
import { Picks } from '../../src/ui/Picks';
import { Setups } from '../../src/ui/Setups';
import { always, setup, taped } from './toy';

const outlook = { picks: [], ahead: 0 };
const ignore = () => undefined;

test('a near-certain forecast stays below 100 on actual pick chips, group headings, gauges and setup rows', () => {
  const pick = { ...taped(), ahead: always(0.999) };
  const all = { agents: [pick.agent], share: [0.8], pairs: [[1]] };
  const chips = renderToStaticMarkup(<Picks agents={[pick]} all={all} outlook={outlook} onPicks={ignore} />);
  expect(chips).toContain('Cypher <span>99%</span>');
  const rows = renderToStaticMarkup(
    <Setups
      title="What they set up"
      side={undefined}
      setups={[setup({ brought: 0.999, chance: 0.998, given: 0.999, tape: 1 })]}
      outlook={outlook}
      record={undefined}
      given={undefined}
      posts={undefined}
      picked={null}
      onPick={ignore}
      playing={null}
      onPlay={ignore}
    />,
  );
  expect(rows).toContain('99% likely to be there');
  expect(rows).toContain('On their tape 100%, expect 99%');
  expect(rows).toContain('class="chance">99%');
});

test('the last match cannot change the wall location named in its own retrospective forecast', () => {
  const wall = taped({ label: 'Toxic Screen', agent: 'viper', kind: 'wall', zone: 'B Site' });
  const call: Check = { start: 0, rounds: 10, agents: [], calls: [{ ...wall, said: 0.6, came: 5 }] };
  const show = (zone: string) => {
    const side: Side = {
      matches: [{ date: '2030-01-03', vs: 'Rival', event: 'Practice', patch: null, minutes: 40, players: [] }],
      rounds: [],
      setups: [{ ...wall, covers: [zone] }],
      check: call,
    };
    return renderToStaticMarkup(<Hindcast team="Foghorns" side={side} check={call} record={undefined} />);
  };
  expect(show('C Lobby')).toContain('wall from B Site');
  expect(show('C Lobby')).toEqual(show('Mid'));
});
