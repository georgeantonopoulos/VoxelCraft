import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { calculateOrbitAngle, skyClock } from '@core/graphics/celestial';
import { frameOf } from '@features/building/logic/pieceFrame';
import { furnitureOf } from '@features/building/logic/pieces';
import { useWeatherStore } from '@/state/WeatherStore';
import type { LogData } from '@/state/LogStore';
import { useSettingsStore } from '@/state/SettingsStore';
import { isPointerCaptured } from '@core/input/pointerCapture';
import { isTired, sleepAt, untilDusk, untilMorning } from './night';
import { isAsleep, sky, useSleepStore } from './sleep';

const UP = new THREE.Vector3(0, 1, 0);

/** Where the eye lies on the pillow, and what it sees: down the bed and up into the roof. */
const pillowOf = (bed: LogData): { at: THREE.Vector3; look: THREE.Quaternion } => {
  const f = frameOf(bed), size = furnitureOf(bed.kind)!;
  const at = f.center.clone().addScaledVector(f.axis, size.length / 2 - 0.42).addScaledVector(UP, size.height / 2 + 0.24);
  const to = at.clone().addScaledVector(f.axis, -1).addScaledVector(UP, 0.45);
  return { at, look: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(at, to, UP)) };
};

/** Takes the eye to bed and back, and lets the sky run on to the morning. Mounted after the Player, whose eye it moves. */
export const SleepDirector: React.FC<{ speed: number }> = ({ speed }) => {
  const { camera, clock } = useThree();
  const bed = useSleepStore((s) => s.bed);
  const night = useRef<{ age: number; /** When the sky last moved. */ moved: number; from: number; length: number; own: THREE.Quaternion; pillow: ReturnType<typeof pillowOf> } | null>(null);

  useEffect(() => {
    const now = () => clock.elapsedTime + skyClock.ahead;
    sky.now = () => ({ t: now(), speed });
    // For checks, in the built game too: `__sleep.dusk()` lets the sky run on to the evening.
    (window as unknown as { __sleep?: unknown }).__sleep = {
      asleep: isAsleep, age: () => night.current?.age ?? 0,
      isNight: () => isTired(now(), speed), sun: () => Math.cos(calculateOrbitAngle(now(), speed)),
      dusk: () => { skyClock.ahead += untilDusk(now(), speed); },
      look: () => camera.quaternion.toArray(),
    };
    return () => { sky.now = null; };
  }, [camera, clock, speed]);

  // Another world is entered awake.
  useEffect(() => () => useSleepStore.setState({ bed: null, shut: false }), []);

  useEffect(() => {
    if (!bed) { night.current = null; return; }
    night.current = { age: 0, moved: 0, from: skyClock.ahead, length: untilMorning(clock.elapsedTime + skyClock.ahead, speed), own: camera.quaternion.clone(), pillow: pillowOf(bed) };
    // Asleep, hands and keys do nothing (Escape still pauses, and the pause has its own).
    const paused = () => useSettingsStore.getState().inputMode === 'mouse' && !isPointerCaptured();
    const hush = (e: Event) => { if (!paused() && !(e instanceof KeyboardEvent && e.code === 'Escape')) e.stopImmediatePropagation(); };
    const kinds = ['keydown', 'mousedown', 'pointerdown', 'touchstart', 'wheel'];
    for (const k of kinds) window.addEventListener(k, hush, true);
    return () => { for (const k of kinds) window.removeEventListener(k, hush, true); };
  }, [bed, camera, clock, speed]);

  useFrame((_, dt) => {
    const n = night.current;
    if (!n) return;
    n.age += Math.min(dt, 0.1);
    const now = sleepAt(n.age), { shut } = useSleepStore.getState();
    if (now.shut !== shut) useSleepStore.setState({ shut: now.shut });
    const before = skyClock.ahead;
    // In steps: the whole sky is worked out anew each time it moves.
    if (now.night === 1 || n.age - n.moved > 0.2) { n.moved = n.age; skyClock.ahead = n.from + n.length * now.night; }
    // What rained in the night has rained itself out.
    if (skyClock.ahead - n.from > n.length * 0.5 && before - n.from <= n.length * 0.5) {
      const weather = useWeatherStore.getState();
      if (weather.phase === 'gathering' || weather.phase === 'rain') weather.setPhase('clearing', 60);
    }
    camera.position.lerp(n.pillow.at, now.lying);
    camera.quaternion.copy(n.own).slerp(n.pillow.look, now.lying);
    if (now.over) {
      camera.quaternion.copy(n.own);
      night.current = null;
      useSleepStore.setState({ bed: null, shut: false });
    }
  });
  return null;
};
