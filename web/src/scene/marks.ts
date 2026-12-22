import * as THREE from 'three';
import { THEIRS } from './palette';
import { ALL, type Mark } from './walks';

/** A mark that has just been made is drawn larger for so long, in seconds. */
const FRESH = 2.5;

/** Everything they used in all rounds, one dot each. Dots appear as the clock passes their second. */
export class Marks {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: { now: { value: ALL }, pixel: { value: 1 }, ink: { value: new THREE.Color(THEIRS) } },
      vertexShader: /* glsl */ `
        attribute float when;
        uniform float now, pixel;
        varying float vFresh;
        void main() {
          float age = now - when;
          vFresh = now >= ${ALL.toFixed(1)} ? 0.0 : clamp(1.0 - age / ${FRESH.toFixed(1)}, 0.0, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = age < 0.0 && now < ${ALL.toFixed(1)} ? 0.0 : (7.5 + 11.0 * vFresh) * pixel;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 ink;
        varying float vFresh;
        void main() {
          float d = length(gl_PointCoord * 2.0 - 1.0);
          float edge = fwidth(d);
          float body = 1.0 - smoothstep(1.0 - edge, 1.0, d);
          if (body < 0.01) discard;
          float rim = smoothstep(0.66 - edge, 0.66, d);
          gl_FragColor = vec4(mix(ink, vec3(1.0), rim), body * mix(0.78, 0.95, vFresh));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 25;
    this.points.visible = false;
  }

  set(marks: Mark[], world: (x: number, y: number) => [number, number, number]): void {
    const { geometry } = this.points;
    // positions are whole metres: spread the dots within theirs, or they line up like a crossword
    const spread = (i: number, k: number) => ((i * k) % 1) * 0.9 - 0.45;
    const at = marks.flatMap(({ x, y }, i) => world(x + spread(i, 0.618034), y + spread(i, 0.754878)));
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geometry.setAttribute(
      'when',
      new THREE.Float32BufferAttribute(
        marks.map((m) => m.second),
        1,
      ),
    );
    this.points.visible = marks.length > 0;
  }

  show(second: number, pixel: number): void {
    this.points.material.uniforms.now!.value = second;
    this.points.material.uniforms.pixel!.value = pixel;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
