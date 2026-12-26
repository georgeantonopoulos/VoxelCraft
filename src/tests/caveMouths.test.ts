import { beforeAll, describe, expect, it, vi } from 'vitest';
const rows = vi.hoisted(() => ({ modifications: [] as string[], groundPickups: [] as string[] }));
vi.mock('@/state/WorldDB', () => {
  const table = (name: keyof typeof rows) => ({ where: () => ({ startsWith: (prefix: string) => ({ uniqueKeys: async () => rows[name].filter((id) => id.startsWith(prefix)) }) }) });
  return { saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [], worldDB: { modifications: table('modifications'), groundPickups: table('groundPickups') } };
});
import { CHUNK_SIZE_XZ, ISO_LEVEL, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y, WATER_LEVEL } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { awayFrom, findMouth, inTheWayOf, leadsOn, learnMouths, mouthsNear, MOUTH, rocksAt, SPREAD, WALK, dampAt, shutMouths, type CaveAt, type CaveMouth } from '@features/terrain/logic/caveMouths';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { caveSdfAt, TerrainService } from '@features/terrain/logic/terrainService';
import { mouthsInTheWay, openMouths, shutHere, spotsOf } from '@/state/openMouths';
import { makeWorldKey } from '@/state/worldKey';

const world = (seed: number): void => { initializeNoise(seed); BiomeManager.reinitialize(seed); BiomeManager.setWorldType(WorldType.DEFAULT); };
const caveAt: CaveAt = (x, y, z, c) => caveSdfAt(x, y, z, c.temp, c.humid, c.erosion);
const search = (n: number): CaveMouth[] => {
  const out: CaveMouth[] = [];
  for (let z = -n; z < n; z++) for (let x = -n; x < n; x++) { const m = findMouth(x, z, caveAt); if (m) out.push(m); }
  return out;
};

describe('cave mouths', () => {
  const all: CaveMouth[] = [];
  beforeAll(() => { for (const seed of [1337, 7, 4242]) { world(seed); all.push(...search(5)); } world(4242); }, 240000);

  it('exist, and are something to look for', () => {
    expect(all.length).toBeGreaterThan(20);
    expect(all.length).toBeLessThan(300 * 0.4);
  });

  it('stand dry at the foot of a face, and lead down to a tunnel one can walk to', () => {
    for (const m of all) {
      expect(m.y).toBeGreaterThan(WATER_LEVEL + MOUTH.dry - 0.01);
      expect(Math.hypot(m.inX, m.inZ)).toBeCloseTo(1, 5);
      const level = Math.hypot(m.end.x - m.x, m.end.z - m.z);
      expect(level).toBeLessThan(MOUTH.far + 0.01);
      expect((m.y + 1.2 - m.end.y) / level).toBeLessThan(MOUTH.steep + 0.01);
    }
  });

  it('never open into a mere pocket', () => {
    const pocket: CaveAt = (x, y, z) => Math.hypot(x, y + 20, z) - 12, tunnel: CaveAt = (_x, y, z) => Math.hypot(y + 20, z) - 4;
    expect(leadsOn({ x: 0, y: -20, z: 0 }, pocket)).toBe(false);
    expect(leadsOn({ x: 0, y: -20, z: 0 }, tunnel)).toBe(true);
  });

  it('are the same every time, with rock over their end', () => {
    const [m] = search(5);
    expect(m).toBeDefined();
    const [ix, iz] = m.id.split(',').map(Number);
    expect(findMouth(ix, iz, caveAt)).toEqual(m);
    expect(columnInfo(m.end.x, m.end.z).height - m.end.y).toBeGreaterThanOrEqual(MOUTH.cover);
  }, 120000);

  it('can be walked into: a floor without pits, room for a head, and no tree in the way', () => {
    for (const seed of [1337, 7, 4242]) {
      world(seed);
      const chunks = new Map<string, ReturnType<typeof TerrainService.generateChunk>>();
      const chunkAt = (x: number, z: number) => {
        const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ), key = `${cx},${cz}`;
        let c = chunks.get(key);
        if (!c) chunks.set(key, c = TerrainService.generateChunk(cx, cz));
        return { c, cx, cz };
      };
      const solid = (x: number, y: number, z: number): boolean => {
        const { c, cx, cz } = chunkAt(x, z), i = Math.round(x) - cx * CHUNK_SIZE_XZ + PAD, k = Math.round(z) - cz * CHUNK_SIZE_XZ + PAD, j = Math.round(y - MESH_Y_OFFSET) + PAD;
        return c.density[i + j * TOTAL_SIZE_XZ + k * TOTAL_SIZE_XZ * TOTAL_SIZE_Y] > ISO_LEVEL;
      };
      for (const m of search(3)) {
        const far = Math.hypot(m.end.x - m.x, m.end.z - m.z), ux = (m.end.x - m.x) / far, uz = (m.end.z - m.z) / far, bad: string[] = [];
        let foot = m.y;
        for (let on = 0; on <= far; on += 0.5) {
          const x = m.x + ux * on, z = m.z + uz * on;
          let y = foot + 1.4;
          while (y > foot - 6 && !solid(x, y, z)) y -= 0.5;
          if (foot - y > 1.9 || solid(x, y + 1, z) && solid(x, y + 1.5, z)) bad.push(`${on} m in: floor from ${foot.toFixed(1)} to ${y.toFixed(1)}`);
          for (const up of [1.4, 2]) if (solid(x, y + up, z)) bad.push(`${on} m in: rock at ${up} m over the floor`);
          foot = y;
        }
        expect(bad, `seed ${seed}, mouth ${m.id}`).toEqual([]);
        expect(chunkAt(m.x, m.z).c.mouths.map((o) => o.id)).toContain(m.id);
      }
      for (const [key, c] of chunks) {
        const [cx, cz] = key.split(',').map(Number);
        for (let i = 0; i < c.treePositions.length; i += 5) for (const m of c.mouths) {
          expect(inTheWayOf(m, c.treePositions[i] + cx * CHUNK_SIZE_XZ, c.treePositions[i + 2] + cz * CHUNK_SIZE_XZ, c.treePositions[i + 1])).toBe(false);
        }
      }
    }
    world(4242);
  }, 240000);

  it('stay shut where somebody already lives, and the land there is as it was', () => {
    world(4242);
    const m = search(5)[0], cx = Math.floor(m.x / CHUNK_SIZE_XZ), cz = Math.floor(m.z / CHUNK_SIZE_XZ);
    const near = (x0: number, z0: number, x1: number, z1: number) => mouthsNear(x0, z0, x1, z1, caveAt);
    shutMouths([]);
    expect(mouthsInTheWay([{ x: m.x + 5, z: m.z }], [], near)).toEqual([m.id]);
    expect(mouthsInTheWay([], [[cx, cz]], near)).toEqual([m.id]);
    expect(mouthsInTheWay([{ x: m.x + 90, z: m.z }], [[cx + 4, cz]], near)).not.toContain(m.id);
    const open = TerrainService.generateChunk(cx, cz).density;
    shutMouths([m.id]);
    const closed = TerrainService.generateChunk(cx, cz);
    expect(closed.mouths).toEqual([]);
    expect(closed.density).not.toEqual(open);
    // The main thread hears of a mouth from a chunk; one that is shut stays shut.
    learnMouths([m]);
    expect(near(m.x, m.z, m.x, m.z)).toEqual([]);
    shutMouths('all');
    expect(near(m.x - 500, m.z - 500, m.x + 500, m.z + 500)).toEqual([]);
    shutMouths([]);
    expect(awayFrom(m, m.x, m.z)).toBe(0);
  }, 120000);

  it('change nothing beyond the land that counts as theirs, and meet the next chunk exactly', () => {
    // Pickups are known by their place in a chunk's lists: a changed list in a chunk that keeps no mouth shut would bring back the wrong stone.
    const missed: string[] = [], torn: string[] = [];
    let changed = 0;
    for (const seed of [1337, 7]) {
      world(seed);
      for (const m of search(4)) {
        const near = (x0: number, z0: number, x1: number, z1: number) => mouthsNear(x0, z0, x1, z1, caveAt);
        const mx = Math.floor((m.x + m.end.x) / 2 / CHUNK_SIZE_XZ), mz = Math.floor((m.z + m.end.z) / 2 / CHUNK_SIZE_XZ);
        const made = (shut: string[]) => { shutMouths(shut); return [-1, 0, 1].flatMap((dz) => [-1, 0, 1].map((dx) => TerrainService.generateChunk(mx + dx, mz + dz))); };
        const open = made([]), closed = made([m.id]);
        shutMouths([]);
        const at = (c: (typeof open)[0], x: number, y: number, z: number) => c.density[x + PAD + y * TOTAL_SIZE_XZ + (z + PAD) * TOTAL_SIZE_XZ * TOTAL_SIZE_Y];
        open.forEach((c, i) => {
          const cx = mx + i % 3 - 1, cz = mz + Math.floor(i / 3) - 1, was = closed[i];
          const same = (['stickPositions', 'rockPositions', 'floraPositions', 'largeRockPositions'] as const).every((k) => c[k].length === was[k].length && c[k].every((v, j) => v === was[k][j]));
          if (!same) { changed++; if (!mouthsInTheWay([], [[cx, cz]], near).includes(m.id)) missed.push(`${seed}: ${cx},${cz}`); }
          if (i % 3 === 2) return;
          // The border columns, as each of the two chunks has them, wherever a surface runs between two cells.
          for (let z = 0; z < CHUNK_SIZE_XZ; z++) for (let y = 1; y < TOTAL_SIZE_Y; y++) {
            const a = at(c, CHUNK_SIZE_XZ, y, z), b = at(open[i + 1], 0, y, z), a0 = at(c, CHUNK_SIZE_XZ, y - 1, z), b0 = at(open[i + 1], 0, y - 1, z);
            if ((a > ISO_LEVEL) !== (a0 > ISO_LEVEL) && (Math.abs(a - b) > 1e-3 || Math.abs(a0 - b0) > 1e-3)) torn.push(`${seed}: ${cx},${cz} at ${z}, ${y}: ${a} and ${b}`);
          }
        });
      }
    }
    world(4242);
    expect(changed).toBeGreaterThan(5);
    expect(missed).toEqual([]);
    expect(torn.slice(0, 5)).toEqual([]);
  }, 240000);

  it('have rocks at their foot and ferns beside them, and nothing in the way in', () => {
    world(4242);
    let great = 0, lying = 0;
    const some = search(5);
    learnMouths(some);
    for (const m of some) {
      const far = Math.hypot(m.end.x - m.x, m.end.z - m.z), ux = (m.end.x - m.x) / far, uz = (m.end.z - m.z) / far;
      const rocks = rocksAt(m);
      expect(rocksAt(m)).toEqual(rocks);
      for (const r of rocks) {
        expect(Math.abs((r.x - m.x) * -uz + (r.z - m.z) * ux) - r.r * SPREAD).toBeGreaterThan(WALK - 0.001);
        expect(awayFrom(m, r.x, r.z)).toBeLessThan(7);
        if (r.r >= 1) great++;
      }
      for (let on = -6; on < 6; on++) expect(dampAt(m.x + ux * on, m.z + uz * on)).toBeLessThan(0.001);
      expect(dampAt(m.x - uz * 2, m.z + ux * 2)).toBeGreaterThan(0.5);
      const c = TerrainService.generateChunk(Math.floor(m.x / CHUNK_SIZE_XZ), Math.floor(m.z / CHUNK_SIZE_XZ));
      lying += c.largeRockPositions.length / 6;
    }
    expect(great).toBeGreaterThan(some.length * 2);
    expect(lying).toBeGreaterThan(some.length * 2);
  }, 120000);

  it('get no new rock where the ground was levelled since', () => {
    world(4242);
    for (const m of search(5).slice(0, 6)) {
      const cx = Math.floor(m.x / CHUNK_SIZE_XZ), cz = Math.floor(m.z / CHUNK_SIZE_XZ), made = TerrainService.generateChunk(cx, cz), flat: { voxelIndex: number; density: number; material: number }[] = [];
      // Everything within 9 m of the mouth cut or filled to one height.
      const level = Math.round(m.y - MESH_Y_OFFSET) + PAD;
      for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) if (Math.hypot(x - PAD + cx * CHUNK_SIZE_XZ - m.x, z - PAD + cz * CHUNK_SIZE_XZ - m.z) < 9) {
        for (let y = 1; y < TOTAL_SIZE_Y - 1; y++) flat.push({ voxelIndex: x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y, density: y <= level ? 1 : -1, material: 2 });
      }
      const places = (c: typeof made) => Array.from({ length: c.largeRockPositions.length / 6 }, (_, i) => [0, 2, 3].map((k) => c.largeRockPositions[i * 6 + k]).join()), before = new Set(places(made));
      const near = new Set(rocksAt(m).map((r) => [r.x - cx * CHUNK_SIZE_XZ, r.z - cz * CHUNK_SIZE_XZ, r.r].map(Math.fround).join()));
      expect(places(TerrainService.generateChunk(cx, cz, flat as never)).filter((p) => near.has(p) && !before.has(p))).toEqual([]);
    }
  }, 120000);

  it('that were open before there were rocks stay open, and bare where somebody lives', async () => {
    world(4242);
    const [m, other] = search(5), saved = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); } } });
    try {
      rows.modifications = []; rows.groundPickups = [];
      saved.set('vc-mouths-v1-4242:DEFAULT', JSON.stringify({ shut: [] }));
      saved.set('vc-logs-v1-4242', JSON.stringify([{ position: [m.x, m.y, m.z] }]));
      await openMouths(WorldType.DEFAULT, 4242, caveAt);
      const near = (o: CaveMouth) => mouthsNear(o.x, o.z, o.x, o.z, caveAt).map((n) => n.id);
      for (let visit = 0; visit < 2; visit++) {
        expect(near(m)).toContain(m.id);
        expect(rocksAt(m)).toEqual([]);
        expect(rocksAt(other).length).toBeGreaterThan(0);
        // Built there later: decided is decided.
        saved.set('vc-logs-v1-4242', JSON.stringify([{ position: [other.x, other.y, other.z] }]));
        await openMouths(WorldType.DEFAULT, 4242, caveAt);
      }
    } finally { vi.unstubAllGlobals(); shutMouths([]); }
  }, 120000);

  it('stay shut where the ground was only dug, or only picked over, and the choice is kept', async () => {
    world(4242);
    const m = search(5)[0], here = `${makeWorldKey(4242, WorldType.DEFAULT)}|${Math.floor(m.x / CHUNK_SIZE_XZ)},${Math.floor(m.z / CHUNK_SIZE_XZ)}`;
    const saved = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); } } });
    try {
      for (const table of ['modifications', 'groundPickups'] as const) {
        saved.clear(); rows.modifications = []; rows.groundPickups = []; rows[table] = [here];
        await openMouths(WorldType.DEFAULT, 4242, caveAt);
        expect(shutHere(), table).toEqual([m.id]);
      }
      // Entered again, with nothing there any more: decided is decided.
      rows.groundPickups = [];
      await openMouths(WorldType.DEFAULT, 4242, caveAt);
      expect(shutHere()).toEqual([m.id]);
      saved.clear();
      await openMouths(WorldType.DEFAULT, 4242, caveAt);
      expect(shutHere()).toEqual([]);
    } finally { vi.unstubAllGlobals(); shutMouths([]); }
  }, 120000);

  it('finds everything a world holds, in every form it was ever saved', () => {
    const saves: Record<string, unknown> = {
      'vc-logs-v1-5': [{ position: [1, 0, 2] }],
      'vc-objects-v1-5:DEFAULT': { items: [{ position: [3, 0, 4] }], entities: [{ p: [5, 0, 6] }] },
      'vc-felled-v1-5:DEFAULT': { gen: 16, trees: [{ at: [7, 0, 8], p: [9, 0, 10] }] },
      'vc-ropes-v1-5:DEFAULT': [{ at: [11, 0, 12], foot: [13, 0, 14] }, { id: 'in the pack' }],
      'vc-trees-v1-5:DEFAULT': [{ x: 15, y: 0, z: 16 }],
      'vc-place-v1-5:DEFAULT': { x: 17, y: 0, z: 18, yaw: 0, gen: 16 },
    };
    const found = (s: Record<string, unknown>) => spotsOf('DEFAULT', 5, (k) => s[k] ?? null).map((p) => p.x);
    expect(found(saves)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17]);
    expect(found({ 'vc-logs-v1-5': { gen: 16, logs: [{ position: [1, 0, 2] }] } })).toEqual([1]);
    expect(found({ 'vc-logs-v1-5': 'broken' })).toEqual([]);
  });
});
