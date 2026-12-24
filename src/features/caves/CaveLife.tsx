import React, { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { CHUNK_SIZE_XZ, ISO_LEVEL, WATER_LEVEL } from '@/constants';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { caveSdfAt } from '@features/terrain/logic/terrainService';
import type { ChunkState } from '@/types';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { woodShade } from '@features/terrain/logic/woodShade';
import { swardWear } from '@features/terrain/logic/swardWear';
import { playerState } from '@core/player/PlayerState';
import { findWay, makeColony, updateColony, type BatWorld, type Colony, type Way, type Perch } from './bats';
import { BatPicture } from './batPicture';
import { chosenByBats, roostIn } from './roosts';
import { crackMany, cracksOf } from './crackPicture';
import { growCaves, STRIDE, WORM_STRIDE, type CaveGrowth } from './caveGrowth';
import { scanRows, type CaveSpot } from './caveSpots';
import { alight, dripstoneMany, mushroomMany, wormMany, type Many } from './growthPicture';
import { lampsNear } from './lamps';
import { cavesInSight, type Seen } from '@features/grove/FieldNotes';
import { journal } from '@features/grove/journal';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';

/** Rows of a chunk looked through in one frame. */
const ROWS = 4;
/** Chunks this far off are looked through (in chunks), and how far each kind of thing is drawn (metres). */
const AROUND = 1, BATS_AROUND = 2, SEEN = { close: 9, stone: 34, worms: 46, mushrooms: 17 };
/** Steps between two gatherings of what is drawn (metres). */
const AGAIN = 3;
const MOST = { close: 160, stone: 1100, worms: 2600, mushrooms: 700 };
/** A glow-worm goes dark for a body this near, and for a light this near (metres). */
const SHY = { body: 1.7, light: 7.5 };

/** Bats drawn at most, how far off they are drawn, and how far off they still fly (metres). */
const BATS_DRAWN = 220, BATS_SEEN = 100, BATS_LIVE = 130;

interface Known { cx: number; cz: number; version: number; growth: CaveGrowth | null; colony: Colony | null; perches: Perch[]; /** Seconds until the way out is looked for again, after somebody has dug. */ again: number }
interface Scan { key: string; chunk: ChunkState; row: number; spots: CaveSpot[]; perches: Perch[] | null; way: Generator<void, Way | null> | null; colony: Colony | null; /** Known already: only the way is looked for. */ growth?: CaveGrowth | null }

/** Metres within which bats are heard, and seconds between two sounds of them at least. */
const HEARD = 26, HEARD_EVERY = 0.13;

const solidAt = (x: number, y: number, z: number): boolean => terrainRuntime.isSolidAtWorld(x, y, z) ?? true;
/** Top of the land or the water. */
const topAt = (x: number, z: number): number => { const o = groundAtlas.at(x, z); return Math.max(WATER_LEVEL, o < 0 ? TerrainService.getHeightAt(x, z) : groundAtlas.data[o]); };
/** Dry, open and not a cliff: there bats may come out of the ground. */
const landAt = (x: number, z: number): boolean => { const y = topAt(x, z); return y > WATER_LEVEL + 0.8 && Math.abs(topAt(x + 1.5, z) - y) < 1.2 && Math.abs(topAt(x, z + 1.5) - y) < 1.2 && woodShade.at(x, z) < 0.2; };
/** Insects dance over water and open grass, less over bare ground, and hardly where trees stand close. */
const insectsAt = (x: number, z: number): number => { const o = groundAtlas.at(x, z); return (o < 0 ? 0.3 : groundAtlas.data[o] < WATER_LEVEL ? 1.1 : 0.35 + 0.6 * groundAtlas.data[o + 1]) - 1.2 * woodShade.at(x, z); };

/** Was there a cave here before anyone dug? */
const natural = (x: number, y: number, z: number): boolean => {
  const { climate: c } = BiomeManager.getGround(x, z);
  return caveSdfAt(x, y, z, c.temp, c.humid, c.erosion) < 6;
};

/** Keeps of a list what still has rock behind it and air before it. */
const stillThere = (list: number[], stride: number): number[] => {
  const kept: number[] = [];
  for (let i = 0; i < list.length; i += stride) {
    const [x, y, z, nx, ny, nz] = list.slice(i, i + 6), at = (d: number) => terrainRuntime.densityAtWorld(x + nx * d, y + ny * d, z + nz * d);
    const inside = at(-0.3), before = at(0.45);
    if (inside !== null && before !== null && (inside <= ISO_LEVEL || before > ISO_LEVEL)) continue;
    for (let k = 0; k < stride; k++) kept.push(list[i + k]);
  }
  return kept;
};

/** Everything that lives or grows in the caves round the player. */
export const CaveLife: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const picture = useMemo(() => {
    const close = dripstoneMany(MOST.close, true), stone = dripstoneMany(MOST.stone, false), mushrooms = mushroomMany(MOST.mushrooms), worms = wormMany(MOST.worms), bats = new BatPicture(BATS_DRAWN), cracks = crackMany(), root = new THREE.Group();
    root.add(close.mesh, stone.mesh, mushrooms.mesh, worms.mesh, bats.mesh, cracks.root);
    return { root, close, stone, mushrooms, worms, bats, cracks };
  }, []);
  useEffect(() => () => { picture.close.dispose(); picture.stone.dispose(); picture.mushrooms.dispose(); picture.worms.dispose(); picture.bats.dispose(); picture.cracks.dispose(); }, [picture]);

  const work = useMemo(() => ({
    known: new Map<string, Known>(), scan: null as Scan | null,
    from: new THREE.Vector3(Infinity, 0, 0), fresh: true, shy: 0, lampsIn: 0, hush: 0,
    /** What is drawn of the glow-worms: chunk and place in its list. */
    drawn: [] as { list: number[]; at: number }[],
    /** The player a frame ago, for how fast they go. */
    was: { x: 0, y: 0, z: 0 },
    world: { daylight: 1, rain: 0, solid: solidAt, ground: topAt, insects: insectsAt, player: { x: 0, y: 0, z: 0, speed: 0 }, lamps: [], rand: Math.random } as BatWorld,
  }), [seed, worldType]);

  useEffect(() => {
    const w = window as unknown as { __caves?: unknown };
    w.__caves = { known: work.known, world: () => ({ daylight: work.world.daylight, rain: work.world.rain, lamps: work.world.lamps.length }), again: () => { work.known.clear(); work.fresh = true; }, picture };
    return () => { delete w.__caves; };
  }, [work, picture]);

  // For the field notes: the bat and the glow-worm most nearly looked at.
  useEffect(() => {
    const seen = (page: string, state: string, x: number, y: number, z: number): Seen => ({ page, state, agent: Object.assign(makeAgent(x, y, z, 0, () => 0.5), { air: -0.4 }) });
    cavesInSight.all = (eye, dir) => {
      const out: Seen[] = [], now = sharedUniforms.uTime.value as number;
      /** How far from the middle of the view, or nothing beyond `far`. */
      const off = (x: number, y: number, z: number, far: number): number => { const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z); return d > far ? Infinity : 1 - ((x - eye.x) * dir.x + (y - eye.y) * dir.y + (z - eye.z) * dir.z) / Math.max(d, 0.01); };
      const best = new Map<string, { o: number; s: () => Seen }>();
      for (const { colony } of work.known.values()) for (const b of colony?.bats ?? []) {
        const o = off(b.x, b.y, b.z, 14);
        if (o < (best.get(b.state)?.o ?? 0.3)) best.set(b.state, { o, s: () => seen('bat', b.state, b.x, b.y - 0.1, b.z) });
      }
      for (const { list, at } of work.drawn) {
        const [x, y, z] = [list[at], list[at + 1], list[at + 2]], o = off(x, y, z, 7), dark = alight(now, list[at + STRIDE], list[at + 8]) < 0.2;
        const key = dark ? 'dark' : 'worm';
        if (o < (best.get(key)?.o ?? 0.3)) best.set(key, { o, s: () => seen('glowworm', key, x, y - 0.1, z) });
      }
      // One that has gone dark is not met: only known already does it tell anything.
      if (!journal.met('glowworm')) best.delete('dark');
      for (const { s } of best.values()) out.push(s());
      return out;
    };
    return () => { cavesInSight.all = () => []; };
  }, [work]);

  useFrame(({ camera, gl }, delta) => {
    if (worldType === WorldType.SKY_ISLANDS) return;
    frameProfiler.begin('caves');
    const w = work.world, dt = Math.min(delta, 0.05), now = sharedUniforms.uTime.value as number;
    w.daylight = THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.1, 0.15);
    w.rain = sharedUniforms.uRain.value as number;
    w.player.speed += (Math.hypot(playerState.x - work.was.x, playerState.y - work.was.y, playerState.z - work.was.z) / Math.max(delta, 0.001) - w.player.speed) * (1 - Math.exp(-dt * 6));
    w.player.x = work.was.x = playerState.x; w.player.y = work.was.y = playerState.y; w.player.z = work.was.z = playerState.z;
    const eye = camera.position, pcx = Math.floor(eye.x / CHUNK_SIZE_XZ), pcz = Math.floor(eye.z / CHUNK_SIZE_XZ);

    // --- The caves of one chunk at a time, a few rows a frame ---
    if (work.scan && chunkDataManager.getChunk(work.scan.key)?.density !== work.scan.chunk.density) work.scan = null;
    if (work.scan) {
      const s = work.scan;
      if (s.row < CHUNK_SIZE_XZ) { scanRows(s.chunk, s.row, s.row + ROWS, s.spots); s.row += ROWS; }
      else if (!s.perches) {
        s.perches = chosenByBats(s.chunk.cx, s.chunk.cz) ? roostIn(s.chunk, s.spots, natural) : [];
        const under = s.perches[0];
        if (under) s.way = findWay({ x: under.x, y: under.y - 1.4, z: under.z }, solidAt, topAt, landAt);
      } else if (s.way) {
        const step = s.way.next();
        if (step.done) { s.way = null; if (s.colony) { if (step.value) Object.assign(s.colony, step.value); } else if (step.value) s.colony = makeColony(s.perches, step.value, w); else s.perches = []; }
      } else {
        const near = Math.max(Math.abs(s.chunk.cx - pcx), Math.abs(s.chunk.cz - pcz)) <= AROUND;
        work.known.set(s.key, {
          cx: s.chunk.cx, cz: s.chunk.cz, version: s.chunk.terrainVersion, colony: s.colony, perches: s.perches, again: 0,
          growth: s.growth !== undefined ? s.growth : near ? growCaves(s.chunk, s.spots, natural, s.colony ? [s.colony] : []) : null,
        });
        work.scan = null; work.fresh = true;
      }
    } else for (let d = 0, looked = false; d <= BATS_AROUND && !looked; d++) for (let i = -d; i <= d && !looked; i++) for (let j = -d; j <= d && !looked; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== d || (d > AROUND && !chosenByBats(pcx + i, pcz + j))) continue;
      const key = `${pcx + i},${pcz + j}`, chunk = terrainRuntime.knows((pcx + i + 0.5) * CHUNK_SIZE_XZ, (pcz + j + 0.5) * CHUNK_SIZE_XZ) ? chunkDataManager.getChunk(key) : undefined, known = work.known.get(key);
      if (!chunk) continue;
      // Seen from further off before, only its bats were looked for: they stay as they are.
      if (!known || (!known.growth && d <= AROUND)) { work.scan = { key, chunk, row: 0, spots: [], perches: known?.perches ?? null, way: null, colony: known?.colony ?? null }; looked = true; }
      else if (known.version !== chunk.terrainVersion) {
        // Somebody has been digging: what hung there has come down.
        known.version = chunk.terrainVersion;
        const g = known.growth;
        known.again = 2.5;
        if (known.colony) known.colony.bats = known.colony.bats.filter((b) => terrainRuntime.isSolidAtWorld(b.perch.x - b.perch.nx * 0.3, b.perch.y - b.perch.ny * 0.3, b.perch.z - b.perch.nz * 0.3) !== false);
        if (g) known.growth = { hanging: stillThere(g.hanging, STRIDE), standing: stillThere(g.standing, STRIDE), worms: stillThere(g.worms, WORM_STRIDE), mushrooms: stillThere(g.mushrooms, STRIDE) };
        looked = work.fresh = true;
      } else if (known.again > 0 && known.colony && (known.again -= delta) <= 0) {
        // They try the way anew: perhaps there is an opening now.
        const p = known.colony.bats[0]?.perch;
        if (p) work.scan = { key, chunk, row: CHUNK_SIZE_XZ, spots: [], perches: known.perches, way: findWay({ x: p.x, y: p.y - 1.4, z: p.z }, solidAt, topAt, landAt), colony: known.colony, growth: known.growth };
        looked = true;
      }
    }

    // --- What is near enough to draw ---
    if (work.fresh || work.from.distanceToSquared(eye) > AGAIN * AGAIN) {
      work.fresh = false; work.from.copy(eye);
      work.drawn.length = 0;
      const n = { close: 0, stone: 0, worms: 0, mushrooms: 0 };
      const off = (l: number[], i: number): number => (l[i] - eye.x) ** 2 + (l[i + 1] - eye.y) ** 2 + (l[i + 2] - eye.z) ** 2;
      /** Near by, all but the smallest are drawn finely (and not twice). */
      const isClose = (l: number[], i: number): boolean => l[i + 6] > 0.12 && off(l, i) <= SEEN.close ** 2;
      const take = (to: Many, kind: keyof typeof n, list: number[], stride: number): void => {
        const far = SEEN[kind] ** 2;
        for (let i = 0; i < list.length && n[kind] < MOST[kind]; i += stride) {
          const d = off(list, i);
          if (d > far || (kind === 'stone' && isClose(list, i))) continue;
          for (let k = 0, o = n[kind] * stride; k < stride; k++) to.numbers[o + k] = list[i + k];
          if (kind === 'worms') work.drawn.push({ list, at: i });
          n[kind]++;
        }
      };
      for (const [key, { cx, cz, growth: g }] of work.known) {
        if (Math.max(Math.abs(cx - pcx), Math.abs(cz - pcz)) > BATS_AROUND + 1) { work.known.delete(key); continue; }
        if (!g) continue;
        for (const l of [g.hanging, g.standing]) for (let i = 0; i < l.length && n.close < MOST.close; i += STRIDE) {
          if (!isClose(l, i)) continue;
          for (let k = 0; k < STRIDE; k++) picture.close.numbers[n.close * STRIDE + k] = l[i + k];
          n.close++;
        }
        take(picture.stone, 'stone', g.hanging, STRIDE); take(picture.stone, 'stone', g.standing, STRIDE);
        take(picture.worms, 'worms', g.worms, WORM_STRIDE); take(picture.mushrooms, 'mushrooms', g.mushrooms, STRIDE);
      }
      picture.cracks.show([...work.known.values()].flatMap(({ colony: c }) => (c && c.crack >= 0 ? cracksOf(c.way[c.crack], c.way[c.crack - 1], topAt) : [])));
      picture.close.fill(n.close); picture.stone.fill(n.stone); picture.worms.fill(n.worms); picture.mushrooms.fill(n.mushrooms);
    }

    // --- Glow-worms go dark where somebody comes too near, or brings a light ---
    work.shy -= delta;
    if (work.shy <= 0 && work.drawn.length > 0) {
      work.shy = 0.2;
      const lamps = lampsNear(eye.x, eye.y, eye.z, 40), to = picture.worms.numbers;
      let changed = false;
      work.drawn.forEach(({ list, at }, i) => {
        const x = list[at], y = list[at + 1], z = list[at + 2];
        let near = Math.hypot(x - eye.x, y - eye.y, z - eye.z) - SHY.body;
        for (const l of lamps) near = Math.min(near, Math.hypot(x - l.x, y - l.y, z - l.z) - SHY.light);
        if (near > 0) return;
        const o = at + STRIDE, own = list[at + 8], hush = list[o];
        if (hush > now) return;
        // Dark already: it stays so. Alight: it goes out, the nearest first.
        list[o] = alight(now, hush, own) < 0.02 ? now - 1 : now + own * 0.5 + (near + SHY.light) * 0.09;
        to[i * WORM_STRIDE + STRIDE] = list[o];
        changed = true;
      });
      if (changed) picture.worms.fill(work.drawn.length);
    }
    // --- Bats ---
    picture.bats.begin();
    let bare = false, wings = 0, voices = 0, least = HEARD, from: { x: number; y: number; z: number } | null = null;
    work.hush -= dt;
    if ((work.lampsIn -= delta) <= 0) { work.lampsIn = 0.3; w.lamps = lampsNear(eye.x, eye.y, eye.z, BATS_LIVE); bare = true; }
    for (const { colony } of work.known.values()) {
      if (!colony || Math.hypot(colony.x - eye.x, colony.z - eye.z) > BATS_LIVE) continue;
      const heard = updateColony(colony, dt, w);
      // Nothing grows round the crack.
      const p = bare && colony.crack >= 0 ? colony.way[colony.crack] : null;
      if (p && swardWear.at(p.x, p.z).eaten < 0.85) swardWear.graze(p.x, p.z, 1.1, 0.95);
      for (const b of colony.bats) {
        const d = Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z);
        if (d < BATS_SEEN) picture.bats.put(b, dt, now, b.y < topAt(b.x, b.z) - 0.6);
        // One that comes close is heard to pass.
        if (d < 4 && b.state !== 'asleep' && Math.random() < dt * 1.5) wings++;
        if (d < least) { least = d; from = b; }
      }
      wings += heard.wings; voices += heard.voices;
    }
    picture.bats.end();
    if (from && wings + voices > 0 && work.hush <= 0) {
      work.hush = HEARD_EVERY;
      window.dispatchEvent(new CustomEvent('vc-audio-bats', { detail: { x: from.x, y: from.y, z: from.z, wings, voices } }));
    }

    const lens = (camera as THREE.PerspectiveCamera).projectionMatrix.elements[5];
    picture.worms.material.uniforms.uPixel.value = 2 / (lens * Math.max(1, gl.domElement.height));
    frameProfiler.end('caves');
  });
  return <primitive object={picture.root} />;
};
