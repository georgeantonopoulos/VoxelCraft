import { uStands } from '@features/terrain/logic/standing';
import * as THREE from 'three';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from './SharedUniforms';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { uWinter } from '@features/terrain/logic/winterMap';

/**
 * Photo-scanned surfaces of everything made or carried (scripts/hyperreal/
 * build_prop_textures.py, build_bark_textures.py), and the values the item
 * shaders (GroundItemShaders.ts) read them with. A look is declared once here;
 * held, thrown, lying and built things all ask for the same one.
 */

const loaded = new Map<string, THREE.Texture>();

/** public/textures/<path>-color.webp (sRGB) or -surface.webp (normal x, normal y, roughness). */
export const scanTexture = (path: string, kind: 'color' | 'surface', wrap: THREE.Wrapping = THREE.RepeatWrapping): THREE.Texture => {
  const key = `${path}-${kind}`;
  let tex = loaded.get(key);
  if (!tex) {
    tex = typeof document === 'undefined'
      ? new THREE.Texture()
      : new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${key}.webp`);
    tex.wrapS = tex.wrapT = wrap;
    tex.anisotropy = 8;
    if (kind === 'color') tex.colorSpace = THREE.SRGBColorSpace;
    loaded.set(key, tex);
  }
  return tex;
};

/** Mean brightness the prop scans were brought to (linear), so that a tint lands on the colour asked for. */
const SCAN_MEAN = 0.25;

/** The picture is exposed for grass and leaves: paints given as seen in the shade are this much too bright in the sun. */
export const IN_SUN = 0.5;

interface Skin { path: string; /** metres the picture covers: across the grain, along it */ size: [number, number]; mean: [number, number, number]; wrap?: THREE.Wrapping; relief: number }
const prop = (name: string, size: [number, number], relief: number, wrap?: THREE.Wrapping): Skin => ({ path: `props/${name}`, size, relief, wrap, mean: [SCAN_MEAN, SCAN_MEAN, SCAN_MEAN] });
const bark = (name: string, mean: [number, number, number]): Skin => ({ path: `bark/${name}`, size: [0.9, 0.9], relief: 1.25, mean });

const SKINS = {
  timber: prop('timber', [0.128, 1.89], 1, THREE.MirroredRepeatWrapping),
  stone: prop('stone', [0.7, 0.7], 1.1),
  flint: prop('flint', [0.35, 0.35], 0.35),
  // Means as in build_bark_textures.py.
  oak: bark('oak', [0.115, 0.098, 0.076]),
  pine: bark('pine', [0.120, 0.082, 0.058]),
  jungle: bark('jungle', [0.092, 0.068, 0.050]),
  acacia: bark('acacia', [0.145, 0.120, 0.090]),
  gum: bark('gum', [0.330, 0.270, 0.200]), // drawn by make-gum.mjs
  palm: bark('palm', [0.165, 0.135, 0.100]),
} satisfies Record<string, Skin>;
export type SkinName = keyof typeof SKINS;
export type WoodSkin = Exclude<SkinName, 'stone' | 'flint'>;

type Uniforms = Record<string, THREE.IUniform>;

const skinUniforms = (name: SkinName, color: string | null, zoom: number, shade = 1): Uniforms => {
  const s: Skin = SKINS[name];
  const c = color ? new THREE.Color(color) : null;
  return {
    uScanColor: { value: scanTexture(s.path, 'color', s.wrap) },
    uScanSurface: { value: scanTexture(s.path, 'surface', s.wrap) },
    uScanSize: { value: new THREE.Vector2(s.size[0] * zoom, s.size[1] * zoom) },
    uRelief: { value: s.relief },
    uTint: { value: c ? new THREE.Vector3(c.r / s.mean[0], c.g / s.mean[1], c.b / s.mean[2]).multiplyScalar(shade * IN_SUN) : new THREE.Vector3(shade, shade, shade) },
    uNoiseTexture: { value: getNoiseTexture() },
    uRain: sharedUniforms.uRain,
  };
};

export interface WoodLook {
  skin: WoodSkin;
  /** The colour it comes out as; the scan's own when left out. */
  color?: string | null;
  /** Brightness on top of the colour. */
  shade?: number;
  seed?: number;
  /** Round pieces are turned about their length by their seed; boards must stay square. */
  spin?: boolean;
  instanced?: boolean;
  /** Shrinks the picture (a twig's bark is finer than a trunk's). */
  zoom?: number;
  /** 1: a handle, dark and smooth where hands have held it. */
  worn?: number;
  /** 1: timber somebody built with: each piece of its own tone, cracked along the grain as it dried, dark underneath. */
  aged?: number;
  /** Where the heart of the tree lies from the middle of the end face (metres): 0 for round wood, off to a side for boards. */
  pith?: [number, number];
  /** Burnt from here to there along its length (metres on it), and how much of the char still glows. */
  burnt?: [number, number, number];
}

/** For STICK_SHADER. */
export const woodUniforms = ({ skin, color = null, shade = 1, seed = 0, spin = false, instanced = false, zoom = 1, worn = 0, aged = 0, pith = [0, 0], burnt = [90, 91, 0] }: WoodLook): Uniforms => ({
  ...skinUniforms(skin, color, zoom, shade),
  uInstancing: { value: instanced },
  uSeed: { value: seed },
  uSpin: { value: spin ? 1 : 0 },
  uWorn: { value: worn },
  uAged: { value: aged },
  uPith: { value: new THREE.Vector2(...pith) },
  uBurnt: { value: new THREE.Vector3(...burnt) },
  uTime: sharedUniforms.uTime,
});

export interface StoneLook { color: string; seed?: number; instanced?: boolean; zoom?: number; /** 0..1: how much moss may sit on its top. */ moss?: number; /** 1: rests in the ground, soil on its foot. */ earthed?: number; /** Its own size, proportions and turn, from the seed. */ vary?: boolean }

/** For ROCK_SHADER. */
export const stoneUniforms = ({ color, seed = 0, instanced = false, zoom = 1, moss = 0, earthed = 0, vary = false }: StoneLook): Uniforms => ({
  ...skinUniforms('stone', color, zoom),
  uInstancing: { value: instanced },
  uSeed: { value: seed },
  uMoss: { value: moss },
  uEarthed: { value: earthed },
  uWinter,
  uStands,
  uGround: { value: groundAtlas.texture },
  uVary: { value: vary ? 1 : 0 },
});

/** For SHARD_SHADER. */
export const flintUniforms = (color: string, seed: number): Uniforms => ({ ...skinUniforms('flint', color, 1), uSeed: { value: seed } });

/** Two metals: what lies in the dents, the open face, the ground edge. Bronze is golden as long as it is new. */
const METALS = {
  copper: [[0.34, 0.125, 0.06], [0.86, 0.36, 0.19], [1.0, 0.52, 0.31]],
  bronze: [[0.17, 0.085, 0.026], [0.60, 0.335, 0.095], [0.92, 0.60, 0.23]],
} as const;
/** For COPPER_SHADER. */
export const copperUniforms = (zoom = 1, ground = 1e3, metal: keyof typeof METALS = 'copper'): Uniforms => ({
  ...Object.fromEntries((['uDeep', 'uFace', 'uKeen'] as const).map((k, i) => [k, { value: new THREE.Vector3(...METALS[metal][i]) }])),
  uNoiseTexture: { value: getNoiseTexture() }, uHot: { value: 0 }, uZoom: { value: zoom }, uGround: { value: ground } });

/** For CORD_SHADER: `twists` turns of its strands over the whole length. */
export const cordUniforms = (color: string, twists: number): Uniforms => ({
  uTint: { value: new THREE.Color(color).multiplyScalar(IN_SUN * 1.4) },
  uTwists: { value: twists },
  uNoiseTexture: { value: getNoiseTexture() },
  uRain: sharedUniforms.uRain,
});

let rings: THREE.CanvasTexture | null = null;
/** A trunk sawn across, bark to heart, filling the picture's circle: what stumps, felled trunks and logs show at the cut. */
export const endGrainTexture = (): THREE.CanvasTexture => {
  if (rings) return rings;
  const n = 1024, canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d')!, image = g.createImageData(n, n), px = image.data;
  const frac = (v: number) => v - Math.floor(v);
  const rnd = (i: number, k: number) => frac(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);
  /** Smooth noise around the trunk (it closes on itself) and out from the heart. */
  const wave = (a: number, r: number, turns: number, k: number) => {
    const x = (a / (Math.PI * 2) + 0.5) * turns, i = Math.floor(x), f = x - i, j = Math.floor(r), h = r - j;
    const u = f * f * (3 - 2 * f), v = h * h * (3 - 2 * h), at = (p: number, q: number) => rnd(((p % turns) + turns) % turns, k + q * 7.3);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  };
  // Years: wide ones in youth, narrow ones later, some lean.
  const years: number[] = [0];
  while (years[years.length - 1] < 1.1) { const i = years.length; years.push(years[i - 1] + (0.030 - 0.019 * Math.min(1, years[i - 1] * 1.4)) * (0.55 + rnd(i, 5) * 0.9)); }
  const cracks = Array.from({ length: 13 }, (_, i) => ({ a: -Math.PI + (i + rnd(i, 9) * 0.9) * (Math.PI * 2 / 13), from: rnd(i, 11) * 0.6, wide: (i % 5 === 0 ? 0.012 : 0.003) + rnd(i, 12) * 0.004 }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const X = (x / n) * 2 - 1.04, Y = (y / n) * 2 - 0.97, a = Math.atan2(Y, X), flat = Math.hypot((x / n) * 2 - 1, (y / n) * 2 - 1);
    const r = Math.hypot(X, Y) * (1 + (wave(a, 1, 6, 1) - 0.5) * 0.10 + (wave(a, flat * 9, 34, 2) - 0.5) * 0.018);
    let i = 1; while (years[i] < r) i++;
    const t = (r - years[i - 1]) / (years[i] - years[i - 1]);
    const late = Math.pow(t, 3) * (1 - Math.max(0, t - 0.93) / 0.07 * 0.8) * (0.55 + rnd(i, 21) * 0.45);
    const fibre = wave(a, flat * 60, 420, 3), saw = Math.sin((X * 0.86 + Y * 0.5) * 210 + wave(a, flat * 4, 12, 4) * 5);
    const heart = 1 - Math.min(1, Math.max(0, (r - 0.52) / 0.1));
    let v = (1 - late * 0.55) * (0.86 + fibre * 0.22) * (1 + saw * 0.025) * (1 - heart * 0.20) * (0.9 + wave(a, flat * 3, 9, 6) * 0.2);
    for (const c of cracks) {
      const d = Math.abs(Math.atan2(Math.sin(a - c.a - (wave(c.a, flat * 14, 5, 8) - 0.5) * 0.10), Math.cos(a - c.a - (wave(c.a, flat * 14, 5, 8) - 0.5) * 0.10))) * flat;
      const open = c.wide * Math.max(0, flat - c.from);
      if (d < open * 2) v *= 0.25 + 0.75 * Math.min(1, d / (open * 2 + 1e-6));
    }
    const rim = Math.min(1, Math.max(0, (flat - 0.93) / 0.03)), o = (y * n + x) * 4;
    const mix = (wood: number, bark: number) => wood * v * (1 - rim) + bark * (0.6 + fibre * 0.7) * rim;
    px[o] = mix(163 - heart * 8, 52); px[o + 1] = mix(135 - heart * 14, 43); px[o + 2] = mix(102 - heart * 18, 34); px[o + 3] = 255;
  }
  g.putImageData(image, 0, 0);
  rings = new THREE.CanvasTexture(canvas);
  rings.colorSpace = THREE.SRGBColorSpace;
  rings.anisotropy = 8;
  return rings;
};
let cutWood: THREE.MeshStandardMaterial | null = null;
/** The one material of every trunk sawn across. */
export const getCutWoodMaterial = (): THREE.MeshStandardMaterial => (cutWood ??= new THREE.MeshStandardMaterial({ map: endGrainTexture(), color: new THREE.Color().setScalar(IN_SUN), roughness: 0.92, metalness: 0 }));

/** What the weather makes of a cut end in a wall: fresh, honey, brown, grey. */
const END_TONES = ['#e6dccb', '#c9ab83', '#9c8263', '#a39a8c'];
const ends: THREE.MeshStandardMaterial[] = [];
/** The cut end of a log somebody built with; few materials, shared by all of them. */
export const getLogEndMaterial = (seed: number): THREE.MeshStandardMaterial => {
  const i = Math.floor(Math.abs(seed * 7.7)) % END_TONES.length;
  return (ends[i] ??= new THREE.MeshStandardMaterial({ map: endGrainTexture(), color: new THREE.Color(END_TONES[i]).multiplyScalar(IN_SUN), roughness: 0.94, metalness: 0 }));
};
