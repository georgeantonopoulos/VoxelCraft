import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WATER_LEVEL } from '@/constants';
import { addWaterRipple, addWaterRings } from '@core/graphics/waterRipples';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { playerState } from '@core/player/PlayerState';
import { depthOver, groundUnder, solidsNear } from '@features/creatures/wildlife/inTheWay';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';
import type { Solid } from '@features/creatures/wildlife/going';
import { placesInSight } from '@features/grove/FieldNotes';
import { beachAt } from '@features/terrain/logic/beaches';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { snowShare } from '@features/environment/logic/snowfall';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { Chorus, makeFloater, makeFrog, seat, shallow, updateFrog, type Frog, type FrogWorld } from './frogs';
import { FrogPicture } from './frogPicture';

/** How many live round the player at most, how far off they come and go (m), and places tried in a second. */
const MOST = 16, COMES = [13, 34] as const, GOES = 42, SEEN = 26, TRIES = 14;

const solids: Solid[] = [];
const free = (x: number, z: number): boolean => {
  for (const s of solidsNear(x, z, 0.3, solids)) {
    const dx = s.bx - s.ax, dz = s.bz - s.az, k = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / Math.max(dx * dx + dz * dz, 1e-6)));
    if (Math.hypot(x - s.ax - dx * k, z - s.az - dz * k) < s.r + 0.1) return false;
  }
  return true;
};
/** Never by the sea, nor where it is cold: they lie in the mud there and wait. */
const mild = (x: number, z: number): boolean => { const { temp } = BiomeManager.getGround(x, z).climate; return snowShare(temp) < 0.1 && beachAt(x, z).sea < 0.15; };

/** The frogs round the player: where they are, what they do, their voices and their picture. */
export const Frogs: React.FC<{ worldType: string }> = ({ worldType }) => {
  const work = useMemo(() => {
    const player = { x: 0, y: 0, z: 0, speed: 0, low: false };
    const world: FrogWorld = {
      ground: groundUnder, depth: depthOver, top: WATER_LEVEL, free, grass: (x, z) => { const o = groundAtlas.at(x, z); return o < 0 ? 1 : groundAtlas.data[o + 1]; }, player, song: 0, rand: Math.random,
      splash: (x, z, loud) => {
        addWaterRipple(x, z, 0.22 + 0.2 * loud);
        const near = 1 - Math.hypot(x - player.x, z - player.z) / 22;
        if (near > 0) window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'plunge', depth: 0.1, loudness: 0.34 * near * loud } }));
      },
      croak: (f) => {
        window.dispatchEvent(new CustomEvent('vc-audio-animal', { detail: { what: 'croak', x: f.x, y: f.y, z: f.z, seed: f.own } }));
        if (f.state === 'float') addWaterRings(f.x, f.z);
      },
    };
    return { world, chorus: new Chorus(), frogs: [] as Frog[], picture: new FrogPicture(MOST), tries: 0, company: { x: 0, z: 0, left: 0 }, was: new THREE.Vector3() };
  }, []);

  useEffect(() => () => work.picture.dispose(), [work]);
  useEffect(() => {
    placesInSight.from.set('frogs', (eye, dir) => {
      let best: Frog | null = null, most = 0.96;
      for (const f of work.frogs) {
        const d = Math.hypot(f.x - eye.x, f.y - eye.y, f.z - eye.z);
        if (d > 7 || f.state === 'hide') continue;
        const on = ((f.x - eye.x) * dir.x + (f.y - eye.y) * dir.y + (f.z - eye.z) * dir.z) / Math.max(d, 0.01);
        if (on > most) { most = on; best = f; }
      }
      return best ? [{ page: 'frog', state: best.call > 0 ? 'sing' : best.state, agent: Object.assign(makeAgent(best.x, best.y, best.z, 0, () => 0.5), { air: -0.36 }) }] : [];
    });
    // Debug: __frogs.all, .put(x, z), .song = 0..1 | null, .hold
    const debug = { all: work.frogs, song: null as number | null, hold: false, picture: work.picture, put: (x: number, z: number, yaw = 0): Frog => { const f = makeFrog(x, groundUnder(x, z), z, yaw, Math.random); work.frogs.push(f); return f; }, seat: (x: number, z: number) => seat(work.world, x, z) };
    (window as unknown as { __frogs?: typeof debug }).__frogs = debug;
    return () => { placesInSight.from.delete('frogs'); };
  }, [work]);

  useFrame((_, delta) => {
    if (worldType === WorldType.SKY_ISLANDS) return;
    const { world: w, frogs, picture } = work, p = w.player, dt = Math.min(delta, 0.05);
    const debug = (window as unknown as { __frogs?: { song: number | null; hold: boolean } }).__frogs;
    const went = Math.hypot(playerState.x - work.was.x, playerState.z - work.was.z);
    if (went < 3) p.speed += (went / Math.max(delta, 0.001) - p.speed) * (1 - Math.exp(-dt * 6));
    p.x = work.was.x = playerState.x; p.y = playerState.y; p.z = work.was.z = playerState.z; p.low = playerState.low;
    // From a little before sunset until deep in the night, and in rain at any hour.
    const sun = sharedUniforms.uSunDir.value.y, dusk = 1 - THREE.MathUtils.smoothstep(sun, -0.02, 0.22);
    w.song = debug?.song ?? Math.max(dusk, Math.min(1, sharedUniforms.uRain.value * 1.5) * 0.7);

    for (let i = frogs.length - 1; i >= 0; i--) if (Math.hypot(frogs[i].x - p.x, frogs[i].z - p.z) > GOES) frogs.splice(i, 1);
    work.tries += dt * TRIES;
    // One place a frame at most: the ground there may have to be worked out first.
    if (work.tries >= 1) {
      work.tries = Math.min(work.tries - 1, 1);
      // Where one lives there are more: round the last one that was found first.
      const c = work.company, a = Math.random() * Math.PI * 2, by = c.left-- > 0, d = by ? 0.8 + Math.random() * 3 : COMES[0] + (COMES[1] - COMES[0]) * Math.random();
      const x = (by ? c.x : p.x) + Math.sin(a) * d, z = (by ? c.z : p.z) + Math.cos(a) * d;
      if (frogs.length < MOST && Math.hypot(x - p.x, z - p.z) > 9 && terrainRuntime.knows(x, z) && mild(x, z) && !frogs.some((f) => Math.hypot(f.x - x, f.z - z) < 0.7)) {
        const had = frogs.length;
        if (seat(w, x, z)) frogs.push(makeFrog(x, groundUnder(x, z), z, Math.random() * 6.283, Math.random));
        else if (frogs.filter((f) => f.state === 'float').length < MOST / 2 && shallow(w, x, z)) frogs.push(makeFloater(x, WATER_LEVEL, z, { x, z }, Math.random));
        if (!by && frogs.length > had) work.company = { x, z, left: 30 };
      }
    }
    if (!debug?.hold) { for (const f of frogs) updateFrog(f, w, dt); work.chorus.update(frogs, w, dt); }
    picture.begin();
    for (const f of frogs) if (Math.hypot(f.x - p.x, f.z - p.z) < SEEN) picture.put(f, dt, groundUnder);
    picture.end();
  });
  return <primitive object={work.picture.mesh} />;
};
