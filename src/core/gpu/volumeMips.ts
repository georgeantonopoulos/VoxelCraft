import type * as THREE from 'three/webgpu';

/** Half-size copies of an RGBA volume, down to one voxel. */
const shrink = (data: Uint8Array, size: number): { data: Uint8Array; size: number }[] => {
  const levels: { data: Uint8Array; size: number }[] = [];
  for (let from = data, n = size; n > 1;) {
    const half = n >> 1, to = new Uint8Array(half * half * half * 4);
    for (let z = 0; z < half; z++) for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) for (let c = 0; c < 4; c++) {
      let sum = 0;
      for (let k = 0; k < 8; k++) sum += from[(((z * 2 + (k >> 2)) * n + y * 2 + ((k >> 1) & 1)) * n + x * 2 + (k & 1)) * 4 + c];
      to[((z * half + y) * half + x) * 4 + c] = Math.round(sum / 8);
    }
    levels.push({ data: to, size: half });
    from = to; n = half;
  }
  return levels;
};

interface Backend { isWebGPUBackend?: boolean; device: { queue: { writeTexture(to: object, data: Uint8Array, layout: object, size: number[]): void } }; get(t: THREE.Texture): { texture: unknown } }

/**
 * three.js cannot shrink a 3D texture on WebGPU (it treats it as a stack of
 * pictures), so distant noise would shimmer: give it its smaller copies by hand.
 */
export const uploadVolume = (renderer: THREE.WebGPURenderer, texture: THREE.Data3DTexture): void => {
  const backend = renderer.backend as unknown as Backend;
  if (!backend.isWebGPUBackend) return;
  const { data, width } = texture.image as unknown as { data: Uint8Array; width: number };
  const levels = shrink(data, width);
  texture.generateMipmaps = false;
  texture.mipmaps = [{ data, width, height: width }, ...levels.map((l) => ({ data: l.data, width: l.size, height: l.size }))] as never; // sets how many levels are made
  renderer.initTexture(texture);
  const { texture: made } = backend.get(texture);
  levels.forEach(({ data: d, size }, i) => backend.device.queue.writeTexture(
    { texture: made, mipLevel: i + 1 }, d, { bytesPerRow: size * 4, rowsPerImage: size }, [size, size, size],
  ));
};
