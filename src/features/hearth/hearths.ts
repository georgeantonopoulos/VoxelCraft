import * as THREE from 'three';
import { create } from 'zustand';
import { GEN_VERSION } from '@/constants';
import { ItemType } from '@/types';
import { SavedList } from '@/state/savedList';
import { useInventoryStore } from '@/state/InventoryStore';
import { usePhysicsItemStore } from '@/state/PhysicsItemStore';
import { useWorldStore } from '@/state/WorldStore';
import { useLogStore } from '@/state/LogStore';
import { playerState } from '@core/player/PlayerState';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { inWords, tellOnce } from '@features/making/atHand';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { BODY, HEARTH, atMouth, burnDown, burning, chimneyFor, finished, hearthsKey, keepsFor, newHearth, roomFor, stoke, stonesIn, type HearthState } from './hearth';

/**
 * The hearths that stand in the world, saved per world. One begins as a
 * campfire: stones in the hand, laid round it by right click, three rounds.
 * Each step says what the next is.
 */
interface SavedHearth extends HearthState { id: string; gen: number; p: number[]; turn: number }
const num = (v: unknown, least: number, most: number): number => (Number.isFinite(v) ? Math.max(least, Math.min(most, v as number)) : least);
/** One saved hearth, or null when it cannot be read. */
export const readHearth = (s: Partial<SavedHearth>): SavedHearth | null => (
  typeof s.id === 'string' && Array.isArray(s.p) && s.p.length === 3 && s.p.every(Number.isFinite)
    ? { id: s.id, gen: s.gen ?? 0, p: s.p, turn: Number.isFinite(s.turn) ? s.turn! : 0, built: Math.round(num(s.built, 1, HEARTH.rounds)), fuel: num(s.fuel, 0, HEARTH.most), top: num(s.top, HEARTH.least, HEARTH.tallest), roof: num(s.roof, 0, HEARTH.tallest), more: Math.round(num(s.more, 0, 99)) } : null);
const saved = new SavedList<SavedHearth>(hearthsKey, readHearth, 100);

export class Hearth {
  constructor(readonly id: string, /** The ground under its fire. */ readonly at: THREE.Vector3, /** The way its mouth looks, about the upright. */ readonly turn: number, readonly state: HearthState) {}
}

/** What the world has room for (`room.ts` asks the physics; tests say it themselves). */
export interface Room {
  /** Where it can stand and which way it looks, or why not. */
  seat(ground: THREE.Vector3, eye: THREE.Vector3): { at: THREE.Vector3; turn: number } | string;
  /** The height of the uppermost roof over it, 0 for none. */
  roofOver(at: THREE.Vector3): number;
}

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: inWords(text) } })); };
const knock = (): void => { [0, 130, 300].forEach((ms, i) => setTimeout(() => window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'rock_hit', options: { pitch: 0.62 + 0.1 * i, volume: 0.4 } } })), ms)); };
const dust = (at: THREE.Vector3, up: number, strength: number): void => emitImpact({ position: at.clone().setY(at.y + up), direction: new THREE.Vector3(0, 1, 0), kind: 'stone', color: '#7d786c', strength, floorY: at.y });

export const useHearths = create<{ list: readonly Hearth[]; version: number }>(() => ({ list: [], version: 0 }));
/** Within this the ground under it can be asked (m), and within this it is worth telling what happens in it. */
const FELT = 45, HEARD = 14;
/** So long an offer to begin one stands (ms). */
const OFFERED = 9000;
let serial = 0;

const stands = (at: THREE.Vector3): boolean => terrainRuntime.isSolidAtWorld(at.x, at.y - 0.7, at.z) !== false;
/** Rock over it, as high as a chimney goes. */
const rockOver = (at: THREE.Vector3, top: number): boolean => {
  for (let up = 2; up < top + 2; up += 0.5) if (terrainRuntime.isSolidAtWorld(at.x, at.y + up, at.z)) return true;
  return false;
};
/** Nobody is walled in. */
const inTheWay = (at: THREE.Vector3, turn: number): boolean => {
  const dx = playerState.x - at.x, dz = playerState.z - at.z, c = Math.cos(turn), s = Math.sin(turn), x = dx * c - dz * s, z = dx * s + dz * c;
  if (Math.abs(x) > BODY.half + 0.32 || z < BODY.back - 0.32 || z > BODY.front + 0.32 || Math.abs(playerState.y - at.y) > 3) return false;
  note('You stand where the stones go. Step back');
  return true;
};
const count = (n: number): string => `${n} stone${n === 1 ? '' : 's'}`;

class Hearths {
  private look = 0;
  private write = 0;
  private offered = { fire: '', at: -1e9 };

  get all(): readonly Hearth[] { return useHearths.getState().list; }
  private show(list: readonly Hearth[]): void { useHearths.setState((s) => ({ list, version: s.version + 1 })); }
  private keep(now = false): void {
    const n = (v: number) => +v.toFixed(3);
    saved.set(this.all.map(({ id, at, turn, state: s }) => ({ id, gen: GEN_VERSION, p: at.toArray().map(n), turn: n(turn), built: s.built, fuel: n(s.fuel), top: s.top, roof: n(s.roof), more: s.more })));
    if (now) saved.write();
  }

  bind(seed: number, worldType: string): () => void {
    const release = saved.bind(seed, worldType);
    this.show(saved.all.map((s) => new Hearth(s.id, new THREE.Vector3(...s.p as [number, number, number]), s.turn, { built: s.built, fuel: s.fuel, top: s.top, roof: s.roof, more: s.more })));
    return () => { this.keep(true); release(); this.show([]); };
  }

  byId(id: string): Hearth | undefined { return this.all.find((h) => h.id === id); }

  private takeStones(n: number, what: string): boolean {
    const pack = useInventoryStore.getState(), has = pack.getItemCount(ItemType.STONE);
    if (has < n) { note(`${what} takes ${count(n)}: ${n - has} more`); return false; }
    pack.removeItem(ItemType.STONE, n);
    return true;
  }

  /** Stones in the hand, on a campfire. The first click only says what would come of it. */
  begin(fire: string, ground: THREE.Vector3, eye: THREE.Vector3, room: Room): void {
    if (this.offered.fire !== fire || performance.now() - this.offered.at > OFFERED) {
      this.offered = { fire, at: performance.now() };
      note(`A hearth with a chimney can stand round this fire: three rounds of ${count(HEARTH.stones)}. {use} once more to lay the first`);
      return;
    }
    if (!stands(ground)) { note('A hearth is heavy. Build it on the ground itself'); return; }
    const seat = room.seat(ground, eye);
    if (typeof seat === 'string') { note(seat); return; }
    if (!stands(seat.at)) { note('A hearth is heavy. Build it on the ground itself'); return; }
    if (rockOver(seat.at, HEARTH.least)) { note('There is rock above. The smoke wants the open sky'); return; }
    if (inTheWay(seat.at, seat.turn) || !this.takeStones(HEARTH.stones, 'A round')) return;
    usePhysicsItemStore.getState().removeItem(fire);
    useWorldStore.getState().removeEntity(fire);
    this.offered.at = -1e9;
    const hearth = new Hearth(`hearth-${Date.now()}-${++serial}`, seat.at, seat.turn, { ...newHearth(), roof: room.roofOver(seat.at) });
    this.show([...this.all, hearth]);
    this.keep(true);
    knock();
    dust(seat.at, 0.5, 0.5);
    note(`The walls stand round the fire. ${count(HEARTH.stones)} more for the shelf over it`);
  }

  /** Right click on a hearth with wood, stones or an empty hand; anything else is none of its business: one eats and hangs lamps beside it. */
  use(hearth: Hearth, hand: ItemType | string | null | undefined, room: Room): boolean {
    if (hand && hand !== ItemType.STICK && hand !== ItemType.STONE) return false;
    // A roof may have come over it since.
    hearth.state.roof = room.roofOver(hearth.at);
    this.work(hearth, hand, room);
    return true;
  }
  private work(hearth: Hearth, hand: ItemType | string | null | undefined, room: Room): void {
    const { state: s, at } = hearth;
    if (hand === ItemType.STICK) {
      if (!roomFor(s, HEARTH.stick)) { note('No more wood fits in now'); return; }
      useInventoryStore.getState().removeItem(ItemType.STICK, 1);
      this.fed(hearth, HEARTH.stick);
      return;
    }
    if (!finished(s)) {
      if (hand !== ItemType.STONE) { note('The hearth is not done yet. Go on with stones in hand'); return; }
      if (inTheWay(at, hearth.turn)) return;
      const last = s.built === HEARTH.rounds - 1, roof = s.roof, top = last ? chimneyFor(roof) : HEARTH.least;
      if (top === null) { note('That roof is too high for a chimney'); return; }
      if (last && rockOver(at, top)) { note('There is rock above. The smoke wants the open sky'); return; }
      if (!this.takeStones(HEARTH.stones, 'A round')) return;
      s.built++;
      if (last) { s.top = top; s.fuel = Math.max(s.fuel, HEARTH.first); }
      this.show([...this.all]);
      this.keep(true);
      knock();
      dust(at, last ? 1.8 : 1, 0.5);
      note(last ? `The chimney draws${roof ? ', up through the roof' : ''}. Its smoke shows the way home from far off. Sticks or a log keep it burning` : `${count(HEARTH.stones)} more, and the chimney goes up${roof ? ' through the roof' : ''}`);
      return;
    }
    if (hand === ItemType.STONE) {
      const top = chimneyFor(s.roof);
      if (top !== null && top > s.top + 0.2 && !rockOver(at, top)) {
        if (!this.takeStones(HEARTH.higher, 'To go through the roof it')) return;
        s.top = top; s.more += HEARTH.higher;
        this.show([...this.all]);
        this.keep(true);
        knock();
        note('The chimney goes up through the roof');
        return;
      }
    }
    note(this.tells(s));
  }

  /** What one sees looking in. */
  tells(s: HearthState): string {
    if (s.fuel <= 0) return 'Embers sleep under the ash. A stick or a log wakes the fire';
    return s.fuel < 120 ? 'It burns low. A log would last a good while' : 'It burns well, and the chimney draws';
  }

  private fed(hearth: Hearth, seconds: number): void {
    const { state: s } = hearth, slept = s.fuel <= 0;
    stoke(s, seconds);
    this.keep(true);
    if (slept) this.show([...this.all]);
    window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.8, volume: 0.35 } } }));
    note(slept ? `The embers catch${finished(s) ? ', and smoke climbs from the chimney' : ''}` : 'The fire takes it');
    tellOnce('hearth-warm', 'By the hearth you grow warm and dry, and what wants a burning fire can be made and cooked here');
  }

  /** Whether a piece in the arms would go into the fire here: the look has to meet the mouth (`at`), or a floor board held before the chimney went into the fire. */
  takes(hearth: Hearth | undefined, piece: Parameters<typeof keepsFor>[0], at: THREE.Vector3): boolean {
    if (!hearth || keepsFor(piece) <= 0) return false;
    const p = at.clone().sub(hearth.at).applyAxisAngle(new THREE.Vector3(0, 1, 0), -hearth.turn);
    return atMouth(p.x, p.y, p.z);
  }

  /** A carried piece goes into the fire. False when this is none of its business. */
  burnCarried(hearth: Hearth, at: THREE.Vector3): boolean {
    const logs = useLogStore.getState(), piece = logs.carriedId ? logs.logs[logs.carriedId] : undefined;
    if (!piece || !this.takes(hearth, piece, at)) return false;
    const seconds = keepsFor(piece);
    if (!roomFor(hearth.state, seconds)) { note('No more wood fits in now'); return true; }
    logs.removeLog(piece.id);
    this.fed(hearth, seconds);
    return true;
  }

  /** It comes down, and its stones lie there. */
  breakDown(hearth: Hearth, why?: string): void {
    const { at, state: s, turn } = hearth, items = usePhysicsItemStore.getState(), stones = stonesIn(s);
    this.show(this.all.filter((h) => h !== hearth));
    this.keep(true);
    for (const h of [0.3, 0.8, 1.3]) dust(at, h, 1.6);
    knock();
    for (let i = 0; i < stones; i++) {
      const a = (i / stones) * Math.PI * 2 + turn, r = 0.2 + 0.24 * (i % 3) / 2;
      items.spawnItem(ItemType.STONE, [at.x + Math.sin(a) * r, at.y + 0.35 + 0.28 * (i % s.built), at.z + Math.cos(a) * r], [Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5]);
    }
    note(why ?? 'The hearth comes down. Its stones are all there');
  }

  /** Once a frame. */
  step(dt: number): void {
    if (!this.all.length) return;
    for (const h of this.all) {
      if (!burnDown(h.state, dt)) continue;
      this.keep();
      if (h.at.distanceTo(new THREE.Vector3(playerState.x, playerState.y, playerState.z)) < HEARD) note('The hearth has burnt down to embers');
    }
    // What burns down in between is written now and then.
    if ((this.write += dt) > 8) { this.write = 0; if (this.all.some((h) => burning(h.state))) this.keep(); }
    if ((this.look += dt) < 1) return;
    this.look = 0;
    for (const h of [...this.all]) if (Math.hypot(h.at.x - playerState.x, h.at.z - playerState.z) < FELT && !stands(h.at)) this.breakDown(h, 'The ground gave way under the hearth, and it fell in');
  }
}

export const hearthsBuilt = new Hearths();
if (typeof window !== 'undefined') (window as unknown as { __hearths?: Hearths }).__hearths = hearthsBuilt;
