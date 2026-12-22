import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import * as THREE from 'three';
import type { Ground } from '../engine/ground';
import type { Wire } from '../engine/wires';
import type { Shot } from '../scene/lines';
import { MapScene } from '../scene/MapScene';
import type { Field } from '../scene/storm';
import type { Mark, Replay, Walks } from '../scene/walks';

/** Something written on the map. When two overlap, the one with the lower rank stays. */
export interface Pin {
  id: string;
  x: number;
  y: number;
  /** where it is at a moment of the round, for things that move or come and go; null while it is not there */
  at?: (second: number) => [number, number] | null;
  lift?: number;
  rank: number;
  /** `fixed` is never hidden and never moves. `flag` stands beside its spot, tied to it by a line. */
  hold?: 'fixed' | 'flag';
  node: ReactNode;
}

export interface MapHandle {
  scene: MapScene | null;
}

interface Props {
  ground: Ground;
  relief: string;
  second: number;
  /** 0-1, how strongly the forecast is painted */
  storm: number;
  /** what is painted, and for how many attackers together */
  field: Field;
  size: number;
  walks: Walks[];
  /** everything they used, one dot each */
  marks?: Mark[];
  shots?: Shot[];
  route?: Int32Array | null;
  wire?: Wire | null;
  stations?: Wire[];
  replay: Replay | null;
  pins: Pin[];
  /** CSS pixels covered by other things, so that the map sits in the middle of what is left */
  inset: { left: number; top: number; bottom: number };
  onPoint?: (at: { x: number; y: number; px: number; py: number } | null) => void;
  onTap?: (at: { x: number; y: number }) => void;
  label: string;
  /** shown instead where there is no WebGL */
  fallback?: ReactNode;
  handle?: Ref<MapHandle>;
  children?: ReactNode;
}

type Rect = [left: number, top: number, right: number, bottom: number];

/** Where a flag may stand, in multiples of its own size. The first free place wins. */
const BESIDE = [
  [0, -1.05],
  [0.85, -0.85],
  [-0.85, -0.85],
  [1.1, 0],
  [-1.1, 0],
  [0, 1.05],
  [0.85, 0.85],
  [-0.85, 0.85],
  [0, -2.1],
  [1.2, -1.75],
  [-1.2, -1.75],
  [2.15, -0.5],
  [-2.15, -0.5],
  [2.1, 0.8],
  [-2.1, 0.8],
  [0, 2.1],
  [1.2, 1.8],
  [-1.2, 1.8],
] as const;

const loader = new THREE.TextureLoader();
const NONE: never[] = []; // the same list every time, or effects would run after every render

/** The plaster model on a canvas, with HTML on top for everything that is text. */
export function MapView(props: Props) {
  const {
    ground,
    relief,
    second,
    storm,
    field,
    size,
    walks,
    marks = NONE,
    shots = NONE,
    route = null,
    wire = null,
    stations = NONE,
    replay,
    pins,
    inset,
    onPoint,
    onTap,
    label,
    fallback,
    handle,
    children,
  } = props;
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<MapScene | null>(null);
  const [failed, setFailed] = useState(false);
  useImperativeHandle(handle, () => ({ scene }), [scene]);

  useEffect(() => {
    // a fresh canvas per map: a lost or disposed WebGL context cannot be reused
    const canvas = document.createElement('canvas');
    canvas.className = 'map-canvas';
    canvas.tabIndex = -1;
    box.current!.prepend(canvas);
    let made: MapScene | null = null;
    let gone = false;
    loader.loadAsync(relief).then(
      (texture) => {
        if (gone) return texture.dispose();
        try {
          made = new MapScene(canvas, ground, texture);
          setScene(made);
        } catch {
          setFailed(true); // no WebGL
        }
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      setScene(null);
      made?.dispose();
      canvas.remove();
    };
  }, [ground, relief]);

  useEffect(() => {
    const room = box.current;
    if (!scene || !room) return;
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = room;
      if (w && h) scene.resize(w, h, devicePixelRatio, inset);
    };
    const watch = new ResizeObserver(fit);
    watch.observe(room);
    fit();
    return () => watch.disconnect();
  }, [scene, inset.left, inset.top, inset.bottom]); // eslint-disable-line react-hooks/exhaustive-deps

  // the model moves to the middle of the free part when a side panel comes or goes
  const held = useRef(inset.left);
  useEffect(() => {
    if (held.current === inset.left) return;
    held.current = inset.left;
    scene?.reset();
  }, [scene, inset.left]);

  const now = useRef(second);
  useEffect(() => {
    now.current = second;
    scene?.setSecond(second);
  }, [scene, second]);
  useEffect(() => scene?.setStorm(storm, field, size), [scene, storm, field, size]);
  useEffect(() => scene?.setShots(shots), [scene, shots]);
  useEffect(() => scene?.setWalks(walks), [scene, walks]);
  useEffect(() => scene?.setMarks(marks), [scene, marks]);
  useEffect(() => scene?.setRoute(route), [scene, route]);
  useEffect(() => scene?.setWire(wire, stations), [scene, wire, stations]);
  useEffect(() => scene?.setReplay(replay), [scene, replay]);

  // keep the HTML glued to the model, hiding what would overlap; a layout effect, so that no frame sees new pins with old
  // places
  useLayoutEffect(() => {
    if (!scene) return;
    const order = pins.map((p, i) => ({ p, i })).sort((a, b) => a.p.rank - b.p.rank);
    const place = () => {
      const nodes = layer.current?.children;
      if (!nodes || !box.current) return;
      const { clientWidth, clientHeight } = box.current;
      const taken: Rect[] = [];
      for (const { p, i } of order) {
        const node = nodes[i] as HTMLElement | undefined;
        if (!node) continue;
        const where = p.at ? p.at(now.current) : ([p.x, p.y] as const);
        const at = where && scene.project(...where, p.lift ?? 0.5);
        const [w, h] = [node.offsetWidth, node.offsetHeight];
        const rect = (dx: number, dy: number): Rect => {
          const [x, y] = [at!.x + dx * w, at!.y + dy * h];
          return [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        };
        const free = (r: Rect) => !taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
        let spot: Rect | undefined;
        if (at?.shown) {
          const places = p.hold === 'flag' ? BESIDE.map(([dx, dy]) => rect(dx, dy)) : [rect(0, 0)];
          const whole = places.filter((r) => r[0] >= inset.left && r[1] >= 0 && r[2] <= clientWidth && r[3] <= clientHeight);
          spot = whole.find(free) ?? places.find(free) ?? (p.hold ? places[0] : undefined);
        }
        node.style.visibility = spot ? '' : 'hidden';
        if (!at || !spot) continue;
        node.style.transform = `translate(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px)`;
        taken.push(spot);
        if (p.hold === 'flag') tie(node.firstElementChild!, w / 2, h / 2, at.x - spot[0], at.y - spot[1]);
      }
    };
    place();
    return scene.follow(place);
  }, [scene, pins, inset.left]);

  const press = useRef<[number, number] | null>(null);
  const local = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  return (
    <div
      ref={box}
      className="map"
      onPointerMove={(e) => {
        if (!scene || !onPoint || e.pointerType === 'touch') return;
        const [px, py] = local(e);
        const at = e.buttons || (e.target as Element).closest('.pin') ? null : scene.pick(px, py);
        onPoint(at && { x: at[0], y: at[1], px, py });
      }}
      onPointerLeave={() => onPoint?.(null)}
      onPointerDown={(e) => (press.current = [e.clientX, e.clientY])}
      onPointerUp={(e) => {
        const from = press.current;
        if (!scene || !onTap || !from || (e.target as Element).tagName !== 'CANVAS') return;
        if (Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 5) return; // that was a drag
        const at = scene.pick(...local(e));
        if (at) onTap({ x: at[0], y: at[1] });
      }}
      role="group"
      aria-label={label}
    >
      {failed ? (
        <div className="map-failed">
          {fallback}
          <p className="quiet">This browser does not offer WebGL, so the map is a drawing. All numbers are the same.</p>
        </div>
      ) : (
        <div ref={layer} className="pins">
          {pins.map((p) => (
            <div key={p.id} className="pin">
              {p.hold === 'flag' && (
                <svg className="leader" aria-hidden="true">
                  <line />
                  <circle r="3" />
                </svg>
              )}
              {p.node}
            </div>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

/** Draw the line from a flag to its spot. Everything relative to the flag's corner. */
function tie(leader: Element, x1: number, y1: number, x2: number, y2: number): void {
  const [line, dot] = leader.children;
  for (const [name, value] of Object.entries({ x1, y1, x2, y2 })) line!.setAttribute(name, value.toFixed(1));
  dot!.setAttribute('cx', x2.toFixed(1));
  dot!.setAttribute('cy', y2.toFixed(1));
}
