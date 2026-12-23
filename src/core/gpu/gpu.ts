/**
 * The game is drawn by three.js' WebGPURenderer: WebGPU where the browser has
 * it, the same shaders on WebGL 2 where it does not (`?gpu=webgl` forces that).
 * The renderer's code arrives in one lazily loaded module.
 */
export type GpuEngine = typeof import('./engine');

export const GPU_FORCE_WEBGL = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('gpu') === 'webgl';

let engine: GpuEngine | null = null;

/** Load the renderer. Call once, before anything mounts. */
export const loadGpuEngine = async (): Promise<void> => { engine = await import('./engine'); };

export const gpuEngine = (): GpuEngine => {
  if (!engine) throw new Error('loadGpuEngine() has not finished');
  return engine;
};
