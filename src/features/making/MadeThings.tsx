import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { snowShare } from '@features/environment/logic/snowfall';
import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { CHUNK_SIZE_XZ } from '@/constants';
import { ItemType } from '@/types';
import { useWorldStore, type EntityData } from '@/state/WorldStore';
import { usePhysicsItemStore } from '@/state/PhysicsItemStore';
import { useWeatherStore } from '@/state/WeatherStore';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';
import { shaderMaterial } from '@core/render/materials';
import { spriteCloud } from '@core/render/sprites';
import { standsSolid } from '@core/physics/staticBodies';
import { PlacedTorch } from '@features/interaction/components/PlacedTorch';
import { playerState } from '@core/player/PlayerState';
import { tellOnce } from './atHand';
import { AntlersMesh, BellMesh, Bough, CageMesh, ChimeMesh, HangingMesh, LitLamp, MarkerMesh, SunCatcherMesh } from './MadeMeshes';
import { flickerAt } from '@features/interaction/components/Campfire';
import { HOOK, LAMP_LIGHT, WALL_ROOM, isSet, type SetItem, MADE } from './makings';
import { noFireflies, stillHeld } from './setting';
import { SunSpots } from './SunSpots';
import { NestBoxMesh } from './NestBoxMesh';
import { NEST_AT } from './nestBox';
import { stirAt } from './wind';

/** What is made of finds and set or hung in the world. */

const near = (p: THREE.Vector3): number => Math.hypot(p.x - playerState.x, p.y - playerState.y, p.z - playerState.z);

/** What it hangs by: a stick driven into the wall or trunk. */
const Peg: React.FC = () => <group position={[0, HOOK - 0.012, -WALL_ROOM / 2 - 0.03]} rotation={[Math.PI / 2 - 0.12, 0, 0]}><Bough length={WALL_ROOM + 0.13} thick={0.42} /></group>;

const Marker: React.FC<{ thing: EntityData }> = ({ thing }) => (
  <group position={thing.position} quaternion={thing.rotation}><group position={[0, 0.44, 0]}><MarkerMesh tall={1.12} /></group></group>
);

/** Strikes a second in the hardest wind, and how far they are worth hearing (m). */
const STRIKES = 2.4, HEARD = 45;
let foretold = false;
const Chime: React.FC<{ thing: EntityData }> = ({ thing }) => {
  const wait = useRef(1);
  useFrame((_, delta) => {
    const away = near(thing.position);
    if (away > HEARD) return;
    const stir = stirAt(thing.position.x, thing.position.z), p = thing.position;
    wait.current -= delta * STRIKES * Math.max(0, stir - 0.08) ** 0.65;
    if (wait.current <= 0) {
      wait.current = -Math.log(1 - Math.random() * 0.95);
      window.dispatchEvent(new CustomEvent('vc-audio-chime', { detail: { x: p.x, y: p.y, z: p.z, note: Math.random(), loudness: 0.35 + 0.65 * stir } }));
    }
    const gathering = useWeatherStore.getState().phase === 'gathering';
    if (!gathering) foretold = false;
    else if (!foretold && away < 20) { foretold = true; tellOnce('chime-rain', `The chime rings harder. ${snowShare(BiomeManager.getGround(p.x, p.z).climate.temp) > 0.5 ? 'Snow' : 'Rain'} is on its way`); }
  });
  return <group position={thing.position} quaternion={thing.rotation}>{thing.held === 'side' && <Peg />}<ChimeMesh /></group>;
};

// --- Fireflies --------------------------------------------------------------

const FLIES = 9;
/** Seconds until all have found the cage, and until all have left it. */
const COME = 45, GO = 20;
const FLY_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aLit;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float beat = 0.5 + 0.5 * sin(uTime * (1.1 + aPhase * 0.9) + aPhase * 40.0);
    vAlpha = aLit * (0.25 + 0.75 * beat * beat);
    gl_PointSize = clamp(30.0 / max(0.3, -mv.z), 2.0, 60.0) * uPixelRatio;
    gl_Position = projectionMatrix * mv;
  }
`;
const FLY_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = exp(-d * d * 38.0), halo = exp(-d * d * 5.0) * 0.22 * (1.0 - smoothstep(0.7, 1.0, d));
    float a = (core + halo) * vAlpha;
    if (a < 0.003) discard;
    vec3 col = mix(vec3(0.62, 0.95, 0.20), vec3(1.0, 1.0, 0.72), core);
    gl_FragColor = vec4(col * a * 1.1, a);
  }
`;
const flyMaterial = (() => {
  let m: ReturnType<typeof shaderMaterial> | null = null;
  return () => (m ??= shaderMaterial({
    vertexShader: FLY_VERT, fragmentShader: FLY_FRAG,
    uniforms: { uTime: sharedUniforms.uTime, uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
  }));
})();

const dusk = (): number => 1 - THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.06, 0.1);

/** How many of them are in, 0..1, by cage (debug: window.__made.flies(id)). */
const flies = new Map<string, number>();
if (typeof window !== 'undefined') (window as unknown as { __made?: unknown }).__made = { flies: (id: string) => flies.get(id) ?? 0 };

const Fireflies: React.FC<{ id: string; at: THREE.Vector3; /** Already dark when it was loaded: they are in. */ full: boolean }> = ({ id, at, full }) => {
  const light = useRef<VirtualPointLight>(null), lives = useMemo(() => noFireflies(at) === null, [at]);
  const inside = useRef(full && lives && dusk() > 0.5 ? 1 : 0);
  const cloud = useMemo(() => {
    const c = spriteCloud({
      position: new THREE.BufferAttribute(new Float32Array(FLIES * 3), 3),
      aPhase: new THREE.BufferAttribute(Float32Array.from({ length: FLIES }, (_, i) => (i * 0.618) % 1), 1),
      aLit: new THREE.BufferAttribute(new Float32Array(FLIES), 1),
    }, flyMaterial());
    c.frustumCulled = false;
    return c;
  }, []);
  useEffect(() => () => { cloud.geometry.dispose(); flies.delete(id); }, [cloud, id]);
  useFrame(({ clock }, delta) => {
    const dark = lives ? dusk() : 0, t = clock.elapsedTime, away = near(at);
    inside.current = THREE.MathUtils.clamp(inside.current + (dark > 0.5 ? delta / COME : -delta / GO), 0, 1);
    const f = inside.current;
    flies.set(id, f);
    cloud.visible = f > 0 && away < 70;
    if (light.current) light.current.intensity = f * 0.5 * (0.88 + 0.07 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 2.9));
    if (!cloud.visible) return;
    const pos = cloud.geometry.attributes.position as THREE.BufferAttribute, lit = cloud.geometry.attributes.aLit as THREE.BufferAttribute;
    for (let i = 0; i < FLIES; i++) {
      // One after the other, each on its own way in from the dark.
      const own = THREE.MathUtils.smoothstep(f, (i / FLIES) * 0.7, (i / FLIES) * 0.7 + 0.3), out = (1 - own) ** 1.5 * 3.2, a = i * 2.4 + t * (0.5 + 0.06 * i), r = 0.052;
      pos.setXYZ(i,
        Math.sin(t * 0.9 + i * 2.1) * r + Math.cos(a) * out,
        Math.sin(t * 0.7 + i * 1.3) * 0.066 + Math.sin(t * 0.8 + i) * out * 0.3 + out * 0.12,
        Math.cos(t * 0.8 + i * 1.7) * r + Math.sin(a) * out);
      lit.setX(i, THREE.MathUtils.smoothstep(own, 0, 0.25));
    }
    pos.needsUpdate = lit.needsUpdate = true;
    if (f > 0.97 && away < 12) tellOnce('fireflies-in', 'The fireflies have moved in. They leave again in the morning');
  });
  return (
    <>
      <primitive object={cloud} />
      <PooledPointLight ref={light} position={[0, 0, 0]} color="#dcec7c" intensity={0} distance={10} decay={1.5} castShadow={false} />
    </>
  );
};

/** Seconds after the world is entered in which what is there was there before. */
const SETTLED = 6;
/** Hangs by its hook and swings with the wind, or stands. */
const Slung: React.FC<{ thing: EntityData; children: React.ReactNode }> = ({ thing, children }) => {
  const swing = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!swing.current || thing.held === 'ground') return;
    const stir = stirAt(thing.position.x, thing.position.z), t = clock.elapsedTime + thing.position.x;
    // What lies against a wall only sways along it.
    const flat = thing.held === 'side' && 'flat' in MADE[thing.type as SetItem];
    swing.current.rotation.set(flat ? 0 : Math.sin(t * 2.3) * 0.02 + Math.sin(t * 3.4) * 0.1 * stir, 0, Math.cos(t * 2.1) * 0.02 + Math.cos(t * 3.1) * 0.12 * stir);
  });
  return (
    <group position={thing.position} quaternion={thing.rotation}>
      {thing.held === 'side' && !('flat' in MADE[thing.type as SetItem]) && <Peg />}
      <group position={[0, HOOK, 0]}><group ref={swing}><group position={[0, -HOOK, 0]}>{children}</group></group></group>
    </group>
  );
};
const Cage: React.FC<{ thing: EntityData; full: boolean }> = ({ thing, full }) => (
  <>
    <Slung thing={thing}><CageMesh /></Slung>
    <group position={thing.position} quaternion={thing.rotation}><Fireflies id={thing.id} at={thing.position} full={full} /></group>
  </>
);

/** Glass keeps the wind off: its light hardly stirs. */
const Lamp: React.FC<{ thing: EntityData }> = ({ thing }) => {
  const light = useRef<VirtualPointLight>(null);
  useFrame(({ clock }) => { if (light.current) light.current.intensity = LAMP_LIGHT.intensity * (0.9 + 0.1 * flickerAt(clock.elapsedTime * 0.6 + thing.position.x)); });
  return <Slung thing={thing}><LitLamp /><PooledPointLight ref={light} position={[0, 0, 0]} {...LAMP_LIGHT} castShadow={false} /></Slung>;
};

/** Their bough lies on the wood that was aimed at (m above where things hang by a cord). */
const ANTLERS_UP = 0.33;

/** One picture for every thing that is set: a new one will not compile without its entry here. */
const SET: Record<SetItem, React.FC<{ thing: EntityData; full: boolean }>> = {
  [ItemType.PITCH]: ({ thing }) => <PlacedTorch position={thing.position} rotation={thing.rotation!} pitch />,
  [ItemType.MARKER]: Marker,
  [ItemType.CHIME]: Chime,
  [ItemType.LANTERN]: Cage,
  [ItemType.GLASSLAMP]: Lamp,
  [ItemType.HANGING]: ({ thing }) => <Slung thing={thing}><HangingMesh /></Slung>,
  [ItemType.ANTLERS]: ({ thing }) => <group position={thing.position} quaternion={thing.rotation}><group position={[0, ANTLERS_UP, 0]}><AntlersMesh /></group></group>,
  [ItemType.NESTBOX]: ({ thing }) => <group position={thing.position} quaternion={thing.rotation}><group position={[0, NEST_AT.up, NEST_AT.out]}><NestBoxMesh /></group></group>,
  [ItemType.SUNCATCHER]: ({ thing }) => <><Slung thing={thing}><SunCatcherMesh /></Slung><SunSpots id={thing.id} from={thing.position} /></>,
  [ItemType.BELL]: ({ thing }) => <Slung thing={thing}><BellMesh id={thing.id} /></Slung>,
};

/** Seconds between looks at what holds them, and how far off that can be told (m). */
const LOOK = 1.2, FELT = 14;

export const MadeThings: React.FC = () => {
  const entities = useWorldStore((s) => s.entities);
  const { world, rapier } = useRapier();
  const began = useRef(performance.now()), wait = useRef(0), misses = useRef(new Map<string, number>());
  const things = useMemo(() => [...entities.values()].filter((e) => isSet(e.type) && e.rotation), [entities]);
  /** Torches on a wall or a table fall with it, too. (FloraPlacer draws them.) */
  const torches = useMemo(() => [...entities.values()].filter((e) => e.type === ItemType.TORCH && e.held), [entities]);
  const early = performance.now() - began.current < SETTLED * 1000;
  // Whether a cage was here before is settled when it is first drawn.
  const before = useRef(new Map<string, boolean>());
  for (const e of things) if (!before.current.has(e.id)) before.current.set(e.id, early);

  useFrame((_, delta) => {
    wait.current -= delta;
    if (wait.current > 0) return;
    wait.current = LOOK;
    for (const e of [...things, ...torches]) {
      if (near(e.position) > FELT || !standsSolid(`${Math.floor(e.position.x / CHUNK_SIZE_XZ)},${Math.floor(e.position.z / CHUNK_SIZE_XZ)}`)) continue;
      if (stillHeld(e, world, rapier)) { misses.current.set(e.id, 0); continue; }
      // Once held, it falls soon; one that was never seen held may still wait for its wall to be there.
      const seen = misses.current.has(e.id), n = (misses.current.get(e.id) ?? -8) + 1;
      if (seen || n < 0) misses.current.set(e.id, n);
      if (n < 3) continue;
      misses.current.delete(e.id);
      useWorldStore.getState().removeEntity(e.id);
      usePhysicsItemStore.getState().spawnItem(e.type === ItemType.TORCH ? ItemType.STICK : e.type as SetItem, [e.position.x, e.position.y + 0.1, e.position.z], [0, 0, 0]);
    }
  });

  return <>{things.map((e) => { const One = SET[e.type as SetItem]; return <One key={e.id} thing={e} full={before.current.get(e.id) ?? false} />; })}</>;
};
