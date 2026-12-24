import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { headOf, meadowFlowers } from '@features/flora/flowers/meadowFlowers';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { useGroveStore } from '@state/GroveStore';
import { useSettingsStore } from '@state/SettingsStore';
import { isSketchbookOpen } from '@state/SketchbookStore';
import { inView, journal, newsOf, PAGES, type Sight } from './journal';

/** Animals in the world now, each with the page it belongs to (set by WildlifeManager). */
export interface Seen extends Sight { page: string }
export const wildlifeInSight: { all: () => Seen[] } = { all: () => [] };

/** Seconds between looks, and looks before a first meeting counts. */
const EVERY = 0.2, STEADY = 3;
const eye = new THREE.Vector3(), dir = new THREE.Vector3();

/** Watches what the player looks at, and writes it down. */
export const FieldNotes: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const camera = useThree((s) => s.camera);
  const { world, rapier } = useRapier();
  const wait = useRef(0), looks = useRef({ page: '', n: 0 });
  useEffect(() => journal.kept.bind(seed, worldType), [seed, worldType]);

  useFrame((_, delta) => {
    wait.current -= delta;
    if (wait.current > 0) return;
    wait.current = EVERY;
    if (isSketchbookOpen()) return;
    camera.getWorldPosition(eye);
    camera.getWorldDirection(dir);

    /** Nothing but air between the eye and it. Asked only when there is something to write. */
    const clear = (x: number, y: number, z: number): boolean => {
      const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
      if (d < 1) return true;
      const ray = new rapier.Ray(eye, { x: (x - eye.x) / d, y: (y - eye.y) / d, z: (z - eye.z) / d });
      return !world.castRay(ray, d - 0.6, true, undefined, undefined, undefined, undefined, (c) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
    };
    const steady = (page: string): boolean => {
      looks.current = { page, n: looks.current.page === page ? looks.current.n + 1 : 1 };
      return looks.current.n >= STEADY;
    };
    /** An animal is worth a moment of its own; a flower only a line. */
    const meet = (page: string, title: string, quietly = false): void => {
      const first = journal.kept.all.length === 0;
      if (!journal.write({ page, land: BiomeManager.getBiomeAt(eye.x, eye.z), at: Date.now() })) return;
      if (!quietly) useGroveStore.getState().announce({ kind: 'discovery', title, detail: 'New in your field notes' });
      const touch = useSettingsStore.getState().inputMode === 'touch';
      if (first) note(touch ? 'Read your field notes from the pause screen.' : 'Press N to read your field notes.');
      else if (quietly) note(`${title}, new in your field notes`);
    };

    for (const s of wildlifeInSight.all()) {
      const a = s.agent, y = a.y + (a.air ?? 0) + 0.4;
      const page = PAGES[s.page];
      if (!page || !inView(eye, dir, { x: a.x, y, z: a.z }, page.near)) continue;
      const news = newsOf(s.page, s);
      if (!news || !clear(a.x, y, a.z)) continue;
      if (news.deed) {
        journal.write({ page: s.page, deed: news.deed.id, at: Date.now() });
        note(`${page.name}: ${news.deed.seen}`);
      } else if (steady(s.page)) meet(s.page, page.name);
      return;
    }
    // Flowers: bent down to, or passed close by.
    const reach = PAGES.daisy.near;
    for (const f of meadowFlowers.near(eye.x + dir.x * 1.2, eye.z + dir.z * 1.2, 1.6)) {
      if (f.age < 0.9 || journal.met(f.kind)) continue;
      const at = f.kind === 'fern' ? { x: f.x, y: f.y + 0.3, z: f.z } : headOf(f, sharedUniforms.uTime.value, sharedUniforms.uRain.value);
      if (!inView(eye, dir, at, reach, 0.98) || !meadowFlowers.stands(f)) continue;
      if (steady(f.kind)) { meet(f.kind, PAGES[f.kind].name, true); wait.current = 3; } // time to read the line
      return;
    }
    looks.current.n = 0;
  });
  return null;
};

const note = (text: string): void => { window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text } })); };
