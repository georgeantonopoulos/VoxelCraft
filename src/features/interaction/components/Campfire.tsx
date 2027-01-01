import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { spriteCloud } from '@core/render/sprites';
import { litMaterial, shaderMaterial } from '@core/render/materials';
import { useFrame } from '@react-three/fiber';
import { createGroundStickGeometry, createStoneGeometry } from '@core/items/ItemGeometry';
import { ROCK_SHADER, STICK_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms, woodUniforms } from '@core/graphics/scans';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';
import { TorchFlame } from './TorchFlame';
import { burners } from '@features/air/burners';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { ItemType } from '@/types';
import { useInventoryStore } from '@/state/InventoryStore';
import { useMaterialsStore } from '@/state/MaterialsStore';
import { HEARTH } from '@features/hearth/hearth';
import { COPPER_WORDS, tellOnce } from '@features/making/atHand';

/**
 * A campfire: a ring of field stones, branches leaning together over a bed of
 * coals and ash, flames of several heights, a thin wisp of smoke and a few
 * embers drifting up. The light breathes with the flames. The ground is at
 * y = 0 here.
 */

const STONES = 8;
const BRANCHES = 5;
const EMBERS = 18;
const SMOKE = 10;
const RING = 0.47;
const scratch = new THREE.Vector3();
/** The body it rides on is 0.4 m high; its middle is the origin outside. */
const GROUND = -0.2;

const hash = (n: number) => { const x = Math.sin(n * 91.3458) * 47453.5453; return x - Math.floor(x); };

// Coals: black where they face away, grey ash on top, red heat between them,
// hottest in the middle, moving slowly as if breathed on.
const COAL_SHADER = {
  vertex: /* glsl */ `
    attribute float aHeat;
    varying float vHeat;
    varying vec3 vAt;
    varying vec3 vUp;
    void main() {
      vHeat = aHeat;
      vAt = position;
      vUp = normal;
      csm_Position = position;
      csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    uniform highp sampler3D uNoiseTexture;
    uniform float uTime;
    uniform float uBreath;
    varying float vHeat;
    varying vec3 vAt;
    varying vec3 vUp;
    void main() {
      float grain = texture(uNoiseTexture, vAt * 21.0).r;
      float broad = texture(uNoiseTexture, vAt * 5.0 + vec3(0.0, uTime * 0.05, 0.0)).g;
      float up = normalize(vUp).y;
      // Ash lies in drifts between black char, and is itself full of crumbs.
      float crumbs = texture(uNoiseTexture, vAt * 47.0 + 0.37).b, drift = texture(uNoiseTexture, vAt * 3.7 + 0.61).r;
      float ash = smoothstep(0.35, 0.95, up + (grain - 0.5) * 0.9 + (drift - 0.5) * 1.1 + (crumbs - 0.5) * 1.6 - 0.22);
      // The bed itself: fine ash, thin and full of soot toward its rim.
      if (vHeat < -0.5) ash = 0.55 * smoothstep(0.25, 0.75, grain * 0.3 + drift * 0.3 + crumbs * 0.4) * (1.0 - smoothstep(0.30, 0.50, length(vAt.xz)));
      csm_DiffuseColor = vec4(mix(vec3(0.011, 0.010, 0.008), vec3(0.17, 0.165, 0.155) * mix(0.35, 1.3, crumbs), ash), 1.0);
      csm_Roughness = 0.95;
      float low = 1.0 - smoothstep(-0.1, 0.75, up + (grain - 0.5) * 0.7);
      float heat = (vHeat < -0.5 ? 0.9 * (1.0 - smoothstep(0.06, 0.30, length(vAt.xz))) * smoothstep(0.45, 0.62, grain) : vHeat * low) * smoothstep(0.30, 0.62, broad + max(vHeat, 0.0) * 0.18) * uBreath;
      // What glows has burnt its ash away: pale ash lit through red looked like salmon.
      csm_DiffuseColor.rgb *= 1.0 - 0.85 * smoothstep(0.02, 0.3, heat) - 0.35 * step(0.001, vHeat) * (1.0 - smoothstep(0.02, 0.3, heat));
      csm_Emissive = mix(vec3(0.95, 0.040, 0.0002), vec3(1.0, 0.17, 0.003), heat * heat) * heat * 0.85;
    }
  `,
};

/** Some hundred small lumps on a low mound of ash, in one piece. */
const coalBed = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, heat: number) => {
    const plain = g.index ? g.toNonIndexed() : g;
    plain.deleteAttribute('uv');
    plain.computeVertexNormals();
    plain.setAttribute('aHeat', new THREE.BufferAttribute(new Float32Array(plain.attributes.position.count).fill(heat), 1));
    parts.push(plain);
  };
  const rings = new THREE.RingGeometry(0.001, RING + 0.06, 40, 8).rotateX(-Math.PI / 2), p = rings.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)) / RING;
    // Its rim runs out in tongues over the floor.
    const rag = r > 0.6 ? 1 + (r - 0.6) * 0.9 * (hash(Math.round(Math.atan2(p.getZ(i), p.getX(i)) * 6.366) + 31) - 0.5) : 1;
    p.setX(i, p.getX(i) * rag); p.setZ(i, p.getZ(i) * rag);
    p.setY(i, 0.05 * Math.max(0, 1 - r * r) + (hash(i * 3.1) - 0.5) * 0.012 * (r < 1 ? 1 : 0) - Math.max(0, r - 0.95) * 0.35);
  }
  add(rings, -1);
  for (let i = 0; i < 120; i++) {
    const r = Math.pow(hash(i + 200), 0.7) * RING * 0.78, a = hash(i + 400) * Math.PI * 2, k = r / RING;
    const g = new THREE.IcosahedronGeometry(1, 1), v = g.attributes.position as THREE.BufferAttribute;
    for (let n = 0; n < v.count; n++) {
      // The same corner in every face that has it: no cracks.
      const c = 0.72 + 0.5 * hash(Math.round(v.getX(n) * 50) * 1.7 + Math.round(v.getY(n) * 50) * 3.3 + Math.round(v.getZ(n) * 50) * 5.9 + i);
      v.setXYZ(n, v.getX(n) * c, v.getY(n) * c, v.getZ(n) * c);
    }
    const s = (0.016 + hash(i + 600) * 0.024) * (1.1 - k * 0.5);
    g.scale(s * 1.5, s, s);
    g.rotateY(hash(i + 800) * 6.28).rotateZ((hash(i + 900) - 0.5) * 0.9);
    g.translate(Math.cos(a) * r, 0.05 * (1 - k * k) + s * 0.35 + hash(i + 700) * 0.018 * (1 - k), Math.sin(a) * r);
    add(g, Math.max(0, 1 - k * 1.15));
  }
  // Crumbs of ash and burnt-out char all about, thickest at the rim.
  for (let i = 0; i < 460; i++) {
    const r = Math.pow(hash(i + 1200), 0.5) * RING * 1.06, a = hash(i + 1400) * Math.PI * 2, k = Math.min(1, r / RING), s = 0.005 + hash(i + 1600) ** 2 * 0.013;
    const g = new THREE.IcosahedronGeometry(1, 0).scale(s * (1 + hash(i + 1700)), s * 0.8, s).rotateY(hash(i + 1800) * 6.28).rotateZ(hash(i + 1900) - 0.5);
    g.translate(Math.cos(a) * r, 0.05 * (1 - k * k) + s * 0.4, Math.sin(a) * r);
    add(g, 0);
  }
  return mergeGeometries(parts);
};

type Coal = THREE.Material & { uniforms: Record<string, THREE.IUniform> };
const looks = (() => {
  let made: { coals: THREE.BufferGeometry; coal: Coal; ash: Coal; stones: THREE.Material[]; branches: THREE.Material[] } | null = null;
  const base = { baseMaterial: THREE.MeshStandardMaterial, metalness: 0 };
  const coal = (breath: number): Coal => litMaterial({ ...base, vertexShader: COAL_SHADER.vertex, fragmentShader: COAL_SHADER.fragment, uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uTime: sharedUniforms.uTime, uBreath: { value: breath } } }) as never;
  return () => (made ??= {
    coals: coalBed(),
    coal: coal(1), ash: coal(0.22),
    // Sooty: darker than stones in the field.
    stones: [3.7, 21.4, 48.9].map((seed, i) => litMaterial({ ...base, vertexShader: ROCK_SHADER.vertex, fragmentShader: ROCK_SHADER.fragment, uniforms: stoneUniforms({ color: ['#565448', '#48463b', '#5c594c'][i], seed, zoom: 0.8 }) })),
    branches: [1.3, 8.6].map((seed) => litMaterial({ ...base, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment, uniforms: woodUniforms({ skin: 'oak', color: '#54432f', seed, spin: true, zoom: 0.32, burnt: [-0.16, 0.12, -0.9] }) })),
  });
})();

const EMBER_VERT = /* glsl */ `
  attribute vec4 aSeed; // phase, speed, drift, size
  uniform float uTime;
  uniform float uViewScale;
  varying float vA;
  void main() {
    float life = 2.2;
    float t = mod(uTime * aSeed.y + aSeed.x * life, life);
    float k = t / life;
    vec3 p = position;
    p.y += t * 0.55;
    p.x += sin(t * 3.0 + aSeed.x * 20.0) * aSeed.z * k;
    p.z += cos(t * 2.3 + aSeed.x * 11.0) * aSeed.z * k;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSeed.w * uViewScale / max(-mv.z, 0.1);
    vA = (1.0 - k) * smoothstep(0.0, 0.1, k) * (0.6 + 0.4 * sin(uTime * 17.0 + aSeed.x * 40.0));
  }
`;
const EMBER_FRAG = /* glsl */ `
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = exp(-d * d * 5.0) * vA;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(1.0, 0.55, 0.18) * a * 2.0, a);
  }
`;
const SMOKE_VERT = /* glsl */ `
  attribute vec2 aSeed; // phase, drift
  uniform float uTime;
  uniform float uViewScale;
  uniform float uLight;
  varying float vA;
  void main() {
    float life = 6.0;
    float t = mod(uTime + aSeed.x * life, life);
    float k = t / life;
    vec3 p = position;
    p.y += 0.5 + t * 0.45;
    p.x += sin(t * 0.6 + aSeed.x * 6.0) * 0.25 * k + aSeed.y * k;
    p.z += cos(t * 0.5 + aSeed.x * 4.0) * 0.2 * k;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (0.14 + 0.75 * k) * uViewScale / max(-mv.z, 0.1);
    vA = 0.03 * smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.45, 1.0, k));
  }
`;
const SMOKE_FRAG = /* glsl */ `
  uniform float uLight;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    // Falls to zero at the sprite edge (the plain Gaussian left square edges).
    float a = exp(-d * d * 2.5) * (1.0 - smoothstep(0.6, 1.0, d)) * vA;
    if (a < 0.004) discard;
    // Smoke is only as bright as its surroundings (it glowed white at night).
    gl_FragColor = vec4(vec3(0.62, 0.62, 0.6) * uLight, a);
  }
`;

/** The tall one where the branches meet, small ones licking around their feet. */
const FLAMES: { at: [number, number, number]; width: number; height: number }[] = [
  { at: [0, 0.1, 0], width: 0.62, height: 1.18 },
  { at: [0.10, 0.07, 0.07], width: 0.44, height: 0.80 },
  { at: [-0.12, 0.07, -0.05], width: 0.42, height: 0.70 },
  { at: [0.03, 0.05, 0.19], width: 0.32, height: 0.44 },
  { at: [-0.19, 0.05, 0.12], width: 0.28, height: 0.38 },
  { at: [0.21, 0.05, -0.10], width: 0.28, height: 0.40 },
];

/** How strongly a fire burns this moment, about 1. */
export const flickerAt = (t: number): number => 0.82 + 0.1 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 13.1 + 1.3) + 0.04 * Math.sin(t * 23.7);

/** The bed of coals, burning or (`low`) down to embers under ash. */
export const Coals: React.FC<{ low?: boolean }> = ({ low = false }) => <mesh geometry={looks().coals} material={low ? looks().ash : looks().coal} receiveShadow />;

/** What rises from a fire: embers and a wisp of smoke. */
export const FireAir: React.FC = () => {
  const embers = useMemo(() => {
    const pos = new Float32Array(EMBERS * 3);
    const seed = new Float32Array(EMBERS * 4);
    for (let i = 0; i < EMBERS; i++) {
      pos.set([(hash(i + 40) - 0.5) * 0.2, 0.2, (hash(i + 41) - 0.5) * 0.2], i * 3);
      seed.set([hash(i + 42), 0.6 + hash(i + 43) * 0.7, 0.05 + hash(i + 44) * 0.12, 0.009 + hash(i + 45) * 0.012], i * 4);
    }
    const m = shaderMaterial({
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG,
      uniforms: { uTime: { value: 0 }, uViewScale: { value: 800 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    return spriteCloud({ position: new THREE.BufferAttribute(pos, 3), aSeed: new THREE.BufferAttribute(seed, 4) }, m);
  }, []);

  const smoke = useMemo(() => {
    const pos = new Float32Array(SMOKE * 3);
    const seed = new Float32Array(SMOKE * 2);
    for (let i = 0; i < SMOKE; i++) {
      pos.set([(hash(i + 60) - 0.5) * 0.1, 0, (hash(i + 61) - 0.5) * 0.1], i * 3);
      seed.set([i / SMOKE, (hash(i + 62) - 0.5) * 0.3], i * 2);
    }
    const m = shaderMaterial({
      vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG,
      uniforms: { uTime: { value: 0 }, uViewScale: { value: 800 }, uLight: { value: 1 } },
      transparent: true, depthWrite: false,
    });
    return spriteCloud({ position: new THREE.BufferAttribute(pos, 3), aSeed: new THREE.BufferAttribute(seed, 2) }, m);
  }, []);

  useEffect(() => () => { for (const c of [embers, smoke]) { c.geometry.dispose(); c.material.dispose(); } }, [embers, smoke]);
  useFrame((state) => {
    const cam = state.camera as THREE.PerspectiveCamera;
    const viewScale = (state.size.height * state.gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 60) / 2));
    for (const pts of [embers, smoke]) {
      const u = pts.material.uniforms;
      u.uTime.value = state.clock.elapsedTime;
      u.uViewScale.value = viewScale;
    }
    const fc = sharedUniforms.uFogColor.value as THREE.Color;
    smoke.material.uniforms.uLight.value =
      THREE.MathUtils.clamp((fc.r * 0.2126 + fc.g * 0.7152 + fc.b * 0.0722) * 1.5, 0.08, 1);
  });
  return <><primitive object={embers} /><primitive object={smoke} /></>;
};

/** `id`: the fire's own, for what is laid in it. */
export const Campfire: React.FC<{ id?: string; intensity?: number; color?: string }> = ({ id, intensity = 2.5, color = '#ffaa55' }) => {
  const lightRef = useRef<VirtualPointLight>(null);

  const stones = useMemo(() => Array.from({ length: STONES }, (_, i) => {
    const a = (i / STONES) * Math.PI * 2 + (hash(i) - 0.5) * 0.22;
    const s = 0.62 + hash(i + 11) * 0.2;
    return {
      geo: createStoneGeometry(false, 1 + (i % 4)),
      material: looks().stones[i % 3],
      pos: [Math.cos(a) * RING, 0.05 + hash(i + 9) * 0.02, Math.sin(a) * RING] as [number, number, number],
      // Laid by hand: the long side along the ring, the flat side down.
      rot: [(hash(i + 3) - 0.5) * 0.3, -a + Math.PI / 2 + (hash(i + 5) - 0.5) * 0.7, (hash(i + 7) - 0.5) * 0.3] as [number, number, number],
      s: [s * 1.12, s * 0.92, s * 0.9] as [number, number, number],
    };
  }), []);

  const branch = useMemo(() => createGroundStickGeometry(true), []);
  const branches = useMemo(() => Array.from({ length: BRANCHES }, (_, i) => {
    const a = (i / BRANCHES) * Math.PI * 2 + hash(i + 20) * 0.4;
    // Base outside the coals, leaning in so the tips cross over the fire (tepee).
    const lean = 0.60 + hash(i + 21) * 0.16;
    const inward = new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a));
    const dir = inward.multiplyScalar(Math.sin(lean)).setY(Math.cos(lean)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const base = new THREE.Vector3(Math.cos(a) * 0.29, 0.03, Math.sin(a) * 0.29);
    return { q, base, len: 0.52 + hash(i + 22) * 0.12, thick: 0.026 + hash(i + 23) * 0.012, material: looks().branches[i % 2] };
  }), []);

  const looked = useRef(0), here = useRef<THREE.Group>(null), plain = useRef<THREE.Group>(null);
  useEffect(() => () => { if (id) burners.out(id); }, [id]);
  useFrame((state, delta) => {
    // Near a fire with copper in the pouch: once, what to do with it.
    if (id && (looked.current += delta) > 0.5) {
      looked.current = 0;
      if (useMaterialsStore.getState().copper > 1 && here.current && here.current.getWorldPosition(scratch).distanceTo(state.camera.position) < 3.4) tellOnce('copper-by-fire', COPPER_WORDS());
      // And with stones enough for the first round: what can stand round it.
      if (useInventoryStore.getState().getItemCount(ItemType.STONE) >= HEARTH.stones && here.current && here.current.getWorldPosition(scratch).distanceTo(state.camera.position) < 3) tellOnce('hearth-round-fire', 'With stones in hand, {use} the fire: a hearth with a chimney can stand round it');
      // And with a stick in the hand: that it burns.
      const { inventorySlots, selectedSlotIndex } = useInventoryStore.getState();
      if (inventorySlots[selectedSlotIndex] === ItemType.STICK && here.current && here.current.getWorldPosition(scratch).distanceTo(state.camera.position) < 3) tellOnce('feed-fire', '{use} lays the stick on the fire');
    }
    // Near by, the air round it is worked out and shows flames, smoke and sparks (`features/air`): these make way.
    if (id && here.current && plain.current) {
      here.current.getWorldPosition(scratch);
      burners.light(id, scratch.x, scratch.y + 0.1, scratch.z);
      const own = 1 - burners.share(id);
      plain.current.visible = own > 0.01;
      plain.current.scale.setScalar(Math.max(own, 0.01));
    }
    // The light and the coals breathe with the flames.
    const flicker = flickerAt(state.clock.elapsedTime);
    if (lightRef.current) lightRef.current.intensity = intensity * flicker;
    looks().coal.uniforms.uBreath.value = 0.55 + 0.5 * flicker;
  });

  return (
    <group ref={here} position={[0, GROUND, 0]}>
      {stones.map((s, i) => (
        <mesh key={`s${i}`} geometry={s.geo} material={s.material} position={s.pos} rotation={s.rot} scale={s.s} castShadow receiveShadow />
      ))}
      <Coals />
      {branches.map((b, i) => (
        <group key={`b${i}`} position={b.base} quaternion={b.q}>
          <mesh geometry={branch} material={b.material} position={[0, b.len * 0.5, 0]} scale={[b.thick, b.len, b.thick]} castShadow receiveShadow />
        </group>
      ))}
      <group ref={plain}>
        {FLAMES.map((f, i) => <TorchFlame key={`f${i}`} position={f.at} width={f.width} height={f.height} phase={i * 7.31 + 1.7} />)}
        <FireAir />
      </group>
      <PooledPointLight ref={lightRef} position={[0, 0.62, 0]} intensity={intensity} distance={10} color={color} decay={2} />
    </group>
  );
};
