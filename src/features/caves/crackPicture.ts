import * as THREE from 'three';
import { buildRockGeometry } from '@core/items/ItemGeometry';
import { hash01 } from '@core/math/noise';
import { STANDING_STONE_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms } from '@core/graphics/scans';
import { litMaterial } from '@core/render/materials';
import type { P3 } from './bats';

/**
 * Where bats come out of the ground: a dark crack between a few low, mossy
 * stones. The only sign, from above, of a cave that has no mouth.
 */
export interface CrackStone { at: THREE.Matrix4; dark: boolean }

const MOST = 90;

/** `p` is the crack in the ground, `under` the last stop of the bats below the roof. */
export function cracksOf(p: P3, under: P3, ground: (x: number, z: number) => number): CrackStone[] {
  const h = (n: number): number => hash01(p.x, 3, p.z, 940 + n), out: CrackStone[] = [], turn = h(0) * 6.283;
  const put = (x: number, z: number, sink: number, size: THREE.Vector3, tilt: THREE.Euler, dark: boolean): void => {
    out.push({ dark, at: new THREE.Matrix4().compose(new THREE.Vector3(p.x + x, ground(p.x + x, p.z + z) - sink, p.z + z), new THREE.Quaternion().setFromEuler(tilt), size) });
  };
  const slope = Math.atan2(ground(p.x, p.z + 0.6) - ground(p.x, p.z - 0.6), 1.2), side = Math.atan2(ground(p.x + 0.6, p.z) - ground(p.x - 0.6, p.z), 1.2);
  put(0, 0, -0.02, new THREE.Vector3(0.34, 0.12, 0.95), new THREE.Euler(-slope, turn, side, 'ZXY'), true);
  // The same crack, seen from the cave.
  out.push({ dark: true, at: new THREE.Matrix4().compose(new THREE.Vector3(under.x, under.y + 0.36, under.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)), new THREE.Vector3(0.20, 0.16, 0.55)) });
  // Two rows that lean towards each other over the crack, and a few that have rolled off.
  for (let i = 0; i < 8; i++) {
    const row = i % 2 ? 1 : -1, along = (Math.floor(i / 2) - 1.5) * 0.48 + (h(10 + i) - 0.5) * 0.2, off = row * (0.52 + 0.12 * h(20 + i)), s = 0.34 + 0.26 * h(30 + i);
    put(Math.cos(turn) * off + Math.sin(turn) * along, -Math.sin(turn) * off + Math.cos(turn) * along, s * 0.08, new THREE.Vector3(s, s * (0.75 + 0.5 * h(40 + i)), s * 1.15), new THREE.Euler(h(50 + i) - 0.5, turn + h(60 + i) * 1.4, row * 0.35), false);
  }
  for (let i = 0; i < 4; i++) {
    const a = h(70 + i) * 6.283, r = 0.95 + h(80 + i) * 0.9, s = 0.08 + 0.12 * h(90 + i);
    put(Math.cos(a) * r, Math.sin(a) * r, s * 0.3, new THREE.Vector3(s, s * 0.8, s), new THREE.Euler(0, h(100 + i) * 6.283, 0), false);
  }
  return out;
}

export function crackMany(): { root: THREE.Group; show: (all: CrackStone[]) => void; dispose: () => void } {
  const stoneMaterial = litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: STANDING_STONE_SHADER.vertex, fragmentShader: STANDING_STONE_SHADER.fragment,
    uniforms: stoneUniforms({ color: '#5f5c54', zoom: 1.1, moss: 0.35 }),
  });
  const dark = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 8), new THREE.MeshStandardMaterial({ color: new THREE.Color(0, 0, 0), roughness: 1, metalness: 1 }), 16);
  const stones = new THREE.InstancedMesh(buildRockGeometry(1, 12, 4, 0.72), stoneMaterial, MOST), root = new THREE.Group();
  for (const m of [dark, stones]) { m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = true; m.userData.cost = 'bat cracks'; root.add(m); }
  stones.castShadow = true;
  return {
    root,
    show: (all) => {
      for (const [mesh, list] of [[dark, all.filter((s) => s.dark)], [stones, all.filter((s) => !s.dark)]] as [THREE.InstancedMesh, CrackStone[]][]) {
        mesh.count = Math.min(list.length, mesh.instanceMatrix.count); mesh.visible = mesh.count > 0;
        for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, list[i].at);
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose: () => { stoneMaterial.dispose(); (dark.material as THREE.Material).dispose(); dark.geometry.dispose(); dark.dispose(); stones.geometry.dispose(); stones.dispose(); },
  };
}
