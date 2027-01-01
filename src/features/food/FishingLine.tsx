import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { WATER_LEVEL } from '@/constants';
import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useCraftingStore } from '@/state/CraftingStore';
import { addWaterRipple } from '@core/graphics/waterRipples';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { tellInTurn, wildlifeInSight } from '@features/grove/FieldNotes';
import { Tube, ropeMaterial } from '@features/rope/RopeLayer';
import { ForageMesh } from '@features/making/MadeMeshes';
import { gain, tellOnce } from '@features/making/atHand';
import { useSettingsStore } from '@state/SettingsStore';
import { FISHING, type Waters } from './fishing';
import { FishMesh } from './foodMeshes';
import { fishing } from './fishingHand';
import { fruitAhead } from './brambles';
import { rodTip } from './rodTip';

const water = (kind: string, loudness: number, depth = 0.2): void => { window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind, depth, loudness } })); };
/** A school this near to the feather may take it (m). */
const NEAR = 16;
/** Points of the line, how long a caught fish takes to the hand (s). */
const POINTS = 9, HOME = 0.85;
/** The feather floats with this much of its middle over the water (m). */
const FLOATS = 0.125;

/** The rod's line on the water, the feather on it, and the fish that comes in. */
export const FishingLine: React.FC = () => {
  const { camera } = useThree();
  const { world, rapier } = useRapier();
  const float = useRef<THREE.Group>(null), string = useRef<THREE.Mesh>(null), caught = useRef<THREE.Group>(null);
  const tube = useMemo(() => new Tube(POINTS, 0.0021), []);
  const s = useMemo(() => ({ from: new THREE.Vector3(), at: new THREE.Vector3(), tip: new THREE.Vector3(), points: Array.from({ length: POINTS }, () => new THREE.Vector3()), home: -1, homeFrom: new THREE.Vector3(), look: 0, ripple: 0 }), []);
  useEffect(() => () => tube.geometry.dispose(), [tube]);

  const waters = (x: number, z: number): Waters => ({
    fish: wildlifeInSight.all().some((a) => (a.page === 'fish' || a.page === 'trout') && Math.hypot(a.agent.x - x, a.agent.z - z) < NEAR),
    keen: sharedUniforms.uRain.value > 0.2 || Math.abs(sharedUniforms.uSunDir.value.y) < 0.22,
  });

  useEffect(() => {
    const { line } = fishing;
    fishing.use = () => {
      if (line.state === 'flying' || s.home >= 0) return;
      if (fishing.out()) {
        const got = line.pull();
        window.dispatchEvent(new CustomEvent('vc-swing', { detail: { style: 'PULL' } }));
        water('tread', got === 'dry' ? 0 : 0.5);
        if (got === 'early') tellOnce('line-early', 'Nothing on it. Wait until the feather goes under');
        if (got !== 'fish') return;
        fishing.caught = fishing.lure?.by ?? null; fishing.lure = null;
        water('plunge', 0.7, 0.35);
        addWaterRipple(line.x, line.z, 1.2);
        s.homeFrom.set(line.x, WATER_LEVEL - 0.1, line.z);
        s.home = 0;
        return;
      }
      window.dispatchEvent(new CustomEvent('vc-throw'));
      window.setTimeout(() => {
        const pack = useInventoryStore.getState();
        if (pack.inventorySlots[pack.selectedSlotIndex] !== ItemType.ROD || useCraftingStore.getState().isOpen || fishing.out()) return;
        const eye = camera.position, dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), flat = new THREE.Vector3(dir.x, 0, dir.z);
        if (flat.lengthSq() < 1e-6) return;
        flat.normalize();
        // Where the look meets the water; never at one's feet, never further than the line.
        const steep = -dir.y / Math.hypot(dir.x, dir.z), over = eye.y - WATER_LEVEL;
        const out = THREE.MathUtils.clamp(steep > 0.01 && over > 0 ? over / steep : FISHING.reach, FISHING.least, FISHING.reach);
        const to = eye.clone().addScaledVector(flat, out).setY(WATER_LEVEL), way = to.clone().sub(eye), far = way.length();
        const hit = world.castRay(new rapier.Ray(eye, way.normalize()), far, true, undefined, undefined, undefined, undefined, (c) => ['terrain', 'log', 'flora_tree'].includes((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
        const wet = !hit && terrainRuntime.depthOfEye(to.x, WATER_LEVEL - FISHING.deep, to.z) > 0 && !terrainRuntime.isSolidAtWorld(to.x, WATER_LEVEL - FISHING.deep, to.z);
        if (hit) to.copy(eye).addScaledVector(way, hit.timeOfImpact - 0.05);
        s.from.copy(rodTip.at).applyMatrix4(camera.matrixWorld);
        line.cast(to.x, to.y, to.z, wet, waters(to.x, to.z));
      }, 170);
    };
    (window as unknown as { __fishing?: unknown }).__fishing = {
      line, look: () => ({ state: line.state, wait: line.wait - line.time, dip: line.dip, x: line.x, y: line.y, z: line.z }),
      /** The trout that is after it. */
      lure: () => fishing.lure?.by ?? null,
      /** The next bite comes in so many seconds. */
      soon: (t = 1) => { line.wait = line.time + t; },
    };
    return () => { fishing.use = () => {}; line.away(); rodTip.out = false; };
  }, [camera, world, rapier, s]);

  useFrame((_, delta) => {
    const { line } = fishing, dt = Math.min(delta, 0.1);
    // Said at the first bush that bears.
    s.look -= dt;
    if (s.look < 0) {
      s.look = 0.6;
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      if (fruitAhead(camera.position, dir, 3.5)) tellOnce('bush', `Blackberries. ${useSettingsStore.getState().inputMode === 'touch' ? 'Gather' : 'Q'} picks a handful`);
    }

    if (s.home >= 0 && caught.current) {
      s.home += dt / HOME;
      const u = Math.min(1, s.home), g = caught.current;
      s.at.set(0.12, -0.32, -0.55).applyMatrix4(camera.matrixWorld);
      g.position.lerpVectors(s.homeFrom, s.at, u * u * (3 - 2 * u));
      g.position.y += Math.sin(u * Math.PI) * 1.1;
      // Hung by the mouth, beating with its tail.
      g.rotation.set(0, Math.atan2(camera.position.x - s.homeFrom.x, camera.position.z - s.homeFrom.z) + Math.sin(s.home * 31) * 0.35, 1.25 + Math.sin(s.home * 27) * 0.22);
      if (u >= 1) {
        s.home = -1;
        window.dispatchEvent(new CustomEvent('vc-audio-gather', { detail: { what: ItemType.STICK, fromGround: false } }));
        window.dispatchEvent(new CustomEvent('vc-item-picked-up', { detail: { name: 'Trout', color: '#8d9a78', amount: 1 } }));
        gain('fish');
      }
    }
    if (caught.current) caught.current.visible = s.home >= 0;

    const pack = useInventoryStore.getState(), out = fishing.out();
    if (out && (pack.inventorySlots[pack.selectedSlotIndex] !== ItemType.ROD || Math.hypot(line.x - camera.position.x, line.z - camera.position.z) > FISHING.walk)) line.away();
    const said = out ? line.step(dt, line.state === 'under' ? waters(line.x, line.z) : { fish: false, keen: false }) : null;
    if (said === 'landed') {
      if (line.state === 'dry') tellInTurn('The line wants deeper water');
      else { water('plunge', 0.35, 0.1); addWaterRipple(line.x, line.z, 0.6); }
    } else if (said === 'pluck') { addWaterRipple(line.x, line.z, 0.3); water('tread', 0.18); }
    else if (said === 'bite') { addWaterRipple(line.x, line.z, 1); water('plunge', 0.5, 0.2); }
    else if (said === 'gone') { addWaterRipple(line.x, line.z, 0.5); tellOnce('line-gone', 'It let go. Another will come'); }

    // What the trout see of it.
    const state = line.state === 'floating' ? (line.time < 0.35 ? 'falls' : 'lies') : line.state === 'under' ? 'under' : null;
    if (!state || said === 'gone') fishing.lure = null;
    if (state && said !== 'gone') {
      const l = fishing.lure ??= { x: line.x, z: line.z, state };
      l.x = line.x; l.z = line.z; l.state = state;
      if (l.by && Math.hypot(l.by.x - l.x, l.by.z - l.z) < 0.75) line.tempt();
    }

    const now = fishing.out();
    rodTip.out = now || (s.home >= 0 && s.home < 1);
    if (!float.current || !string.current) return;
    float.current.visible = now;
    string.current.visible = rodTip.out;
    if (!rodTip.out) return;
    s.tip.copy(rodTip.at).applyMatrix4(camera.matrixWorld);
    if (now) {
      if (line.state === 'flying') {
        const u = Math.min(1, line.time / FISHING.flies);
        s.at.set(line.x, line.y, line.z);
        s.at.lerpVectors(s.from, s.at, u);
        s.at.y += Math.sin(u * Math.PI) * 1.3;
        float.current.rotation.set(u * 5, 0, 0.4);
      } else {
        const t = line.time, calm = line.state === 'floating' ? 1 : 0;
        s.at.set(line.x, line.y + (line.state === 'dry' ? 0.02 : FLOATS + Math.sin(t * 1.7) * 0.007 * calm - line.dip), line.z);
        if (line.state === 'under') { s.at.x += Math.sin(t * 5.3) * 0.05; s.at.z += Math.cos(t * 4.1) * 0.05; if ((s.ripple -= dt) < 0) { s.ripple = 0.45; addWaterRipple(s.at.x, s.at.z, 0.6); } }
        float.current.rotation.set(Math.sin(t * 1.3) * 0.09, 0, line.state === 'dry' ? 1.4 : Math.sin(t * 1.1) * 0.12 + line.dip * 2);
      }
      // Its broad side to the eye.
      float.current.rotation.y = Math.atan2(camera.position.x - s.at.x, camera.position.z - s.at.z);
      float.current.position.copy(s.at);
    } else if (caught.current) s.at.copy(caught.current.position);
    // It hangs through while it waits, and is drawn tight by what pulls at it.
    const slack = line.state === 'under' || !now ? 0.02 : line.state === 'flying' ? 0.1 : 0.32;
    s.points.forEach((p, i) => { const u = i / (POINTS - 1); p.lerpVectors(s.tip, s.at, u); p.y = Math.max(line.state === 'dry' ? -1e9 : Math.min(WATER_LEVEL + 0.012, s.at.y + 0.02), p.y - Math.sin(u * Math.PI) * slack * (1 - u * 0.3)); });
    tube.draw(s.points, false, camera.position, true);
  });

  return (
    <>
      <mesh ref={string} geometry={tube.geometry} material={ropeMaterial()} visible={false} frustumCulled={false} />
      <group ref={float} visible={false} rotation-order="YXZ"><group rotation={[0, 0, Math.PI / 2]} position={[0, 0, 0]}><group rotation={[Math.PI / 2, 0, 0]}><ForageMesh kind="feather" scale={1.5} /></group></group></group>
      <group ref={caught} visible={false}><FishMesh /></group>
    </>
  );
};
