/** Recorded walks to draw as streaks: [round, player, second, xy] in metres, 255 = gone. */
export interface Walks {
  data: Uint8Array;
  rounds: number;
  players: number;
  /** players of a round to draw, e.g. [5, 10) for the defence */
  from: number;
  to: number;
  side: 'ours' | 'theirs';
  /** only these rounds */
  only?: number[];
}

/** One recorded round, all ten players. */
export interface Replay {
  data: Uint8Array;
  round: number;
}

/** Recorded position at a fractional second, null when the player is gone. `base` is where the player's walk starts. */
export function position(data: Uint8Array, base: number, second: number): [number, number] | null {
  if (second < 0) return null;
  const s = Math.min(Math.floor(second), 99);
  const i = base + s * 2;
  if (data[i] === 255) return null;
  const x = data[i]! + 0.5;
  const y = data[i + 1]! + 0.5;
  if (s === 99 || data[i + 2] === 255) return [x, y];
  const f = second - s;
  return [x + (data[i + 2]! + 0.5 - x) * f, y + (data[i + 3]! + 0.5 - y) * f];
}

/** Where a player was seen last, for the cross that marks a death. */
export function lastSeen(data: Uint8Array, base: number): [number, number] | null {
  for (let s = 99; s >= 0; s--) if (data[base + s * 2] !== 255) return position(data, base, s);
  return null;
}
