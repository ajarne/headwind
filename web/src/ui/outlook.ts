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
  list,
  mapName,
  NUMBERS,
  outOfTen,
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

/** Short enough for a headline: a wall by the place it covers, "Viper’s wall across A Site". */
export const brief = (s: Named) =>
  s.kind === 'wall' && s.covers?.length ? `${whose(agentName(s.agent))} wall across ${s.covers[0]!}` : phrase(s);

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
const open = (s: Expected) => s.own !== null && s.brought < SURE;
/** The number a sentence about this setup gives: per round, or per round with the agent if that may well stay at home. */
const told = (s: Expected) => (open(s) ? s.given : s.chance);

/** Why that number lies below or above their tape with the agent, in the reasons that can be checked (METHOD.md). */
function because(s: Expected, old: number | null): { way: 'less' | 'more' | null; why: string } {
  const [tape, shown] = [withAgent(s), told(s)];
  if (shown < tape - CLEAR) {
    // the agent may stay at home, which takes more than a point off; the habit fades even if the agent comes
    const picks = s.given - shown > PART && `${agentName(s.agent)} is ${forecast(s.brought)} likely to come`;
    const fades = tape - s.given > PART && (old ? `that tape is ${old} weeks old` : 'habits fade');
    return { way: 'less', why: [picks, fades].filter(Boolean).join(' and ') };
  }
  if (shown > tape + CLEAR) {
    if (s.lately != null && s.lately > tape + PART) return { way: 'more', why: 'lately they have done it more' };
    return { way: 'more', why: s.normal > tape + PART ? 'other teams do it more' : '' };
  }
  return { way: null, why: '' };
}

/** What to plan on instead of the number on their tape, and why. */
function planOn(s: Expected, old: number | null = null): string {
  const { way, why } = because(s, old);
  if (!way) return 'Expect about as much next match.';
  const numbers = `${forecast(told(s))}, not ${percent(withAgent(s))}`;
  return why ? `${capital(why)}, so plan on ${numbers}.` : `Plan on ${numbers}.`;
}

/** "84 of 88 rounds with Viper", the hard number behind a forecast. */
const onFile = (s: Expected) =>
  `${s.own!.hits} of ${count(s.own!.rounds, 'round')} with ${agentName(s.agent)}${s.own!.of === 1 ? ', all in one match' : ''}`;

export interface Headline {
  text: string;
  detail: string;
}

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
 * What to expect of this opponent in one sentence, and where the number comes from in the next. `age` is how many days
 * before their latest match they last played here, null if there is no tape of them on this side.
 */
export function headline(team: string, map: string, attacking: boolean, age: number | null, setups: Expected[]): Headline {
  const [lead] = highlights(setups);
  if (age === null)
    return {
      text: `No tape of ${team} ${attacking ? 'defending' : 'attacking'} ${mapName(map)}.`,
      detail: 'Fewer than twelve rounds are on file, so this is what teams in general do here.',
    };
  const weeks = Math.round(age / 7);
  if (!lead && age >= STALE)
    return {
      text: `${team} last played ${mapName(map)} ${weeks} weeks before their latest match.`,
      detail: 'Tape this old says hardly more than what everybody does. Prepare for the map, and for who they are today.',
    };
  if (!lead) {
    const [first] = setups.filter((s) => s.own && s.chance >= 0.05 && !/spawn/i.test(s.zone));
    return {
      text: `${team} repeat nothing here often enough to count on.`,
      detail: first ? `Likeliest is ${phrase(first)}, ${inRounds(first.chance)}.` : 'Prepare for the map, not for the team.',
    };
  }
  const agent = agentName(lead.agent);
  if (!lead.own)
    return {
      text: `Expect ${brief(lead)} ${outOfTen(lead.chance)}.`,
      detail: `${agent} is not on their tape here, so this is what other teams do with that agent: ${percent(lead.normal)} of rounds.`,
    };
  const tape = `On their tape it came in ${onFile(lead)}. Other teams: ${percent(lead.normal)}. ${planOn(lead, age >= OLD ? weeks : null)}`;
  return open(lead)
    ? {
        text: `If they bring ${agent}, expect ${brief(lead)} ${outOfTen(lead.given)}.`,
        detail: `${agent} is ${percent(lead.brought)} likely to come. ${tape}`,
      }
    : { text: `Expect ${brief(lead)} ${outOfTen(lead.chance)}.`, detail: tape };
}

/** One setup as a sentence to say aloud, with both numbers if its agent may well stay at home. */
export function spoken(s: Expected, first: boolean): string {
  const agent = agentName(s.agent);
  if (!first) return `${capital(brief(s))} ${outOfTen(told(s))}${open(s) ? ` if they bring ${agent}` : ''}.`;
  if (!s.own) return `Expect ${brief(s)} ${outOfTen(s.chance)}. That is what other teams do with ${agent} here.`;
  const start = open(s) ? `If they bring ${agent}, which is ${percent(s.brought)} likely, expect` : 'Expect';
  return `${start} ${brief(s)} ${outOfTen(told(s))}. ${planOn(s)}`;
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
