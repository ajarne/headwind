import { forecast, percent } from './format';

interface Props {
  /** shares of rounds; no tape, no ring */
  tape: number | null;
  normal: number;
  expect: number;
  width?: number;
}

/**
 * Three marks on one line from 0 to 100%: what other teams do (tick), what their tape says (ring) and what to expect
 * next match (disc), all three counted the same way. The bar between ring and disc is what the tape overstates.
 */
export function Gauge({ tape, normal, expect, width = 150 }: Props) {
  const x = (p: number) => 7 + p * (width - 14);
  const said = tape === null ? 'Not on their tape' : `On their tape ${percent(tape)}`;
  return (
    <svg
      className="gauge"
      width={width}
      height="20"
      viewBox={`0 0 ${width} 20`}
      role="img"
      aria-label={`${said}, expect ${forecast(expect)}, other teams ${percent(normal)}`}
    >
      <line className="gauge-axis" x1={x(0)} x2={x(1)} y1="10" y2="10" />
      {tape !== null && <line className="gauge-fade" x1={x(tape)} x2={x(expect)} y1="10" y2="10" />}
      <line className="gauge-normal" x1={x(normal)} x2={x(normal)} y1="3" y2="17" />
      {tape !== null && <circle className="gauge-tape" cx={x(tape)} cy="10" r="4.6" />}
      <circle className="gauge-expect" cx={x(expect)} cy="10" r="5.4" />
    </svg>
  );
}

/** What the marks mean. */
export function GaugeKey({ tape }: { tape: boolean }) {
  return (
    <p className="gauge-key">
      {tape && (
        <span>
          <svg width="14" height="14" aria-hidden="true">
            <circle className="gauge-tape" cx="7" cy="7" r="4.6" />
          </svg>{' '}
          on their tape
        </span>
      )}
      <span>
        <svg width="14" height="14" aria-hidden="true">
          <circle className="gauge-expect" cx="7" cy="7" r="5.4" />
        </svg>{' '}
        expect next match
      </span>
      <span>
        <svg width="10" height="14" aria-hidden="true">
          <line className="gauge-normal" x1="5" x2="5" y1="0" y2="14" />
        </svg>{' '}
        other teams
      </span>
    </p>
  );
}
