import { expect, test } from 'vitest';
import { pivot } from '../../src/engine/decide';
import { effort } from '../../src/engine/hazards';
import type { Expected } from '../../src/engine/picks';
import { question } from '../../src/ui/Calls';
import { setup } from './toy';

const way = (chance: number, crossed: Expected[], waiting: Expected[] = []) => ({
  crossed,
  waiting,
  effort: effort({ path: new Int32Array(), arrive: 30, chance, trouble: 0 }, crossed, waiting),
});
const wall = setup({ chance: 0.7, kind: 'wall', label: 'Toxic Screen', agent: 'viper', zone: 'B Site', covers: ['A Site'] });
const bot = setup({ chance: 0.6, label: 'Alarmbot', agent: 'killjoy', zone: 'B Site' });

test('a wall across the shorter way decides the call, and its absence turns it around', () => {
  // A has less contact, but the wall stands there in seven rounds of ten: 28 + 0.7 x 30 = 49 points against 34
  const ways = [way(0.28, [wall]), way(0.34, [])];
  const turn = pivot(ways, [wall])!;
  expect(turn).toMatchObject({ setup: wall, when: 'missing', site: 0 });
  expect(turn.gain).toBeCloseTo(0.06);
  expect(question(turn)).toBe('No wall?');
});

test('something that is surely there may turn the call around as well', () => {
  const ways = [way(0.25, [bot]), way(0.45, [])];
  const turn = pivot(ways, [bot])!;
  expect(turn).toMatchObject({ setup: bot, when: 'there', site: 1 });
  expect(question(turn)).toBe('An Alarmbot at B Site?');
});

test('no switch where it would gain next to nothing, or where no single setup decides', () => {
  expect(pivot([way(0.28, [wall]), way(0.29, [])], [wall])).toBeNull(); // one point
  expect(pivot([way(0.28, []), way(0.5, [wall])], [wall])).toBeNull(); // the call has nothing in its way
  const rare = { ...wall, chance: 0.2 };
  expect(pivot([way(0.28, [rare]), way(0.3, [])], [rare])).toBeNull(); // not likely enough to plan around
});

test('of two switches the one players can see from afar is told', () => {
  // without either of them A would be easier; the bot counts for more, but nobody sees a bot
  const ways = [way(0.2, [bot], [wall]), way(0.35, [])];
  const heavier = { ...bot, chance: 0.9 };
  const both = [way(0.05, [heavier, wall]), way(0.36, [])];
  expect(pivot(ways, [wall, bot])!.setup).toBe(bot); // only the bot turns it
  expect(pivot(both, [heavier, wall])!.setup).toBe(wall);
});
