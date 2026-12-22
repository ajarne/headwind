import * as THREE from 'three';
import type { Ground } from '../engine/ground';
import { heatRgb, ISOBAR, OPERATOR_SCALE, RAIN, stormRgb } from './palette';

/** What the colours stand for: contact within five seconds, how often an Operator looks at a place, or in what share of
 * rounds something of theirs is near, one byte per spot. */
export type Field = 'contact' | 'operator' | Uint8Array;

/** Steps of the lines on a heat map. */
const HEAT_STEP = 0.1;

interface Values {
  chance: ArrayLike<number>;
  seen: ArrayLike<number> | null;
  /** what a byte of `chance` is painted as */
  scale: Uint8Array;
}

/**
 * Values for one time step as a texture, one texel per square metre: red is the chance, green how well the place is
 * known. Values bleed outwards so that walls do not darken the edges.
 */
function paint(ground: Ground, { chance, seen, scale }: Values, into: Uint8Array): void {
  const w = Math.ceil(ground.meta.width);
  const h = Math.ceil(ground.meta.height);
  const known = new Uint8Array(w * h);
  into.fill(0);
  for (let i = 0; i < ground.spots; i++) {
    const c = ground.ys[i]! * w + ground.xs[i]!;
    into[c * 2] = scale[chance[i]!]!;
    into[c * 2 + 1] = seen ? seen[i]! : 255;
    known[c] = 1;
  }
  for (let pass = 0; pass < 3; pass++) {
    const before = known.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = y * w + x;
        if (before[c]) continue;
        let p = 0;
        let s = 0;
        let n = 0;
        for (let v = Math.max(0, y - 1); v <= Math.min(h - 1, y + 1); v++) {
          for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) {
            const d = v * w + u;
            if (!before[d]) continue;
            p += into[d * 2]!;
            s += into[d * 2 + 1]!;
            n++;
          }
        }
        if (!n) continue;
        into[c * 2] = p / n;
        into[c * 2 + 1] = s / n;
        known[c] = 1;
      }
    }
  }
}

function rampOf(rgb: (p: number) => [number, number, number]): THREE.DataTexture {
  const ramp = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) ramp.set([...rgb(i / 255), 255], i * 4);
  const texture = new THREE.DataTexture(ramp, 256, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The weather layer: risk as ink on the plaster, isobars every 5%, rain hatching from 20% on. */
export class Storm {
  readonly material: THREE.ShaderMaterial;
  private readonly textures: [THREE.DataTexture, THREE.DataTexture];
  private readonly ramps: { storm: THREE.DataTexture; heat: THREE.DataTexture };
  private shown = -1;
  private second = 0;
  private field: Field = 'contact';
  private size = 0;

  constructor(
    private readonly ground: Ground,
    relief: THREE.Texture,
  ) {
    const w = Math.ceil(ground.meta.width);
    const h = Math.ceil(ground.meta.height);
    const layer = () => {
      const t = new THREE.DataTexture(new Uint8Array(w * h * 2), w, h, THREE.RGFormat);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.unpackAlignment = 1;
      return t;
    };
    this.textures = [layer(), layer()];
    this.ramps = { storm: rampOf(stormRgb), heat: rampOf(heatRgb) };
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        now: { value: this.textures[0] },
        next: { value: this.textures[1] },
        blend: { value: 0 },
        ramp: { value: this.ramps.storm },
        every: { value: ISOBAR },
        rainy: { value: RAIN },
        relief: { value: relief },
        size: { value: new THREE.Vector2(w, h) },
        strength: { value: 1 },
        pixel: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D now, next, ramp, relief;
        uniform vec2 size; uniform float blend, strength, pixel, every, rainy;
        varying vec2 vUv;
        // cubic B-spline from four bilinear taps
        vec2 soft(sampler2D t, vec2 uv) {
          vec2 p = uv * size - 0.5, i = floor(p), f = p - i;
          vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
          vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
          vec2 w3 = f * f * f / 6.0;
          vec2 w2 = 1.0 - w0 - w1 - w3;
          vec2 g0 = w0 + w1, g1 = w2 + w3;
          vec2 h0 = (i - 0.5 + w1 / g0) / size, h1 = (i + 1.5 + w3 / g1) / size;
          return g0.y * (g0.x * texture2D(t, h0).rg + g1.x * texture2D(t, vec2(h1.x, h0.y)).rg)
               + g1.y * (g0.x * texture2D(t, vec2(h0.x, h1.y)).rg + g1.x * texture2D(t, h1).rg);
        }
        void main() {
          vec4 plaster = texture2D(relief, vec2(vUv.x, vUv.y));
          if (plaster.a < 0.02) discard;
          vec2 field = mix(soft(now, vUv), soft(next, vUv), blend);
          float p = field.x, known = smoothstep(0.08, 0.5, field.y);
          vec3 ink = texture2D(ramp, vec2(p * 255.0 / 256.0 + 0.5 / 256.0, 0.5)).rgb;
          float cover = smoothstep(0.012, 0.07, p) * 0.88;
          float level = p / every, slope = max(fwidth(level), 1e-5);
          float gap = abs(fract(level - 0.5) - 0.5) / slope;
          // no isobar where the field is flat or so steep that lines would merge
          float bar = (1.0 - smoothstep(0.5, 1.4, gap)) * step(0.5, floor(level + 0.5)) * 0.5 * (1.0 - smoothstep(0.25, 0.5, slope));
          vec2 m = vUv * size;
          float rain = smoothstep(rainy, rainy + 0.04, p) * (1.0 - smoothstep(0.10, 0.16, abs(fract((m.x * 0.8 + m.y) * 0.75) - 0.5)));
          ink = mix(ink, vec3(1.0), rain * 0.32);
          ink = mix(ink, vec3(0.02, 0.04, 0.12), bar);
          gl_FragColor = vec4(ink, max(cover, bar) * known * strength * plaster.a);
          #include <colorspace_fragment>
        }`,
    });
    this.show(0);
  }

  /** Choose what is painted, and for how many attackers together. */
  setField(field: Field, size: number): void {
    if (field === this.field && size === this.size) return;
    [this.field, this.size, this.shown] = [field, size, -1];
    const { ramp, every, rainy } = this.material.uniforms;
    const heat = typeof field !== 'string';
    ramp!.value = heat ? this.ramps.heat : this.ramps.storm;
    every!.value = heat ? HEAT_STEP : ISOBAR;
    rainy!.value = heat ? 2 : RAIN; // no hatching: a share of rounds is no danger to run through
    this.show(this.second);
  }

  private values(step: number): Values {
    const scale = (f: (p: number) => number) => Uint8Array.from({ length: 256 }, (_, v) => Math.round(255 * f(v / 255)));
    if (typeof this.field !== 'string') return { chance: this.field, seen: null, scale: scale((p) => p) };
    if (this.field === 'operator')
      return { chance: this.ground.operatorLines(step * 2), seen: null, scale: scale((p) => p * OPERATOR_SCALE) };
    return { ...this.ground.slice(step), scale: scale((p) => this.ground.together(p, this.size)) };
  }

  /** Set the weather to a moment of the round, in seconds since the barrier dropped. */
  show(second: number): void {
    this.second = second;
    const t = Math.min(Math.max(second / 2, 0), 49);
    const step = Math.floor(t);
    if (step !== this.shown) {
      this.shown = step;
      this.textures.forEach((texture, i) => {
        paint(this.ground, this.values(Math.min(49, step + i)), texture.image.data as Uint8Array);
        texture.needsUpdate = true;
      });
    }
    this.material.uniforms.blend!.value = t - step;
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
    for (const t of Object.values(this.ramps)) t.dispose();
    this.material.dispose();
  }
}
