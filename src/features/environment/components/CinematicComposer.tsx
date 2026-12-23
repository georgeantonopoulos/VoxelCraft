import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { EffectComposer, Bloom, N8AO, ChromaticAberration, SMAA } from '@react-three/postprocessing';
import type { EffectComposer as EffectComposerImpl } from 'postprocessing';
import { useEnvironmentStore } from '@state/EnvironmentStore';
import { useGroveStore } from '@state/GroveStore';
import { GRADE_FRAGMENT, GroveGradeEffect, gradeUniforms, SunShaftsEffect, ScrubEffect, type GradeUniform } from '@features/environment/effects/GroveEffects';
import { ExposureMeter } from '@features/environment/effects/ExposureMeter';
import { Picture } from '@core/render/picture';

/** Seconds the restoration pulse takes to sweep across the screen. */
const PULSE_DURATION = 3.5;

const scratchSun = new THREE.Vector3();
const scratchForward = new THREE.Vector3();
const UNDERWATER_CA_OFFSET = new THREE.Vector2(0.0035, 0.0035);

export interface CinematicComposerProps {
  aoEnabled: boolean;
  aoIntensity: number;
  /** 'performance' renders AO at half resolution; 'high' runs full-res medium quality. */
  aoQuality?: 'performance' | 'high';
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
  antialias?: boolean;
  filmGrain?: number;
  skipPost?: boolean;
}

/** What the look writes to: the effects of the old renderer, or the new one's `Picture`. */
interface GradeSink { setUniform(name: GradeUniform, value: number): void }
interface ShaftSink { sunUv: THREE.Vector2; shaftColor: THREE.Color; strength: number; aspect: number }

/** Every frame: exposure, vitality, night, restoration pulse and sun shafts, from the state of the world. */
function useLook(props: CinematicComposerProps, grade: GradeSink, shafts: ShaftSink | null): void {
  const { exposureSurface, exposureCaveMax, exposureUnderwater, vignetteDarkness, sunDirection, godRaysIntensity = 0.55, filmGrain = 0.025 } = props;
  const smoothed = useMemo(() => ({ vitality: useGroveStore.getState().vitality, exposure: exposureSurface }), [grade]);

  useFrame((state, delta) => {
    const env = useEnvironmentStore.getState();
    const grove = useGroveStore.getState();
    const dt = Math.min(delta, 0.1);
    const aspect = state.size.width / Math.max(1, state.size.height);

    // Eye adaptation: brighter in caves, slightly darker underwater.
    const caveExposure = THREE.MathUtils.lerp(exposureSurface, exposureCaveMax, env.undergroundBlend);
    const targetExposure = THREE.MathUtils.lerp(caveExposure, exposureUnderwater, env.underwaterBlend);
    smoothed.exposure = THREE.MathUtils.damp(smoothed.exposure, targetExposure, 2.5, dt);
    smoothed.vitality = THREE.MathUtils.damp(smoothed.vitality, grove.vitality, 0.6, dt);

    const sunY = sunDirection ? sunDirection.y : 1;
    const night = THREE.MathUtils.smoothstep(-sunY, -0.05, 0.25);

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
    grade.setUniform('uNight', night);
    grade.setUniform('uPulse', pulse);
    grade.setUniform('uPulseRadius', pulseRadius);
    grade.setUniform('uVignette', vignetteDarkness + env.underwaterBlend * 0.35 + env.undergroundBlend * 0.15);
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

/** The new renderer's picture (`core/render/picture.ts`), driven by the same look. */
export const GpuPicture: React.FC<CinematicComposerProps> = (props) => {
  const { aoEnabled, aoIntensity, bloomEnabled, godRays = false } = props;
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
    picture.fringe = useEnvironmentStore.getState().underwaterBlend * 0.007;
    picture.render(renderer, scene, camera as THREE.PerspectiveCamera, dt);
  }, 1);
  return null;
};

/**
 * CinematicComposer — the Grove's post stack.
 *
 * Pass layout (postprocessing merges adjacent non-convolution effects):
 *   SunShafts or Scrub (convolution, NaN/Inf removal) → N8AO → Bloom + Grove Grade (merged) → [CA] → SMAA
 *
 * SunShafts must precede N8AO: sampling the depth buffer after N8AO's pass
 * forms a framebuffer feedback loop (GL_INVALID_OPERATION).
 *
 * Every per-frame value (exposure, vitality, sun position, restoration pulse)
 * is written straight into effect uniforms, so environment transitions never
 * trigger React re-renders or shader recompiles.
 */
export const CinematicComposer: React.FC<CinematicComposerProps> = (props) => {
  const {
    aoEnabled, aoIntensity, aoQuality = 'performance',
    bloomEnabled, bloomThreshold, bloomIntensity, caOffset,
    godRays = false, antialias = true, skipPost,
  } = props;

  // The composer resizes itself with the window but not with the pixel ratio, so
  // dynamic resolution shrank the canvas while every pass still drew full size.
  const composer = useRef<EffectComposerImpl>(null);
  const dpr = useThree((s) => s.viewport.dpr);
  const size = useThree((s) => s.size);
  useEffect(() => { composer.current?.setSize(size.width, size.height); }, [dpr, size]);

  // Only a boolean crosses into React; the blend itself goes to uniforms.
  const underwater = useEnvironmentStore((s) => s.underwaterBlend > 0.05);

  const grade = useMemo(() => new GroveGradeEffect(), []);
  const shafts = useMemo(() => (godRays ? new SunShaftsEffect(24) : null), [godRays]);
  // SunShafts scrubs NaN/Inf itself; otherwise a dedicated pass protects bloom.
  const scrub = useMemo(() => (godRays ? null : new ScrubEffect()), [godRays]);
  useEffect(() => () => scrub?.dispose(), [scrub]);

  useEffect(() => () => grade.dispose(), [grade]);
  useEffect(() => () => shafts?.dispose(), [shafts]);

  useLook(props, grade, shafts);

  if (skipPost) return null;

  return (
    <EffectComposer ref={composer} multisampling={0}>
      <>
        {shafts && <primitive object={shafts} />}
        {scrub && bloomEnabled && <primitive object={scrub} />}
        {aoEnabled && (
          <N8AO
            halfRes={aoQuality === 'performance'}
            quality={aoQuality === 'performance' ? 'performance' : 'medium'}
            intensity={aoIntensity}
            color="black"
            aoRadius={2.0}
            distanceFalloff={200}
            screenSpaceRadius={false}
          />
        )}
        {bloomEnabled && (
          <Bloom luminanceThreshold={bloomThreshold} mipmapBlur intensity={bloomIntensity} radius={0.75} />
        )}
        <primitive object={grade} />
        {(underwater || Math.abs(caOffset) > 0.0001) && (
          <ChromaticAberration
            offset={underwater ? UNDERWATER_CA_OFFSET : new THREE.Vector2(caOffset * 0.1, caOffset * 0.1)}
            radialModulation
            modulationOffset={0}
          />
        )}
        {antialias && <SMAA />}
      </>
    </EffectComposer>
  );
};
