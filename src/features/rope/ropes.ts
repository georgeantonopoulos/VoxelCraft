import * as THREE from 'three';
import { create } from 'zustand';
import { ISO_LEVEL, GEN_VERSION } from '@/constants';
import type { CustomTool } from '@/types';
import { SavedList } from '@/state/savedList';
import { useInventoryStore } from '@/state/InventoryStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { Climber } from './climber';
import { RopeBody, type Held } from './ropeBody';
import { isHook, meets, outward, ROPE, RopeLine, tug, type HoldKind, type Land } from './rope';

/**
 * The ropes that are out in the world and what happens to each: thrown, lying,
 * pulled until it holds, climbed, left hanging, taken back. Right click is the
 * whole of it: it throws, then pulls tight, then takes hold and lets go.
 * RopeLayer steps this once a frame and draws it; Player asks `climber`.
 */
export type RopeState =
  /** In the air, its end in the hand. */ | 'thrown'
  /** Where it came down, its end in the hand. */ | 'lying'
  /** Pulled towards the hand, looking for a hold. */ | 'pulled'
  /** Holding. */ | 'held'
  /** The hold gave way: it drops, */ | 'falling'
  /** and lies there. */ | 'loose'
  /** Hauled in, on its way to the pack. */ | 'returning';

/** The land, and what stands on it for a flying hook to strike. */
export interface Around extends Land {
  strike: (from: THREE.Vector3, to: THREE.Vector3) => { at: THREE.Vector3; normal: THREE.Vector3 } | null;
  /** The land is loaded here. */
  knows: (x: number, z: number) => boolean;
  /** Trunks, boulders and the like can be felt here: only near the player. */
  solid: (x: number, z: number) => boolean;
}

/** From the middle of the hook to where its rope is tied, and to its flints (m, along the shaft). */
const TAIL = -0.42, FLINT = 0.3;
/** The shaft lies this far over the ground, its flint in it. */
const LIFT = 0.07;
/** Friction of a hook on the ground: it lies still on slopes up to about 42 degrees. */
const GRATES = 0.9;
const PULL_SPEED = 3.4, FLIGHT_STEP = 1 / 120, LONGEST_FLIGHT = 6;
/** How far the hand takes a hook lying about, and how near the eye must pass a rope to mean it (m). */
const TAKE_REACH = 4, OFF_ROPE = 0.32, OFF_HOOK = 0.45;

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } })); };
const touch = (): boolean => useSettingsStore.getState().inputMode === 'touch';
/** Said once, the first time it is needed. */
const told = new Set<string>();
const tellOnce = (what: string, text: string): boolean => {
  const key = `vc-rope-told-${what}`;
  if (told.has(key)) return false;
  told.add(key);
  try {
    if (window.localStorage.getItem(key)) return false;
    window.localStorage.setItem(key, '1');
  } catch { /* storage blocked: said again the next time the game is opened */ }
  note(text);
  return true;
};
const creak = (loudness: number): void => { window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'rope', loudness } })); };
const clink = (volume: number): void => { window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'rock_hit', options: { pitch: 1.75, volume } } })); };

const Y = new THREE.Vector3(0, 1, 0);
let serial = 0;

export class RopeOut {
  readonly key = `rope-${++serial}`;
  state: RopeState = 'thrown';
  /** The hook's flints, and how it lies. */
  readonly at = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly speed = new THREE.Vector3();
  readonly body = new RopeBody();
  hold: HoldKind | null = null;
  /** Out of the ground where it lies, and towards the hand. */
  readonly out = new THREE.Vector3(0, 1, 0);
  readonly pull = new THREE.Vector3(1, 0, 0);
  /** Seconds in this state. */
  age = 0;
  path: THREE.Vector3[] = [];
  gone = 0;
  paid = 1;
  slack = 0;
  touched = 0;
  spin = 0;
  /** Looks in a row that found nothing where it holds: what stands there may be made anew this moment. */
  doubts = 0;
  /** Its rope was laid once: after a reload that waits for the land. */
  laid = true;
  /** Where its foot hung when it was saved. */
  foot: THREE.Vector3 | null = null;

  constructor(readonly tool: CustomTool) {}

  /** Where the rope is tied. */
  tail(out = new THREE.Vector3()): THREE.Vector3 { return out.set(0, TAIL - FLINT, 0).applyQuaternion(this.turn).add(this.at).addScaledVector(this.out, LIFT); }
  /** The middle of the tool. */
  middle(out = new THREE.Vector3()): THREE.Vector3 { return out.set(0, -FLINT, 0).applyQuaternion(this.turn).add(this.at).addScaledVector(this.out, LIFT); }
  become(state: RopeState): void { this.state = state; this.age = 0; this.body.wake(); }
}

/** What the hands are doing, for the buttons and the held item. */
export const useRopeHands = create<{ hands: 'none' | 'thrown' | 'gripped'; list: RopeOut[] }>(() => ({ hands: 'none', list: [] }));

interface SavedRope { id: string; gen: number; tool: CustomTool; /** Missing: it was not holding, and belongs in the pack. */ at?: number[]; out?: number[]; pull?: number[]; foot?: number[]; hold?: HoldKind }
export const ropesKey = (seed: number, worldType: string): string => `vc-ropes-v1-${seed}:${worldType}`;
const triple = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
/** How near a hook must be (m) for what it hangs on to be asked whether it still stands. */
const FELT = 40;

const saved = new SavedList<SavedRope>(ropesKey, (s) => (
  typeof s.id === 'string' && s.tool && typeof s.tool.id === 'string' && isHook(s.tool)
    ? { id: s.id, gen: s.gen ?? 0, tool: s.tool, ...(s.gen === GEN_VERSION && triple(s.at) && triple(s.out) && triple(s.pull) ? { at: s.at, out: s.out, pull: s.pull, hold: s.hold ?? 'edge', foot: triple(s.foot) ? s.foot : s.at } : {}) }
    : null), 40);
const rounded = (v: THREE.Vector3): number[] => v.toArray().map((n) => +n.toFixed(3));

class Ropes {
  readonly climber = new Climber();
  around: Around | null = null;
  /** The one whose end is in the hands. */
  inHand: RopeOut | null = null;
  /** The middle of the player's body, and where the rope is seen to be held. */
  readonly body = new THREE.Vector3();
  readonly hand = new THREE.Vector3();
  private back: CustomTool[] = [];
  private climbedAt = 0;
  /** Told that it is all out. */
  private ended = false;
  private look = 0;
  private readonly held: Held = { tail: new THREE.Vector3(), hand: null };
  private readonly s = { a: new THREE.Vector3(), b: new THREE.Vector3(), n: new THREE.Vector3(), m: new THREE.Matrix4(), q: new THREE.Quaternion() };

  get all(): readonly RopeOut[] { return useRopeHands.getState().list; }
  private show(list: readonly RopeOut[] = this.all): void {
    useRopeHands.setState({ list: [...list], hands: !this.inHand || this.inHand.state === 'returning' ? 'none' : this.climber.line ? 'gripped' : 'thrown' });
  }

  bind(seed: number, worldType: string): () => void {
    const release = saved.bind(seed, worldType), list: RopeOut[] = [];
    for (const s of saved.all) {
      if (!s.at) { this.back.push(s.tool); continue; }
      // Saved a moment apart, it could be in the pack as well.
      if (useInventoryStore.getState().customTools[s.tool.id]) useInventoryStore.getState().removeCustomTool(s.tool.id);
      const r = new RopeOut(s.tool);
      r.state = 'held'; r.hold = s.hold!; r.laid = false;
      r.at.fromArray(s.at); r.out.fromArray(s.out!); r.pull.fromArray(s.pull!); r.foot = new THREE.Vector3().fromArray(s.foot!);
      this.settle(r);
      r.body.gather(r.tail());
      list.push(r);
    }
    this.show(list);
    return () => { this.keep(); release(); this.climber.letGo(); this.inHand = null; this.back = []; this.show([]); };
  }

  /** What stands in the world now is what is kept. */
  private keep(): void {
    saved.set([
      ...this.back.map((tool) => ({ id: tool.id, gen: GEN_VERSION, tool })),
      ...this.all.map((r) => (r.state === 'held'
        ? { id: r.tool.id, gen: GEN_VERSION, tool: r.tool, hold: r.hold!, at: rounded(r.at), out: rounded(r.out), pull: rounded(r.pull), foot: rounded(r.laid ? r.body.foot : r.foot ?? r.at) }
        : { id: r.tool.id, gen: GEN_VERSION, tool: r.tool })),
    ]);
  }

  /** How it lies: the shaft along the pull, its head away from it, a flint into the ground. */
  private settle(r: RopeOut): void {
    const { m, a, b, n } = this.s;
    // Up the shaft: away from the hand, along the ground.
    a.copy(r.pull).negate().addScaledVector(r.out, r.pull.dot(r.out));
    if (a.lengthSq() < 0.01) a.set(r.out.y, -r.out.x, 0);
    a.normalize();
    // The side its flint is bound to goes down.
    const side = r.tool.attachments.side_right === undefined ? 1 : -1;
    b.copy(r.out).multiplyScalar(side);
    n.crossVectors(b, a);
    r.turn.setFromRotationMatrix(m.makeBasis(b, a, n));
  }

  /** Throws the hook from the pack where the eye looks. */
  throw(tool: CustomTool, eye: THREE.Vector3, dir: THREE.Vector3): void {
    if (this.inHand || !this.around) return;
    const r = new RopeOut(tool), { s } = this;
    r.at.copy(eye).addScaledVector(dir, 0.5);
    if (this.around.density(r.at.x, r.at.y, r.at.z) > ISO_LEVEL) r.at.copy(eye);
    // Aimed as a practised arm would: high enough to pass where the eye looks.
    const t0 = meets(this.around, eye, s.a.copy(eye).addScaledVector(dir, 13), 0.2);
    const far = t0 === null ? 12 : Math.max(3, t0 * 13);
    let t = far / ROPE.throwSpeed;
    for (let i = 0; i < 6; i++) {
      r.speed.copy(dir).multiplyScalar(far / t).addScaledVector(Y, 0.5 * ROPE.gravity * t);
      t *= THREE.MathUtils.clamp(r.speed.length() / ROPE.throwSpeed, 0.8, 1.25);
    }
    r.speed.setLength(ROPE.throwSpeed);
    r.pull.copy(dir).negate();
    r.body.gather(this.hand);
    this.inHand = r;
    useInventoryStore.getState().removeCustomTool(tool.id);
    this.show([...this.all, r]);
    this.keep();
    // At once, before the pack is saved without it: a tab that dies in between must not lose it. (Coming home it is the other way round: the pack is written first.)
    saved.write();
  }

  /** Right click with a rope in the hands, or near one that hangs. Returns whether it was for the rope. */
  use(eye: THREE.Vector3, dir: THREE.Vector3): boolean {
    const r = this.inHand;
    if (r) {
      if (r.state === 'lying') this.tighten(r);
      else if (r.state === 'held') this.letGo();
      return true;
    }
    const near = this.aimed(eye, dir, ROPE.reach);
    if (!near || near.rope.state !== 'held') return false;
    this.grip(near.rope);
    return true;
  }

  private tighten(r: RopeOut): void {
    if (!this.around) return;
    const found = tug(r.at, this.s.a.copy(this.body).setY(this.body.y + ROPE.grip), this.around);
    r.path = found.path; r.hold = found.hold; r.gone = 0;
    r.become('pulled');
    this.show();
    creak(0.6);
  }

  private grip(r: RopeOut): void {
    if (!this.around) return;
    this.climber.grip(this.anchorOf(r), this.body, this.around);
    this.climbedAt = 0;
    this.inHand = r;
    r.body.wake();
    this.show();
    creak(0.7);
  }

  /** Where the weight hangs from: just over the ground at the flint. */
  private anchorOf(r: RopeOut): THREE.Vector3 { return this.s.b.copy(r.at).addScaledVector(r.out, 0.1); }

  letGo(): void {
    this.climber.letGo();
    if (!this.inHand) return;
    this.inHand.body.wake();
    this.inHand = null;
    this.show();
    this.keep();
  }

  /** The nearest rope the eye rests on, how far along the look, and how far beside it. */
  aimed(eye: THREE.Vector3, dir: THREE.Vector3, reach: number): { rope: RopeOut; t: number; off: number } | null {
    let best: { rope: RopeOut; t: number; off: number } | null = null;
    const { a } = this.s;
    const look = (rope: RopeOut, p: THREE.Vector3, most: number) => {
      const t = a.copy(p).sub(eye).dot(dir), far = a.length();
      if (t < -0.2 || far > reach) return;
      const off = Math.sqrt(Math.max(0, far * far - t * t));
      if (off < most && (!best || off + t * 0.1 < best.off + best.t * 0.1)) best = { rope, t: Math.max(0, t), off };
    };
    for (const rope of this.all) {
      if (rope.state === 'thrown' || rope.state === 'returning') continue;
      look(rope, rope.at, OFF_HOOK);
      const { at } = rope.body;
      for (let i = 0; i < at.length - 1; i++) for (const k of [0, 0.5]) look(rope, this.s.b.copy(at[i]).lerp(at[i + 1], k), OFF_ROPE);
    }
    return best;
  }

  /** Q: shaken loose and hauled in, wherever its hook is. */
  takeBack(r: RopeOut): void {
    if (r.state === 'returning' || r.state === 'thrown') return;
    if (this.inHand === r) { this.climber.letGo(); this.inHand = null; }
    r.speed.set(0, r.state === 'held' ? 2.2 : 1.2, 0).addScaledVector(r.out, 1);
    r.become('returning');
    this.show();
    this.keep();
    creak(0.4);
  }

  /** Within reach of the hand on this look, or what is in the hand already. */
  forTaking(eye: THREE.Vector3, dir: THREE.Vector3): { rope: RopeOut; t: number; off: number } | null {
    return this.aimed(eye, dir, TAKE_REACH) ?? (this.inHand && this.inHand.state !== 'thrown' && this.inHand.state !== 'returning' ? { rope: this.inHand, t: TAKE_REACH, off: 1 } : null);
  }

  private home(r: RopeOut): void {
    if (this.inHand === r) this.inHand = null;
    this.show(this.all.filter((o) => o !== r));
    this.give(r.tool);
    this.keep();
    window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: 'tool', fromGround: false } }));
  }

  /** Into the pack; into the hand only where nothing else is. */
  private give(tool: CustomTool): void {
    const inv = useInventoryStore.getState();
    if (inv.customTools[tool.id]) return;
    const kept = inv.inventorySlots[inv.selectedSlotIndex];
    inv.addCustomTool(tool);
    const now = useInventoryStore.getState(), slot = kept ? now.inventorySlots.indexOf(kept) : -1;
    if (slot >= 0) now.setSelectedSlotIndex(slot);
  }

  /** Once a frame, after the player has moved. */
  step(dt: number, busy: boolean): void {
    const land = this.around;
    if (!land) return;
    for (const tool of this.back.splice(0)) { this.give(tool); this.keep(); }
    // Over the edge or leapt off: the climber let go by itself.
    if (this.inHand?.state === 'held' && (!this.climber.line || busy)) this.letGo();
    // Carried off further than the rope is long: let go of what holds, haul in what does not.
    if (this.inHand && this.body.distanceTo(this.inHand.at) > ROPE.length + 1.5) {
      if (this.inHand.state === 'held') this.letGo(); else this.takeBack(this.inHand);
    }
    if (this.climber.hanging && this.climber.climbed - this.climbedAt > 0.55) { this.climbedAt = this.climber.climbed; creak(0.45); }

    if (this.climber.atEnd && !this.ended) note(touch() ? 'That is all the rope. Jump lets go' : 'That is all the rope. Jump to let go');
    this.ended = this.climber.line !== null && (this.ended || this.climber.atEnd);

    this.look += dt;
    const check = this.look > 1;
    if (check) this.look = 0;
    for (const r of [...this.all]) {
      r.age += dt;
      if (r.state === 'thrown' || r.state === 'falling') this.fly(r, dt, land);
      else if (r.state === 'pulled') this.drag(r, dt);
      else if (r.state === 'returning') this.haul(r, dt, land);
      else if (check && this.body.distanceTo(r.at) < 60 && land.knows(r.at.x, r.at.z)) {
        if (r.laid) r.body.feel(land);
        this.test(r, land);
      }
      if (this.all.includes(r)) this.drape(r, dt, land);
    }
  }

  /** Is what it holds on to still there? */
  private test(r: RopeOut, land: Around): void {
    if (r.state !== 'held' && r.state !== 'loose') return;
    const p = this.s.a.copy(r.at).addScaledVector(r.out, -0.25), ground = land.density(p.x, p.y, p.z) > ISO_LEVEL - 0.02;
    /** Far off nothing can be felt (standing stones are solid only near the eye): then it is taken to be there. */
    const on = this.body.distanceTo(r.at) < FELT && land.solid(r.at.x, r.at.z) ? land.thing(r.at.x, r.at.y, r.at.z) : 'fixed';
    const well = r.state === 'loose' ? ground || on !== null : r.hold === 'upright' ? on === 'fixed' : ground;
    r.doubts = well ? 0 : r.doubts + 1;
    if (r.doubts < (r.hold === 'edge' || r.hold === 'earth' ? 1 : 3)) return;
    r.doubts = 0;
    if (r.state === 'held') {
      const mine = this.inHand === r;
      if (mine) { this.climber.letGo(); this.inHand = null; }
      note(mine ? 'The ground gave way under the hook' : 'A hook has lost its hold');
    }
    r.speed.set(0, 0, 0);
    r.touched = 0;
    r.hold = null;
    r.become('falling');
    this.show();
    this.keep();
  }

  private fly(r: RopeOut, dt: number, land: Around): void {
    const { a, b, n, q } = this.s, mine = r.state === 'thrown';
    for (let left = Math.min(dt, 0.1); left > 0; left -= FLIGHT_STEP) {
      const h = Math.min(left, FLIGHT_STEP);
      r.speed.y -= ROPE.gravity * h;
      if (mine) {
        // At the end of the rope it goes no further.
        a.copy(r.at).sub(this.hand);
        const far = a.length();
        if (far > ROPE.length - 0.4) { a.divideScalar(far); const away = r.speed.dot(a); if (away > 0) r.speed.addScaledVector(a, -away); }
      }
      b.copy(r.at).addScaledVector(r.speed, h);
      const t = meets(land, r.at, b, 0.1), hit = land.strike(r.at, b);
      if (t === null && !hit) { r.at.copy(b); r.spin = Math.min(1, r.spin + h * 5); continue; }
      if (hit && (t === null || hit.at.distanceToSquared(r.at) < r.at.distanceToSquared(b) * t * t)) { n.copy(hit.normal); r.at.copy(hit.at); }
      else { r.at.lerp(b, t!); outward(land, r.at, n); }
      if (r.touched === 0) clink(0.35);
      r.touched += h;
      r.at.addScaledVector(n, 0.03);
      const into = Math.max(0, -r.speed.dot(n));
      r.speed.addScaledVector(n, -r.speed.dot(n));
      // Flints and shaft drag over the ground: harder pressed, harder held.
      const along = r.speed.length();
      r.speed.multiplyScalar(Math.max(0, 1 - (GRATES * into) / Math.max(along, 1e-6)));
      if (into > 1.5) r.speed.addScaledVector(n, into * 0.16);
      r.out.lerp(n, 0.3).normalize();
      if (into < 1.5 && n.y > 0.5 && r.speed.lengthSq() < 0.02) { r.age = LONGEST_FLIGHT + 1; break; }
    }
    if (mine) r.pull.copy(this.hand).sub(r.at).normalize();
    if (r.touched > 0) { q.copy(r.turn); this.settle(r); r.turn.copy(q.slerp(r.turn, 1 - Math.exp(-dt / 0.07))); }
    else {
      // Head first, turning over on the way.
      a.copy(r.speed).normalize();
      q.setFromUnitVectors(Y, a);
      r.turn.slerp(q, 1 - Math.exp(-dt / 0.05));
    }
    if (r.age < LONGEST_FLIGHT) return;
    if (!mine) {
      // Still in the air after all that time: over the void there is no ground to look for it on.
      const lies = land.density(r.at.x, r.at.y - 0.3, r.at.z) > ISO_LEVEL - 0.02 || land.density(r.at.x - r.out.x * 0.25, r.at.y - r.out.y * 0.25, r.at.z - r.out.z * 0.25) > ISO_LEVEL - 0.02 || land.thing(r.at.x, r.at.y, r.at.z) !== null;
      if (lies) r.become('loose'); else this.home(r);
      return;
    }
    r.become('lying');
    this.show();
    tellOnce('pull', touch() ? 'Tap Pull to pull it tight' : 'Right click again to pull it tight');
  }

  private drag(r: RopeOut, dt: number): void {
    const { a } = this.s;
    r.gone += dt * PULL_SPEED;
    let left = r.gone, i = 1;
    for (; i < r.path.length; i++) {
      const far = r.path[i].distanceTo(r.path[i - 1]);
      if (left <= far) { r.at.copy(r.path[i - 1]).lerp(r.path[i], left / Math.max(far, 1e-6)); break; }
      left -= far;
    }
    if (this.around) r.out.lerp(outward(this.around, r.at, a), 1 - Math.exp(-dt / 0.08)).normalize();
    r.pull.copy(this.hand).sub(r.at).normalize();
    this.settle(r);
    if (i < r.path.length || r.age < 0.25) return;
    if (r.hold) {
      clink(0.5);
      r.become('held');
      this.grip(r);
      const up = r.at.y > this.body.y + 2.2;
      if (up) tellOnce('climb', touch() ? 'It holds. Push forward to climb, Jump lets go' : 'It holds. Walk forward to climb, jump to let go');
      else if (!tellOnce('down', touch() ? 'It holds. Step off an edge and pull back to climb down' : 'It holds. Step off an edge and walk backwards to climb down')) note('It holds');
      this.keep();
      return;
    }
    note('It slid off. Throw it over an edge, past a tree or into soil');
    r.speed.copy(r.pull).multiplyScalar(2);
    r.become('returning');
    this.show();
  }

  private haul(r: RopeOut, dt: number, land: Around): void {
    const { a, n } = this.s;
    a.copy(this.hand).sub(r.at);
    const far = a.length();
    if (far < 0.9 || r.age > 4) { this.home(r); return; }
    a.divideScalar(far);
    // The rope pulls, the ground is slid over.
    const fast = Math.min(13, 4 + r.age * 9);
    r.speed.y -= ROPE.gravity * 0.7 * dt;
    r.speed.lerp(a.multiplyScalar(fast), 1 - Math.exp(-dt * (1.5 + r.age * 5)));
    r.at.addScaledVector(r.speed, Math.min(dt, 0.05));
    for (let i = 0; i < 8 && land.density(r.at.x, r.at.y, r.at.z) > ISO_LEVEL; i++) r.at.addScaledVector(outward(land, r.at, n), 0.08);
    this.s.q.setFromUnitVectors(Y, n.copy(this.hand).sub(r.at).normalize().negate());
    r.turn.slerp(this.s.q, 1 - Math.exp(-dt / 0.08));
  }

  /** The rope follows its hook and the hand. */
  private drape(r: RopeOut, dt: number, land: Around): void {
    const { held } = this;
    if (this.body.distanceTo(r.at) > 70 || !land.knows(r.at.x, r.at.z)) return;
    r.tail(held.tail);
    if (!r.laid) {
      // Over the same corners as when it was left.
      if (!land.knows(r.foot!.x, r.foot!.z)) return;
      const line = new RopeLine(held.tail.clone());
      line.take(r.foot!, land);
      r.body.lay([held.tail, ...line.bends, r.foot!]);
      r.laid = true;
    }
    held.hand = null; held.tight = undefined; held.paid = undefined;
    if (r.state === 'returning') { held.hand = this.hand; held.paid = held.tail.distanceTo(this.hand) * 1.03; }
    else if (this.inHand === r) {
      held.hand = this.hand;
      const line = this.climber.line;
      if (r.state === 'held' && line) {
        // Corners the shaft itself already reaches over are not bends of the rope.
        held.tight = { bends: line.bends.filter((p) => p.distanceTo(held.tail) > 0.4), out: line.out };
      } else {
        const far = held.tail.distanceTo(this.hand);
        r.slack += ((r.state === 'pulled' ? 0.02 : 0.9) - r.slack) * (1 - Math.exp(-dt / (r.state === 'pulled' ? 0.1 : 0.4)));
        r.paid = Math.min(ROPE.length, r.state === 'pulled' ? far + r.slack : Math.max(r.paid, far + r.slack));
        held.paid = r.paid;
      }
    }
    r.body.step(dt, held, land);
  }
}

export const ropes = new Ropes();
export { tellOnce as tellOfRope, touch as byTouch };
if (typeof window !== 'undefined') (window as unknown as { __ropes?: Ropes }).__ropes = ropes;
