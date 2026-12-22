import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import type { Ground } from '../engine/ground';
import type { Wire } from '../engine/wires';
import { Curtains } from './curtains';
import { framed } from './framing';
import { OURS, THEIRS } from './palette';
import { smoothed } from './path';
import type { Shot } from './lines';
import { Marks } from './marks';
import { Ribbons } from './ribbons';
import { Storm, type Field } from './storm';
import { position, type Mark, type Replay, type Walks } from './walks';

interface View {
  x: number;
  y: number;
  shown: boolean;
}

const BLOCK = 2.2; // metres, enough to read as walls without hiding the floor behind
const LIFT = 0.12;
const LEAN = 0.42; // radians from straight down
const blue = new THREE.Color(OURS);
const red = new THREE.Color(THEIRS);
const white = new THREE.Color('#ffffff');

/** The plaster model and everything that moves on it. Knows nothing about React; the Map component drives it. */
export class MapScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly followers = new Set<() => void>();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(26, 1, 1, 900);
  private readonly controls: MapControls;
  private readonly storm: Storm;
  private readonly streaks = new Ribbons(9000, 1.6, { order: 20 });
  private readonly lines = new Ribbons(1400, 5.5, { order: 30, depthTest: false });
  private readonly overlines = new Ribbons(1400, 2.6, { order: 31, depthTest: false });
  private readonly curtains = new Curtains();
  private readonly marks = new Marks();
  private readonly chevrons: THREE.InstancedMesh;
  private readonly dots: THREE.InstancedMesh;
  private readonly trash: { dispose(): void }[] = [];
  private walks: Walks[] = [];
  private route: Int32Array | null = null;
  private wire: Wire | null = null;
  private stations: Wire[] = [];
  private shots: Shot[] = [];
  private players: Replay | null = null;
  private second = 0;
  private queued = 0;
  private disposed = false;
  /** free part of the canvas: share of its width and height */
  private free = { aspect: 1, height: 1 };
  /** how the camera leans and from which side it looks when it shows the whole map */
  private view = { tilt: LEAN, turn: 0 };
  /** shape of the free part when the whole map was last fitted into it, and whether somebody has moved the view since */
  private fitted = 0;
  private moved = false;
  private glide: { from: number[]; to: number[]; start: number; length: number } | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    readonly ground: Ground,
    relief: THREE.Texture,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0, 0);
    relief.flipY = false;
    relief.colorSpace = THREE.SRGBColorSpace;
    relief.anisotropy = 8;
    this.storm = new Storm(ground, relief);

    const floor = this.floorGeometry();
    this.scene.add(
      new THREE.Mesh(floor, this.keep(new THREE.MeshBasicMaterial({ map: relief, transparent: true, alphaTest: 0.02 }))),
    );
    const weather = new THREE.Mesh(floor, this.storm.material);
    weather.position.y = 0.04;
    weather.renderOrder = 5;
    this.scene.add(weather);
    this.buildWalls();
    this.buildShadow();
    this.scene.add(new THREE.AmbientLight('#dfe9f5', 2.1));
    const sun = new THREE.DirectionalLight('#ffffff', 1.5);
    sun.position.set(-60, 90, -70);
    this.scene.add(sun);

    this.scene.add(this.curtains.mesh, this.streaks.mesh, this.lines.mesh, this.overlines.mesh, this.marks.points);
    const arrow = this.keep(new THREE.BufferGeometry());
    arrow.setAttribute('position', new THREE.Float32BufferAttribute([1.5, 0, 0, -0.75, 0, -1.15, -0.75, 0, 1.15], 3));
    this.chevrons = new THREE.InstancedMesh(
      arrow,
      this.keep(new THREE.MeshBasicMaterial({ color: OURS, side: THREE.DoubleSide, depthTest: false, transparent: true })),
      80,
    );
    this.chevrons.renderOrder = 32;
    this.chevrons.frustumCulled = false;
    const disc = this.keep(new THREE.CircleGeometry(1.05, 24));
    disc.rotateX(-Math.PI / 2);
    this.dots = new THREE.InstancedMesh(
      disc,
      this.keep(new THREE.MeshBasicMaterial({ depthTest: false, transparent: true })),
      24,
    );
    this.dots.renderOrder = 40;
    this.dots.frustumCulled = false;
    this.chevrons.count = this.dots.count = 0;
    this.scene.add(this.chevrons, this.dots);

    this.controls = new MapControls(this.camera, canvas);
    Object.assign(this.controls, {
      enableDamping: false,
      minPolarAngle: 0,
      maxPolarAngle: 1.05,
      minDistance: 60,
      maxDistance: 520,
      zoomToCursor: true,
    });
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => (this.moved = true));
    this.reset(false);
  }

  private keep<T extends { dispose(): void }>(thing: T): T {
    this.trash.push(thing);
    return thing;
  }

  // --- coordinates ------------------------------------------------------------------------------------------

  private world(x: number, y: number, lift = 0): [number, number, number] {
    const { width, height } = this.ground.meta;
    return [x - width / 2, this.ground.heightAt(x, y) + lift, y - height / 2];
  }

  /** Where a map position is on the canvas, in CSS pixels. */
  project(x: number, y: number, lift = 0): View {
    const v = new THREE.Vector3(...this.world(x, y, lift)).project(this.camera);
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, shown: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }

  /** Map position under a point of the canvas. */
  pick(px: number, py: number): [number, number] | null {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / w) * 2 - 1, 1 - (py / h) * 2), this.camera);
    const { origin: o, direction: d } = ray.ray;
    const { width, height } = this.ground.meta;
    let level = 3;
    let x = 0;
    let y = 0;
    for (let i = 0; i < 5; i++) {
      const k = (level - o.y) / d.y;
      x = o.x + d.x * k + width / 2;
      y = o.z + d.z * k + height / 2;
      level = this.ground.heightAt(x, y);
    }
    return x < 0 || y < 0 || x > width || y > height ? null : [x, y];
  }

  // --- static model -----------------------------------------------------------------------------------------

  private floorGeometry(): THREE.BufferGeometry {
    const { width, height } = this.ground.meta;
    const [nx, ny] = [Math.ceil(width), Math.ceil(height)];
    const g = this.keep(new THREE.PlaneGeometry(width, height, nx, ny));
    g.rotateX(-Math.PI / 2);
    const p = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + width / 2;
      const y = p.getZ(i) + height / 2;
      // average the four surrounding half-metre cells so ramps are smooth and ledges stay steep
      let sum = 0;
      for (const [dx, dy] of [
        [-0.3, -0.3],
        [0.3, -0.3],
        [-0.3, 0.3],
        [0.3, 0.3],
      ] as const)
        sum += this.ground.heightAt(x + dx, y + dy);
      p.setY(i, sum / 4);
      uv.setXY(i, x / width, y / height);
    }
    return g;
  }

  private buildWalls(): void {
    const { width, height, outline } = this.ground.meta;
    const cap = this.keep(new THREE.MeshLambertMaterial({ color: '#d3deea' }));
    const face = this.keep(new THREE.MeshLambertMaterial({ color: '#b4c4d4', side: THREE.DoubleSide }));
    const edge = this.keep(new THREE.LineBasicMaterial({ color: '#5d7389', transparent: true, opacity: 0.55 }));
    const strip: number[] = [];
    for (const ring of outline) {
      const level = Math.max(...ring.points.map(([x, y]) => this.ground.heightAt(x, y)));
      if (ring.hole) {
        const shape = new THREE.Shape(ring.points.map(([x, y]) => new THREE.Vector2(x - width / 2, -(y - height / 2))));
        const solid = this.keep(new THREE.ExtrudeGeometry(shape, { depth: level + BLOCK + 1, bevelEnabled: false }));
        solid.rotateX(-Math.PI / 2);
        solid.translate(0, -1, 0);
        this.scene.add(new THREE.Mesh(solid, [cap, face]));
        const rim = this.keep(
          new THREE.BufferGeometry().setFromPoints(
            ring.points.map(([x, y]) => new THREE.Vector3(x - width / 2, level + BLOCK + 0.02, y - height / 2)),
          ),
        );
        this.scene.add(new THREE.LineLoop(rim, edge));
      } else {
        ring.points.forEach(([x, y], i) => {
          const [u, v] = ring.points[(i + 1) % ring.points.length]!;
          const a = this.ground.heightAt(x, y);
          const b = this.ground.heightAt(u, v);
          const [ax, az, bx, bz] = [x - width / 2, y - height / 2, u - width / 2, v - height / 2];
          strip.push(ax, -1.6, az, bx, -1.6, bz, bx, b + 0.9, bz, ax, -1.6, az, bx, b + 0.9, bz, ax, a + 0.9, az);
        });
      }
    }
    const parapet = this.keep(new THREE.BufferGeometry());
    parapet.setAttribute('position', new THREE.Float32BufferAttribute(strip, 3));
    parapet.computeVertexNormals();
    this.scene.add(new THREE.Mesh(parapet, face));
  }

  private buildShadow(): void {
    const { width, height, outline } = this.ground.meta;
    const margin = 20;
    const scale = 4;
    const canvas = document.createElement('canvas');
    canvas.width = (width + margin * 2) * scale;
    canvas.height = (height + margin * 2) * scale;
    const c = canvas.getContext('2d')!;
    // Safari does not know the blur filter. So the map is drawn beside the canvas, and only its soft shadow falls on it
    c.shadowColor = 'rgba(24, 52, 84, 0.42)';
    c.shadowBlur = 44;
    c.shadowOffsetX = canvas.width;
    c.beginPath();
    for (const ring of outline) {
      if (ring.hole) continue;
      ring.points.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo']((x + margin) * scale - canvas.width, (y + margin) * scale));
      c.closePath();
    }
    c.fill();
    const texture = this.keep(new THREE.CanvasTexture(canvas));
    texture.colorSpace = THREE.SRGBColorSpace;
    const plane = new THREE.Mesh(
      this.keep(new THREE.PlaneGeometry(width + margin * 2, height + margin * 2)),
      this.keep(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false })),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(5, -2.4, 7);
    plane.renderOrder = -1;
    this.scene.add(plane);
  }

  // --- what is shown ----------------------------------------------------------------------------------------

  setSecond(second: number): void {
    this.second = second;
    this.storm.show(second);
    this.curtains.show(second);
    this.marks.show(second, this.renderer.getPixelRatio());
    this.drawMoving();
    this.requestRender();
  }

  /** 0-1, what it shows and for how many attackers together. */
  setStorm(strength: number, field: Field, size: number): void {
    this.storm.material.uniforms.strength!.value = strength;
    this.storm.setField(field, size);
    this.requestRender();
  }

  /** Where things get thrown, shot or walled off. */
  setShots(shots: Shot[]): void {
    this.shots = shots;
    this.drawLines();
    this.requestRender();
  }

  /** Everything they used, as dots. */
  setMarks(marks: Mark[]): void {
    this.marks.set(marks, (x, y) => this.world(x, y, 0.3));
    this.marks.show(this.second, this.renderer.getPixelRatio());
    this.requestRender();
  }

  setWalks(walks: Walks[]): void {
    this.walks = walks;
    this.drawMoving();
    this.requestRender();
  }

  setRoute(path: Int32Array | null): void {
    this.route = path;
    this.drawLines();
    this.drawMoving();
    this.requestRender();
  }

  /** The line being tested, and other lines worth testing. */
  setWire(wire: Wire | null, stations: Wire[]): void {
    this.wire = wire;
    this.stations = stations;
    this.drawLines();
    this.requestRender();
  }

  setReplay(players: Replay | null): void {
    this.players = players;
    this.drawMoving();
    this.requestRender();
  }

  private drawLines(): void {
    const { lines, overlines, route, ground } = this;
    lines.begin();
    overlines.begin();
    const arrows: [number, number, number, number][] = [];
    if (route) {
      const points = smoothed(ground, route);
      let since = 4;
      for (let i = 1; i < points.length; i++) {
        const a = this.world(...points[i - 1]!, LIFT);
        const b = this.world(...points[i]!, LIFT);
        const d = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (d < 1e-3) continue;
        lines.add(...a, ...b, white, 0.95);
        overlines.add(...a, ...b, blue, 1);
        since += d;
        if (since > 8 && i < points.length - 3) {
          arrows.push([b[0], b[1] + 0.02, b[2], Math.atan2(-(b[2] - a[2]), b[0] - a[0])]);
          since = 0;
        }
      }
    }
    for (const shot of this.shots) this.drawShot(shot);
    this.curtains.set(
      this.shots
        .filter((s) => s.wall)
        .map(({ line: [ax, ay, bx, by], strength }) => {
          // from the lowest floor under it to a little over the highest roof, so that it can be followed across the map
          const under = Array.from({ length: 21 }, (_, i) =>
            this.ground.heightAt(ax + ((bx - ax) * i) / 20, ay + ((by - ay) * i) / 20),
          );
          const low = Math.min(...under) - 0.5;
          const { width, height } = this.ground.meta;
          return {
            from: [ax - width / 2, low, ay - height / 2],
            to: [bx - width / 2, low, by - height / 2],
            tall: Math.max(...under) + BLOCK + 3 - low,
            strength,
          };
        }),
    );
    for (const [ax, ay, bx, by] of this.stations)
      overlines.add(...this.world(ax, ay, 0.4), ...this.world(bx, by, 0.4), blue, 0.75);
    if (this.wire) {
      const [ax, ay, bx, by] = this.wire;
      const a = this.world(ax, ay, 0.4);
      const b = this.world(bx, by, 0.4);
      lines.add(...a, ...b, white, 1);
      overlines.add(...a, ...b, blue, 1);
    }
    lines.commit();
    overlines.commit();
    const m = new THREE.Matrix4();
    arrows.slice(0, 80).forEach(([x, y, z, turn], i) => {
      m.makeRotationY(turn).setPosition(x, y, z);
      this.chevrons.setMatrixAt(i, m);
    });
    this.chevrons.count = Math.min(arrows.length, 80);
    this.chevrons.instanceMatrix.needsUpdate = true;
  }

  /** A wall as the row of emitters it is made of, anything else as an arrow. */
  private drawShot({ line: [ax, ay, bx, by], wall, strength }: Shot): void {
    const [x0, level, z0] = this.world(ax, ay, 0.6);
    const [dx, dz] = [bx - ax, by - ay];
    const length = Math.hypot(dx, dz);
    if (length < 0.5) return;
    const at = (k: number, side = 0): [number, number, number] => [
      x0 + (dx * k - dz * side) / length,
      level,
      z0 + (dz * k + dx * side) / length,
    ];
    if (wall) {
      for (let k = 0; k < length; k += 2.4) {
        const end = Math.min(length, k + 1.6);
        this.lines.add(...at(k), ...at(end), red, 0.3 * strength);
        this.overlines.add(...at(k), ...at(end), red, strength);
      }
      return;
    }
    this.overlines.add(...at(0), ...at(length), red, strength);
    this.overlines.add(...at(length), ...at(length - 1.4, 1), red, strength);
    this.overlines.add(...at(length), ...at(length - 1.4, -1), red, strength);
  }

  private drawMoving(): void {
    const { streaks, second } = this;
    streaks.begin();
    for (const w of this.walks) {
      const color = w.side === 'ours' ? blue : red;
      const rows = w.only ?? Array.from({ length: w.rounds }, (_, i) => i);
      const strength = Math.min(0.75, 0.2 + 26 / (rows.length * (w.who ? 1 : w.to - w.from)));
      for (const r of rows)
        for (let p = w.from; p < w.to; p++)
          if (!w.who || w.who[r] === p - w.from) this.streak(w.data, (r * w.players + p) * 200, color, strength);
    }
    const m = new THREE.Matrix4();
    let n = 0;
    const dot = (x: number, y: number, size: number, color: THREE.Color, lift: number) => {
      m.makeScale(size, 1, size).setPosition(...this.world(x, y, lift));
      this.dots.setMatrixAt(n, m);
      this.dots.setColorAt(n++, color);
    };
    if (this.players) {
      const { data, round } = this.players;
      for (let p = 0; p < 10; p++) {
        const base = (round * 10 + p) * 200;
        const at = position(data, base, second);
        const color = p < 5 ? blue : red;
        for (let k = 0; k < 3; k++) this.streak(data, base, color, 0.8);
        if (!at) continue;
        dot(...at, 1.3, white, 0.2);
        dot(...at, 1, color, 0.24);
      }
    }
    if (this.route) {
      const points = this.route;
      const t = Math.min(second * 2, points.length - 1);
      const [a, b] = [points[Math.floor(t)]!, points[Math.min(Math.floor(t) + 1, points.length - 1)]!];
      const f = t - Math.floor(t);
      const { xs, ys } = this.ground;
      dot(xs[a]! + (xs[b]! - xs[a]!) * f + 0.5, ys[a]! + (ys[b]! - ys[a]!) * f + 0.5, 1.7, white, 0.2);
      dot(xs[a]! + (xs[b]! - xs[a]!) * f + 0.5, ys[a]! + (ys[b]! - ys[a]!) * f + 0.5, 1.25, blue, 0.24);
    }
    streaks.commit();
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
    if (this.dots.instanceColor) this.dots.instanceColor.needsUpdate = true;
  }

  private streak(data: Uint8Array, base: number, color: THREE.Color, strength: number): void {
    const head = position(data, base, this.second);
    if (!head) return;
    let [x, y] = head;
    for (let k = 1; k <= 4; k++) {
      const back = position(data, base, this.second - k * 0.7);
      if (!back) return;
      const [u, v] = back;
      if (Math.abs(u - x) + Math.abs(v - y) > 0.05) {
        this.streaks.add(...this.world(u, v, LIFT), ...this.world(x, y, LIFT), color, strength * (1 - (k - 1) / 4.5));
      } else if (k === 1) {
        this.streaks.add(...this.world(x - 0.25, y, LIFT), ...this.world(x + 0.25, y, LIFT), color, strength);
      }
      [x, y] = [u, v];
    }
  }

  // --- camera and frames ------------------------------------------------------------------------------------

  /** The view in which the whole map just fits into the free part of the canvas. */
  private fit(tilt: number, turn: number): number[] {
    const { width, height, outline } = this.ground.meta;
    const edge = outline.flatMap((o) => (o.hole ? [] : o.points.map(([x, y]) => [x - width / 2, y - height / 2] as const)));
    const tall = Math.tan((this.camera.fov * Math.PI) / 360) * this.free.height;
    const [x, z, far] = framed(edge, { tall, wide: tall * this.free.aspect }, tilt, turn);
    const flat = Math.sin(tilt) * far;
    return [x + Math.sin(turn) * flat, Math.cos(tilt) * far, z + Math.cos(turn) * flat, x, 0, z];
  }

  /** The whole map from the usual side. */
  reset(animate = true): void {
    this.view = { tilt: LEAN, turn: (this.ground.turns * Math.PI) / 2 };
    this.show(animate);
  }

  /** Quarter turn. */
  turn(): void {
    this.view.turn += Math.PI / 2;
    this.show(true);
  }

  /** 0 = straight down. */
  tilt(angle: number): void {
    this.view.tilt = Math.max(angle, 0.001);
    this.show(true);
  }

  private show(animate: boolean): void {
    this.fitted = this.free.aspect;
    this.moved = false;
    this.move(this.fit(this.view.tilt, this.view.turn), animate);
  }

  get tilted(): number {
    const p = this.camera.position.clone().sub(this.controls.target);
    return Math.atan2(Math.hypot(p.x, p.z), p.y);
  }

  private move(to: number[], animate: boolean): void {
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.place(to);
      this.requestRender();
      return;
    }
    const { position: p } = this.camera;
    const { target: t } = this.controls;
    this.glide = { from: [p.x, p.y, p.z, t.x, t.y, t.z], to, start: performance.now(), length: 650 };
    this.requestRender();
  }

  private place(v: number[]): void {
    this.camera.position.set(v[0]!, v[1]!, v[2]);
    this.controls.target.set(v[3]!, v[4]!, v[5]);
    this.camera.up.set(0, 1, 0);
    this.controls.update();
  }

  /** `inset` is the part of the canvas hidden behind other things; the map is centred in the rest. */
  resize(width: number, height: number, ratio: number, inset = { left: 0, top: 0, bottom: 0 }): void {
    this.renderer.setPixelRatio(Math.min(ratio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    const free = Math.max(1, height - inset.top - inset.bottom);
    this.camera.setViewOffset(width, height, -inset.left / 2, (inset.bottom - inset.top) / 2, width, height);
    this.camera.updateProjectionMatrix();
    this.free = { aspect: (width - inset.left) / free, height: free / height };
    for (const r of [this.streaks, this.lines, this.overlines]) r.resize(width, height);
    // the map keeps fitting, unless somebody has chosen a view and the window hardly changes
    if (!this.moved || Math.abs(this.free.aspect / this.fitted - 1) > 0.15) this.show(false);
    this.requestRender();
  }

  /** Call back after every drawn frame, e.g. to move HTML along. Returns the way to stop it. */
  follow(callback: () => void): () => void {
    this.followers.add(callback);
    return () => this.followers.delete(callback);
  }

  requestRender(): void {
    if (this.queued || this.disposed) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.render();
    });
  }

  render(): void {
    if (this.disposed) return;
    if (this.glide) {
      const { from, to, start, length } = this.glide;
      const k = Math.min(1, (performance.now() - start) / length);
      const e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
      this.place(from.map((v, i) => v + (to[i]! - v) * e));
      if (k >= 1) this.glide = null;
      else this.requestRender();
    }
    this.renderer.render(this.scene, this.camera);
    for (const f of this.followers) f();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.queued);
    this.controls.dispose();
    this.storm.dispose();
    this.curtains.dispose();
    this.marks.dispose();
    for (const r of [this.streaks, this.lines, this.overlines]) r.dispose();
    this.chevrons.dispose();
    this.dots.dispose();
    for (const t of this.trash) t.dispose();
    this.renderer.dispose();
  }
}
