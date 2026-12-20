import type { Ground } from './ground';

/** Metres covered in half a second at a rifle run (5.4 m/s). Standing still is allowed, too. */
export const REACH = 2.7;
const FANOUT = 40;
/** Price of a metre walked: ten metres of detour have to save one point of contact risk. */
const EFFORT = 1e-3;

/** Extra price on parts of the map and the clock: chance, per half second, of something you want to avoid. */
export interface Hazard {
  spots: ArrayLike<number>;
  /** seconds */
  from: number;
  to: number;
  chance: number;
}

export interface Walk {
  /** one spot per half second, starting when the barrier drops */
  path: Int32Array;
  /** seconds */
  arrive: number;
  /** chance that the first fight of the round finds you on the way, if it does not start elsewhere */
  chance: number;
  /** the same, or running into one of the things to avoid */
  trouble: number;
}

/**
 * Cheapest walk through place and time.
 *
 * A state is (spot, half second) and a step goes to any spot within 2.7 m on foot, as long as it leads closer to the
 * site or further from the spawn: nobody is sent back where they came from. Its price is -log(1 - risk) there and then,
 * so prices add up where chances multiply. One sweep forward in time yields the best walk for every arrival time at
 * once. Mirrors pipeline/headwind/routes.py, which scores these walks on matches the forecast has not seen.
 */
export class Planner {
  private readonly next: Uint16Array;
  private readonly effort: Float32Array;
  private readonly count: Uint8Array;
  /** price of every spot and second, per group size */
  private readonly prices = new Map<number, Float32Array>();

  constructor(private readonly ground: Ground) {
    const n = ground.spots;
    // One spot per pair of byte coordinates. Every valid index fits in 16 bits.
    if (n > 65536) throw new RangeError('Map exceeds the coordinate grid.');
    this.next = new Uint16Array(n * FANOUT);
    this.effort = new Float32Array(n * FANOUT);
    this.count = new Uint8Array(n);
    this.connect();
  }

  private price(size: number): Float32Array {
    let price = this.prices.get(size);
    if (!price) {
      price = this.ground.riskTable((p) => -Math.log1p(-this.ground.together(p, size, 1)));
      this.prices.set(size, price);
    }
    return price;
  }

  private connect(): void {
    const { ground } = this;
    const dist = new Float32Array(ground.spots).fill(Infinity);
    for (let s = 0; s < ground.spots; s++) {
      // few enough spots in reach that repeated relaxation beats a heap
      const found = [s];
      dist[s] = 0;
      for (let k = 0; k < found.length; k++) {
        const u = found[k]!;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const v = ground.neighbour(u, dx, dy);
            if (v < 0 || v === u) continue;
            if (dx && dy && (ground.neighbour(u, dx, 0) < 0 || ground.neighbour(u, 0, dy) < 0)) continue;
            const d = dist[u]! + (dx && dy ? 1.4142 : 1);
            if (d > REACH || d >= dist[v]!) continue;
            dist[v] = d;
            found.push(v);
          }
        }
      }
      let c = 0;
      for (const v of found) {
        if (dist[v] === Infinity) continue;
        if (c < FANOUT) {
          this.next[s * FANOUT + c] = v;
          this.effort[s * FANOUT + c++] = EFFORT * dist[v]!;
        }
        dist[v] = Infinity;
      }
      this.count[s] = c;
    }
  }

  // Filter legal steps once per site. Source order is also the tie order.
  private readonly graphs = new Map<number, { offset: Int32Array; link: Uint16Array; fee: Float32Array }>();

  private graph(site: number) {
    const cached = this.graphs.get(site);
    if (cached) return cached;
    const { ground, next, effort, count } = this;
    const { spots: n, fromSpawn } = ground;
    const offset = new Int32Array(n + 1);
    const link = new Uint16Array(count.reduce((sum, c) => sum + c, 0));
    const fee = new Float32Array(link.length);
    let end = 0;
    for (let i = 0; i < n; i++) {
      const row = i * FANOUT;
      for (let k = row; k < row + count[i]!; k++) {
        const j = next[k]!;
        if (ground.toSite(site, j) > ground.toSite(site, i) && fromSpawn[j]! < fromSpawn[i]!) continue;
        const id = end++;
        link[id] = j;
        fee[id] = effort[k]!;
      }
      offset[i + 1] = end;
    }
    const graph = { offset, link, fee };
    this.graphs.set(site, graph);
    return graph;
  }
  /** Best walk for a group of that size per arrival time (half seconds). Size 0 is usual company. */
  plan(site: number, until: number, size = 0, hazards: Hazard[] = []): Walk[] {
    const { ground } = this;
    const { offset, link, fee } = this.graph(site);
    const price = this.price(size);
    const n = ground.spots;
    const steps = Math.min(Math.round(until * 2), ground.seconds * 2 - 1);
    const extra = this.surcharge(hazards);
    let cost = new Float32Array(n).fill(Infinity);
    for (const s of ground.meta.spawn) cost[s] = 0;
    let spare = new Float32Array(n);
    // Only entries on a finite path are traced back, so no sentinel is required.
    const back = new Uint16Array((steps + 1) * n);
    const goal: number[] = [];
    for (let i = 0; i < n; i++) if (ground.onSite(site, i)) goal.push(i);
    const charge = new Float64Array(n);
    const ends: { spot: number; step: number; cost: number }[] = [];
    for (let t = 0; t < steps; t++) {
      const second = (t + 1) >> 1;
      const row = second * n;
      const fresh = spare.fill(Infinity);
      const from = (t + 1) * n;

      // Two half-steps share a row of risk. Add the field and the hazard once per
      // destination, in double precision, before the original Float32 cost comparison.
      if (t === 0 || t % 2 === 1) for (let j = 0; j < n; j++) charge[j] = price[row + j]! + (extra ? extra[row + j]! : 0);
      for (let i = 0; i < n; i++) {
        const c = cost[i]!;
        if (c === Infinity) continue;
        const end = offset[i + 1]!;
        for (let k = offset[i]!; k < end; k++) {
          const j = link[k]!;
          const p = charge[j]!;
          const total = c + p + fee[k]!;
          if (total < fresh[j]!) {
            fresh[j] = total;
            back[from + j] = i;
          }
        }
      }
      spare = cost;
      cost = fresh;
      let best = -1;
      for (const g of goal) if (cost[g]! < (best < 0 ? Infinity : cost[best]!)) best = g;
      if (best >= 0) ends.push({ spot: best, step: t + 1, cost: cost[best]! });
    }
    return ends.map(({ spot, step }) => {
      const path = new Int32Array(step + 1);
      path[step] = spot;
      for (let t = step; t > 0; t--) path[t - 1] = back[t * n + path[t]!]!;
      const chance = this.chance(path, size);
      let clear = 1 - chance;
      if (extra) for (let t = 1; t <= step; t++) clear *= Math.exp(-extra[(t >> 1) * n + path[t]!]!);
      return { path, arrive: step / 2, chance, trouble: 1 - clear };
    });
  }

  private surcharge(hazards: Hazard[]): Float32Array | null {
    if (!hazards.length) return null;
    const { spots: n, seconds } = this.ground;
    const extra = new Float32Array(n * seconds);
    for (const h of hazards) {
      const price = -Math.log1p(-Math.min(h.chance, 0.9));
      for (let s = Math.max(0, Math.floor(h.from)); s < Math.min(seconds, h.to); s++) {
        for (let k = 0; k < h.spots.length; k++) extra[s * n + h.spots[k]!]! += price;
      }
    }
    return extra;
  }

  /** Chance that the first fight finds you somewhere along a walk, if it does not start elsewhere. */
  chance(path: ArrayLike<number>, size = 0): number {
    const n = this.ground.spots;
    const price = this.price(size);
    let total = 0;
    for (let t = 1; t < path.length; t++) total += price[(t >> 1) * n + path[t]!]!;
    return -Math.expm1(-total);
  }
}

/** The walk that arrives at a given second, or the closest there is. */
export const arriving = (walks: Walk[], second: number): Walk | undefined =>
  walks.length ? walks.reduce((best, w) => (Math.abs(w.arrive - second) < Math.abs(best.arrive - second) ? w : best)) : undefined;
