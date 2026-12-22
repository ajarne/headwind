import type { TrackRecord } from '../data/types';
import type { Answer, GunAnswer, Question, Spot } from '../engine/used';
import { agentName, article, clock, count, list, percent, whose } from './format';

/** "at C Window" for what stands there, "from A Lobby" for what was thrown or shot there. */
export const where = (s: Pick<Spot, 'zone' | 'stays' | 'covers'>) =>
  `${s.stays ? 'at' : 'from'} ${s.zone}${s.covers?.length ? ` across ${list(s.covers.slice(0, 2))}` : ''}`;

/** "Killjoy’s Turret at C Window", "Viper’s wall from B Site across A Site" */
export const naming = (s: Spot) =>
  s.label
    ? `${whose(agentName(s.agent))} ${s.kind === 'wall' ? 'wall' : s.label} ${where(s)}`
    : `${s.kind === 'odin' ? 'Odin' : 'Operator'} at ${s.zone}`;

/** The same for a headline: a wall by the first place that it covers. */
const brief = (s: Spot) =>
  s.kind === 'wall' && s.covers?.length ? `${whose(agentName(s.agent))} wall across ${s.covers[0]!}` : naming(s);

/** "before the barrier drops", "around 1:28" */
export const moment = (second: number) => (second < 0 ? 'before the barrier drops' : `around ${clock(second)}`);

const NAMES: Record<Question['show'], [one: string, many: string]> = {
  placed: ['thing placed', 'things placed'],
  recon: ['recon ability', 'recon abilities'],
  smoke: ['smoke', 'smokes'],
  stall: ['ability that stalls or hurts', 'abilities that stall or hurt'],
  flash: ['flash', 'flashes'],
  move: ['movement ability', 'movement abilities'],
  ult: ['ultimate', 'ultimates'],
  operator: ['Operator', 'Operators'],
  odin: ['Odin', 'Odins'],
};

/** The most repeated thing of all that is asked for, as a count anybody can check. */
export function finding(a: Answer, show: Question['show']): { text: string; detail: string } {
  const [top] = a.spots;
  const rounds = count(a.rounds.length, 'round');
  const [one, many] = NAMES[show];
  if (!top) return { text: `No ${many} in ${rounds}.`, detail: 'Ask about another moment, other matches or anybody.' };
  const seconds = a.marks.map((m) => m.second).sort((x, y) => x - y);
  const early = seconds.filter((second) => second < 0).length;
  const middle = seconds[Math.floor(seconds.length / 2)]!;
  return {
    text: `${brief(top)} in ${top.hits.length} of ${count(top.of.length, 'round')}.`,
    detail: `${count(a.marks.length, one, many)} in ${rounds}, ${
      early >= a.marks.length / 2 ? `${early} of them before the barrier drops` : `half of them by ${clock(middle)}`
    }.`,
  };
}

/** From this share of rounds on the holder counts as aggressive, below that one as passive. */
const [OFTEN, SELDOM] = [0.5, 0.25];

/** Who has the Operator or the Odin, in how many full buys, and whether the holder goes to meet them. */
export function gunFinding(a: GunAnswer, show: 'operator' | 'odin', until: number): { text: string; detail: string } {
  const name = NAMES[show][0];
  const buys = count(a.full, 'full buy');
  if (!a.any)
    return {
      text: `No ${name} in ${count(a.rounds.length, 'round')}.`,
      detail: `They could buy everything in ${a.full} of them.`,
    };
  const [first, ...others] = a.holders;
  const rest = others.map(
    (h) => `${h.name} ${h.rounds.length === 1 ? 'once' : h.rounds.length === 2 ? 'twice' : `${h.rounds.length} times`}`,
  );
  const hands = !others.length
    ? `Always with ${first!.name}.`
    : first!.rounds.length >= 0.85 * a.any
      ? `Nearly always with ${first!.name}, ${list(rest.slice(0, 3))}.`
      : `It changes hands: ${list(a.holders.slice(0, 3).map((h) => `${h.name} ${h.rounds.length}`))} of ${a.any} rounds.`;
  const went = a.past ? a.past.length / a.any : 0;
  const temper = !a.past
    ? ''
    : ` The holder goes past their own barrier before ${clock(until)} in ${a.past.length} of ${a.any}: ${
        went >= OFTEN ? 'aggressive.' : went < SELDOM ? 'passive.' : 'sometimes aggressive, sometimes not.'
      }`;
  return { text: `${article(name) === 'an' ? 'An' : 'A'} ${name} in ${a.bought} of ${buys}.`, detail: `${hands}${temper}` };
}

/** From so many rounds on it is worth saying how they began. */
const SOME = 5;

/** Who had the first kill with an Operator and without one, and why nobody should build a plan on the difference. */
export function firstKills({ armed, bare }: GunAnswer, record: TrackRecord['firstKill'] | undefined, defending: boolean): string {
  const of = ({ first, rounds }: GunAnswer['armed']) => `${first} of ${rounds}`;
  const own =
    armed.rounds < SOME
      ? ''
      : `With it the first kill was theirs in ${of(armed)} rounds${bare.rounds < SOME ? '' : `, without it in ${of(bare)} full buys`}. `;
  if (!record) return own.trim();
  const { with: armedAll, without } = record[defending ? 'dfn' : 'atk'];
  const left = record.left && percent(Math.max(0, record.left.survives));
  const doubt = own && left ? `Do not plan on that: of such a lead ${left} is left in the next match. ` : '';
  return `${own}${doubt}Over all ${defending ? 'defenders' : 'attackers'} it is ${percent(armedAll.first)} with an Operator and ${percent(without.first)} without.`;
}

/** Share of a spot’s rounds, for a list. */
export const share = (s: Spot) => percent(s.hits.length / s.of.length);
