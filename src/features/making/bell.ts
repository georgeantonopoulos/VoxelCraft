import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { World } from '@dimforge/rapier3d-compat';
import type { useRapier } from '@react-three/rapier';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { ItemType } from '@/types';
import { HOOK } from './makings';
import { setThingAhead } from './setting';
import { tellOnce } from './atHand';

/**
 * The copper bell: one sheet folded over and riveted down both sides, as cow
 * bells were made, with a lump of copper for a clapper. It is rung by hand; the
 * wind only rocks it. Who hears it: `wildlife/called.ts`.
 */

/** Its shoulders and its mouth over and below its middle, and half as wide and deep there (m). */
const TOP = 0.062, MOUTH = -0.088, WIDE = [0.036, 0.062] as const, DEEP = [0.016, 0.041] as const, SHEET = 0.0019;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A ring of the sheet: square with round corners, `thin` metres inside its outer face. */
const ring = (t: number, thin: number, around: number): THREE.Vector3[] => {
  const round = Math.min(1, t / 0.09), shut = Math.sqrt(1 - (1 - round) ** 2), lip = Math.max(0, (t - 0.9) / 0.1) ** 2 * 0.0035;
  const w = (WIDE[0] + (WIDE[1] - WIDE[0]) * t ** 0.9) * (0.72 + 0.28 * shut) + lip - thin, d = (DEEP[0] + (DEEP[1] - DEEP[0]) * t) * (0.45 + 0.55 * shut) + lip - thin;
  return Array.from({ length: around }, (_, i) => {
    const a = (i / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    // Beaten by hand: no side is quite flat.
    const dent = 1 + 0.018 * Math.sin(a * 3 + t * 7) * Math.sin(t * 9 + a);
    return v(Math.sign(c) * Math.abs(c) ** 0.56 * w * dent, TOP + (MOUTH - TOP) * t - thin * (1 - t) + 0.0022 * Math.sin(a * 2 + 0.7) * t, Math.sign(s) * Math.abs(s) ** 0.62 * d * dent);
  });
};

const finish = (place: number[], index: number[]): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};
/** A beaten strap along these points: half as wide as `w` across, half as thick as `h`. */
const strap = (points: THREE.Vector3[], w: number, h: number, across: THREE.Vector3): THREE.BufferGeometry => {
  const curve = new THREE.CatmullRomCurve3(points), rows = 26, n = 10, place: number[] = [], index: number[] = [], p = v(0, 0, 0), dir = v(0, 0, 0), up = v(0, 0, 0);
  for (let r = 0; r <= rows; r++) {
    curve.getPoint(r / rows, p); curve.getTangent(r / rows, dir); up.crossVectors(dir, across).normalize();
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, c = Math.cos(a) * w, s = Math.sin(a) * h; place.push(p.x + across.x * c + up.x * s, p.y + across.y * c + up.y * s, p.z + across.z * c + up.z * s); }
  }
  for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) { const a = r * n + i, b = r * n + (i + 1) % n; index.push(a, b, a + n, b, b + n, a + n); }
  return finish(place, index);
};

const body = (): THREE.BufferGeometry => {
  const rows = 34, around = 72, place: number[] = [], index: number[] = [], at = (r: number) => (r / rows) ** 1.5;
  // Down the outside, round the lip, up the inside.
  const rings = [...Array.from({ length: rows + 1 }, (_, r) => ring(at(r), 0, around)), ...Array.from({ length: rows + 1 }, (_, r) => ring(at(rows - r), SHEET, around))];
  for (const points of rings) for (const p of points) place.push(p.x, p.y, p.z);
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < around; i++) {
    const a = r * around + i, b = r * around + (i + 1) % around;
    index.push(a, b, a + around, b, b + around, a + around);
  }
  // Closed at the top, outside and in.
  for (const [r, over] of [[0, true], [rings.length - 1, false]] as const) {
    const mid = place.length / 3, first = r * around;
    place.push(0, TOP + (over ? 0.0008 : -SHEET), 0);
    for (let i = 0; i < around; i++) { const a = first + i, b = first + (i + 1) % around; index.push(...(over ? [a, mid, b] : [a, b, mid])); }
  }
  return finish(place, index);
};

const once = <T,>(make: () => T): (() => T) => { let made: T | null = null; return () => (made ??= make()); };
/** The sheet with its folded seams and rivets, as it comes off the stone. */
export const sheetGeometry = once(() => {
  const parts = [body()], Z = v(0, 0, 1);
  for (const s of [-1, 1]) {
    // One edge laps over the other down each narrow side.
    const side = (t: number) => { const p = ring(t, 0, 72)[s > 0 ? 0 : 36]; return v(p.x + s * 0.0006, p.y, 0.004 * s); };
    parts.push(strap([0.1, 0.4, 0.7, 0.985].map(side), 0.0085, 0.0013, Z));
    for (const t of [0.24, 0.5, 0.78]) {
      const p = side(t), head = new THREE.SphereGeometry(0.0036, 12, 8).scale(0.55, 1, 1).translate(p.x + s * 0.0012, p.y, p.z);
      head.deleteAttribute('uv');
      parts.push(head);
    }
  }
  return mergeGeometries(parts)!;
});
/** With the loop through its shoulders, and the hook of thick wire it hangs by. */
export const bellGeometry = once(() => {
  const parts = [sheetGeometry()], over = TOP + 0.027, X = v(1, 0, 0), Z = v(0, 0, 1);
  parts.push(strap([v(-0.021, TOP - 0.006, 0), v(-0.021, TOP + 0.012, 0), v(-0.012, over, 0), v(0.012, over, 0), v(0.021, TOP + 0.012, 0), v(0.021, TOP - 0.006, 0)], 0.0065, 0.0019, Z));
  parts.push(strap([v(0, over - 0.004, 0.0105), v(0, over - 0.009, 0.001), v(0, over - 0.002, -0.0085), v(0, over + 0.012, -0.007), v(0, over + 0.032, 0), v(0, HOOK - 0.02, 0.0015), v(0, HOOK - 0.004, 0.008), v(0, HOOK + 0.006, 0), v(0, HOOK - 0.003, -0.009)], 0.0023, 0.0023, X));
  return mergeGeometries(parts)!;
});
/** How far under the bell's hook the clapper swings from (m). */
export const CLAPPER = HOOK - TOP + 0.012;
export const clapperGeometry = once(() => {
  const wire = strap([v(0, 0, 0), v(0.0006, -0.05, 0), v(0, -0.115, 0)], 0.0017, 0.0017, v(1, 0, 0));
  const lump = new THREE.SphereGeometry(0.0125, 20, 14).scale(1, 1.25, 1).translate(0, -0.128, 0);
  lump.deleteAttribute('uv');
  return mergeGeometries([wire, lump])!;
});
export const bellMaterial = once(() => litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms(13) }));

// --- Ringing -----------------------------------------------------------------

/** Seconds from one side to the other and back, how fast it comes to rest, and how far it is thrown (radians). */
export const SWING = { period: 0.92, rest: 1.5, far: 0.62 } as const;
/** How far it hangs from straight, so many seconds after a pull. */
export const swingAt = (since: number): number => (since < 0 || since > 9 ? 0 : SWING.far * Math.sin((since / SWING.period) * Math.PI * 2) * Math.exp(-since / SWING.rest));

/** When each bell was last rung (page time, ms). */
const rung = new Map<string, number>();
/** The one that is carried. */
export const HAND = 'hand';
export const sinceRung = (id: string): number => (performance.now() - (rung.get(id) ?? -1e9)) / 1000;
export const ringBell = (id: string, at: { x: number; y: number; z: number }): void => {
  if (sinceRung(id) < 0.35) return;
  if (rung.size > 60) rung.clear();
  rung.set(id, performance.now());
  window.dispatchEvent(new CustomEvent('vc-audio-bell', { detail: { x: at.x, y: at.y, z: at.z, loudness: id === HAND ? 0.8 : 1 } }));
  tellOnce('bell-rung', 'It carries far. Wolves keep away from it, and a rootling may come to see who calls');
};

type Rapier = ReturnType<typeof useRapier>['rapier'];
const HIDES = new Set(['terrain', 'log', 'flora_tree']);
/** The bell looked straight at, with nothing before it. */
export const bellAhead = (world: World, rapier: Rapier, eye: THREE.Vector3, look: THREE.Vector3): { id: string; position: THREE.Vector3 } | null => {
  const set = setThingAhead(eye, look, 3.6);
  if (!set || set.thing.type !== ItemType.BELL || set.off > 0.15) return null;
  const wall = world.castRay(new rapier.Ray(eye, look), Math.max(0.01, set.t - 0.2), true, undefined, undefined, undefined, undefined,
    (c) => HIDES.has((c.parent()?.userData as { type?: string } | undefined)?.type ?? ''));
  return wall ? null : set.thing;
};
