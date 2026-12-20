import type { Clock } from '../state/useClock';
import { ROUND } from '../state/useClock';
import { clock as show, percent } from './format';

export interface Flag {
  at: number;
  text: string;
  tone: 'ours' | 'plain';
}

interface Props {
  clock: Clock;
  /** chance per second that the first fight starts, among rounds still quiet */
  firstFight: number[];
  flags: Flag[];
  caption: string;
}

/** Share of all rounds whose first fight starts in each second, and share still quiet before it. */
export function outbreak(firstFight: number[]): { starts: number[]; quiet: number[] } {
  let left = 1;
  const quiet: number[] = [];
  const starts = firstFight.map((p) => {
    quiet.push(left);
    const now = left * p;
    left -= now;
    return now;
  });
  return { starts, quiet };
}

const H = 34;

/** Round clock as a barograph: the bars are when rounds break out, the handle is now. */
export function ClockBar({ clock, firstFight, flags, caption }: Props) {
  const { starts, quiet } = outbreak(firstFight);
  const top = Math.max(...starts);
  const at = (s: number) => `${(s / ROUND) * 100}%`;
  return (
    <div className="clockbar">
      <button type="button" className="play" onClick={clock.toggle} aria-label={clock.playing ? 'Pause' : 'Play the round'}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor">
          {clock.playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 4.8v14.4L19.5 12z" />}
        </svg>
      </button>
      <span className="now" aria-hidden="true">
        {show(clock.second)}
      </span>
      <div className="track">
        <svg className="bars" viewBox={`0 0 ${ROUND} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          {starts.slice(0, ROUND).map((v, s) => (
            <rect
              key={s}
              x={s + 0.12}
              width={0.76}
              y={H - (v / top) * H}
              height={(v / top) * H}
              className={s <= clock.second ? 'past' : undefined}
            />
          ))}
        </svg>
        {flags.map((f) => (
          <span key={`${f.text} ${f.at}`} className={`flag ${f.tone}`} style={{ left: at(f.at) }}>
            <span>{f.text}</span>
          </span>
        ))}
        <span className="handle" style={{ left: at(clock.second) }} />
        <input
          type="range"
          min="0"
          max={ROUND}
          step="0.5"
          value={clock.second}
          aria-label="Round clock"
          aria-valuetext={show(clock.second)}
          onChange={(e) => clock.seek(Number(e.target.value))}
        />
        <span className="ticks" aria-hidden="true">
          {[0, 20, 40, 60, 80].map((s) => (
            <span key={s} style={{ left: at(s) }}>
              {show(s)}
            </span>
          ))}
        </span>
      </div>
      <p className="caption">
        {caption} <strong>{percent(quiet[Math.min(ROUND, Math.floor(clock.second))] ?? 0)}</strong> of rounds are still quiet at{' '}
        {show(clock.second)}.
      </p>
    </div>
  );
}
