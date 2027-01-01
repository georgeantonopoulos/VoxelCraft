import * as THREE from 'three';
import { gpuEngine } from '@core/gpu/gpu';
import type { Kernel, Kept, Rows } from '@core/gpu/compute';
import { airBlock } from '@core/render/airBlock';
import { litMaterial } from '@core/render/materials';
import { BLADE_ROWS, BUNCH, FRAGMENT, KEPT_VERTEX, SIEVE, STEPS } from '../shaders/grassBlade';
import { bladeCorners, bladesIn, bladesOf, denseAt, grassUniforms, RINGS, squaresIn, thinTo, type Ring } from './grassRings';

/**
 * The grass where the graphics chip picks it (WebGPU). The processor only names the squares in sight.
 * Before the picture the chip asks the rules once for each blade in them (`SIEVE`), writes down those that
 * stand and can be seen, and draws exactly these. Asked at every corner instead (`GrassField.tsx`), the same
 * rules ran three to nine times for each blade, also for all those that turn out not to stand.
 */

/** The part of each ring there is room for: a level look takes in less than a third, a look at the ground before one's feet more of the nearest. */
const SEEN = [0.6, 0.45, 0.36];
/** Blades of the whole ring. */
const whole = (ring: Ring): number => {
  let n = 0;
  for (let d = ring.from + 0.5; d < ring.to; d++) n += denseAt(ring, d) * 2 * Math.PI * d;
  return n;
};

interface Part { ring: Ring; uniforms: Record<string, THREE.IUniform>; squares: Rows; blades: Rows; list: Float32Array; steps: THREE.Vector4[]; kernel: Kernel; room: number; found: { at: Float32Array; n: number }[] }

export class KeptGrass {
  readonly meshes: THREE.Mesh[];
  private readonly parts: Part[];
  private readonly kept: Kept;
  private readonly eye = new THREE.Vector3();
  private readonly sides = Array.from({ length: 6 }, () => new THREE.Vector4());
  private share = 1;

  constructor(private readonly renderer: unknown, order: number[]) {
    const engine = gpuEngine();
    let first = 0;
    const shares = RINGS.map((ring, i) => {
      const share = { first, room: Math.ceil(whole(ring) * SEEN[i] / BUNCH) * BUNCH, bunch: BUNCH, corners: BUNCH * (ring.rows * 2 - 1) * 3 };
      first += share.room;
      return share;
    });
    const kept = this.kept = new engine.Kept(shares, BLADE_ROWS);
    this.parts = RINGS.map((ring, i) => {
      const list = new Float32Array(ring.maxPatches * 4), squares = new engine.Rows(ring.maxPatches, 'vec4', list);
      const all = bladesOf(ring), blades = new engine.Rows(all.length / 4, 'vec4', all), steps = Array.from({ length: STEPS }, () => new THREE.Vector4());
      const uniforms = { ...grassUniforms(ring), uSteps: { value: steps }, uSight: { value: this.sides }, uTotal: { value: 0 } };
      const kernel = new engine.Kernel(SIEVE, uniforms, {
        squareRow: squares.read, bladeRow: blades.read, claimBlade: kept.claim(i), keepRow: kept.rows.write,
      }, { cameraPosition: this.eye, airEye: airBlock.eye });
      return { ring, uniforms, squares, blades, list, steps, kernel, room: shares[i].room, found: steps.map(() => ({ at: new Float32Array(ring.maxPatches * 3), n: 0 })) };
    });
    this.meshes = RINGS.map((ring, i) => {
      const { position, index } = bladeCorners(ring, BUNCH), geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(position.length).fill(0.577), 3));
      geometry.setIndex(new THREE.BufferAttribute(index, 1));
      geometry.setIndirect(kept.draws, i * 20);
      const mesh = new THREE.Mesh(geometry, litMaterial({
        baseMaterial: THREE.MeshStandardMaterial, vertexShader: KEPT_VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, roughness: 0.62, metalness: 0,
        uniforms: { uFirst: { value: shares[i].first } }, names: { keptRow: kept.rows.read },
      }));
      mesh.userData.cost = `grass ${ring.to} m`;
      mesh.renderOrder = order[i];
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      return mesh;
    });
  }

  /** Fewer blades on lighter presets. */
  thin(share: number): void { this.share = share; }

  /** Before each picture. */
  look(camera: THREE.Camera, sight: THREE.Frustum): void {
    if (this.meshes.every((m) => m.layers.mask === 0)) return;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.sides.forEach((v, i) => { const { normal, constant } = sight.planes[i]; v.set(normal.x, normal.y, normal.z, constant); });
    for (const { ring, uniforms, squares, list, steps, kernel, room, found } of this.parts) {
      let total = 0, standing = 0;
      found.forEach((f) => { f.n = 0; });
      squaresIn(ring, this.eye.x, this.eye.z, sight, (step, x, turn, z, away) => {
        if (total >= ring.maxPatches) return;
        const f = found[step], o = f.n++ * 3;
        f.at[o] = x; f.at[o + 1] = turn; f.at[o + 2] = z;
        standing += denseAt(ring, away) * ring.patch * ring.patch;
        total++;
      });
      // From high up, looking down, more is in sight than there is room for; its blades are thinner than a pixel then.
      const share = Math.min(this.share, room / Math.max(standing, 1));
      thinTo(ring, uniforms, share);
      let blades = 0, square = 0;
      found.forEach(({ at, n }, s) => {
        const per = bladesIn(ring, s, share);
        steps[s].set(blades, per, square, 0);
        for (let i = 0; i < n; i++, square++) { list[square * 4] = at[i * 3]; list[square * 4 + 1] = at[i * 3 + 1]; list[square * 4 + 2] = at[i * 3 + 2]; }
        blades += n * per;
      });
      if (square) squares.changed(square);
      uniforms.uTotal.value = blades;
      kernel.count = blades;
    }
    gpuEngine().runKernels(this.renderer, [this.kept.begin, ...this.parts.map((p) => p.kernel.node), this.kept.end]);
    this.kept.letGo();
  }

  dispose(): void {
    this.meshes.forEach((m) => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    this.parts.forEach((p) => { p.kernel.dispose(); p.squares.dispose(); p.blades.dispose(); });
    this.kept.dispose();
  }
}
