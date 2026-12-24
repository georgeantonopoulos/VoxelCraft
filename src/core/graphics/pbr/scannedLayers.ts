/**
 * Ground layers that come from photo scans (public/textures/ground, built by
 * scripts/hyperreal/build_terrain_textures.py). Every other layer is
 * synthesised (textureSynth.ts).
 */
export const GROUND_TEXTURE_SIZE = 1024;

/** Channel -> width in metres that one tile of the scan covers. */
export const SCANNED_TILE_METERS: Readonly<Record<number, number>> = {
  0: 2.2, // forest litter
  1: 4.5, // bedrock
  2: 4.0, // stone
  3: 2.4, // dirt
  4: 2.2, // turf
  5: 1.1, // sand: no photo, but baked from textureSynth by scripts/hyperreal/bake-sand.mjs
  6: 3.0, // snow
  7: 2.4, // clay
  8: 2.0, // river pebbles
  9: 3.6, // mossy stone
  10: 2.8, // red sand
  11: 5.0, // terracotta strata
  13: 2.4, // jungle floor
  15: 4.0, // obsidian
};

export const isScanned = (layer: number): boolean => SCANNED_TILE_METERS[layer] !== undefined;

const pixels = async (url: string, size: number): Promise<Uint8ClampedArray> => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  // Flipped so that texture v runs up the picture, as its normal map expects.
  const bmp = await createImageBitmap(await res.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bmp, 0, 0, size, size);
  bmp.close();
  return ctx.getImageData(0, 0, size, size).data;
};

/** Packs one scan into the two array layouts (albedo + height, normal XY + roughness + AO). */
export async function loadScannedLayer(base: string, layer: number, size: number): Promise<{ a: Uint8Array; b: Uint8Array }> {
  const [color, surface, height] = await Promise.all(['color', 'surface', 'height'].map((k) => pixels(`${base}textures/ground/${layer}-${k}.webp`, size)));
  const a = new Uint8Array(size * size * 4);
  const b = new Uint8Array(size * size * 4);
  for (let i = 0; i < a.length; i += 4) {
    a[i] = color[i];
    a[i + 1] = color[i + 1];
    a[i + 2] = color[i + 2];
    a[i + 3] = height[i];
    b[i] = surface[i];
    b[i + 1] = surface[i + 1];
    b[i + 2] = surface[i + 2];
    b[i + 3] = height[i + 1];
  }
  return { a, b };
}
