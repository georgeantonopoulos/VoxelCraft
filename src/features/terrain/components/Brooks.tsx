import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { GEN_VERSION } from '@/constants';
import { SavedList } from '@/state/savedList';
import { leftIn } from '@/state/openMouths';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { WorldType } from '../logic/BiomeManager';
import { BROOK, brooks, brooksKey, livedBy, slimmed, STRIDE, type Brook } from '../logic/brooks';
import { TerrainService } from '../logic/terrainService';
import { groundAtlas } from '../logic/groundAtlas';
import { groundUnder } from '@features/flora/flowers/meadowFlowers';
import { bedOfBrook, knowBed, PER_METRE, type BrookBed } from '../logic/brookBed';
import { BrookStones } from './BrookStones';
import { BrookFalls } from './BrookFalls';
import { lipAt, stands, widthOn, type Ledge } from '../logic/ledges';
import { beforeWater, createBrookMaterial } from '../materials/WaterMaterial';
import type { BrooksMessage, BrooksReply } from '../workers/brooks.worker';

/** Brooks are drawn as far as the map of the ground reaches; found a little before. */
const SEEN = 130, SOUGHT = 330;
/** Frames the world gets to bring back what was built before a brook is laid by it. */
const SETTLE = 30;

/** Those of a world that stay away, because somebody lived there before they were first found. For one version of the land. */
interface Met { id: string; gen: number; dry: boolean; /** Found before brooks were made wider, with somebody living by it: it stays slim. Missing: not yet asked. */ slim?: boolean; /** Lived by before brooks had falls: it has none. Missing: not yet asked. */ flat?: boolean; /** Lips of its falls that have lost their ground. */ gone?: number[] }
const met = new SavedList<Met>(brooksKey, (s) => (typeof s.id === 'string' && s.gen === GEN_VERSION ? { id: s.id, gen: s.gen, dry: !!s.dry, ...(typeof s.slim === 'boolean' && { slim: s.slim }), ...(typeof s.flat === 'boolean' && { flat: s.flat }), ...(Array.isArray(s.gone) && { gone: s.gone.filter((n) => Number.isInteger(n)) }) } : null), 4000);

const known = (): void => {
  brooks.shut = new Set(met.all.filter((m) => m.dry).map((m) => m.id));
  brooks.runs = new Set(met.all.filter((m) => !m.dry).map((m) => m.id));
};

const ACROSS = [-1, -0.78, -0.5, -0.2, 0.2, 0.5, 0.78, 1];
/** The strip a brook is drawn with: the shader lays it on the ground. */
const stripOf = ({ points }: Brook, { steep, calm, ledges }: BrookBed): THREE.BufferGeometry => {
  const n = points.length / STRIDE, w = ACROSS.length, index: number[] = [];
  // A row for each point. At a lip two: the end of the water on the shelf, and the beginning of what runs on below.
  const rows: { i: number; level: number; past: number; fell: number; joined: boolean; on?: Ledge }[] = [];
  for (let i = 0; i < n; i++) {
    const on = ledges.find((l) => i >= l.from && i <= l.lip);
    if (on) rows.push({ i, level: on.level, past: 9, fell: 0, joined: i > 0, on });
    let last: Ledge | undefined;
    for (const l of ledges) if (l.lip <= i) last = l;
    if (!on || i === on.lip) rows.push({ i, level: -999, past: last ? Math.min(9, i - last.lip) : 9, fell: last?.drop ?? 0, joined: !on && i > 0 });
  }
  const pos = new Float32Array(rows.length * w * 3), brook = new Float32Array(rows.length * w * 4), flow = new Float32Array(rows.length * w * 3), fall = new Float32Array(rows.length * w * 3);
  const at = (i: number) => { const k = Math.min(n - 1, Math.max(0, i)) * STRIDE; return [points[k], points[k + 1], points[k + 2]]; };
  const high = Array.from({ length: n }, (_, i) => TerrainService.getHeightAt(at(i)[0], at(i)[1]));
  rows.forEach(({ i, level, past, fell, joined, on }, r) => {
    const [x, z, wide] = at(i), half = on ? widthOn(on, (i - on.from) / (on.lip - on.from)) : wide, [ax, az] = at(i - 1), [bx, bz] = at(i + 1), long = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / long, dz = (bz - az) / long;
    ACROSS.forEach((s, k) => {
      const o = r * w + k;
      // Wider than its water: the ground cuts it off where it rises.
      const across = s * (half + 0.12), end = on && i === on.lip;
      if (end) pos.set([x + on.dx * lipAt(on, s) - on.dz * s * on.half, level, z + on.dz * lipAt(on, s) + on.dx * s * on.half], o * 3);
      else pos.set([x - dz * across, high[i], z + dx * across], o * 3);
      brook.set([s, i, half, steep[i]], o * 4);
      flow.set([dx, dz, calm[i]], o * 3);
      fall.set([level, past, fell], o * 3);
      if (joined && k) index.push(o - w - 1, o - 1, o - w, o - w, o - 1, o);
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aBrook', new THREE.BufferAttribute(brook, 4));
  g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 3));
  g.setAttribute('aFall', new THREE.BufferAttribute(fall, 3));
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
      {bed.ledges.length > 0 && <BrookFalls brook={brook} ledges={bed.ledges} />}
    </>
  );
});

/** The brooks round the player (`brooks.ts` says where), found square by square aside, and drawn close by. */
export const Brooks: React.FC<{ seed: number | undefined; worldType: string }> = ({ seed, worldType }) => {
  const [close, setClose] = useState<readonly Brook[]>([]);
  const work = useRef({ looking: false, frames: 0, wait: 0, ids: '', ask: null as ((x: number, z: number) => void) | null, bed: null as ((brooks: Brook[], then: () => void) => void) | null, /** Brooks whose bed is being laid anew. */ anew: new Set<string>() });

  useEffect(() => {
    if (seed === undefined || worldType === WorldType.SKY_ISLANDS) return;
    const w = work.current, release = met.bind(seed, worldType);
    brooks.found.clear();
    known();
    Object.assign(w, { looking: false, frames: 0, wait: 0, ids: '' });
    const worker = new Worker(new URL('../workers/brooks.worker.ts', import.meta.url), { type: 'module' });
    const send = (m: BrooksMessage) => worker.postMessage(m);
    send({ type: 'CONFIGURE', payload: { seed, worldType: worldType as WorldType } });
    // Nothing is drawn, heard or walked in before its bed is there.
    const waiting: { of: Brook[]; then: () => void }[] = [];
    w.anew.clear();
    w.bed = (of, then) => { waiting.push({ of, then }); send({ type: 'BEDS', payload: { brooks: of } }); };
    worker.onmessage = ({ data }: MessageEvent<BrooksReply>) => {
      if (data.error) console.error('[Brooks]', data.error);
      if (data.type === 'BEDS') {
        const asked = waiting.shift();
        data.beds.forEach((bed, i) => asked && knowBed(asked.of[i], bed));
        asked?.then();
        return;
      }
      const fresh = data.brooks.filter((b) => !met.all.some((m) => m.id === b.id));
      const unasked = met.all.some((m) => (m.slim === undefined || m.flat === undefined) && data.brooks.some((b) => b.id === m.id));
      if (fresh.length || unasked) {
        const left = leftIn(worldType, seed);
        const asked = met.all.map((m) => { const b = (m.slim === undefined || m.flat === undefined) && data.brooks.find((o) => o.id === m.id); if (!b) return m; const lived = livedBy(b, left); return { ...m, slim: m.slim ?? lived, flat: m.flat ?? lived }; });
        met.set([...asked, ...fresh.map((b): Met => ({ id: b.id, gen: GEN_VERSION, dry: livedBy(b, left), slim: false, flat: false }))]);
      }
      known();
      const slim = new Set(met.all.filter((m) => m.slim).map((m) => m.id)), flat = new Set(met.all.filter((m) => m.flat).map((m) => m.id));
      const run = data.brooks.filter((b) => !brooks.shut.has(b.id)).map((b) => (slim.has(b.id) ? slimmed(b) : b)).map((b) => { const gone = met.all.find((m) => m.id === b.id)?.gone; return flat.has(b.id) || gone ? { ...b, flat: flat.has(b.id), gone } : b; });
      brooks.found.set(`${data.x},${data.z}`, run);
      const done = () => { w.looking = false; w.wait = 0; };
      if (run.length) w.bed?.(run, () => { brooks.set([...brooks.all, ...run]); done(); }); else done();
    };
    w.ask = (x, z) => { w.looking = true; send({ type: 'LOOK', payload: { x, z } }); };
    return () => { worker.terminate(); w.ask = null; w.bed = null; release(); brooks.found.clear(); brooks.set([]); setClose([]); };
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
    // A shelf whose ground was dug away, or that was buried, is gone, and the brook runs over the ground as it is.
    for (const b of near) {
      if (w.anew.has(b.id)) continue;
      const lost = bedOfBrook(b).ledges.filter((l) => {
        if (Math.hypot(l.x - x, l.z - z) > 40) return false;
        return !stands(l, (px, pz) => (groundAtlas.owns(px, pz) ? groundUnder(groundAtlas, px, pz)?.y ?? null : null));
      });
      if (!lost.length) continue;
      const next = { ...b, gone: [...(b.gone ?? []), ...lost.map((l) => l.lip)] };
      w.anew.add(b.id);
      w.bed?.([next], () => {
        w.anew.delete(b.id);
        for (const [key, all] of brooks.found) if (all.includes(b)) brooks.found.set(key, all.map((o) => (o === b ? next : o)));
        brooks.set(brooks.all.map((o) => (o === b ? next : o)));
      });
      met.set(met.all.map((m) => (m.id === b.id ? { ...m, gone: next.gone } : m)));
    }
    const ids = near.map((b) => `${b.id}/${b.gone?.join() ?? ''}`).join(' ');
    if (ids !== w.ids) { w.ids = ids; setClose(near); }
  });

  return <>{close.map((b) => <Strip key={b.id} brook={b} />)}</>;
};
