import * as THREE from 'three';
import { THEIRS } from './palette';

export interface Curtain {
  from: [number, number, number];
  to: [number, number, number];
  /** metres */
  tall: number;
  /** 0-1 */
  strength: number;
}

/** A wall of gas: a sheet that stands on its line, dense at the floor and gone at the top. From straight above there is
 * nothing of it to see, so the dashes under it stay. */
export class Curtains {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor() {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { now: { value: 0 }, ink: { value: new THREE.Color(THEIRS) } },
      vertexShader: /* glsl */ `
        attribute vec4 at; // metres from the start and to the end, share of the height, strength
        varying vec4 vAt;
        void main() {
          vAt = at;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 ink; uniform float now;
        varying vec4 vAt;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float gas = 0.6 * noise(vec2(vAt.x * 0.4 + now * 0.12, vAt.z * 3.0 - now * 0.35))
                    + 0.4 * noise(vec2(vAt.x * 1.1 - now * 0.1, vAt.z * 8.0 - now * 0.6));
          float ends = smoothstep(0.0, 1.5, vAt.x) * smoothstep(0.0, 1.5, vAt.y);
          float ragged = clamp((1.0 - vAt.z) * 1.35 - 0.35 * gas, 0.0, 1.0);
          gl_FragColor = vec4(ink, vAt.w * ends * ragged * mix(0.45, 0.85, gas));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    this.mesh.visible = false;
  }

  set(curtains: Curtain[]): void {
    const { geometry } = this.mesh;
    const corners = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
      [1, 1],
      [0, 1],
    ] as const;
    const position = curtains.flatMap(({ from, to, tall }) =>
      corners.flatMap(([k, up]) => [from[0] + (to[0] - from[0]) * k, from[1] + tall * up, from[2] + (to[2] - from[2]) * k]),
    );
    const at = curtains.flatMap(({ from, to, strength }) => {
      const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
      return corners.flatMap(([k, up]) => [length * k, length * (1 - k), up, strength]);
    });
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('at', new THREE.Float32BufferAttribute(at, 4));
    this.mesh.visible = curtains.length > 0;
  }

  /** The gas moves with the clock of the round. */
  show(second: number): void {
    this.mesh.material.uniforms.now!.value = second;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
