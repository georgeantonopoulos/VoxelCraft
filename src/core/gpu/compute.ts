import * as THREE from 'three/webgpu';
import * as AllTSL from 'three/tsl';
import { buildGlsl, createStage, type Nd, type Uniforms } from './glsl';

const TSL: Nd = AllTSL;

/**
 * Work the graphics chip does ahead of a picture (WebGPU only): a text from the same bridge as the
 * shaders looks at many things, keeps those that are to be drawn, and says itself how many to draw.
 * Nothing comes back to the processor. Everything runs in the order it is handed in, before whatever is drawn next.
 */

/** Can this renderer do it? */
export const computes = (renderer: unknown): boolean => (renderer as { backend?: { isWebGPUBackend?: boolean } }).backend?.isWebGPUBackend === true;

/** Calls from a text to nodes: what such a function reads is only there in the main flow. */
const call = (f: (...args: Nd[]) => Nd): Nd => Object.assign(f, { stageOnly: true });

/** A long list on the chip, `vec4` or `uvec4` to a row. */
export class Rows {
  readonly attribute: THREE.StorageBufferAttribute;
  /** For texts that read it, also the vertex half of a material: `row(int)`. */
  readonly read: Nd;
  /** For texts that fill it: `put(int, value)`. */
  readonly write: Nd;

  constructor(readonly count: number, readonly type: 'vec4' | 'uvec4', numbers?: Float32Array) {
    this.attribute = new THREE.StorageBufferAttribute(numbers ?? (type === 'vec4' ? new Float32Array(count * 4) : new Uint32Array(count * 4)), 4);
    const from: Nd = TSL.storage(this.attribute, type, count).toReadOnly(), to: Nd = TSL.storage(this.attribute, type, count);
    this.read = call((i) => from.element(i));
    this.write = call((i, value) => to.element(i).assign(value));
  }

  /** The first `rows` have changed on the processor's side. */
  changed(rows: number): void {
    this.attribute.clearUpdateRanges();
    this.attribute.addUpdateRange(0, rows * 4);
    this.attribute.needsUpdate = true;
  }

  dispose(): void { this.attribute.dispose(); }
}

/** A share of the kept list: `bunch` things make one instance with `corners` indices. */
export interface Share { first: number; room: number; corners: number; bunch: number }

/** The list of what is kept, in shares, and how often each share's shape is drawn. */
export class Kept {
  readonly rows: Rows;
  readonly draws: THREE.IndirectStorageBufferAttribute;
  /** Run before and after the texts that fill the list. */
  readonly begin: THREE.ComputeNode;
  readonly end: THREE.ComputeNode;
  private readonly counted: Nd;
  private readonly counts: THREE.StorageBufferAttribute;

  /** `per`: rows to a thing. */
  constructor(private readonly shares: Share[], per: number) {
    const things = shares.reduce((most, s) => Math.max(most, s.first + s.room), 0), widest = Math.max(...shares.map((s) => s.bunch));
    this.rows = new Rows(things * per, 'uvec4');
    const numbers = new Uint32Array(shares.length * 5);
    shares.forEach((s, i) => { numbers[i * 5] = s.corners; });
    this.draws = new THREE.IndirectStorageBufferAttribute(numbers, 1);
    this.counts = new THREE.StorageBufferAttribute(new Uint32Array(shares.length), 1);
    this.counted = TSL.storage(this.counts, 'uint', shares.length).toAtomic();
    const draws: Nd = TSL.storage(this.draws, 'uint', numbers.length), { counted } = this;
    this.begin = TSL.Fn(() => {
      shares.forEach((_, i) => TSL.atomicStore(counted.element(i), TSL.uint(0)));
    })().computeKernel([1]);
    // The last bunch is rarely full: what is left of it is blanked, or things of an earlier picture show in it.
    this.end = TSL.Fn(() => {
      shares.forEach(({ first, room, bunch }, i) => {
        const n: Nd = TSL.min(TSL.atomicLoad(counted.element(i)), TSL.uint(room)).toVar(), bunches: Nd = n.add(bunch - 1).div(bunch).toVar();
        const at: Nd = n.add(TSL.instanceIndex).toVar();
        TSL.If(TSL.instanceIndex.equal(TSL.uint(0)), () => { draws.element(i * 5 + 1).assign(bunches); });
        TSL.If(at.lessThan(bunches.mul(bunch)), () => {
          for (let k = 0; k < per; k++) this.rows.write(at.add(first).mul(per).add(k), TSL.uvec4(0, 0, 0, 0));
        });
      });
    })().computeKernel([widest]);
    this.begin.dispatchSize = this.end.dispatchSize = [1, 1, 1];
  }

  /** For texts that fill share `i`: the next free place in the whole list, or -1. */
  claim(i: number): Nd {
    const { first, room } = this.shares[i];
    return call(() => {
      const n: Nd = TSL.int(TSL.atomicAdd(this.counted.element(i), TSL.uint(1))).toVar();
      return TSL.select(n.lessThan(room), n.add(first), TSL.int(-1));
    });
  }

  /** Once it has run: only the chip ever reads or writes the list, so its copy on the processor's side (tens of MB of noughts) can go. */
  letGo(): void { if (this.rows.attribute.array.length) this.rows.attribute.array = new Uint32Array(0); }

  dispose(): void { this.begin.dispose(); this.end.dispose(); this.rows.dispose(); this.counts.dispose(); this.draws.dispose(); }
}

/** Things looked at by one group of the chip's workers. */
const AT_ONCE = 64;

/**
 * One text, run once for each `gl_InstanceID`. `names`: what it calls or reads that is not in the text.
 * `cameraPosition` and `airEye` have to be among its own values: the ones of the materials are only filled in while a picture is drawn.
 */
export class Kernel {
  readonly node: THREE.ComputeNode;
  private readonly size = [0, 1, 1];

  constructor(text: string, uniforms: Uniforms, names: Record<string, Nd>, own: Record<string, THREE.Vector3 | THREE.Vector4>) {
    this.node = TSL.Fn(() => {
      const values = Object.fromEntries(Object.entries(own).map(([name, v]) => [name, TSL.uniform(v)]));
      buildGlsl(text, createStage({ ...names, ...values }), uniforms).main();
    })().computeKernel([AT_ONCE]);
    this.node.dispatchSize = this.size;
  }

  /** How many things there are to look at this time; the text leaves the few past that alone. */
  set count(n: number) { this.size[0] = Math.ceil(n / AT_ONCE); }

  dispose(): void { this.node.dispose(); }
}

/** Hand these to the chip now. */
export const runKernels = (renderer: unknown, nodes: THREE.ComputeNode[]): void => { (renderer as THREE.WebGPURenderer).compute(nodes); };
