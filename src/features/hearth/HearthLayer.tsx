import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import { litMaterial, shaderMaterial } from '@core/render/materials';
import { spriteCloud } from '@core/render/sprites';
import { STANDING_STONE_SHADER, STICK_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms, woodUniforms } from '@core/graphics/scans';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { setBurn, updateBurns } from '@core/graphics/burns';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';
import { Coals, flickerAt } from '@features/interaction/components/Campfire';
import { FireSound } from '@features/interaction/components/FireSound';
import { TorchFlame } from '@features/interaction/components/TorchFlame';
import { burners, chimneyOf } from '@features/air/burners';
import { WIND_WAY } from '@features/making/wind';
import { BODY, HEARTH, burning, finished, smokeOf } from './hearth';
import { hearthShape } from './hearthShape';
import { hearthsBuilt, useHearths, type Hearth } from './hearths';

/** Hearths as they stand in the world: stones, a fire of split logs, its light, and the smoke over the chimney. */

/** A split length of firewood, one across and one long: three flat sides and a round one, its ends sawn. */
const billet = (): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(1, 1, 1, 22, 10).toNonIndexed(), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const a = Math.atan2(z, x);
    // Flat where it was split, and no side quite straight.
    const flat = Math.min(1, 0.70 / Math.max(0.05, Math.cos(a - 0.6)), 0.76 / Math.max(0.05, Math.cos(a - 2.3)));
    const k = flat * (1 + 0.05 * Math.sin(a * 3 + y * 5) + 0.035 * Math.sin(a * 5 - y * 11 + 1));
    p.setXYZ(i, x * k, y, z * k);
  }
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const smooth = toCreasedNormals(g, 0.7);
  return smooth;
};

const looks = (() => {
  let made: { stone: THREE.Material; log: THREE.BufferGeometry; wood: THREE.Material } | null = null;
  return () => (made ??= {
    stone: litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, metalness: 0, defines: { HEARTH: '1' },
      vertexShader: STANDING_STONE_SHADER.vertex, fragmentShader: STANDING_STONE_SHADER.fragment,
      uniforms: { ...stoneUniforms({ color: '#8b8578', zoom: 0.9, moss: 0.12 }), uTime: sharedUniforms.uTime },
    }) as THREE.Material,
    log: billet(),
    wood: litMaterial({ baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment, uniforms: woodUniforms({ skin: 'oak', color: '#3c2f22', seed: 4.2, burnt: [-2, -1.9, -0.9] }) }) as THREE.Material,
  });
})();

/** The stones, with a state of their own, so that all hearths share one material. */
const StonesOf: React.FC<{ rounds: number; top: number; plain: boolean; look: () => readonly [number, number] }> = ({ rounds, top, plain, look }) => {
  const { geometry, state } = useMemo(() => {
    const shape = hearthShape(rounds, top, plain), geometry = new THREE.InstancedBufferGeometry(), state = new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
    for (const [name, a] of Object.entries(shape.attributes)) geometry.setAttribute(name, a);
    geometry.setIndex(shape.index);
    geometry.setAttribute('aHearth', state);
    geometry.instanceCount = 1;
    shape.computeBoundingSphere();
    geometry.boundingSphere = shape.boundingSphere!.clone();
    return { geometry, state };
  }, [rounds, top, plain]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame(() => {
    const [fire, sky] = look();
    if (Math.abs(state.array[0] - fire) < 0.004 && Math.abs(state.array[1] - sky) < 0.004) return;
    state.set([fire, sky]);
    state.needsUpdate = true;
  });
  return <mesh geometry={geometry} material={looks().stone} castShadow receiveShadow />;
};
/** Nearer than this every stone is drawn round (m), and beyond it by a step more they are plain again. */
const ROUND = 16, STEP = 3;
/** The plain ones stand far off, the round ones near by. */
const Stones: React.FC<{ rounds: number; top: number; look: () => readonly [number, number] }> = (p) => {
  const plain = useRef<THREE.Group>(null), round = useRef<THREE.Group>(null), near = useRef(true), at = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    if (!round.current || !plain.current) return;
    near.current = round.current.getWorldPosition(at).distanceTo(camera.position) < ROUND + (near.current ? STEP : 0);
    round.current.visible = near.current; plain.current.visible = !near.current;
  });
  return <><group ref={round}><StonesOf {...p} plain={false} /></group><group ref={plain} visible={false}><StonesOf {...p} plain /></group></>;
};

const LOGS = [
  { at: [0.05, 0.11, -0.11], turn: [0.4, 0.06, Math.PI / 2 + 0.03], thick: 0.070, long: 0.60 },
  { at: [0.09, 0.10, 0.15], turn: [2.1, -0.34, Math.PI / 2 - 0.05], thick: 0.056, long: 0.46 },
  { at: [-0.15, 0.16, 0.05], turn: [1.0, 0.88, Math.PI / 2 - 0.10], thick: 0.046, long: 0.46 },
  { at: [0.02, 0.20, 0.0], turn: [0.2, -0.62, Math.PI / 2 + 0.08], thick: 0.043, long: 0.44 },
] as const;
const Wood: React.FC = () => <>{LOGS.map((l, i) => <mesh key={i} geometry={looks().log} material={looks().wood} position={[l.at[0], l.at[1], l.at[2]]} rotation={[l.turn[0], l.turn[1], l.turn[2]]} scale={[l.thick, l.long, l.thick]} castShadow receiveShadow />)}</>;

const FLAMES = [{ at: [0.02, 0.12, 0.0], w: 0.50, h: 0.60 }, { at: [-0.17, 0.10, 0.06], w: 0.34, h: 0.40 }, { at: [0.19, 0.10, 0.05], w: 0.34, h: 0.44 }, { at: [0.05, 0.16, 0.13], w: 0.28, h: 0.30 }] as const;

const PUFFS = 150, LIFE = 48;
const hash = (n: number) => { const x = Math.sin(n * 91.3458) * 47453.5453; return x - Math.floor(x); };
const SMOKE_VERT = /* glsl */ `
  attribute vec3 aSeed; // phase, two rolls
  uniform float uTime;
  uniform float uViewScale;
  uniform float uSmoke;
  uniform vec3 uWay;    // where the wind takes it (its own frame), and how hard
  varying float vA;
  varying float vRoll;
  void main() {
    float k = fract(uTime / ${LIFE.toFixed(1)} + aSeed.x), t = k * ${LIFE.toFixed(1)};
    // Up quickly while it is hot, then leaning over and spreading.
    float up = 24.0 * (1.0 - exp(-t * 0.068)) + t * 0.12; // well over the trees: it is to be seen from afar
    float away = uWay.z * (t * 0.22 + t * t * 0.0075);
    float loose = k * k * 3.0 + 0.05;
    vec3 p = position + vec3(uWay.x * away, up, uWay.y * away);
    p.x += (sin(t * 0.55 + aSeed.y * 6.3) + aSeed.y - 0.5) * loose;
    p.z += (cos(t * 0.47 + aSeed.z * 6.3) + aSeed.z - 0.5) * loose;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (0.46 + 5.4 * pow(k, 0.85)) * uViewScale / max(-mv.z, 0.1);
    // Seen from afar one looks through more air: what is left of it has to be thicker to show at all.
    vA = uSmoke * mix(0.20, 0.55, smoothstep(25.0, 90.0, -mv.z)) * smoothstep(0.0, 0.012, k) * pow(1.0 - k, 1.3);
    vRoll = aSeed.y * 6.28 + t * 0.08;
  }
`;
const SMOKE_FRAG = /* glsl */ `
  uniform highp sampler3D uNoiseTexture;
  uniform vec3 uLight;
  varying float vA;
  varying float vRoll;
  void main() {
    vec2 q = (gl_PointCoord - 0.5) * 2.0;
    float d = length(q);
    q = mat2(cos(vRoll), sin(vRoll), -sin(vRoll), cos(vRoll)) * q;
    float curl = texture(uNoiseTexture, vec3(q * 0.21 + vRoll, vRoll * 0.3)).r;
    float a = (1.0 - smoothstep(0.25, 1.0, d + (curl - 0.5) * 0.9)) * (1.0 - smoothstep(0.8, 1.0, d)) * vA;
    if (a < 0.003) discard;
    gl_FragColor = vec4(uLight * mix(0.82, 1.1, curl), a);
  }
`;

/** What climbs from the chimney: blue-grey, seen from far off. */
const Smoke: React.FC<{ hearth: Hearth }> = ({ hearth }) => {
  const cloud = useMemo(() => {
    const pos = new Float32Array(PUFFS * 3), seed = new Float32Array(PUFFS * 3);
    for (let i = 0; i < PUFFS; i++) seed.set([i / PUFFS, hash(i + 5), hash(i + 77)], i * 3);
    const m = shaderMaterial({
      vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG,
      uniforms: { uTime: { value: 0 }, uViewScale: { value: 800 }, uSmoke: { value: 0 }, uWay: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector3() }, uNoiseTexture: stoneUniforms({ color: '#fff' }).uNoiseTexture },
      transparent: true, depthWrite: false,
    });
    const c = spriteCloud({ position: new THREE.BufferAttribute(pos, 3), aSeed: new THREE.BufferAttribute(seed, 3) }, m);
    c.frustumCulled = false;
    return c;
  }, []);
  useEffect(() => () => { cloud.geometry.dispose(); cloud.material.dispose(); }, [cloud]);
  useFrame(({ clock, camera, size, gl }, delta) => {
    const u = cloud.material.uniforms, cam = camera as THREE.PerspectiveCamera, fog = sharedUniforms.uFogColor.value as THREE.Color;
    // It thickens and thins slowly: what is on its way up still is.
    u.uSmoke.value += (smokeOf(hearth.state) - u.uSmoke.value) * Math.min(1, delta * 0.35);
    cloud.visible = u.uSmoke.value > 0.01;
    u.uTime.value = clock.elapsedTime;
    u.uViewScale.value = (size.height * gl.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
    const c = Math.cos(hearth.turn), s = Math.sin(hearth.turn), hard = 0.6 + 0.8 * sharedUniforms.uOvercast.value;
    u.uWay.value.set(WIND_WAY.x * c - WIND_WAY.z * s, WIND_WAY.x * s + WIND_WAY.z * c, hard);
    // White in the sun, blue-grey when the day goes.
    const day = fog.r * 0.3 + fog.g * 0.5 + fog.b * 0.2, sun = THREE.MathUtils.smoothstep(day, 0.12, 0.5), grey = 0.35 + 0.35 * sun, bright = 1.2 + 0.6 * sun, lit = (c: number) => (c + (day - c) * grey) * bright + 0.015;
    u.uLight.value.set(lit(fog.r), lit(fog.g), lit(fog.b));
  });
  return <primitive object={cloud} position={[0, hearth.state.top - 0.1, BODY.back + BODY.deep / 2]} />;
};

/** The bed of its fire (its own frame, m), and the throat over it that leads up the chimney. */
const BED = { y: 0.12, z: -0.02, radius: 0.32, throat: 0.3 } as const;

const One: React.FC<{ hearth: Hearth }> = ({ hearth }) => {
  const { state: s, at, id } = hearth, on = burning(s), done = finished(s);
  const light = useRef<VirtualPointLight>(null), heart = useRef<VirtualPointLight>(null), slow = useRef(1), glow = useRef(0), fire = useRef<THREE.Group>(null);
  const look = useMemo(() => () => [glow.current, s.roof] as const, [s]);
  // The swept floor lies before its mouth, not behind it, where the wall of a house may stand.
  useEffect(() => { setBurn(id, new THREE.Vector4(at.x + Math.sin(hearth.turn) * 0.45, at.y, at.z + Math.cos(hearth.turn) * 0.45, -1.1)); return () => setBurn(id, null); }, [id, at, hearth.turn]);
  const walled = useMemo(() => {
    const c = Math.cos(hearth.turn), n = Math.sin(hearth.turn);
    return { gas: 0.7, radius: BED.radius, x: at.x + n * BED.z, z: at.z + c * BED.z,
      chimney: done ? chimneyOf(at, hearth.turn, { throat: BED.throat, back: BODY.inner, front: BODY.back + BODY.deep, from: BODY.lintel }, s.top, 0.066) : undefined };
  }, [at, hearth.turn, done, s.top]);
  useEffect(() => () => burners.out(id), [id]);
  const wasOn = useRef(on);
  useFrame(({ clock, camera }, delta) => {
    // Low flames at the end of the wood, full ones over a good fire; embers glow on.
    const live = burning(s), strong = !live ? 0 : 0.55 + 0.45 * Math.min(1, s.fuel / 60);
    glow.current += ((live ? strong : 0.10) - glow.current) * Math.min(1, delta * 1.5);
    // Near by, the air in it is worked out and shows flames and smoke (`features/air`): the plain ones make way.
    if (live) { walled.gas = 1.3 * strong; burners.light(id, walled.x, at.y + BED.y, walled.z, walled); } else burners.out(id);
    const own = 1 - burners.share(id);
    if (fire.current) { fire.current.visible = live && own > 0.01; fire.current.scale.set(Math.max(own, 0.01), Math.max(0.3, strong) * Math.max(own, 0.01), Math.max(own, 0.01)); }
    const lively = glow.current * flickerAt(clock.elapsedTime + at.x);
    if (light.current) light.current.intensity = 0.30 * lively;
    if (heart.current) heart.current.intensity = 0.62 * lively;
    if (live !== wasOn.current) { wasOn.current = live; useHearths.setState((v) => ({ version: v.version + 1, list: [...v.list] })); }
    if ((slow.current += delta) > 0.5) { slow.current = 0; updateBurns(camera.position); }
  });
  const data = useMemo(() => ({ type: 'hearth', id }), [id]);
  const cheek = (BODY.half - BODY.mouth) / 2, deep = (BODY.front - BODY.back) / 2, mid = (BODY.front + BODY.back) / 2, stackZ = BODY.back + BODY.deep / 2;
  return (
    <RigidBody type="fixed" colliders={false} position={at} rotation={[0, hearth.turn, 0]} userData={data} friction={0.9}>
      {[-1, 1].map((k) => <CuboidCollider key={k} args={[cheek, (BODY.lintel + BODY.foot) / 2, deep]} position={[k * (BODY.mouth + cheek), (BODY.lintel - BODY.foot) / 2, mid]} />)}
      <CuboidCollider args={[BODY.mouth, BODY.lintel / 2 + 0.1, (BODY.inner - BODY.back) / 2]} position={[0, BODY.lintel / 2 - 0.1, (BODY.inner + BODY.back) / 2]} />
      <CuboidCollider args={[BODY.mouth - 0.05, 0.1, 0.24]} position={[0, 0.02, 0.05]} />
      {s.built > 1 && <CuboidCollider args={[BODY.wide - 0.02, (BODY.shelf - BODY.lintel) / 2, deep + 0.03]} position={[0, (BODY.shelf + BODY.lintel) / 2, mid + 0.02]} />}
      {done && <CuboidCollider args={[0.5, (BODY.shoulder - BODY.shelf) / 2, 0.33]} position={[0, (BODY.shoulder + BODY.shelf) / 2, BODY.back + 0.33]} />}
      {done && <CuboidCollider args={[BODY.stack, (s.top - BODY.shoulder) / 2, BODY.deep / 2]} position={[0, (s.top + BODY.shoulder) / 2, stackZ]} />}
      <Stones rounds={s.built} top={s.top} look={look} />
      <group position={[0, 0.02, 0.05]} scale={[0.80, 1, 0.62]}><Coals low={!on} /></group>
      {on && <Wood />}
      <group ref={fire}>{on && FLAMES.map((f, i) => <TorchFlame key={i} position={[f.at[0], f.at[1], f.at[2]]} width={f.w} height={f.h} phase={i * 6.17 + 3.1} />)}</group>
      {on && <FireSound />}
      {done && <Smoke hearth={hearth} />}
      {/* The flames between their stones, and what of it comes out at the mouth. Nothing in the pool throws shadows: the first must not reach through the walls. */}
      <PooledPointLight ref={heart} position={[0, 0.48, 0.17]} color="#ff7424" intensity={0} distance={1.05} decay={1} />
      <PooledPointLight ref={light} position={[0, 0.34, BODY.front + 0.5]} color="#ff8a3c" intensity={0} distance={11} decay={2} />
    </RigidBody>
  );
};

const STILL = () => [0.8, 0] as const;
/** One of each shape, for the warm-up. */
export const HearthSample: React.FC = () => <><Stones rounds={1} top={HEARTH.least} look={STILL} /><Stones rounds={3} top={HEARTH.least} look={STILL} /><Wood /></>;
/** One that burns, for its picture. */
export const HearthSmall: React.FC = () => <><Stones rounds={3} top={HEARTH.least} look={STILL} /><group position={[0, 0.02, 0.05]} scale={[0.8, 1, 0.62]}><Coals /></group><Wood />{FLAMES.map((f, i) => <TorchFlame key={i} position={[f.at[0], f.at[1], f.at[2]]} width={f.w} height={f.h} phase={i * 6.17 + 3.1} />)}</>;

/** Keeps the world's hearths burning, and draws them. */
export const HearthLayer: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const list = useHearths((s) => s.list);
  useEffect(() => hearthsBuilt.bind(seed, worldType), [seed, worldType]);
  useFrame((_, delta) => hearthsBuilt.step(Math.min(delta, 0.25)));
  // A new round is a new body: whoever stands there is met by it as it is now.
  return <>{list.map((h) => <One key={`${h.id}-${h.state.built}-${h.state.top}`} hearth={h} />)}</>;
};
