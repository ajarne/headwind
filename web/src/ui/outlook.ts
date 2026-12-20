import type { MapMeta, Placement, Product, TableRow, Tally, TeamEntry } from '../data/types';
import { LIKELY } from '../engine/hazards';
import { character, onTape, type Expected } from '../engine/picks';
import {
  agentName,
  article,
  capital,
  clock,
  count,
  day,
  forecast,
  inRounds,
  inShort,
  list,
  mapName,
  NUMBERS,
  percent,
  whose,
} from './format';

/** Zones worth a line in the table: where attackers really spend time, in the order they reach them. */
export function lanes(meta: MapMeta, most = 13): TableRow[] {
  const weight = (r: TableRow) => r.cells.slice(1, 7).reduce((s, c) => s + Math.sqrt(c?.seconds ?? 0) * (c ? 0.02 + c.p : 0), 0);
  const ranked = meta.table.filter((r) => !/spawn/i.test(r.name)).sort((a, b) => weight(b) - weight(a));
  return ranked.slice(0, most).sort((a, b) => a.walk - b.walk);
}

export interface Climate {
  text: string;
  /** the place it talks about, -1 if there is none */
  zone: number;
  second: number;
}

/** Distance in metres from spawn at which the round gets interesting, where the sites begin, and the part of the round
 * in which most attacks are under way. */
const APPROACH = { from: 8, to: 45, until: 40 };

/** The one sentence about the map that holds against every opponent. Quotes the table, so the two cannot disagree. */
export function climate(meta: MapMeta, together: (p: number) => number): Climate {
  const ways = lanes(meta).filter((r) => r.walk >= APPROACH.from && r.walk <= APPROACH.to && !/ Site$/.test(r.name));
  const cells = ways.flatMap((row) =>
    row.cells.flatMap((c, i) =>
      c && c.seconds >= 60 && meta.windows[i]! <= APPROACH.until ? [{ row, i, p: together(c.p) }] : [],
    ),
  );
  if (!cells.length) return { text: '', zone: -1, second: 0 };
  const worst = cells.reduce((a, b) => (b.p > a.p ? b : a));
  const at = meta.windows[worst.i]!;
  const later = cells.filter((c) => c.row === worst.row && c.i > worst.i);
  const calm = later.length ? later.reduce((a, b) => (b.p < a.p ? b : a)) : null;
  const then = calm && calm.p < worst.p * 0.7 ? ` By ${clock(meta.windows[calm.i]!)} it is down to ${percent(calm.p)}.` : '';
  return {
    text: `The roughest approach is ${worst.row.name} from ${clock(at)}: ${percent(worst.p)} contact within five seconds.${then}`,
    zone: worst.row.zone,
    second: at,
  };
}

const PLACED = new Set<Placement['kind']>(['trap', 'eye', 'stall']);
type Named = Pick<Placement, 'kind' | 'label' | 'agent' | 'zone' | 'covers'>;

/** "at B Site" for what stands there, "from B Site" for what is thrown or shot from there, "on B" for a cloud lobbed over
 * the roofs, of which only the part of the map is known. */
export const whereabouts = (s: Pick<Placement, 'kind' | 'zone' | 'covers'>) =>
  `${PLACED.has(s.kind) ? 'at' : s.kind === 'smoke' && /^([ABC]|Mid)$/.test(s.zone) ? 'on' : 'from'} ${s.zone}${s.covers?.length ? ` across ${list(s.covers.slice(0, 2))}` : ''}`;

/** "an Alarmbot at B Site", "Viper’s wall from B Site across A Site". A wall has one name wherever it is mentioned: where
 * it starts and the first place it runs across. */
export function phrase(s: Named): string {
  if (s.kind === 'wall')
    return `${whose(agentName(s.agent))} wall from ${s.zone}${s.covers?.length ? ` across ${s.covers[0]!}` : ''}`;
  const thing = PLACED.has(s.kind) ? `${article(s.label)} ${s.label}` : `${whose(agentName(s.agent))} ${s.label}`;
  return `${thing} ${whereabouts(s)}`;
}

/** Where it counts: the place a wall covers, or else the one it has in its name. */
const place = (s: Pick<Placement, 'zone' | 'covers'>) => s.covers?.[0] ?? s.zone;

/** Worth opening with: likely, and somewhere the other team can do something about it. */
const telling = (s: Expected) => s.chance >= LIKELY && !/spawn/i.test(s.zone);

/** How far a setup sticks out of what any team would do with the agent. Not all of that is taken off, because what is
 * certain has to be prepared for even if everybody does it. */
const sticksOut = (s: Expected) => s.chance - 0.8 * s.brought * s.normal;

/**
 * What to open with: what sticks out most on their tape, in two places. "What if they bring Cypher?" is answered first:
 * with what other teams do with the agent if it is not on their tape here, since that is the news, or else from their tape.
 */
export function highlights(setups: Expected[]): Expected[] {
  const worth = setups.filter(telling);
  const shown = worth.filter((s) => s.own !== null).sort((a, b) => sticksOut(b) - sticksOut(a));
  const asked = worth.filter((s) => s.brought === 1);
  const [unseen] = asked.filter((s) => s.own === null).sort((a, b) => b.chance - a.chance);
  const first = unseen ?? shown.find((s) => asked.includes(s)) ?? shown[0];
  if (!first) return [];
  const rest = shown.filter((s) => s !== first);
  const second = rest.find((s) => place(s) !== place(first)) ?? rest[0];
  const top = [first, ...(second ? [second] : [])];
  // what is not on their tape stays in front: the sentence after it is about that
  return first.own ? top.sort((a, b) => b.chance - a.chance) : top;
}

/** Their share on tape in rounds with the agent, the footing of `given`. */
const withAgent = (s: Expected) => onTape(s.own!);

/** Apart by this much, two shares are told apart in words. A reason is given for a part of a gap from one point on. */
const CLEAR = 0.02;
const PART = 0.01;

/** From this chance on an agent is taken as coming, and one number says it all. Below it a setup comes with two: how
 * likely the agent is, and how often they do it then. "In 26% of rounds" would be true of no match. */
const SURE = 0.8;
const open = (s: Expected) => s.brought < SURE;

/** Why one number lies below or above their tape with the agent, in the reasons that can be checked (METHOD.md). */
interface Causes {
  way: 'less' | 'more' | null;
  /** below: the agent may stay at home, which takes more than a point off; the habit fades even if the agent comes */
  picks: boolean;
  fades: boolean;
  /** above: their newest match with the agent had more of it; other teams with the agent do more of it */
  lately: boolean;
  others: boolean;
}

function causes(s: Expected, shown: number): Causes {
  const tape = withAgent(s);
  const way = shown < tape - CLEAR ? 'less' : shown > tape + CLEAR ? 'more' : null;
  const lately = way === 'more' && s.lately != null && s.lately > tape + PART;
  return {
    way,
    picks: way === 'less' && s.given - shown > PART,
    fades: way === 'less' && tape - s.given > PART,
    lately,
    others: way === 'more' && !lately && s.normal > tape + PART,
  };
}

/**
 * Why the numbers differ from their tape with the agent, row by row, as far as it can be checked. `shown` picks the number
 * that the sentence before has just given: the chance in all rounds, or the one for rounds with the agent.
 */
function reason(rows: Expected[], shown: (s: Expected) => number, weeks: number, old: boolean): string {
  const all = rows.map((s) => causes(s, shown(s)));
  const which = (i: number) => (rows.length > 1 ? (i ? 'the second' : 'the first') : 'it');
  const less = all.flatMap((c, i) => (c.way === 'less' ? [i] : []));
  const more = all.flatMap((c, i) => (c.way === 'more' ? [i] : []));
  const out: string[] = [];
  if (less.length) {
    // who may stay at home, once per agent and only for the rows that it pulls down
    const agents = [...new Map(less.filter((i) => all[i]!.picks).map((i) => [rows[i]!.agent, rows[i]!.brought])).entries()];
    const picks = agents.length
      ? `${agentName(agents[0]![0])} is ${forecast(agents[0]![1])}${agents
          .slice(1)
          .map(([agent, p]) => ` and ${agentName(agent)} ${forecast(p)}`)
          .join('')} likely to come`
      : '';
    const fading = less.filter((i) => all[i]!.fades);
    const fades = !fading.length
      ? ''
      : fading.length === less.length
        ? old
          ? `that tape is ${weeks} weeks old`
          : 'habits fade'
        : `${which(fading[0]!)} habit fades`;
    const why = picks && fades ? `${picks}${agents.length > 1 ? ',' : ''} and ${fades}` : picks || fades;
    out.push(
      less.length === rows.length
        ? `But ${why}, so expect less next match.`
        : `${capital(why)}, so expect less of ${which(less[0]!)}.`,
    );
  }
  if (more.length === rows.length) {
    const lately = more.filter((i) => all[i]!.lately);
    const others = more.filter((i) => all[i]!.others);
    const both = rows.length > 1 ? 'both' : 'it';
    out.push(
      lately.length === rows.length
        ? `Lately they have done ${both} more, so expect more next match.`
        : others.length === rows.length
          ? 'That is less than other teams do, so expect more next match.'
          : lately.length && others.length
            ? `Lately they have done ${which(lately[0]!)} more, and other teams do ${which(others[0]!)} more, so expect more next match.`
            : lately.length
              ? `Lately they have done ${which(lately[0]!)} more, so expect more next match.`
              : others.length
                ? `Other teams do ${which(others[0]!)} more, so expect more next match.`
                : 'Expect more next match.',
    );
  } else
    for (const i of more)
      out.push(
        all[i]!.lately
          ? `Lately they have done ${which(i)} more.`
          : all[i]!.others
            ? `Other teams do ${which(i)} more.`
            : `Expect more of ${which(i)}.`,
      );
  return out.map((text) => ` ${text}`).join('');
}

export interface Headline {
  text: string;
  detail: string;
}

/** "the wall", "the Razorvine" */
const thing = (s: Expected) => `the ${s.kind === 'wall' ? 'wall' : s.label}`;

/** Days from which tape is too old to say much (METHOD.md), from which its age explains a forecast, and from which it is
 * worth a word at all. */
const STALE = 120;
const OLD = 45;
const GAP = 21;

/** How far ahead a forecast can be asked for, counted from their latest match. */
export const HORIZONS = ['a week', 'a month', 'three months'];

/** The day of the newest match of anybody on file. */
export const newest = (teams: Pick<TeamEntry, 'last'>[]) => teams.reduce((day, t) => (t.last > day ? t.last : day), '');

/** What to know about an opponent before believing its tape." `latest` is the day of the last match of anybody on file, `age` how many
 * days before their latest match they last played this map. */
export function caveats(team: Pick<TeamEntry, 'last' | 'moved'>, latest: string, map: string, age?: number): string[] {
  const out: string[] = [];
  const who = team.moved >= 5 ? 'All five' : `${capital(NUMBERS[team.moved]!)} of the five`;
  const gone = team.moved >= 2 ? `${who} who played it are with other teams now` : '';
  const old = (Date.parse(latest) - Date.parse(team.last)) / 86_400_000 >= STALE;
  if (gone) out.push(`${gone}${old ? ', and nothing newer of them is on file' : ''}.`);
  else if (old) out.push(`Nothing newer of them is on file, while others go up to ${day(latest)}.`);
  if (age !== undefined && age >= GAP) out.push(`They last played ${mapName(map)} ${Math.round(age / 7)} weeks before that.`);
  return out;
}

/**
 * The forecast about this opponent in one sentence, and where the number comes from in another. `age` is how many days
 * before their latest match they last played here, null if there is no tape of them on this side.
 */
export function headline(team: string, map: string, attacking: boolean, age: number | null, setups: Expected[]): Headline {
  const top = highlights(setups);
  if (age === null)
    return {
      text: `No tape of ${team} ${attacking ? 'defending' : 'attacking'} ${mapName(map)}.`,
      detail: 'Fewer than twelve rounds are on file, so this is what teams in general do here.',
    };
  const weeks = Math.round(age / 7);
  if (!top.length && age >= STALE)
    return {
      text: `${team} last played ${mapName(map)} ${weeks} weeks before their latest match.`,
      detail: 'Tape this old says hardly more than what everybody does. Prepare for the map, and for who they are today.',
    };
  if (!top.length) {
    const [first] = setups.filter((s) => s.own && s.chance >= 0.05 && !/spawn/i.test(s.zone));
    return {
      text: `${team} repeat nothing here often enough to count on.`,
      detail: first ? `Likeliest is ${phrase(first)}, ${inRounds(first.chance)}.` : 'Prepare for the map, not for the team.',
    };
  }
  const [a, b] = top as [Expected, Expected | undefined];
  if (!a.own) {
    const known = b?.own && !open(b) ? b : undefined;
    // a surprise makes every other agent less certain, so what is on their tape needs its reason, too
    const theirs = known
      ? ` On their tape ${thing(known)} was ${percent(withAgent(known))} with ${agentName(known.agent)}.${reason([known], (s) => s.chance, weeks, age >= OLD)}`
      : '';
    return {
      text: `Expect ${phrase(a)} ${inRounds(a.chance)}${known ? ` and ${phrase(known)} ${inShort(known.chance)}` : ''}.`,
      detail: `${agentName(a.agent)} is not on their tape here, so ${thing(a)} is what other teams do with it.${theirs}`,
    };
  }
  // an agent that may well stay at home: say both numbers, and only about that agent
  const rows = open(a) ? top.filter((s) => s.agent === a.agent) : top.filter((s) => !open(s));
  const shown = open(a) ? (s: Expected) => s.given : (s: Expected) => s.chance;
  const numbers = rows.map((s, i) => `${phrase(s)} ${(i ? inShort : inRounds)(shown(s))}`).join(' and ');
  const text = open(a)
    ? `If they bring ${agentName(a.agent)} (${percent(a.brought)} likely), expect ${numbers}.`
    : `Expect ${numbers}.`;
  // their tape next to what other teams do with the same agent: both count only rounds in which the agent was there
  const was = [...new Set(rows.map((s) => s.agent))].map((agent) => {
    const mine = rows.filter((s) => s.agent === agent);
    const shares = list(mine.map((s) => percent(withAgent(s))));
    const usual = `other teams: ${list(mine.map((s) => percent(s.normal)))}`;
    return `${shares} with ${agentName(agent)} (${mine[0]!.own!.of === 1 ? 'a single match; ' : ''}${usual})`;
  });
  const overall = open(a) ? ` Not knowing their picks, that is ${list(rows.map((s) => forecast(s.chance)))} of all rounds.` : '';
  return { text, detail: `On their tape it was ${list(was)}.${reason(rows, shown, weeks, age >= OLD)}${overall}` };
}

/** One setup as a sentence to say aloud, with both numbers if its agent may well stay at home. */
export function spoken(s: Expected, first: boolean): string {
  const agent = agentName(s.agent);
  if (!first)
    return `${capital(phrase(s))}, ${forecast(s.own && open(s) ? s.given : s.chance)}${s.own && open(s) ? ` if they bring ${agent}` : ''}.`;
  if (!s.own || !open(s)) return `Expect ${phrase(s)} ${inRounds(s.chance)}. ${aside(s)}`;
  return `If they bring ${agent}, which is ${percent(s.brought)} likely, expect ${phrase(s)} ${inRounds(s.given)}. ${aside(s)}`;
}

/** Where the number of one setup comes from, to be said aloud after it. The same reasons as in the headline. */
export function aside(s: Expected): string {
  const agent = agentName(s.agent);
  if (!s.own) return `That is what other teams do with ${agent} here.`;
  const why = causes(s, open(s) ? s.given : s.chance);
  const was = `With ${agent} on tape it was ${percent(withAgent(s))}`;
  if (why.way === 'less') {
    const picks = why.picks ? `${agent} is ${forecast(s.brought)} likely to come` : '';
    const fades = why.fades ? 'habits fade' : '';
    return `${was}, but ${[picks, fades].filter(Boolean).join(' and ')}.`;
  }
  if (why.way === 'more')
    return `${was}${why.lately ? ', but lately they do it more' : why.others ? ', but other teams do it more' : ''}.`;
  return 'About as often as on their tape.';
}

/** Next to other teams, short enough for a list. Counted like the number in that row. */
export function comparison(s: Expected): string {
  if (!s.own) return '';
  return { more: '', same: `, as other teams do`, less: `, less than other teams` }[character(s)];
}

export const counted = (s: Tally) =>
  `${s.hits} of ${count(s.rounds, 'round')}, in ${s.matches} of ${count(s.of, 'match', 'matches')}`;

/** How often a forecast like this one came true on matches it had not seen. */
export function trust(record: Pick<Product, 'forecast'> | null | undefined, p: number): string | null {
  const closest = record?.forecast.filter((b) => b.n >= 100).sort((a, b) => Math.abs(a.said - p) - Math.abs(b.said - p))[0];
  if (!closest || Math.abs(closest.said - p) > 0.06) return null;
  return `In ${closest.n.toLocaleString('en-US')} later cases Headwind said about ${percent(closest.said)}, and it came in ${percent(closest.happened)} of rounds.`;
}
