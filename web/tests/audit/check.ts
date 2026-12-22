/**
 * Reads what the app says about every opponent, map and side of a league, and checks each number and each reason against
 * the rows that stand beside it on the page:
 *
 * - the headline with its counts and reasons, at three horizons with no picks and with each single pick;
 * - the call, what is said about it, and the one setup that would change it, worked out again from contact and setups;
 * - the spoken setup lines, including a lead setup that is not first in the list;
 * - the formatter used in lists and chips: no forecast printed as certain;
 * - every verdict about the quiet way in, for one to five together, at every arrival time the chart offers, for three
 *   horizons and two what-ifs.
 *
 * It is written from what a reader takes the words to mean, not from the code that makes them. `npm test` runs it on the
 * practice league, `npm run audit` on the real forecasts if they have been built.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decode } from '../../src/data/container';
import type { Index, MapMeta, TeamMeta } from '../../src/data/types';
import { Ground } from '../../src/engine/ground';
import { pivot } from '../../src/engine/decide';
import { crossed, effort, guarding, hazards } from '../../src/engine/hazards';
import { agentChances, expectations, onTape, type Expected } from '../../src/engine/picks';
import { arriving, Planner, type Walk } from '../../src/engine/planner';
import { easiest, type Way } from '../../src/state/usePlan';
import { verdict } from '../../src/ui/FlightPlan';
import { call } from '../../src/ui/Calls';
import { AGENTS, agentName, capital, clock, forecast, percent } from '../../src/ui/format';
import { headline, highlights, phrase, spoken, type Headline } from '../../src/ui/outlook';

function open<T>(from: URL, path: string) {
  const raw = gunzipSync(readFileSync(new URL(path, from)));
  return decode<T>(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

/** Two shares this far apart are told apart in words; a part of a gap counts as a reason from one point on; from FAR on a
 * number needs a reason, not just a word (METHOD.md). */
const CLEAR = 0.02;
const PART = 0.01;
const FAR = 0.1;
/** Tape this many days old explains a forecast by its age. */
const OLD = 45;
/** From this chance on an agent is taken as coming (METHOD.md). */
const SURE = 0.8;

/** "in 7 of 10 rounds" must not be further from the forecast than half a round in ten. */
function rounded(words: string, p: number): boolean {
  const few = /^in (\d) of 10 rounds$/.exec(words);
  const share = few
    ? Number(few[1]) / 10
    : { 'in nearly every round': 1, 'in half of the rounds': 0.5, 'in hardly any round': 0 }[words];
  return share !== undefined && Math.abs(share - p) <= 0.05 + 1e-9;
}

/** The names a row may go by in a sentence: in full, or a wall by the first place it covers. */
const namesOf = (s: Expected) => [
  phrase(s),
  ...(s.kind === 'wall' && s.covers?.length ? [`${agentName(s.agent)}’s wall across ${s.covers[0]!}`] : []),
];

/** The number a sentence should give for a row: per round, or per round with the agent if that may well stay at home. */
const shownOf = (s: Expected) => (s.own && s.brought < SURE ? s.given : s.chance);

/** "Viper is 89% likely to come and habits fade, so plan on 71%, not 95%." Is that true of the row? */
function planFaults(text: string, s: Expected, age: number | null): string[] {
  const faults: string[] = [];
  const [tape, shown] = [onTape(s.own!), shownOf(s)];
  const gap = shown - tape;
  if (text === 'Expect about as much next match.')
    return Math.abs(gap) > CLEAR ? ['"about as much" beside a number that differs'] : [];
  const m = /^(?:(.+), so plan on|Plan on) (\d+%), not (\d+%)\.$/.exec(text);
  if (!m) return [`a sentence the audit cannot read: "${text}"`];
  const why = m[1] ?? '';
  if (m[2] !== forecast(shown)) faults.push('the number to plan on differs from the row');
  if (m[3] !== percent(tape)) faults.push('the number on tape differs from the row');
  if (Math.abs(gap) <= CLEAR) faults.push('another number to plan on where the tape says the same');
  const come = /(\S+) is (\d+%) likely to come/.exec(why);
  const weeks = /that tape is (\d+) weeks old/i.exec(why);
  const fades = /habits fade/i.test(why) || Boolean(weeks);
  const lately = why === 'Lately they have done it more';
  const others = why === 'Other teams do it more';
  if (gap < 0) {
    if (lately || others) faults.push('a reason for more beside a number that is less');
    const picks = s.given - shown > PART;
    if (picks !== Boolean(come))
      faults.push(picks ? 'an agent that may stay at home, left unsaid' : '"likely to come" where that takes nothing off');
    if (come && (come[1] !== agentName(s.agent) || come[2] !== forecast(s.brought)))
      faults.push('"likely to come" differs from the list of agents');
    if (tape - s.given > PART !== fades)
      faults.push(fades ? '"habits fade" where nothing fades' : 'a habit that fades, left unsaid');
    if (weeks && (age === null || age < OLD || Number(weeks[1]) !== Math.round(age / 7)))
      faults.push('the age of the tape is wrong');
    if (!come && !fades) faults.push('a number below the tape without its reason');
  } else {
    if (come || fades) faults.push('a reason for less beside a number that is more');
    const more = s.lately != null && s.lately > tape + PART;
    if (lately !== more)
      faults.push(more ? 'their newest match shows more, left unsaid' : '"lately" where their newest match had no more');
    if (others && s.normal <= tape + PART) faults.push('"other teams do it more" where they do not');
    if (!lately && !others && (s.normal > tape + PART || gap >= FAR)) faults.push('a number above the tape without its reason');
  }
  return faults;
}

/** What is wrong with a headline, given the rows of the same page. `known` are the agents on their tape. */
export function headlineFaults(
  { text, detail }: Headline,
  setups: Expected[],
  known: Set<string>,
  asked: boolean,
  age = 0,
): string[] {
  const faults: string[] = [];
  const m =
    /^(?:If they bring (\S+), expect|Expect) (.+?) (in (?:\d of 10 rounds|half of the rounds|nearly every round|hardly any round))\.$/.exec(
      text,
    );
  if (!m) {
    if (/^No tape of/.test(text)) return setups.some((s) => s.own) ? ['missing tape despite observed setups'] : [];
    if (setups.some((s) => (s.own || s.brought === 1) && s.chance >= 0.25 && !/spawn/i.test(s.zone)))
      faults.push('a likely setup was overlooked');
    const old = /last played .+ (\d+) weeks before their latest match\.$/.exec(text);
    if (old) {
      if (age < 120 || Number(old[1]) !== Math.round(age / 7)) faults.push('the age of the tape is wrong');
    } else if (/repeat nothing here/.test(text)) {
      const row = setups.find((s) => s.own && s.chance >= 0.05 && !/spawn/i.test(s.zone));
      const likeliest = row
        ? `Likeliest is ${phrase(row)}, in ${percent(row.chance)} of rounds.`
        : 'Prepare for the map, not for the team.';
      if (detail !== likeliest) faults.push('the likeliest setup differs from its row');
    } else faults.push('an unknown kind of headline');
    return faults;
  }
  // two walls may cross the same place: then the sentence has to be true of one of them
  const rows = setups.filter((s) => namesOf(s).includes(m[2]!));
  if (!rows.length) return [`"${m[2]}" names no row`];
  const all = rows.map((row) => [...faults, ...rowFaults(row)]);
  return all.sort((x, y) => x.length - y.length)[0]!;

  function rowFaults(row: Expected): string[] {
    const wrong: string[] = [];
    if (!rounded(m![3]!, shownOf(row))) wrong.push('the rounds in ten differ from the row');
    if (row.chance < 0.25) wrong.push('a headline about something unlikely');
    if (!row.own) {
      const other = `${agentName(row.agent)} is not on their tape here, so this is what other teams do with that agent: ${percent(row.normal)} of rounds.`;
      if (detail !== other) wrong.push('the words about an agent that is not on tape differ from the row');
      if (known.has(row.agent)) wrong.push('"not on their tape" about an agent that is');
      if (!asked) wrong.push('"not on their tape" although nobody asked');
      return wrong;
    }
    const open = row.brought < SURE;
    if (Boolean(m![1]) !== open)
      wrong.push(
        open ? 'one number for an agent that may well stay at home' : '"If they bring" an agent that is nearly sure to come',
      );
    if (m![1] && m![1] !== agentName(row.agent)) wrong.push('a setup of another agent after "If they bring"');
    const read =
      /^(?:(\S+) is (\d+%) likely to come\. )?On their tape it came in (\d+) of (\d+) rounds? with (\S+?)(, all in one match)?\. Other teams: (\d+%)\. (.+)$/.exec(
        detail,
      );
    if (!read) return [...wrong, `a detail the audit cannot read: "${detail}"`];
    if (Boolean(read[1]) !== open || (open && (read[1] !== agentName(row.agent) || read[2] !== percent(row.brought))))
      wrong.push('"likely to come" differs from the list of agents');
    if (Number(read[3]) !== row.own.hits || Number(read[4]) !== row.own.rounds || read[5] !== agentName(row.agent))
      wrong.push('the rounds on tape differ from the row');
    if (Boolean(read[6]) !== (row.own.of === 1)) wrong.push('"all in one match" is not said, or wrong');
    if (read[7] !== percent(row.normal)) wrong.push('other teams as quoted differ from the row');
    return [...wrong, ...planFaults(read[8]!, row, age)];
  }
}

/** What is wrong with one line of the weather report about a setup. */
export function spokenFaults(text: string, s: Expected, first: boolean): string[] {
  const faults: string[] = [];
  const agent = agentName(s.agent);
  const open = Boolean(s.own) && s.brought < SURE;
  const when = '(in (?:\\d of 10 rounds|half of the rounds|nearly every round|hardly any round))';
  if (!first) {
    const m = new RegExp(`^(.+) ${when}( if they bring (\\S+))?\\.$`).exec(text);
    if (!m) return ['a spoken line the audit cannot read'];
    if (!namesOf(s).map(capital).includes(m[1]!)) faults.push('a spoken setup differs from its row');
    if (m[4] && m[4] !== agent) faults.push('the spoken agent differs from its row');
    if (!rounded(m[2]!, shownOf(s))) faults.push('a spoken number differs from its row');
    if (Boolean(m[3]) !== open) faults.push('"if they bring" where it does not belong');
    return faults;
  }
  const m = new RegExp(`^(?:If they bring (\\S+), which is (\\d+%) likely, expect|Expect) (.+?) ${when}\\. (.+)$`).exec(text);
  if (!m) return ['a spoken line the audit cannot read'];
  if (!namesOf(s).includes(m[3]!)) faults.push('a spoken setup differs from its row');
  if (Boolean(m[1]) !== open) faults.push('two spoken numbers where one belongs, or one where two do');
  if (m[1] && (m[1] !== agent || m[2] !== percent(s.brought))) faults.push('"likely" in a spoken line differs from the list');
  if (!rounded(m[4]!, shownOf(s))) faults.push('a spoken number differs from its row');
  if (!s.own) {
    if (m[5] !== `That is what other teams do with ${agent} here.`)
      faults.push('a spoken reason for a setup that is not on tape');
    return faults;
  }
  return [...faults, ...planFaults(m[5]!, s, null)];
}

/**
 * Is the call the easiest way in, is it described as it is, and does the switch hold? Everything is worked out again from
 * contact and setups: 30 points for a likely setup on the way, 10 for one around the site, each times its chance.
 */
export function callFaults(ground: Ground, ways: Way[], setups: Expected[]): string[] {
  const faults: string[] = [];
  const names = ground.meta.sites.map((s) => s.site);
  const cost = (w: Way, s: Expected | null, there: number) =>
    w.walk.chance +
    w.crossed.reduce((sum, x) => sum + 0.3 * (x === s ? there : x.chance), 0) +
    w.waiting.reduce((sum, x) => sum + 0.1 * (x === s ? there : x.chance), 0);
  const lowest = (costs: number[]) => costs.indexOf(Math.min(...costs));
  const best = easiest(ways);
  if (best !== lowest(ways.map((w) => cost(w, null, 0)))) faults.push('the call is not the easiest way in');
  const turn = pivot(ways, setups);
  if (turn) {
    const now = ways.map((w) => cost(w, turn.setup, turn.when === 'there' ? 1 : 0));
    if (turn.site === best || turn.site !== lowest(now)) faults.push('the switch does not lead to the easiest way in');
    if (now[best]! - now[turn.site]! < 0.03) faults.push('a switch for less than three points');
    if (turn.setup.chance < 0.25) faults.push('a switch on something unlikely');
  } else {
    // no switch: then no single likely setup may change the call by three points or more
    for (const s of setups.filter((x) => x.chance >= 0.25))
      for (const there of [0, 1]) {
        const now = ways.map((w) => cost(w, s, there));
        if (now[best]! - Math.min(...now) >= 0.03) faults.push(`"no single setup changes that" although ${phrase(s)} does`);
      }
  }
  for (const [i, gone] of [
    [best, undefined],
    ...(turn ? [[turn.site, turn.when === 'missing' ? turn.setup : undefined]] : []),
  ] as [number, Expected | undefined][]) {
    const way = ways[i]!;
    const { go, when } = call(ground, way, names[i]!, gone);
    const m = /^Go (\S+?)(?: through (.+?))?\.$/.exec(go);
    if (!m || m[1] !== names[i]) faults.push(`a call the audit cannot read: "${go}"`);
    const passed = new Set(Array.from(way.walk.path, (spot) => ground.zoneName(spot)));
    for (const place of m?.[2]?.split(' and ') ?? [])
      if (!passed.has(place)) faults.push(`"through ${place}", where the way does not lead`);
    const said =
      /^(?:Leave at (\d:\d\d), on|Right away, on) site at (\d:\d\d)\. (?:On the way: (.+), (\d+%)|Nothing likely stands in the way)\. (\d+)% contact(?:, (\d+)% on the usual ways)?\.$/.exec(
        when,
      );
    if (!said) {
      faults.push(`a call the audit cannot read: "${when}"`);
      continue;
    }
    if (said[2] !== clock(way.walk.arrive)) faults.push('another arrival than on the map');
    const met = way.crossed.filter((s) => s !== gone);
    if (Boolean(said[3]) !== met.length > 0) faults.push('"nothing likely stands in the way" is not what the map shows');
    if (said[3] && !met.some((s) => phrase(s) === said[3] && forecast(s.chance) === said[4]))
      faults.push('what stands in the way differs from the list');
    if (Number(said[5]) !== Math.round(way.walk.chance * 100)) faults.push('the contact of the call differs from the button');
  }
  return faults;
}

/** Guards are told apart from this many setups on, weighed as the choice of the site weighs them (FlightPlan.tsx). */
const SOME = 0.005;
const CLOSE = 0.05;

/** What is wrong with the sentence about the ways in, given the buttons beside it: contact in whole percent, and the
 * number of likely setups on the way and around each site. */
export function verdictFaults(text: string, names: string[], ways: Way[]): string[] {
  const faults: string[] = [];
  const mine = easiest(ways);
  const contact = ways.map((w) => Math.round(w.walk.chance * 100));
  const onWay = ways.map((w) => w.crossed.length);
  const around = ways.map((w) => w.waiting.length);
  const guard = ways.map((w) => w.effort - w.walk.chance);
  const site = (name: string | undefined) => names.indexOf(name ?? '');
  const others = ways.map((_, i) => i).filter((i) => i !== mine);
  const quietest = Math.min(...contact);
  /** "no likely setup stands in the way to Z" and the like: true of Z against Y? */
  const better = (words: string, z: number, y: number): boolean => {
    const countsShow = onWay[z]! < onWay[y]! || (onWay[z] === onWay[y] && around[z]! < around[y]!);
    if (/^no likely setup stands in the way/.test(words)) return onWay[z] === 0 && onWay[y]! > 0;
    if (/^less stands in the way/.test(words)) return onWay[z]! < onWay[y]!;
    if (/^less waits around/.test(words)) return onWay[z] === onWay[y] && around[z]! < around[y]!;
    if (/^setups cost fewer points /.test(words)) return guard[z]! < guard[y]! && !countsShow;
    return false;
  };
  const close = / A close call\.$/.test(text);
  const body = text.replace(/ A close call\.$/, '');
  const costs = /^([^\s,.]+) costs (\d+) points? more contact than ([^\s,.]+), but (.+)\.$/.exec(body);
  if (costs) {
    const [x, y] = [site(costs[1]), site(costs[3])];
    if (x !== mine) faults.push('about another site than the one the page chooses');
    if (contact[x]! - contact[y]! !== Number(costs[2]) || Number(costs[2]) < 1) faults.push('the points differ from the buttons');
    if (contact[y] !== quietest) faults.push('compared with a site that is not the quietest');
    if (!better(costs[4]!, x, y)) faults.push(`"${costs[4]}" is not what the buttons show`);
  } else {
    const [first, second] = body.split(/(?<=\.) /);
    const m =
      /^(?:([^\s,.]+) is the quietest way in|No way in is quieter than ([^\s,.]+)|([^\s,.]+) and ([^\s,.]+) are equally quiet|(The ways in are equally quiet))(.*)\.$/.exec(
        first ?? '',
      );
    if (!m) return [`a verdict the audit cannot read: "${text}"`];
    const subject = site(m[1] ?? m[2] ?? m[3] ?? names[mine]);
    if (subject !== mine) faults.push('about another site than the one the page chooses');
    if (m[1] && !others.every((i) => contact[i]! > contact[mine]!))
      faults.push('"the quietest" beside a number that is no higher');
    if (
      m[2] &&
      (contact[mine] !== quietest || !others.some((i) => contact[i] === quietest) || others.every((i) => contact[i] === quietest))
    )
      faults.push('"no way in is quieter" does not fit the buttons');
    if (m[3] && (ways.length !== 2 || contact[site(m[3])] !== contact[site(m[4])]))
      faults.push('"equally quiet" beside different numbers');
    if (m[5] && new Set(contact).size !== 1) faults.push('"equally quiet" beside different numbers');
    const tail = m[6]!;
    const lighter = (i: number) => guard[i]! < guard[mine]! - SOME;
    if (/least guarded site$/.test(tail)) {
      if (
        !others.every(
          (i) =>
            around[mine]! <= around[i]! &&
            (onWay[mine]! < onWay[i]! || (onWay[mine] === onWay[i] && around[mine]! < around[i]!)) &&
            guard[i]! > guard[mine]! + SOME,
        )
      )
        faults.push('"the least guarded" beside a button that shows no more');
    } else if (tail.startsWith(', and setups cost the fewest points at ')) {
      if (
        tail !== `, and setups cost the fewest points at ${names[mine]}` ||
        !others.every((i) => guard[i]! > guard[mine]! + SOME)
      )
        faults.push('"fewest points" for the wrong site');
    } else if (tail === ', with similar setup costs') {
      if (
        !others.every((i) => onWay[i] === onWay[mine] && around[i] === around[mine] && Math.abs(guard[i]! - guard[mine]!) <= SOME)
      )
        faults.push('"similar setup costs" beside buttons that differ');
    } else if (tail.startsWith(', and ')) {
      const words = tail.slice(6);
      const z = site(/(?:to|around|at) ([^\s,.]+)$/.exec(words)?.[1]);
      if (z < 0 || contact[z] !== contact[mine] || !better(words, z, mine) || !lighter(z))
        faults.push(`", and ${words}" is not what the buttons show`);
    } else if (tail) faults.push(`a verdict the audit cannot read: "${text}"`);
    if (second) {
      const s = /^(.+), for (\d+) points? more contact\.$/.exec(second);
      const words = s ? s[1]!.charAt(0).toLowerCase() + s[1]!.slice(1) : '';
      const z = site(/(?:to|around|at) ([^\s,.]+)$/.exec(words)?.[1]);
      if (!s || z < 0) faults.push(`a verdict the audit cannot read: "${text}"`);
      else {
        if (contact[z]! - contact[mine]! !== Number(s[2])) faults.push('the points differ from the buttons');
        if (!better(words, z, mine) || !lighter(z)) faults.push(`"${s[1]}" is not what the buttons show`);
      }
    } else if (!tail.startsWith(', and ') || /least|no site/.test(tail)) {
      if (others.some(lighter)) faults.push('a less guarded site, left unsaid');
    }
  }
  // METHOD.md: where another site is quieter or less guarded and less than five points behind, it is a close call
  const rival = others.some(
    (i) => (contact[i]! < contact[mine]! || guard[i]! < guard[mine]! - SOME) && ways[i]!.effort - ways[mine]!.effort < CLOSE,
  );
  if (close !== rival) faults.push(rival ? 'a rival within five points and no "close call"' : '"a close call" without a rival');
  return faults;
}

export interface Audit {
  pages: number;
  headlines: number;
  spoken: number;
  verdicts: number;
  calls: number;
  /** what does not hold, with the page and the sentence */
  complaints: string[];
  /** every headline and verdict, for reading */
  sentences: string[];
}

/** Every arrival time the chart of any site offers, and the usual one (0). */
function arrivals(walks: Walk[][]): number[] {
  return [0, ...new Set(walks.flatMap((all) => all.map((w) => w.arrive)))].sort((a, b) => a - b);
}

/**
 * `folder` is a folder of forecasts inside `public`. `sizes` are the numbers of people the way in is planned for; `every`
 * says whether verdicts are read at every arrival time and for every question, or only at the usual arrival.
 */
export function audit(folder: string, sizes = [1, 2, 3, 4, 5], every = true): Audit {
  const from = new URL(`../../public/${folder}/`, import.meta.url);
  const index = JSON.parse(readFileSync(new URL('index.json', from)).toString()) as Index;
  const out: Audit = { pages: 0, headlines: 0, spoken: 0, verdicts: 0, calls: 0, complaints: [], sentences: [] };
  for (const map of index.maps) {
    const ground = new Ground(open<MapMeta>(from, `maps/${map.id}.hw`));
    const planner = new Planner(ground);
    const names = ground.meta.sites.map((s) => s.site);
    for (const team of index.teams) {
      if (!team.maps[map.id]) continue;
      const { meta } = open<TeamMeta>(from, `teams/${team.id}/${map.id}.hw`);
      const known = new Set(meta.agents.map((a) => a.agent));
      const likely = [...agentChances(meta.agents, ground.meta.lineups, { ahead: 0, picks: [] })];
      const uncertain = likely.filter(([, p]) => p >= 0.1 && p < 1);
      const surprises = ['cypher', 'killjoy', 'viper', 'sova'].filter((agent) => !known.has(agent)).slice(0, 2);
      // Include low-probability agents from the menu, not just the chips at the top.
      const pickable = [...new Set([...AGENTS, ...known])];
      const questions = [0, 1, 2].flatMap((ahead) => [
        { ahead, picks: [] as string[] },
        ...pickable.map((agent) => ({ ahead, picks: [agent] })),
      ]);
      // for the way in: three horizons, the likeliest agent that may stay at home, and a surprise
      const forWays = every
        ? [
            ...[0, 1, 2].map((ahead) => ({ ahead, picks: [] as string[] })),
            ...uncertain.slice(0, 1).map(([agent]) => ({ ahead: 0, picks: [agent] })),
            ...surprises.slice(0, 1).map((agent) => ({ ahead: 0, picks: [agent] })),
          ]
        : [{ ahead: 0, picks: [] as string[] }];
      for (const [side, report] of [
        ['dfn', meta.dfn],
        ['atk', meta.atk],
      ] as const) {
        if (!report) continue;
        out.pages++;
        const defending = side === 'dfn';
        for (const question of questions) {
          const setups = expectations(ground.meta, defending, report, meta.agents, question);
          const said = headline(team.name, map.id, defending, meta.age, setups);
          const page = `${team.name} ${map.id} ${side} ${question.picks[0] ?? ''} ahead ${question.ahead}`;
          out.headlines++;
          out.sentences.push(`${page}: ${said.text} ${said.detail}`);
          for (const fault of headlineFaults(said, setups, known, question.picks.length > 0, meta.age))
            out.complaints.push(`${fault} | ${page}: ${said.text} ${said.detail}`);
          // A setup may lead the report because it stands out, even with a lower chance than the first list row.
          const [lead] = highlights(setups);
          for (const s of setups) {
            if (forecast(s.chance) === '100%' || forecast(s.brought) === '100%')
              out.complaints.push(`a list row at 100% | ${page}`);
            for (const first of s === lead ? [true, false] : [false]) {
              const line = spoken(s, first);
              out.spoken++;
              for (const fault of spokenFaults(line, s, first)) out.complaints.push(`${fault} | ${page}: ${line}`);
            }
          }
        }
        if (!defending) continue;
        for (const question of forWays) {
          const setups = expectations(ground.meta, true, report, meta.agents, question);
          const avoid = hazards(ground, setups);
          for (const size of sizes) {
            const walks = ground.meta.sites.map((_, i) => planner.plan(i, 60, size, avoid));
            const seen = new Set<string>();
            for (const second of every ? arrivals(walks) : [0]) {
              const ways = ground.meta.sites.map((site, i): Way => {
                const walk = arriving(walks[i]!, second || site.seconds)!;
                const met = crossed(ground, setups, walk.path);
                const waiting = guarding(setups, site.site).filter((s) => !met.includes(s));
                return { walk, usual: null, crossed: met, waiting, effort: effort(walk, met, waiting) };
              });
              out.calls++;
              for (const fault of callFaults(ground, ways, setups))
                out.complaints.push(
                  `${fault} | ${team.name} ${map.id}, ${size} together, ahead ${question.ahead} ${question.picks[0] ?? ''}, arriving ${second || 'as usual'}`,
                );
              const said = verdict(names, ways);
              const buttons = names
                .map(
                  (name, i) =>
                    `${name} ${Math.round(ways[i]!.walk.chance * 100)}% ${ways[i]!.crossed.length}/${ways[i]!.waiting.length}`,
                )
                .join(', ');
              const page = `${team.name} ${map.id}, ${size} together, ahead ${question.ahead} ${question.picks[0] ?? ''}, arriving ${second || 'as usual'}`;
              out.verdicts++;
              const key = `${said} (${buttons})`;
              // Equal buttons can conceal different underlying setup weights.
              for (const fault of verdictFaults(said, names, ways)) out.complaints.push(`${fault} | ${page}: ${key}`);
              if (seen.has(key)) continue;
              seen.add(key);
              out.sentences.push(`${page}: ${key}`);
            }
          }
        }
      }
    }
  }
  return out;
}
