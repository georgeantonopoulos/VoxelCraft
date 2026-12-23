import * as THREE from 'three/webgpu';
import { GPU_FORCE_WEBGL } from './gpu';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { uploadVolume } from './volumeMips';
import { WorldMaterial } from './litMaterial';
import { TextMaterial, type TextOptions } from './textMaterial';

export const createText = (options: TextOptions): TextMaterial => new TextMaterial(options);

export { createLit, setShadowText } from './litMaterial';
export { createSun, createAir } from './sunShadow';
export { beginMotion, sceneMaps } from './motion';

/** Turns a drawn sky into light for rough and smooth surfaces. */
export const createSkyLight = (renderer: unknown): THREE.PMREMGenerator => new THREE.PMREMGenerator(renderer as THREE.Renderer);

/** Everything the game needs from the new renderer, in one lazily loaded module. */
export const createRenderer = async (canvas: HTMLCanvasElement): Promise<THREE.WebGPURenderer> => {
  const renderer = new THREE.WebGPURenderer({
    canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: GPU_FORCE_WEBGL,
  });
  await renderer.init();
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
