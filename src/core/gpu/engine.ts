import * as THREE from 'three/webgpu';
import { GPU_FORCE_WEBGL } from './gpu';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { localVars } from './localVars';
import { uploadVolume } from './volumeMips';
import { WorldMaterial } from './litMaterial';
import { TextMaterial, type TextOptions } from './textMaterial';

export const createText = (options: TextOptions): TextMaterial => new TextMaterial(options);

export { createLit, setShadowText } from './litMaterial';
export { createSun, createAir } from './sunShadow';
export { beginMotion, sceneMaps } from './motion';
export { computes, Kept, Kernel, Rows, runKernels } from './compute';
export { setDetail } from './detail';
export { timePasses } from './passes';

/** Turns a drawn sky into light for rough and smooth surfaces. */
export const createSkyLight = (renderer: unknown): THREE.PMREMGenerator => new THREE.PMREMGenerator(renderer as THREE.Renderer);

interface Fallback {
  gl?: WebGL2RenderingContext;
  parallel?: { COMPLETION_STATUS_KHR: number } | null;
  get(o: object): { programGPU?: WebGLProgram };
  _completeCompile(renderObject: unknown, pipeline: object): void;
  createProgram(program: { code: string }): void;
}

/**
 * WebGL 2 fallback: three.js asks once a frame whether a program is ready. When
 * its material goes away meanwhile (terrain layers do while loading), it would
 * ask a deleted program for ever, and the game would never start.
 */
const keepWaitsShort = (backend: Fallback): void => {
  const { gl, parallel } = backend;
  if (!gl || !parallel) return;
  const ask = gl.getProgramParameter.bind(gl), complete = backend._completeCompile.bind(backend);
  gl.getProgramParameter = (program, what) => (what === parallel.COMPLETION_STATUS_KHR && !gl.isProgram(program) ? true : ask(program, what));
  backend._completeCompile = (renderObject, pipeline) => {
    const { programGPU } = backend.get(pipeline);
    if (programGPU && gl.isProgram(programGPU)) complete(renderObject, pipeline);
  };
};

interface Bindings { deleteForRender(renderObject: { _bindings: unknown }): void; delete(renderObject: object): void }
/**
 * A thing taken away while its shader is still being built aside has nothing to clear up yet. three.js (r187)
 * asks for it all the same, which builds the whole shader on the spot, outside any picture: without the map of
 * movement, and kept for the next thing of its kind, which then could not be drawn (a brook, once in some twenty starts).
 */
const clearOnlyWhatIs = (renderer: THREE.WebGPURenderer): void => {
  const bindings = (renderer as unknown as { _bindings: Bindings })._bindings, clear = bindings.deleteForRender.bind(bindings);
  bindings.deleteForRender = (renderObject) => { if (renderObject._bindings) clear(renderObject); else bindings.delete(renderObject); };
};

/** See `localVars`: a meadow frame went from 51 ms to a fraction of it. */
const keepVarsLocal = (backend: Fallback): void => {
  if (!backend.gl) return;
  const create = backend.createProgram.bind(backend);
  backend.createProgram = (program) => {
    const { code } = program; // three.js files programs by their text: it must read the same afterwards
    program.code = localVars(code);
    create(program);
    program.code = code;
  };
};

interface Drawn { scene: object; object: object; material: { isShadowPassMaterial?: boolean } }
interface Pipelines {
  getForRender(renderObject: Drawn, promises?: Promise<unknown>[] | null): unknown;
  isReady(renderObject: Drawn): boolean;
}

/** Scenes in which a thing may be left out of a few frames while its shader is built. */
const patient = new WeakSet<object>();
/** What is being built right now. */
const building = new Set<Promise<unknown>>();
/** What has been in the picture. */
const seen = new WeakSet<object>();
const lost = new Set<object>();

/** Did something that was in the picture before have to be left out since the last call? (Shadows switched off give everything a new shader.) */
export const takeLost = (): object[] => { const all = [...lost]; lost.clear(); return all; };
/** Waited for long enough: until they are drawn again, these are not missed any more. */
export const forget = (things: object[]): void => things.forEach((o) => seen.delete(o));

/**
 * Drawing something new makes three.js build its shader on the spot: everything
 * waits, and what one frame asks for is built one after the other (32 s on a
 * computer that sees the game for the first time). In a patient scene it is
 * built aside, many at once (5 s), and the thing appears when it is ready.
 */
export const buildAside = (scene: object): void => { patient.add(scene); };

const letDrawingWait = (renderer: THREE.WebGPURenderer): void => {
  const pipelines = (renderer as unknown as { _pipelines: Pipelines })._pipelines;
  const get = pipelines.getForRender.bind(pipelines);
  pipelines.getForRender = (renderObject, promises = null) => {
    if (promises || !patient.has(renderObject.scene)) return get(renderObject, promises);
    const started: Promise<unknown>[] = [];
    const pipeline = get(renderObject, started);
    for (const p of started) {
      building.add(p);
      const done = () => building.delete(p);
      void p.then(done, done);
    }
    if (!renderObject.material.isShadowPassMaterial) {
      if (pipelines.isReady(renderObject)) seen.add(renderObject.object);
      else if (seen.has(renderObject.object)) lost.add(renderObject.object);
    }
    return pipeline;
  };
};

/** Resolves once nothing that was drawn is still being built. */
export const allBuilt = async (): Promise<void> => {
  while (building.size > 0) await Promise.all(building);
};

interface Adapter { limits: { maxSampledTexturesPerShaderStage: number } }
/** The ground reads sixteen maps, all that every chip must allow; nearly all allow more, if asked. Without, the light does not bounce (`bounceFits`). */
const roomForMaps = async (): Promise<Record<string, number>> => {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(o: object): Promise<Adapter | null> } }).gpu;
  const most = GPU_FORCE_WEBGL ? 0 : (await gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null))?.limits.maxSampledTexturesPerShaderStage ?? 0;
  return most >= 24 ? { maxSampledTexturesPerShaderStage: 24 } : {};
};

/** Everything the game needs from the renderer, in one lazily loaded module. */
export const createRenderer = async (canvas: HTMLCanvasElement, antialias = false): Promise<THREE.WebGPURenderer> => {
  const renderer = new THREE.WebGPURenderer({
    canvas, antialias, powerPreference: 'high-performance', forceWebGL: GPU_FORCE_WEBGL, requiredLimits: await roomForMaps(),
  });
  await renderer.init();
  keepWaitsShort(renderer.backend as unknown as Fallback);
  keepVarsLocal(renderer.backend as unknown as Fallback);
  letDrawingWait(renderer);
  clearOnlyWhatIs(renderer);
  uploadVolume(renderer, getNoiseTexture() as unknown as THREE.Data3DTexture);
  // Plain three.js materials get the same sun, sky shade and air as our own.
  const library = renderer.library as unknown as { materialNodes: Map<string, unknown> };
  library.materialNodes.set('MeshStandardMaterial', WorldMaterial);
  return renderer;
};

interface Backend {
  device?: { queue: { onSubmittedWorkDone(): Promise<void> } };
  gl?: WebGL2RenderingContext;
}

/** Wait until the graphics chip has finished everything sent so far (timing only). */
export const finished = async (renderer: THREE.WebGPURenderer): Promise<void> => {
  const { device, gl } = renderer.backend as unknown as Backend;
  if (device) await device.queue.onSubmittedWorkDone();
  else gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
};
