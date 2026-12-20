/** metres left free around the map, because walls, names and pins stick out: at its sides, and at its far and near edge */
const SIDES = 5;
const ABOVE = 8;
const BELOW = 4;
/** no map is further across, in metres */
const REACH = 200;

/** What the camera sees of the ground one metre in front of it: half the width and half the height, in metres. */
export interface Lens {
  wide: number;
  tall: number;
}

/**
 * Where to look and from how far, so that the whole map just fits: [x, z, distance].
 *
 * `edge` are the corners of the map on the ground, x to the right and z down the plan. The camera looks down, `tilt` away from
 * the vertical, and the map is turned by `turn`.
 */
export function framed(edge: readonly (readonly [number, number])[], lens: Lens, tilt: number, turn: number) {
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  // how far to the right on the screen, and how far towards the camera
  const corners = edge.map(([x, z]) => [x * cos - z * sin, x * sin + z * cos] as const);
  /** how far away the camera has to be for each edge to be in the picture, if it looks at this point */
  const needed = (a: number, b: number) => {
    let [left, right, far, near] = [0, 0, 0, 0];
    for (const [u, v] of corners) {
      const [across, along] = [u - a, v - b];
      const closer = along * Math.sin(tilt);
      if (across < 0) left = Math.max(left, (SIDES - across) / lens.wide + closer);
      else right = Math.max(right, (SIDES + across) / lens.wide + closer);
      if (along < 0) far = Math.max(far, (ABOVE - along * Math.cos(tilt)) / lens.tall + closer);
      else near = Math.max(near, (BELOW + along * Math.cos(tilt)) / lens.tall + closer);
    }
    return { left, right, far, near };
  };
  // what is near looks larger, so the middle of the picture is not the middle of the map: look for it
  const middle = (tooFar: (at: number) => boolean) => {
    let [low, high] = [-REACH, REACH];
    while (high - low > 0.1) {
      const at = (low + high) / 2;
      if (tooFar(at)) high = at;
      else low = at;
    }
    return low;
  };
  const b = middle((at) => needed(0, at).far > needed(0, at).near);
  const a = middle((at) => needed(at, b).left > needed(at, b).right);
  return [a * cos + b * sin, b * cos - a * sin, Math.max(...Object.values(needed(a, b)))] as const;
}
