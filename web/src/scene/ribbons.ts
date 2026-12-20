import * as THREE from 'three';

/**
 * Many short line segments with a width in pixels, drawn as instanced quads. WebGL lines are one pixel wide whatever
 * you ask for, which disappears on a projector.
 */
export class Ribbons {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly to: THREE.InstancedBufferAttribute;
  private readonly ink: THREE.InstancedBufferAttribute;
  private used = 0;

  constructor(capacity: number, width: number, options: { depthTest?: boolean; order?: number } = {}) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.to = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.ink = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    for (const a of [this.from, this.to, this.ink]) a.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('start', this.from);
    geometry.setAttribute('end', this.to);
    geometry.setAttribute('ink', this.ink);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: options.depthTest ?? true,
      uniforms: { width: { value: width }, view: { value: new THREE.Vector2(1, 1) } },
      vertexShader: /* glsl */ `
        attribute vec3 start; attribute vec3 end; attribute vec4 ink;
        uniform float width; uniform vec2 view;
        varying vec4 vInk; varying float vSide;
        void main() {
          vec4 a = projectionMatrix * modelViewMatrix * vec4(start, 1.0);
          vec4 b = projectionMatrix * modelViewMatrix * vec4(end, 1.0);
          vec2 d = (b.xy / b.w - a.xy / a.w) * view;
          float len = length(d);
          d = len > 1e-4 ? d / len : vec2(1.0, 0.0);
          vec4 p = position.x < 0.5 ? a : b;
          // half a pixel of overlap hides the joints between segments
          vec2 push = vec2(-d.y, d.x) * position.y * (width * 0.5 + 0.75) + d * (position.x - 0.5);
          p.xy += push / view * 2.0 * p.w;
          gl_Position = p;
          vInk = ink; vSide = position.y * (width * 0.5 + 0.75);
        }`,
      fragmentShader: /* glsl */ `
        uniform float width; varying vec4 vInk; varying float vSide;
        void main() {
          float edge = 1.0 - smoothstep(width * 0.5 - 0.25, width * 0.5 + 0.75, abs(vSide));
          gl_FragColor = vec4(vInk.rgb, vInk.a * edge);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = options.order ?? 10;
    geometry.instanceCount = 0;
  }

  begin(): void {
    this.used = 0;
  }

  add(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: THREE.Color, alpha: number): void {
    if (this.used >= this.from.count) return;
    this.from.setXYZ(this.used, ax, ay, az);
    this.to.setXYZ(this.used, bx, by, bz);
    this.ink.setXYZW(this.used, color.r, color.g, color.b, alpha);
    this.used++;
  }

  commit(): void {
    this.mesh.geometry.instanceCount = this.used;
    for (const a of [this.from, this.to, this.ink]) a.needsUpdate = true;
  }

  resize(width: number, height: number): void {
    (this.mesh.material.uniforms.view!.value as THREE.Vector2).set(width, height);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
