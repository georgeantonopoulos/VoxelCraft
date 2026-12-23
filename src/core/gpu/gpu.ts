/**
 * Which renderer draws the game. `?gpu` asks for the new one (three.js
 * WebGPURenderer, shaders in TSL), `?gpu=webgl` for the same shaders on its
 * WebGL 2 fallback. Without it the old WebGLRenderer draws.
 *
 * The new renderer's code is loaded only when asked for. Material factories
 * read `gpuEngine()`: null means the old renderer.
 */
export type GpuEngine = typeof import('./engine');

const asked = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('gpu');
export const GPU_ASKED = asked !== null;
export const GPU_FORCE_WEBGL = asked === 'webgl';

let engine: GpuEngine | null = null;

/** Load the new renderer. Call once, before anything mounts. */
export const loadGpuEngine = async (): Promise<void> => {
  if (GPU_ASKED) engine = await import('./engine');
};

export const gpuEngine = (): GpuEngine | null => engine;
