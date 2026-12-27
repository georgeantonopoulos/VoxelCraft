import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { GEN_VERSION } from '@/constants';
import { SavedList } from '@/state/savedList';
import { leftIn } from '@/state/openMouths';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { WorldType } from '../logic/BiomeManager';
import { BROOK, brooks, brooksKey, livedBy, slimmed, STRIDE, type Brook } from '../logic/brooks';
import { columnInfo } from '../logic/terrainShape';
import { bedOfBrook, PER_METRE, type BrookBed } from '../logic/brookBed';
import { BrookStones } from './BrookStones';
import { beforeWater, createBrookMaterial } from '../materials/WaterMaterial';
import type { BrooksMessage, BrooksReply } from '../workers/brooks.worker';

/** Brooks are drawn as far as the map of the ground reaches; found a little before. */
const SEEN = 130, SOUGHT = 330;
/** Frames the world gets to bring back what was built before a brook is laid by it. */
const SETTLE = 30;

/** Those of a world that stay away, because somebody lived there before they were first found. For one version of the land. */
interface Met { id: string; gen: number; dry: boolean; /** Found before brooks were made wider, with somebody living by it: it stays slim. Missing: not yet asked. */ slim?: boolean }
const met = new SavedList<Met>(brooksKey, (s) => (typeof s.id === 'string' && s.gen === GEN_VERSION ? { id: s.id, gen: s.gen, dry: !!s.dry, ...(typeof s.slim === 'boolean' && { slim: s.slim }) } : null), 4000);

const known = (): void => {
  brooks.shut = new Set(met.all.filter((m) => m.dry).map((m) => m.id));
  brooks.runs = new Set(met.all.filter((m) => !m.dry).map((m) => m.id));
};

const ACROSS = [-1, -0.78, -0.5, -0.2, 0.2, 0.5, 0.78, 1];
/** The strip a brook is drawn with: the shader lays it on the ground. */
const stripOf = ({ points }: Brook, { steep, calm }: BrookBed): THREE.BufferGeometry => {
  const n = points.length / STRIDE, w = ACROSS.length, pos = new Float32Array(n * w * 3), brook = new Float32Array(n * w * 4), flow = new Float32Array(n * w * 3), index: number[] = [];
  const at = (i: number) => { const k = Math.min(n - 1, Math.max(0, i)) * STRIDE; return [points[k], points[k + 1], points[k + 2]]; };
  const high = Array.from({ length: n }, (_, i) => columnInfo(at(i)[0], at(i)[1]).height);
  for (let i = 0; i < n; i++) {
    const [x, z, half] = at(i), [ax, az] = at(i - 1), [bx, bz] = at(i + 1), long = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / long, dz = (bz - az) / long;
    ACROSS.forEach((s, k) => {
      const o = i * w + k;
      // Wider than its water: the ground cuts it off where it rises.
      pos.set([x - dz * s * (half + 0.12), high[i], z + dx * s * (half + 0.12)], o * 3);
      brook.set([s, i, half, steep[i]], o * 4);
      flow.set([dx, dz, calm[i]], o * 3);
      if (i && k) index.push(o - w - 1, o - 1, o - w, o - w, o - 1, o);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBrook', new THREE.BufferAttribute(brook, 4));
  g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 3;
  return g;
};

/** The stones as the water's shader reads them: a row for each metre. */
const stonesMap = ({ stones }: BrookBed, metres: number): THREE.DataTexture => {
  const data = new Uint16Array(PER_METRE * metres * 4), had = new Uint8Array(metres), half = THREE.DataUtils.toHalfFloat;
  for (const s of stones) { const row = Math.floor(s.along), o = (row * PER_METRE + had[row]++) * 4; data.set([half(s.along - row), half(s.across), half(s.r), half(s.proud)], o); }
  const map = new THREE.DataTexture(data, PER_METRE, metres, THREE.RGBAFormat, THREE.HalfFloatType);
  map.needsUpdate = true;
  return map;
};

const Strip: React.FC<{ brook: Brook }> = React.memo(({ brook }) => {
  const { geometry, map, material, bed } = useMemo(() => {
    const bed = bedOfBrook(brook), map = stonesMap(bed, brook.points.length / STRIDE);
    return { bed, map, geometry: stripOf(brook, bed), material: createBrookMaterial(map) };
  }, [brook]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); map.dispose(); }, [geometry, material, map]);
  return (
    <>
      <mesh geometry={geometry} material={material} renderOrder={DRAW_ORDER.water} onBeforeRender={beforeWater} userData={{ cost: 'brooks' }} />
      <BrookStones brook={brook} bed={bed} />
    </>
  );
});

/** The brooks round the player (`brooks.ts` says where), found square by square aside, and drawn close by. */
export const Brooks: React.FC<{ seed: number | undefined; worldType: string }> = ({ seed, worldType }) => {
  const [close, setClose] = useState<readonly Brook[]>([]);
  const work = useRef({ looking: false, frames: 0, wait: 0, ids: '', ask: null as ((x: number, z: number) => void) | null });

  useEffect(() => {
    if (seed === undefined || worldType === WorldType.SKY_ISLANDS) return;
    const w = work.current, release = met.bind(seed, worldType);
    brooks.found.clear();
    known();
    Object.assign(w, { looking: false, frames: 0, wait: 0, ids: '' });
    const worker = new Worker(new URL('../workers/brooks.worker.ts', import.meta.url), { type: 'module' });
    const send = (m: BrooksMessage) => worker.postMessage(m);
    send({ type: 'CONFIGURE', payload: { seed, worldType: worldType as WorldType } });
    worker.onmessage = ({ data }: MessageEvent<BrooksReply>) => {
      if (data.error) console.error('[Brooks]', data.error);
      const fresh = data.brooks.filter((b) => !met.all.some((m) => m.id === b.id));
      const unasked = met.all.some((m) => m.slim === undefined && data.brooks.some((b) => b.id === m.id));
      if (fresh.length || unasked) {
        const left = leftIn(worldType, seed);
        const asked = met.all.map((m) => { const b = m.slim === undefined && data.brooks.find((o) => o.id === m.id); return b ? { ...m, slim: livedBy(b, left) } : m; });
        met.set([...asked, ...fresh.map((b): Met => ({ id: b.id, gen: GEN_VERSION, dry: livedBy(b, left), slim: false }))]);
      }
      known();
      const slim = new Set(met.all.filter((m) => m.slim).map((m) => m.id)), run = data.brooks.filter((b) => !brooks.shut.has(b.id)).map((b) => (slim.has(b.id) ? slimmed(b) : b));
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

  return <>{close.map((b) => <Strip key={b.id} brook={b} />)}</>;
};
