import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { ItemType } from '@/types';
import { GEN_VERSION } from '@/constants';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore } from '@/state/LogStore';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { groundUnder } from '@features/flora/flowers/meadowFlowers';
import { sownFlowers } from '@features/flora/flowers/sownFlowers';
import { heightOf, youngTrees } from '@features/flora/trees/youngTrees';
import { tellOnce } from '@features/making/atHand';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { swardWear } from '@features/terrain/logic/swardWear';
import { useSettingsStore } from '@/state/SettingsStore';
import { GARDEN, heapLeft, plantsBerries, rainGives } from './garden';
import { flowerAhead, soilAhead, useGardenAim } from './gardening';
import { heapShape, soilMaterial } from './soil';

/** Heaps of each of the two shapes, and how far they are drawn (m). */
const ROOM = 60, FAR = 40;
/** Seconds between looks at the heaps and the grass round them, and at what one looks at. */
const EVERY = 1.5, LOOK = 0.2;
/** Seconds one has to look at a flower before the game says that it can be moved. */
const GAZE = 1.4;

/** What a garden needs beside the plants themselves: loose earth over what is new, short grass round young trees, rain that is felt, and a word at the right moment. */
export const GardenField: React.FC = () => {
  const { world, rapier } = useRapier();
  const heaps = useMemo(() => [1.3, 6.1].map((seed) => {
    const mesh = new THREE.InstancedMesh(heapShape(seed), soilMaterial(), ROOM);
    mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.userData.cost = 'garden';
    return mesh;
  }), []);
  useEffect(() => () => { for (const h of heaps) { h.geometry.dispose(); h.dispose(); } }, [heaps]);

  const at = useRef({ heaps: 0, seen: '', rain: 0, look: 0, gaze: 0, drawn: false });
  useFrame(({ camera }, delta) => {
    const a = at.current, { x, z } = camera.position, now = Date.now();

    a.rain += delta * 1000;
    if (a.rain >= GARDEN.everyRain) {
      const more = rainGives(sharedUniforms.uRain.value, Math.min(a.rain, 2 * GARDEN.everyRain));
      a.rain = 0;
      youngTrees.water(more, now);
      sownFlowers.water(more, now);
    }

    a.look -= delta;
    if (a.look <= 0) { a.look = LOOK; look(camera); }

    a.heaps -= delta;
    const seen = `${youngTrees.kept.version}|${sownFlowers.version}`;
    if (a.heaps > 0 && seen === a.seen) return;
    a.heaps = EVERY; a.seen = seen;
    for (const t of youngTrees.all) if (t.hand && !t.felled && Math.hypot(t.x - x, t.z - z) < FAR && heightOf(t, now) < GARDEN.tall && swardWear.at(t.x, t.z).eaten < 0.6) swardWear.graze(t.x, t.z, GARDEN.weeded, 1);
    for (const s of sownFlowers.all) if (s.hand && Math.hypot(s.x - x, s.z - z) < FAR && swardWear.at(s.x, s.z).eaten < 0.6) swardWear.graze(s.x, s.z, s.kind === 'bramble' ? GARDEN.underBush : GARDEN.bed, 1);
    const fresh = [...youngTrees.all.filter((t) => !t.felled).map((t) => ({ x: t.x, z: t.z, hand: t.hand, gen: t.gen, size: 1 })), ...sownFlowers.all.map((s) => ({ x: s.x, z: s.z, hand: s.hand, gen: s.gen, size: s.kind === 'bramble' ? 1.1 : 0.62 }))]
      .filter((p) => p.hand && p.gen === GEN_VERSION && now - p.hand < GARDEN.settles && Math.hypot(p.x - x, p.z - z) < FAR);
    if (!fresh.length && !a.drawn) return;
    a.drawn = fresh.length > 0;
    for (const h of heaps) h.count = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3();
    for (const p of fresh) {
      const h = heaps[Math.abs(Math.round(p.x * 16)) % 2], g = groundUnder(groundAtlas, p.x, p.z), e = groundUnder(groundAtlas, p.x + 0.4, p.z), s = groundUnder(groundAtlas, p.x, p.z + 0.4);
      if (!g || !e || !s || h.count >= ROOM) continue;
      const left = heapLeft(now - p.hand!);
      n.set((g.y - e.y) / 0.4, 1, (g.y - s.y) / 0.4).normalize();
      q.setFromUnitVectors(up, n).multiply(new THREE.Quaternion().setFromAxisAngle(up, p.x * 7 + p.z * 3));
      // The ground that is seen: in a pit it lies a little off the height map.
      const hit = world.castRay(new rapier.Ray({ x: p.x, y: g.y + 0.7, z: p.z }, { x: 0, y: -1, z: 0 }), 1.4, true, undefined, undefined, undefined, undefined, (c) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'terrain');
      m.compose(new THREE.Vector3(p.x, (hit ? g.y + 0.7 - hit.timeOfImpact : g.y) - 0.03 * (1 - left), p.z), q, new THREE.Vector3(p.size, p.size * (0.25 + 0.75 * left), p.size));
      h.setMatrixAt(h.count++, m);
    }
    for (const h of heaps) { h.visible = h.count > 0; h.instanceMatrix.needsUpdate = true; }
  });

  const dir = useMemo(() => new THREE.Vector3(), []);
  const look = (camera: THREE.Camera) => {
    const { inventorySlots, selectedSlotIndex } = useInventoryStore.getState(), a = at.current;
    camera.getWorldDirection(dir);
    const berries = inventorySlots[selectedSlotIndex] === ItemType.BERRIES && plantsBerries(soilAhead(world, rapier, camera.position, dir)?.soil ?? null);
    if (useGardenAim.getState().plants !== berries) useGardenAim.setState({ plants: berries });
    if (berries) tellOnce('berries-earth', '{use} here plants them, and a bush comes up. Anywhere else you eat them');
    // Somebody who builds may want flowers by the wall.
    if (a.gaze < 0 || !Object.values(useLogStore.getState().logs).some((l) => l.state === 'placed')) return;
    a.gaze = flowerAhead(camera.position, dir, 2.2) ? a.gaze + LOOK : 0;
    if (a.gaze < GAZE) return;
    a.gaze = -1;
    tellOnce('lift', `${useSettingsStore.getState().inputMode === 'touch' ? 'Gather' : 'Q'} takes a flower up with its root, to set it where you like`);
  };

  return <>{heaps.map((h, i) => <primitive key={i} object={h} />)}</>;
};
