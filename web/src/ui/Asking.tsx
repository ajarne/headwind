import type { Index, Side } from '../data/types';
import { asked, SHOWS, WHENS, type Question, type When } from '../engine/used';
import { ANYTHING, type Link } from '../state/link';
import { agentName, count, day, list } from './format';
import { MapSelect, TeamSelect } from './MatchPicker';
import { Practice } from './Practice';

interface Props {
  index: Index;
  link: Link;
  go: (change: Partial<Link>) => void;
  /** their rounds, if there are any on this map and side */
  side?: Side;
  from?: number;
}

const MOMENTS: Record<When, string> = {
  any: 'at any time',
  before: 'before the barrier drops',
  early: 'in the first 20 seconds',
  late: 'later, before a plant',
  plant: 'after the plant',
};

/** "FlyQuest Red defending on Haven: any ability by anybody at any time in all 8 matches". What to look up, as a sentence. */
export function Asking({ index, link, go, side, from = 0 }: Props) {
  const { ask } = link;
  const change = (part: Partial<Question>) => go({ ask: { ...ask, ...part } });
  return (
    <form className="match asking" onSubmit={(e) => e.preventDefault()}>
      {index.practice && <Practice />}
      <TeamSelect {...{ index, link, go }} />{' '}
      <select
        aria-label="Their side"
        value={link.side}
        onChange={(e) => go({ side: e.target.value as Link['side'], ask: { ...ANYTHING, show: ask.show } })}
      >
        <option value="attack">defending</option>
        <option value="defend">attacking</option>
      </select>{' '}
      <MapSelect {...{ index, link, go }} />
      {side && <Terms {...{ index, side, from, ask, change }} />}
    </form>
  );
}

function Terms({
  index,
  side,
  from,
  ask,
  change,
}: {
  index: Index;
  side: Side;
  from: number;
  ask: Question;
  change: (part: Partial<Question>) => void;
}) {
  const fives = side.matches.map((m) => m.players.slice(from, from + 5));
  const agents = [...new Set(fives.flatMap((five) => five.map(([, agent]) => agent)))].sort();
  const players = [...new Set(fives.flatMap((five) => five.map(([name]) => name)))].sort((a, b) => a.localeCompare(b));
  const patches = [...new Set(side.matches.flatMap((m) => m.patch ?? []))].sort();
  const comps = new Map<string, number>();
  for (const five of fives) {
    const comp = five
      .map(([, agent]) => agent)
      .sort()
      .join();
    comps.set(comp, (comps.get(comp) ?? 0) + 1);
  }
  const guns = ask.show === 'operator' || ask.show === 'odin';
  const kind = SHOWS.find((s) => s.id === ask.show)!;
  const abilities = index.abilities.filter((a) => kind.of(a) && agents.includes(a[1]));
  const size = (among: string) => asked(side, from, among).length;
  return (
    <span className="terms">
      {!guns && (
        <>
          <select aria-label="Which ability" value={ask.only} onChange={(e) => change({ only: e.target.value })}>
            <option value="">any ability</option>
            {abilities.map(([id, agent, label]) => (
              <option key={id} value={id}>
                {label}, {agentName(agent)}
              </option>
            ))}
          </select>{' '}
        </>
      )}
      <span className="where">
        by{' '}
        <select aria-label="By whom" value={ask.who} onChange={(e) => change({ who: e.target.value })}>
          <option value="">anybody</option>
          <optgroup label="Agent">
            {agents.map((agent) => (
              <option key={agent} value={agent}>
                {agentName(agent)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Player">
            {players.map((name) => (
              <option key={name} value={`@${name}`}>
                {name}
              </option>
            ))}
          </optgroup>
        </select>
      </span>{' '}
      {!guns && (
        <>
          <select aria-label="When" value={ask.when} onChange={(e) => change({ when: e.target.value as When })}>
            {WHENS.map((w) => (
              <option key={w} value={w}>
                {MOMENTS[w]}
              </option>
            ))}
          </select>{' '}
        </>
      )}
      <span className="where">
        in{' '}
        <select aria-label="In which matches" value={ask.among} onChange={(e) => change({ among: e.target.value })}>
          <option value="">all {count(side.matches.length, 'match', 'matches')}</option>
          {side.matches.length > 3 && <option value="last:3">the last 3 matches</option>}
          <optgroup label="One match">
            {side.matches
              .map((m, i) => (
                <option key={i} value={`match:${i}`}>
                  {m.vs}, {day(m.date)}
                </option>
              ))
              .reverse()}
          </optgroup>
          {patches.length > 1 && (
            <optgroup label="Patch">
              {patches.map((p) => (
                <option key={p} value={`patch:${p}`}>
                  patch {p}, {count(size(`patch:${p}`), 'round')}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="With an agent">
            {agents.map((agent) => (
              <option key={agent} value={`with:${agent}`}>
                with {agentName(agent)}, {count(size(`with:${agent}`), 'round')}
              </option>
            ))}
          </optgroup>
          {comps.size > 1 && (
            <optgroup label="Composition">
              {[...comps]
                .sort((a, b) => b[1] - a[1])
                .map(([comp, n]) => (
                  <option key={comp} value={`five:${comp}`}>
                    {list(comp.split(',').map(agentName))} ({count(n, 'match', 'matches')})
                  </option>
                ))}
            </optgroup>
          )}
        </select>
      </span>
    </span>
  );
}
