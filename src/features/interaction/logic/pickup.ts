import * as THREE from 'three';
import { ITEM_DIMENSIONS } from '@core/items/ItemGeometry';
import { CustomTool, ItemType } from '@/types';
import { isMade, MADE } from '@features/making/makings';

/**
 * Taking something up, without showing an arm: the thing starts exactly as it
 * lay, comes loose, is drawn in along a path that depends on its weight, and
 * ends in the hold (empty hand) or below the edge of the view (the pack).
 * Pure parts here; ItemPickupFlight moves it, FirstPersonTools holds it.
 */

/** Where and how a thing lies in the world. */
export interface Lying { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }

/** What the hand and the body share with a thing on its way (written per frame, read per frame: no React state). */
export const hand: {
  /** The flight that will end in the hold; until it lands the held item stays unseen. */
  incoming: string | null;
  /** The hold of the item shown, in the camera's space. */
  hold: THREE.Matrix4;
  /** A weight just taken in (0..1): the hand gives, once. */
  give: number;
  /** How far the body bends for something low (0..1), once. */
  stoop: number;
  /** A foot came down (0..1, how hard), once: a load in the arms sinks with it. */
  footfall: number;
  /** Food is held out to an animal: how far (0..1), and whether low down, to a small one. */
  offer: number; offerLow: boolean;
  /** The item seen in the right hand, and where it is in the world. */
  at: { shows: ItemType | null; x: number; y: number; z: number };
} = { incoming: null, hold: new THREE.Matrix4(), give: 0, stoop: 0, footfall: 0, offer: 0, offerLow: false, at: { shows: null, x: 0, y: 0, z: 0 } };

/** 0 (a leaf) .. 1 (as much as one hand takes). */
export const weightOf = (item: ItemType | CustomTool): number => {
  if (typeof item === 'object') return 0.7;
  if (isMade(item)) return MADE[item].weight;
  switch (item) {
    case ItemType.STONE: return 1;
    case ItemType.PICKAXE: case ItemType.AXE: return 0.7;
    case ItemType.TORCH: case ItemType.STICK: return 0.35;
    case ItemType.SHARD: return 0.2;
    default: return 0.1;
  }
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const fract = (v: number) => v - Math.floor(v);
const chance = (seed: number, k: number) => fract(Math.sin(seed * k + k) * 43758.5453);
/** `turnY` of the item shaders: they turn the other way round from three. */
const turned = (seed: number) => new THREE.Quaternion().setFromAxisAngle(Y, -fract(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) * 6.28318);

/** The seed every single (not instanced) stick is drawn with. */
export const STICK_SEED = 123.45;

/** `groundFrame` of the item shaders. */
export const groundFrame = (normal: THREE.Vector3): THREE.Quaternion => {
  const up = normal.clone().normalize();
  const helper = Math.abs(up.y) > 0.999 ? new THREE.Vector3(0, 0, 1) : Y;
  const tangent = new THREE.Vector3().crossVectors(helper, up).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(tangent, up, new THREE.Vector3().crossVectors(tangent, up)));
};

/** How the ground items' shader laid this stick or stone, so that the real one can take its place unseen. */
export const lyingOnGround = (item: ItemType.STICK | ItemType.STONE, at: THREE.Vector3, normal: THREE.Vector3, seed: number): Lying => {
  const frame = groundFrame(normal), turn = turned(seed);
  if (item === ItemType.STICK) {
    const length = 0.8 + fract(seed * 43.1) * 0.4, radius = 0.035 + fract(seed * 31.7) * 0.02;
    const thick = radius / ITEM_DIMENSIONS.stick.radiusTop;
    return {
      position: at.clone().add(new THREE.Vector3(0, radius * 0.7, 0).applyQuaternion(frame)),
      quaternion: frame.multiply(turn).multiply(new THREE.Quaternion().setFromAxisAngle(X, Math.PI / 2)).multiply(turned(STICK_SEED).invert()),
      scale: new THREE.Vector3(thick, length / ITEM_DIMENSIONS.stick.height, thick),
    };
  }
  const broad = chance(seed, 5.31), size = 0.7 + chance(seed, 3.17) * 0.6;
  return {
    position: at.clone(),
    quaternion: frame.multiply(turn),
    scale: new THREE.Vector3(0.85 + broad * 0.35, 0.8 + chance(seed, 7.73) * 0.4, 0.85 + (1 - broad) * 0.35).multiplyScalar(size),
  };
};

/** Seconds: working it loose, then drawing it in. */
export const LOOSEN = 0.09;
export const drawTime = (weight: number): number => 0.3 + 0.17 * weight;

/** 0..1 along the way: heavy things are slow to start, everything arrives softly. */
export const along = (u: number, weight: number): number => {
  const x = THREE.MathUtils.clamp(u, 0, 1), p = 1.25 + weight * 0.75;
  const a = Math.pow(x, p);
  return a / (a + Math.pow(1 - x, p + 0.35));
};

/** Metres above (light) or below (heavy) the straight line, at `e` of the way. */
export const sag = (e: number, weight: number): number => 4 * e * (1 - e) * (0.07 - 0.17 * weight);
