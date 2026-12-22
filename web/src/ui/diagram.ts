import type { Ground } from '../engine/ground';

/** Small maps are turned like the big one, attackers at the bottom. */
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
