import * as THREE from 'three';
import { Bounce, bounceBlock, bounceFits, bounceHere, NET, type BounceWorld } from '@core/render/bounce';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { TREE_STRIDE, treeVariant } from '@features/flora/logic/treeInstance';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { doorFrame, frameOf } from '@features/building/logic/pieceFrame';
import { pieceHalfDepth, ruleOf } from '@features/building/logic/pieces';
import { useLogStore, type LogData } from '@state/LogStore';
import { useSettingsStore } from '@state/SettingsStore';
import { CHUNK_SIZE_XZ } from '@/constants';
import { boxShape, crownShape, Matter, type Land, type Shape } from './matter';

/**
 * Keeps the light that bounces (`core/render/bounce.ts`) in step with the world: follows the player, notes which land,
 * trees and builds changed, and hands the sun on to the rays.
 */

/** Milliseconds a frame for looking at the world. */
const WORK_MS = 0.18;
/** Foliage lets light through and throws it about; seen as a whole it is a dark green. */
const LEAVES = [0.055, 0.085, 0.03] as const, NEEDLES = [0.04, 0.06, 0.035] as const, WOOD = [0.2, 0.15, 0.1] as const;
/** Light lost in a metre of crown. */
const THICK: Partial<Record<number, number>> = { [TreeType.OAK]: 0.16, [TreeType.JUNGLE]: 0.16, [TreeType.PINE]: 0.2, [TreeType.ACACIA]: 0.12, [TreeType.GUM]: 0.09, [TreeType.PALM]: 0.08 };
/** Furthest a crown or a log reaches out of the chunk it stands in (m). */
const REACH = 12;
/** Seconds the nets are filled faster after a change. */
const BUSY = 4;
/** While nobody sees the nets yet, more: until then the light is the plain one. */
const HASTE_MS = 1.2;
/** Seconds after which they come in although the world round them is still changing. */
const PATIENCE = 6;
/** Of the plain light, what a place without any light keeps at night. */
const NIGHT_LEAST = 0.5;

export interface BounceScene {
  at: { x: number; y: number; z: number };
  /** The hour or the weather changed at a stroke. */
  jumped: boolean; dt: number;
  /** How far the sky's light is turned down for an eye underground, and what else it is scaled by. */
  dimmed: number; skyGain: number; /** 0 by day .. 1 at night. */ night: number;
  way: THREE.Vector3; sun: THREE.Color; sky: THREE.Color; ground: THREE.Color;
  wide?: THREE.DirectionalLight['shadow'];
}

/** For looking at it: `__bounce.set(0)` shows the plain light, `set(1)` the nets; `layers = n` fills so many a frame, 0 none (to time it); `stats()`; `await time(n)` the ms of n layers, alone; `await ask(x, y, z, net?)` reads the probe there. */
const debug = { strength: 1, layers: null as number | null, stats: (): unknown => null, time: (_n: number): Promise<unknown> | null => null, ask: (_x: number, _y: number, _z: number, _net?: number): unknown => null, set(v: number): void { debug.strength = v; } };
if (typeof window !== 'undefined') (window as unknown as { __bounce: typeof debug }).__bounce = debug;

const bounceSun = new THREE.Vector3();
const keyOf = (cx: number, cz: number): string => `${cx},${cz}`;

export class BounceKeeper {
  private readonly near = new Matter(NET.near);
  private readonly far = new Matter(NET.far);
  private bounce: Bounce | null = null;
  private readonly lands = new Map<string, Land & { from: unknown; version: number; rows: unknown; trees: string }>();
  private stamps = 0;
  /** Chunks whose voxels, and whose neighbours' trees, have to be looked at again. */
  private readonly changed = new Set<string>();
  private shown = 0;
  /** How many wide layers must be laid before the nets come in: a whole round of them since the world was taken in. */
  private enough = Infinity;
  private waited = 0;
  private sinceTrees = 0;
  private logs: Record<string, LogData> = {};
  private readonly sunLight = new THREE.Color();
  private readonly skyLight = new THREE.Color();
  private readonly ground = new THREE.Color();
  private readonly held = new THREE.Color();
  private spent = 0;
  private frame = 0;
  private busy = 0;
  private readonly stood = new THREE.Vector3();

  /** Milliseconds the chip, and the processor, take for one layer when nothing else is drawn. */
  private async time(renderer: THREE.WebGLRenderer, world: BounceWorld, n: number): Promise<{ each: number; cpu: number }> {
    const { queue } = (renderer as unknown as { backend: { device: { queue: { onSubmittedWorkDone(): Promise<void> } } } }).backend.device;
    await queue.onSubmittedWorkDone();
    const t = performance.now();
    this.bounce?.update(renderer, world, n);
    const cpu = performance.now() - t;
    await queue.onSubmittedWorkDone();
    return { each: (performance.now() - t) / n, cpu: cpu / n };
  }

  /** Listen to the world; gives back what stops it. */
  attend(): () => void {
    // Most news of a chunk is only new colours or a new body: nothing the nets know of.
    const note = ({ key }: { key: string }) => {
      const land = this.lands.get(key), chunk = chunkDataManager.getChunk(key), [cx, cz] = key.split(',').map(Number);
      if (land && chunk && land.from === terrainRuntime.voxels(cx, cz)?.density && land.version === (chunk.terrainVersion ?? 0) && land.rows === chunk.treePositions) return;
      this.changed.add(key);
    };
    const off = (['chunk-ready', 'chunk-updated', 'chunk-generated'] as const).map((e) => chunkDataManager.on(e, note));
    this.takeLogs(useLogStore.getState().logs);
    off.push(useLogStore.subscribe((s) => this.takeLogs(s.logs)));
    debug.stats = () => ({ shown: this.shown, laid: this.bounce?.laid, near: this.near.settled, far: this.far.settled, ms: this.spent, lands: this.lands.size });
    debug.ask = (x, y, z, net = 0) => this.bounce?.ask(x, y, z, net).then((faces) => ({ faces, sun: this.sunLight.toArray(), sky: this.skyLight.toArray(), ground: this.ground.toArray(), way: bounceSun.toArray() }));
    return () => { off.forEach((f) => f()); this.bounce?.dispose(); this.bounce = null; this.near.dispose(); this.far.dispose(); bounceBlock.near.w = bounceBlock.far.w = 0; };
  }

  /** The sky's light map was made anew with this colour for the ground. */
  skyHolds(ground: THREE.Color): void { this.held.copy(ground); }

  private takeLogs(logs: Record<string, LogData>): void {
    const was = this.logs;
    this.logs = logs;
    const touch = (l: LogData | undefined) => { if (l?.state === 'placed') this.changed.add(keyOf(Math.floor(l.position[0] / CHUNK_SIZE_XZ), Math.floor(l.position[2] / CHUNK_SIZE_XZ))); };
    if (was === logs) return;
    for (const id of new Set([...Object.keys(was), ...Object.keys(logs)])) if (was[id] !== logs[id]) { touch(was[id]); touch(logs[id]); }
  }

  /** What stands on a chunk or reaches over it. `told` changes whenever that does. */
  private shapesOf(cx: number, cz: number): { shapes: Shape[]; told: string } {
    const shapes: Shape[] = [], told: string[] = [], x0 = cx * CHUNK_SIZE_XZ, z0 = cz * CHUNK_SIZE_XZ;
    const over = (x: number, z: number, r: number) => x + r > x0 - 2 && x - r < x0 + CHUNK_SIZE_XZ + 2 && z + r > z0 - 2 && z - r < z0 + CHUNK_SIZE_XZ + 2;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const trees = terrainRuntime.voxels(cx + dx, cz + dz) ? chunkDataManager.getChunk(keyOf(cx + dx, cz + dz))?.treePositions : null;
      if (!trees) continue;
      for (let i = 0; i + 4 < trees.length; i += TREE_STRIDE) {
        const kind = trees[i + 3], size = trees[i + 4] || 1, x = trees[i] + (cx + dx) * CHUNK_SIZE_XZ, z = trees[i + 2] + (cz + dz) * CHUNK_SIZE_XZ;
        if (!THICK[kind] || !over(x, z, REACH * size)) continue;
        const crown = TreeGeometryFactory.crown(kind, treeVariant(kind, trees[i], trees[i + 2]));
        if (!crown || !over(x, z, crown.reach * size)) continue;
        shapes.push(crownShape(x, trees[i + 1] + (crown.low + crown.high) / 2 * size, z, crown.reach * 0.92 * size, (crown.high - crown.low) / 2 * size, THICK[kind]! / size, kind === TreeType.PINE ? NEEDLES : LEAVES));
        told.push(`${x.toFixed(1)},${z.toFixed(1)},${size.toFixed(2)}`);
      }
    }
    for (const l of Object.values(this.logs)) {
      if (l.state !== 'placed' || ruleOf(l.kind).furniture || l.kind === 'window' || l.kind === 'shelf' || !over(l.position[0], l.position[2], l.length)) continue;
      const f = l.kind === 'door' ? doorFrame(l) : frameOf(l);
      shapes.push(boxShape(f.center, f.q, new THREE.Vector3(l.radius, l.length / 2, pieceHalfDepth(l)), WOOD));
      told.push(`${l.id}:${l.position.join()}:${l.rotation.join()}:${l.open ? 1 : 0}`);
    }
    return { shapes, told: told.join(';') };
  }

  private asOf(key: string): { version: number; rows: unknown } {
    const chunk = chunkDataManager.getChunk(key);
    return { version: chunk?.terrainVersion ?? 0, rows: chunk?.treePositions };
  }

  /** Is the land round this place loaded? Where none is yet the nets hold empty air, and would call that finished. */
  private landRound(x: number, z: number): boolean {
    const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!terrainRuntime.voxels(cx + dx, cz + dz)) return false;
    return true;
  }

  /** Land that is no longer there is let go: each chunk holds close to a megabyte. */
  forgetLand(): void {
    for (const key of this.lands.keys()) { const [cx, cz] = key.split(',').map(Number); if (!terrainRuntime.voxels(cx, cz)) this.lands.delete(key); }
  }

  private readonly landOf = (cx: number, cz: number): Land | null => {
    const key = keyOf(cx, cz), voxels = terrainRuntime.voxels(cx, cz);
    if (!voxels) { this.lands.delete(key); return null; }
    let land = this.lands.get(key);
    if (!land || land.from !== voxels.density) {
      const { shapes, told } = this.shapesOf(cx, cz);
      this.lands.set(key, land = { density: voxels.density, material: voxels.material, from: voxels.density, stamp: ++this.stamps, shapes, trees: told, ...this.asOf(key) });
    }
    return land;
  };

  /** Take in what was noted: the land itself at once, its neighbours only if something of it reaches over them. */
  private takeChanges(): void {
    if (this.changed.size === 0) return;
    // One chunk a frame is enough, and never felt.
    const key = this.changed.values().next().value as string, [cx, cz] = key.split(',').map(Number);
    this.changed.delete(key);
    let anew = false;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const k = keyOf(cx + dx, cz + dz), land = this.lands.get(k), own = dx === 0 && dz === 0;
      if (!land) continue;
      if (own) Object.assign(land, this.asOf(k));
      const { shapes, told } = this.shapesOf(cx + dx, cz + dz);
      if (own || told !== land.trees) { land.shapes = shapes; land.trees = told; land.stamp = ++this.stamps; anew = true; }
    }
    // Land no net knew of may have come where a net holds nothing yet.
    if (anew || !this.lands.has(key)) { this.near.look(); this.far.look(); }
  }

  update(renderer: THREE.WebGLRenderer, s: BounceScene): void {
    const sunMap = (s.wide?.map as unknown as THREE.RenderTarget | null)?.depthTexture;
    const settings = useSettingsStore.getState(), on = settings.bounce && settings.shadows && bounceFits(renderer) && !!sunMap;
    const { near, far } = bounceBlock;
    bounceHere.fits = bounceFits(renderer);
    if (!on) { this.shown = near.w = far.w = 0; this.enough = Infinity; this.waited = 0; this.lands.clear(); this.changed.clear(); this.near.look(); this.far.look(); this.bounce?.forget(); return; }
    if (debug.layers === 0) { far.w = this.shown * debug.strength; return; }
    const from = performance.now();
    this.bounce ??= new Bounce();
    const gone = this.near.follow(s.at.x, s.at.y, s.at.z), goneFar = this.far.follow(s.at.x, s.at.y, s.at.z);
    if (gone || goneFar || s.jumped) { this.bounce.forget(); if (gone || goneFar) { this.shown = 0; this.waited = 0; } this.enough = Infinity; }
    this.takeChanges();
    // Crowns are only known once a tree of that kind was drawn.
    if ((this.sinceTrees += s.dt) > 3) { this.forgetLand(); if (this.changed.size === 0) { this.sinceTrees = 0; this.lookAtTrees(); } }
    const ms = this.shown === 0 ? HASTE_MS : WORK_MS;
    this.near.work(this.landOf, ms);
    this.far.work(this.landOf, ms / 2);

    bounceSun.copy(s.way);
    this.sunLight.copy(s.sun).multiplyScalar(s.skyGain);
    this.skyLight.copy(s.sky).multiplyScalar(1.2 * s.skyGain);
    this.ground.copy(s.ground).multiplyScalar(s.skyGain);
    const world: BounceWorld = {
      near: this.near, far: this.far, sunMap, sunView: s.wide!.matrix, sunBias: s.wide!.bias * 2,
      sunWay: s.way, sunLight: this.sunLight, skyLight: this.skyLight, ground: this.ground,
    };
    // At first, and after a jump in time, faster: nobody should see the light come in.
    const { laid } = this.bounce, young = laid[1] < NET.high * 3 || this.shown === 0;
    // Then a layer every second frame while one walks or something changed, and now and then when all is still.
    this.busy -= s.dt;
    const { middle } = this.near;
    if (!middle.equals(this.stood) || !this.near.settled || !this.far.settled) { this.busy = BUSY; this.stood.copy(middle); }
    const due = ++this.frame % (this.busy > 0 ? 2 : 4) === 0 ? 1 : 0;
    this.bounce.update(renderer, world, debug.layers ?? (young ? 4 : due));
    debug.time = (n) => this.time(renderer, world, n);

    near.set((this.near.middle.x) * NET.near, this.near.middle.y * NET.near, this.near.middle.z * NET.near, 0);
    far.set(this.far.middle.x * NET.far, this.far.middle.y * NET.far, this.far.middle.z * NET.far, 0);
    this.waited += s.dt;
    if (this.enough === Infinity && ((this.near.settled && this.far.settled && this.landRound(s.at.x, s.at.z)) || this.waited > PATIENCE)) this.enough = laid[1] + NET.high;
    const ready = laid[1] >= this.enough;
    this.shown = ready || this.shown > 0 ? Math.min(1, this.shown + s.dt) : 0;
    near.w = this.shown; far.w = this.shown * debug.strength;
    bounceBlock.ground.set(this.held.r, this.held.g, this.held.b, 1 / s.dimmed).multiplyScalar(1);
    bounceBlock.least.x = NIGHT_LEAST * s.night;
    const held = s.dimmed * s.skyGain;
    bounceBlock.ground.x *= held; bounceBlock.ground.y *= held; bounceBlock.ground.z *= held;
    this.spent += (performance.now() - from - this.spent) * 0.05;
  }

  /** One known chunk after another: did trees appear whose shape was not known before? */
  private trees = 0;
  private lookAtTrees(): void {
    const keys = [...this.lands.keys()];
    for (let n = 0; n < Math.min(6, keys.length); n++) {
      const key = keys[this.trees++ % keys.length], [cx, cz] = key.split(',').map(Number), land = this.lands.get(key)!;
      const { shapes, told } = this.shapesOf(cx, cz);
      if (told !== land.trees) { land.shapes = shapes; land.trees = told; land.stamp = ++this.stamps; this.near.look(); this.far.look(); }
    }
  }
}
