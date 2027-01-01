import * as THREE from 'three';
import { create } from 'zustand';
import type { World } from '@dimforge/rapier3d-compat';
import type { RapierRigidBody } from '@react-three/rapier';
import { GEN_VERSION, WATER_LEVEL } from '@/constants';
import { ItemType } from '@/types';
import { SavedList } from '@/state/savedList';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore, type LogData } from '@/state/LogStore';
import { logBodies } from '@features/building/components/Log';
import { frameOf } from '@features/building/logic/pieceFrame';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { addWaterRipple } from '@core/graphics/waterRipples';
import { seedOf } from '@features/building/logic/pieceFrame';
import { across, cornerOf, heldBy, logsFor, poling, RAFT, raftsKey, sizeOf, wayOf, type RaftLog } from './raft';

/**
 * The rafts of the world, and the player on one. A raft is one loose body: water carries it like any log
 * (looseBodies.ts). Whoever is aboard does not stand on it by the physics, they are taken along: `ride` tells
 * the Player each frame where the feet are. RaftLayer draws the rafts and gives the pushes of the pole.
 */
interface SavedRaft { id: string; gen: number; p: number[]; q: number[]; logs: RaftLog[]; manned?: boolean; /** Where the pole is stuck that holds it. */ stake?: number[] }
const numbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
/** The bed under the water here, dug or not; null where the pole does not reach one. */
const bedUnder = (x: number, z: number): number | null => {
  if (!terrainRuntime.knows(x, z)) { const y = TerrainService.getHeightAt(x, z); return WATER_LEVEL - y > RAFT.reach || y > WATER_LEVEL ? null : y; }
  for (let y = WATER_LEVEL; y >= WATER_LEVEL - RAFT.reach; y -= 0.1) if (terrainRuntime.isSolidAtWorld(x, y, z)) return y;
  return null;
};
const saved = new SavedList<SavedRaft>(raftsKey, (s) => (
  typeof s.id === 'string' && numbers(s.p, 3) && numbers(s.q, 4) && Array.isArray(s.logs) && s.logs.length > 1 && s.logs.every((l) => l && l.length > 0 && l.radius > 0 && typeof l.bark === 'string')
    ? { id: s.id, gen: s.gen ?? 0, p: s.p, q: s.q, logs: s.logs, manned: !!s.manned, stake: numbers(s.stake, 3) || numbers(s.stake, 2) ? s.stake : undefined } : null), 60);

export class RaftOut {
  body: RapierRigidBody | null = null;
  /** As it is drawn this frame. */
  object: THREE.Object3D | null = null;
  readonly size: ReturnType<typeof sizeOf>;
  /** The pole stands here in the bed and holds it; null while it lies on the raft or is in the hands. */
  stake: { x: number; z: number; bed: number } | null = null;
  constructor(readonly id: string, readonly logs: readonly RaftLog[], readonly position: readonly [number, number, number], readonly rotation: readonly [number, number, number, number]) { this.size = sizeOf(logs); }
  get live(): RapierRigidBody | null { return this.body?.isValid() ? this.body : null; }
}

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } })); };
const wood = (volume: number): void => { window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.6, volume } } })); };
const water = (kind: string, loudness: number, depth = 0.7): void => { window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind, depth, loudness } })); };
type RapierApi = { Ray: typeof import('@dimforge/rapier3d-compat').Ray };
const REACH = 3.6;
let serial = 0;

export const useRafts = create<{ list: readonly RaftOut[]; aboard: string | null }>(() => ({ list: [], aboard: null }));

class Rafts {
  /** The player on it. */
  aboard: RaftOut | null = null;
  /** Seconds aboard, the moment of the stroke, and the way wanted. */
  since = 0;
  phase = 0;
  readonly wish = new THREE.Vector3();
  /** Seconds since the pole was last wanted. */
  idle = 9;
  /** The bed is out of the pole's reach here. */
  deep = false;
  readonly feet = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly corner = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private manned: string | null = null;

  get all(): readonly RaftOut[] { return useRafts.getState().list; }
  private show(list: readonly RaftOut[]): void { useRafts.setState({ list }); }

  /** Writes down where they are now. */
  keep = (): void => {
    const n = (v: number) => +v.toFixed(3);
    const next = this.all.map((r): SavedRaft => {
      const b = r.live, p = b?.translation(), q = b?.rotation();
      return { id: r.id, gen: GEN_VERSION, logs: [...r.logs], p: (p ? [p.x, p.y, p.z] : [...r.position]).map(n), q: (q ? [q.x, q.y, q.z, q.w] : [...r.rotation]).map(n), manned: r === this.aboard || r.id === this.manned, ...(r.stake && { stake: [n(r.stake.x), n(r.stake.z), n(r.stake.bed)] }) };
    });
    if (JSON.stringify(next) !== JSON.stringify(saved.all)) saved.set(next);
  };

  bind(seed: number, worldType: string): () => void {
    // Before the list's own listener: what it writes last is where they are at that moment.
    window.addEventListener('pagehide', this.keep);
    window.addEventListener('beforeunload', this.keep);
    const release = saved.bind(seed, worldType);
    this.show(saved.all.map((s) => {
      const [x, y, z] = s.p;
      // Other land than it was left on: on top of whatever is there now.
      const up = s.gen === GEN_VERSION ? y : Math.max(TerrainService.getHeightAt(x, z), WATER_LEVEL) + 0.6;
      const raft = new RaftOut(s.id, s.logs, [x, up, z], s.q as [number, number, number, number]);
      if (s.stake && s.gen === GEN_VERSION && !s.manned) raft.stake = { x: s.stake[0], z: s.stake[1], bed: s.stake[2] ?? TerrainService.getHeightAt(s.stake[0], s.stake[1]) };
      return raft;
    }));
    this.manned = saved.all.find((s) => s.manned)?.id ?? null;
    return () => {
      this.keep();
      this.leave();
      release();
      window.removeEventListener('pagehide', this.keep);
      window.removeEventListener('beforeunload', this.keep);
      this.manned = null;
      this.show([]);
    };
  }

  /** Right click with a rope in hand on a log: it and those beside it become a raft. True when that was meant. */
  private lash(world: World, rapier: RapierApi, aimed: LogData): boolean {
    const all = Object.values(useLogStore.getState().logs);
    const at = (l: LogData) => { const b = logBodies.get(l.id), p = b?.isValid() ? b.translation() : null; return p ? [p.x, p.y, p.z] : l.position; };
    const logs = logsFor(aimed, all, at);
    if (!logs.length) return false;
    const less = RAFT.logs - logs.length;
    if (less > 0) { note(`${less === 1 ? 'One more long log' : `${['', '', 'Two', 'Three'][less]} more long logs`} beside it, and the rope makes a raft of them`); return true; }
    const b = logBodies.get(aimed.id), q = b?.isValid() ? b.rotation() : null;
    const turn = wayOf(frameOf({ position: aimed.position, rotation: q ? [q.x, q.y, q.z, q.w] : aimed.rotation }).axis);
    const mid = logs.reduce((s, l) => s.add(new THREE.Vector3(...(at(l) as [number, number, number]))), new THREE.Vector3()).divideScalar(logs.length);
    const own = logs.map(({ id, length, radius, bark, notches }): RaftLog => ({ length, radius, bark, look: seedOf(id), ...(notches && { notches }) })), { half, long, deck } = sizeOf(own);
    // Clear of the ground under all of it: the ground that is there, dug or in a cave, not the land's top.
    const ground = (x: number, z: number): number => {
      const from = mid.y + 1.2, hit = world.castRay(new rapier.Ray({ x, y: from, z }, { x: 0, y: -1, z: 0 }), 4, false, undefined, undefined, undefined, undefined,
        (c: { parent: () => { userData?: unknown } | null }) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
      return hit ? from - hit.timeOfImpact : -Infinity;
    };
    let high = mid.y;
    const p = new THREE.Vector3();
    for (const x of [-half, 0, half]) for (const y of [-long / 2, 0, long / 2]) {
      p.set(x, y, 0).applyQuaternion(turn).add(mid);
      high = Math.max(high, ground(p.x, p.z) + deck + 0.12);
    }
    mid.y = high;
    useLogStore.getState().removeLogs(logs.map((l) => l.id));
    useInventoryStore.getState().removeItem(ItemType.ROPE, 1);
    const raft = new RaftOut(`raft-${Date.now()}-${++serial}`, own, [mid.x, mid.y, mid.z], turn.toArray() as [number, number, number, number]);
    this.show([...this.all, raft]);
    this.keep();
    // Before the pack is saved without its rope.
    saved.write();
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'rope', loudness: 1 } }));
    wood(0.5);
    note(terrainRuntime.getSeaSurfaceYAtWorld(mid.x, mid.z) !== null ? 'A raft. Right click gets you aboard' : 'A raft. Right click pushes it to the water');
    return true;
  }

  private ahead(world: World, rapier: RapierApi, eye: THREE.Vector3, look: THREE.Vector3, reach: number): { type?: string; id?: string; t: number } | null {
    const hit = world.castRay(new rapier.Ray(eye, look), reach, true, undefined, undefined, undefined, undefined,
      (c: { parent: () => { userData?: unknown } | null }) => !!(c.parent()?.userData as { type?: string } | undefined)?.type);
    let first: { type?: string; id?: string; t: number } | null = hit ? { ...(hit.collider.parent()?.userData as { type?: string; id?: string }), t: hit.timeOfImpact } : null;
    // Between two logs one still looks at the raft.
    const ray = new THREE.Ray(), box = new THREE.Box3(), at = new THREE.Vector3(), turn = new THREE.Quaternion();
    for (const { id, live, size: { half, long, deck } } of this.all) {
      if (!live) continue;
      const p = live.translation(), q = live.rotation();
      turn.set(q.x, q.y, q.z, q.w).invert();
      ray.set(at.copy(eye).sub(p).applyQuaternion(turn).clone(), look.clone().applyQuaternion(turn));
      box.min.set(-half, -long / 2, -deck); box.max.set(half, long / 2, deck);
      const t = ray.intersectBox(box, at) ? at.distanceTo(ray.origin) : Infinity;
      if (t < Math.min(reach, first?.t ?? Infinity)) first = { type: 'raft', id, t };
    }
    return first;
  }
  /** The raft looked at, nothing before it. */
  aimed(world: World, rapier: RapierApi, eye: THREE.Vector3, look: THREE.Vector3): { raft: RaftOut; t: number } | null {
    const hit = this.ahead(world, rapier, eye, look, REACH), raft = hit?.type === 'raft' ? this.all.find((r) => r.id === hit.id) : undefined;
    return hit && raft ? { raft, t: hit.t } : null;
  }

  /** Right click: lash, push off, get aboard. */
  use(world: World, rapier: RapierApi, eye: THREE.Vector3, look: THREE.Vector3, inHand: unknown): boolean {
    if (this.aboard) return false;
    const hit = this.ahead(world, rapier, eye, look, REACH);
    if (hit?.type === 'log' && inHand === ItemType.ROPE) {
      const log = useLogStore.getState().logs[hit.id ?? ''];
      return !!log && this.lash(world, rapier, log);
    }
    const raft = hit?.type === 'raft' ? this.all.find((r) => r.id === hit.id) : undefined, body = raft?.live;
    if (!raft || !body) return false;
    if (this.floats(raft)) { this.board(raft, true); return true; }
    raft.stake = null;
    const flat = Math.hypot(look.x, look.z) || 1, m = body.mass();
    body.applyImpulse({ x: (look.x / flat) * 2.7 * m, y: 1.5 * m, z: (look.z / flat) * 2.7 * m }, true);
    wood(0.35);
    return true;
  }

  /** Carried by the water, not lying on the bank. */
  floats(raft: RaftOut): boolean {
    const p = raft.live?.translation(), surface = p ? terrainRuntime.getSeaSurfaceYAtWorld(p.x, p.z) : null;
    return !!p && surface !== null && p.y < surface + 0.07;
  }

  /** Sticks the pole in the bed at its corner, where that is within reach. */
  private hold(raft: RaftOut): boolean {
    const body = raft.live;
    if (!body) return false;
    const p = body.translation(), q = body.rotation(), [cx, cy] = cornerOf(raft.size);
    const at = new THREE.Vector3(cx, cy, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w)).add(p), bed = bedUnder(at.x, at.z);
    if (bed === null) return false;
    raft.stake = { x: at.x, z: at.z, bed };
    return true;
  }

  /** `step`: over to it from where one stands; without, one is on it at once (Continue). */
  private board(raft: RaftOut, step = false): void {
    this.aboard = raft;
    raft.stake = null;
    this.manned = null;
    this.since = step ? 0 : 9;
    this.phase = 0;
    this.idle = 9;
    this.wish.set(0, 0, 0);
    useRafts.setState({ aboard: raft.id });
  }
  private leave(): void { this.aboard = null; this.wish.set(0, 0, 0); this.idle = 9; useRafts.setState({ aboard: null }); }

  /** Once a frame, by the Player: where the feet are aboard, or null for one's own feet. `at` is where they are now; `off` a jump. */
  ride(dt: number, at: THREE.Vector3, x: number, z: number, off: boolean): THREE.Vector3 | null {
    if (this.manned) {
      const r = this.all.find((o) => o.id === this.manned);
      if (!r) this.manned = null;
      else if (r.live && Math.hypot(r.live.translation().x - at.x, r.live.translation().z - at.z) < 6) this.board(r);
      else if ((this.since += dt) > 20) this.manned = null;
    }
    const raft = this.aboard;
    if (!raft) return null;
    if (!raft.live || !raft.object || !this.all.includes(raft)) { this.leave(); return null; }
    if (this.since === 0) this.from.copy(at);
    this.since += dt;
    this.feet.set(0, 0, raft.size.deck + 0.02).applyQuaternion(raft.object.quaternion).add(raft.object.position);
    // The step over: up a little, and down onto the logs.
    const t = Math.min(1, this.since / 0.65);
    if (t < 1) { const y = Math.max(0, Math.sin(t * Math.PI)) * 0.25; this.feet.lerpVectors(this.from, this.feet, THREE.MathUtils.smootherstep(t, 0, 1)).y += y; }
    if (t < 1) return this.feet;
    this.wish.set(x, 0, z);
    const wants = x * x + z * z > 0.01;
    this.idle = wants ? 0 : this.idle + dt;
    const before = this.phase;
    // A push begun is finished.
    if (wants || this.phase % 1 > 0.02) this.phase += dt / RAFT.stroke;
    if (before % 1 < 0.15 && this.phase % 1 >= 0.15) { water('stroke', 0.7); addWaterRipple(this.feet.x, this.feet.z, 0.7); }
    if (!wants && Math.floor(this.phase) > Math.floor(before)) this.phase = 0;
    if (off) {
      const held = this.hold(raft);
      this.leave();
      wood(0.25);
      note(held ? 'The pole, stuck in the bed, holds the raft here' : 'Too deep for the pole to hold it: the raft goes where the water goes');
      return null;
    }
    return this.feet;
  }

  /** Before each step of the physics: the poles that hold those nobody is on, the weight aboard, and the pole in the hands. */
  push(dt: number, gravity: number): void {
    for (const r of this.all) {
      const b = r.live;
      if (!b || r === this.aboard || r.id === this.manned || b.isSleeping()) continue;
      if (!r.stake) { if (this.floats(r) && Math.hypot(b.linvel().x, b.linvel().z) < 1.2) this.hold(r); continue; }
      const p = b.translation(), q = b.rotation(), [cx, cy] = cornerOf(r.size);
      const at = this.corner.set(cx, cy, 0).applyQuaternion(this.turn.set(q.x, q.y, q.z, q.w)).add(p), v = b.velocityAtPoint(at);
      // Dragged off by something stronger than the pole.
      if (Math.hypot(r.stake.x - at.x, r.stake.z - at.z) > 1.5) { r.stake = null; continue; }
      const pull = heldBy(r.stake.x - at.x, r.stake.z - at.z, v.x, v.z), m = b.mass() * dt * 0.5;
      b.applyImpulseAtPoint({ x: pull.x * m, y: 0, z: pull.z * m }, at, true);
    }
    const raft = this.aboard, body = raft?.live;
    if (!raft || !body) return;
    const m = body.mass(), q = body.rotation(), w = body.angvel();
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
    if (this.since > 0.5) body.applyImpulseAtPoint({ x: 0, y: -RAFT.rider * gravity * dt, z: 0 }, this.feet, true);
    const p = poling(axis, this.wish.x, this.wish.z, this.phase, this.deep);
    if (!p.x && !p.z && !p.turn) return;
    body.applyImpulse({ x: p.x * m * dt, y: 0, z: p.z * m * dt }, true);
    body.setAngvel({ x: w.x, y: w.y + (p.turn - w.y) * Math.min(1, dt * 14), z: w.z }, true);
  }

  /** Q: the rope comes off, and the logs are logs again. */
  undo(raft: RaftOut): void {
    if (this.aboard === raft) { note('Step off first: a jump does it'); return; }
    const b = raft.live, t = b?.translation(), r = b?.rotation();
    const mid = t ? new THREE.Vector3(t.x, t.y, t.z) : new THREE.Vector3(...raft.position), turn = r ? new THREE.Quaternion(r.x, r.y, r.z, r.w) : new THREE.Quaternion(...raft.rotation);
    this.show(this.all.filter((o) => o !== raft));
    const at = across(raft.logs), stamp = Date.now();
    useLogStore.getState().addLogs(raft.logs.map((l, i): LogData => ({
      ...l, id: `log-${stamp}-${i}`, kind: 'log', state: 'loose', rotation: turn.toArray() as LogData['rotation'],
      position: new THREE.Vector3(at[i], 0, raft.size.deck - l.radius).applyQuaternion(turn).add(mid).toArray() as LogData['position'],
    })));
    useInventoryStore.getState().addItem(ItemType.ROPE, 1);
    this.keep();
    saved.write();
    wood(0.45);
    note('The logs are loose again, and you have the rope back');
  }

  /** Over the edge of an island. */
  lost(id: string): void { if (this.aboard?.id === id) this.leave(); this.show(this.all.filter((r) => r.id !== id)); this.keep(); }
}

export const rafts = new Rafts();
if (typeof window !== 'undefined') (window as unknown as { __rafts?: Rafts }).__rafts = rafts;
