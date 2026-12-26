import * as THREE from 'three';
import { create } from 'zustand';
import { GEN_VERSION } from '@/constants';
import { ItemType } from '@/types';
import { SavedList } from '@/state/savedList';
import { useInventoryStore } from '@/state/InventoryStore';
import { edgeAhead, hangs, LADDER, LadderClimber, type Edge, type Hanging, type Rung } from './ladder';
import { ropes } from './ropes';

/**
 * The rope ladders that hang in the world. What is kept of one is where it is
 * pegged and which way it goes; how it hangs is asked of the land, again
 * whenever that is near, so it follows what is dug and set down under it.
 */
interface SavedLadder { id: string; gen: number; peg: number[]; way: [number, number]; lip: number }
export const laddersKey = (seed: number, worldType: string): string => `vc-ladders-v1-${seed}:${worldType}`;
const saved = new SavedList<SavedLadder>(laddersKey, (s) => (
  typeof s.id === 'string' && Array.isArray(s.peg) && s.peg.length === 3 && s.peg.every(Number.isFinite) && Array.isArray(s.way) && s.way.length === 2 && s.way.every(Number.isFinite)
    ? { id: s.id, gen: s.gen ?? 0, peg: s.peg, way: s.way, lip: Number.isFinite(s.lip) ? s.lip! : LADDER.back } : null), 400);

export class LadderOut implements Hanging {
  line: readonly Rung[] = [];
  grounded = true;
  /** Which way it hangs now: drawn anew when this changes. */
  version = 0;
  constructor(readonly id: string, readonly edge: Edge) {}
}

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } })); };
const creak = (loudness: number): void => { window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'rope', loudness } })); };
/** How near the land has to be for a ladder to be hung or looked at again, and how near the look must pass to mean it (m). */
const FELT = 45, REACH = 4, OFF = 0.3;
let serial = 0;
/** Ground enough under the pegs. */
const holds = (land: { density: (x: number, y: number, z: number) => number }, { peg }: Edge): boolean => land.density(peg.x, peg.y - 0.3, peg.z) >= 0.48;

export const useLadders = create<{ list: readonly LadderOut[] }>(() => ({ list: [] }));

class Ladders {
  readonly climber = new LadderClimber();
  private look = 1;
  private heard = 0;
  /** Kept from before the land changed: for the pack. */
  private back = 0;

  get all(): readonly LadderOut[] { return useLadders.getState().list; }
  private show(list: readonly LadderOut[]): void { useLadders.setState({ list }); }
  private keep(): void {
    const n = (v: number) => +v.toFixed(3);
    saved.set(this.all.map(({ id, edge: e }) => ({ id, gen: GEN_VERSION, peg: e.peg.toArray().map(n), way: [n(e.x), n(e.z)], lip: n(e.lip) })));
  }

  bind(seed: number, worldType: string): () => void {
    const release = saved.bind(seed, worldType);
    // On land that has changed since, no edge is where it was: back into the pack.
    const stay = saved.all.filter((s) => s.gen === GEN_VERSION);
    this.back = saved.all.length - stay.length;
    this.show(stay.map((s) => new LadderOut(s.id, { peg: new THREE.Vector3().fromArray(s.peg), x: s.way[0], z: s.way[1], lip: s.lip })));
    return () => { this.climber.letGo(); release(); this.back = 0; this.show([]); };
  }

  /** Those one could climb from here. */
  near(at: THREE.Vector3): readonly LadderOut[] {
    const { all } = this;
    return all.length ? all.filter((l) => l.line.length > 1 && Math.hypot(l.edge.peg.x - at.x, l.edge.peg.z - at.z) < LADDER.length + 1.5) : all;
  }

  edgeFrom(x: number, y: number, z: number, wayX: number, wayZ: number): Edge | null { return ropes.around && edgeAhead(ropes.around, new THREE.Vector3(x, y, z), wayX, wayZ); }

  /** Right click with a ladder in the hand: over the edge one stands at. */
  letDown(look: THREE.Vector3): boolean {
    const land = ropes.around;
    if (!land) return false;
    const flat = Math.hypot(look.x, look.z);
    const edge = flat > 0.05 ? this.edgeFrom(ropes.body.x, ropes.body.y - 0.8, ropes.body.z, look.x / flat, look.z / flat) : null;
    if (!edge) { note('Stand at an edge and look over it: the ladder hangs from there'); return false; }
    if (land.loose(edge.peg.x, edge.peg.y - 0.3, edge.peg.z)) { note('Pegs do not hold in sand or snow'); return false; }
    if (!holds(land, edge)) { note('The ground is too thin here to hold the pegs'); return false; }
    const ladder = new LadderOut(`ladder-${Date.now()}-${++serial}`, edge), hung = hangs(land, edge);
    ladder.line = hung.line;
    ladder.grounded = hung.grounded;
    useInventoryStore.getState().removeItem(ItemType.LADDER, 1);
    this.show([...this.all, ladder]);
    this.keep();
    // Before the pack is saved without it.
    saved.write();
    creak(1);
    note(hung.grounded ? 'It holds. Walk off the edge to climb down, and towards the rock to climb up' : 'It holds, but it does not reach the ground');
    return true;
  }

  /** The ladder the eye rests on. */
  aimed(eye: THREE.Vector3, dir: THREE.Vector3): { ladder: LadderOut; t: number; off: number; at: THREE.Vector3 } | null {
    let best: { ladder: LadderOut; t: number; off: number; at: THREE.Vector3 } | null = null;
    const p = new THREE.Vector3();
    // Not the one that is climbed: whoever gathers something from the rock would roll it up under their own feet.
    for (const ladder of this.near(eye)) if (ladder !== this.climber.on) for (const r of ladder.line) {
      const { peg, x, z } = ladder.edge;
      p.set(peg.x + x * r.out, r.y, peg.z + z * r.out).sub(eye);
      const t = p.dot(dir), off = Math.sqrt(Math.max(0, p.lengthSq() - t * t));
      if (t > 0 && t < REACH && off < OFF && (!best || off + t * 0.1 < best.off + best.t * 0.1)) best = { ladder, t, off, at: p.clone().add(eye).add(new THREE.Vector3(x * 0.08, 0.08, z * 0.08)) };
    }
    return best;
  }

  /** Q: rolled up again. */
  takeUp(ladder: LadderOut): void {
    if (this.climber.on === ladder) this.climber.letGo();
    this.show(this.all.filter((l) => l !== ladder));
    useInventoryStore.getState().addItem(ItemType.LADDER, 1);
    this.keep();
    creak(0.6);
    window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: 'tool', fromGround: false } }));
  }

  /** Once a frame, after the player has moved. */
  step(dt: number): void {
    if (this.back) { useInventoryStore.getState().addItem(ItemType.LADDER, this.back); this.back = 0; this.keep(); }
    const { on, gone } = this.climber;
    if (!on) this.heard = 0;
    else if (gone - this.heard > LADDER.rung * 2) { this.heard = gone; creak(0.3); }
    if ((this.look += dt) < 1) return;
    this.look = 0;
    const land = ropes.around;
    if (!land) return;
    for (const l of [...this.all]) {
      const { peg, x, z, lip } = l.edge;
      if (Math.hypot(peg.x - ropes.body.x, peg.z - ropes.body.z) > FELT || !land.knows(peg.x, peg.z) || !land.knows(peg.x + x * lip, peg.z + z * lip)) continue;
      if (!holds(land, l.edge)) { note('The ground gave way under a ladder. You have it back'); this.takeUp(l); continue; }
      const { line, grounded } = hangs(land, l.edge);
      l.grounded = grounded;
      if (line.length === l.line.length && line.every((r, i) => Math.abs(r.out - l.line[i].out) + Math.abs(r.y - l.line[i].y) < 0.02)) continue;
      l.line = line;
      l.version++;
    }
  }
}

export const ladders = new Ladders();
if (typeof window !== 'undefined') (window as unknown as { __ladders?: Ladders }).__ladders = ladders;
