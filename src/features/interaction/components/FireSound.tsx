import React, { Suspense, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { PositionalAudio } from '@react-three/drei';
import fireUrl from '@/assets/sounds/fire.mp3?url';

/**
 * FireSound - Spatial audio for campfires using drei's PositionalAudio.
 *
 * Uses Web Audio API's PannerNode for true 3D spatialization:
 * - refDistance: Radius where volume is 100% (5 units = ~5 meters)
 * - rolloffFactor: How quickly sound fades beyond refDistance
 * - maxDistance: Sound is silent beyond this distance
 * - distanceModel: "inverse" provides realistic falloff curve
 *
 * The sound automatically pans left/right based on player orientation
 * and attenuates based on distance from the fire.
 */
export const FireSound: React.FC = () => {
  const audioRef = useRef<THREE.PositionalAudio>(null);

  useEffect(() => {
    // Auto-play when component mounts
    if (audioRef.current && !audioRef.current.isPlaying) {
      audioRef.current.play();
    }

    return () => {
      // Stop when component unmounts (fire destroyed)
      if (audioRef.current && audioRef.current.isPlaying) {
        audioRef.current.stop();
      }
    };
  }, []);

  return (
    <Suspense fallback={null}>
      <PositionalAudio
        ref={audioRef}
        url={fireUrl}
        distance={5}           // Full volume within 5 units
        loop
        autoplay
      />
    </Suspense>
  );
};
