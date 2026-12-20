import type { Ground } from '../engine/ground';

/** The planner thinks in square metres; people walk in curves. Positions in metres, one per half second. */
export function smoothed(ground: Ground, path: ArrayLike<number>): [number, number][] {
  let points = Array.from(path, (s) => [ground.xs[s]! + 0.5, ground.ys[s]! + 0.5] as [number, number]);
  for (let pass = 0; pass < 3; pass++) {
    points = points.map((p, i) => {
      if (i === 0 || i === points.length - 1) return p;
      const [a, b] = [points[i - 1]!, points[i + 1]!];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  return points;
}
