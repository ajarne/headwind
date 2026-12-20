import type { Setup } from '../data/types';
import { WALL } from '../engine/hazards';

/** Where something thrown or shot goes: from, to, and whether it stays there as a wall. Metres. */
export interface Shot {
  line: [number, number, number, number];
  wall: boolean;
  /** 0-1 */
  strength: number;
}

const ARROW = 7; // metres: a direction, not a landing spot, which nobody recorded
/** A ray parallel to an edge cannot run into it. */
const roomOn = (start: number, direction: number, size: number) =>
  direction > 0 ? (size - start) / direction : direction < 0 ? -start / direction : Infinity;

/** Direction of everything that is launched, cut off at the edge of the map. */
export function shots(setups: (Pick<Setup, 'kind' | 'x' | 'y' | 'aim'> & { chance: number })[], w: number, h: number): Shot[] {
  return setups.flatMap(({ kind, x, y, aim, chance }) => {
    if (!aim || (!aim[0] && !aim[1])) return [];
    const wall = kind === 'wall';
    const room = [roomOn(x, aim[0], w), roomOn(y, aim[1], h)];
    const length = Math.max(0, Math.min(wall ? WALL : ARROW, ...room));
    return [{ line: [x, y, x + aim[0] * length, y + aim[1] * length], wall, strength: 0.35 + 0.65 * chance }];
  });
}
