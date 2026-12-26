import React, { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { lastStood, playerState } from '@core/player/PlayerState';
import { groundAtlas } from '../logic/groundAtlas';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { swardWear } from '../logic/swardWear';
import { tracks } from '../logic/tracks';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { SNOWFALL } from '@features/environment/logic/snowfall';
import { healedLand, HealedLand } from '../logic/healedLand';
import { useGroveStore } from '@state/GroveStore';
import { youngTrees } from '@features/flora/trees/youngTrees';
import { BiomeManager } from '../logic/BiomeManager';
import { getTreeForBiome } from '../logic/VegetationConfig';
import { woodShade } from '../logic/woodShade';
import { beachMap } from '../logic/beachMap';
import { winterMap } from '../logic/winterMap';

const treesOf = (cx: number, cz: number) => chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;

/** Seconds between steps of the healing ground, and every how many of them plants look at it again. */
const HEAL_EVERY = 2, LOOK_EVERY = 4;
/** Chance per step that a seed falls where a hollow's life has been. */
const SEED_CHANCE = 0.08;

/** Woken hollows of this world, told to the land; one whose waking was not noted woke long ago. */
const tellWoken = () => {
  const { restoredHollows, wokenAt } = useGroveStore.getState();
  healedLand.set(Object.fromEntries(Object.keys(restoredHollows).map((id) => [id, wokenAt[id] ?? 0])));
};

/** The walker's own feet on the grass, the shade of the trees on it, and the passing of time over it. Mounted once per world. */
export const SwardWearDirector: React.FC = () => {
  const last = useRef<{ x: number; z: number; steps: number } | null>(null);
  const heal = useRef({ version: -1, wait: 0, step: 0 });
  useEffect(() => () => { swardWear.clear(); tracks.clear(); woodShade.clear(); healedLand.set({}); }, []);
  useEffect(() => {
    tellWoken();
    return useGroveStore.subscribe((s, was) => { if (s.restoredHollows !== was.restoredHollows) tellWoken(); });
  }, []);

  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.1), { x, y, z } = playerState, was = last.current;
    swardWear.follow(x, z);
    tracks.follow(x, z);
    const dx = was ? x - was.x : 0, dz = was ? z - was.z : 0, moved = Math.hypot(dx, dz), o = groundAtlas.at(x, z);
    const standing = was !== null && lastStood.steps !== was.steps;
    // On the grass itself: not in a cave under it, on a floor over it or in the air; a jump across the map is no walk.
    if (standing && moved > 0.004 && moved < 2 && o >= 0 && Math.abs(y - groundAtlas.data[o] - 0.9) < 0.6) {
      // One pass leaves a trail; walking it again and again makes a path. By the metre, not by the second.
      const flat = swardWear.at(x, z).trodden;
      swardWear.tread(x, z, dx, dz, 0.12, moved * (flat < 0.34 ? 1.1 : 0.12), 0.95);
    }
    last.current = { x, z, steps: lastStood.steps };
    swardWear.update(dt);
    tracks.update(dt, 1 + sharedUniforms.uSnowfall.value * SNOWFALL.fills);
    woodShade.update(x, z, dt, treesOf);
    // Round the eye: the flight over the land before one steps in sees them too.
    beachMap.follow(camera.position.x, camera.position.z);
    winterMap.follow(camera.position.x, camera.position.z);

    const h = heal.current, fresh = h.version !== healedLand.version;
    h.wait -= dt;
    if (!fresh && h.wait > 0) return;
    h.version = healedLand.version; h.wait = HEAL_EVERY; h.step++;
    groundAtlas.heal(fresh, h.step % LOOK_EVERY === 0);
    const spreading = healedLand.spreading();
    // The boughs over it thaw too.
    if (fresh) winterMap.again();
    else if (h.step % 8 === 0) for (const s of spreading) winterMap.again(s.x, s.z, 80);
    for (const hollow of spreading) {
      const reached = HealedLand.front(hollow, Date.now()) - 6;
      if (reached < 10 || Math.random() > SEED_CHANCE) continue;
      const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * (reached - 8), sx = hollow.x + Math.cos(a) * r, sz = hollow.z + Math.sin(a) * r;
      const type = getTreeForBiome(BiomeManager.getBiomeAt(sx, sz), Math.random());
      if (type !== null) youngTrees.sow(type, sx, sz, 'wind');
    }
  });
  return null;
};
