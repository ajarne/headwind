import { useMemo, type RefObject } from 'react';
import type { Kind, MapMeta, MatchInfo, RoundInfo } from '../data/types';
import type { Ground } from '../engine/ground';
import type { Expected } from '../engine/picks';
import type { Walk } from '../engine/planner';
import { stretch, type Wire } from '../engine/wires';
import { lastSeen, position } from '../scene/walks';
import type { WireTest } from '../state/useWireTest';
import { agentName, clock as show, forecast, inRounds, percent } from '../ui/format';
import { lanes, phrase } from '../ui/outlook';
import type { MapHandle, Pin } from './MapView';
import { Sign } from './symbols';

/** One habit among all that are shown. */
export const idOf = (s: Pick<Expected, 'ability' | 'zone'>) => `${s.ability} ${s.zone}`;

/** The round being replayed and what was used in it. */
export interface Watched {
  data: Uint8Array;
  index: number;
  round: RoundInfo;
  match: MatchInfo;
  /** first of the opponent's five players */
  from: number;
  /** everything they used in it */
  gear: { kind: Kind; x: number; y: number; second: number }[];
}

interface PinInput {
  ground: Ground;
  setups: Expected[];
  picked: string | null;
  onPick: (id: string | null) => void;
  /** places to point at */
  lit: number[];
  site: number;
  walk: Walk | null;
  wire: Wire | null;
  test: WireTest | null;
  stations: Wire[];
  onWire: (wire: Wire) => void;
  watched: Watched | null;
  view: RefObject<MapHandle | null>;
}

/** Everything written on the map: sites, places, expected setups, times and lines. */
export function usePins(input: PinInput): Pin[] {
  const { ground, setups, picked, onPick, lit, site, walk, wire, test, stations, onWire, watched, view } = input;
  return useMemo(() => {
    const { meta } = ground;
    const pins = sitePins(meta, site);
    if (watched) return [...pins, ...replayed(watched)];
    setups.forEach((s, i) => {
      const id = idOf(s);
      pins.push({
        id: `setup ${id}`,
        x: s.x,
        y: s.y,
        rank: (picked === id ? 0.5 : 1) + i * 0.01,
        hold: 'flag',
        node: (
          // the list beside the map offers the same buttons to the keyboard
          <button
            type="button"
            className="setup"
            tabIndex={-1}
            aria-pressed={picked === id}
            onClick={() => onPick(picked === id ? null : id)}
            title={`Expect ${phrase(s)} ${inRounds(s.chance)}`}
          >
            <Ring share={s.chance} />
            <Sign kind={s.kind} size={17} />
          </button>
        ),
      });
    });
    if (walk) {
      const end = walk.path.at(-1)!;
      pins.push({
        id: 'arrival',
        x: ground.xs[end]! + 0.5,
        y: ground.ys[end]! + 0.5,
        lift: 3,
        rank: 0.6,
        node: <span className="tag">{show(walk.arrive)}</span>,
      });
    }
    pins.push(...zonePins(meta, lit));
    stations.forEach((line, i) => {
      const s = meta.stations[i]!;
      if (wire?.every((v, k) => Math.abs(v - line[k]!) < 0.01)) return;
      pins.push({
        id: `station ${i}`,
        x: (line[0] + line[2]) / 2,
        y: (line[1] + line[3]) / 2,
        lift: 1,
        rank: 1 + i * 0.01,
        node: (
          <button
            type="button"
            className="tag"
            tabIndex={-1}
            onClick={() => onWire([...line])}
            title={`Test the line at ${s.name}`}
          >
            {percent(s.catches)}
          </button>
        ),
      });
    });
    if (wire) {
      const open = isFloor(ground);
      ([0, 2] as const).forEach((k) => {
        const fixed: [number, number] = [wire[2 - k]!, wire[3 - k]!];
        pins.push({
          id: `wire ${k}`,
          x: wire[k],
          y: wire[k + 1]!,
          lift: 0.4,
          rank: 0.2,
          hold: 'fixed',
          node: (
            <WireEnd
              label={k ? 'Second end of your line' : 'First end of your line'}
              view={view}
              onMove={(to) => {
                const end = stretch(fixed, to, open);
                onWire(k ? [...fixed, ...end] : [...end, ...fixed]);
              }}
              at={[wire[k], wire[k + 1]!]}
            />
          ),
        });
      });
      if (test) {
        pins.push({
          id: 'wire result',
          x: (wire[0] + wire[2]) / 2,
          y: (wire[1] + wire[3]) / 2,
          lift: 0.4,
          rank: 0.3,
          hold: 'flag',
          node: <span className="tag">notices {forecast(test.expect)} of their attacks</span>,
        });
      }
    }
    return pins;
  }, [ground, setups, picked, onPick, lit, site, walk, wire, test, stations, onWire, watched, view]);
}

/** The letters of the sites. */
export const sitePins = (meta: MapMeta, goal = -1): Pin[] =>
  meta.sites.map((s, i) => ({
    id: `site ${s.site}`,
    x: s.x,
    y: s.y,
    lift: 1,
    rank: 0,
    hold: 'fixed',
    node: <span className={`site${i === goal ? ' goal' : ''}`}>{s.site}</span>,
  }));

/** Names of the places that come up most, and of those to point at. */
export function zonePins(meta: MapMeta, lit: number[]): Pin[] {
  const spoken = new Set(lanes(meta, 10).map((r) => r.zone));
  return meta.zones.flatMap((name, z): Pin[] => {
    const at = meta.zoneAt[z];
    if (!at || / Site$/.test(name) || (!spoken.has(z) && !lit.includes(z))) return [];
    return [
      {
        id: `zone ${name}`,
        x: at[0],
        y: at[1],
        lift: 0.2,
        rank: lit.includes(z) ? 0.8 : 2 + z * 0.01,
        node: <span className={`zone${lit.includes(z) ? ' lit' : ''}`}>{name}</span>,
      },
    ];
  });
}

/** Is there floor at a position in metres? */
export const isFloor = (ground: Ground) => (x: number, y: number) =>
  x >= 0 &&
  x * 2 < ground.cols2 &&
  y >= 0 &&
  y * 2 < ground.rows2 &&
  ground.floor[Math.floor(y * 2) * ground.cols2 + Math.floor(x * 2)] === 1;

/** Who is who, what they used and where they fell. */
export function replayed({ data, index, round, match, from, gear: used }: Watched): Pin[] {
  const base = (p: number) => (index * 10 + p) * 200;
  const names = match.players.slice(from, from + 5).map(([, agent], k): Pin => ({
    id: `player ${k}`,
    x: 0,
    y: 0,
    at: (second) => position(data, base(from + k), second),
    lift: 3.2,
    rank: 1 + k * 0.01,
    node: <span className="who">{agentName(agent)}</span>,
  }));
  const gear = used.map(({ kind, x, y, second: at }, k): Pin => ({
    id: `gear ${k}`,
    x,
    y,
    at: (second) => (second >= at ? [x, y] : null),
    rank: 0.5 + k * 0.01,
    hold: 'flag',
    node: (
      <span className="gear">
        <Sign kind={kind} size={13} />
      </span>
    ),
  }));
  const fallen = round.deaths.flatMap(([p, step]): Pin[] => {
    const spot = lastSeen(data, base(p));
    if (!spot) return [];
    const theirs = p >= from && p < from + 5;
    return [
      {
        id: `death ${p}`,
        x: spot[0],
        y: spot[1],
        at: (second) => (second * 2 >= step ? spot : null),
        rank: 2 + p * 0.01,
        hold: 'fixed',
        node: <Fallen side={theirs ? 'theirs' : 'ours'} />,
      },
    ];
  });
  return [...names, ...gear, ...fallen];
}

/** A cross where somebody fell. The white rim keeps four of them apart when a whole squad falls in one place. */
const Fallen = ({ side }: { side: 'ours' | 'theirs' }) => (
  <svg className={`fallen ${side}`} viewBox="-12 -12 24 24" width={26} height={26}>
    <path className="rim" d="M-7-7 7 7M-7 7 7-7" />
    <path d="M-7-7 7 7M-7 7 7-7" />
  </svg>
);

/** Chance as a share of a circle. */
export function Ring({ share }: { share: number }) {
  return (
    <svg className="ring" viewBox="0 0 34 34" aria-hidden="true">
      <circle cx="17" cy="17" r="14.5" />
      <circle cx="17" cy="17" r="14.5" pathLength="100" strokeDasharray={`${share * 100} 100`} transform="rotate(-90 17 17)" />
    </svg>
  );
}

/** A handle to drag an end of the line; arrow keys move it by half a metre. */
function WireEnd({
  label,
  view,
  at,
  onMove,
}: {
  label: string;
  view: RefObject<MapHandle | null>;
  at: [number, number];
  onMove: (to: [number, number]) => void;
}) {
  const nudge: Record<string, [number, number]> = {
    ArrowLeft: [-0.5, 0],
    ArrowRight: [0.5, 0],
    ArrowUp: [0, -0.5],
    ArrowDown: [0, 0.5],
  };
  return (
    <button
      type="button"
      className="wire-end"
      aria-label={`${label}. Drag, or use the arrow keys.`}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        const scene = view.current?.scene;
        if (!scene || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const r = scene.renderer.domElement.getBoundingClientRect();
        const to = scene.pick(e.clientX - r.left, e.clientY - r.top);
        if (to) onMove([Math.round(to[0] * 4) / 4, Math.round(to[1] * 4) / 4]);
      }}
      onKeyDown={(e) => {
        const by = nudge[e.key];
        if (!by) return;
        e.preventDefault();
        onMove([at[0] + by[0], at[1] + by[1]]);
      }}
    />
  );
}
