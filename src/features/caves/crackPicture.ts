import * as THREE from 'three';
import { buildRockGeometry } from '@core/items/ItemGeometry';
import { hash01 } from '@core/math/noise';
import { STANDING_STONE_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms } from '@core/graphics/scans';
import { litMaterial } from '@core/render/materials';
import type { P3 } from './bats';
import { CRACK, crackShape } from './crackShape';

/**
 * Where bats come out of the ground: a low outcrop split by a deep, narrow slot
 * (`crackShape.ts`), and a few stones that have come off it. The only sign, from
 * above, of a cave that has no mouth.
 */
export interface CrackStone { at: THREE.Matrix4; /** Which outcrop, or -1: a loose stone. */ shape: number; /** Hangs from the roof of the cave. */ under: boolean }

const MOST = { rocks: 16, loose: 64 };
const UP = new THREE.Vector3(0, 1, 0);

/** `p` is the crack in the ground, `under` the last stop of the bats below the roof. */
export function cracksOf(p: P3, under: P3, ground: (x: number, z: number) => number, solid: (x: number, y: number, z: number) => boolean | null): CrackStone[] {
  const h = (n: number): number => hash01(p.x, 3, p.z, 940 + n), out: CrackStone[] = [], turn = h(0) * 6.283, shape = Math.floor(h(1) * CRACK.shapes);
  const slope = new THREE.Vector3(ground(p.x - 0.8, p.z) - ground(p.x + 0.8, p.z), 1.6, ground(p.x, p.z - 0.8) - ground(p.x, p.z + 0.8)).normalize();
  const lie = new THREE.Quaternion().setFromUnitVectors(UP, slope).multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn));
  out.push({ shape, under: false, at: new THREE.Matrix4().compose(new THREE.Vector3(p.x, ground(p.x, p.z), p.z), lie, new THREE.Vector3(1, 1, 1)) });
  // The same crack, seen from the cave: its lips stand out of the roof, as low as the roof hangs anywhere round it.
  let roof = 2;
  for (const [dx, dz] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) for (let y = -0.4; y < roof; y += 0.05) if (solid(under.x + dx, under.y + y, under.z + dz) !== false && solid(under.x, under.y, under.z) === false) { roof = y; break; }
  out.push({ shape, under: true, at: new THREE.Matrix4().compose(new THREE.Vector3(under.x, under.y + roof + 0.05, under.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, turn, 0)), new THREE.Vector3(0.72, 0.34, 0.72)) });
  for (let i = 0; i < 4; i++) {
    const a = h(70 + i) * 6.283, r = 1.25 + h(80 + i) * 0.8, s = 0.07 + 0.11 * h(90 + i), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    out.push({ shape: -1, under: false, at: new THREE.Matrix4().compose(new THREE.Vector3(x, ground(x, z) - s * 0.25, z), new THREE.Quaternion().setFromAxisAngle(UP, h(100 + i) * 6.283), new THREE.Vector3(s, s * 0.8, s)) });
  }
  return out;
}

export function crackMany(): { root: THREE.Group; show: (all: CrackStone[]) => void; dispose: () => void } {
  const stone = (defines?: Record<string, string>) => litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: STANDING_STONE_SHADER.vertex, fragmentShader: STANDING_STONE_SHADER.fragment, defines,
    uniforms: stoneUniforms({ color: '#6f6c63', zoom: 1.1, moss: 0.5 }),
  });
  const split = stone({ SPLIT: '1' }), whole = stone(), root = new THREE.Group();
  const rocks = Array.from({ length: CRACK.shapes }, (_, i) => new THREE.InstancedMesh(crackShape(i).geometry, split, MOST.rocks));
  const loose = new THREE.InstancedMesh(buildRockGeometry(1, 12, 5, 0.72), whole, MOST.loose);
  for (const m of [...rocks, loose]) { m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = m.castShadow = true; m.userData.cost = 'bat cracks'; root.add(m); }
  return {
    root,
    show: (all) => [...rocks, loose].forEach((mesh, i) => {
      const list = all.filter((s) => s.shape === (mesh === loose ? -1 : i));
      mesh.count = Math.min(list.length, mesh.instanceMatrix.count); mesh.visible = mesh.count > 0;
      for (let k = 0; k < mesh.count; k++) mesh.setMatrixAt(k, list[k].at);
      mesh.instanceMatrix.needsUpdate = true;
    }),
    // The outcrops' shapes are kept for the next world.
    dispose: () => { split.dispose(); whole.dispose(); rocks.forEach((m) => m.dispose()); loose.geometry.dispose(); loose.dispose(); },
  };
}
