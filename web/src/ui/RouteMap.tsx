import { useMemo } from 'react';
import type { Ground } from '../engine/ground';
import { WALL } from '../engine/hazards';
import type { Expected } from '../engine/picks';
import type { Walk } from '../engine/planner';
import type { Match } from '../state/useMatch';

/** All coach diagrams share the main map's orientation. */
export function diagram(ground: Ground) {
  const { meta, turns } = ground;
  const at = (x: number, y: number): [number, number] => {
    switch (turns) {
      case 1:
        return [-y, x];
      case 2:
        return [-x, -y];
      case 3:
        return [y, -x];
      default:
        return [x, y];
    }
  };
  const bounds = meta.outline.filter((o) => !o.hole).flatMap((o) => o.points.map((p) => at(...p)));
  const xs = bounds.map((p) => p[0]),
    ys = bounds.map((p) => p[1]);
  const x = Math.min(...xs) - 8,
    y = Math.min(...ys) - 8;
  return { at, view: [x, y, Math.max(...xs) + 8 - x, Math.max(...ys) + 8 - y].join(' ') };
}

export function RouteMap({
  match,
  walks,
  best,
  setup,
  percent,
}: {
  match: Match;
  walks: Walk[];
  best: number;
  setup: Expected;
  percent: number;
}) {
  const { ground } = match;
  const { meta, turns } = ground;
  const { at, view } = useMemo(() => diagram(ground), [ground]);
  const paths = useMemo(
    () => walks.map((w) => Array.from(w.path, (p) => [ground.xs[p]! + 0.5, ground.ys[p]! + 0.5].join(',')).join(' ')),
    [ground, walks],
  );
  const point = walks[best]!.path[0]!;
  const selected = meta.sites[best]!.site;
  const { x, y, aim } = setup;
  return (
    <svg
      className="route-map"
      viewBox={view}
      role="img"
      aria-label={`Take the solid route to ${selected}. The red marker shows the setup under test.`}
    >
      <g transform={`rotate(${turns * 90})`}>
        <image href={match.relief} width={meta.width} height={meta.height} preserveAspectRatio="none" />
        {paths.map((points, i) =>
          i === best ? null : (
            <polyline
              key={i}
              points={points}
              fill="none"
              stroke="#506782"
              strokeWidth="1.3"
              strokeDasharray="2 1.65"
              strokeLinejoin="round"
            />
          ),
        )}
        <polyline points={paths[best]} fill="none" stroke="white" strokeWidth="3.2" strokeLinejoin="round" />
        <polyline points={paths[best]} fill="none" stroke="var(--ours)" strokeWidth="1.85" strokeLinejoin="round" />
        <circle
          cx={ground.xs[point]! + 0.5}
          cy={ground.ys[point]! + 0.5}
          r="2"
          fill="white"
          stroke="var(--ours)"
          strokeWidth="1"
        />
        {setup.kind === 'wall' && aim && (
          <line
            x1={x}
            y1={y}
            x2={x + WALL * aim[0]}
            y2={y + WALL * aim[1]}
            stroke="var(--theirs)"
            strokeWidth="1.5"
            strokeDasharray="3 1.2"
          />
        )}
        <circle
          cx={x}
          cy={y}
          r={4.5 + percent * 0.02}
          fill="var(--theirs)"
          fillOpacity={percent * 0.003}
          stroke="var(--theirs)"
          strokeWidth=".7"
          strokeDasharray="1 1"
        />
        <circle cx={x} cy={y} r="1.8" fill="var(--theirs)" stroke="white" strokeWidth=".5" />
      </g>
      {meta.sites.map((s, i) => {
        const [u, v] = at(s.x, s.y);
        return (
          <g transform={`translate(${u} ${v})`} key={s.site}>
            <circle r="5.1" fill={i === best ? 'var(--ours)' : 'white'} stroke="white" strokeWidth=".6" />
            <text y="1.85" textAnchor="middle" fill={i === best ? 'white' : 'var(--soft)'} fontSize="5.5" fontWeight="bold">
              {s.site}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
