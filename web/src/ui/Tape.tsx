import type { KeyboardEvent } from 'react';
import type { Side } from '../data/types';
import { day } from './format';

interface Props {
  side: Side;
  /** rounds that count, by index */
  hits: Iterable<number>;
  playing: number | null;
  onPlay: (round: number) => void;
  /** what a hit means, for the tooltip */
  what: string;
  /** leave out matches with none of these rounds */
  among?: number[];
  /** small marks one after the other, for a glance at all rounds at once */
  strip?: boolean;
}

/**
 * Every round on file as one mark, match by match, newest first. Click a mark to watch the round on the map. For the
 * keyboard all marks are one stop: arrows go from round to round and from match to match.
 */
export function Tape({ side, hits, playing, onPlay, what, among, strip = false }: Props) {
  const counts = new Set(hits);
  const matches = side.matches.map((match, m) => ({ match, rows: side.rounds.flatMap((r, i) => (r.match === m ? [i] : [])) }));
  const inside = among && new Set(among);
  const shown = matches.reverse().filter(({ rows }) => !inside || rows.some((i) => inside.has(i)));
  const home = playing ?? shown.flatMap((m) => m.rows).find((i) => counts.has(i)) ?? shown[0]!.rows[0];
  const step = (e: KeyboardEvent<HTMLElement>) => {
    const line = e.currentTarget;
    const marks = [...line.querySelectorAll('button')];
    const now = marks.indexOf(e.target as HTMLButtonElement);
    const row = (e.target as HTMLElement).closest('li')!;
    const next = {
      ArrowRight: () => marks[now + 1],
      ArrowLeft: () => marks[now - 1],
      ArrowDown: () => row.nextElementSibling?.querySelector('button'),
      ArrowUp: () => row.previousElementSibling?.querySelector('button'),
    }[e.key];
    if (!next) return;
    e.preventDefault();
    next()?.focus();
  };
  return (
    <ol className={strip ? 'tape strip' : 'tape'} onKeyDown={step}>
      {shown.map(({ match, rows }) => (
        <li key={`${match.date} ${match.vs}`}>
          <span className="tape-match">
            {match.vs}
            <span>
              {day(match.date)}, {rows.filter((i) => counts.has(i)).length} of {rows.length}
            </span>
          </span>
          <span className="tape-rounds">
            {rows.map((i) => {
              const r = side.rounds[i]!;
              const hit = counts.has(i);
              return (
                <button
                  key={i}
                  type="button"
                  tabIndex={i === home ? 0 : -1}
                  className={hit ? 'hit' : undefined}
                  aria-pressed={playing === i}
                  title={`${strip ? `${match.vs}, ${day(match.date)}. ` : ''}Round ${r.n}${hit ? `: ${what}` : ''}. ${r.won ? 'They won it.' : 'They lost it.'}`}
                  aria-label={`Watch round ${r.n} against ${match.vs}${hit ? `, ${what}` : ''}`}
                  onClick={(e) => {
                    onPlay(i);
                    if (!strip) reveal(e.currentTarget);
                  }}
                />
              );
            })}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * On a narrow screen the map stays pinned above the list. While a round plays there, one should still see what it is shown
 * for, so the row that holds the mark comes out from under the map.
 */
function reveal(mark: HTMLElement) {
  const stage = document.querySelector('.stage');
  let row = mark.parentElement;
  while (row && !row.querySelector(':scope > .warning')) row = row.parentElement;
  const head = row?.querySelector(':scope > .warning');
  if (!stage || !head || getComputedStyle(stage).position !== 'sticky') return;
  const hidden = stage.getBoundingClientRect().bottom + 8 - head.getBoundingClientRect().top;
  // never so far that the mark that was tapped leaves the screen
  const by = Math.min(hidden, innerHeight - 8 - mark.getBoundingClientRect().bottom);
  if (by > 0) scrollBy({ top: -by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
