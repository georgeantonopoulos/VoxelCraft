import type * as THREE from 'three/webgpu';

/**
 * How long the graphics chip works on each pass, by its own clock (timestamp queries; WebGPU only).
 * Nothing of this runs until somebody asks (`__vcTest.passes()`): only while it measures, two
 * times are written for each pass.
 */
interface Context { renderTarget: { texture: { name: string }; width: number; height: number } | null; textures: { name: string }[] | null }
interface Descriptor { timestampWrites?: { querySet: object; beginningOfPassWriteIndex: number; endOfPassWriteIndex: number } }
/** The few things of WebGPU used here (TypeScript does not know it yet). */
interface Buffer { mapAsync(mode: number): Promise<void>; getMappedRange(): ArrayBuffer; destroy(): void }
interface Device {
  features: { has(name: string): boolean };
  createQuerySet(d: { type: string; count: number }): { destroy(): void };
  createBuffer(d: { size: number; usage: number }): Buffer;
  createCommandEncoder(): { resolveQuerySet(set: object, first: number, count: number, to: Buffer, at: number): void; copyBufferToBuffer(from: Buffer, a: number, to: Buffer, b: number, size: number): void; finish(): object };
  queue: { submit(commands: object[]): void };
}
/** GPUBufferUsage; `read` is GPUMapMode.READ as well. */
const USE = { read: 1, copyFrom: 4, copyTo: 8, queries: 512 } as const;
interface Backend {
  isWebGPUBackend?: boolean;
  device: Device;
  beginRender(context: Context): void;
  initTimestampQuery(type: string, uid: string, descriptor: Descriptor): void;
}
interface Mark { name: string; frame: number }

/**
 * In ms. The chip begins on the corners of one pass while it still paints the one before, so from begin to end
 * the passes overlap and every small one seems to take as long as its neighbours. What is told is how much later
 * each was done than everything before it: together they are the whole.
 * `mean`: for each frame drawn, also those without this pass;
 * `middle` and `most`: of the frames that had it; `frames`: how many did.
 */
export interface PassTime { mean: number; middle: number; most: number; frames: number; calls: number }
export interface PassTimes { frames: number; whole: { middle: number; most: number }; passes: Record<string, PassTime> }

/** As many as one set of queries may hold. */
const MOST = 4096;
const median = (list: number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
const round = (ms: number): number => Math.round(ms * 1000) / 1000;

/** What a pass is called: the name of the map it draws into. */
const nameOf = ({ renderTarget: to, textures }: Context): string => {
  if (!to) return 'screen';
  const name = textures?.[0]?.name || to.texture.name;
  return name === 'output' ? 'scene' : `${name || 'unnamed'}${name && !/^ShadowMap$/.test(name) ? '' : ` ${to.width}x${to.height}`}`;
};

/** A pass as it ran: when it was begun and done (ms). */
export interface Ran { name: string; frame: number; a: number; b: number }

/** What each pass cost, from when they were begun and done (see `PassTime`). */
export const shareOut = (ran: Ran[], frames: number): PassTimes => {
  const sums = new Map<string, Map<number, number>>(), calls = new Map<string, number>(), whole = new Array<number>(frames).fill(0);
  let done = -Infinity;
  // By when they were done: shadows are asked for while the scene is being put together, and drawn before it.
  // (One that ends before it began: the clock was set anew.)
  ran.filter(({ a, b }) => b >= a).sort((m, n) => m.b - n.b).forEach(({ name, frame, a, b }) => {
    const took = b - Math.max(a, done), own = sums.get(name) ?? new Map<number, number>();
    done = b;
    whole[frame] += took;
    sums.set(name, own.set(frame, (own.get(frame) ?? 0) + took));
    calls.set(name, (calls.get(name) ?? 0) + 1);
  });
  const passes = [...sums].map(([name, own]): [string, PassTime] => {
    const list = [...own.values()];
    return [name, { mean: round(list.reduce((s, v) => s + v, 0) / frames), middle: round(median(list)), most: round(Math.max(...list)), frames: list.length, calls: calls.get(name)! }];
  }).sort((a, b) => b[1].mean - a[1].mean);
  return { frames, whole: { middle: round(median(whole)), most: round(Math.max(...whole)) }, passes: Object.fromEntries(passes) };
};

/** Runs `draw` once per frame and times every pass in it. `null`: this browser does not offer it. */
export const timePasses = async (renderer: THREE.WebGPURenderer, draw: () => void | Promise<void>, frames = 60): Promise<PassTimes | null> => {
  const backend = renderer.backend as unknown as Backend;
  if (!backend.isWebGPUBackend || !backend.device.features.has('timestamp-query')) return null;
  const { device } = backend, marks: Mark[] = [];
  const querySet = device.createQuerySet({ type: 'timestamp', count: MOST });
  const { beginRender, initTimestampQuery } = backend;
  let context: Context | null = null, frame = 0;
  backend.beginRender = (now) => { context = now; beginRender.call(backend, now); };
  // Water copies the picture in the middle of the scene, and three.js then begins a second pass with the same
  // description. Read anew each time, it gets a pair of its own.
  backend.initTimestampQuery = (type, _uid, descriptor) => {
    const name = type === 'render' && context ? nameOf(context) : type;
    let part = 0;
    descriptor.timestampWrites = marks.length * 2 + 2 > MOST ? undefined : {
      get beginningOfPassWriteIndex() {
        marks.push({ name: name === 'scene' ? (part++ ? 'scene, see-through' : 'scene, solid') : name, frame });
        return Math.min(marks.length * 2, MOST) - 2;
      },
      get endOfPassWriteIndex() { return Math.min(marks.length * 2, MOST) - 1; },
      querySet,
    };
  };
  try {
    for (; frame < frames && marks.length * 2 < MOST * 0.95; frame++) await draw();
  } finally {
    backend.beginRender = beginRender;
    backend.initTimestampQuery = initTimestampQuery;
  }
  const count = Math.min(marks.length * 2, MOST), size = count * 8;
  const from = device.createBuffer({ size, usage: USE.queries | USE.copyFrom });
  const to = device.createBuffer({ size, usage: USE.copyTo | USE.read });
  const encoder = device.createCommandEncoder();
  encoder.resolveQuerySet(querySet, 0, count, from, 0);
  encoder.copyBufferToBuffer(from, 0, to, 0, size);
  device.queue.submit([encoder.finish()]);
  await to.mapAsync(USE.read);
  const times = new BigUint64Array(to.getMappedRange().slice(0));
  to.destroy(); from.destroy(); querySet.destroy();

  const ms = (at: number): number => Number(times[at] - times[0]) / 1e6;
  return shareOut(marks.slice(0, count / 2).map((m, i) => ({ ...m, a: ms(i * 2), b: ms(i * 2 + 1) })), frame);
};
