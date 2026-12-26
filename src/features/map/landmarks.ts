import { hearths } from '@features/making/fires';
import { useGroveStore } from '@/state/GroveStore';
import { useLogStore } from '@/state/LogStore';
import { heartHere } from '@features/heart/heart';
import type { DrawnMap } from './drawnMap';
import { beginning, fire, heart, hollow, larger, luck, roof, stones, type Picture } from './glyphs';
import type { Placed } from './land';
import { onPaper } from './pen';
import { cellAt } from './seen';

/** Pieces this close together are one build (m), and so many make it worth a picture. */
const TOGETHER = 9, ENOUGH = 3;
/** What one came for is drawn larger than what lies about it. */
const LARGE = 1.55;

/** The middles of what the player has built. */
export const builds = (pieces: readonly (readonly [number, number])[]): [number, number][] => {
  const grid = new Map<string, number[]>(), square = (v: number) => Math.floor(v / TOGETHER), done = new Uint8Array(pieces.length), out: [number, number][] = [];
  pieces.forEach(([x, z], i) => { const k = `${square(x)},${square(z)}`, had = grid.get(k); if (had) had.push(i); else grid.set(k, [i]); });
  for (let i = 0; i < pieces.length; i++) {
    if (done[i]) continue;
    const all = [i];
    done[i] = 1;
    for (let n = 0; n < all.length; n++) {
      const [x, z] = pieces[all[n]];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const k of grid.get(`${square(x) + a},${square(z) + b}`) ?? []) {
        if (!done[k] && Math.hypot(pieces[k][0] - x, pieces[k][1] - z) <= TOGETHER) { done[k] = 1; all.push(k); }
      }
    }
    if (all.length >= ENOUGH) out.push([all.reduce((s, k) => s + pieces[k][0], 0) / all.length, all.reduce((s, k) => s + pieces[k][1], 0) / all.length]);
  }
  return out;
};

/** What stands on the land the player has seen, as pictures for the map. */
export const landmarks = (map: DrawnMap): Placed[] => {
  const out: Placed[] = [];
  const put = (x: number, z: number, picture: Picture, by = LARGE) => {
    if (!map.seen.at(x, z)) return;
    const [px, pz] = onPaper(x, z);
    out.push({ ...larger(picture, by), cell: cellAt(x, z), x: px, z: pz, room: by === LARGE ? 17 : 6 });
  };
  if (map.from) put(...map.from, beginning(), 1.1);
  for (const [x, z] of map.stones) put(x, z, stones(luck(x, z, 9401)));
  const { foundHollows, restoredHollows, heart: { woken } } = useGroveStore.getState();
  if (heartHere.at) put(heartHere.at.x, heartHere.at.z, heart(luck(Math.round(heartHere.at.x), Math.round(heartHere.at.z), 9405), woken > 0));
  for (const id of new Set([...Object.keys(foundHollows), ...Object.keys(restoredHollows)])) {
    const [x, z] = id.split(',').map(Number);
    if (Number.isFinite(x) && Number.isFinite(z)) put(x, z, hollow(luck(x, z, 9402), !!restoredHollows[id]));
  }
  const placed = Object.values(useLogStore.getState().logs).filter((l) => l.state === 'placed').map((l) => [l.position[0], l.position[2]] as const);
  for (const [x, z] of builds(placed)) put(x, z, roof(luck(Math.round(x / 8), Math.round(z / 8), 9403)));
  for (const f of hearths(true)) put(f.x, f.z, fire(luck(Math.round(f.x), Math.round(f.z), 9404)), 1.2);
  return out;
};
