import { contours } from 'd3-contour';
import { useId, useMemo } from 'react';
import type { Ground } from '../engine/ground';
import type { Wire } from '../engine/wires';
import { ISOBAR, storm } from '../scene/palette';
import type { Shot } from '../scene/lines';
import { smoothed } from '../scene/path';
import { lanes } from '../ui/outlook';

interface Mark {
  x: number;
  y: number;
  text: string;
}

interface Props {
  ground: Ground;
  relief: string;
  /** moment of the round the weather is drawn for; leave out for a plain map */
  second?: number;
  /** attackers together, 0 for usual company */
  size?: number;
  route?: ArrayLike<number> | null;
  /** numbered signs for what the opponent sets up, and where they send things */
  theirs?: Mark[];
  shots?: Shot[];
  wires?: { line: Wire; text: string }[];
  label: string;
}

const LEVELS = Array.from({ length: 8 }, (_, i) => (i + 1) * ISOBAR);
const FINE = 2; // contour cells per metre

/** The map from straight above as a drawing that prints sharp: the same weather, as filled isobars. */
export function Chart({ ground, relief, second, size = 0, route, theirs = [], shots = [], wires = [], label }: Props) {
  const id = useId();
  const { meta, turns } = ground;
  const [w, h] = [Math.ceil(meta.width), Math.ceil(meta.height)];
  // metres on the map to metres on the sheet, attackers at the bottom, turned like the model in MapScene
  const at = (x: number, y: number): [number, number] =>
    turns === 0 ? [x, y] : turns === 1 ? [h - y, x] : turns === 2 ? [w - x, h - y] : [y, w - x];
  // cut to the floor plan; the recorded area has wide empty margins
  const corners = meta.outline.filter((ring) => !ring.hole).flatMap((ring) => ring.points.map(([x, y]) => at(x, y)));
  const [left, top] = [0, 1].map((k) => Math.min(...corners.map((c) => c[k]!)) - 1.5) as [number, number];
  const [right, bottom] = [0, 1].map((k) => Math.max(...corners.map((c) => c[k]!)) + 1.5) as [number, number];
  const turn = ['', `translate(${h} 0) rotate(90)`, `translate(${w} ${h}) rotate(180)`, `translate(0 ${w}) rotate(-90)`][turns];

  const bands = useMemo(() => (second === undefined ? [] : isobars(ground, second, size)), [ground, second, size]);
  const floor = useMemo(() => meta.outline.map((ring) => `M${ring.points.map((p) => p.join(' ')).join('L')}Z`).join(''), [meta]);
  const points = useMemo(() => (route ? smoothed(ground, route) : []), [ground, route]);
  const spoken = useMemo(() => new Set(lanes(meta, 9).map((r) => r.zone)), [meta]);
  const places = meta.zones.flatMap((name, z) => {
    const p = meta.zoneAt[z];
    if (!p || !spoken.has(z) || / Site$/.test(name)) return [];
    const [x, y] = at(...p);
    return [{ name, x, y }];
  });
  const goals = meta.sites.map((s) => {
    const [x, y] = at(s.x, s.y);
    return { name: s.site, x, y };
  });
  const signs = apart(
    [
      ...wires.map((v): Sign => {
        // beside the line, which may be shorter than its sign
        const [a, b] = [at(v.line[0], v.line[1]), at(v.line[2], v.line[3])];
        const length = Math.max(0.1, Math.hypot(b[0] - a[0], b[1] - a[1]));
        return {
          x: (a[0] + b[0]) / 2 - (4 * (b[1] - a[1])) / length,
          y: (a[1] + b[1]) / 2 + (3 * (b[0] - a[0])) / length,
          text: v.text,
          tone: 'ours',
        };
      }),
      ...theirs.map((m): Sign => {
        const [x, y] = at(m.x, m.y);
        return { x, y, text: m.text, tone: 'theirs' };
      }),
    ],
    [
      // what is written on the map, as boxes around the middle of each word
      ...places.map(({ name, x, y }) => ({ x, y, w: name.length * 0.68, h: 1.4 })),
      ...goals.map(({ name, x, y }) => ({ x, y, w: name.length * 2.2, h: 2.6 })),
    ],
  );

  return (
    <svg className="chart" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} role="img" aria-label={label}>
      <clipPath id={`${id}floor`}>
        <path d={floor} clipRule="evenodd" />
      </clipPath>
      <g transform={turn}>
        <image href={relief} width={meta.width} height={meta.height} preserveAspectRatio="none" />
        <g clipPath={`url(#${id}floor)`}>
          {bands.map((b) => (
            <path key={b.level} d={b.path} fill={storm(b.level + ISOBAR * 0.5)} className="band" />
          ))}
        </g>
        {shots.map(({ line: [x1, y1, x2, y2], wall }) => (
          <line key={`${x1} ${y1} ${x2}`} className={wall ? 'shot wall' : 'shot'} {...{ x1, y1, x2, y2 }} />
        ))}
        {points.length > 1 && (
          <>
            <polyline className="route-under" points={points.map((p) => p.join(',')).join(' ')} />
            <polyline className="route" points={points.map((p) => p.join(',')).join(' ')} />
            {chevrons(points).map(([x, y, a]) => (
              <path
                key={`${x} ${y}`}
                className="chevron"
                d="M1.9 0L-1 -1.5V1.5Z"
                transform={`translate(${x} ${y}) rotate(${a})`}
              />
            ))}
          </>
        )}
        {wires.map((v) => (
          <line key={v.line.join()} className="wire" x1={v.line[0]} y1={v.line[1]} x2={v.line[2]} y2={v.line[3]} />
        ))}
      </g>
      {places.map(({ name, x, y }) => (
        <text key={name} className="place" x={x} y={y + 0.8}>
          {name}
        </text>
      ))}
      {goals.map(({ name, x, y }) => (
        <text key={name} className="goal" x={x} y={y + 2.2}>
          {name}
        </text>
      ))}
      {signs.map(({ x, y, text, tone }) => (
        <Badge key={tone + text} x={x} y={y} text={text} tone={tone} />
      ))}
    </svg>
  );
}

interface Sign extends Mark {
  tone: 'ours' | 'theirs';
}

/** Half the width and half the height of something on the map. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const wide = (text: string) => 2.6 + text.length * 1.35;

function Badge({ x, y, text, tone }: Sign) {
  const w = wide(text);
  return (
    <g className={`badge ${tone}`} transform={`translate(${x} ${y})`}>
      <rect x={-w / 2} y={-2} width={w} height={4} rx={2} />
      <text y={0.95}>{text}</text>
    </g>
  );
}

/** As far as a sign may be moved from the place it stands for, in metres. */
const REACH = 6;

/**
 * Push signs that would cover each other apart, and off the names of places. A few rounds are plenty for a dozen; a sign
 * never moves far from its place, so in a crowded corner some overlap is left.
 */
function apart(signs: Sign[], written: Box[]): Sign[] {
  const out = signs.map((s) => ({ ...s }));
  for (let round = 0; round < 24; round++) {
    for (const a of out) {
      for (const b of out) {
        if (a === b) continue;
        const [dx, dy] = [b.x - a.x || 0.1, b.y - a.y || 0.1];
        const reach = (wide(a.text) + wide(b.text)) / 4 + 2.6;
        const d = Math.hypot(dx, dy);
        if (d >= reach) continue;
        const push = (reach - d) / 2 / d;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      }
    }
    out.forEach((sign, i) => {
      for (const word of written) {
        const [dx, dy] = [sign.x - word.x, sign.y - word.y];
        const [overX, overY] = [wide(sign.text) / 2 + word.w - Math.abs(dx), 2 + word.h - Math.abs(dy)];
        if (overX <= 0 || overY <= 0) continue;
        // the shorter way out, which for a word is nearly always up or down
        if (overY <= overX) sign.y += (dy < 0 ? -1 : 1) * overY;
        else sign.x += (dx < 0 ? -1 : 1) * overX;
      }
      const home = signs[i]!;
      const far = Math.hypot(sign.x - home.x, sign.y - home.y);
      if (far > REACH) {
        sign.x = home.x + ((sign.x - home.x) * REACH) / far;
        sign.y = home.y + ((sign.y - home.y) * REACH) / far;
      }
    });
  }
  return out;
}

/** Filled contours of the forecast, smoothed, only where attackers can be at that moment. */
function isobars(ground: Ground, second: number, size: number): { level: number; path: string }[] {
  const { meta } = ground;
  const w = Math.ceil(meta.width) * FINE;
  const h = Math.ceil(meta.height) * FINE;
  const sum = new Float32Array(w * h);
  const weight = new Float32Array(w * h);
  const R = 4; // blur radius in cells
  for (let i = 0; i < ground.spots; i++) {
    const known = Math.min(1, ground.knownAt(second, i) * 2);
    const p = ground.together(ground.chanceAt(second, i), size) * (known > 0.25 ? known : 0);
    const cx = ground.xs[i]! * FINE + 1;
    const cy = ground.ys[i]! * FINE + 1;
    for (let y = Math.max(0, cy - R); y <= Math.min(h - 1, cy + R); y++) {
      for (let x = Math.max(0, cx - R); x <= Math.min(w - 1, cx + R); x++) {
        const k = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 8);
        sum[y * w + x]! += p * k;
        weight[y * w + x]! += k;
      }
    }
  }
  const values = Array.from(sum, (s, i) => (weight[i]! > 1e-3 ? s / weight[i]! : 0));
  return contours()
    .size([w, h])
    .thresholds(LEVELS)(values)
    .map((shape) => ({
      level: shape.value,
      path: shape.coordinates
        .flatMap((polygon) =>
          polygon.map((ring) => `M${ring.map(([x, y]) => `${(x! / FINE).toFixed(2)} ${(y! / FINE).toFixed(2)}`).join('L')}Z`),
        )
        .join(''),
    }))
    .filter((b) => b.path);
}

/** Direction signs every ten metres. */
function chevrons(points: [number, number][]): [number, number, number][] {
  const out: [number, number, number][] = [];
  let since = 5;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    since += d;
    if (since > 10 && d > 0.1) {
      out.push([b[0], b[1], (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI]);
      since = 0;
    }
  }
  return out;
}
