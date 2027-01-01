import { GEN_VERSION } from '@/constants';
import { Quaternion, Vector3 } from 'three';
import { ItemType, type ActivePhysicsItem } from '@/types';
import { isSet, type SetItem } from '@features/making/makings';
import { usePhysicsItemStore } from './PhysicsItemStore';
import { useWorldStore, type EntityData } from './WorldStore';
import { physicsItemBodies } from './physicsItemBodies';

/**
 * What the player leaves in a world: campfires, placed torches, planted flora
 * and dropped or thrown items. Saved per world (seed + type) where they lie now
 * and restored once the terrain is solid; before this they all vanished on
 * reload (a fire kept dry under a roof was simply gone).
 */
const PREFIX = 'vc-objects-v1-';

interface SavedEntity { id: string; type: ItemType.TORCH | ItemType.FLORA | SetItem; p: [number, number, number]; q?: [number, number, number, number]; held?: EntityData['held']; nest?: number }
/** `gen`: the land they stand on (see resettle.ts). */
export interface SavedWorldObjects { gen?: number; items: ActivePhysicsItem[]; entities: SavedEntity[] }

export const worldObjectsKey = (type: string, seed: number) => `${PREFIX}${seed}:${type}`;

/** A stick or tool that was saved without it lay flat, like nearly all of them. */
const FLAT: NonNullable<ActivePhysicsItem['rotation']> = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
const long = (it: ActivePhysicsItem) => !!it.customToolData || it.type === ItemType.STICK || it.type === ItemType.AXE || it.type === ItemType.PICKAXE;

/** Where it lies now, and how. */
const livePose = (item: ActivePhysicsItem): Pick<ActivePhysicsItem, 'position' | 'rotation'> => {
  const { position, rotation } = item;
  // Planted/anchored items are fixed at their stored position: no need to ask physics.
  if (item.isPlanted || item.isAnchored) return { position, rotation };
  const body = physicsItemBodies.get(item.id)?.();
  // Never touch a body that is not in the world (a Rapier panic poisons the whole world).
  if (!body || !body.isValid?.()) return { position, rotation };
  const t = body.translation(), r = body.rotation();
  return { position: [t.x, t.y, t.z], rotation: [r.x, r.y, r.z, r.w] };
};

const snapshot = (): SavedWorldObjects => {
  const items = usePhysicsItemStore.getState().items
    .map((it) => ({ ...it, ...livePose(it), velocity: [0, 0, 0] as [number, number, number], carried: undefined }))
    .filter((it) => it.position[1] > -50);
  const entities: SavedEntity[] = [];
  for (const e of useWorldStore.getState().entities.values()) {
    if (e.type === ItemType.TORCH || isSet(e.type)) {
      const q = e.rotation;
      entities.push({ id: e.id, type: e.type, p: [e.position.x, e.position.y, e.position.z], q: q ? [q.x, q.y, q.z, q.w] : undefined, held: e.held, nest: e.nest });
    } else if (e.type === ItemType.FLORA) {
      // Planted flora is a physics body: save where it settled.
      let p: [number, number, number] = [e.position.x, e.position.y, e.position.z];
      const body = e.bodyRef?.current;
      if (body && typeof body.isValid === 'function' && body.isValid()) {
        const t = body.translation();
        p = [t.x, t.y, t.z];
      }
      entities.push({ id: e.id, type: ItemType.FLORA, p });
    }
  }
  return { gen: GEN_VERSION, items, entities };
};

let flushCurrent: (() => void) | null = null;

/** Save the bound world's objects now (call before stores are reset on leaving a world). */
export const flushWorldObjects = (): void => { flushCurrent?.(); };

/**
 * Restores the world's objects (call once the terrain colliders are ready) and
 * keeps them saved: on changes, every 8 s (items roll and settle without
 * touching the store) and on unload. Returns a cleanup that saves and stops.
 */
export const bindWorldObjects = (type: string, seed: number): (() => void) => {
  const key = worldObjectsKey(type, seed);
  try {
    const raw = window.localStorage.getItem(key);
    const saved = raw ? (JSON.parse(raw) as SavedWorldObjects) : null;
    if (saved) {
      const have = new Set(usePhysicsItemStore.getState().items.map((i) => i.id));
      const items = (saved.items ?? []).filter((i) => !have.has(i.id)).map((i) => ({ ...i, rotation: i.rotation ?? (long(i) && !i.isPlanted ? FLAT : undefined), velocity: [0, 0, 0] as [number, number, number] }));
      if (items.length) usePhysicsItemStore.setState({ items: [...usePhysicsItemStore.getState().items, ...items] });
      const world = useWorldStore.getState();
      // A campfire is a physics item plus a world entity of the same id (rain and hollows look it up).
      for (const it of items) {
        if (it.type === ItemType.FIRE) world.addEntity({ id: it.id, type: ItemType.FIRE, position: new Vector3(...it.position) });
      }
      for (const e of saved.entities ?? []) {
        if (world.entities.has(e.id)) continue;
        if (e.type === ItemType.TORCH || isSet(e.type)) {
          world.addEntity({ id: e.id, type: e.type, position: new Vector3(...e.p), rotation: e.q ? new Quaternion(...e.q) : undefined, held: e.held, nest: typeof e.nest === 'number' ? e.nest : undefined });
        } else if (e.type === ItemType.FLORA) {
          world.addEntity({ id: e.id, type: ItemType.FLORA, position: new Vector3(e.p[0], e.p[1] + 0.2, e.p[2]), bodyRef: { current: null } });
        }
      }
    }
  } catch { /* storage blocked or corrupt: start empty */ }

  let last = '';
  let closed = false;
  const save = () => {
    if (closed) return;
    const json = JSON.stringify(snapshot());
    if (json === last) return;
    last = json;
    try { window.localStorage.setItem(key, json); } catch { /* storage full or blocked */ }
  };
  let pending: ReturnType<typeof setTimeout> | null = null;
  const soon = () => { if (!pending) pending = setTimeout(() => { pending = null; save(); }, 1000); };
  const unsubItems = usePhysicsItemStore.subscribe(soon);
  const unsubWorld = useWorldStore.subscribe((s, prev) => { if (s.entities !== prev.entities) soon(); });
  const timer = window.setInterval(save, 8000);
  window.addEventListener('beforeunload', save);
  window.addEventListener('pagehide', save); // a phone says only this
  // Leaving the world: save now, then ignore the store resets that follow.
  const flush = () => { save(); closed = true; };
  flushCurrent = flush;
  return () => {
    unsubItems(); unsubWorld();
    if (pending) clearTimeout(pending);
    window.clearInterval(timer);
    window.removeEventListener('beforeunload', save);
    window.removeEventListener('pagehide', save);
    if (flushCurrent === flush) flushCurrent = null;
    save();
  };
};
