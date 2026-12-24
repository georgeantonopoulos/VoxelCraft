import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { litMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { SMITHING } from '../logic/smithing';
import { smithing, smithingAt, tellItGlows, tellOfSmithing } from '../smithy';

/**
 * Copper in a campfire: two nuggets among the coals, going from brown to a
 * soft orange glow, then beaten flat on the stone in front of the player.
 * Always there, too small to see until it is wanted, so its shader is ready.
 */

const SHADER = {
  vertex: /* glsl */ `
    varying vec3 vAt;
    void main() {
      vAt = position;
      csm_Position = position;
      csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    uniform highp sampler3D uNoiseTexture;
    uniform float uHot;
    varying vec3 vAt;
    void main() {
      float broad = texture(uNoiseTexture, vAt * 0.23).r, fine = texture(uNoiseTexture, vAt * 1.1 + 0.3).g;
      vec3 metal = mix(vec3(0.16, 0.06, 0.03), vec3(0.62, 0.27, 0.14), smoothstep(0.35, 0.62, broad + (fine - 0.5) * 0.4));
      // Heat leaves a dark skin on it.
      csm_DiffuseColor = vec4(mix(metal, vec3(0.05, 0.03, 0.025), uHot * 0.7), 1.0);
      csm_Roughness = mix(0.42, 0.75, uHot);
      float glow = smoothstep(0.35, 1.0, uHot) * mix(0.55, 1.15, smoothstep(0.3, 0.7, fine));
      csm_Emissive = mix(vec3(0.16, 0.006, 0.0), vec3(0.30, 0.040, 0.0), glow) * glow * 0.6;
    }
  `,
};

/** A nugget: a ball with a few dents, one unit across the half. */
const nugget = (seed: number): THREE.BufferGeometry => {
  const g = new THREE.IcosahedronGeometry(1, 4);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const ball = mergeVertices(g), p = ball.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.16 * Math.sin(v.x * 3.1 + seed) * Math.cos(v.z * 2.7 - seed) + 0.09 * Math.sin(v.y * 6.3 + v.x * 4.1 + seed * 2);
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  ball.computeVertexNormals();
  return ball;
};

const LUMP = new THREE.Vector3(0.05, 0.041, 0.044), STRAP = new THREE.Vector3(0.028, 0.0055, 0.085);
const made = (() => {
  let it: { shapes: THREE.BufferGeometry[]; metal: THREE.Material & { uniforms: Record<string, THREE.IUniform> } } | null = null;
  return () => (it ??= {
    shapes: [nugget(1.3), nugget(4.1)],
    metal: litMaterial({ baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: SHADER.vertex, fragmentShader: SHADER.fragment, uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uHot: { value: 0 } } }) as never,
  });
})();

/** `stones`: angle and top of each stone of the ring, `ring` its radius. */
export const CopperInFire: React.FC<{ fire?: string; stones: { angle: number; top: number }[]; ring: number }> = ({ fire, stones, ring }) => {
  const group = useRef<THREE.Group>(null), lumps = useRef<(THREE.Mesh | null)[]>([]);
  const told = useRef(false), timer = useRef(0), out = useRef(0);
  const scratch = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => { if (fire) smithing.leave(fire); }, [fire]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const mine = !!fire && smithing.fire === fire;
    if (!mine) {
      g.scale.setScalar(1e-4);
      out.current = 0;
      if (!fire || told.current || (timer.current += delta) < 0.5) return;
      timer.current = 0;
      const m = useMaterialsStore.getState();
      if (m.copper < SMITHING.copper || m.hinges > 0 || smithing.fire) return;
      if (g.getWorldPosition(scratch).distanceTo(state.camera.position) > 3.4) return;
      told.current = true;
      tellOfSmithing();
      return;
    }
    if (smithing.warm(Math.min(delta, 0.1))) tellItGlows();
    made().metal.uniforms.uHot.value = smithing.heat;
    // Among the coals until the first blow, then on the stone nearest to where it was laid.
    out.current = Math.min(1, out.current + (smithing.blows > 0 ? delta / 0.16 : 0));
    const near = stones.reduce((a, b) => (Math.cos(b.angle - smithing.side) > Math.cos(a.angle - smithing.side) ? b : a));
    const r = THREE.MathUtils.lerp(ring * 0.5, ring, out.current), beaten = smithing.blows / SMITHING.blows;
    g.scale.setScalar(1);
    g.position.set(Math.cos(near.angle) * r, THREE.MathUtils.lerp(0.075, near.top, out.current), Math.sin(near.angle) * r);
    g.rotation.y = -near.angle;
    lumps.current.forEach((m, i) => {
      if (!m) return;
      m.scale.lerpVectors(LUMP, STRAP, beaten);
      m.position.set((i ? 1 : -1) * 0.047, m.scale.y * 0.9, (i ? 0.012 : -0.01) * (1 - beaten));
      m.rotation.y = (i ? 0.5 : -0.7) * (1 - beaten) + (i ? 0.08 : -0.05);
    });
    g.getWorldPosition(smithingAt);
  });

  return (
    <group ref={group} scale={1e-4}>
      {made().shapes.map((shape, i) => <mesh key={i} ref={(m) => { lumps.current[i] = m; }} geometry={shape} material={made().metal} castShadow receiveShadow />)}
    </group>
  );
};
