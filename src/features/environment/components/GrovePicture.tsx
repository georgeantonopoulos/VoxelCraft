import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { GIFT } from '@features/grove/gifts';
import { body } from '@features/body/body';
import { gifted, useGroveStore } from '@state/GroveStore';
import { GRADE_FRAGMENT, gradeUniforms, type GradeUniform } from '@features/environment/effects/grade';
import { ExposureMeter } from '@features/environment/effects/ExposureMeter';
import { Picture } from '@core/render/picture';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { airBlock } from '@core/render/airBlock';
import { WATER_LEVEL } from '@/constants';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { riverSilt } from '@features/terrain/logic/waterFlow';

/** Seconds the restoration pulse takes to sweep across the screen. */
const PULSE_DURATION = 3.5;

const scratchSun = new THREE.Vector3();
const scratchForward = new THREE.Vector3();

export interface GrovePictureProps {
  aoEnabled: boolean;
  aoIntensity: number;
  bloomEnabled: boolean;
  bloomThreshold: number;
  bloomIntensity: number;
  exposureSurface: number;
  exposureCaveMax: number;
  exposureUnderwater: number;
  caOffset: number;
  vignetteDarkness: number;
  /** Direction toward the sun (shared, mutated by AtmosphereManager). */
  sunDirection?: THREE.Vector3;
  godRays?: boolean;
  godRaysIntensity?: number;
  filmGrain?: number;
  skipPost?: boolean;
}

interface GradeSink { setUniform(name: GradeUniform, value: number): void }
interface ShaftSink { sunUv: THREE.Vector2; shaftColor: THREE.Color; strength: number; aspect: number }

/** Every frame: exposure, vitality, night, restoration pulse and sun shafts, from the state of the world. */
function useLook(props: GrovePictureProps, grade: GradeSink, shafts: ShaftSink | null): void {
  const { exposureSurface, exposureCaveMax, exposureUnderwater, vignetteDarkness, sunDirection, godRaysIntensity = 0.55, filmGrain = 0.025 } = props;
  const smoothed = useMemo(() => ({ vitality: useGroveStore.getState().vitality, exposure: exposureSurface, breathless: 0, chilled: 0, hungry: 0 }), [grade]);

  useFrame((state, delta) => {
    const env = useEnvironmentStore.getState();
    const grove = useGroveStore.getState();
    const dt = Math.min(delta, 0.1);
    const aspect = state.size.width / Math.max(1, state.size.height);

    // Eye adaptation: brighter in caves, slightly darker underwater.
    const caveExposure = THREE.MathUtils.lerp(exposureSurface, exposureCaveMax, env.undergroundBlend);
    const sunY = sunDirection ? sunDirection.y : 1;
    const night = THREE.MathUtils.smoothstep(-sunY, -0.05, 0.25);
    const eyes = gifted('nightEyes') ? THREE.MathUtils.lerp(THREE.MathUtils.lerp(1, GIFT.night, night), GIFT.cave, env.undergroundBlend) : 1;
    const targetExposure = THREE.MathUtils.lerp(caveExposure, exposureUnderwater, env.underwaterBlend) * eyes;
    smoothed.exposure = THREE.MathUtils.damp(smoothed.exposure, targetExposure, 2.5, dt);
    smoothed.vitality = THREE.MathUtils.damp(smoothed.vitality, grove.vitality, 0.6, dt);

    const sinceRestore = (performance.now() - grove.lastRestoreAt) / 1000;
    let pulse = 0;
    let pulseRadius = 0;
    if (sinceRestore >= 0 && sinceRestore < PULSE_DURATION) {
      const t = sinceRestore / PULSE_DURATION;
      pulse = Math.min(1, sinceRestore * 6) * (1 - t) * (1 - t);
      pulseRadius = t * 1.4;
    }

    grade.setUniform('uExposure', smoothed.exposure);
    grade.setUniform('uVitality', smoothed.vitality);
    grade.setUniform('uUnderwater', env.underwaterBlend);
    grade.setUniform('uNight', night * (1 - env.undergroundBlend)); // a cave looks the same at any hour
    grade.setUniform('uCave', env.undergroundBlend);
    // Eased: a hot meal or a fire is felt over a moment, not at a stroke. The dark of each heartbeat is not.
    smoothed.breathless = THREE.MathUtils.damp(smoothed.breathless, body.breathless, 3, dt);
    smoothed.chilled = THREE.MathUtils.damp(smoothed.chilled, body.chilled, 1.2, dt);
    smoothed.hungry = THREE.MathUtils.damp(smoothed.hungry, body.hungry, 0.8, dt);
    grade.setUniform('uBreathless', Math.min(1, smoothed.breathless * (0.72 + 0.28 * body.beat)));
    grade.setUniform('uChilled', smoothed.chilled);
    grade.setUniform('uHungry', smoothed.hungry);
    grade.setUniform('uPulse', pulse);
    grade.setUniform('uPulseRadius', pulseRadius);
    grade.setUniform('uVignette', vignetteDarkness + env.underwaterBlend * 0.15 + env.undergroundBlend * 0.15);
    grade.setUniform('uGrain', filmGrain);
    grade.setUniform('uAspect', aspect);
    grade.setUniform('uSeed', (state.clock.elapsedTime * 60) % 1000);

    if (shafts && sunDirection) {
      const cam = state.camera;
      scratchSun.copy(cam.position).addScaledVector(sunDirection, 1000).project(cam);
      cam.getWorldDirection(scratchForward);
      const facing = THREE.MathUtils.smoothstep(scratchForward.dot(sunDirection), 0.05, 0.45);
      const onScreen = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(scratchSun.x), Math.abs(scratchSun.y)), 1.1, 1.8);
      const daylight = THREE.MathUtils.smoothstep(sunY, -0.02, 0.12);
      const occluded = (1 - env.underwaterBlend) * THREE.MathUtils.lerp(1, 0.35, env.undergroundBlend);
      shafts.sunUv.set(scratchSun.x * 0.5 + 0.5, scratchSun.y * 0.5 + 0.5);
      shafts.strength = godRaysIntensity * facing * onScreen * daylight * occluded;
      shafts.aspect = aspect;
      // Low sun → warmer, deeper shafts.
      const golden = 1 - THREE.MathUtils.smoothstep(sunY, 0.05, 0.45);
      shafts.shaftColor.setRGB(1.0, 0.88 - golden * 0.2, 0.68 - golden * 0.3);
    }
  });
}

/** Draws every frame (`core/render/picture.ts`), with a look that follows the state of the world. */
export const GrovePicture: React.FC<GrovePictureProps> = (props) => {
  const { aoIntensity, skipPost = false } = props;
  // The materials write what the picture is built from, so it cannot be left out: without extras it only builds up and grades.
  const aoEnabled = props.aoEnabled && !skipPost, bloomEnabled = props.bloomEnabled && !skipPost, godRays = !!props.godRays && !skipPost;
  const grade = useMemo(() => {
    const uniforms = gradeUniforms();
    return { uniforms, setUniform: (name: GradeUniform, value: number) => { uniforms[name].value = value; } };
  }, []);
  const picture = useMemo(
    () => new Picture({ ao: aoEnabled ? aoIntensity : 0, shafts: godRays, glow: bloomEnabled ? 0.045 : 0 }, GRADE_FRAGMENT, grade.uniforms, new ExposureMeter()),
    [aoEnabled, aoIntensity, godRays, bloomEnabled, grade],
  );
  useEffect(() => {
    (window as unknown as { __picture?: Picture }).__picture = picture;
    return () => picture.dispose();
  }, [picture]);
  useLook(props, grade, picture.sun);
  useFrame(({ gl: renderer, scene, camera }, dt) => {
    // The eye crosses the surface at once: no fade, or the bed shows as dry land for a hand's breadth.
    const { x, y, z } = camera.position, wet = terrainRuntime.depthOfEye(x, y, z) > 0 ? 1 : 0, { water } = picture;
    picture.fringe = wet * 0.0015;
    water.wet = sharedUniforms.uEyeWet.value = wet;
    if (wet > 0) {
      water.top = WATER_LEVEL;
      water.silt = riverSilt(x, z);
      water.key.copy(sharedUniforms.uKeyLight.value);
      water.cloudy = sharedUniforms.uOvercast.value;
      water.sky.copy(sharedUniforms.uSkyTop.value).multiplyScalar(1.25);
      water.sun.set(airBlock.sun.x, airBlock.sun.y, airBlock.sun.z); // the moon at night, as for the surface
    }
    picture.render(renderer, scene, camera as THREE.PerspectiveCamera, dt);
  }, 1);
  return null;
};
