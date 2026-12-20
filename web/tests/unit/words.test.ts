import { expect, test } from 'vitest';
import type { AgentPick, LineUps, MapMeta, Side, UsualSetup } from '../../src/data/types';
import { agentChances, expectations, lately, type Expected } from '../../src/engine/picks';
import { format, parse, START } from '../../src/state/link';
import { outbreak } from '../../src/ui/ClockBar';
import { clock, count, forecast, inRounds, inShort, list, percent } from '../../src/ui/format';
import { aside, caveats, climate, comparison, headline, highlights, lanes, phrase, spoken, trust } from '../../src/ui/outlook';
import { always, setup, taped } from './toy';

const row = (name: string, walk: number, p: (number | null)[]) => ({
  zone: walk,
  name,
  walk,
  cells: p.map((v) => (v === null ? null : { p: v, seconds: 900, fights: 9, crowd: [99, 99, 20, 5, 0] })),
});
const nine = (p: number) => Array.from({ length: 9 }, () => p);
const meta = (table: MapMeta['table']) =>
  ({ name: 'haven', windows: [0, 5, 10, 15, 20, 30, 40, 55, 75], table }) as unknown as MapMeta;
const same = (p: number) => p;

test('the clock counts down like the one in the game', () => {
  expect([0, 15, 40.4, 99, 130].map(clock)).toEqual(['1:40', '1:25', '1:00', '0:01', '0:00']);
});

test('lists and counts read like English', () => {
  expect(list(['A'])).toBe('A');
  expect(list(['A', 'B', 'C'])).toBe('A, B and C');
  expect(count(1, 'match', 'matches')).toBe('1 match');
  expect(count(1200, 'round')).toBe('1,200 rounds');
});

test('an address survives the round trip, and nonsense falls back to the start', () => {
  const link = {
    ...START,
    map: 'lotus',
    team: '55796',
    side: 'defend' as const,
    site: 2,
    arrive: 31.5,
    size: 3,
    ahead: 2,
    picks: ['viper', 'kay/o'],
  };
  expect(parse(format(link))).toEqual(link);
  expect(parse('#/nonsense?site=x&arrive=&side=up&size=9&ahead=-1&picks=<b>,')).toEqual(START);
  expect(parse('#/forecast?site=0.5&ahead=3')).toEqual(START);
  expect(parse('')).toEqual(START);
});

test('the sentence about the map quotes the table, so the two cannot disagree', () => {
  const table = [
    row('Attacker spawn', 2, [0.5, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, null, null]),
    row('A Sewer', 30, [0.24, 0.2, 0.12, 0.11, 0.1, 0.1, 0.1, 0.12, 0.14]),
    row('A Site', 44, [null, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 0.4]),
  ];
  const said = climate(meta(table), same);
  expect(said.text).toBe(
    'The roughest approach is A Sewer from 1:40: 24% contact within five seconds. By 1:20 it is down to 10%.',
  );
  expect(said.zone).toBe(30);
});

test('nothing is said to calm down when it does not', () => {
  const said = climate(meta([row('A Main', 20, [0.12, 0.12, 0.11, 0.1, 0.1, 0.09, 0.14, 0.17, 0.27])]), same);
  expect(said.text).toBe('The roughest approach is A Main from 1:00: 14% contact within five seconds.');
});

test('the table keeps the order in which attackers get there and leaves spawns out', () => {
  const table = [row('B Main', 30, nine(0.2)), row('Attacker spawn', 1, nine(0.2)), row('Lobby', 5, nine(0.1))];
  expect(lanes(meta(table)).map((r) => r.name)).toEqual(['Lobby', 'B Main']);
});

test('things are named after where they stand or where they come from', () => {
  expect(phrase(setup({ label: 'Alarmbot', agent: 'killjoy', zone: 'B Site' }))).toBe('an Alarmbot at B Site');
  expect(phrase(setup({ label: 'Recon Bolt', agent: 'sova', kind: 'recon', zone: 'A Long' }))).toBe(
    'Sova’s Recon Bolt from A Long',
  );
});

test('a wall has one name wherever it is mentioned: where it starts and what it runs across', () => {
  const wall = setup({ label: 'Toxic Screen', agent: 'viper', kind: 'wall', zone: 'B Site', covers: ['A Site', 'Mid Doors'] });
  expect(phrase(wall)).toBe('Viper’s wall from B Site across A Site');
  expect(phrase({ ...wall, covers: undefined })).toBe('Viper’s wall from B Site');
});

test('a cloud lobbed over the roofs is only placed on its part of the map', () => {
  const cloud = { label: 'Poison Cloud', agent: 'viper', kind: 'smoke', zone: 'C' } as const;
  expect(phrase(setup(cloud))).toBe('Viper’s Poison Cloud on C');
});

test('the headline prefers what is their own idea over what every team does with the agent', () => {
  const common = setup({ ability: 'common', chance: 0.5, given: 0.6, normal: 0.6, usual: 0.45 });
  const own = setup({ ability: 'own', chance: 0.45 });
  const here = setup({ ability: 'here', chance: 0.42 });
  const there = setup({ ability: 'there', zone: 'West', chance: 0.4, given: 0.45 });
  const rare = setup({ ability: 'rare', chance: 0.1 });
  // the second one comes from another place, so that the sentence says more
  expect(highlights([common, own, here, there, rare]).map((s) => s.ability)).toEqual(['own', 'there']);
  expect(highlights([own, here]).map((s) => s.ability)).toEqual(['own', 'here']);
  expect(highlights([rare])).toEqual([]);
});

test('the words in a row are about the number in that row', () => {
  // in all rounds: they are expected to do it in 50%, teams in general in 45%
  expect(comparison(setup({ chance: 0.5, usual: 0.45 }))).toBe(', as other teams do');
  expect(comparison(setup({ chance: 0.5, usual: 0.05 }))).toBe('');
  // with the agent they do it like everybody, but they rarely bring the agent: over all rounds that is less
  const seldom = setup({ chance: 0.21, brought: 0.24, given: 0.88, normal: 0.98, tape: 0.2, usual: 0.88 });
  expect(comparison(seldom)).toBe(', less than other teams');
  expect(comparison(setup({ own: null }))).toBe('');
});

test('the headline leaves out what nobody can act on', () => {
  const home = setup({ ability: 'home', zone: 'Attacker spawn', chance: 0.9 });
  const others = setup({ ability: 'others', own: null, chance: 0.8 });
  const real = setup({ ability: 'real', chance: 0.3 });
  expect(highlights([home, others, real]).map((s) => s.ability)).toEqual(['real']);
});

test('the headline names the numbers and where they come from, true in every state', () => {
  const tape = (hits: number) => taped({ hits, rounds: 60 });
  const say = (change: Parameters<typeof setup>[0], age = 3) => headline('They', 'haven', true, age, [setup(change)]);
  expect(say({ chance: 0.4, own: tape(36) })).toEqual({
    text: 'Expect a Trapwire at East in 40% of rounds.',
    detail:
      'On their tape it was 60% with Cypher (other teams: 10%). But Cypher is 80% likely to come and habits fade, so expect less next match.',
  });
  // each reason only where it holds: the agent is taken for granted, or nothing fades
  expect(say({ chance: 0.4, brought: 1, given: 0.4, own: tape(36) }).detail).toMatch(
    /\(other teams: 10%\)\. But habits fade, so expect less next match\.$/,
  );
  expect(say({ chance: 0.48, given: 0.6, own: tape(36) }).detail).toMatch(
    /\(other teams: 10%\)\. But Cypher is 80% likely to come, so expect less next match\.$/,
  );
  // above the tape, and other teams do it less: only said to be recent if their newest match shows it
  const up = { chance: 0.79, given: 0.79, brought: 1, own: tape(27) };
  expect(say({ ...up, lately: 0.8 }).detail).toMatch(/45% with Cypher \(.*\)\. Lately they have done it more, so expect more/);
  expect(say({ ...up, lately: 0.4 }).detail).toMatch(/45% with Cypher \(.*\)\. Expect more next match\.$/);
  expect(say(up).detail).toMatch(/45% with Cypher \(.*\)\. Expect more next match\.$/);
  expect(say({ chance: 0.5, brought: 1, own: tape(6), normal: 0.6 }).detail).toBe(
    'On their tape it was 10% with Cypher (other teams: 60%). That is less than other teams do, so expect more next match.',
  );
  expect(say({ chance: 0.5, brought: 1, own: tape(30) }).detail).toBe('On their tape it was 50% with Cypher (other teams: 10%).');
  const once = taped({ hits: 11, rounds: 12, matches: 1, of: 1 });
  expect(say({ chance: 0.7, given: 0.875, own: once }).detail).toMatch(
    /^On their tape it was 92% with Cypher \(a single match; other teams: 10%\)\. But Cypher is 80% likely to come and habits/,
  );
  expect(say({ chance: 0.4, own: tape(36) }, 70).detail).toMatch(
    /But Cypher is 80% likely to come and that tape is 10 weeks old, so expect less next match\.$/,
  );
});

test('where one of two habits fades and the other does not, the sentence says which', () => {
  const tape = (hits: number) => taped({ hits, rounds: 60 });
  const sure = { brought: 1 };
  const fades = setup({ ...sure, chance: 0.28, given: 0.28, own: tape(29), zone: 'West' });
  const stays = setup({ ...sure, chance: 0.27, given: 0.27, own: tape(16), zone: 'North', label: 'Cyber Cage' });
  expect(headline('They', 'haven', true, 3, [fades, stays]).detail).toBe(
    'On their tape it was 48% and 27% with Cypher (other teams: 10% and 10%). Habits fade, so expect less of the first.',
  );
  const higher = { ...stays, chance: 0.4, given: 0.4 };
  expect(headline('They', 'haven', true, 80, [higher, fades]).detail).toBe(
    'On their tape it was 27% and 48% with Cypher (other teams: 10% and 10%). That tape is 11 weeks old, so expect less of the second. Expect more of the first.',
  );
  // nothing to tell apart: both about as on tape
  expect(headline('They', 'haven', true, 3, [stays, { ...stays, zone: 'South' }]).detail).toMatch(
    /\(other teams: 10% and 10%\)\.$/,
  );
});

test('an agent that may well stay at home gets both numbers: "in 28% of rounds" would be true of no match', () => {
  const wall: Partial<Expected> = { label: 'Toxic Screen', agent: 'viper', kind: 'wall', zone: 'West', covers: ['A Site'] };
  const rarely = setup({ ...wall, chance: 0.28, brought: 0.35, given: 0.8, normal: 0.9, own: taped({ hits: 54, rounds: 60 }) });
  const sure = setup({ chance: 0.3, zone: 'North', label: 'Cyber Cage' });
  expect(headline('They', 'haven', true, 3, [rarely])).toEqual({
    text: 'If they bring Viper (35% likely), expect Viper’s wall from West across A Site in 80% of rounds.',
    detail:
      'On their tape it was 90% with Viper (other teams: 90%). But habits fade, so expect less next match. Not knowing their picks, that is 28% of all rounds.',
  });
  // one that is nearly certain says its one number, and leaves the doubtful one to the list
  expect(headline('They', 'haven', true, 3, [sure, rarely]).text).toBe('Expect a Cyber Cage at North in 30% of rounds.');
  // aloud, too
  expect(spoken(rarely, true)).toBe(
    'If they bring Viper, which is 35% likely, expect Viper’s wall from West across A Site in 80% of rounds. With Viper on tape it was 90%, but habits fade.',
  );
  expect(spoken(rarely, false)).toBe('Viper’s wall from West across A Site, 80% if they bring Viper.');
  expect(spoken(sure, false)).toBe('A Cyber Cage at North, 30%.');
});

test('the headline puts what other teams do next to their tape, agent by agent', () => {
  const detail = (...top: Expected[]) => headline('They', 'haven', true, 3, top).detail;
  const own = setup({ chance: 0.4, zone: 'East' });
  const common = setup({ chance: 0.45, label: 'Cyber Cage', zone: 'West', given: 0.5, normal: 0.5 });
  // in the order of the sentence before it, likeliest first
  expect(detail(own, common)).toMatch(/^On their tape it was 50% and 50% with Cypher \(other teams: 50% and 10%\)\./);
  const wall = setup({ chance: 0.5, agent: 'viper', kind: 'wall', label: 'Toxic Screen', zone: 'West', normal: 0.3 });
  expect(detail(own, wall)).toBe(
    'On their tape it was 50% with Viper (other teams: 30%) and 50% with Cypher (other teams: 10%). Cypher is 80% likely to come, so expect less of the second.',
  );
  // both below their tape, for both reasons
  const faded = { ...wall, chance: 0.36, given: 0.45 };
  // both below their tape: both agents may stay at home, and the wall fades even if Viper comes
  expect(detail(own, faded)).toMatch(
    /\. But Cypher is 80% and Viper 80% likely to come, and the second habit fades, so expect less next match\.$/,
  );
});

test('"What if they bring …?" is answered first', () => {
  const wall = setup({ chance: 0.6, agent: 'viper', kind: 'wall', label: 'Toxic Screen', zone: 'West' });
  const cage = setup({ chance: 0.3, label: 'Cyber Cage', zone: 'North' });
  // never shown here: what other teams do with the agent, and it says so
  const usual = setup({ chance: 0.35, brought: 1, given: 0.35, normal: 0.35, own: null, tape: null, usual: 0.35 });
  expect(highlights([wall, cage, usual])).toEqual([usual, wall]);
  expect(headline('They', 'haven', true, 3, [wall, cage, usual])).toEqual({
    text: 'Expect a Trapwire at East in 35% of rounds and Viper’s wall from West in 60%.',
    detail:
      'Cypher is not on their tape here, so the Trapwire is what other teams do with it. On their tape the wall was 50% with Viper. Expect more next match.',
  });
  // and what is on their tape keeps its reason: with a surprise in the line-up nobody else is as certain as before
  const shaken = { ...wall, chance: 0.3, brought: 0.8, given: 0.38 };
  expect(headline('They', 'haven', true, 3, [usual, shaken]).detail).toMatch(
    /On their tape the wall was 50% with Viper\. But Viper is 80% likely to come and habits fade, so expect less next match\.$/,
  );
  expect(headline('They', 'haven', true, 3, [usual]).detail).toBe(
    'Cypher is not on their tape here, so the Trapwire is what other teams do with it.',
  );
  // shown here: their own tape of it, even if something else sticks out more
  const other = setup({ chance: 0.55, agent: 'killjoy', label: 'Alarmbot', zone: 'South' });
  const asked = { ...cage, brought: 1 };
  expect(highlights([wall, other, asked])).toEqual([wall, asked]);
  expect(highlights([wall, other, cage])).toEqual([wall, other]);
  // one they always bring and a surprise: the surprise is the news
  expect(highlights([{ ...wall, brought: 1 }, other, usual])).toEqual([usual, { ...wall, brought: 1 }]);
  // nobody asked, and it is not on their tape: nothing to open with
  expect(highlights([{ ...usual, brought: 0.5 }])).toEqual([]);
});

test('no forecast is printed as certain', () => {
  // the track record vouches for nothing above its highest class: a list says 99%, a sentence "nearly every round"
  expect([forecast(0.994), forecast(0.995), forecast(1), percent(1)]).toEqual(['99%', '99%', '99%', '100%']);
  expect([inRounds(0.994), inRounds(0.995), inShort(0.4), inShort(1)]).toEqual([
    'in 99% of rounds',
    'in nearly every round',
    'in 40%',
    'in nearly every round',
  ]);
  // what the judges see after "What if they bring Viper?": tape 100%, other teams 99%
  const wall = setup({
    chance: 0.997,
    brought: 1,
    given: 0.997,
    normal: 0.99,
    agent: 'viper',
    kind: 'wall',
    label: 'Toxic Screen',
    zone: 'West',
  });
  expect(headline('They', 'haven', true, 3, [wall]).text).toBe('Expect Viper’s wall from West in nearly every round.');
  expect(spoken(wall, true)).toMatch(/^Expect Viper’s wall from West in nearly every round\./);
});

test('warns when a tape is about other people or another time', () => {
  const said = (moved: number, last: string, age?: number) => caveats({ moved, last }, '2026-09-02', 'haven', age);
  expect(said(0, '2026-08-17')).toEqual([]);
  expect(said(1, '2026-08-17', 14)).toEqual([]);
  expect(said(3, '2026-08-17')).toEqual(['Three of the five who played it are with other teams now.']);
  expect(said(5, '2026-02-28')).toEqual([
    'All five who played it are with other teams now, and nothing newer of them is on file.',
  ]);
  expect(said(0, '2025-08-30')).toEqual(['Nothing newer of them is on file, while others go up to 2 Sept 2026.']);
  expect(said(0, '2026-08-17', 70)).toEqual(['They last played Haven 10 weeks before that.']);
  expect(said(0, '2026-08-17', 140)).toEqual(['They last played Haven 20 weeks before that.']);
});

test('the headline admits when there is nothing to say', () => {
  expect(headline('They', 'haven', true, null, [setup({ own: null })]).text).toBe('No tape of They defending Haven.');
  expect(headline('They', 'haven', false, 3, []).text).toBe('They repeat nothing here often enough to count on.');
  expect(headline('They', 'haven', false, 210, []).text).toBe('They last played Haven 30 weeks before their latest match.');
  const never = [setup({ chance: 0.002 })];
  expect(headline('They', 'haven', false, 3, never).detail).toBe('Prepare for the map, not for the team.');
});

test('the spoken report gives a reason only where it holds', () => {
  // the setup is forecast as on tape once the agent is there, so nothing fades: the agent may stay at home
  expect(aside(setup({ chance: 0.4 }))).toBe('With Cypher on tape it was 50%, but Cypher is 80% likely to come.');
  expect(aside(setup({ chance: 0.4, brought: 1, given: 0.4 }))).toBe('With Cypher on tape it was 50%, but habits fade.');
  expect(aside(setup({ chance: 0.32, given: 0.4 }))).toBe(
    'With Cypher on tape it was 50%, but Cypher is 80% likely to come and habits fade.',
  );
  const higher = { chance: 0.7, given: 0.8 };
  expect(aside(setup({ ...higher, lately: 0.9 }))).toBe('With Cypher on tape it was 50%, but lately they do it more.');
  expect(aside(setup(higher))).toBe('With Cypher on tape it was 50%.');
  expect(aside(setup({ ...higher, normal: 0.8 }))).toBe('With Cypher on tape it was 50%, but other teams do it more.');
  expect(aside(setup({ chance: 0.5 }))).toBe('About as often as on their tape.');
  expect(aside(setup({ own: null }))).toBe('That is what other teams do with Cypher here.');
});

const pick = (agent: string, ahead: number, normal = 0.3): AgentPick => ({
  agent,
  player: 'someone',
  now: null,
  hits: 4,
  rounds: 5,
  matches: 4,
  of: 5,
  normal,
  ahead: always(ahead),
});

const FIELD = ['viper', 'omen', 'jett', 'sova', 'killjoy', 'cypher', 'sage'];
/** Every agent is as likely as the next, and nobody brings both sentinels. */
const all: LineUps = {
  agents: FIELD,
  share: FIELD.map(() => 5 / 7),
  pairs: FIELD.map((a) => FIELD.map((b) => ([a, b].sort().join() === 'cypher,killjoy' ? 0.05 : 1))),
};

test('an agent we take for granted is certain, its double goes, five leave no room', () => {
  const agents = FIELD.slice(0, 6).map((a, i) => pick(a, i < 4 ? 0.95 : 0.5));
  const now = agentChances(agents, all, { ahead: 0, picks: ['cypher'] });
  expect(now.get('cypher')).toBe(1);
  expect(now.get('killjoy')!).toBeLessThan(0.1);
  const full = agentChances(agents, all, { ahead: 0, picks: ['viper', 'omen', 'jett', 'sova', 'cypher'] });
  expect(full.get('killjoy')).toBe(0);
});

test('without tape the agents are those that teams bring here', () => {
  const now = agentChances(null, all, { ahead: 0, picks: ['cypher'] });
  expect(now.get('cypher')).toBe(1);
  expect(now.get('killjoy')!).toBeLessThan(now.get('sage')!);
});

const usual = (agent: string, normal: number) => ({ ...setup(), agent, normal, rounds: 900 }) as UsualSetup;
const field = { lineups: all, usual: { dfn: [usual('cypher', 0.3), usual('sage', 0.2)], atk: [] } };
const five = (agent: string) => Array.from({ length: 10 }, (_, k) => ['somebody', k === 7 ? agent : 'jett']);
const side = {
  matches: [{ players: five('cypher') }, { players: five('cypher') }, { players: five('sage') }],
  rounds: [0, 0, 0, 0, 1, 1, 1, 1, 2, 2].map((match) => ({ match })),
  setups: [taped({ given: always(0.6), hits: 4, rounds: 8, normal: 0.2, seen: [1, 4, 5, 6] })],
} as unknown as Side;

test('"lately" is their newest match with the agent, on their side of the line-up', () => {
  const [own] = side.setups;
  expect(lately(side, true, own!)).toBe(0.75);
  expect(lately(side, false, own!)).toBeNull();
  expect(expectations(field, true, side, [pick('cypher', 0.5, 0.4)], { ahead: 0, picks: [] })[0]!.lately).toBe(0.75);
});

test('tape, forecast and other teams are counted alike in a row', () => {
  const agents = [pick('cypher', 0.5, 0.4)];
  // the agent is open: four of all their ten rounds, and five teams in seven bring Cypher and do it in 20% of rounds then
  const [open] = expectations(field, true, side, agents, { ahead: 0, picks: [] });
  expect(open!.tape).toBe(0.4);
  expect(open!.usual).toBeCloseTo((5 / 7) * 0.2);
  expect(open!.chance).toBeCloseTo(0.3);
  // the agent is taken for granted: four of their eight rounds with it, other teams with it, the forecast with it
  const [asked] = expectations(field, true, side, agents, { ahead: 0, picks: ['cypher'] });
  expect([asked!.tape, asked!.usual, asked!.chance]).toEqual([0.5, 0.2, 0.6]);
});

test('a setup counts only as much as its agent is likely to be there', () => {
  const agents = [pick('cypher', 0.5, 0.4)];
  const chance = (picks: string[]) => expectations(field, true, side, agents, { ahead: 0, picks })[0]!.chance;
  expect(chance([])).toBeCloseTo(0.3);
  expect(chance(['cypher'])).toBeCloseTo(0.6);
});

test('an agent nobody expected brings what other teams do with it', () => {
  const agents = [pick('cypher', 0.5, 0.4)];
  const names = (picks: string[]) =>
    expectations(field, true, side, agents, { ahead: 0, picks }).map((s) => `${s.agent} ${s.own ? 'own' : 'usual'}`);
  expect(names([])).toEqual(['cypher own']);
  expect(names(['sage'])).toContain('sage usual');
});

test('without tape everything is what teams usually do, as likely as its agent', () => {
  const [first] = expectations(field, true, undefined, null, { ahead: 0, picks: [] });
  expect(first!.own).toBeNull();
  expect(first!.chance).toBeCloseTo((5 / 7) * 0.3);
});

test('a forecast is backed by the record only where there is one close by', () => {
  const record = {
    forecast: [
      { said: 0.24, happened: 0.22, n: 1150 },
      { said: 0.85, happened: 0.83, n: 20 },
    ],
  };
  expect(trust(record, 0.26)).toBe('In 1,150 later cases Headwind said about 24%, and it came in 22% of rounds.');
  expect(trust(record, 0.85)).toBeNull();
  expect(trust(record, 0.32)).toBeNull();
  expect(trust(null, 0.26)).toBeNull();
});

test('shares of rounds that break out add up to the rounds that do', () => {
  const { starts, quiet } = outbreak([0.5, 0.5, 1]);
  expect(starts).toEqual([0.5, 0.25, 0.25]);
  expect(quiet).toEqual([1, 0.5, 0.25]);
});
