import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { builtGround } from '@features/building/logic/builtGround';
import { useFrame } from '@react-three/fiber';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { litMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import { BURN_GLSL, burnUniform } from '@core/graphics/burns';
import { getMeadowMap } from '@features/terrain/logic/meadowMap';
import { swardWear, WEAR_GLSL } from '@features/terrain/logic/swardWear';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { woodShade } from '@features/terrain/logic/woodShade';
import { useSettingsStore } from '@state/SettingsStore';
import { FLOWERS, FLOWER_IDS, type FlowerKind } from './flowerKinds';
import { buildFlower, buildSpeck } from './flowerShapes';
import { CELL, meadowFlowers } from './meadowFlowers';
import { liftedFlowers, sownFlowers } from './sownFlowers';
import { isPicked } from '@features/food/brambles';
import { taken } from '@features/making/forage';

/** How far each version of a plant is used (metres), and how many of one there is room for. */
const DETAIL = [{ to: 6, room: 400 }, { to: 20, room: 1800 }, { to: 62, room: 9000 }];
const FAR = DETAIL[2].to;
/** Squares worked out per frame while new land comes in. */
const PER_FRAME = 40;
/** Different plants of each kind. */
const VARIANTS = 2;

const VERTEX = /* glsl */ `
  #define SWAYS
  ${AIR_BLOCK_GLSL}
  ${BURN_GLSL}
  ${WEAR_GLSL}
  attribute vec3 aShut;
  attribute vec3 aTint;
  attribute vec4 aPart;   // place up the stem, across, along, 0 green 1 petal 2 disc 3 fruit
  attribute vec4 aAt;     // foot of the plant, stem height
  attribute vec4 aLook;   // turn, its own number, growth, daylight
  uniform sampler2D uMeadowMap;
  uniform float uTime;
  uniform float uTimeLast;
  uniform float uRain;
  uniform float uAsleep;
  varying vec3 vTint;
  varying vec4 vPart;
  varying float vGi;
  varying float vOwn;

  // The same gusts as the grass, on a stiffer stem (headOf in meadowFlowers.ts is this again, for whoever lands on it).
  vec2 bendAt(float own, float time) {
    float gust = smoothstep(0.35, 0.95, textureLod(uMeadowMap, (aAt.xz - vec2(0.92, 0.38) * time * 7.0) / 256.0, 1.0).a);
    return vec2(0.92, 0.38) * (0.05 + 0.34 * gust) + vec2(sin(own * 40.0), cos(own * 40.0)) * (0.16 + 0.2 * uRain)
      + vec2(sin(time * 2.3 + own * 30.0), cos(time * 1.9 + own * 50.0)) * (0.02 + 0.06 * gust);
  }
  #ifdef WET
    // Weed: the current (aLook.x its way, aLook.z its pull) lays the leaves over, and waves run down them.
    vec3 ribbonAt(float t, float leaf, float tall, float time) {
      vec2 way = vec2(cos(aLook.x), -sin(aLook.x)), side = vec2(-way.y, way.x);
      float pull = aLook.z, own = aLook.y * 40.0 + leaf * 3.0;
      float lean = 0.12 + pull * (1.15 + 0.12 * sin(time * 0.9 + own)) + leaf * 0.2, a = max(lean * t, 1e-3);
      float along = (1.0 - cos(a)) / lean * tall, up = sin(a) / lean * tall;
      float run = time * mix(0.8, 2.6, pull) - t * 5.0 + own, sway = sin(run) * mix(0.10, 0.055, pull) + sin(run * 0.43 + leaf * 9.0) * 0.08;
      float swell = sin(time * 0.7 + dot(aAt.xz, vec2(0.21, 0.13))) * 0.22 * (1.0 - pull);
      vec2 flat2 = way * (along + swell * t * tall) + side * (sway + (leaf - 0.5) * 0.24) * t * tall;
      return vec3(flat2.x, up - 0.02 + sin(run * 1.3) * 0.02 * t * tall, flat2.y);
    }
  #endif
  vec3 stemAt(vec2 bend, float t, float tall) {
    return vec3(bend.x * t * t * tall, t * tall - dot(bend, bend) * t * t * tall * 0.4 - 0.01, bend.y * t * t * tall);
  }

  void main() {
    float own = aLook.y;
    float dist = length(aAt.xz - airEye.xz); // the player's eye, also while the sun's picture of the land is drawn
    #ifdef WET
      float whole = step(0.001, aAt.w); // no height: nothing stands here (see where instanceCount is set)
    #else
      float whole = abs(aLook.z); // below nothing: picked, its fruit is gone
    #endif
    float grow = whole * (1.0 - smoothstep(${(FAR - 12).toFixed(1)}, ${FAR.toFixed(1)}, dist + own * 6.0));
    grow *= 1.0 - burnAt(aAt.xyz, own - 0.5);
    vec4 worn = wearAt(aAt.xz);
    #ifndef WET
      if (aLook.x < 6.0) // not those set by hand: their turn has two whole ones more
    #endif
    grow *= 1.0 - smoothstep(0.3, 0.6, worn.x); // eaten with the grass (EATEN in meadowFlowers.ts)
    // A bud first; it opens when the stem is nearly grown. Each keeps its own hours.
    float shut = clamp(uAsleep * 1.4 - own * 0.4, 0.0, 1.0);
    shut = max(shut, 1.0 - smoothstep(0.75, 1.0, whole));
    shut = max(shut, step(aLook.z, -0.001));
    float tall = aAt.w * smoothstep(0.0, 0.85, grow);
    // From far off heads are drawn a little larger, or they vanish between pixels.
    float size = mix(0.8, 1.2, fract(own * 7.3)) * smoothstep(0.1, 0.9, grow) * (1.0 + 0.022 * max(dist - 8.0, 0.0));
    vec3 local = mix(position, aShut, shut) * size;
    float c = cos(aLook.x), s = sin(aLook.x);
    mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);

    vec2 away = aAt.xz - airEye.xz;
    float ad = max(length(away), 0.02);
    vec2 pushed = away / ad * (1.0 - smoothstep(0.15, 0.7, ad)) * step(abs(airEye.y - aAt.y - 1.2), 1.6) * 1.4 + worn.zw * worn.y * 1.1;
    vec3 foot = aAt.xyz + turn * local;
    vec3 p = foot + stemAt(bendAt(own, uTime) + pushed, aPart.x, tall);

    #ifdef WET
      vec2 aside = pushed * aPart.x * aPart.x * tall * 0.6;
      p = foot + ribbonAt(aPart.x, aPart.z, tall, uTime) + vec3(aside.x, 0.0, aside.y);
    #endif
    vTint = aTint; vPart = aPart; vGi = aLook.w; vOwn = own;
    csm_Position = grow < 0.02 ? vec3(0.0, -9999.0, 0.0) : p;
    csm_PositionLast = dist < 30.0 && grow >= 0.02 ? foot + stemAt(bendAt(own, uTimeLast) + pushed, aPart.x, tall) : csm_Position;
    csm_Normal = normalize(turn * normal);
    #ifdef WET
      if (grow >= 0.02) csm_PositionLast = foot + ribbonAt(aPart.x, aPart.z, tall, uTimeLast) + vec3(aside.x, 0.0, aside.y);
      csm_Normal = normalize(csm_Normal + vec3(0.0, 1.1, 0.0)); // light comes from above, and through them
    #endif
  }
`;

const FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  varying vec3 vTint;
  varying vec4 vPart;
  varying float vGi;
  varying float vOwn;
  #define LEAF_TRANSMIT (vTint * (vPart.w > 0.5 && vPart.w < 1.5 ? 0.75 : 0.5))
  void main() {
    vec3 col = vTint;
    float petal = step(0.5, vPart.w) * step(vPart.w, 1.5);
    // Fine lines run up a petal, and no two flowers are quite the same colour.
    float lines = sin(vPart.y * 17.0 + vOwn * 9.0) * 0.5 + 0.5;
    col *= mix(1.0, mix(0.86, 1.04, lines), petal * smoothstep(0.05, 0.4, vPart.z));
    col *= mix(0.84, 1.12, fract(vOwn * 13.7));
    col = mix(col, col.brg * 0.4 + col * 0.6, petal * 0.35 * fract(vOwn * 5.1));
    // Little light reaches the foot of the plant.
    float deep = mix(0.3, 1.0, smoothstep(0.0, 0.8, vPart.x));
    csm_DiffuseColor = vec4(col * mix(deep, 1.0, 0.4), 1.0);
    csm_AO = 1.0 - deep * vGi;
    csm_Roughness = mix(mix(0.62, 0.5, petal), 0.22, step(2.5, vPart.w));
    csm_Metalness = 0.0;
  }
`;

interface Bed { geometry: THREE.InstancedBufferGeometry; mesh: THREE.Mesh; at: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute; room: number }

function createBed(kind: FlowerKind, variant: number, detail: number, material: THREE.Material): Bed {
  const plant = detail === 2 ? buildSpeck(kind) : buildFlower(kind, variant + 1, detail === 0), geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(plant.getIndex());
  for (const [name, a] of Object.entries(plant.attributes)) geometry.setAttribute(name, a);
  const { room } = DETAIL[detail];
  const make = () => new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4); // not "dynamic": three sends those again every frame, changed or not
  const at = make(), look = make();
  geometry.setAttribute('aAt', at); geometry.setAttribute('aLook', look);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  // One plant with no growth is always there, so the shader is compiled with everything else.
  geometry.instanceCount = 1;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData.cost = 'flowers';
  mesh.renderOrder = DRAW_ORDER.grassNear;
  mesh.frustumCulled = false; mesh.receiveShadow = true;
  mesh.castShadow = ((!!kind.bare || !!kind.fruit) && detail < 2) || ((kind.form === 'fan' || kind.form === 'laurel') && detail === 0); // on open sand a plant without a shadow floats
  return { geometry, mesh, at, look, room };
}

/** Every meadow flower around the player. Where they stand is `meadowFlowers`. */
export const FlowerField: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const share = useSettingsStore((s) => s.grassDensity);
  const { beds, materials } = useMemo(() => {
    const materials: THREE.Material[] = [];
    const beds = FLOWER_IDS.map((id) => {
      const kind: FlowerKind = FLOWERS[id];
      const material = litMaterial({
        baseMaterial: THREE.MeshStandardMaterial, vertexShader: kind.wet ? `#define WET\n${VERTEX}` : VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, roughness: 0.55, metalness: 0,
        uniforms: { uMeadowMap: { value: getMeadowMap() }, uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast, uRain: sharedUniforms.uRain, uBurns: burnUniform, uWear: { value: swardWear.texture }, uAsleep: { value: 0 } },
      });
      materials.push(material);
      return { kind, asleep: (material as unknown as { uniforms: Record<string, THREE.IUniform<number>> }).uniforms.uAsleep, sets: DETAIL.map((_d, detail) => Array.from({ length: detail === 2 ? 1 : VARIANTS }, (_, v) => createBed(kind, v, detail, material))) };
    });
    return { beds, materials };
  }, []);
  useEffect(() => () => { beds.forEach((b) => b.sets.flat().forEach((s) => s.geometry.dispose())); materials.forEach((m) => m.dispose()); }, [beds, materials]);
  useEffect(() => sownFlowers.bind(seed, worldType), [seed, worldType]);

  const last = useRef({ x: 1e9, z: 1e9, seen: '', wait: 0, night: -1 });
  useFrame(({ camera }, delta) => {
    const l = last.current, { x, z } = camera.position;
    // Dusk, rain and snow shut them, over half a minute or so.
    const want = Math.max(1 - THREE.MathUtils.smoothstep(sharedUniforms.uSunDir.value.y, -0.02, 0.16), Math.max(sharedUniforms.uRain.value, sharedUniforms.uSnowfall.value) * 0.8);
    l.night = l.night < 0 ? want : l.night + THREE.MathUtils.clamp(want - l.night, -delta / 25, delta / 25);
    for (const b of beds) b.asleep.value = l.night * b.kind.sleeps;

    l.wait -= delta;
    const seen = `${groundAtlas.version}|${woodShade.version}|${sownFlowers.version}|${liftedFlowers.version}|${taken.kept.version}|${builtGround.version}|${share}`, moved = Math.hypot(x - l.x, z - l.z);
    // Young ones are looked at again now and then: they grow.
    if (moved < 1.5 && (seen === l.seen || l.wait > 0) && (l.wait > -6 || !sownFlowers.growing)) return;
    if (l.wait > 0 && moved < 3) return;

    let fresh = PER_FRAME;
    const c0 = Math.floor((x - FAR) / CELL), c1 = Math.floor((x + FAR) / CELL), d0 = Math.floor((z - FAR) / CELL), d1 = Math.floor((z + FAR) / CELL);
    for (let cz = d0; cz <= d1; cz++) for (let cx = c0; cx <= c1; cx++) {
      // New ground: a few squares a frame, and the picture changes when all are known.
      if (!meadowFlowers.ready(cx, cz) && fresh-- > 0) meadowFlowers.cell(cx, cz);
    }
    if (fresh < 0) return;
    Object.assign(l, { x, z, seen, wait: 0.3 });
    const now = Date.now(), counts = beds.map((b) => b.sets.map((s) => s.map(() => 0)));
    for (let cz = d0; cz <= d1; cz++) for (let cx = c0; cx <= c1; cx++) {
      for (const f of meadowFlowers.cell(cx, cz)) {
        const d = Math.hypot(f.x - x, f.z - z);
        if (d > FAR) continue;
        const k = FLOWER_IDS.indexOf(f.kind), lod = d < DETAIL[0].to ? 0 : d < DETAIL[1].to ? 1 : 2, v = lod === 2 ? 0 : Math.floor(f.seed * 997) % VARIANTS;
        // They thin out with distance, more on lighter presets; what is left is drawn larger.
        if (lod && (f.seed * 61) % 1 > Math.max(0.35, Math.min(1, share)) * (1 - 0.55 * Math.max(0, d - 20) / (FAR - 20))) continue;
        const b = beds[k], bed = b.sets[lod][v], n = counts[k][lod][v];
        if (n >= bed.room) continue;
        const at = bed.at.array as Float32Array, look = bed.look.array as Float32Array, o = n * 4;
        at[o] = f.x; at[o + 1] = f.y; at[o + 2] = f.z; at[o + 3] = f.tall;
        look[o] = f.drawn ? f.drawn.way : (f.seed * 37) % 1 * 2.4 - 1.2 + (f.hand ? Math.PI * 4 : 0); look[o + 1] = f.seed; look[o + 2] = f.drawn ? f.drawn.pull : b.kind.fruit && isPicked(f, now) ? -f.age : f.age; look[o + 3] = f.light;
        counts[k][lod][v] = n + 1;
      }
    }
    beds.forEach((b, k) => b.sets.forEach((set, lod) => set.forEach((s, v) => {
      const n = counts[k][lod][v];
      if (n === 0) (s.look.array as Float32Array)[2] = (s.at.array as Float32Array)[3] = 0; // the one that is drawn then has no size
      s.geometry.instanceCount = Math.max(1, n);
      for (const a of [s.at, s.look]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * 4); a.needsUpdate = true; }
    })));
  });

  return <>{beds.flatMap((b) => b.sets.flat()).map((s, i) => <primitive key={i} object={s.mesh} />)}</>;
};
