import type { Index } from '../data/types';
import { ANYTHING, type Link } from '../state/link';
import { day, mapName, NUMBERS } from './format';
import { caveats, HORIZONS, newest } from './outlook';
import { Practice } from './Practice';

interface Props {
  index: Index;
  link: Link;
  go: (change: Partial<Link>) => void;
  /** offer attack and defence; the briefing covers both */
  sides?: boolean;
  /** days between their last match on this map and their latest anywhere, if there is tape of them here */
  age?: number;
}

/** Choices that belong to one match and make no sense in the next. */
const FRESH = { site: -1, arrive: 0, picks: [], ask: ANYTHING };

type Choice = Pick<Props, 'index' | 'link' | 'go'>;

export function TeamSelect({ index, link, go }: Choice) {
  const ours = index.teams.filter((t) => t.id in index.us);
  const circuits = [...new Set(index.teams.map((t) => t.event.split(' - ')[0]!))];
  return (
    <select aria-label="Opponent" value={link.team} onChange={(e) => go({ ...FRESH, team: e.target.value })}>
      {circuits.map((c) => (
        <optgroup key={c} label={c}>
          {index.teams
            .filter((t) => t.event.startsWith(c) && !(t.id in index.us))
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </optgroup>
      ))}
      {ours.length > 0 && (
        <optgroup label="Scout yourselves">
          {ours.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

/** "on Haven, 100 rounds on tape", the maps they have played most first. */
export function MapSelect({ index, link, go }: Choice) {
  const team = index.teams.find((t) => t.id === link.team)!;
  const size = (id: string) => team.maps[id]?.[link.side === 'attack' ? 'dfn' : 'atk'] ?? 0;
  const maps = index.maps.map((m) => m.id).sort((a, b) => size(b) - size(a));
  return (
    <span className="where">
      on{' '}
      <select aria-label="Map" value={link.map} onChange={(e) => go({ ...FRESH, map: e.target.value })}>
        {maps.map((id) => (
          <option key={id} value={id}>
            {mapName(id)}
            {size(id) ? `, ${size(id)} rounds on tape` : ', no tape'}
          </option>
        ))}
      </select>
    </span>
  );
}

/** "Attacking FlyQuest Red on Haven, a week after their latest match, two together": a sentence one can edit. */
export function MatchPicker({ index, link, go, sides = true, age }: Props) {
  const team = index.teams.find((t) => t.id === link.team)!;
  const warnings = caveats(team, newest(index.teams), link.map, age);
  return (
    <form className="match" onSubmit={(e) => e.preventDefault()}>
      {index.practice && <Practice />}
      {sides ? (
        <>
          <select
            aria-label="Side"
            value={link.side}
            onChange={(e) => go({ side: e.target.value as Link['side'], site: -1, arrive: 0 })}
          >
            <option value="attack">Attacking</option>
            <option value="defend">Defending against</option>
          </select>{' '}
        </>
      ) : (
        'Against '
      )}
      <TeamSelect {...{ index, link, go }} /> <MapSelect {...{ index, link, go }} />
      <span className="terms">
        <select aria-label="When you play them" value={link.ahead} onChange={(e) => go({ ahead: Number(e.target.value) })}>
          {HORIZONS.map((h, i) => (
            <option key={h} value={i}>
              {h}
            </option>
          ))}
        </select>{' '}
        after their latest match, {day(team.last)}
        {link.side === 'attack' && ', '}
        {link.side === 'attack' && (
          <span className="where">
            <select aria-label="How many go together" value={link.size} onChange={(e) => go({ size: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {NUMBERS[n]}
                </option>
              ))}
            </select>{' '}
            {link.size > 1 ? 'together' : 'player alone'}
          </span>
        )}
        {warnings.length > 0 && <span className="age">{warnings.join(' ')}</span>}
      </span>
    </form>
  );
}
