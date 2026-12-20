import type { Container } from '../data/container';
import type { MapMeta } from '../data/types';

/** Map geometry and forecasts. Positions are metres from the map's corner; a "spot" is one square metre of floor. */
export class Ground {
  readonly meta: MapMeta;
  readonly spots: number;
  readonly xs: Uint8Array;
  readonly ys: Uint8Array;
  readonly zone: Uint8Array;
  /** spot numbers on a padded grid, -1 without floor */
  readonly ids: Int32Array;
  readonly stride: number;
  readonly rows: number;
  /** half-metre grids */
  readonly cols2: number;
  readonly rows2: number;
  readonly floor: Uint8Array;
  readonly tall: Uint8Array;
  readonly opacity: Float32Array;
  private readonly siteWalk: Uint8Array;
  private readonly goal: Uint8Array;
  /** walking distance from where attackers stand when the barrier drops, in metres */
  readonly fromSpawn: Uint8Array;
  /** 1 where a defender can put something before the barrier drops */
  readonly reach: Uint8Array;
  private readonly chance: Uint8Array;
  private readonly seen: Uint8Array;
  private readonly risk: Uint8Array;
  private readonly cover: Uint8Array;
  /** rounds of everyone up to the first fight: [round, player, second, xy], 255 = gone */
  readonly attackers: Uint8Array;
  readonly defenders: Uint8Array;
  readonly attacks: number;
  readonly defences: number;

  constructor({ meta, arrays }: Container<MapMeta>) {
    const bytes = (name: string) => arrays[name]!.data as Uint8Array;
    this.meta = meta;
    this.xs = bytes('xs');
    this.ys = bytes('ys');
    this.zone = bytes('zone');
    this.spots = this.xs.length;
    this.siteWalk = bytes('site');
    this.goal = bytes('goal');
    this.fromSpawn = bytes('start');
    this.reach = bytes('reach');
    this.chance = bytes('chance');
    this.seen = bytes('seen');
    this.risk = bytes('risk');
    this.cover = bytes('operator');
    this.floor = bytes('floor');
    this.tall = bytes('height');
    [this.rows2, this.cols2] = arrays.floor!.shape as [number, number];
    this.opacity = Float32Array.from(bytes('opacity'), (v) => (v / 255) * meta.opacityScale);
    this.attackers = bytes('attackers');
    this.defenders = bytes('defenders');
    this.attacks = arrays.attackers!.shape[0]!;
    this.defences = arrays.defenders!.shape[0]!;
    this.stride = 258;
    this.rows = 258;
    this.ids = new Int32Array(this.stride * this.rows).fill(-1);
    for (let i = 0; i < this.spots; i++) this.ids[this.cell(this.xs[i]!, this.ys[i]!)] = i;
  }

  private cell(x: number, y: number): number {
    return (y + 1) * this.stride + x + 1;
  }

  /** Spot at a position, or the closest one within `reach` metres; -1 if there is none. */
  spotAt(x: number, y: number, reach = 3): number {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let best = -1;
    let nearest = Infinity;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const u = cx + dx;
        const v = cy + dy;
        if (u < 0 || v < 0 || u > 255 || v > 255) continue;
        const id = this.ids[this.cell(u, v)]!;
        const d = (u + 0.5 - x) ** 2 + (v + 0.5 - y) ** 2;
        if (id >= 0 && d < nearest) [best, nearest] = [id, d];
      }
    }
    return best;
  }

  neighbour(spot: number, dx: number, dy: number): number {
    return this.ids[this.cell(this.xs[spot]! + dx, this.ys[spot]! + dy)]!;
  }

  zoneName(spot: number): string {
    return this.meta.zones[this.zone[spot]!]!;
  }

  /** Height of the floor in metres above the lowest point. */
  heightAt(x: number, y: number): number {
    const c = Math.min(this.cols2 - 1, Math.max(0, Math.floor(x * 2)));
    const r = Math.min(this.rows2 - 1, Math.max(0, Math.floor(y * 2)));
    return (this.tall[r * this.cols2 + c]! / 255) * this.meta.tall;
  }

  /** Walking distance from a spot to a site, in metres. */
  toSite(site: number, spot: number): number {
    return this.siteWalk[site * this.spots + spot]!;
  }

  /** Where the spike gets planted. */
  onSite(site: number, spot: number): boolean {
    return this.goal[site * this.spots + spot] === 1;
  }

  /**
   * Forecasts speak for an attacker in usual company. This is the same forecast for a group of one to five; 0 leaves it
   * as it is. `steps` says what it covers: ten half seconds on the spot, or a single one (contact.together in the pipeline).
   */
  together(p: number, size: number, steps: 1 | 10 = 10): number {
    if (!size) return p;
    const [b, a] = this.meta.company[steps][size - 1]!;
    return -Math.expm1(-b * (-Math.log1p(-p)) ** a);
  }

  /** What so many people would meet on the ways teams really take to a site when they arrive at that time; null if hardly
   * anybody does. */
  usually(site: number, second: number, size: number): number | null {
    const near = this.meta.sites[site]!.usual.filter((u) => Math.abs(u.second - second) <= 2.5);
    if (!near.length) return null;
    const { chance } = near.reduce((a, b) => (Math.abs(b.second - second) < Math.abs(a.second - second) ? b : a));
    return chance[size - 1]!;
  }

  /** Chance that the round's first fight finds an attacker within five seconds of standing here at this time. */
  chanceAt(second: number, spot: number): number {
    const t = Math.min(Math.max(second / 2, 0), this.chance.length / this.spots - 1);
    const a = Math.floor(t);
    const b = Math.min(a + 1, this.chance.length / this.spots - 1);
    const p = this.chance[a * this.spots + spot]! * (1 - t + a) + this.chance[b * this.spots + spot]! * (t - a);
    return p / 255;
  }

  /** Forecasts of one time step of two seconds and how well each place is known then, both as bytes. */
  slice(step: number): { chance: Uint8Array; seen: Uint8Array } {
    const from = Math.min(step, this.chance.length / this.spots - 1) * this.spots;
    return { chance: this.chance.subarray(from, from + this.spots), seen: this.seen.subarray(from, from + this.spots) };
  }

  /** How well a place is known at a moment, 0-1. Below a tenth there is no forecast to speak of. */
  knownAt(second: number, spot: number): number {
    return this.slice(Math.round(Math.max(0, second) / 2)).seen[spot]! / 255;
  }

  /** Chance that the first fight finds an attacker within the next half second, by second and spot, turned into something
   * else by `as`. */
  riskTable(as: (p: number) => number): Float32Array {
    const [lo, span] = this.meta.riskScale;
    const scale = Float32Array.from({ length: 256 }, (_, v) => as(10 ** (lo + (span * v) / 255)));
    const risk = new Float32Array(this.risk.length);
    for (let i = 0; i < this.risk.length; i++) risk[i] = scale[this.risk[i]!]!;
    return risk;
  }

  /** Quarter turns that put the attackers' spawn at the bottom, as on the in-game map. */
  get turns(): number {
    const { spawn, sites } = this.meta;
    const mean = (all: ArrayLike<number>) => spawn.reduce((sum, i) => sum + all[i]!, 0) / spawn.length;
    const dx = sites.reduce((sum, q) => sum + q.x, 0) / sites.length - mean(this.xs);
    const dy = sites.reduce((sum, q) => sum + q.y, 0) / sites.length - mean(this.ys);
    return (Math.round(Math.atan2(-dx, -dy) / (Math.PI / 2)) + 4) % 4;
  }

  get seconds(): number {
    return this.risk.length / this.spots;
  }

  /** Share of Operator rounds in which the holder has a clear line to each spot, as bytes (5-12 s, 12-25 s, 25-45 s). */
  operatorLines(second: number): Uint8Array {
    const window = second < 12 ? 0 : second < 25 ? 1 : 2;
    return this.cover.subarray(window * this.spots, (window + 1) * this.spots);
  }

  /** Chance that nothing solid stands between two points (metres). Same ray march as pipeline/headwind/terrain.py. */
  sight(ax: number, ay: number, bx: number, by: number): number {
    const x0 = ax * 2;
    const y0 = ay * 2;
    const dx = bx * 2 - x0;
    const dy = by * 2 - y0;
    const d = Math.hypot(dx, dy);
    const n = Math.floor(d * 1.5) + 1;
    let total = 0;
    for (let i = 0; i <= n; i++) {
      const c = Math.floor(x0 + (dx * i) / n);
      const r = Math.floor(y0 + (dy * i) / n);
      if (c < 0 || r < 0 || c >= this.cols2 || r >= this.rows2) continue;
      total += (this.opacity[r * this.cols2 + c]! * d) / n;
      if (total > 5) return 0;
    }
    return Math.exp(-total);
  }
}
