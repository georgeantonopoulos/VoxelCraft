import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { glass } from '@features/spyglass/spyglass';
import { leavesHide } from '@features/flora/logic/leavesAt';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { WorldType } from '@features/terrain/logic/BiomeManager';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { headOf, meadowFlowers } from '@features/flora/flowers/meadowFlowers';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { useGroveStore } from '@state/GroveStore';
import { useSettingsStore } from '@state/SettingsStore';
import { isSketchbookOpen } from '@state/SketchbookStore';
import { noteSeconds } from '@/ui/hudNote';
import { tracks } from '@features/terrain/logic/tracks';
import { inView, journal, newsOf, PAGES, readPrint, type Sight } from './journal';

/** Animals in the world now, each with the page it belongs to (set by WildlifeManager). */
export interface Seen extends Sight { page: string }
export const wildlifeInSight: { all: () => Seen[] } = { all: () => [] };
/** The same for old things in the land, asked of each kind of place by itself (stone rings, the Heart); a place one stands in is seen whichever way one looks. */
type Look = (eye: THREE.Vector3, dir: THREE.Vector3) => Seen[];
export const placesInSight = { from: new Map<string, Look>(), all: (eye: THREE.Vector3, dir: THREE.Vector3): Seen[] => [...placesInSight.from.values()].flatMap((look) => look(eye, dir)) };

/** The same for what lives in the dark (set by CaveLife). */
export const cavesInSight: { all: (eye: THREE.Vector3, dir: THREE.Vector3) => Seen[] } = { all: () => [] };

/** Lines waiting to be read. */
const lines: string[] = [];
/** A line for the player, shown once the ones before it have been read. */
export const tellInTurn = (text: string): void => { lines.push(text); };

/** Seconds between looks, and looks before a first meeting counts. */
const EVERY = 0.2, STEADY = 3;
/** What stands between the eye and an animal: ground, builds, trunks. */
const HIDES = new Set(['terrain', 'log', 'flora_tree', 'fallen_tree', 'standing_stone', 'geode']);
/** How far their backs stand above the point one looks at (m): what must show over the grass from far off. */
const BACK: Partial<Record<string, number>> = { deer: 0.7, boar: 0.2, wolf: 0.25, stones: 0.8, heart: 2 };
const eye = new THREE.Vector3(), dir = new THREE.Vector3();

/** Watches what the player looks at, and writes it down. */
export const FieldNotes: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const wait = useRef(0), looks = useRef({ page: '', n: 0 });
  /** Seconds until the line on screen has been read. */
  const reading = useRef(0);
  useEffect(() => { lines.length = 0; return journal.kept.bind(seed, worldType); }, [seed, worldType]);
  // What answers the player's own hand is said at once, from anywhere, and is read to its end as well: a page once wiped it off after 0.3 s.
  useEffect(() => {
    const said = (e: Event) => { reading.current = noteSeconds((e as CustomEvent<{ text: string }>).detail.text); };
    window.addEventListener('vc-hud-note', said);
    return () => window.removeEventListener('vc-hud-note', said);
  }, []);

  useFrame((_, delta) => {
    reading.current -= delta;
    if (reading.current <= 0 && lines.length > 0 && !isSketchbookOpen()) {
      const text = lines.shift() ?? '';
      window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } }));
    }
    wait.current -= delta;
    if (wait.current > 0) return;
    wait.current = EVERY;
    if (isSketchbookOpen()) return;
    camera.getWorldPosition(eye);
    camera.getWorldDirection(dir);

    /** Nothing but air between the eye and it. Asked only when there is something to write. */
    const clear = (x: number, y: number, z: number, back = 0): boolean => {
      const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
      if (d < 1) return true;
      // Far off the land has no body the ray could meet, and what looks over a rise is hidden by the grass on it.
      for (let s = 8; d > 30 && s < d - 6; s += Math.max(3, s * 0.05)) {
        const k = s / d, at = { x: eye.x + (x - eye.x) * k, z: eye.z + (z - eye.z) * k }, o = groundAtlas.at(at.x, at.z);
        const top = o >= 0 ? groundAtlas.data[o] + 0.5 * groundAtlas.data[o + 1] : worldType === WorldType.SKY_ISLANDS ? -Infinity : columnInfo(at.x, at.z).height;
        if (top > eye.y + (y + back - eye.y) * k) return false;
      }
      if (d > 30 && leavesHide(eye, { x, y: y + back, z })) return false;
      const ray = new rapier.Ray(eye, { x: (x - eye.x) / d, y: (y - eye.y) / d, z: (z - eye.z) / d });
      return !world.castRay(ray, d - 0.6, true, undefined, undefined, undefined, undefined, (c) => HIDES.has((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
    };
    const note = tellInTurn;
    const steady = (page: string): boolean => {
      looks.current = { page, n: looks.current.page === page ? looks.current.n + 1 : 1 };
      return looks.current.n >= STEADY;
    };
    /** An animal is worth a moment of its own; a flower only a line. */
    const meet = (page: string, title: string, quietly = false): void => {
      const first = journal.kept.all.length === 0;
      if (!journal.write({ page, land: BiomeManager.getBiomeAt(eye.x, eye.z), at: Date.now() })) return;
      if (!quietly) useGroveStore.getState().announce({ kind: 'discovery', title, detail: 'New in your field notes' });
      if (quietly) note(`${title}, new in your field notes`);
      if (first) note(useSettingsStore.getState().inputMode === 'touch' ? 'Your field notes are in the settings.' : 'Press N to read your field notes.');
    };

    for (const s of [...wildlifeInSight.all(), ...placesInSight.all(eye, dir), ...cavesInSight.all(eye, dir)]) {
      const a = s.agent, y = a.y + (a.air ?? 0) + 0.4;
      const page = PAGES[s.page];
      // Through a spyglass things stand nearer, and less of the land is in view.
      if (!page || !inView(eye, dir, { x: a.x, y, z: a.z }, page.near * glass.power, glass.power > 1 ? 0.992 : undefined)) continue;
      const news = newsOf(s.page, s);
      if (!news || !clear(a.x, y, a.z, BACK[s.page])) continue;
      if (news.deed) {
        journal.write({ page: s.page, deed: news.deed.id, at: Date.now() });
        note(`${page.name}: ${news.deed.seen}`);
      } else if (steady(s.page)) meet(s.page, page.name);
      return;
    }
    // Flowers and tracks: bent down to, one line at a time.
    if (reading.current > 0 || lines.length > 0) return;
    const down = 1.6 / Math.max(0.01, -dir.y); // metres to the ground, about
    if (down < 3.6) {
      const x = eye.x + dir.x * down, z = eye.z + dir.z * down;
      for (const p of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].flatMap(([dx, dz]) => tracks.at(x + dx, z + dz))) {
        const news = p.depth > 0.25 && Math.hypot(p.x - x, p.z - z) < 0.45 ? readPrint(p.kind) : null;
        if (!news) continue;
        if (steady(`tracks of ${news.page}`)) {
          journal.write({ page: news.page, deed: news.deed.id, at: Date.now() });
          note(`${journal.met(news.page) ? `${PAGES[news.page].name} tracks` : 'Tracks'}: ${news.deed.seen}`);
        }
        return;
      }
    }
    const reach = PAGES.daisy.near;
    for (const f of meadowFlowers.near(eye.x + dir.x * 1.2, eye.z + dir.z * 1.2, 1.6)) {
      if (f.age < 0.9 || journal.met(f.kind)) continue;
      const at = f.kind === 'fern' || f.drawn ? { x: f.x, y: f.y + 0.3, z: f.z } : headOf(f, sharedUniforms.uTime.value, sharedUniforms.uRain.value);
      if (!inView(eye, dir, at, reach, 0.98) || !meadowFlowers.stands(f) || !clear(at.x, at.y, at.z)) continue;
      if (steady(f.kind)) meet(f.kind, PAGES[f.kind].name, true);
      return;
    }
    looks.current.n = 0;
  });
  return null;
};
