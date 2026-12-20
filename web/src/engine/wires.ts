/** Would a tripwire have noticed them? Works on recorded walks: [round, player, second, xy] in metres, 255 = gone. */

export type Wire = [number, number, number, number];

function side(ax: number, ay: number, bx: number, by: number, x: number, y: number): number {
  return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
}

export function segmentsCross(a: Wire, b: Wire): boolean {
  // Collinear segments have zero signed area on both sides, even metres apart.
  if (
    Math.max(a[0], a[2]) < Math.min(b[0], b[2]) ||
    Math.min(a[0], a[2]) > Math.max(b[0], b[2]) ||
    Math.max(a[1], a[3]) < Math.min(b[1], b[3]) ||
    Math.min(a[1], a[3]) > Math.max(b[1], b[3])
  )
    return false;
  return (
    side(a[0], a[1], a[2], a[3], b[0], b[1]) * side(a[0], a[1], a[2], a[3], b[2], b[3]) <= 0 &&
    side(b[0], b[1], b[2], b[3], a[0], a[1]) * side(b[0], b[1], b[2], b[3], a[2], a[3]) <= 0
  );
}

/** Metres behind the wire at which somebody has crossed it for sure, as walks are kept in whole metres. */
const CLEAR = 0.75;

/**
 * First second in which one of the players crosses the wire, per round (-1 = never). Somebody who waits next to it may
 * seem to hop over it, so a crossing counts once the player gets clear of the wire on the other side. `players` is the number
 * of players stored per round, of which the first five attack. `until` caps the time looked at, per round.
 */
export function firstCrossing(
  walks: Uint8Array,
  rounds: number,
  players: number,
  wire: Wire,
  until?: ArrayLike<number>,
): Int16Array {
  const out = new Int16Array(rounds).fill(-1);
  const length = Math.hypot(wire[2] - wire[0], wire[3] - wire[1]);
  if (!length) return out;
  for (let r = 0; r < rounds; r++) {
    const end = Math.min(99, until ? until[r]! : 99);
    for (let p = 0; p < 5; p++) {
      const base = (r * players + p) * 200;
      let crossed = -1;
      let behind = 0;
      for (let s = 1; s <= end; s++) {
        // An earlier tentative crossing still needs to clear the line. A teammate's
        // confirmed crossing is not a reason to count this player's near miss.
        if (crossed < 0 && out[r]! >= 0 && s >= out[r]!) break;
        const i = base + s * 2;
        if (walks[i] === 255 || walks[i - 2] === 255) continue;
        const step: Wire = [walks[i - 2]! + 0.5, walks[i - 1]! + 0.5, walks[i]! + 0.5, walks[i + 1]! + 0.5];
        const off = side(...wire, step[2], step[3]) / length;
        if ((step[0] !== step[2] || step[1] !== step[3]) && segmentsCross(wire, step)) {
          const way = Math.sign(off - side(...wire, step[0], step[1]) / length);
          if (!way) continue; // movement along the line is not a crossing
          if (crossed < 0) [crossed, behind] = [s, way];
          else if (way !== behind) crossed = -1;
        }
        if (crossed >= 0 && Math.abs(off) >= CLEAR) {
          if (Math.sign(off) === behind) out[r] = crossed;
          crossed = -1;
        }
      }
      if (crossed >= 0) out[r] = crossed; // the fight began on the way across
    }
  }
  return out;
}

/** Shortest wall-to-wall line through a point, at most 15 m; null in the open or on a wall. `open` tells floor from wall. */
export function spanWire(x: number, y: number, open: (x: number, y: number) => boolean, longest = 15): Wire | null {
  if (!open(x, y)) return null;
  let best: Wire | null = null;
  let shortest = Infinity;
  const reach = (dx: number, dy: number) => {
    let k = 0;
    while (k <= longest && open(x + dx * k, y + dy * k)) k += 0.25;
    return k;
  };
  for (let a = 0; a < 24; a++) {
    const dx = Math.cos((Math.PI * a) / 24);
    const dy = Math.sin((Math.PI * a) / 24);
    const ahead = reach(dx, dy);
    const behind = reach(-dx, -dy);
    if (ahead + behind <= longest && ahead + behind < shortest) {
      shortest = ahead + behind;
      best = [x - dx * behind, y - dy * behind, x + dx * ahead, y + dy * ahead];
    }
  }
  return best;
}

/** Move one end of a wire, but not through a wall: it stops where the floor ends on the way from the other end. */
export function stretch(
  from: [number, number],
  to: [number, number],
  open: (x: number, y: number) => boolean,
  longest = 15,
): [number, number] {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (length < 0.5) return to;
  const [dx, dy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  let k = 0.5; // the fixed end sits in a wall itself
  while (k + 0.25 <= Math.min(length, longest) && open(from[0] + dx * (k + 0.25), from[1] + dy * (k + 0.25))) k += 0.25;
  return [from[0] + dx * k, from[1] + dy * k];
}

/**
 * A team's own catch rate says next to nothing beyond the map's, so it is mixed with this many rounds of everybody
 * else (pipeline/headwind/record.py, wire_record).
 */
const TEAM_WEIGHT = 160;

/** What to expect from a line next match: caught `hits` of `rounds` attacks of this team, `normal` share of everyone's. */
export const expectCaught = (hits: number, rounds: number, normal: number) =>
  (hits + normal * TEAM_WEIGHT) / (rounds + TEAM_WEIGHT);
