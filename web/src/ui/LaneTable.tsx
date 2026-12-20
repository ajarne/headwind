import type { MapMeta } from '../data/types';
import { onStorm, RAIN, storm } from '../scene/palette';
import { clock, count, percent } from './format';
import { company } from './FlightPlan';
import { lanes } from './outlook';

/** Rounds in which so many people were there together, below which a number stands on thin ice. */
const THIN = 10;

interface Props {
  meta: MapMeta;
  /** the forecast for so many attackers together */
  together: (p: number) => number;
  size: number;
  second: number;
  onSecond: (second: number) => void;
  onZone: (zone: number | null) => void;
}

/** The round hour by hour: one line per place, in the order attackers get there. */
export function LaneTable({ meta, together, size, second, onSecond, onZone }: Props) {
  const { windows } = meta;
  const now = windows.findLastIndex((w) => second >= w);
  return (
    <table className="lanes">
      <caption className="quiet">
        Chance of contact within five seconds, {company(size)}: the round&rsquo;s first fight starts on you
        {size > 1 && ' or beside you'}. Pale numbers stand on fewer than ten rounds with so many people there.
      </caption>
      <thead>
        <tr>
          <th scope="col">Round clock</th>
          {windows.map((w, i) => (
            <th key={w} scope="col" className={i === now ? 'now' : undefined}>
              <button type="button" onClick={() => onSecond(i ? w + 1 : 2)}>
                {clock(w)}
              </button>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lanes(meta).map((row) => (
          <tr key={row.zone} onPointerEnter={() => onZone(row.zone)} onPointerLeave={() => onZone(null)}>
            <th scope="row">{row.name}</th>
            {row.cells.map((c, i) => {
              const p = c && together(c.p);
              const seen = c ? c.crowd[size - 1]! : 0;
              const look = [i === now && 'now', p && p >= RAIN && 'rain', c && seen < THIN && 'thin'].filter(Boolean).join(' ');
              return (
                <td
                  key={windows[i]}
                  className={look || undefined}
                  style={p === null ? undefined : { background: storm(p), color: onStorm(p) }}
                  title={
                    c
                      ? `The first fight found ${c.fights} attackers in ${Math.round(c.seconds / 60).toLocaleString('en-US')} minutes spent here. ${count(seen, 'round')} on file ${company(size)}.`
                      : 'Hardly anyone is here at this time'
                  }
                >
                  {p === null ? '' : percent(p).replace('%', '')}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
