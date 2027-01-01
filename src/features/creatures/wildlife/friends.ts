/**
 * The animals that know the player, in this world: who they are, where they were
 * left, what is said about them. The rules of their trust are in `bond.ts`.
 *
 * An animal that has eaten from the hand once is remembered (`Known`), friend or
 * not. What is in sight has a group of its own among the others; who is far off is
 * only a line here, and is put back where it was left, or behind the player's back
 * if it was coming along.
 */
import { create } from 'zustand';
import { ItemType } from '@/types';
import { MADE } from '@features/making/makings';
import { hand as heldOut } from '@features/interaction/logic/pickup';
import { forageLying } from '@features/making/ForageLying';
import { tellInTurn } from '@features/grove/FieldNotes';
import { inWords, tellOnce } from '@features/making/atHand';
import { journal } from '@features/grove/journal';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { useGroveStore } from '@state/GroveStore';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore } from '@/state/LogStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { useCommandStore } from '@/state/CommandStore';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { physicsItemBodies } from '@state/physicsItemBodies';
import { SavedList } from '@state/savedList';
import { useSitStore } from '@features/rest/sit';
import { BOND, TRUST, callOut, chases, hearsFriend, farOff, isFriend, isTame, likes, nameFor, shows, stroke, updateBond, whoComes, type Bond, type Company, type Tame, type Toy } from './bond';
import { rafts } from '@features/raft/rafts';
import { mount, RIDE } from '@features/riding/riding';
import { dryWay } from './needs';
import { freeSpot, moverOf } from './going';
import { makeAgent, type Agent, type Group, type PlayerInfo, type WildlifeWorld } from './wildlifeSim';

export interface Known { id: string; kind: Tame; species: string; seed: number; name?: string; meals: number; follows: boolean; x: number; z: number }

export const friendsKey = (seed: number, worldType: string): string => `vc-friends-v1-${seed}:${worldType}`;
const MOST = 40;
const isTold = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 40;
export const readKnown = (s: Partial<Known>): Known | null => (
  isTold(s.id) && isTold(s.species) && typeof s.kind === 'string' && isTame(s.kind) && [s.seed, s.meals, s.x, s.z].every(Number.isFinite)
    ? { id: s.id, kind: s.kind, species: s.species, seed: s.seed!, meals: s.meals!, x: s.x!, z: s.z!, follows: !!s.follows, ...(isTold(s.name) ? { name: s.name } : {}) } : null);

const WORDS: Record<Tame, { a: string; voice?: 'mew' | 'grunt' | 'whine' }> = {
  deer: { a: 'deer', voice: 'mew' }, hare: { a: 'hare' }, boar: { a: 'boar', voice: 'grunt' }, fox: { a: 'fox', voice: 'whine' }, wolf: { a: 'wolf', voice: 'whine' },
};
const AROUND = 90;
/** Seconds between looks round, and between what a fox shows and a boar digs up. */
const LOOK = 1, SHOWS = [50, 90] as const, DIGS = [120, 220] as const;

/** What the use button does with the animal looked at, for touch. */
export const useFriendAhead = create<{ word: string | null; /** And the gather button. */ rides: string | null }>(() => ({ word: null, rides: null }));

type Eyes = { x: number; y: number; z: number };

/** On a raft, on a stool or in the air nobody gets onto a stag; asked all the same, one told to stay would follow. */
const cannotMount = (): boolean => !!rafts.aboard || !!useSitStore.getState().seat || useCommandStore.getState().flying;

const rideable = (g: Group, eye: { x: number; z: number }): boolean => isFriend(g.bond) && g.members[0].species === 'stag' && Math.hypot(g.members[0].x - eye.x, g.members[0].z - eye.z) <= RIDE.reach;

class Friends {
  readonly kept = new SavedList<Known>(friendsKey, readKnown, MOST);
  private still = 0; private wait = 0; private groups: Group[] = []; private next = new Map<string, number>(); private shown = new Set<string>(); private danger: { x: number; z: number } | null = null;

  bind(seed: number, worldType: string): () => void { this.next.clear(); this.shown.clear(); this.still = 0; return this.kept.bind(seed, worldType); }
  namesOf(kind: string): string[] { return this.kept.all.flatMap((k) => (k.kind === kind && k.name ? [k.name] : [])); }

  private inHand(): ItemType | null {
    const pack = useInventoryStore.getState(), held = pack.inventorySlots[pack.selectedSlotIndex];
    return typeof held === 'string' && !held.startsWith('tool_') && !useLogStore.getState().carriedId ? held as ItemType : null;
  }

  /** The others of a herd are easier with somebody who holds out food and keeps still. */
  get calms(): number { return mount.on ? 0.5 : this.still > BOND.patience && Object.values(TRUST).some((t) => t.likes.includes(this.inHand()!)) ? 0.6 : 1; }

  /** The stick that was thrown last, and who has it between the teeth. */
  private toy: (Toy & { id: string; age: number }) | null = null;
  carrier: Agent | null = null; private wades = 0;

  /** A stick has left the hand: one friend that likes that goes after it. */
  thrown(id: string): void {
    if (this.toy?.held) return;
    const own = { id, x: 0, y: 0, z: 0, age: 0, rests: false, held: false } as NonNullable<Friends['toy']>, items = usePhysicsItemStore.getState;
    own.takes = () => { items().updateItem(id, { carried: true, position: [own.x, own.y, own.z], velocity: [0, 0, 0] }); own.held = true; own.age = 0; };
    own.drops = (at) => {
      own.held = false; this.toy = null; this.carrier = null;
      const s = Math.SQRT1_2, c = Math.cos(at.yaw / 2), n = Math.sin(at.yaw / 2);
      items().updateItem(id, { carried: undefined, position: [at.x, at.y + 0.3, at.z], velocity: [0, 0, 0], rotation: [n * s, n * s, c * s, c * s] });
    };
    this.toy = own;
  }

  /** Where it is now. It is over when somebody took it up, when it stands in the ground, or drifts where nobody can walk. */
  private followToy(groups: Group[], dt: number, world: WildlifeWorld): void {
    const { toy } = this;
    if (!toy) return;
    const item = usePhysicsItemStore.getState().items.find((it) => it.id === toy.id);
    if (!item || item.isPlanted || (toy.age += dt) > 150) { if (item && toy.held && this.carrier) toy.drops(this.carrier); this.toy = null; this.carrier = null; return; }
    if (toy.held) return;
    const body = physicsItemBodies.get(toy.id)?.();
    if (!body?.isValid()) return;
    const { x, y, z } = body.translation(), v = body.linvel(), top = world.waterAt(x, z);
    Object.assign(toy, { x, y, z, rests: toy.age > 0.4 && Math.hypot(v.x, v.y, v.z) < 0.35, slow: toy.age > 0.4 && Math.hypot(v.x, v.y, v.z) < 1.3 });
    if (top !== null && y < top + 0.3 && top - world.groundAt(x, z) > (toy.who && this.wades || 0.3)) { this.toy = null; return; }
    if (toy.who) return;
    let best: Group | null = null, near = Infinity;
    for (const g of groups) { const [a] = g.members; if (g.bond && a) { const d = Math.hypot(a.x - x, a.z - z); if (d < near && TRUST[g.kind as Tame]?.fetches && isFriend(g.bond) && g.bond.mood === 'along') { near = d; best = g; } } }
    if (best && chases(best, toy)) { toy.who = best.bond!.id; this.wades = moverOf(best.kind).wade ?? 0; } else if (toy.age > 1.5) this.toy = null;
  }

  /** One frame of everyone with a bond. Returns the groups as they are now. */
  live(groups: Group[], dt: number, player: PlayerInfo, world: WildlifeWorld, rand: () => number, unseen: (x: number, z: number) => boolean): Group[] {
    this.still = (player.speed ?? 0) < BOND.quiet ? this.still + dt : 0;
    const item = this.inHand();
    if ((this.wait -= dt) <= 0) { this.wait = LOOK; groups = this.look(groups, player, world, rand, unseen); }
    this.followToy(groups, dt, world);
    const c: Company = {
      toy: this.toy, player, hand: item, still: this.still, danger: this.danger, ridden: mount.on ? mount.at : null,
      takes: (what) => {
        const pack = useInventoryStore.getState();
        if (pack.getItemCount(what) < 1) return false;
        pack.removeItem(what, 1);
        return true;
      },
    };
    if (mount.on && !groups.some((g) => g.bond?.id === mount.id && g.bond.mood === 'ridden')) mount.end('gone');
    if (mount.off === 'water') tellOnce('ride-water', 'Too deep for it. It waits on dry land');
    // Left over deep water, it is back where it last stood dry: from the bed of a lake it would find no way.
    if (mount.off && mount.dry.known) for (const g of groups) if (g.bond?.mood === 'ridden' && !mount.on) {
      const [a] = g.members, top = world.waterAt(a.x, a.z), { x, z } = mount.dry;
      if (top !== null && top - world.groundAt(a.x, a.z) > RIDE.wades && Math.hypot(a.x - x, a.z - z) < 60) Object.assign(a, { x, z, y: world.groundAt(x, z), groundX: 1e9 });
    }
    mount.off = null;
    if (this.rising) {
      const { id } = this.rising, g = groups.find((one) => one.bond?.id === id);
      if (!g || (this.rising.left -= dt) < 0 || !rideable(g, player) || mount.on || cannotMount()) this.rising = null;
      else if (!g.members[0].low) this.mountUp(g);
    }
    let offers = 0;
    this.carrier = null;
    for (const g of [...groups]) {
      const b = g.bond;
      if (!b) continue;
      updateBond(g, dt, c, world, rand, groups);
      if (this.toy?.held && this.toy.who === b.id) {
        const [a] = g.members;
        // Stroked, whistled for or frightened on the way: it lets go.
        if (b.mood === 'fetches') this.carrier = a; else { this.toy.drops(a); a.bites = undefined; }
      }
      if (b.news) this.tell(g, b, rand);
      if (g.bond && (b.mood === 'smells' || b.mood === 'comes' && Math.hypot(g.members[0].x - player.x, g.members[0].z - player.z) < 4)) { offers = b.mood === 'smells' ? 1 : 0.35; heldOut.offerLow = !!TRUST[g.kind as Tame].stands || g.kind === 'fox'; }
    }
    if (this.toy?.held && !this.carrier) this.toy.drops({ x: this.toy.x, y: this.toy.y, z: this.toy.z, yaw: 0 });
    heldOut.offer = offers;
    this.groups = groups.some((g) => !g.members.length) ? groups.filter((g) => g.members.length) : groups;
    return this.groups;
  }

  /** Once a second: who has noticed something, who is far off, who comes back. */
  private look(groups: Group[], player: PlayerInfo, world: WildlifeWorld, rand: () => number, unseen: (x: number, z: number) => boolean): Group[] {
    this.danger = null;
    let near = 45;
    for (const g of groups) if (!g.bond && (g.kind === 'fox' || g.kind === 'wolf')) for (const a of g.members) { const d = Math.hypot(a.x - player.x, a.z - player.z); if (d < near) { near = d; this.danger = a; } }
    const out = [...groups];

    // Somebody dares.
    if (!out.some((g) => g.bond && (g.bond.mood === 'thinks' || g.bond.mood === 'comes' || g.bond.mood === 'smells' || g.bond.mood === 'chews' || g.bond.mood === 'starts'))) {
      const who = whoComes(out, { player, hand: this.inHand(), still: this.still, takes: () => false }, world);
      if (who) { const g = callOut(who.g, who.a, `${Date.now().toString(36)}${Math.floor(rand() * 1296).toString(36)}`); if (!out.includes(g)) out.push(g); }
    }

    if (this.inHand() === ItemType.STICK) { const g = out.find((o) => TRUST[o.kind as Tame]?.fetches && isFriend(o.bond) && o.bond!.mood === 'along' && Math.hypot(o.members[0].x - player.x, o.members[0].z - player.z) < 9); if (g) tellOnce('friend-fetch', `Throw the stick, and ${g.bond!.name} brings it back`); }

    // A wolf at one's side: the others keep away.
    if (out.some((g) => g.kind === 'wolf' && isFriend(g.bond) && Math.hypot(g.members[0].x - player.x, g.members[0].z - player.z) < 25)) for (const g of out) if (g.pack && !g.bond) g.pack.bored = Math.max(g.pack.bored, 20);

    for (let i = out.length - 1; i >= 0; i--) {
      const g = out[i], b = g.bond;
      if (!b || !b.meals) continue;
      const [a] = g.members, d = Math.hypot(a.x - player.x, a.z - player.z), ground = world.groundAt(a.x, a.z);
      this.remember(g, b);
      // Lost behind somebody who has run, sailed or climbed away: it catches up when nobody looks. Not from the last one it saw, nor out of sight's reach for good.
      const lost = b.follows && b.mood === 'along' && (d > BOND.lost || d > 24 && !!b.to && Math.abs(a.y - ground) < 3 && !dryWay(a.x, a.z, player.x, player.z, world));
      if (lost && unseen(a.x, a.z)) {
        const spot = this.behind(player, g.kind, world, unseen);
        if (spot) { Object.assign(a, { x: spot.x, z: spot.z, y: world.groundAt(spot.x, spot.z), vx: 0, vz: 0, going: undefined, groundX: 1e9 }); b.to = b.goal = undefined; }
      }
      if (farOff(b, d)) out.splice(i, 1);
      else this.helps(g, b, d, player, world, rand);
    }

    // Who is remembered and not here.
    for (const k of this.kept.all) {
      if (out.some((g) => g.bond?.id === k.id)) continue;
      const room = moverOf(k.kind).room + 0.1;
      const spot = k.follows ? this.behind(player, k.kind, world, unseen) : Math.hypot(k.x - player.x, k.z - player.z) < AROUND ? freeSpot(world, k.x, k.z, room, 14) : null;
      if (!spot || !k.follows && Math.hypot(spot.x - player.x, spot.z - player.z) < 45 && !unseen(spot.x, spot.z) && this.settled) continue;
      const a = makeAgent(spot.x, world.groundAt(spot.x, spot.z), spot.z, 0, rand);
      a.species = k.species; a.seed = k.seed;
      out.push({ kind: k.kind, state: 'graze', timer: 5, tx: spot.x, ty: a.y, tz: spot.z, members: [a], bond: { id: k.id, meals: k.meals, name: k.name, follows: k.follows, home: { x: k.x, z: k.z }, mood: k.follows ? 'along' : 'about', t: 2, left: 70 } });
    }
    this.settled = true;
    return out;
  }
  /** The first look after a world is entered may put them down in view. */
  private settled = false;

  private behind(player: PlayerInfo, kind: string, world: WildlifeWorld, unseen: (x: number, z: number) => boolean): { x: number; z: number } | null {
    for (let i = 0; i < 12; i++) {
      const w = Math.random() * Math.PI * 2, r = (this.settled ? 15 : 7) + Math.random() * 9, spot = freeSpot(world, player.x + Math.sin(w) * r, player.z + Math.cos(w) * r, moverOf(kind).room + 0.1, 2);
      if (spot && (!this.settled || unseen(spot.x, spot.z)) && Math.abs(world.groundAt(spot.x, spot.z) - player.y) < 5 && dryWay(spot.x, spot.z, player.x, player.z, world)) return spot;
    }
    return null;
  }

  /** What friends do for one: a fox finds what lies about, a boar digs up mushrooms. */
  private helps(g: Group, b: Bond, away: number, player: PlayerInfo, world: WildlifeWorld, rand: () => number): void {
    if (b.mood !== 'along' || away > 14 || g.kind !== 'fox' && g.kind !== 'boar') return;
    const span = g.kind === 'fox' ? SHOWS : DIGS, at = this.next.get(b.id) ?? Math.round(span[0] / 2);
    if (at > 0) { this.next.set(b.id, at - LOOK); return; }
    const [a] = g.members, again = () => this.next.set(b.id, span[0] + rand() * (span[1] - span[0]));
    if (g.kind === 'boar') {
      if ((world.wooded?.(a.x, a.z) ?? 0) < 0.25) return;
      const spot = freeSpot(world, a.x + (rand() - 0.5) * 6, a.z + (rand() - 0.5) * 6, 0.4, 2);
      if (spot && dryWay(a.x, a.z, spot.x, spot.z, world) && shows(g, spot, true)) again();
      return;
    }
    const find = forageLying.all.filter((l) => !this.shown.has(l.place.key)).map((l) => ({ key: l.place.key, x: l.at.position.x, z: l.at.position.z, d: Math.hypot(l.at.position.x - player.x, l.at.position.z - player.z) }))
      .filter((l) => l.d > 5 && l.d < 27).sort((p, q) => p.d - q.d)[0];
    if (find && dryWay(a.x, a.z, find.x, find.z, world) && shows(g, find)) { this.shown.add(find.key); again(); tellOnce('friend-fox', `${b.name} has smelled something. See where it goes`); }
  }

  private remember(g: Group, b: Bond): void {
    const [a] = g.members, had = this.kept.all.find((k) => k.id === b.id), at = b.follows ? a : b.home;
    const now: Known = { id: b.id, kind: g.kind as Tame, species: a.species ?? g.kind, seed: a.seed, meals: b.meals, follows: b.follows, x: Math.round(at.x * 10) / 10, z: Math.round(at.z * 10) / 10, ...(b.name ? { name: b.name } : {}) };
    if (had && had.meals === now.meals && had.name === now.name && had.follows === now.follows && Math.hypot(had.x - now.x, had.z - now.z) < 3) return;
    const others = this.kept.all.filter((k) => k !== had);
    // Room is made by those who only ate once, never by a friend.
    while (others.length >= MOST - 4) { const i = others.findIndex((k) => !k.name); if (i < 0) break; others.splice(i, 1); }
    this.kept.set([...others, now]);
  }

  private tell(g: Group, b: Bond, rand: () => number): void {
    const news = b.news!, [a] = g.members, w = WORDS[g.kind as Tame];
    b.news = undefined;
    if (news === 'came') { const held = this.inHand(); tellOnce('friend-comes', `A ${w.a} has smelled the ${held && held in MADE ? MADE[held as keyof typeof MADE].name.toLowerCase() : 'food'}. Keep still and let it come`); return; }
    if (news === 'dug') { forageLying.lay('mushroom', a.x + Math.sin(a.yaw) * 0.75, a.z + Math.cos(a.yaw) * 0.75); tellOnce('friend-boar', `${b.name} has dug up a mushroom`); return; }
    if (news === 'brought') { this.voice(g); if (journal.saw(g.kind, 'hand')) journal.write({ page: g.kind, deed: 'fetch', at: Date.now() }); return; }
    if (news === 'warm') { if (journal.saw(g.kind, 'hand')) journal.write({ page: g.kind, deed: 'warm', at: Date.now() }); return; }
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'bite', loudness: 0.7 } }));
    { const had = !!journal.saw(g.kind, 'hand'); journal.write({ page: g.kind, land: BiomeManager.getBiomeAt(a.x, a.z), at: Date.now() }); if (!had) journal.write({ page: g.kind, deed: 'hand', at: Date.now() }); }
    if (news === 'friend') {
      b.name = nameFor(rand(), this.kept.all.flatMap((k) => (k.name ? [k.name] : [])));
      this.voice(g);
      useGroveStore.getState().announce({ kind: 'discovery', title: b.name, detail: `This ${w.a} is your friend now` });
      tellInTurn(inWords(`{use} on ${b.name} to stroke it. It comes along, and stays when you stroke it again`));
      if (a.species === 'stag') tellInTurn(`${useSettingsStore.getState().inputMode === 'touch' ? 'Tap Ride' : 'Press Q'} on ${b.name} to climb on its back`);
    } else if (!isFriend(b)) tellOnce('friend-ate', 'It knows you now. A little more, another time or now, and it is your friend');
    this.remember(g, b);
  }

  private voice(g: Group): void {
    const [a] = g.members, what = WORDS[g.kind as Tame].voice;
    if (what) window.dispatchEvent(new CustomEvent('vc-audio-animal', { detail: { what, x: a.x, y: a.y, z: a.z, seed: a.seed } }));
  }

  /** Is something solid nearer than so many metres along the view? Told by whoever has the physics. */
  blocked: (eye: Eyes, dir: Eyes, within: number) => boolean = () => false;

  /** The one with a bond that is looked at within reach of a hand. */
  lookedAt(eye: Eyes, dir: Eyes): Group | null {
    let best: Group | null = null, off = 0.16;
    for (const g of this.groups) {
      if (!g.bond?.meals || !g.members[0]) continue;
      const [a] = g.members, m = moverOf(g.kind), x = a.x - eye.x, y = a.y + m.tall * 0.55 - eye.y, z = a.z - eye.z, t = x * dir.x + y * dir.y + z * dir.z;
      if (t < 0 || Math.hypot(x, y, z) > BOND.stroke + m.r + 0.3 || this.blocked(eye, dir, t - m.r)) continue;
      const by = Math.hypot(x - dir.x * t, y - dir.y * t, z - dir.z * t) - m.tall * 0.3;
      if (by < off) { off = by; best = g; }
    }
    return best;
  }

  /** Right click on an animal that knows the player. True when the click was for it. */
  touch(eye: Eyes, dir: Eyes): boolean {
    if (mount.on) return false;
    const g = this.lookedAt(eye, dir), b = g?.bond;
    if (!g || !b) return false;
    // Food it likes is held out to it, not eaten before its eyes.
    if (likes(g.kind, this.inHand())) { if (b.mood === 'along' || b.mood === 'about') { b.mood = 'comes'; b.t = 4; b.leg = 4; b.left = 30; b.to = { x: g.members[0].x, z: g.members[0].z }; b.goal = b.rest = undefined; } return true; }
    if (!isFriend(b)) return false;
    if (!stroke(g)) return true;
    this.voice(g);
    window.dispatchEvent(new CustomEvent('vc-audio-woodwork', { detail: { kind: 'leaves', loudness: 0.35 } }));
    window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: b.follows ? `${b.name} comes along` : `${b.name} stays here` } }));
    this.remember(g, b);
    return true;
  }

  /** Asked to carry somebody while it lay, and for how long that still holds (s). */
  private rising: { id: string; left: number } | null = null;

  /** Q: onto the back of a stag that is a friend, and down again. True when it was meant for that. */
  ride(eye: Eyes, dir: Eyes): boolean {
    if (mount.on) { mount.end('asked'); return true; }
    if (cannotMount()) return false;
    const g = this.lookedAt(eye, dir);
    if (!g || !rideable(g, eye)) return false;
    const b = g.bond, [a] = g.members;
    // It has to get up first; then it is asked again.
    if ((a.low ?? 0) > 0) { b.rest = undefined; b.goal = undefined; b.t = 8; this.rising = { id: b.id, left: 5 }; return true; }
    this.mountUp(g);
    return true;
  }

  private mountUp(g: Group): void {
    const b = g.bond!, [a] = g.members;
    this.rising = null;
    b.mood = 'ridden'; b.follows = true; b.goal = b.rest = b.to = b.digs = undefined;
    Object.assign(mount.at, { x: a.x, y: a.y, z: a.z, vx: 0, vy: 0, vz: 0, air: 0 });
    mount.begin(b.id, a.yaw);
    tellOnce('ride', `${useSettingsStore.getState().inputMode === 'touch' ? 'Tap Get off' : 'Shift gallops, Space leaps. Press Q'} to get down`);
  }

  /** For the word on the touch button. */
  glance(eye: Eyes, dir: Eyes): void {
    const g = this.lookedAt(eye, dir), word = !g || mount.on ? null : likes(g.kind, this.inHand()) ? 'Offer' : isFriend(g.bond) ? 'Stroke' : null;
    const rides = mount.on ? 'Get off' : g && !cannotMount() && rideable(g, eye) ? 'Ride' : null, now = useFriendAhead.getState();
    if (now.word !== word || now.rides !== rides) useFriendAhead.setState({ word, rides });
  }

  /** The whistle. */
  call(from: { x: number; z: number }): void { for (const g of this.groups) if (hearsFriend(g, from)) setTimeout(() => this.voice(g), 900 + Math.random() * 1500); }
  leave(): void { if (this.toy?.held) this.toy.drops({ ...(this.carrier ?? this.toy), yaw: 0 }); this.toy = null; this.carrier = null; this.groups = []; this.settled = false; heldOut.offer = 0; this.rising = null; mount.end('gone'); mount.off = null; mount.up = 0; mount.dry.known = false; useFriendAhead.setState({ word: null, rides: null }); }
}

export const friends = new Friends();
