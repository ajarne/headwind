import type { Said } from '../data/types';
import { percent } from './format';

export interface Series {
  name: string;
  marks: Said[];
  /** rings are what a sheet says, discs are forecasts, as everywhere in the app */
  shape: 'ring' | 'disc';
  /** fill per mark, e.g. from the storm ramp */
  color?: (said: number) => string;
}

const S = 330;
const PAD = { left: 58, right: 14, top: 12, bottom: 42 };

/** What was said against what happened. On the line is honest, below it is overstated. */
export function Reliability({ series, top, unit, label }: { series: Series[]; top: number; unit: string; label: string }) {
  const at = (p: number) => ((S - PAD.left - PAD.right) * p) / top;
  const x = (p: number) => PAD.left + at(p);
  const y = (p: number) => S - PAD.bottom - ((S - PAD.top - PAD.bottom) * p) / top;
  const step = top > 0.6 ? 0.2 : 0.1;
  const ticks = Array.from({ length: Math.floor(top / step + 1e-6) + 1 }, (_, i) => i * step);
  return (
    <figure className="reliability">
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={x(0)} x2={x(top)} y1={y(t)} y2={y(t)} />
            <text x={PAD.left - 7} y={y(t) + 4} textAnchor="end">
              {percent(t)}
            </text>
            <text x={x(t)} y={S - PAD.bottom + 17} textAnchor="middle">
              {percent(t)}
            </text>
          </g>
        ))}
        <line className="honest" x1={x(0)} y1={y(0)} x2={x(top)} y2={y(top)} />
        {series.map((s) => (
          <g key={s.name} className={s.shape}>
            <path d={s.marks.map((m, i) => `${i ? 'L' : 'M'}${x(m.said).toFixed(1)} ${y(m.happened).toFixed(1)}`).join('')} />
            {s.marks.map((m) => (
              <circle key={m.said} cx={x(m.said)} cy={y(m.happened)} r="5.5" style={s.color && { fill: s.color(m.said) }}>
                <title>{`${s.name}: said ${percent(m.said)}, happened ${percent(m.happened)} (${m.n.toLocaleString('en-US')} ${unit})`}</title>
              </circle>
            ))}
          </g>
        ))}
        <text x={x(top / 2)} y={S - 4} textAnchor="middle">
          what was said
        </text>
        <text transform={`translate(10 ${y(top / 2)}) rotate(-90)`} textAnchor="middle">
          what happened
        </text>
      </svg>
      <details>
        <summary>Numbers</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Said</th>
              <th scope="col">Happened</th>
              <th scope="col">{unit}</th>
            </tr>
          </thead>
          {series.map((s) => (
            <tbody key={s.name}>
              {series.length > 1 && (
                <tr>
                  <th colSpan={3} scope="rowgroup">
                    {s.name}
                  </th>
                </tr>
              )}
              {s.marks.map((m) => (
                <tr key={m.said}>
                  <td>{(m.said * 100).toFixed(1)}%</td>
                  <td>{(m.happened * 100).toFixed(1)}%</td>
                  <td>{m.n.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </details>
    </figure>
  );
}
