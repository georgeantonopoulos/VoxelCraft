import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { shaderMaterial } from '@core/render/materials';
import { playerState } from '@core/player/PlayerState';
import { useLogStore } from '@/state/LogStore';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { tellOnce } from './atHand';
import { SPOTS, sunFor, waysOf } from './sunLight';
import { stirAt } from './wind';

/**
 * The light a sun-catcher throws. Every crystal sends the sun on in a few directions,
 * each one a small rainbow where it lands; they wander as it turns in the wind.
 */

/** Seen from here (m), and seconds between two looks at whether the sun is on it. */
const NEAR = 18, LOOK = 0.3;
/** Only the nearest few throw light: each asks the physics for every one of its spots, every frame. */
const MOST = 3;
/** So close before it the sun has to fall (m). */
const ASIDE = 0.6;
const VERT = /* glsl */ `
  attribute vec3 aSpot; // across (-1..1), along, how bright
  varying vec3 vSpot;
  void main() { vSpot = aSpot; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;
const FRAG = /* glsl */ `
  varying vec3 vSpot;
  void main() {
    float t = vSpot.x * 0.5 + 0.5;
    float shape = (1.0 - smoothstep(0.15, 1.0, abs(vSpot.y))) * smoothstep(0.0, 0.22, t) * (1.0 - smoothstep(0.80, 1.0, t)) * (1.0 - smoothstep(0.7, 1.08, length(vSpot.xy * vec2(0.96, 0.8))));
    // Red at one end, violet at the other, as glass bends them.
    vec3 q = (vec3(t) - vec3(0.20, 0.47, 0.76)) / vec3(0.19, 0.17, 0.19);
    vec3 c = exp(-q * q);
    c.r += 0.35 * smoothstep(0.78, 1.0, t);
    float a = shape * vSpot.z;
    if (a < 0.003) discard;
    // It lights what is there, so the bark shows through it.
    gl_FragColor = vec4((c + 0.08) * a * 10.0, a);
  }
`;
let kept: THREE.Material | null = null;
const material = (): THREE.Material => kept ??= shaderMaterial({
  vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});

// The picture must not build upon what it shows of them: a mark that only an adding material can leave.
let marked: THREE.Material | null = null;
const mark = (): THREE.Material => marked ??= shaderMaterial({
  vertexShader: VERT, fragmentShader: FRAG.replace('(c + 0.08) * a * 10.0', 'c * 0.0'), transparent: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide, fleeting: 3,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
});

const quads = (): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry(), n = SPOTS.count, spot = new Float32Array(n * 12), index: number[] = [];
  for (let i = 0; i < n; i++) {
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y], k) => { spot[(i * 4 + k) * 3] = x; spot[(i * 4 + k) * 3 + 1] = y; });
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 12), 3));
  g.setAttribute('aSpot', new THREE.BufferAttribute(spot, 3));
  g.setIndex(index);
  return g;
};

/** How much sun is on it now, by thing (debug: window.__sunCatchers). */
const lit = new Map<string, { sun: number; spots: number; away: number }>();
if (typeof window !== 'undefined') (window as unknown as { __sunCatchers?: unknown }).__sunCatchers = lit;

const dir = new THREE.Vector3(), at = new THREE.Vector3(), n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

export const SunSpots: React.FC<{ id: string; from: THREE.Vector3 }> = ({ id, from }) => {
  const { world, rapier } = useRapier(), mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(quads, []), work = useRef({ wait: 0, free: false, on: 0, turn: 0, felt: new Float32Array(SPOTS.count * 4) });
  useEffect(() => () => { geometry.dispose(); lit.delete(id); }, [geometry, id]);
  useFrame(({ clock }, delta) => {
    const m = mesh.current, w = work.current, sun = sharedUniforms.uSunDir.value;
    if (!m) return;
    const away = Math.hypot(from.x - playerState.x, from.y - playerState.y, from.z - playerState.z);
    let nearer = 0;
    for (const [other, l] of lit) if (other !== id && (l.away < away || (l.away === away && other < id))) nearer++;
    if (away > NEAR || nearer >= MOST) { m.visible = false; w.on = 0; lit.set(id, { sun: 0, spots: 0, away }); return; }
    /** What stops light: anything that stands, but not the glass of a window, nor the thing itself. */
    const stops = (c: { parent: () => { userData?: unknown } | null }): boolean => {
      const d = c.parent()?.userData as { type?: string; id?: string } | undefined;
      if (!d || (d.type !== 'log' && d.type !== 'terrain' && d.type !== 'flora_tree' && d.type !== 'fallen_tree' && d.type !== 'standing_stone')) return false;
      return !(d.type === 'log' && d.id && useLogStore.getState().logs[d.id]?.kind === 'window');
    };
    const ray = (way: THREE.Vector3, reach: number) => world.castRayAndGetNormal(new rapier.Ray(from, way), reach, true, undefined, undefined, undefined, undefined, stops);
    if ((w.wait -= delta) <= 0) {
      w.wait = LOOK;
      // Its crystals hang lower than its middle. And under an eave or a beam it is enough that the sun falls
      // close before it: nobody should have to measure how far a roof stands out.
      const free = (x: number, y: number, z: number, way: { x: number; y: number; z: number }, reach: number) => !world.castRay(new rapier.Ray({ x, y, z }, way), reach, true, undefined, undefined, undefined, undefined, stops);
      const flat = Math.hypot(sun.x, sun.z) || 1, ox = sun.x / flat, oz = sun.z / flat, low = from.y - 0.15;
      w.free = sun.y > 0.03 && (free(from.x, low, from.z, sun, 60) || (free(from.x, low, from.z, { x: ox, y: 0, z: oz }, ASIDE) && free(from.x + ox * ASIDE, low, from.z + oz * ASIDE, sun, 60)));
      // Hills beyond what the physics holds.
      for (let s = 12; w.free && s < 90; s += 6) w.free = !terrainRuntime.isSolidAtWorld(from.x + sun.x * s, from.y + sun.y * s, from.z + sun.z * s);
    }
    const strong = w.free ? sunFor(sun.y, sharedUniforms.uOvercast.value) : 0;
    w.on += (strong - w.on) * Math.min(1, delta * 2.2);
    m.visible = w.on > 0.01;
    let landed = 0;
    if (m.visible) {
      const pos = geometry.attributes.position as THREE.BufferAttribute, spot = geometry.attributes.aSpot as THREE.BufferAttribute;
      const t = clock.elapsedTime, stir = stirAt(from.x, from.z);
      w.turn = (w.turn + 1) % 3;
      waysOf(sun, t, stir, (i, x, y, z, bright) => {
        const o = i * 4, felt = w.felt;
        dir.set(x, y, z);
        // They wander slowly: a third of them is asked for anew each frame.
        if (i % 3 === w.turn) {
          const hit = ray(dir, SPOTS.reach);
          felt[o] = hit?.timeOfImpact ?? 0;
          if (hit) { felt[o + 1] = hit.normal.x; felt[o + 2] = hit.normal.y; felt[o + 3] = hit.normal.z; }
        }
        const far = felt[o];
        const own = far > 0.3 ? w.on * bright * (1 - THREE.MathUtils.smoothstep(far, SPOTS.reach * 0.55, SPOTS.reach)) / (1 + far * 0.16) : 0;
        if (own > 0.01) landed++;
        if (far > 0) {
          n.set(felt[o + 1], felt[o + 2], felt[o + 3]);
          at.copy(from).addScaledVector(dir, far).addScaledVector(n, 0.02);
          // Drawn out along the way light was bent, and along the face it falls on slantwise.
          a.crossVectors(dir, up).cross(dir).normalize();
          a.addScaledVector(n, -a.dot(n));
          if (a.lengthSq() < 1e-4) a.set(1, 0, 0).addScaledVector(n, -n.x);
          a.normalize(); b.crossVectors(n, a);
          const own1 = 0.7 + 0.6 * ((i * 0.713) % 1), long = (0.07 + far * 0.036) * own1, wide = (0.03 + far * 0.013) * (1.6 - 0.6 * own1);
          a.multiplyScalar(long); b.multiplyScalar(wide);
          pos.setXYZ(o, at.x - a.x - b.x, at.y - a.y - b.y, at.z - a.z - b.z);
          pos.setXYZ(o + 1, at.x + a.x - b.x, at.y + a.y - b.y, at.z + a.z - b.z);
          pos.setXYZ(o + 2, at.x + a.x + b.x, at.y + a.y + b.y, at.z + a.z + b.z);
          pos.setXYZ(o + 3, at.x - a.x + b.x, at.y - a.y + b.y, at.z - a.z + b.z);
        }
        for (let k = 0; k < 4; k++) spot.setZ(o + k, own);
      });
      pos.needsUpdate = spot.needsUpdate = true;
      if (w.on > 0.5 && landed > 4) tellOnce('sun-spots', 'The sun is in the crystals: little rainbows all about');
    }
    lit.set(id, { sun: w.on, spots: landed, away });
  });
  return <mesh ref={mesh} geometry={geometry} material={material()} frustumCulled={false} visible={false} renderOrder={3}><mesh geometry={geometry} material={mark()} frustumCulled={false} renderOrder={3} /></mesh>;
};
/** For the warm-up. */
export const SpotsSample: React.FC = () => { const g = useMemo(quads, []); return <><mesh geometry={g} material={material()} frustumCulled={false} /><mesh geometry={g} material={mark()} frustumCulled={false} /></>; };
