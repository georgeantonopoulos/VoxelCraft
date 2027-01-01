import { GIFT } from '@features/grove/gifts';
import { gpuEngine } from '@core/gpu/gpu';
import { gifted, useGroveStore } from '@state/GroveStore';
import { waterWaves } from '@core/render/waterWaves';
import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { calculateOrbitAngle, getOrbitOffset, skyClock } from '@core/graphics/celestial';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { landColour } from '@features/environment/logic/landColour';
import { auroraAt, coldness, nightOf } from '@features/environment/logic/aurora';
import { visits } from '@features/visitors/visits';
import type { Dressed } from '@features/visitors/visitor';
import { WANDERERS, wandererAt, wanderersFor, type Wanderer } from '@features/environment/logic/wanderers';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { canopyAt } from '@features/environment/logic/canopy';
import { focusOf } from '@core/render/focus';
import { airBlock } from '@core/render/airBlock';
import { SUN_ILLUMINANCE, skyRadiance, sunTransmittance } from '@core/render/atmosphereModel';
import { shaderMaterial } from '@core/render/materials';
import { BounceKeeper } from '@features/environment/logic/bounceKeeper';
import { SKY_LOOKUP_GLSL, SkyRenderer, type SkyState } from '@core/render/skyRenderer';

/**
 * Sky, sun, moon and air.
 *
 * One physical model (`core/render/atmosphereModel`) gives the sky, the colour
 * of sunlight, the haze between things and the light the sky throws on the
 * land (image based, `scene.environment`), so they always agree.
 *
 * The brightest body in the sky (sun by day, moon by night) is the key light.
 * It owns four shadow maps: three cascades and one looking straight down that
 * measures open sky (see core/render/airAndSun.ts).
 */

/** Moonlight relative to the sun: far brighter than real, so nights can be played. */
const MOON_ILLUMINANCE = 0.08;
/** How much more the night sky lights the shade than it would: eyes used to the dark see into it. The sky itself stays as it is. */
const NIGHT_SHADE = 5;
/** The glow round the player underground: enough to feel the walls by, a flame shows the rest. */
const CAVE_GLOW = 0.12;
/** Light of the northern lights at their strongest, in the sky's own measure. */
const AURORA_LIGHT = 0.075;
/** For looking at them at any time: `__aurora.set(0..1, reach?)`, `set(null)` gives them back to the night. */
const auroraDebug = { held: null as number | null, reach: 1, now: { strength: 0, reach: 0, night: 0, hour: 0, cold: 0 } };
if (typeof window !== 'undefined') {
  (window as unknown as { __aurora: unknown }).__aurora = {
    set: (strength: number | null, reach = 1) => { auroraDebug.held = strength; auroraDebug.reach = reach; },
    get: () => ({ ...auroraDebug.now }),
  };
}
/** For looking at the wandering lights at any time: `__wanderers.set(3)`, `set(null)` gives them back to the hollows awake. */
const wanderDebug = { held: null as number | null, on: false, now: [] as Wanderer[] };
if (typeof window !== 'undefined') {
  (window as unknown as { __wanderers: unknown }).__wanderers = {
    set: (count: number | null) => { wanderDebug.held = count; },
    get: () => (wanderDebug.on ? wanderDebug.now : []).filter((l) => l.light > 0).map((l) => ({ ...l })),
  };
}
/** Another dance each time the game is loaded. */
const DANCE = Math.floor(Math.random() * 1e9);
/** Image based light left when the camera is deep underground. */
const SKY_LIGHT_CAVE = 0.03;
/** Distance of the shadow cameras from what they look at; they see twice as far. */
const SHADOW_DISTANCE = 300;

interface Cascade { half: number; size: number; every: number; ahead: number }
/** Near, middle, far, and the sky-occlusion map (from straight above). */
/** Films have time: `most = 1` draws every shadow map for every picture. */
const pace = { most: Infinity };
(globalThis as unknown as { __shadowPace?: typeof pace }).__shadowPace = pace;
const CASCADES: Cascade[] = [
  { half: 11, size: 2048, every: 2, ahead: 0.72 },
  { half: 42, size: 2048, every: 5, ahead: 0.62 },
  { half: 150, size: 2048, every: 17, ahead: 0.5 },
  { half: 40, size: 1024, every: 13, ahead: 0.4 },
];

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = p.xyww; // on the far plane, behind everything
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSun;
  uniform vec3 uSunColor;
  uniform vec3 uMoon;
  uniform vec3 uMoonColor;
  uniform float uStars;
  uniform float uTime;
  uniform float uOpen;
  uniform vec4 uWander[${WANDERERS.most}]; // the wandering lights: where, and how bright
  uniform vec3 uWandered[${WANDERERS.most}]; // where they were a frame ago
  uniform vec4 uWanderTint[${WANDERERS.most}]; // its colour, and how large it stands there
  uniform float uWanderers;
  uniform vec4 uVeil; // colour of the air, and how much of what falls hangs between here and the sky
  varying vec3 vDir;
  ${SKY_LOOKUP_GLSL}
  vec3 h3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
  }
  float vn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float r = 0.0;
    for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) for (int z = 0; z < 2; z++) {
      vec3 g = vec3(float(x), float(y), float(z));
      vec3 w = mix(1.0 - f, f, g);
      r += w.x * w.y * w.z * h3(i + g).x;
    }
    return r;
  }
  vec3 stars(vec3 d) {
    vec3 c = vec3(0.0);
    for (int l = 0; l < 2; l++) {
      float n = l == 0 ? 95.0 : 210.0;
      vec3 p = d * n, id = floor(p);
      vec3 r = h3(id + float(l) * 71.0);
      vec3 q = fract(p) - 0.5 - (r - 0.5) * 0.6;
      float mag = pow(fract(r.x * 57.3), l == 0 ? 14.0 : 7.0);
      float tw = 0.75 + 0.25 * sin(uTime * (2.0 + r.y * 4.0) + r.z * 40.0);
      vec3 tint = mix(vec3(1.0, 0.78, 0.58), vec3(0.68, 0.8, 1.0), r.y);
      c += tint * mag * tw * exp(-dot(q, q) * (l == 0 ? 120.0 : 60.0)) * (l == 0 ? 0.6 : 0.12);
    }
    float band = exp(-pow(dot(d, normalize(vec3(0.5, 0.42, -0.76))) * 3.6, 2.0));
    float dust = vn(d * 6.0) * 0.6 + vn(d * 17.0) * 0.4;
    return c + vec3(0.62, 0.66, 0.85) * band * smoothstep(0.35, 0.8, dust) * 0.0035;
  }
  // Like stars, only steadier. A fast one is drawn along the way it went since the last frame;
  // a: how little of the last frames may be kept there, or a dart leaves a line behind (fleeting, see motion.ts).
  vec4 wanderers(vec3 d) {
    vec4 c = vec4(0.0);
    for (int i = 0; i < ${WANDERERS.most}; i++) {
      vec3 way = uWander[i].xyz - uWandered[i], q = d - uWandered[i];
      vec3 off = q - way * clamp(dot(q, way) / max(dot(way, way), 1e-10), 0.0, 1.0);
      float called = clamp((uWanderTint[i].w - 1.0) * 0.7, 0.0, 1.0); // one that heard the shell shows its colour
      float r2 = dot(off, off) / (uWanderTint[i].w * uWanderTint[i].w);
      c.rgb += uWanderTint[i].rgb * uWander[i].w * (mix(1.6, 0.8, called) * exp(-r2 * 330000.0) + mix(0.03, 0.2, called) * exp(-r2 * mix(25000.0, 40000.0, called)));
      c.a = max(c.a, min(1.0, uWander[i].w * 20.0) * smoothstep(0.0003, 0.002, length(way)) * min(1.0, 4.0 * exp(-r2 * 25000.0)));
    }
    return c;
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 up = normalize(vec3(d.x, max(d.y, 0.0), d.z));
    vec4 cl = skyClouds(up);
    vec3 col = skyClear(up);
    float mist = smoothstep(0.0, 0.22, d.y);
    if (uStars > 0.001) col += stars(d) * uStars * mist / (1.0 + col.g * 60.0); // the small ones drown in the northern lights
    float fleeting = 0.0;
    if (uWanderers > 0.001) {
      vec4 lights = wanderers(d);
      col += lights.rgb * uWanderers * mist;
      fleeting = lights.a;
    }
    // Sun disc with darker limb; the glow around it comes from the air itself.
    float cs = dot(d, uSun);
    float disc = smoothstep(0.999955, 0.99997, cs);
    float limb = sqrt(clamp((cs - 0.999955) / 0.000045, 0.0, 1.0));
    col += uSunColor * disc * mix(0.45, 1.0, limb) * 260.0;
    float cm = dot(d, uMoon);
    if (cm > 0.99975) {
      vec3 mx = normalize(cross(uMoon, vec3(0.13, 1.0, 0.05))), my = cross(mx, uMoon);
      vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.0150;
      float r2 = dot(q, q);
      if (r2 < 1.0) {
        vec3 n = vec3(q, sqrt(1.0 - r2));
        float sea = smoothstep(0.42, 0.62, vn(n * 2.3 + 4.0) * 0.65 + vn(n * 5.1) * 0.35);
        float crater = vn(n * 13.0) * 0.5 + vn(n * 29.0) * 0.5;
        float lit = smoothstep(-0.1, 0.35, dot(n, normalize(vec3(-0.55, 0.25, 0.75))));
        col += uMoonColor * mix(1.0, 0.5, sea) * (0.72 + 0.5 * crater) * lit * smoothstep(1.0, 0.94, r2);
      }
    }
    col = col * cl.a + cl.rgb;
    // Through rain or snow one sees no further up than along the ground: the hills melt into the sky.
    col = mix(col, uVeil.rgb, uVeil.a * mix(1.0, 0.55, smoothstep(0.05, 0.7, d.y)));
    gl_FragColor = vec4(col * uOpen, fleeting);
  }
`;

interface AtmosphereProps {
  sunDirection: THREE.Vector3;
  /** Artistic multipliers around 1. */
  sunIntensityMul: number;
  ambientIntensityMul: number;
  moonIntensityMul: number;
  /** Air thickness, 1 = a clear day with ~2.5 km of view. */
  hazeAmount: number;
  orbitConfig: { radius: number; speed: number; offset: number };
}

export const AtmosphereManager: React.FC<AtmosphereProps> = ({ sunDirection, sunIntensityMul, ambientIntensityMul, moonIntensityMul, hazeAmount, orbitConfig }) => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const lights = useRef<THREE.Group>(null);
  const targets = useMemo(() => CASCADES.map(() => new THREE.Object3D()), []);
  const sky = useMemo(() => new SkyRenderer(gl), [gl]);
  const bounce = useMemo(() => new BounceKeeper(), []);
  useEffect(() => bounce.attend(), [bounce]);

  const state = useMemo<SkyState>(() => ({
    sun: new THREE.Vector3(0, 1, 0), moon: new THREE.Vector3(0, -1, 0), moonIlluminance: 0, mie: 1,
    key: new THREE.Vector3(0, 1, 0), keyColor: new THREE.Color(), ambientTop: new THREE.Color(), ambientLow: new THREE.Color(),
    ground: new THREE.Color(), cover: 0.4, rain: 0,
  }), []);

  const domeUniforms = useMemo(() => ({
    ...sky.uniforms,
    uSun: { value: state.sun }, uSunColor: { value: new THREE.Color() },
    uMoon: { value: state.moon }, uMoonColor: { value: new THREE.Color() },
    uStars: { value: 0 }, uTime: { value: 0 }, uOpen: { value: 1 },
    uWander: { value: Array.from({ length: WANDERERS.most }, () => new THREE.Vector4(0, 1, 0, 0)) }, uWandered: { value: Array.from({ length: WANDERERS.most }, () => new THREE.Vector3(0, 1, 0)) }, uWanderTint: { value: Array.from({ length: WANDERERS.most }, () => new THREE.Vector4(0.86, 0.95, 1, 1)) }, uWanderers: { value: 0 },
    uVeil: { value: new THREE.Vector4() },
  }), [sky, state]);

  const domeMaterial = useMemo(() => shaderMaterial({
    side: THREE.BackSide, fleeting: true, depthWrite: false, fog: false, toneMapped: false, uniforms: domeUniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT,
  }), [domeUniforms]);

  const work = useMemo(() => ({
    offset: new THREE.Vector3(), forward: new THREE.Vector3(), centre: new THREE.Vector3(), dir: new THREE.Vector3(),
    right: new THREE.Vector3(), up: new THREE.Vector3(), a: new THREE.Color(), b: new THREE.Color(),
    sunColor: new THREE.Color(), moonColor: new THREE.Color(), lastSun: new THREE.Vector3(0, -2, 0),
    lastSky: -Infinity, lastEnv: -Infinity, lastCanopy: -Infinity, canopy: 0, lastCover: -1, frame: 0, started: false,
    wanderers: Array.from({ length: WANDERERS.most }, (): Wanderer => ({ x: 0, y: 1, z: 0, light: 0, visit: NaN })), shown: 0, lastWander: 0,
    /** As they would wander had nobody called. */
    wild: Array.from({ length: WANDERERS.most }, (): Wanderer => ({ x: 0, y: 1, z: 0, light: 0, visit: NaN })), dressed: { x: 0, y: 1, z: 0, light: 0, tint: [1, 1, 1], size: 1, stays: false } as Dressed, stayed: [] as boolean[],
    cold: -1, lastCold: -Infinity, coldNow: 0,
    land: [0, 0, 0], landNow: [0, 0, 0], landAt: [NaN, NaN], landAsked: 0,
    keyDir: new THREE.Vector3(0, 1, 0), snapped: new THREE.Vector3(0, -2, 0),
  }), []);

  useEffect(() => () => { scene.environment = null; sky.dispose(); }, [scene, sky]);

  useLayoutEffect(() => {
    const engine = gpuEngine();
    if (!lights.current) return undefined;
    const world = scene as unknown as { fogNode?: unknown };
    world.fogNode = engine.createAir();
    const drop = engine.createSun(lights.current.children as never);
    return () => { world.fogNode = undefined; drop(); };
  }, [scene]);

  useFrame(({ clock, camera, size }, delta) => {
    frameProfiler.begin('atmosphere');
    const w = work;
    const t = clock.elapsedTime;
    const { undergroundBlend, underwaterBlend } = useEnvironmentStore.getState();
    const overcast = sharedUniforms.uOvercast.value;
    // Snow hides more of the distance than rain; neither falls in a cave.
    const rain = (sharedUniforms.uRain.value + sharedUniforms.uSnowfall.value * 3) * (1 - THREE.MathUtils.smoothstep(undergroundBlend, 0.15, 0.75));

    // --- Where the sun and moon are ---
    const angle = calculateOrbitAngle(t + skyClock.ahead, orbitConfig.speed, orbitConfig.offset);
    getOrbitOffset(state.sun, angle, orbitConfig.radius, 0, 0).normalize();
    getOrbitOffset(state.moon, angle + Math.PI, orbitConfig.radius, 0, 0).normalize();
    // The two never share the exact opposite path: the moon rides a little higher.
    state.moon.y += 0.12;
    state.moon.normalize();
    sunDirection.copy(state.sun);
    state.mie = 1.0 + hazeAmount * 0.6 + rain * 1.5;

    // --- What the air does to the light (a few times a second is plenty) ---
    const jumped = w.lastSun.dot(state.sun) < 0.9995;
    const skyDue = jumped || t - w.lastSky > 0.4 || t < w.lastSky;
    if (skyDue) {
      w.lastSky = t;
      w.lastSun.copy(state.sun);
      sunTransmittance(state.sun, state.mie, w.sunColor).multiplyScalar(SUN_ILLUMINANCE);
      sunTransmittance(state.moon, state.mie, w.moonColor);
      const nightness = 1 - THREE.MathUtils.smoothstep(state.sun.y, -0.12, 0.02);
      state.moonIlluminance = MOON_ILLUMINANCE * nightness * moonIntensityMul;
      w.moonColor.multiplyScalar(state.moonIlluminance);
      w.moonColor.r *= 0.86; w.moonColor.b *= 1.16;

      const moonIsKey = state.sun.y < -0.03;
      w.keyDir.copy(moonIsKey ? state.moon : state.sun);
      state.key.copy(w.keyDir);
      if (state.key.y < 0.02) { state.key.y = 0.02; state.key.normalize(); }
      state.keyColor.copy(moonIsKey ? w.moonColor : w.sunColor);

      // Sky colours the clouds, haze and ground are lit by.
      const look = (x: number, y: number, z: number, out: THREE.Color) => {
        w.dir.set(x, y, z).normalize();
        skyRadiance(w.dir, state.sun, state.mie, out).multiplyScalar(SUN_ILLUMINANCE);
        if (state.moonIlluminance > 0) {
          skyRadiance(w.dir, state.moon, state.mie, w.b);
          out.r += w.b.r * state.moonIlluminance; out.g += w.b.g * state.moonIlluminance; out.b += w.b.b * state.moonIlluminance;
        }
        out.r += 0.00035; out.g += 0.0005; out.b += 0.001;
        return out;
      };
      const kx = w.keyDir.x, kz = w.keyDir.z, kl = Math.hypot(kx, kz) || 1;
      look(-kz / kl, 1.2, kx / kl, state.ambientTop);
      look(-kx / kl, 0.06, -kz / kl, w.a);
      const side = look(-kz / kl, 0.05, kx / kl, new THREE.Color()).lerp(w.a, 0.5);
      const toward = look(kx / kl, 0.06, kz / kl, new THREE.Color());

      // Under thick cloud all of it turns to one soft grey.
      const flat = (c: THREE.Color, k: number, dim: number) => {
        const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
        c.lerp(w.b.setRGB(l * 0.96, l, l * 1.05), k).multiplyScalar(1 - k * (1 - dim));
      };
      flat(side, overcast * 0.9, 0.85);
      flat(toward, overcast * 0.95, 0.5);
      airBlock.haze.set(side.r, side.g, side.b, 0);
      airBlock.glow.set(Math.max(0, toward.r - side.r), Math.max(0, toward.g - side.g), Math.max(0, toward.b - side.b), 0.72);

      const sunUp = Math.max(w.keyDir.y, 0) * (1 - overcast * 0.9);
      const skyIrr = state.ambientTop;
      // The land throws light back in its own colour: under snow and sand, whatever stands there is lit from below.
      const { x, z } = camera.position, moved = Math.hypot(x - w.landAt[0], z - w.landAt[1]);
      if (!(moved < 5) || Math.abs(t - w.landAsked) > 4) { w.landAt = [x, z]; w.landAsked = t; w.landNow = landColour(x, z); }
      const k = moved < 60 && w.started ? 0.06 : 1; // slowly: the sky's light is only made anew every few seconds
      w.land.forEach((v, i) => { w.land[i] = v + (w.landNow[i] - v) * k; });
      state.ground.setRGB(
        w.land[0] * (state.keyColor.r * sunUp / Math.PI + skyIrr.r * 1.2),
        w.land[1] * (state.keyColor.g * sunUp / Math.PI + skyIrr.g * 1.2),
        w.land[2] * (state.keyColor.b * sunUp / Math.PI + skyIrr.b * 1.2),
      );
      state.ambientLow.copy(state.ground).lerp(side, 0.35);
      sharedUniforms.uSkyTop.value.copy(state.ambientTop);
      sharedUniforms.uSkyBottom.value.copy(side);
      if (scene.fog) scene.fog.color.copy(side).multiplyScalar(1 - undergroundBlend * 0.97);
      sky.updateAir(state);
    }

    // --- Northern lights: on clear nights over cold land ---
    const { night, hour } = nightOf(angle);
    if (hour > 0 || w.cold < 0) {
      if (t - w.lastCold > 1 || t < w.lastCold) {
        w.lastCold = t;
        w.coldNow = coldness(BiomeManager.getGround(camera.position.x, camera.position.z).climate.temp);
      }
      w.cold = w.cold < 0 || jumped ? w.coldNow : w.cold + (w.coldNow - w.cold) * (1 - Math.exp(-Math.min(delta, 0.1) / 8));
    }
    const show = auroraAt(BiomeManager.getSeed(), night, hour, overcast, Math.max(0, w.cold));
    const shown = auroraDebug.held ?? show.strength;
    const reach = auroraDebug.held === null ? show.reach : auroraDebug.reach;
    auroraDebug.now = { strength: shown, reach, night, hour, cold: w.cold };
    sky.updateAurora(Math.pow(shown, 0.7) * AURORA_LIGHT, reach, t, ((night % 97) + 97) % 97);

    // --- Clouds and the light of the whole sky ---
    state.cover = THREE.MathUtils.lerp(0.26 - 0.13 * shown, 0.97, overcast); // a fine show has a fine sky
    state.rain = Math.max(Math.min(1, rain), overcast * 0.6);
    if (!w.started || jumped || Math.abs(state.cover - w.lastCover) > 0.2) {
      sky.rebuildClouds(state);
      w.lastCover = state.cover;
      w.lastEnv = -Infinity;
    } else {
      sky.stepClouds(state, Math.min(delta, 0.1));
      w.lastCover += (state.cover - w.lastCover) * 0.02;
    }
    if (t - w.lastEnv > 2.5 || t < w.lastEnv) {
      w.lastEnv = t;
      scene.environment = sky.updateEnvironment(state);
      bounce.skyHolds(state.ground);
    }
    w.started = true;
    const dimmed = THREE.MathUtils.lerp(1, SKY_LIGHT_CAVE, THREE.MathUtils.smoothstep(undergroundBlend, 0.05, 0.95));
    const wide = 1 - THREE.MathUtils.smoothstep(state.sun.y, -0.25, -0.03);
    const skyGain = ambientIntensityMul * (1 - underwaterBlend * 0.35) * THREE.MathUtils.lerp(1, NIGHT_SHADE, wide);
    scene.environmentIntensity = dimmed * skyGain;

    // --- Dome ---
    domeUniforms.uTime.value = t;
    domeUniforms.uSunColor.value.copy(w.sunColor);
    domeUniforms.uMoonColor.value.setRGB(0.95, 0.93, 0.86).multiplyScalar(0.16 * THREE.MathUtils.lerp(1.6, 1, THREE.MathUtils.smoothstep(-state.sun.y, -0.1, 0.2)));
    domeUniforms.uStars.value = (1 - THREE.MathUtils.smoothstep(state.sun.y, -0.3, -0.08)) * 0.55;
    // The lights that are no stars: they come out with the stars, one after another.
    const many = wanderDebug.held ?? wanderersFor(useGroveStore.getState().progression.stats.hollowsRestored);
    const step = t - w.lastWander;
    w.lastWander = t;
    w.shown = domeUniforms.uStars.value === 0 ? 0 : many < w.shown ? many : Math.min(many, w.shown + Math.min(Math.max(step, 0), 0.1) / 4);
    domeUniforms.uWanderers.value = w.shown > 0 ? domeUniforms.uStars.value : 0;
    visits.tick(t);
    if (domeUniforms.uWanderers.value > 0) w.wanderers.forEach((l, i) => {
      const { visit } = l;
      wandererAt(BiomeManager.getSeed() ^ DANCE, i, t, l).light *= THREE.MathUtils.clamp(w.shown - i, 0, 1);
      Object.assign(w.wild[i], l);
      // One that hears the shell stands still in another colour.
      const d = visits.guests.dress(i, l, t, w.dressed);
      l.x = d.x; l.y = d.y; l.z = d.z; l.light = d.light;
      domeUniforms.uWanderTint.value[i].set(d.tint[0], d.tint[1], d.tint[2], d.size);
      const now = domeUniforms.uWander.value[i], before = domeUniforms.uWandered.value[i];
      if (l.visit === visit && w.stayed[i] === d.stays && step > 0 && step < 0.25) before.set(now.x, now.y, now.z); else before.set(l.x, l.y, l.z);
      w.stayed[i] = d.stays;
      now.set(l.x, l.y, l.z, l.light);
    });
    wanderDebug.on = domeUniforms.uWanderers.value > 0;
    wanderDebug.now = w.wanderers;
    visits.sky(t, wanderDebug.on ? w.wild : [], domeUniforms.uStars.value === 0);
    domeUniforms.uOpen.value = 1 - THREE.MathUtils.smoothstep(undergroundBlend, 0.7, 1) * 0.6;

    const veil = 1 - (1 - sharedUniforms.uRain.value * 0.75) * (1 - Math.min(1, sharedUniforms.uSnowfall.value * 1.3) * 0.97);
    domeUniforms.uVeil.value.set(airBlock.haze.x, airBlock.haze.y, airBlock.haze.z, veil);

    // --- Air ---
    const cave = THREE.MathUtils.smoothstep(undergroundBlend, 0.15, 0.75);
    airBlock.sun.set(w.keyDir.x, w.keyDir.y, w.keyDir.z, 1 - cave * 0.97);
    const biomeAir = sharedUniforms.uBiomeFogDensityMul.value;
    const morning = 1 - THREE.MathUtils.smoothstep(Math.abs(state.sun.y), 0.06, 0.42);
    airBlock.haze.w = (0.75 + hazeAmount) * biomeAir * (1 + rain * 5 + overcast * 0.8) / 620;
    airBlock.shape.set(1 / 170, 4.5, (0.0006 + morning * 0.0042 + rain * 0.003) * sharedUniforms.uBiomeFogHeightMul.value, 1 / 11);
    airBlock.tint.w = t;
    airBlock.sky.set(0.88, Math.min(1, rain), overcast, w.frame % 1024);
    if (t - w.lastCanopy > 0.3 || t < w.lastCanopy) {
      w.canopy = canopyAt(camera.position.x, camera.position.y, camera.position.z);
      if (w.lastCanopy === -Infinity || jumped) airBlock.shade.x = w.canopy;
      w.lastCanopy = t;
    }
    airBlock.shade.x += (w.canopy - airBlock.shade.x) * (1 - Math.exp(-Math.min(delta, 0.1) * 1.5));
    airBlock.shade.z = 1 - 0.8 * airBlock.shade.x;
    airBlock.view.set(size.width, size.height, CASCADES[2].half, undergroundBlend);

    // Keeper's glow: enough to read a cave wall a few metres away.
    const caveGlow = THREE.MathUtils.smoothstep(undergroundBlend, 0.25, 0.85);
    const nightGlow = (1 - THREE.MathUtils.smoothstep(state.sun.y, -0.3, -0.05)) * 0.02;
    const nightEyes = gifted('nightEyes');
    sharedUniforms.uPlayerGlow.value = Math.max(caveGlow * CAVE_GLOW, nightGlow) * (nightEyes ? GIFT.glow : 1);
    sharedUniforms.uPlayerGlowReach.value = nightEyes ? GIFT.glowReach : 1;

    // --- Key light and its shadow maps ---
    const group = lights.current;
    if (group) {
      // The shadows' sun moves in small steps, so still shadows do not crawl.
      if (w.snapped.dot(w.keyDir) < 0.9999985) w.snapped.copy(w.keyDir);
      const cloudDim = 1 - 0.93 * THREE.MathUtils.smoothstep(overcast, 0.1, 0.9);
      camera.getWorldDirection(w.forward);
      const flat = Math.hypot(w.forward.x, w.forward.z) || 1;
      CASCADES.forEach((c, i) => {
        const light = group.children[i] as THREE.DirectionalLight;
        if (i === 0) {
          light.color.copy(state.keyColor);
          light.intensity = cloudDim * sunIntensityMul * (1 - underwaterBlend * 0.5);
          sharedUniforms.uKeyLight.value.copy(state.keyColor).multiplyScalar(cloudDim * sunIntensityMul);
        }
        const shadow = light.shadow;
        shadow.autoUpdate = false;
        const fresh = !shadow.map;
        const due = fresh || jumped || (w.frame + i * 3) % Math.min(c.every, pace.most) === 0;
        if (!due) return;
        const texel = (2 * c.half) / c.size;
        const dir = i === 3 ? w.offset.set(0, 1, 0.0001).normalize() : w.offset.copy(w.snapped);
        if (dir.y < 0.02) { dir.y = 0.02; dir.normalize(); }
        const reach = c.half * c.ahead;
        w.centre.set(camera.position.x + (w.forward.x / flat) * reach, camera.position.y + (i === 3 ? 0 : w.forward.y * reach * 0.5), camera.position.z + (w.forward.z / flat) * reach);
        // Snap to whole shadow texels across the light's view, or edges shimmer.
        w.right.crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize();
        w.up.crossVectors(dir, w.right);
        const sx = w.centre.dot(w.right), sy = w.centre.dot(w.up);
        w.centre.addScaledVector(w.right, Math.round(sx / texel) * texel - sx).addScaledVector(w.up, Math.round(sy / texel) * texel - sy);
        targets[i].position.copy(w.centre);
        light.position.copy(w.centre).addScaledVector(dir, SHADOW_DISTANCE);
        targets[i].updateMatrixWorld();
        light.updateMatrixWorld();
        shadow.needsUpdate = true;
      });
      airBlock.cascade.fromArray(CASCADES.map((c) => (2 * c.half) / c.size));
    }
    const near = focusOf(camera);
    airBlock.eye.set(near.x, near.y, near.z, airBlock.eye.w);
    bounce.update(gl, {
      at: near, jumped, dt: Math.min(delta, 0.1), dimmed, skyGain, night: wide, way: w.snapped, sun: sharedUniforms.uKeyLight.value, sky: state.ambientTop, ground: state.ground,
      wide: (group?.children[2] as THREE.DirectionalLight | undefined)?.shadow,
    });
    waterWaves.update(gl, t);
    w.frame++;
    frameProfiler.end('atmosphere');
  });

  return (
    <>
      {/* Only switches fog on: airAndSun.ts replaces what it does. */}
      <fog attach="fog" args={['#87CEEB', 1, 5000]} />
      <group ref={lights}>
        {CASCADES.map((c, i) => (
          <directionalLight
            key={i}
            castShadow
            intensity={0}
            target={targets[i]}
            shadow-bias={-((2 * c.half) / c.size) * (i === 2 ? 1.4 : 0.9) / (2 * SHADOW_DISTANCE) - 0.00001}
            shadow-normalBias={((2 * c.half) / c.size) * 1.6}
            shadow-mapSize={[c.size, c.size]}
            shadow-camera-near={1}
            shadow-camera-far={1 + 2 * SHADOW_DISTANCE}
            shadow-camera-left={-c.half}
            shadow-camera-right={c.half}
            shadow-camera-top={c.half}
            shadow-camera-bottom={-c.half}
          />
        ))}
      </group>
      {targets.map((o, i) => <primitive key={i} object={o} />)}
      <mesh frustumCulled={false} renderOrder={1000}>
        <icosahedronGeometry args={[1, 4]} />
        <primitive object={domeMaterial} attach="material" />
      </mesh>
    </>
  );
};
