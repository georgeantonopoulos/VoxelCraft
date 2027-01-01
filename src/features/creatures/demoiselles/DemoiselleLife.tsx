import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WATER_LEVEL } from '@/constants';
import { useInventoryStore } from '@state/InventoryStore';
import { ItemType } from '@/types';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { playerState } from '@core/player/PlayerState';
import { depthOver, groundUnder } from '@features/creatures/wildlife/inTheWay';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import { snowShare } from '@features/environment/logic/snowfall';
import { FLOWERS, type FlowerKind } from '@features/flora/flowers/flowerKinds';
import { headOf, meadowFlowers, type Flower } from '@features/flora/flowers/meadowFlowers';
import { rodTip } from '@features/food/rodTip';
import { placesInSight } from '@features/grove/FieldNotes';
import { beachAt } from '@features/terrain/logic/beaches';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { brooks } from '@features/terrain/logic/brooks';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { FLY, makeDemoiselle, meet, updateDemoiselle, type Demoiselle, type FlyWorld, type Perch, type Place } from './demoiselles';
import { DemoisellePicture } from './demoisellePicture';

/** How many live round the player at most, how far off they come and go (m), and tries for a place in a second. */
const MOST = 9, COMES = [6, 24] as const, GOES = 34, SEEN = 20, TRIES = 5;

const mild = (x: number, z: number): boolean => { const { temp } = BiomeManager.getGround(x, z).climate; return snowShare(temp) < 0.05 && beachAt(x, z).sea < 0.15; };
const byWater = (x: number, z: number): boolean => {
  for (const r of [0.8, 2.2]) for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + r; if (depthOver(x + Math.sin(a) * r, z + Math.cos(a) * r) > 0.05) return true; }
  return brooks.all.length > 0 && brooks.near(x, z, 2.2) !== null;
};
/** The top of a flower as it bends in the wind; they look again now and then whether it still stands. */
const onFlower = (f: Flower): Perch => {
  const kind = FLOWERS[f.kind] as FlowerKind;
  let looked = 0, gone = false;
  return { key: `${f.x.toFixed(2)},${f.z.toFixed(2)}`, at: () => {
    const now = sharedUniforms.uTime.value as number;
    if (!gone && now - looked > 1) { looked = now; gone = !meadowFlowers.stands(f); }
    if (gone) return null;
    const h = headOf(f, now, sharedUniforms.uRain.value as number);
    h.y += kind.disc.height + 0.012;
    return h;
  } };
};

/** The demoiselles round the player: where they sit, what they do, and their picture. */
export const Demoiselles: React.FC<{ worldType: string }> = ({ worldType }) => {
  const work = useMemo(() => {
    const all: Demoiselle[] = [], player = { x: 0, y: 0, z: 0, speed: 0 };
    const world: FlyWorld = {
      floor: (x, z) => { const y = groundUnder(x, z); return depthOver(x, z) > 0 ? Math.max(y, WATER_LEVEL) : y; },
      perch: (x, z) => {
        if (!terrainRuntime.knows(x, z)) return null;
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * 4, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
          const near = meadowFlowers.near(px, pz, 1.6).filter((f) => { const k = FLOWERS[f.kind] as FlowerKind; return !k.form && k.heads[1] > 0 && f.age > 0.9 && f.tall > 0.3; });
          // The tallest there: they like to look about.
          const f = near.sort((p, q) => q.tall - p.tall)[0];
          if (!f || !byWater(f.x, f.z)) continue;
          const perch = onFlower(f);
          if (!all.some((o) => o.perch.key === perch.key) && perch.at()) return perch;
        }
        return null;
      },
      water: (x, z) => {
        for (let i = 0; i < 7; i++) { const a = Math.random() * Math.PI * 2, r = 0.7 + Math.random() * 2.4, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r; if (depthOver(px, pz) > 0.05) return { x: px, y: WATER_LEVEL + 0.3, z: pz }; }
        const by = brooks.all.length ? brooks.near(x, z, 3) : null;
        return by ? { x: by.x, y: groundUnder(by.x, by.z) + 0.35, z: by.z } : null;
      },
      hand: null, taken: false, player, awake: true, rand: Math.random,
    };
    const tip = { at: new THREE.Vector3(), was: new THREE.Vector3(), still: 0, out: false };
    const rod: Perch = { hand: true, key: 'hand', at: (): Place | null => (tip.out ? { x: tip.at.x, y: tip.at.y + 0.004, z: tip.at.z } : null) };
    return { all, world, tip, rod, picture: new DemoisellePicture(MOST + 3), tries: 0, was: new THREE.Vector3() };
  }, []);

  useEffect(() => () => work.picture.dispose(), [work]);
  useEffect(() => {
    placesInSight.from.set('demoiselles', (eye, dir) => {
      let best: Demoiselle | null = null, most = 0.94;
      for (const f of work.all) {
        const d = Math.hypot(f.x - eye.x, f.y - eye.y, f.z - eye.z), on = ((f.x - eye.x) * dir.x + (f.y - eye.y) * dir.y + (f.z - eye.z) * dir.z) / Math.max(d, 0.01);
        if (d < 5 && on > most) { most = on; best = f; }
      }
      return best ? [{ page: 'demoiselle', state: best.state === 'sit' && best.perch.hand ? 'hand' : best.state, agent: Object.assign(makeAgent(best.x, best.y, best.z, 0, () => 0.5), { air: -0.4 }) }] : [];
    });
    // Debug: __demoiselles.all, .put(x, z, male), .hold, .world
    const debug = { all: work.all, hold: false, world: work.world, tip: work.tip, put: (x: number, z: number, male = true): Demoiselle | null => {
      const perch = work.world.perch(x, z), at = perch?.at(); if (!perch || !at) return null;
      const f = makeDemoiselle(perch, at, male, Math.random); work.all.push(f); return f;
    } };
    (window as unknown as { __demoiselles?: typeof debug }).__demoiselles = debug;
    return () => { placesInSight.from.delete('demoiselles'); };
  }, [work]);

  useFrame(({ camera }, delta) => {
    if (worldType === WorldType.SKY_ISLANDS) return;
    const { all, world: w, tip, picture } = work, p = w.player, dt = Math.min(delta, 0.05);
    const went = Math.hypot(playerState.x - work.was.x, playerState.z - work.was.z);
    if (went < 3) p.speed += (went / Math.max(delta, 0.001) - p.speed) * (1 - Math.exp(-dt * 6));
    p.x = work.was.x = playerState.x; p.z = work.was.z = playerState.z; p.y = camera.position.y - 0.5;
    w.awake = (sharedUniforms.uSunDir.value as THREE.Vector3).y > 0.1 && (sharedUniforms.uRain.value as number) < 0.12;

    // The tip of a rod that is held out, and for how long it has hardly moved.
    // A rod that lies on the ground near by is drawn by the same mesh: only the one in the hand counts.
    const pack = useInventoryStore.getState();
    tip.out = pack.inventorySlots[pack.selectedSlotIndex] === ItemType.ROD && performance.now() - rodTip.seen < 250;
    if (tip.out) {
      tip.at.copy(rodTip.at).applyMatrix4(camera.matrixWorld);
      const speed = tip.at.distanceTo(tip.was) / Math.max(delta, 0.001);
      tip.still = p.speed > 0.3 || speed > FLY.shaken * 0.8 ? 0 : tip.still + dt;
      tip.was.copy(tip.at);
    } else tip.still = 0;
    w.hand = tip.still > FLY.still ? work.rod : null;
    w.taken = all.some((f) => f.perch.hand);

    for (let i = all.length - 1; i >= 0; i--) if (Math.hypot(all[i].x - p.x, all[i].z - p.z) > GOES) { const o = all[i].with; if (o) o.with = null; all.splice(i, 1); }
    work.tries += dt * TRIES;
    if (work.tries >= 1) {
      work.tries = Math.min(work.tries - 1, 1);
      // Where one lives there are more.
      const by = all.length && Math.random() < 0.6 ? all[Math.floor(Math.random() * all.length)] : null, a = Math.random() * Math.PI * 2, d = by ? 1 + Math.random() * 5 : COMES[0] + (COMES[1] - COMES[0]) * Math.random();
      const x = (by ?? p).x + Math.sin(a) * d, z = (by ?? p).z + Math.cos(a) * d;
      if (all.length < MOST && Math.hypot(x - p.x, z - p.z) > COMES[0] && terrainRuntime.knows(x, z) && byWater(x, z) && mild(x, z)) {
        const perch = w.perch(x, z), at = perch?.at();
        if (perch && at && Math.hypot(at.x - p.x, at.z - p.z) > COMES[0] - 1) all.push(makeDemoiselle(perch, at, Math.random() < 0.64, Math.random));
      }
    }
    if (!(window as unknown as { __demoiselles?: { hold: boolean } }).__demoiselles?.hold) {
      for (let i = all.length - 1; i >= 0; i--) if (!updateDemoiselle(all[i], w, dt)) all.splice(i, 1);
      meet(all, w);
    }
    picture.begin();
    for (const f of all) if (Math.hypot(f.x - p.x, f.z - p.z) < SEEN) picture.put(f);
    picture.end();
  });
  return <primitive object={work.picture.mesh} />;
};
