import type { Ground } from '../engine/ground';
import { storm } from '../scene/palette';
import type { Answer } from '../engine/used';
import type { Field } from '../scene/storm';
import { agentName, clock, percent } from '../ui/format';

const W = 150;
const H = 34;

/** The forecast for the place under the pointer: now, and over the rest of the round. */
export function Reading({
  ground,
  point,
  second,
  size,
  field,
}: {
  ground: Ground;
  point: { x: number; y: number; px: number; py: number } | null;
  second: number;
  size: number;
  field: Field;
}) {
  const spot = point ? ground.spotAt(point.x, point.y, 1) : -1;
  if (!point || spot < 0) return null;
  if (field === 'operator') {
    const share = ground.operatorLines(second)[spot]! / 255;
    return (
      <div className="reading" style={{ left: point.px, top: point.py }}>
        <strong>{ground.zoneName(spot)}</strong>
        <span>{percent(share)} of Operators have a clear line here</span>
      </div>
    );
  }
  const known = ground.knownAt(second, spot) >= 0.12;
  const steps = Array.from({ length: 41 }, (_, i) => ground.together(ground.chanceAt(i * 2, spot), size));
  const top = Math.max(0.3, ...steps);
  return (
    <div className="reading" style={{ left: point.px, top: point.py }}>
      <strong>{ground.zoneName(spot)}</strong>
      <span>
        {known
          ? `${percent(ground.together(ground.chanceAt(second, spot), size))} contact at ${clock(second)}`
          : `Attackers are hardly ever here at ${clock(second)}`}
      </span>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
        {steps.map((p, i) => (
          <rect
            key={i}
            x={(i * W) / 41}
            width={W / 41 - 0.6}
            y={H - (p / top) * H}
            height={(p / top) * H}
            fill={storm(Math.max(p, 0.04))}
            opacity={ground.knownAt(i * 2, spot) >= 0.12 ? 1 : 0.15}
          />
        ))}
        <line x1={((second / 2) * W) / 41} x2={((second / 2) * W) / 41} y1="0" y2={H} stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </div>
  );
}

/** On the utility map: how often something of theirs is near, and what. */
export function HeatReading({
  ground,
  point,
  answer,
  gun,
}: {
  ground: Ground;
  point: { x: number; y: number; px: number; py: number } | null;
  answer: Answer;
  gun: boolean;
}) {
  const spot = point ? ground.spotAt(point.x, point.y, 1) : -1;
  if (!point || spot < 0) return null;
  const zone = ground.zoneName(spot);
  const here = answer.spots.filter((s) => s.zone === zone).slice(0, 4);
  return (
    <div className="reading" style={{ left: point.px, top: point.py }}>
      <strong>{zone}</strong>
      <span>
        {percent(answer.heat[spot]! / 255)} of rounds: {gun ? 'the holder' : 'one'} within 4 m
      </span>
      {here
        .filter((s) => s.label)
        .map((s) => (
          <span key={s.id}>
            {agentName(s.agent)}’s {s.label}: {s.hits.length} of {s.of.length}
          </span>
        ))}
    </div>
  );
}
