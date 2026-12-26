import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { GEN_VERSION } from '@/constants';
import { SavedList } from '@/state/savedList';
import { worldObjectsKey, type SavedWorldObjects } from '@/state/worldObjectsPersistence';
import { useLogStore } from '@/state/LogStore';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { WorldType } from '../logic/BiomeManager';
import { BROOK, Brooks as BrookSet, brooks, brooksKey, STRIDE, type Brook } from '../logic/brooks';
import { columnInfo } from '../logic/terrainShape';
import { beforeWater, createBrookMaterial } from '../materials/WaterMaterial';
import type { BrooksMessage, BrooksReply } from '../workers/brooks.worker';

/** Brooks are drawn as far as the map of the ground reaches; found a little before. */
const SEEN = 130, SOUGHT = 330;
/** Where somebody lives none springs up: this far from what is built or was set down (m). */
const CLEAR = 4;
/** Frames the world gets to bring back what was built before a brook is laid by it. */
const SETTLE = 30;

/** Those of a world that stay away, because somebody lived there before they were first found. For one version of the land. */
interface Met { id: string; gen: number; dry: boolean }
const met = new SavedList<Met>(brooksKey, (s) => (typeof s.id === 'string' && s.gen === GEN_VERSION ? { id: s.id, gen: s.gen, dry: !!s.dry } : null), 4000);

const lived = (seed: number, worldType: string): { x: number; z: number }[] => {
  const out = Object.values(useLogStore.getState().logs).filter((l) => l.state === 'placed').map((l) => ({ x: l.position[0], z: l.position[2] }));
  try {
    const saved = JSON.parse(window.localStorage.getItem(worldObjectsKey(worldType, seed)) ?? 'null') as SavedWorldObjects | null;
    for (const [x, , z] of [...(saved?.items ?? []).map((i) => i.position), ...(saved?.entities ?? []).map((e) => e.p)]) out.push({ x, z });
  } catch { /* nothing readable was left there */ }
  return out;
};

const ACROSS = [-1, -0.6, -0.25, 0.25, 0.6, 1];
/** The strip a brook is drawn with: the shader lays it on the ground. */
const stripOf = ({ points }: Brook): THREE.BufferGeometry => {
  const n = points.length / STRIDE, w = ACROSS.length, pos = new Float32Array(n * w * 3), brook = new Float32Array(n * w * 4), flow = new Float32Array(n * w * 2), index: number[] = [];
  const at = (i: number) => { const k = Math.min(n - 1, Math.max(0, i)) * STRIDE; return [points[k], points[k + 1], points[k + 2]]; };
  const high = Array.from({ length: n }, (_, i) => columnInfo(at(i)[0], at(i)[1]).height);
  for (let i = 0; i < n; i++) {
    const [x, z, half] = at(i), [ax, az] = at(i - 1), [bx, bz] = at(i + 1), long = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / long, dz = (bz - az) / long;
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2), steep = Math.max(0, (high[a] - high[b]) / Math.max(1, b - a));
    ACROSS.forEach((s, k) => {
      const o = i * w + k;
      // Wider than its water: the ground cuts it off where it rises.
      pos.set([x - dz * s * (half + 0.12), high[i], z + dx * s * (half + 0.12)], o * 3);
      brook.set([s, i, half, steep], o * 4);
      flow.set([dx, dz], o * 2);
      if (i && k) index.push(o - w - 1, o - 1, o - w, o - w, o - 1, o);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBrook', new THREE.BufferAttribute(brook, 4));
  g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 3;
  return g;
};

const Strip: React.FC<{ brook: Brook; material: THREE.Material }> = React.memo(({ brook, material }) => {
  const geometry = useMemo(() => stripOf(brook), [brook]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} material={material} renderOrder={DRAW_ORDER.water} onBeforeRender={beforeWater} userData={{ cost: 'brooks' }} />;
});

/** The brooks round the player (`brooks.ts` says where), found square by square aside, and drawn close by. */
export const Brooks: React.FC<{ seed: number | undefined; worldType: string }> = ({ seed, worldType }) => {
  const [close, setClose] = useState<readonly Brook[]>([]);
  const material = useMemo(() => createBrookMaterial(), []);
  useEffect(() => () => material.dispose(), [material]);
  const work = useRef({ looking: false, frames: 0, wait: 0, ids: '', ask: null as ((x: number, z: number) => void) | null });

  useEffect(() => {
    if (seed === undefined || worldType === WorldType.SKY_ISLANDS) return;
    const w = work.current, release = met.bind(seed, worldType);
    brooks.found.clear();
    brooks.shut = new Set(met.all.filter((m) => m.dry).map((m) => m.id));
    Object.assign(w, { looking: false, frames: 0, wait: 0, ids: '' });
    const worker = new Worker(new URL('../workers/brooks.worker.ts', import.meta.url), { type: 'module' });
    const send = (m: BrooksMessage) => worker.postMessage(m);
    send({ type: 'CONFIGURE', payload: { seed, worldType: worldType as WorldType } });
    worker.onmessage = ({ data }: MessageEvent<BrooksReply>) => {
      if (data.error) console.error('[Brooks]', data.error);
      const fresh = data.brooks.filter((b) => !met.all.some((m) => m.id === b.id));
      if (fresh.length) {
        const homes = lived(seed, worldType);
        met.set([...met.all, ...fresh.map((b): Met => {
          const one = new BrookSet();
          one.set([b]);
          return { id: b.id, gen: GEN_VERSION, dry: homes.some((h) => one.near(h.x, h.z, CLEAR) !== null) };
        })]);
      }
      brooks.shut = new Set(met.all.filter((m) => m.dry).map((m) => m.id));
      const run = data.brooks.filter((b) => !brooks.shut.has(b.id));
      brooks.found.set(`${data.x},${data.z}`, run);
      w.looking = false; w.wait = 0;
      if (run.length) brooks.set([...brooks.all, ...run]);
    };
    w.ask = (x, z) => { w.looking = true; send({ type: 'LOOK', payload: { x, z } }); };
    return () => { worker.terminate(); w.ask = null; release(); brooks.found.clear(); brooks.set([]); setClose([]); };
  }, [seed, worldType]);

  useFrame(({ camera }, delta) => {
    const w = work.current;
    if (!w.ask || ++w.frames < SETTLE || (w.wait -= delta) > 0) return;
    w.wait = 0.4;
    const { x, z } = camera.position, { cell } = BROOK, reach = Math.ceil(SOUGHT / cell), cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    if (!w.looking) {
      let least = SOUGHT, at: [number, number] | null = null;
      for (let j = cz - reach; j <= cz + reach; j++) for (let i = cx - reach; i <= cx + reach; i++) {
        const far = Math.hypot(Math.max(i * cell - x, x - (i + 1) * cell, 0), Math.max(j * cell - z, z - (j + 1) * cell, 0));
        if (far < least && !brooks.found.has(`${i},${j}`)) { least = far; at = [i, j]; }
      }
      if (at) w.ask(...at);
    }
    const near = brooks.all.filter(({ points }) => { for (let i = 0; i < points.length; i += STRIDE * 8) if (Math.abs(points[i] - x) < SEEN && Math.abs(points[i + 1] - z) < SEEN) return true; return false; });
    const ids = near.map((b) => b.id).join(' ');
    if (ids !== w.ids) { w.ids = ids; setClose(near); }
  });

  return <>{close.map((b) => <Strip key={b.id} brook={b} material={material} />)}</>;
};
