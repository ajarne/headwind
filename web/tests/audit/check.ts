/**
 * Reads what the app says about every opponent, map and side of a league, and checks each number and each reason against
 * the rows that stand beside it on the page:
 *
 * - the headline with its reasons, at three horizons with no picks and with each single pick;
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
import { crossed, effort, guarding, hazards } from '../../src/engine/hazards';
import { agentChances, expectations, onTape, type Expected } from '../../src/engine/picks';
import { arriving, Planner, type Walk } from '../../src/engine/planner';
import { easiest, type Way } from '../../src/state/usePlan';
import { verdict } from '../../src/ui/FlightPlan';
import { AGENTS, agentName, capital, forecast, percent } from '../../src/ui/format';
import { headline, highlights, phrase, spoken, type Headline } from '../../src/ui/outlook';

function open<T>(from: URL, path: string) {
  const raw = gunzipSync(readFileSync(new URL(path, from)));
  return decode<T>(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

/** "71%" as 71; "nearly every round" stands for what would round to 100%. */
const numbers = (text: string) => [...text.matchAll(/\d+%/g)].map((hit) => Number(hit[0].slice(0, -1)));
const said = (text: string, p: number) => (text === 'nearly every round' ? p >= 0.995 : text === `${Math.round(p * 100)}%`);

/** Two shares this far apart are told apart in words; a part of a gap counts as a reason from one point on; from FAR on a
 * number needs a reason, not just a word (METHOD.md). */
const CLEAR = 0.02;
const PART = 0.01;
const FAR = 0.1;
/** Tape this many days old explains a forecast by its age. */
const OLD = 45;

/** What is true of one row, so that a sentence may say it. */
interface Truth {
  gap: number;
  down: boolean;
  up: boolean;
  /** below: the agent may stay at home and that takes more than a point off; the habit fades even with the agent */
  picks: boolean;
  fades: boolean;
  /** above: their newest match with the agent had more of it; other teams with the agent do more */
  lately: boolean;
  others: boolean;
}

function truth(row: Expected, shown: number): Truth {
  const tape = onTape(row.own!);
  const gap = shown - tape;
  const [down, up] = [gap < -CLEAR, gap > CLEAR];
  return {
    gap,
    down,
    up,
    picks: down && row.given - shown > PART,
    fades: down && tape - row.given > PART,
    lately: up && row.lately != null && row.lately > tape + PART,
    others: up && row.normal > tape + PART,
  };
}

const ORDINAL: Record<string, number> = { first: 0, second: 1 };

/** What a "less" or "more" sentence says, and about which rows. */
interface Clause {
  dir: 'less' | 'more';
  rows: number[];
  agents: [name: string, percent: number][];
  /** "habits fade" for all its rows, or "the second habit fades" */
  fade: 'all' | number | null;
  weeks: number | null;
  lately: number[];
  others: number[];
}

/** "Viper is 89% and Killjoy 91% likely to come, and the second habit fades" */
function readWhy(text: string): Pick<Clause, 'agents' | 'fade' | 'weeks'> | null {
  let rest = /^(Habits|That|The) /.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text;
  const agents: [string, number][] = [];
  const picks = /^(\S+) is (\d+)%((?: and \S+ \d+%)*) likely to come/.exec(rest);
  if (picks) {
    agents.push([picks[1]!, Number(picks[2])]);
    for (const more of picks[3]!.matchAll(/ and (\S+) (\d+)%/g)) agents.push([more[1]!, Number(more[2])]);
    rest = rest.slice(picks[0].length).replace(/^,? and /, '');
  }
  if (!rest) return agents.length ? { agents, fade: null, weeks: null } : null;
  const fade = /^(?:habits fade|that tape is (\d+) weeks old|the (first|second) habit fades)$/.exec(rest);
  if (!fade) return null;
  return { agents, fade: fade[2] ? ORDINAL[fade[2]]! : 'all', weeks: fade[1] ? Number(fade[1]) : null };
}

/** The sentences after "On their tape it was …", as clauses. `n` is the number of rows they can be about. */
function readReasons(text: string, n: number, faults: string[]): Clause[] {
  const all = [...Array(n).keys()];
  const out: Clause[] = [];
  const clause = (dir: Clause['dir'], rows: number[], more: Partial<Clause> = {}) =>
    out.push({ dir, rows, agents: [], fade: null, weeks: null, lately: [], others: [], ...more });
  const which = (word: string) => [ORDINAL[word]!];
  for (const sentence of text.split(/(?<=\.) (?=[A-Z])/).filter(Boolean)) {
    let m: RegExpExecArray | null;
    if ((m = /^But (.+), so expect less next match\.$/.exec(sentence))) {
      const why = readWhy(m[1]!);
      if (why) clause('less', all, why);
      else faults.push(`a reason the audit cannot read: "${m[1]}"`);
    } else if ((m = /^(.+), so expect less of the (first|second)\.$/.exec(sentence))) {
      const why = readWhy(m[1]!);
      if (why) clause('less', which(m[2]!), why);
      else faults.push(`a reason the audit cannot read: "${m[1]}"`);
    } else if ((m = /^Lately they have done (it|both) more, so expect more next match\.$/.exec(sentence))) {
      if ((m[1] === 'both') !== (n === 2)) faults.push(`"${m[1]}" about ${n} rows`);
      clause('more', all, { lately: all });
    } else if (sentence === 'That is less than other teams do, so expect more next match.') clause('more', all, { others: all });
    else if (
      (m =
        /^Lately they have done the (first|second) more, and other teams do the (first|second) more, so expect more next match\.$/.exec(
          sentence,
        ))
    )
      clause('more', all, { lately: which(m[1]!), others: which(m[2]!) });
    else if ((m = /^Lately they have done the (first|second) more, so expect more next match\.$/.exec(sentence)))
      clause('more', all, { lately: which(m[1]!) });
    else if ((m = /^Other teams do the (first|second) more, so expect more next match\.$/.exec(sentence)))
      clause('more', all, { others: which(m[1]!) });
    else if (sentence === 'Expect more next match.') clause('more', all);
    else if ((m = /^Lately they have done the (first|second) more\.$/.exec(sentence)))
      clause('more', which(m[1]!), { lately: which(m[1]!) });
    else if ((m = /^Other teams do the (first|second) more\.$/.exec(sentence)))
      clause('more', which(m[1]!), { others: which(m[1]!) });
    else if ((m = /^Expect more of the (first|second)\.$/.exec(sentence))) clause('more', which(m[1]!));
    else faults.push(`a sentence the audit cannot read: "${sentence}"`);
  }
  return out;
}

/** Are the reasons true of the rows, and is every row that differs from its tape spoken of, with a reason where it is far? */
function reasonFaults(clauses: Clause[], rows: Expected[], truths: Truth[], age: number): string[] {
  const faults: string[] = [];
  for (const c of clauses) {
    if (c.rows.some((r) => r >= rows.length)) {
      faults.push('"the second" of one row');
      continue;
    }
    for (const r of c.rows)
      if (c.dir === 'less' ? !truths[r]!.down : !truths[r]!.up)
        faults.push(`"expect ${c.dir}" beside a number that is not ${c.dir === 'less' ? 'below' : 'above'} its tape`);
    if (c.dir === 'less') {
      const named = new Set(c.agents.map(([name]) => name));
      for (const [name, p] of c.agents) {
        const mine = c.rows.filter((r) => agentName(rows[r]!.agent) === name);
        if (!mine.length) faults.push(`"${name} is likely to come" about no row of the sentence`);
        else if (!mine.some((r) => truths[r]!.picks))
          faults.push(`"${name} is likely to come" where that does not pull a number down`);
        else if (mine.some((r) => forecast(rows[r]!.brought) !== `${p}%`))
          faults.push('"likely to come" differs from the list of agents');
      }
      for (const r of c.rows)
        if (truths[r]!.picks && !named.has(agentName(rows[r]!.agent))) faults.push('an agent that may stay at home, left unsaid');
      const fading = c.rows.filter((r) => truths[r]!.fades);
      if (c.fade === 'all' && fading.length !== c.rows.length)
        faults.push('"habits fade" where a forecast with the agent is not below the tape');
      if (typeof c.fade === 'number' && (!c.rows.includes(c.fade) || !truths[c.fade]!.fades || fading.length !== 1))
        faults.push('"the first/second habit fades" about the wrong one');
      if (c.fade === null && fading.length) faults.push('a habit that fades, left unsaid');
      if (c.weeks !== null && (c.weeks !== Math.round(age / 7) || age < OLD)) faults.push('the age of the tape is wrong');
      for (const r of c.rows) {
        const told = (truths[r]!.picks && named.has(agentName(rows[r]!.agent))) || c.fade === 'all' || c.fade === r;
        if (!told) faults.push('a number below its tape without its reason');
      }
    } else {
      for (const r of c.lately)
        if (!truths[r]!.lately) faults.push('"lately they have done it more" where their newest match had no more');
      for (const r of c.others) if (!truths[r]!.others) faults.push('"other teams do more" where they do not');
      for (const r of c.rows)
        if (!c.lately.includes(r) && !c.others.includes(r) && truths[r]!.gap >= FAR)
          faults.push('far above its tape without a reason');
    }
  }
  truths.forEach((t, r) => {
    const spoken = clauses.filter((c) => c.rows.includes(r)).length;
    if ((t.down || t.up) && spoken !== 1)
      faults.push(spoken ? 'a number spoken of twice' : `a number ${t.down ? 'below' : 'above'} its tape without a word`);
  });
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
  const twoNumbers = /^If they bring (\S+) \((\d+)% likely\), expect (.+)\.$/.exec(text);
  const oneNumber = /^Expect (.+)\.$/.exec(text);
  if (!twoNumbers && !oneNumber) {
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
  // a forecast, never a count: "On their tape it was 100%" is a share of rounds that happened
  const allRounds = /Not knowing their picks, that is .+ of all rounds\./.exec(detail)?.[0] ?? '';
  if (/\b100%/.test(text + allRounds)) faults.push('a forecast of 100%');

  // "X in 71% of rounds and Y in 60%": find the row of each, by the name the page gives it
  const named: { row: Expected; words: string }[] = [];
  for (const part of (twoNumbers?.[3] ?? oneNumber![1]!).split(/ and (?=an? |[A-Z][^ ]*’s |the )/)) {
    const hit = /^(.+) in (nearly every round|\d+%)(?: of rounds)?$/.exec(part);
    const rows = hit ? setups.filter((s) => phrase(s) === hit[1]) : [];
    if (!hit || rows.length !== 1) faults.push(`"${part}" names ${rows.length} rows`);
    else named.push({ row: rows[0]!, words: hit[2]! });
  }
  const shown = (row: Expected) => (twoNumbers ? row.given : row.chance);
  for (const { row, words } of named) {
    if (!said(words, shown(row)))
      faults.push(twoNumbers ? 'the number is not the one for rounds with the agent' : 'the number differs from its row');
    if (twoNumbers) {
      if (agentName(row.agent) !== twoNumbers[1]) faults.push('a setup of another agent after "If they bring"');
      if (percent(row.brought) !== `${twoNumbers[2]}%`) faults.push('"likely" differs from the list of agents');
      if (row.brought >= 0.8) faults.push('two numbers for an agent that is nearly sure to come');
    } else if (row.own && row.brought < 0.8) faults.push('one number for an agent that may well stay at home');
  }
  if (twoNumbers) {
    const overall = /Not knowing their picks, that is (.+) of all rounds\./.exec(detail);
    if (numbers(overall?.[1] ?? '').join() !== named.map(({ row }) => Number(forecast(row.chance).slice(0, -1))).join())
      faults.push('the number for all rounds differs from the rows');
  }
  const taped = named.map(({ row }) => row).filter((row) => row.own);
  const truths = taped.map((row) => truth(row, shown(row)));

  const absent = /^(\S+) is not on their tape here, so the (.+?) is what other teams do with it\.(.*)$/.exec(detail);
  if (absent) {
    const row = named[0]?.row;
    if (!row || agentName(row.agent) !== absent[1] || row.own || known.has(row.agent))
      faults.push('"not on their tape" about an agent that is');
    if (row && absent[2] !== (row.kind === 'wall' ? 'wall' : row.label)) faults.push('the surprise setup differs from its row');
    if (!asked) faults.push('"not on their tape" although nobody asked');
    const theirs = /^ On their tape the (.+?) was (\d+)% with (\S+)\.(.*)$/.exec(absent[3]!);
    if (theirs && taped.length === 1) {
      if (theirs[3] !== agentName(taped[0]!.agent) || theirs[1] !== (taped[0]!.kind === 'wall' ? 'wall' : taped[0]!.label))
        faults.push('the taped setup or agent differs from its row');
      if (Number(theirs[2]) !== Math.round(onTape(taped[0]!.own!) * 100)) faults.push('the tape as quoted differs from the row');
      faults.push(...reasonFaults(readReasons(theirs[4]!.trim(), 1, faults), taped, truths, age));
    } else if (absent[3] || taped.length) faults.push('the rest of a "not on their tape" headline cannot be read');
    return faults;
  }

  // their tape and the other teams, as quoted: "On their tape it was 95% and 80% with Viper (other teams: 37% and 27%)."
  const quoted = /^On their tape it was (.+?\))\.(.*)$/.exec(detail);
  if (!quoted) return [...faults, 'no "On their tape it was"'];
  const agents = [...quoted[1]!.matchAll(/with (\S+) \(/g)].map((hit) => hit[1]);
  if (agents.join() !== [...new Set(taped.map((row) => agentName(row.agent)))].join())
    faults.push('the agents on tape differ from the rows');
  const others = [...quoted[1]!.matchAll(/\(([^)]*)\)/g)].flatMap((hit) => numbers(hit[1]!));
  if (numbers(quoted[1]!.replaceAll(/\(.*?\)/g, '')).join() !== taped.map((row) => Math.round(onTape(row.own!) * 100)).join())
    faults.push('the tape as quoted differs from the rows');
  if (others.join() !== taped.map((row) => Math.round(row.normal * 100)).join())
    faults.push('other teams as quoted differ from the rows');
  const reasons = quoted[2]!.replace(/ Not knowing their picks, that is .+ of all rounds\.$/, '').trim();
  faults.push(...reasonFaults(readReasons(reasons, taped.length, faults), taped, truths, age));
  return faults;
}

/** What is wrong with one line of the weather report about a setup. */
export function spokenFaults(text: string, s: Expected, first: boolean): string[] {
  const faults: string[] = [];
  const agent = agentName(s.agent);
  const open = s.own && s.brought < 0.8;
  if (/\b100%/.test(text.replace(/on tape it was 100%/, ''))) faults.push('a forecast of 100%');
  if (!first) {
    const m = /^(.+), (\d+%)( if they bring (\S+))?\.$/.exec(text);
    if (!m) return ['a spoken line the audit cannot read'];
    if (m[1] !== capital(phrase(s))) faults.push('a spoken setup differs from its row');
    if (m[4] && m[4] !== agent) faults.push('the spoken agent differs from its row');
    if (m[2] !== forecast(open ? s.given : s.chance)) faults.push('a spoken number differs from its row');
    if (Boolean(m[3]) !== Boolean(open)) faults.push('"if they bring" where it does not belong');
    return faults;
  }
  const m =
    /^(?:If they bring (\S+), which is (\d+)% likely, expect|Expect) (.+?) in (nearly every round|\d+%)(?: of rounds)?\. (.+)$/.exec(
      text,
    );
  if (!m) return ['a spoken line the audit cannot read'];
  if (m[3] !== phrase(s)) faults.push('a spoken setup differs from its row');
  if (m[1] && m[1] !== agent) faults.push('the spoken agent differs from its row');
  const shown = m[1] ? s.given : s.chance;
  if (Boolean(m[1]) !== Boolean(open)) faults.push('two spoken numbers where one belongs, or one where two do');
  if (m[2] && m[2] !== String(Math.round(s.brought * 100))) faults.push('"likely" in a spoken line differs from the list');
  if (!said(m[4]!, shown)) faults.push('a spoken number differs from its row');
  const aside = m[5]!;
  if (!s.own) {
    if (aside !== `That is what other teams do with ${agent} here.`)
      faults.push('a spoken reason for a setup that is not on tape');
    return faults;
  }
  const t = truth(s, shown);
  if (aside === 'About as often as on their tape.') {
    if (t.down || t.up) faults.push('"about as often" beside a number that differs');
    return faults;
  }
  const was = /^With (\S+) on tape it was (\d+)%(?:, but (.+))?\.$/.exec(aside);
  if (!was) return [...faults, 'a spoken reason the audit cannot read'];
  if (was[1] !== agent) faults.push('the agent on the spoken tape differs from its row');
  if (Number(was[2]) !== Math.round(onTape(s.own) * 100)) faults.push('the spoken tape differs from the row');
  const why = was[3] ?? '';
  if (t.down) {
    const picks = why.includes(`${agent} is ${forecast(s.brought)} likely to come`);
    const fades = /habits fade/.test(why);
    if (picks !== t.picks)
      faults.push(
        picks ? 'a spoken "likely to come" that pulls nothing down' : 'a spoken agent that may stay at home, left unsaid',
      );
    if (fades !== t.fades)
      faults.push(fades ? 'a spoken "habits fade" where nothing fades' : 'a spoken habit that fades, left unsaid');
  } else if (t.up) {
    if (why === 'lately they do it more' ? !t.lately : why === 'other teams do it more' ? !t.others : why !== '')
      faults.push('a spoken reason above the tape that does not hold');
    if (!why && t.gap >= FAR) faults.push('a spoken number far above its tape without a reason');
  } else faults.push('a spoken reason beside a number that is as on tape');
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
  const out: Audit = { pages: 0, headlines: 0, spoken: 0, verdicts: 0, complaints: [], sentences: [] };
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
