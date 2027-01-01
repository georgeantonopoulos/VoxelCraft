import { DRAW_ORDER } from '@core/render/drawOrder';
import { crowds } from '@core/render/crowd';
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { litMaterial } from '@core/render/materials';
import { gpuEngine } from '@core/gpu/gpu';
import { useSettingsStore } from '@state/SettingsStore';
import { bladeCorners, bladesIn, bladesOf, grassUniforms, RINGS, squaresIn, thinTo, type Ring } from '../logic/grassRings';
import { KeptGrass } from '../logic/keptGrass';
import { FRAGMENT, STEPS, VERTEX } from '../shaders/grassBlade';

/**
 * All the grass in the world: square patches of blades around the camera, drawn
 * in three rings that trade blade count for blade width with distance. Only
 * patches in view are submitted. The ground itself comes from the ground atlas.
 * With WebGPU the graphics chip picks the blades itself (`keptGrass.ts`); this is
 * the way of WebGL 2.
 */

const ORDER = [DRAW_ORDER.grassNear, DRAW_ORDER.grassMiddle, DRAW_ORDER.grassFar];

function createPatch(ring: Ring): THREE.BufferGeometry {
  const blades = bladesOf(ring), count = blades.length / 4, { position, index } = bladeCorners(ring, count), per = ring.rows * 2 + 1;
  const blade = new Float32Array(count * per * 4);
  for (let b = 0; b < count; b++) for (let v = 0; v < per; v++) blade.set(blades.subarray(b * 4, b * 4 + 4), (b * per + v) * 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(position.length).fill(0.577), 3));
  g.setAttribute('aBlade', new THREE.BufferAttribute(blade, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

/** A ring is drawn in a few distance steps, which share the patch: each submits only the blades still standing at its near edge. */
function createStep(patch: THREE.BufferGeometry, ring: Ring): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'aBlade']) g.setAttribute(name, patch.getAttribute(name));
  g.setIndex(patch.getIndex());
  const patches = new THREE.InstancedBufferAttribute(new Float32Array(ring.maxPatches * 3), 3);
  patches.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPatch', patches);
  g.instanceCount = 0;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

/** Every corner of every blade asks the rules. */
class AskedGrass {
  readonly meshes: THREE.Mesh[];
  private readonly rings = RINGS.map((ring, r) => {
    const patch = createPatch(ring), uniforms = grassUniforms(ring);
    const material = litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, roughness: 0.62, metalness: 0, uniforms });
    const steps = Array.from({ length: STEPS }, () => {
      const geometry = createStep(patch, ring);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData.cost = `grass ${ring.to} m`;
      mesh.renderOrder = ORDER[r];
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      return { geometry, mesh };
    });
    return { ring, steps, material, uniforms };
  });

  constructor() { this.meshes = this.rings.flatMap((r) => r.steps.map((s) => s.mesh)); }

  /** Fewer blades on lighter presets. */
  thin(share: number): void {
    for (const { ring, steps, uniforms } of this.rings) {
      steps.forEach(({ geometry }, i) => geometry.setDrawRange(0, bladesIn(ring, i, share) * (ring.rows * 2 - 1) * 3));
      thinTo(ring, uniforms, share);
    }
  }

  look(eye: THREE.Vector3, sight: THREE.Frustum): void {
    for (const { ring, steps } of this.rings) {
      const outs = steps.map((s) => (s.geometry.getAttribute('aPatch') as THREE.InstancedBufferAttribute).array as Float32Array);
      const counts = steps.map(() => 0);
      squaresIn(ring, eye.x, eye.z, sight, (step, x, turn, z) => {
        const n = counts[step];
        if (n >= ring.maxPatches) return;
        outs[step][n * 3] = x;
        outs[step][n * 3 + 1] = turn;
        outs[step][n * 3 + 2] = z;
        counts[step] = n + 1;
      });
      steps.forEach(({ geometry, mesh }, i) => {
        geometry.instanceCount = counts[i];
        mesh.layers.mask = counts[i] > 0 ? 1 : 0;
        const attr = geometry.getAttribute('aPatch') as THREE.InstancedBufferAttribute;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, counts[i] * 3);
        attr.needsUpdate = true;
      });
    }
  }

  dispose(): void { this.rings.forEach((r) => { r.steps.forEach((s) => s.geometry.dispose()); r.material.dispose(); }); }
}

/** `?grass=asked`: the way of WebGL 2 on WebGPU too. `?grass=both`: both are there, for `__grass.use(...)` to compare. */
const WISH = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('grass') : null;

export const GrassField: React.FC = () => {
  const density = useSettingsStore((s) => s.grassDensity);
  const gl = useThree((s) => s.gl);
  const { asked, kept } = useMemo(() => {
    const chip = gpuEngine().computes(gl) && WISH !== 'asked';
    return { kept: chip ? new KeptGrass(gl, ORDER) : null, asked: !chip || WISH === 'both' ? new AskedGrass() : null };
  }, [gl]);
  const tools = useMemo(() => ({ frustum: new THREE.Frustum(), matrix: new THREE.Matrix4(), off: false }), []);

  useEffect(() => () => { asked?.dispose(); kept?.dispose(); }, [asked, kept]);
  useEffect(() => { const share = THREE.MathUtils.clamp(density, 0.2, 1); asked?.thin(share); kept?.thin(share); }, [density, asked, kept]);

  // The chip is asked right before each picture, with the view it will be drawn from.
  useEffect(() => {
    if (!kept) return;
    const look = (camera: THREE.Camera, sight: THREE.Frustum) => kept.look(camera, sight);
    crowds.before.add(look);
    return () => { crowds.before.delete(look); };
  }, [kept]);

  useEffect(() => {
    if (!asked || !kept) return;
    const use = (way: 'kept' | 'asked') => { tools.off = way === 'kept'; kept.meshes.forEach((m) => { m.layers.mask = way === 'kept' ? 1 : 0; }); asked.meshes.forEach((m) => { m.visible = way === 'asked'; }); };
    use('kept');
    (window as unknown as { __grass?: unknown }).__grass = { use, kept };
  }, [asked, kept, tools]);

  useFrame(({ camera }) => {
    if (!asked || tools.off) return;
    const { frustum, matrix } = tools;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    asked.look(camera.position, frustum);
  });

  return <>{[...(asked?.meshes ?? []), ...(kept?.meshes ?? [])].map((m, i) => <primitive key={i} object={m} />)}</>;
};
