import { synthesizeLayer, packLayer } from './textureSynth';
import { isScanned, loadScannedLayer } from './scannedLayers';

/**
 * Prepares terrain PBR layers off the main thread: photo scans are fetched and
 * packed, the rest are synthesised.
 * In:  { layers, size, base } (base: absolute URL of the app's public files)
 * Out: { type: 'LAYER', layer, a, b, scanned } per layer (buffers transferred), then { type: 'DONE' }.
 */
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ layers: number[]; size: number; base: string }>) => void) | null;
  postMessage: (msg: unknown, transfer?: Transferable[]) => void;
};

ctx.onmessage = async (e) => {
  const { layers, size, base } = e.data;
  for (const layer of layers) {
    let packed: { a: Uint8Array; b: Uint8Array } | null = null;
    let scanned = false;
    if (isScanned(layer)) {
      try {
        packed = await loadScannedLayer(base, layer, size);
        scanned = true;
      } catch {
        packed = null; // offline or missing file: the synthesised layer stands in
      }
    }
    packed ??= packLayer(synthesizeLayer(layer, size));
    ctx.postMessage({ type: 'LAYER', layer, a: packed.a, b: packed.b, scanned }, [packed.a.buffer, packed.b.buffer]);
  }
  ctx.postMessage({ type: 'DONE' });
};
