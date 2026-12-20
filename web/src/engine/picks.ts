import type { AgentPick, LineUps, MapMeta, Placement, Setup, Side } from '../data/types';

/** What we know about the match to prepare for. */
export interface Outlook {
  /** index into the forecasts: a week, a month or three months after their latest match on file */
  ahead: number;
  /** agents we take for granted: what if they bring these? */
  picks: string[];
}

/** Two stories about a team's picks: it brings what it has shown, or something new, and then the rates of all other teams say
 * more than its tape. The first one starts with this much of the weight. */
const FAITHFUL = 0.9;
/** Share of the forecast from before that stays in the mix, whatever the picks seem to say. */
const DOUBT = 0.05;

const sure = (p: number) => Math.min(0.999, Math.max(0.001, p));

/**
 * Every way to fill five places with the `locked` agents in it, weighed by the odds of the agents and by how well they go
 * together. Returns the weight of them all and the share in which each agent is. Strangers, agents that are not in
 * `chances`, count as many as the chances leave room for.
 */
function lineUps(chances: number[], pairs: number[][], locked: number[]): [weight: number, share: number[]] {
  const slots = 5 - locked.length;
  const strangers = Math.max(0.05, 5 - chances.reduce((a, b) => a + b, 0));
  const odds = chances.map((p) => p / (1 - p));
  const rest = chances.flatMap((_, i) => (locked.includes(i) ? [] : [i]));
  const joins = rest.map((i) => locked.reduce((o, l) => o * pairs[i]![l]!, odds[i]!));
  const start = locked.reduce((w, l, n) => locked.slice(0, n).reduce((v, k) => v * pairs[k]![l]!, w * (odds[l] ?? strangers)), 1);
  // strangers ** k / k!, for k slots that nobody on the tape fills
  const others = [1];
  for (let k = 1; k <= slots; k++) others.push((others[k - 1]! * strangers) / k);
  const share = chances.map(() => 0);
  let total = 0;
  const chosen: number[] = [];
  const fill = (from: number, weight: number) => {
    const full = weight * others[slots - chosen.length]!;
    total += full;
    for (const k of chosen) share[rest[k]!]! += full;
    if (chosen.length === slots) return;
    for (let k = from; k < rest.length; k++) {
      const next = chosen.reduce((w, c) => w * pairs[rest[c]!]![rest[k]!]!, weight * joins[k]!);
      chosen.push(k);
      fill(k + 1, next);
      chosen.pop();
    }
  };
  fill(0, 1);
  return [start * total, share.map((s, i) => (locked.includes(i) ? 1 : s / total))];
}

/**
 * Chances of all agents on a team's tape once some of the five are known.
 *
 * Two stories compete: they bring what they have shown, or something new. Every pick says which of them is true, so a
 * surprise makes the whole tape count less. `normal` is how often other teams bring the agents. `locked` are numbers into
 * `pairs`, whose first rows are the agents with `chances`. Mirrors `once_locked` in pipeline/headwind/reports.py, where it
 * is checked on later matches.
 */
export function onceLocked(chances: number[], normal: number[], pairs: number[][], locked: number[]): number[] {
  const shown = chances.map((p, i) => sure((p - (1 - FAITHFUL) * normal[i]!) / FAITHFUL));
  const stories = [
    [FAITHFUL, shown],
    [1 - FAITHFUL, normal.map(sure)],
  ] as const;
  const told = stories.map(([weight, p]) => {
    const [before] = lineUps(p, pairs, []);
    const [after, share] = lineUps(p, pairs, locked);
    return [(weight * after) / before, share] as const;
  });
  const total = told.reduce((sum, [weight]) => sum + weight, 0);
  const now = chances.map((_, i) => told.reduce((sum, [weight, share]) => sum + (weight / total) * share[i]!, 0));
  const slots = 5 - locked.length;
  const rest = chances.reduce((sum, p, i) => (locked.includes(i) ? sum : sum + p), 0);
  if (slots <= 0 || !rest) return now;
  const doubt = DOUBT * Math.min(1, slots / rest);
  return now.map((p, i) => (locked.includes(i) ? 1 : (1 - DOUBT) * p + doubt * chances[i]!));
}

/** Chance that they bring each agent: certain if we say so, and the others follow. Without tape it is how often teams
 * bring it here at all. */
export function agentChances(agents: AgentPick[] | null, all: LineUps, { ahead, picks }: Outlook): Map<string, number> {
  const tape = agents
    ? agents.map((a) => [a.agent, a.ahead[ahead]!, a.normal] as const)
    : all.agents.map((a, i) => [a, all.share[i]!, all.share[i]!] as const).filter(([, p]) => p >= 0.03);
  if (!picks.length) return new Map(tape.map(([a, p]) => [a, p]));
  const names = [...new Set([...tape.map(([a]) => a), ...picks])];
  const number = names.map((a) => all.agents.indexOf(a));
  const pairs = number.map((i) => number.map((j) => (i < 0 || j < 0 ? 1 : all.pairs[i]![j]!)));
  const now = onceLocked(
    tape.map(([, p]) => p),
    tape.map(([, , p]) => p),
    pairs,
    picks.map((p) => names.indexOf(p)),
  );
  return new Map([...tape.map(([a], i) => [a, now[i]!] as const), ...picks.map((p) => [p, 1] as const)]);
}

/** A setup with the one number that counts: in how many rounds to expect it in the match to prepare for. */
export interface Expected extends Placement {
  chance: number;
  /** chance that they bring the agent, 1 if we take it for granted */
  brought: number;
  /** chance if they do */
  given: number;
  /** share among other teams that bring it */
  normal: number;
  /** their own tape of it; null if this is only what everybody does with the agent */
  own: Setup | null;
  /** share of rounds in their newest match with the agent, if that is on their tape */
  lately?: number | null;
  /**
   * Their tape and other teams, counted like `chance`, so that a row can show the three side by side: over all rounds
   * while the agent is open (the plain share a scouting sheet has, and how often teams in general do it here), over rounds
   * with the agent once we take it for granted. No tape, no number.
   */
  tape: number | null;
  usual: number;
}

/** Share of the rounds on tape in which they had the agent. */
export const onTape = (s: Pick<Setup, 'hits' | 'rounds'>) => s.hits / Math.max(1, s.rounds);

/** The same for the newest match in which they had the agent: what a forecast above the tape usually leans on. */
export function lately(
  side: Pick<Side, 'matches' | 'rounds'>,
  defending: boolean,
  s: Pick<Setup, 'agent' | 'seen'>,
): number | null {
  // a match lists attackers first
  const from = defending ? 5 : 0;
  const newest = side.matches.findLastIndex((m) => m.players.slice(from, from + 5).some(([, agent]) => agent === s.agent));
  const rounds = side.rounds.filter((r) => r.match === newest).length;
  return rounds ? s.seen.filter((i) => side.rounds[i]!.match === newest).length / rounds : null;
}

/**
 * Forecasts for everything a side does, likeliest first: what is on their tape, and for agents that they have not shown
 * here what other teams do with them.
 */
export function expectations(
  meta: Pick<MapMeta, 'lineups' | 'usual'>,
  defending: boolean,
  side: Side | undefined,
  agents: AgentPick[] | null,
  outlook: Outlook,
): Expected[] {
  const chances = agentChances(agents, meta.lineups, outlook);
  // how often teams in general bring an agent here, and so how often they do something with it in all their rounds
  const everywhere = (agent: string, normal: number) => (meta.lineups.share[meta.lineups.agents.indexOf(agent)] ?? 0) * normal;
  const all = Math.max(1, side?.rounds.length ?? 0);
  const own = (side?.setups ?? []).map((s): Expected => {
    const brought = chances.get(s.agent) ?? 0;
    const given = s.given[outlook.ahead]!;
    const sure = brought === 1;
    return {
      ...s,
      brought,
      given,
      chance: brought * given,
      own: s,
      lately: lately(side!, defending, s),
      tape: sure ? onTape(s) : s.hits / all,
      usual: sure ? s.normal : everywhere(s.agent, s.normal),
    };
  });
  const shown = new Set(side ? agents?.map((a) => a.agent) : []);
  const usual = meta.usual[defending ? 'dfn' : 'atk'].flatMap((s): Expected[] => {
    const brought = chances.get(s.agent) ?? 0;
    if (shown.has(s.agent) || !brought) return [];
    const others = brought === 1 ? s.normal : everywhere(s.agent, s.normal);
    return [{ ...s, brought, given: s.normal, chance: brought * s.normal, own: null, tape: null, usual: others }];
  });
  return [...own, ...usual].filter((s) => s.chance > 0).sort((a, b) => b.chance - a.chance);
}

/** Next to other teams, on the footing of the number that is shown: do they do it more, about as often, or less? */
export function character(s: Pick<Expected, 'chance' | 'usual'>): 'more' | 'same' | 'less' {
  const ratio = s.chance / Math.max(s.usual, 0.02);
  const gap = s.chance - s.usual;
  // "as other teams do" only where the two are close in both senses: a fifth apart and less than ten points
  return ratio >= 1.25 || gap >= 0.1 ? 'more' : ratio >= 0.8 && gap > -0.1 ? 'same' : 'less';
}
