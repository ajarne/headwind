import type { AgentPick, LineUps } from '../data/types';
import { agentChances, type Outlook } from '../engine/picks';
import { AGENTS, agentName, count, forecast, list } from './format';

interface Props {
  /** what is on their tape here; null if there is none */
  agents: AgentPick[] | null;
  /** what teams bring here in general */
  all: LineUps;
  outlook: Outlook;
  onPicks: (picks: string[]) => void;
}

/** Most agents offered as buttons; the others are in the list behind them. */
const MOST = 9;
/** Chance below which nobody expected an agent. */
const SURPRISE = 0.15;

const Tick = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
    <path d="M1.5 6.5 4.5 9.5 10.5 2.5" fill="none" stroke="currentColor" strokeWidth="2" />
  </svg>
);

/** What they will probably bring, and "what if they bring Killjoy?". Both teams pick at the same time, so that is a question
 * for the evening before. */
export function Picks({ agents, all, outlook, onPicks }: Props) {
  const { picks } = outlook;
  const now = agentChances(agents, all, outlook);
  // the order stays the one from before the first pick, so that nothing jumps away under the finger
  const before = agentChances(agents, all, { ...outlook, picks: [] });
  const likely = [...before]
    .filter(([a, p]) => p >= 0.05 && !picks.includes(a))
    .sort((a, b) => b[1] - a[1])
    .slice(0, MOST - picks.length)
    .map(([a]) => a);
  const shown = [...likely, ...picks].sort((a, b) => (before.get(b) ?? 0) - (before.get(a) ?? 0));
  const full = picks.length >= 5;
  const surprises = picks.filter((p) => (before.get(p) ?? 0) < SURPRISE);
  const toggle = (agent: string) => onPicks(picks.includes(agent) ? picks.filter((p) => p !== agent) : [...picks, agent]);
  const hint = (a: string) => {
    const tape = agents?.find((x) => x.agent === a);
    if (!tape) return undefined;
    const who = tape.now ? `${tape.player}, now at ${tape.now}, played it last` : `${tape.player} played it last`;
    return `${who}. In ${tape.hits} of their last ${count(tape.of, 'match', 'matches')} here.`;
  };
  return (
    <section aria-labelledby="picks">
      <h2 id="picks">Which agents they bring</h2>
      <p className="quiet">
        {picks.length
          ? `What if they bring ${list(picks.map(agentName))}? ${
              surprises.length
                ? `${list(surprises.map(agentName))} would be a surprise, so the rest of their tape counts less.`
                : 'The whole page counts on it.'
            }`
          : 'Chance per agent. What if they bring it? Tap one, and the whole page follows.'}
      </p>
      <div className="picks">
        {shown.map((a) => {
          const locked = picks.includes(a);
          return (
            <button
              key={a}
              type="button"
              aria-pressed={locked}
              disabled={full && !locked}
              onClick={() => toggle(a)}
              title={hint(a)}
            >
              {agentName(a)} {locked ? <Tick /> : <span>{forecast(now.get(a) ?? 0)}</span>}
            </button>
          );
        })}
        {!full && (
          <select aria-label="Another agent" value="" onChange={(e) => toggle(e.target.value)}>
            <option value="" disabled>
              another
            </option>
            {AGENTS.filter((a) => !shown.includes(a)).map((a) => (
              <option key={a} value={a}>
                {agentName(a)}
              </option>
            ))}
          </select>
        )}
        {picks.length > 0 && (
          <button type="button" className="text" onClick={() => onPicks([])}>
            Start over
          </button>
        )}
      </div>
    </section>
  );
}
