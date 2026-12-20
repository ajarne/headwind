import { useEffect, useRef } from 'react';
import { loadGround } from '../data/load';
import { useLoaded } from '../state/useLoaded';
import { mapName } from './format';

/** The walls as the pipeline found them: the darker, the fewer bullets ever got through. */
export function Scan({ map }: { map: string }) {
  const ground = useLoaded(map, loadGround).value;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ground || !canvas.current) return;
    const { cols2: w, rows2: h, opacity, floor } = ground;
    Object.assign(canvas.current, { width: w, height: h });
    const c = canvas.current.getContext('2d')!;
    const image = c.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      // cells no bullet and no pair of opponents ever crossed keep the starting value: leave them blank
      const untouched = !floor[i] && Math.abs(opacity[i]! - 0.35) < 0.02;
      const dark = untouched ? 0 : Math.min(1, opacity[i]! / 1.1);
      image.data.set([18, 38, 58, Math.round(255 * Math.max(dark, floor[i] ? 0.05 : 0))], i * 4);
    }
    c.putImageData(image, 0, 0);
  }, [ground]);
  return (
    <figure className="scan">
      <canvas ref={canvas} role="img" aria-label={`Walls of ${mapName(map)} inferred from gunfights`} />
      <figcaption className="quiet">
        {mapName(map)}, as scanned. The darker a spot, the fewer bullets ever got through.
      </figcaption>
    </figure>
  );
}
