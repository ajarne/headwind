import { PerspectiveCamera, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { framed } from '../../src/scene/framing';

/** An L, so that the middle of its box is not the middle of the map. */
const edge = [
  [-70, -60],
  [40, -60],
  [40, 10],
  [80, 10],
  [80, 55],
  [-70, 55],
] as const;
const FOV = 26;

/** Where the corners are on the screen, -1 to 1 from edge to edge. */
function seen(aspect: number, tilt: number, turn: number) {
  const tall = Math.tan((FOV * Math.PI) / 360);
  const [x, z, far] = framed(edge, { tall, wide: tall * aspect }, tilt, turn);
  const camera = new PerspectiveCamera(FOV, aspect, 1, 2000);
  camera.position.set(x + Math.sin(turn) * Math.sin(tilt) * far, Math.cos(tilt) * far, z + Math.cos(turn) * Math.sin(tilt) * far);
  camera.lookAt(x, 0, z);
  camera.updateMatrixWorld();
  const at = edge.map(([u, v]) => new Vector3(u, 0, v).project(camera));
  const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
  return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
}

test.each([0.7, 1, 1.6, 2.4])('a map fills a window of shape %d without sticking out, from every side', (aspect) => {
  for (const turn of [0, 1, 2, 3].map((q) => (q * Math.PI) / 2))
    for (const tilt of [0.001, 0.42, 0.62]) {
      const { left, right, bottom, top } = seen(aspect, tilt, turn);
      expect(Math.max(-left, right, -bottom, top)).toBeLessThan(1);
      // and it uses the room there is: one of the directions is nearly full
      expect(Math.max(right - left, top - bottom)).toBeGreaterThan(1.7);
      expect(Math.abs(left + right)).toBeLessThan(0.1);
    }
});
