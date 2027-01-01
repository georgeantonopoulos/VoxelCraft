import type { Solid } from '@features/creatures/wildlife/going';
import { spreadAlarm } from '@features/creatures/wildlife/needs';
import { threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { updatePack } from '@features/creatures/wildlife/pack';
import { makeAgent, updateBoars, updateDeer, updateHares, updateRootling, type Agent, type Group, type GroupKind, type PlayerInfo, type RootlingState, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

/** A made-up wood to run animals through: hills, a lake, a cliff, trunks and boulders, a fallen log here and there. */
export const makeWood = (seed: number, trees = 700): { world: WildlifeWorld; solids: Solid[] } => {
  const rand = mulberry32(seed), solids: Solid[] = [], half = 100;
  const lake = { x: 45, z: -30, r: 22 };
  const height = (x: number, z: number): number => {
    const hills = 14 + Math.sin(x * 0.05) * 2.2 + Math.cos(z * 0.043 + 1) * 2.4 + Math.sin((x + z) * 0.11) * 0.5;
    const cliff = x < -55 ? 9 : 0, d = Math.hypot(x - lake.x, z - lake.z);
    return hills + cliff - Math.max(0, Math.min(1, (lake.r + 6 - d) / 10)) * 14;
  };
  for (let i = 0; i < trees; i++) {
    const x = (rand() - 0.5) * 2 * half, z = (rand() - 0.5) * 2 * half, y = height(x, z);
    if (y < 5.5 || solids.some((s) => Math.hypot(s.ax - x, s.az - z) < 2.4) || Math.hypot(x, z) < 4) continue;
    if (i % 12 === 0) solids.push({ ax: x, az: z, bx: x, bz: z, r: 0.7 + rand() * 0.7, low: y - 0.3, top: y + 1 });
    else if (i % 17 === 0) { const a = rand() * 6.3; solids.push({ ax: x, az: z, bx: x + Math.cos(a) * 4, bz: z + Math.sin(a) * 4, r: 0.22, low: y, top: y + 0.45 }); }
    else solids.push({ ax: x, az: z, bx: x, bz: z, r: 0.3 + rand() * 0.25, low: y - 1, top: y + 8 });
  }
  const cells = new Map<string, Solid[]>();
  for (const s of solids) for (let a = Math.floor((Math.min(s.ax, s.bx) - 2) / 8); a <= Math.floor((Math.max(s.ax, s.bx) + 2) / 8); a++) for (let b = Math.floor((Math.min(s.az, s.bz) - 2) / 8); b <= Math.floor((Math.max(s.az, s.bz) + 2) / 8); b++) {
    const k = `${a},${b}`; const c = cells.get(k); if (c) c.push(s); else cells.set(k, [s]);
  }
  const world = {
    groundAt: height, waterAt: (x: number, z: number) => (height(x, z) < 4.2 ? 4.5 : null), habitat: () => 1, wind: { x: 0.924, z: 0.382 }, conditions: { daylight: 1, rain: 0 },
    solids: (x: number, z: number, reach: number, out: Solid[]) => {
      out.length = 0;
      for (let a = Math.floor((x - reach) / 8); a <= Math.floor((x + reach) / 8); a++) for (let b = Math.floor((z - reach) / 8); b <= Math.floor((z + reach) / 8); b++) for (const s of cells.get(`${a},${b}`) ?? []) if (!out.includes(s)) out.push(s);
      return out;
    },
  } as WildlifeWorld;
  return { world, solids };
};

export const gap = (s: Solid, x: number, z: number): number => {
  const dx = s.bx - s.ax, dz = s.bz - s.az, l = dx * dx + dz * dz, t = l > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l)) : 0;
  return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.r;
};

export interface Tally { seconds: number; inside: number; stuck: number; still: number; spun: number; slid: number; stops: number; steps: number; wet: number; cliffs: number; close: number; ms: number; animalFrames: number }

/** Runs one group through the wood with somebody walking after it now and then, and counts what looks wrong. */
export const runThrough = (kind: GroupKind | 'rootling', seed: number, seconds: number, DT = 1 / 30): Tally => {
  const { world, solids } = makeWood(seed), rand = mulberry32(seed * 7 + 1);
  const tall = solids.filter((s) => s.top - world.groundAt(s.ax, s.az) > 0.9);
  const n = kind === 'fox' || kind === 'rootling' ? 1 : kind === 'wolf' ? 4 : 3;
  const free = (): [number, number] => { for (;;) { const x = (rand() - 0.5) * 60, z = (rand() - 0.5) * 60; if (world.waterAt(x, z) === null && solids.every((s) => gap(s, x, z) > 0.7)) return [x, z]; } };
  const [x0, z0] = free();
  const g: Group = { kind: kind === 'rootling' ? 'deer' : kind, state: 'graze', timer: 3, tx: 0, ty: 0, tz: 0, members: [] };
  while (g.members.length < n) { const x = x0 + (rand() - 0.5) * 7, z = z0 + (rand() - 0.5) * 7; if (solids.every((s) => gap(s, x, z) > 0.7) && g.members.every((m) => Math.hypot(m.x - x, m.z - z) > 1.3)) g.members.push(makeAgent(x, world.groundAt(x, z), z, 0, rand)); }
  const player: PlayerInfo = { x: x0 + 40, y: 10, z: z0, speed: 0 };
  const guide: RootlingState = { active: true, agent: g.members[0], mode: 'lead', targetX: -x0 * 3 - 20, targetZ: 70, timer: 0 };
  const live = { deer: updateDeer, hare: updateHares, boar: updateBoars, fox: updateFox, wolf: updatePack } as Record<string, (g: Group, dt: number, p: PlayerInfo, w: WildlifeWorld, r: () => number) => void>;
  const t: Tally = { seconds: 0, inside: 0, stuck: 0, still: 0, spun: 0, slid: 0, stops: 0, steps: 0, wet: 0, cliffs: 0, close: 0, ms: 0, animalFrames: 0 };
  const was = new Map<Agent, { x: number; y: number; z: number; yaw: number; v: number; px: number; pz: number; since: number; wished: number }>();
  for (let i = 0; i < seconds / DT; i++) {
    const [lead] = g.members, d = Math.hypot(lead.x - player.x, lead.z - player.z) || 1;
    // Half a minute's peace, then somebody comes after them for a quarter.
    const chase = kind === 'rootling' ? d > 6 : (i * DT) % 45 > 30, pace = kind === 'rootling' ? 5 : 6.5;
    player.speed = chase ? pace : 0;
    if (chase && d > 0.5) { player.x += ((lead.x - player.x) / d) * pace * DT; player.z += ((lead.z - player.z) / d) * pace * DT; }
    else if (kind !== 'rootling' && (i * DT) % 45 < 1) { player.x = lead.x + 70; player.z = lead.z; }
    const t0 = performance.now();
    if (kind === 'rootling') { updateRootling(guide, DT, player, world); if (guide.mode !== 'lead' && guide.mode !== 'wait') { guide.mode = 'lead'; guide.targetX = -guide.targetX; guide.targetZ = -guide.targetZ; } }
    else { live[kind](g, DT, threatTo(g, [g], player), world, rand); spreadAlarm([g], rand); }
    t.ms += performance.now() - t0;
    for (const a of g.members) {
      t.animalFrames++; t.seconds += DT;
      if (!(a.air! > 0) && tall.some((s) => a.y > s.low - 0.8 && gap(s, a.x, a.z) < 0)) t.inside += DT;
      if (world.waterAt(a.x, a.z) !== null) t.wet += DT;
      if (g.members.some((b) => b !== a && Math.hypot(b.x - a.x, b.z - a.z) < 0.5)) t.close += DT;
      const v = Math.hypot(a.vx, a.vz), w = was.get(a);
      if (w) {
        const mx = a.x - w.x, mz = a.z - w.z, turned = Math.abs(Math.atan2(Math.sin(a.yaw - w.yaw), Math.cos(a.yaw - w.yaw))) / DT, moved = Math.hypot(mx, mz);
        const side = Math.abs(mx * Math.cos(a.yaw) - mz * Math.sin(a.yaw)) / DT;
        if (turned > 4.5 && moved / DT > 2.5 && kind !== 'hare') t.spun += DT;
        if (side > 0.7) t.slid += DT;
        if (w.v > 3 && v < 0.3) t.stops++;
        if (Math.abs(a.y - w.y) > 0.12 + moved * 1.6) t.steps++;
        if (Math.abs(world.groundAt(a.x, a.z) - world.groundAt(w.x, w.z)) > 0.3 + moved * 2.5) t.cliffs++;
        // Wants to be elsewhere and gets nowhere, for more than a second.
        // (Who waits its turn, or gets to its feet first, says so in `acts`; who follows wants to be with the first.)
        const does = a.acts ?? g.state, to = a === lead || kind === 'wolf' ? { x: g.tx, z: g.tz } : lead;
        const wants = does === 'flee' || does === 'walk' && Math.hypot(to.x - a.x, to.z - a.z) > 6 || kind === 'rootling' && guide.mode === 'lead';
        if (!wants || Math.hypot(a.x - w.px, a.z - w.pz) > 0.4) { w.px = a.x; w.pz = a.z; w.since = 0; } else { w.since += DT; if (w.since > 1) t.stuck += DT; }
        Object.assign(w, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, v });
      } else was.set(a, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, v, px: a.x, pz: a.z, since: 0, wished: 0 });
    }
  }
  return t;
};
