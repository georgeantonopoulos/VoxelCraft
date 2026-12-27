import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WATER_LEVEL } from '@/constants';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { litMaterial } from '@core/render/materials';
import { groundUnder } from '@features/flora/flowers/meadowFlowers';
import { bedOfBrook, depthAt, speedAt } from '../logic/brookBed';
import { brooks, STRIDE, type Brook } from '../logic/brooks';
import { groundAtlas } from '../logic/groundAtlas';
import { levelOn } from '../logic/ledges';
import { RiverCurrent } from '../logic/waterFlow';
import { woodShade } from '../logic/woodShade';

/**
 * Leaves that fell in the water: they ride down brooks and rivers at the speed of
 * the water, go round the stones or hang on one for a while, and turn slowly in the pools.
 */
const MANY = 44, FAR = 24;

interface Leaf {
  /** Carried by this brook, or by a river. */
  brook: Brook | null;
  along: number; across: number;
  x: number; y: number; z: number; turn: number; spin: number;
  /** Seconds it still hangs on a stone; how long it has been there (it comes and goes softly). */
  held: number; age: number; own: number;
  px: number; py: number; pz: number; was: number;
}

const VERTEX = /* glsl */ `
  attribute vec4 aNow;    // where it lies, how it is turned
  attribute vec4 aWas;    // the same a frame ago
  attribute vec2 aKind;   // size, its own number
  varying vec3 vLeaf;
  varying vec2 vOn;
  vec3 laid(vec4 at) {
    float c = cos(at.w), s = sin(at.w), a = position.x, b = position.y - 0.5, own = aKind.y;
    // A little boat: its sides curl up out of the water.
    float curl = mix(0.15, 0.75, fract(own * 7.7)) * a * a + mix(0.0, 0.5, fract(own * 3.1)) * max(b, 0.0) * b;
    return at.xyz + vec3(c * a - s * b, curl, s * a + c * b) * aKind.x + vec3(0.0, 0.006, 0.0);
  }
  void main() {
    float own = fract(aKind.y * 13.7);
    vOn = position.xy;
    vLeaf = mix(mix(vec3(0.62, 0.42, 0.035), vec3(0.40, 0.35, 0.06), step(0.45, own)), vec3(0.24, 0.115, 0.045), step(0.72, own)) * mix(0.8, 1.15, fract(aKind.y * 5.3));
    csm_Position = aKind.x > 0.001 ? laid(aNow) : vec3(0.0, -9999.0, 0.0);
    csm_PositionLast = aKind.x > 0.001 ? laid(aWas) : csm_Position;
    csm_Normal = normalize(vec3(-position.x * 0.5 * cos(aNow.w), 1.0, -position.x * 0.5 * sin(aNow.w)));
  }
`;
const FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  varying vec3 vLeaf;
  varying vec2 vOn;
  void main() {
    float rib = 1.0 - smoothstep(0.015, 0.04, abs(vOn.x)), vein = abs(fract((vOn.y - abs(vOn.x) * 0.8) * 6.0) - 0.5) * 2.0;
    csm_DiffuseColor = vec4(vLeaf * (0.86 + 0.16 * vein + 0.25 * rib), 1.0);
    csm_Roughness = 0.5;
    csm_Metalness = 0.0;
  }
`;
/** Rows along a leaf: place, half width; three broad lobes. */
const OUTLINE = [[0, 0.02], [0.12, 0.3], [0.26, 0.5], [0.4, 0.3], [0.56, 0.44], [0.72, 0.24], [0.88, 0.16], [1, 0.02]];

export const DriftingLeaves: React.FC = () => {
  const { geometry, mesh, now, was, kind, leaves, river, pull } = useMemo(() => {
    const geometry = new THREE.InstancedBufferGeometry(), pos: number[] = [], index: number[] = [];
    OUTLINE.forEach(([v, half], row) => {
      for (const s of [-1, 0, 1]) pos.push(s * half, v, 0);
      if (row) for (const s of [0, 1]) { const a = (row - 1) * 3 + s; index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    });
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setIndex(index);
    const make = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(MANY * size), size), now = make(4), was = make(4), kind = make(2);
    geometry.setAttribute('aNow', now); geometry.setAttribute('aWas', was); geometry.setAttribute('aKind', kind);
    geometry.instanceCount = MANY;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const mesh = new THREE.Mesh(geometry, litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, uniforms: {} }));
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.renderOrder = DRAW_ORDER.water + 1; mesh.userData.cost = 'drifting leaves';
    return { geometry, mesh, now, was, kind, leaves: Array.from({ length: MANY }, (): Leaf | null => null), river: new RiverCurrent(), pull: { vx: 0, vz: 0 } };
  }, []);
  useEffect(() => () => { geometry.dispose(); (mesh.material as THREE.Material).dispose(); }, [geometry, mesh]);

  useFrame(({ camera }, delta) => {
    const { x: ex, z: ez } = camera.position, dt = Math.min(delta, 0.1);
    /** Where a leaf on a brook is now; false when the ground there is not known. */
    const settle = (l: Leaf): boolean => {
      if (!l.brook) { l.y = WATER_LEVEL; return true; }
      const p = l.brook.points, i = Math.floor(l.along), t = l.along - i, o = i * STRIDE;
      if (i < 1 || o + STRIDE * 2 > p.length) return false;
      const dx = p[o + 3] - p[o], dz = p[o + 4] - p[o + 1], long = Math.hypot(dx, dz) || 1;
      const mx = p[o] + dx * t, mz = p[o + 1] + dz * t, g = groundUnder(groundAtlas, mx, mz);
      if (!g) return false;
      l.x = mx - (dz / long) * l.across; l.z = mz + (dx / long) * l.across;
      const bed = bedOfBrook(l.brook);
      l.y = levelOn(bed.ledges, l.along) ?? g.y + depthAt(p[o + 2], bed.calm[i]);
      return true;
    };
    const fall = (): Leaf | null => {
      const a = Math.random() * Math.PI * 2, r = FAR * Math.sqrt(Math.random()), x = ex + Math.cos(a) * r, z = ez + Math.sin(a) * r;
      const run = brooks.all.length ? brooks.near(x, z, 3) : null, own = Math.random();
      // Under trees, and now and then one that came from further up.
      if (own > 0.12 + woodShade.at(run?.x ?? x, run?.z ?? z) * 2) return null;
      const l: Leaf = { brook: run?.brook ?? null, along: (run?.i ?? 0) + Math.random(), across: 0, x, y: 0, z, turn: own * 40, spin: (Math.random() - 0.5) * 1.2, held: 0, age: 0, own: Math.random(), px: 0, py: 0, pz: 0, was: 0 };
      if (run) l.across = (Math.random() * 2 - 1) * run.brook.points[run.i * STRIDE + 2] * 0.7;
      else {
        const g = groundUnder(groundAtlas, x, z);
        if (!g || g.y > WATER_LEVEL - 0.12) return null;
        river.at(x, z, pull);
        if (Math.hypot(pull.vx, pull.vz) < 0.12) return null;
      }
      if (!settle(l)) return null;
      Object.assign(l, { px: l.x, py: l.y, pz: l.z, was: l.turn });
      return l;
    };
    const drift = (l: Leaf): boolean => {
      l.age += dt;
      Object.assign(l, { px: l.x, py: l.y, pz: l.z, was: l.turn });
      if ((l.held -= dt) > 0) { l.turn += Math.sin(l.age * 3 + l.own * 9) * 0.12 * dt; return true; }
      if (l.brook) {
        const bed = bedOfBrook(l.brook), i = Math.floor(l.along), half = l.brook.points[i * STRIDE + 2], pace = speedAt(bed.steep[i], bed.calm[i]) * (1 - 0.5 * Math.min(1, Math.abs(l.across) / half) ** 2);
        let aside = Math.sin(l.age * 0.7 + l.own * 20) * 0.05, slow = 1;
        for (const s of bed.stones) {
          const ahead = s.along - l.along, off = l.across - s.across;
          if (s.proud < 0.3 || ahead < -s.r || ahead > s.r * 3 || Math.abs(off) > s.r * 1.4) continue;
          // Round it, and slower before it; now and then it stays there a while.
          aside += (off < 0 ? -1 : 1) * pace * 0.9 * (1 - Math.abs(off) / (s.r * 1.4)); slow = Math.min(slow, 0.45);
          if (ahead > 0 && ahead < s.r * 1.25 && Math.abs(off) < s.r * 0.5 && l.held < -2) { if ((l.own * 97 + s.own * 31) % 1 < 0.6) { l.held = 2 + s.own * 9; return true; } l.held = -1.9; }
        }
        if (Math.abs(l.across) > half * 0.75) aside -= Math.sign(l.across) * 0.25;
        l.along += pace * slow * dt; l.across += aside * dt; l.turn += l.spin * (0.3 + pace) * dt;
      } else {
        river.at(l.x, l.z, pull);
        const g = groundUnder(groundAtlas, l.x, l.z);
        if (!g || g.y > WATER_LEVEL - 0.03) return false;
        l.x += (pull.vx + Math.sin(l.age * 0.5 + l.own * 20) * 0.04) * dt; l.z += (pull.vz + Math.cos(l.age * 0.4 + l.own * 30) * 0.04) * dt; l.turn += l.spin * 0.5 * dt;
      }
      return settle(l) && Math.hypot(l.x - ex, l.z - ez) < FAR + 1;
    };
    for (let k = 0; k < MANY; k++) {
      let l = leaves[k];
      if (!l) l = leaves[k] = fall(); else if (!drift(l)) l = leaves[k] = null;
      const n = now.array as Float32Array, w = was.array as Float32Array, q = kind.array as Float32Array;
      if (!l) { q[k * 2] = 0; continue; }
      n.set([l.x, l.y, l.z, l.turn], k * 4); w.set([l.px, l.py, l.pz, l.was], k * 4);
      q[k * 2] = (0.045 + 0.075 * l.own * l.own) * Math.min(1, l.age * 1.5) * THREE.MathUtils.smoothstep(FAR - Math.hypot(l.x - ex, l.z - ez), 0, 5);
      q[k * 2 + 1] = l.own;
    }
    now.needsUpdate = was.needsUpdate = kind.needsUpdate = true;
  });
  return <primitive object={mesh} />;
};
