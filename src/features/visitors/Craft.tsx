import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { CHUNK_SIZE_XZ } from '@/constants';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { treeVariant } from '@features/flora/logic/treeInstance';
import { swardWear } from '@features/terrain/logic/swardWear';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { stoneShape } from './cutStone';
import { craftParts, look, raysShape, sparksShape } from './craftLook';
import { placeFor, type Place, type Tree } from './place';
import { craftAt, END, hueAt, OVER, PLAYS, VISITOR } from './visitor';
import { visits } from './visits';

/** Seconds from one note, and one figure of its lights, to the next. */
const BEAT = 0.75;
/** How far off it is when it leaves the sky, and how far one may go from it before it is lost (m). */
const FAR = 900, LOST = 260;
const treesRound = (x: number, z: number): Tree[] => {
  const out: Tree[] = [], cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const t = chunkDataManager.getChunk(`${cx + i},${cz + j}`)?.treePositions;
    if (t) for (let o = 0; o + 4 < t.length; o += 5) {
      const crown = TreeGeometryFactory.crown(t[o + 3], treeVariant(t[o + 3], t[o], t[o + 2]));
      out.push({ x: (cx + i) * CHUNK_SIZE_XZ + t[o], z: (cz + j) * CHUNK_SIZE_XZ + t[o + 2], top: t[o + 1] + (crown?.high ?? 6) * t[o + 4], reach: (crown?.reach ?? 1) * t[o + 4] });
    }
  }
  return out;
};

const shapes = () => ({ stone: stoneShape(), quad: new THREE.PlaneGeometry(2, 2), rays: raysShape(), rings: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), sparks: sparksShape() });
let shared: ReturnType<typeof shapes> | null = null;

/** Its parts, without a will of their own. The stone is `size` wide to each side of its middle. */
export const CraftBody: React.FC<{ stone?: React.Ref<THREE.Mesh> }> = ({ stone }) => {
  const g = (shared ??= shapes()), m = craftParts(), size = VISITOR.size;
  return <>
    <mesh ref={stone} geometry={g.stone} material={m.stone} scale={size} frustumCulled={false} renderOrder={20} />
    <mesh geometry={g.rays} material={m.rays} frustumCulled={false} renderOrder={21} />
    <mesh geometry={g.rings} material={m.rings} scale={size * 4.2} frustumCulled={false} renderOrder={21} />
    <mesh geometry={g.sparks} material={m.sparks} frustumCulled={false} renderOrder={22} />
    <mesh geometry={g.quad} material={m.orb} frustumCulled={false} renderOrder={23} />
  </>;
};

const heard = (at: THREE.Vector3, part: 'comes' | 'plays' | 'goes', lasts = 0): void => {
  window.dispatchEvent(new CustomEvent('vc-audio-visitor', { detail: { x: at.x, y: at.y, z: at.z, part, lasts, beat: BEAT } }));
};

/** The light that was called down: an orb, then a cut stone the size of a house, then nothing. */
export const Visitor: React.FC = () => {
  const group = useRef<THREE.Group>(null), stone = useRef<THREE.Mesh>(null), under = useRef<VirtualPointLight>(null), beside = useRef<VirtualPointLight>(null);
  const own = useMemo(() => ({ place: null as Place | null, from: new THREE.Vector3(), to: new THREE.Vector3(), said: -1, last: 0, held: null as number | null, eye: new THREE.Vector3(), way: new THREE.Vector3() }), []);

  useEffect(() => {
    visits.guests.end(false);
    if (import.meta.env.DEV || new URLSearchParams(window.location.search).has('test')) {
      (window as unknown as { __visitor: unknown }).__visitor = {
        /** So many hollows awake, as far as the lights know; null: as many as there are. */
        awake: (n: number | null) => { visits.held = n; },
        /** As if the shell had been blown so often at the light looked at. */
        call: (times = 1) => { const l = visits.lights.filter((o) => o.light > 0.12)[0]; for (let i = 0; i < times && l; i++) visits.guests.call(visits.now - (times - 1 - i) * 5, l, visits.lights, visits.held ?? 10); return !!l; },
        /** Stops a visit at so many seconds; null lets it go on. */
        hold: (since: number | null) => { own.held = since; },
        now: () => { const v = visits.guests.visit; return { calls: visits.guests.calls, visiting: !!v, since: v ? own.held ?? visits.now - v.at : null, place: own.place, at: group.current?.position.toArray() }; },
      };
    }
    return () => { visits.guests.end(false); };
  }, [own]);

  useFrame(({ camera, clock }, delta) => {
    const t = clock.elapsedTime, g = group.current, { guests } = visits;
    if (!g) return;
    if (guests.step(t)) {
      const v = guests.visit!, e = camera.position;
      own.place = placeFor(e, v.way[0], v.way[2], TerrainService.getHeightAt, treesRound(e.x, e.z));
      own.from.set(...v.way).multiplyScalar(FAR).add(e);
      own.to.set(own.place.x, own.place.y, own.place.z);
      own.said = -1; own.held = null;
    }
    const v = guests.visit, place = own.place;
    const off = (): void => { g.visible = false; for (const l of [under.current, beside.current]) if (l) l.intensity = 0; look.uPlay.value = look.uOrb.value = look.uTrail.value = 0; };
    if (!v || !place) { off(); return; }
    // Held still for a picture, its time stands.
    if (own.held !== null) v.at = t - own.held;
    const since = t - v.at;
    if (since > END || camera.position.distanceTo(own.to) > LOST || useEnvironmentStore.getState().undergroundBlend > 0.8) { guests.end(true); off(); return; }

    const c = craftAt(since), beat = c.beat / BEAT;
    const part = since >= OVER ? 2 : since >= PLAYS ? 1 : 0;
    if (part !== own.said) {
      own.said = part;
      heard(own.to, part === 0 ? 'comes' : part === 1 ? 'plays' : 'goes', part === 0 ? PLAYS : VISITOR.plays);
    }

    // Nearer by the same share every moment, so it grows evenly to the eye.
    const near = camera.position.distanceTo(own.to), left = (FAR * (near / FAR) ** c.down - near) / (FAR - near);
    const p = g.position.copy(own.to).lerp(own.from, THREE.MathUtils.clamp(left, 0, 1));
    const calm = c.shape * (1 - c.gather);
    p.y += Math.sin(t * 0.9) * 0.45 * calm + c.up;
    p.x += Math.sin(t * 0.53) * 0.3 * calm;
    g.visible = true;

    const s = stone.current!;
    s.visible = c.shape > 0.001 && !c.away;
    // It spins up as it takes shape, turns slowly while it plays, stands dead still before it goes.
    s.rotation.set(Math.sin(t * 0.41) * 0.07 * calm, s.rotation.y + delta * (0.32 + 2.4 * (1 - c.shape)) * (1 - c.gather), Math.cos(t * 0.37) * 0.07 * calm);
    s.updateWorldMatrix(true, false);
    look.uEye.value.copy(s.worldToLocal(own.eye.copy(camera.position)));

    const tint = hueAt(v.hue + Math.max(0, beat) * 0.125);
    look.uTint.value.setRGB(tint[0], tint[1], tint[2]).lerp(WHITE, c.gather * 0.8);
    look.uTime.value = t; look.uBeat.value = beat; look.uPlay.value = c.play; look.uShape.value = c.shape; look.uGather.value = c.gather; look.uTrail.value = c.trail;
    look.uDeep.value = own.to.y - place.ground; look.uWide.value = VISITOR.size;
    const away = p.distanceTo(camera.position), flash = since > OVER ? Math.exp(-(since - OVER) * 9) : 0;
    // As large as the light in the sky was when it set out.
    look.uOrbSize.value = (away * 0.05) * (1 - c.down) + VISITOR.size * (1.15 + 1.1 * c.shape + 2 * flash) * c.down;
    look.uOrb.value = THREE.MathUtils.smoothstep(since, 0, 0.5) * (1.25 - 1.0 * c.shape) * (1 - c.gather * 0.8) + flash * 4;
    if (c.away) look.uOrb.value = 0;
    // The line hangs where it went up, whatever has become of it.
    if (since > OVER) { g.position.copy(own.to); }
    if (since > OVER) s.position.y = c.up; else s.position.y = 0;

    const pulse = 0.7 + 0.5 * Math.exp(-(beat - Math.floor(beat)) * 2.5), bright = (c.down ** 6 * 0.35 + c.shape * 0.25 + c.play * pulse + c.gather * 0.8) * (since > OVER ? flash * 6 : 1);
    const u = under.current, b = beside.current;
    if (u && b) {
      u.position.set(0, -VISITOR.size * 0.75, 0); u.color.copy(look.uTint.value); u.intensity = 170 * bright; u.distance = 90;
      const a = beat * 0.7854, h = hueAt(v.hue + 2.5 + beat * 0.125);
      b.position.set(Math.cos(a) * 15, -5, Math.sin(a) * 15); b.color.setRGB(h[0], h[1], h[2]); b.intensity = 80 * c.play * pulse; b.distance = 60;
    }
    // Long grass is laid round in a ring under it.
    if (c.play > 0.1 && t - own.last > 0.05) {
      own.last = t;
      const a = beat * 1.9, r = 5.2 + 2.6 * ((beat * 0.37) % 1);
      swardWear.tread(place.x + Math.cos(a) * r, place.z + Math.sin(a) * r, -Math.sin(a), Math.cos(a), 1.5, 0.5, 0.95);
    }
  });

  return (
    <group ref={group} visible={false}>
      <CraftBody stone={stone} />
      <PooledPointLight ref={under} intensity={0} distance={90} decay={2} />
      <PooledPointLight ref={beside} intensity={0} distance={60} decay={2} />
    </group>
  );
};
const WHITE = new THREE.Color(1, 1, 1);
