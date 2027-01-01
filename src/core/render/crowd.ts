import * as THREE from 'three';
import { airBlock } from './airBlock';

/**
 * Many alike things, drawn in one go. Every chunk used to draw its own three
 * stones and its own two oaks: 1500 hand-overs to the graphics chip a frame,
 * which took the processor longer than all the pixels took the chip, so a slower
 * computer gained nothing from a smaller picture. A chunk now only says what
 * stands on it (`join`); one `Crowd` per shape draws all of it. Before each
 * picture, and before each shadow map, those in sight are gathered at the front
 * of a buffer (`gather`).
 */

/** The four numbers of a thing's ball: where, and how far it reaches. */
export interface Troop { rows: Float32Array; balls: Float32Array; count: number; whole: THREE.Sphere }

/** What was taken keeps its row but is put far down (`-10000`, the pickups): it stands nowhere. */
const NOWHERE = -5000;

/** Things of one chunk. `all`: `stride` numbers each; `ball` writes the world ball of thing `i` into `out` at `o`. */
export const troop = (all: Float32Array, stride: number, ball: (i: number, out: Float32Array, o: number) => void): Troop => {
  const most = Math.floor(all.length / stride), rows = new Float32Array(most * stride), balls = new Float32Array(most * 4), box = new THREE.Box3(), p = new THREE.Vector3();
  let widest = 0, count = 0;
  for (let i = 0; i < most; i++) {
    const o = count * 4;
    ball(i, balls, o);
    if (balls[o + 1] < NOWHERE) continue;
    for (let k = 0; k < stride; k++) rows[count * stride + k] = all[i * stride + k];
    box.expandByPoint(p.fromArray(balls, o));
    widest = Math.max(widest, balls[o + 3]);
    count++;
  }
  const whole = count ? box.getBoundingSphere(new THREE.Sphere()) : new THREE.Sphere();
  whole.radius += widest;
  return { rows, balls, count, whole };
};

/** The sides of the view as plain numbers: reading them out of the objects for every thing took longer than the sums. */
const sides = new Float64Array(24);

/** Copies what `sight` holds to the front of `out`; returns how many. No sight: all of them. */
export const gather = (troops: Iterable<Troop>, stride: number, sight: THREE.Frustum | null, out: Float32Array, within?: { x: number; z: number; from: number; to: number }): number => {
  let n = 0;
  // Where a thing stands: the last column of its place, or its first numbers.
  const at = stride === 16 ? 12 : 0;
  if (sight) for (let k = 0; k < 6; k++) { const { normal, constant } = sight.planes[k]; sides[k * 4] = normal.x; sides[k * 4 + 1] = normal.y; sides[k * 4 + 2] = normal.z; sides[k * 4 + 3] = constant; }
  for (const { rows, balls, count, whole } of troops) {
    // Most troops lie wholly outside or inside: only what crosses a side, or the edge of `within`, is looked at thing by thing.
    const { x: wx, y: wy, z: wz } = whole.center, wr = whole.radius;
    let crossed = 0, outside = false;
    if (sight) {
      for (let k = 0; k < 24 && !outside; k += 4) {
        const d = sides[k] * wx + sides[k + 1] * wy + sides[k + 2] * wz + sides[k + 3];
        if (d < -wr) outside = true;
        else if (d < wr) crossed |= 1 << (k >> 2);
      }
      if (outside) continue;
    }
    let near = -1, far = Infinity;
    if (within) {
      const d = Math.hypot(wx - within.x, wz - within.z);
      if (d - wr > within.to || d + wr < within.from) continue;
      if (d - wr < within.from) near = within.from > 0 ? within.from * within.from : -1;
      if (d + wr >= within.to) far = within.to * within.to;
    }
    if (!crossed && near < 0 && far === Infinity) {
      if (count * stride === rows.length) out.set(rows, n * stride); else out.set(rows.subarray(0, count * stride), n * stride);
      n += count;
      continue;
    }
    for (let i = 0; i < count; i++) {
      const from = i * stride;
      if (within) {
        const dx = rows[from + at] - within.x, dz = rows[from + at + 2] - within.z, d = dx * dx + dz * dz;
        if (d < near || d >= far) continue;
      }
      if (crossed) {
        const o = i * 4, x = balls[o], y = balls[o + 1], z = balls[o + 2], r = balls[o + 3];
        let gone = false;
        for (let k = 0; k < 6 && !gone; k++) gone = (crossed & (1 << k)) !== 0 && sides[k * 4] * x + sides[k * 4 + 1] * y + sides[k * 4 + 2] * z + sides[k * 4 + 3] < -r;
        if (gone) continue;
      }
      const to = n * stride;
      for (let k = 0; k < stride; k++) out[to + k] = rows[from + k];
      n++;
    }
  }
  return n;
};

/** How a row is read: a place (`instanceMatrix`, 16 numbers), or numbers with names. */
export type RowLayout = 'matrix' | { [name: string]: number };
export interface CrowdPart { geometry: THREE.BufferGeometry; material: THREE.Material; order?: number }
/** Metres from the player's eye, level: nearer or farther than this none of the kind are drawn. */
export type Within = () => readonly [number, number];
export interface CrowdKind { within?: Within; layout: RowLayout; parts: CrowdPart[]; /** For `__vcTest.cost()`. */ cost: string; /** Throws and takes no shadow. */ glows?: boolean }

/** Only the sun's cameras see this layer. */
export const SHADOW_LAYER = 7;

/** One set of buffers with its meshes: what the eye sees, or what throws shadows. */
class Rank {
  private room = 0;
  private buffer: THREE.InstancedBufferAttribute | THREE.InstancedInterleavedBuffer | null = null;
  meshes: THREE.Mesh[] = [];

  constructor(private readonly kind: CrowdKind, private readonly stride: number, private readonly shadow: boolean, private readonly home: THREE.Object3D) {}

  /** Buffers do not grow: a new set of meshes takes their place. */
  private grow(room: number): void {
    this.clear();
    this.room = room;
    const { layout, parts, cost } = this.kind, numbers = new Float32Array(room * this.stride);
    const places = layout === 'matrix' ? new THREE.InstancedBufferAttribute(numbers, 16) : null;
    const rows = places ? null : new THREE.InstancedInterleavedBuffer(numbers, this.stride);
    this.buffer = places ?? rows;
    this.meshes = parts.map(({ geometry, material, order = 0 }) => {
      let mesh: THREE.Mesh;
      if (places) {
        const many = new THREE.InstancedMesh(geometry, material, 0);
        many.instanceMatrix = places;
        mesh = many;
      } else {
        const own = new THREE.InstancedBufferGeometry();
        own.index = geometry.index;
        for (const name of ['position', 'normal', 'uv']) if (geometry.attributes[name]) own.setAttribute(name, geometry.attributes[name]);
        let at = 0;
        for (const [name, size] of Object.entries(layout as { [name: string]: number })) { own.setAttribute(name, new THREE.InterleavedBufferAttribute(rows!, size, at)); at += size; }
        mesh = new THREE.Mesh(own, material);
      }
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = this.shadow;
      mesh.receiveShadow = !this.kind.glows;
      mesh.renderOrder = order;
      mesh.userData.cost = cost;
      mesh.layers.set(this.shadow ? SHADOW_LAYER : 0);
      this.home.add(mesh);
      return mesh;
    });
  }

  fill(troops: Iterable<Troop>, all: number, sight: THREE.Frustum | null): void {
    if (all > this.room) this.grow(Math.ceil(all * 1.5) + 8);
    if (!this.buffer) return;
    const reach = sight && this.kind.within?.(), n = gather(troops, this.stride, sight, this.buffer.array as Float32Array, reach ? { x: airBlock.eye.x, z: airBlock.eye.z, from: reach[0], to: reach[1] } : undefined);
    if (n) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(0, n * this.stride);
      this.buffer.needsUpdate = true;
    }
    for (const mesh of this.meshes) {
      mesh.visible = n > 0;
      if (this.kind.layout === 'matrix') (mesh as THREE.InstancedMesh).count = n;
      else (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    }
  }

  clear(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      // The shapes belong to others; the wrappers round them are our own.
      if (this.kind.layout === 'matrix') (mesh as THREE.InstancedMesh).dispose();
      else mesh.geometry.dispose();
    }
    this.meshes = [];
    this.buffer = null;
    this.room = 0;
  }
}

class Crowd {
  private readonly troops = new Set<Troop>();
  /** The same, nearest first: what stands in front then hides what is behind before that is painted. */
  private sorted: Troop[] = [];
  private stale = false;
  private readonly from = new THREE.Vector3(Infinity, 0, 0);
  private all = 0;
  private readonly seen: Rank;
  private readonly shadows: Rank;

  constructor(readonly kind: CrowdKind, home: THREE.Object3D) {
    const { layout } = kind, stride = layout === 'matrix' ? 16 : Object.values(layout).reduce((a, b) => a + b, 0);
    this.seen = new Rank(kind, stride, false, home);
    this.shadows = new Rank(kind, stride, true, home);
  }

  join(t: Troop): () => void {
    this.troops.add(t);
    this.all += t.count;
    this.stale = true;
    return () => { if (this.troops.delete(t)) { this.all -= t.count; this.stale = true; } };
  }

  fill(sight: THREE.Frustum | null, shadow: boolean, eye: THREE.Vector3): void {
    if (shadow && this.kind.glows) return;
    // Only for the eye, and only once it has gone a few steps.
    if (this.stale || (!shadow && this.from.distanceToSquared(eye) > 16)) {
      if (!shadow) this.from.copy(eye);
      const far = (t: Troop) => t.whole.center.distanceToSquared(this.from.x === Infinity ? eye : this.from);
      this.sorted = [...this.troops].sort((a, b) => far(a) - far(b));
      this.stale = false;
    }
    (shadow ? this.shadows : this.seen).fill(this.sorted, this.all, sight);
  }

  clear(): void {
    this.seen.clear();
    this.shadows.clear();
  }

  get size() { return this.all; }
}

/** All crowds of the game's scene. */
export class Crowds {
  readonly group = new THREE.Group();
  private readonly crowds = new Map<string, Crowd>();
  private readonly sight = new THREE.Frustum();
  private readonly turn = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  /** Told what the eye is about to see, before each picture (never for shadow maps). */
  readonly before = new Set<(camera: THREE.Camera, sight: THREE.Frustum) => void>();
  /** While shaders are built everything is drawn, wherever it stands. */
  all = false;

  constructor() {
    this.group.name = 'crowds';
    this.group.matrixAutoUpdate = false;
  }

  /** `key` names the kind: the same key always means the same shapes and materials. Call what it returns to take them away. */
  join(key: string, kind: () => CrowdKind, t: Troop): () => void {
    let crowd = this.crowds.get(key);
    if (!crowd) this.crowds.set(key, crowd = new Crowd(kind(), this.group));
    return crowd.join(t);
  }

  /** For kinds whose materials go away with what made them. */
  drop(key: string): void {
    this.crowds.get(key)?.clear();
    this.crowds.delete(key);
  }

  /** Before the picture, or before a shadow map: only what `camera` sees is drawn. */
  gather(camera: THREE.Camera, shadow: boolean): void {
    this.turn.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.sight.setFromProjectionMatrix(this.turn, camera.coordinateSystem);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    if (!shadow) this.before.forEach((f) => f(camera, this.sight));
    this.crowds.forEach((crowd) => crowd.fill(this.all ? null : this.sight, shadow, this.eye));
  }

  stats(): Record<string, number> { return Object.fromEntries([...this.crowds].map(([key, c]) => [key, c.size])); }
}

export const crowds = new Crowds();
// In the built game too: the release checks ask it.
(globalThis as unknown as { __crowds?: Crowds }).__crowds = crowds;
