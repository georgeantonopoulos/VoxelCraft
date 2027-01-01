import * as THREE from 'three';
import { create } from 'zustand';
import { GEN_VERSION } from '@/constants';
import { ItemType } from '@/types';
import { SavedList } from '@/state/savedList';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore, type MaterialId } from '@/state/MaterialsStore';
import { usePhysicsItemStore } from '@/state/PhysicsItemStore';
import { useWorldStore } from '@/state/WorldStore';
import { useLogStore } from '@/state/LogStore';
import { playerState } from '@core/player/PlayerState';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { gain, inWords, tellOnce } from '@features/making/atHand';
import { amountOf } from '@features/making/makings';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { KILN, KILN_RADIUS, barsFrom, burn, charge, burnsFor, closed, feed, fill, hot, kilnsKey, newKiln, raise, roomForWood, type KilnState } from './kiln';

/**
 * The kilns that stand in the world, saved per world. A kiln begins as a
 * campfire with a bag of earth beside it: the first round of wall takes the
 * fire's place. All of it is one button, and each step says what the next is.
 */
interface SavedKiln extends KilnState { id: string; gen: number; p: number[]; turn: number }
const num = (v: unknown, most: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(most, v as number)) : 0);
/** One saved kiln, or null when it cannot be read. */
export const readKiln = (s: Partial<SavedKiln>): SavedKiln | null => (
  typeof s.id === 'string' && Array.isArray(s.p) && s.p.length === 3 && s.p.every(Number.isFinite)
    ? { id: s.id, gen: s.gen ?? 0, p: s.p, turn: Number.isFinite(s.turn) ? s.turn! : 0, built: Math.max(1, Math.round(num(s.built, KILN.rounds))),
      fuel: num(s.fuel, KILN.most), heat: num(s.heat, 1), sand: Math.floor(num(s.sand, KILN.sand)), melt: num(s.melt, 1), glass: Math.floor(num(s.glass, KILN.sand)), ore: Math.floor(num(s.ore, KILN.bars)), bronze: Math.floor(num(s.bronze, KILN.bars)) } : null);
const saved = new SavedList<SavedKiln>(kilnsKey, readKiln, 200);

export class Kiln {
  /** Seconds since the last clay was put on, while it still dries. */
  fresh = 1e3;
  /** When it was said what metal would go in (page time). */
  offered = -1e9;
  constructor(readonly id: string, /** The ground under its middle. */ readonly at: THREE.Vector3, /** The way its mouth looks, about the upright. */ readonly turn: number, readonly state: KilnState) {}
}

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: inWords(text) } })); };
const sound = (kind: 'clay' | 'sand' | 'glass' | 'copper', loudness = 1): void => { window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind, loudness } })); };
const clods = (at: THREE.Vector3, strength: number): void => emitImpact({ position: at, direction: new THREE.Vector3(0, 1, 0), kind: 'earth', color: '#6b5a45', strength, floorY: at.y - 0.4 });

/** `version` counts what is seen from outside (rounds of wall, coming and going). */
export const useKilns = create<{ list: readonly Kiln[]; version: number }>(() => ({ list: [], version: 0 }));
/** Within this the ground under it can be asked (m), and within this it is worth telling what happens in it. */
const FELT = 45, HEARD = 25;
let serial = 0;

/** Solid land under it, as far as that is known. */
const stands = (at: THREE.Vector3): boolean => terrainRuntime.isSolidAtWorld(at.x, at.y - 0.7, at.z) !== false;
/** Nobody is walled in. */
const inTheWay = (at: THREE.Vector3): boolean => {
  if (Math.hypot(playerState.x - at.x, playerState.z - at.z) > KILN_RADIUS + 0.34 || Math.abs(playerState.y - at.y) > 3) return false;
  note('You stand where the wall goes. Step back');
  return true;
};
const scoops = (n: number): string => `${n} scoop${n === 1 ? '' : 's'}`;

class Kilns {
  private look = 0;
  private write = 0;

  get all(): readonly Kiln[] { return useKilns.getState().list; }
  private show(list: readonly Kiln[]): void { useKilns.setState((s) => ({ list, version: s.version + 1 })); }
  private keep(now = false): void {
    const n = (v: number) => +v.toFixed(3);
    saved.set(this.all.map(({ id, at, turn, state: s }) => ({ id, gen: GEN_VERSION, p: at.toArray().map(n), turn: n(turn), built: s.built, fuel: n(s.fuel), heat: n(s.heat), sand: s.sand, melt: n(s.melt), glass: s.glass, ore: s.ore, bronze: s.bronze })));
    if (now) saved.write();
  }

  bind(seed: number, worldType: string): () => void {
    const release = saved.bind(seed, worldType);
    // Already set on the present land by `resettleWorld` when it was saved on another.
    this.show(saved.all.map((s) => new Kiln(s.id, new THREE.Vector3(...s.p as [number, number, number]), s.turn, { built: s.built, fuel: s.fuel, heat: s.heat, sand: s.sand, melt: s.melt, glass: s.glass, ore: s.ore, bronze: s.bronze })));
    return () => { this.keep(true); release(); this.show([]); };
  }

  byId(id: string): Kiln | undefined { return this.all.find((k) => k.id === id); }

  private takeEarth(): boolean {
    const m = useMaterialsStore.getState();
    if (m.spend('earth', KILN.earth)) return true;
    note(m.earth ? `A round of wall takes ${scoops(KILN.earth)} of earth: ${KILN.earth - m.earth} more` : 'The bag holds no earth. Dig some, and it goes in');
    return false;
  }

  /** The bag in the hand, on a campfire: the first round goes up round it. `ground` is what it burns on. */
  begin(fire: string, ground: THREE.Vector3, eye: THREE.Vector3): void {
    if (inTheWay(ground)) return;
    if (!stands(ground)) { note('A kiln is heavy. Build it on the ground itself'); return; }
    if (!this.takeEarth()) return;
    // The fire is the kiln's from here on; its ring of stones is inside the wall.
    usePhysicsItemStore.getState().removeItem(fire);
    useWorldStore.getState().removeEntity(fire);
    const kiln = new Kiln(`kiln-${Date.now()}-${++serial}`, ground.clone(), Math.atan2(eye.x - ground.x, eye.z - ground.z), newKiln());
    kiln.fresh = 0;
    this.show([...this.all, kiln]);
    this.keep(true);
    sound('clay');
    clods(ground.clone().setY(ground.y + 0.4), 0.45);
    note(`A ring of clay round the fire. Two rounds more close it, each of ${scoops(KILN.earth)} of earth`);
  }

  /** Right click on a kiln: what is in the hand says what for. */
  use(kiln: Kiln, hand: ItemType | string | null | undefined): void {
    const s = kiln.state, m = useMaterialsStore.getState();
    if (!closed(s)) {
      if (hand !== ItemType.BAG) { note('The clay wall is still open. Go on with the bag of earth in hand'); return; }
      if (inTheWay(kiln.at)) return;
      if (!this.takeEarth()) return;
      const done = raise(s);
      kiln.fresh = 0;
      this.show([...this.all]);
      this.keep(true);
      sound('clay');
      clods(kiln.at.clone().setY(kiln.at.y + 0.4 * s.built), 0.45);
      note(done ? 'The kiln is closed. Now it wants wood: a stick in hand or a log in your arms, and {use}' : 'The wall is up to your hip. One round more closes it');
      return;
    }
    if (s.glass > 0) {
      const n = s.glass;
      s.glass = 0;
      this.keep(true);
      gain('glass', n);
      sound('glass');
      note(n === 1 ? 'A lump of glass, still warm' : `${n} lumps of glass, still warm`);
      return;
    }
    if (s.bronze > 0) {
      const n = s.bronze;
      s.bronze = 0;
      this.keep(true);
      gain('bronze', n);
      sound('copper');
      note(`${n === 1 ? 'A bar' : `${n} bars`} of bronze. On the stump, beside the fire, a bar and a stone make a blade`);
      return;
    }
    if (hand === ItemType.STICK) {
      if (!roomForWood(s, KILN.stick)) { note('No more wood fits in now'); return; }
      useInventoryStore.getState().removeItem(ItemType.STICK, 1);
      this.fed(kiln, KILN.stick);
      return;
    }
    const bars = hand === ItemType.BAG && m.sand > 0 ? 0 : barsFrom(s, m.copper, m.tinstone);
    if (bars > 0) {
      const what = `${bars * KILN.bar.copper} copper and ${amountOf('tinstone', bars * KILN.bar.tinstone)}`;
      // Whoever only looked in keeps their copper: it goes in at the second click.
      if (performance.now() - kiln.offered > OFFERED) { kiln.offered = performance.now(); note(`${this.tells(s, false)}. ${what} would melt into ${bars === 1 ? 'a bar' : `${bars} bars`} of bronze: {use} once more to lay them in`); return; }
      kiln.offered = -1e9;
      m.spend('copper', bars * KILN.bar.copper);
      m.spend('tinstone', bars * KILN.bar.tinstone);
      charge(s, bars);
      this.keep(true);
      sound('copper');
      note(`${bars * KILN.bar.copper} copper and ${amountOf('tinstone', bars * KILN.bar.tinstone)} lie in the kiln. ${hot(s) ? 'They begin to melt' : s.fuel > 0 ? 'They melt once it is white hot' : 'Feed the fire: sticks, or a log'}`);
      return;
    }
    if (hand === ItemType.BAG) {
      const had = m.sand, n = fill(s, had);
      if (n === 0) { note(s.ore ? 'There is metal in it. The sand has to wait' : had ? 'It is full of sand' : 'The bag holds no sand. Dig some by the water, and it goes in'); return; }
      m.spend('sand', n);
      this.keep(true);
      sound('sand');
      note(`${scoops(n)} of sand ${n === 1 ? 'lies' : 'lie'} in the kiln. ${hot(s) ? 'It begins to melt' : s.fuel > 0 ? 'It melts once the kiln is white hot' : 'Feed the fire: sticks, or a log'}`);
      return;
    }
    note(this.tells(s));
  }

  /** What one sees looking in. */
  tells(s: KilnState, wants = true): string {
    if (s.ore > 0) return s.fuel <= 0 ? 'The fire has gone down to embers. Feed it, or the metal does not melt' : hot(s) ? 'Copper and tin run together. Wait a little' : 'The metal lies in the heat. It is not white hot yet';
    if (s.sand > 0 && s.fuel <= 0) return 'The fire has gone down to embers. Feed it, or the sand does not melt';
    if (s.sand > 0 && barsFrom({ ...s, sand: 0 }, useMaterialsStore.getState().copper, useMaterialsStore.getState().tinstone) > 0) return 'There is sand in it. The metal has to wait';
    if (s.sand > 0) return hot(s) ? 'The sand glows and runs together. Wait a little' : 'The sand lies in the heat. It is not white hot yet';
    const burns = s.fuel <= 0 ? 'Embers under the ash. Sticks or a log wake the fire' : 'It burns well';
    if (!wants) return burns;
    const { copper, tinstone } = useMaterialsStore.getState(), { bar } = KILN, sand = s.fuel > 0 ? '. Take the bag in hand to put sand in' : '';
    return s.sand === 0 && (tinstone > 0 || copper >= bar.copper) ? `${burns}. ${tinstone ? `Bronze takes ${bar.copper} copper to a tinstone: ${bar.copper - copper} more` : 'Copper stays soft without tin. Look for black, heavy stones where water runs'}${sand}` : `${burns}${sand}`;
  }

  private fed(kiln: Kiln, seconds: number): void {
    const { state: s } = kiln, slept = s.fuel <= 0;
    feed(s, seconds);
    this.keep(true);
    window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: 0.8, volume: 0.35 } } }));
    note(s.ore > 0 ? (slept ? 'The embers catch. The metal waits for the heat' : 'The fire takes it') : s.sand > 0 ? (slept ? 'The embers catch. The sand waits for the heat' : 'The fire takes it') : `${slept ? 'The embers catch' : 'The fire takes it'}. Now sand with the bag in hand, or copper and tinstone`);
    if (!s.ore) tellOnce('ash', 'Ash from the wood gets into the sand and helps it melt. That is where the green in the glass is from');
  }

  /** Whether a piece in the arms would go into the fire here, and not be set in place. */
  takes(kiln: Kiln | undefined, piece: Parameters<typeof burnsFor>[0]): boolean { return !!kiln && closed(kiln.state) && burnsFor(piece) > 0; }

  /** A carried piece goes into the fire. False when this is none of its business. */
  burnCarried(kiln: Kiln): boolean {
    const logs = useLogStore.getState(), piece = logs.carriedId ? logs.logs[logs.carriedId] : undefined;
    if (!piece || !this.takes(kiln, piece)) return false;
    const seconds = burnsFor(piece);
    if (!roomForWood(kiln.state, seconds)) { note('No more wood fits in now'); return true; }
    logs.removeLog(piece.id);
    this.fed(kiln, seconds);
    return true;
  }

  /** It comes down: what was in it lies there, or is in the pouch. */
  breakDown(kiln: Kiln, why?: string): void {
    const { at, state: s } = kiln, items = usePhysicsItemStore.getState();
    this.show(this.all.filter((k) => k !== kiln));
    this.keep(true);
    for (const h of [0.2, 0.5, 0.9]) clods(at.clone().setY(at.y + h), 2);
    sound('clay', 1.2);
    items.spawnItem(ItemType.STONE, [at.x, at.y + 0.5, at.z], [0, 0, 0]);
    if (s.glass) gain('glass', s.glass);
    if (s.bronze) gain('bronze', s.bronze);
    if (s.ore) for (const [id, n] of Object.entries(KILN.bar)) useMaterialsStore.getState().add(id as MaterialId, s.ore * n);
    if (s.sand) useMaterialsStore.getState().add('sand', s.sand);
    note(why ?? 'The kiln falls to clods. Its stone is left');
  }

  /** Once a frame. */
  step(dt: number): void {
    if (!this.all.length) return;
    for (const k of this.all) {
      k.fresh += dt;
      const what = burn(k.state, dt);
      if (!what) continue;
      this.keep(what === 'glass' || what === 'bronze');
      if (k.at.distanceTo(new THREE.Vector3(playerState.x, playerState.y, playerState.z)) > HEARD) continue;
      if (what === 'glass') { note('The glass is ready. {use} the kiln to take it out'); sound('glass', 0.5); }
      else if (what === 'bronze') { note('The bronze is ready. {use} the kiln to take it out'); sound('copper', 0.5); }
      else if (what === 'hot') note(k.state.ore ? 'White hot. Copper and tin begin to melt' : k.state.sand ? 'White hot. The sand begins to melt' : 'White hot. Now sand would melt in it');
      else if (k.state.ore) note('The kiln burns low before the metal has melted. Feed it');
      else if (k.state.sand) note('The kiln burns low before the sand has melted. Feed it');
    }
    // What burns down in between is written now and then.
    if ((this.write += dt) > 6) { this.write = 0; if (this.all.some((k) => closed(k.state) && (k.state.fuel > 0 || k.state.heat > 0))) this.keep(); }
    if ((this.look += dt) < 1) return;
    this.look = 0;
    for (const k of [...this.all]) {
      if (Math.hypot(k.at.x - playerState.x, k.at.z - playerState.z) > FELT) continue;
      if (!stands(k.at)) this.breakDown(k, 'The ground gave way under the kiln, and it fell in');
    }
  }
}

/** So long an offer to lay the metal in stands (ms). */
const OFFERED = 9000;
export const kilns = new Kilns();
if (typeof window !== 'undefined') (window as unknown as { __kilns?: Kilns }).__kilns = kilns;
