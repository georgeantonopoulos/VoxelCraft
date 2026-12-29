import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { shaderMaterial } from '@core/render/materials';
import type { ImpactOptions } from '@features/interaction/components/ImpactFX';
import { FALL, Flying, landings, MOST_SPRAY, splashOf, type SprayDrop } from './splash';

/**
 * Water in the air: drops, and the threads that hang between the drops of one jet until they are drawn too thin and
 * snap (`aLink`). Both are clear: a bright rim, the sky upside down in the lower half, the ground behind showing through
 * the rest; the finest are plain white. Another shape every frame, so the picture trusts its old frames less there.
 */
const VERTEX = /* glsl */ `
  attribute vec4 aFrom;  // where it left, w: when
  attribute vec4 aPush;  // the speed it left with (m/s), w: its radius (m)
  #ifdef THREAD
    attribute vec4 aLink; // the speed of the drop behind it on the same thread, w: the thread's radius when it is 3 cm long
  #endif
  uniform float uTime;
  varying vec3 vOut;
  varying vec3 vAt;
  varying float vFine;
  vec3 flown(vec3 push, float age) { return aFrom.xyz + push * age - vec3(0.0, ${(FALL / 2).toFixed(3)} * age * age, 0.0); }
  void main() {
    float age = uTime - aFrom.w, whole = 2.0 * aPush.y / ${FALL.toFixed(2)};
    vec3 at = vec3(0.0, -9999.0, 0.0);
    vOut = vec3(0.0, 1.0, 0.0);
    vFine = 0.0;
    if (age >= 0.0 && age <= whole && aPush.w > 0.0) {
      vec3 mine = flown(aPush.xyz, age);
      #ifdef THREAD
        vec3 other = flown(aLink.xyz, age), along = other - mine;
        float far = length(along) + 0.0001, thick = aLink.w * min(sqrt(0.03 / far), 2.0);
        // Water holds together until the thread is some ten times as long as thick.
        if (aLink.w > 0.0 && other.y > aFrom.y - 0.02 && thick > 0.0007 && far < thick * 26.0) {
          vec3 way = along / far, u = normalize(cross(way, vec3(0.31, 0.2, 0.93))), v = cross(u, way);
          float t = position.y + 0.5;
          // It swells and thins along its length, as a thread does before it breaks (told by the speed there, which runs on from piece to piece).
          float beads = 1.0 + 0.42 * sin(length(mix(aPush.xyz, aLink.xyz, t)) * 24.0 + age * 18.0);
          vOut = u * position.x + v * position.z;
          at = mix(mine, other, t) + vOut * thick * beads;
          vFine = 0.0;
        }
      #else
        vec3 going = aPush.xyz - vec3(0.0, ${FALL.toFixed(2)} * age, 0.0);
        float fast = length(going) + 0.001;
        vec3 way = going / fast;
        // A drop trembles as it flies; the eye draws the fine ones out a little.
        float shiver = 0.16 * sin(age * 70.0 + aPush.x * 40.0);
        vFine = 1.0 - smoothstep(0.0022, 0.0034, aPush.w);
        at = mine + position * aPush.w * (1.0 - 0.5 * shiver) + way * dot(position, way) * (aPush.w * 1.5 * shiver + fast * 0.0012);
        vOut = normalize(position);
      #endif
    }
    vAt = at;
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uSkyTop;
  uniform vec3 uSkyBottom;
  uniform vec3 uKeyLight;
  varying vec3 vOut;
  varying vec3 vAt;
  varying float vFine;
  void main() {
    vec3 n = normalize(vOut), eye = normalize(cameraPosition - vAt), sun = airSun.xyz; // the moon at night
    float rim = 1.0 - abs(dot(n, eye)), low = smoothstep(0.25, -0.75, n.y);
    vec3 key = uKeyLight * airSun.w, sky = mix(uSkyBottom, uSkyTop, 0.35) * airSun.w, lit = sky * 0.55 + key * 0.24 * max(sun.y, 0.0);
    // The sun, mirrored on the side towards it and gathered on the one away from it.
    float glint = pow(max(dot(reflect(-eye, n), sun), 0.0), 60.0) + 0.5 * pow(max(dot(refract(-eye, n, 0.75), sun), 0.0), 24.0);
    float clear = 0.06 + 0.85 * rim * rim + 0.34 * low * low;
    // The fine ones are more air than water: white, and soft at the edge.
    float cover = mix(clear, 0.85 * (1.0 - rim * rim), vFine);
    vec3 col = mix(mix(lit * 0.75, sky * 1.15, low), lit * (1.0 + 0.3 * n.y) * 1.15, vFine) * cover + key * min(glint, 1.0) * 0.55 * (1.0 - 0.6 * vFine);
    gl_FragColor = vec4(col, min(cover + glint * 0.5, 0.95));
  }
`;

const made = (geometry: THREE.InstancedBufferGeometry, defines: Record<string, string>): THREE.Mesh => {
  const mesh = new THREE.Mesh(geometry, shaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, defines,
    uniforms: { uTime: sharedUniforms.uTime, uSkyTop: sharedUniforms.uSkyTop, uSkyBottom: sharedUniforms.uSkyBottom, uKeyLight: sharedUniforms.uKeyLight },
    transparent: true, depthWrite: false, fleeting: true, toneMapped: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 12; // over the water it came out of
  return mesh;
};

export const Spray: React.FC = () => {
  const { group, drops, threads, from, push, link, flying } = useMemo(() => {
    const many = (size: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(MOST_SPRAY * size), size);
    const from = many(4), push = many(4), link = many(4);
    const shape = (g: THREE.BufferGeometry): THREE.InstancedBufferGeometry => {
      const out = new THREE.InstancedBufferGeometry();
      out.setIndex(g.index); out.setAttribute('position', g.getAttribute('position'));
      out.setAttribute('aFrom', from); out.setAttribute('aPush', push);
      return out;
    };
    const drops = shape(new THREE.IcosahedronGeometry(1, 1)), threads = shape(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true));
    threads.setAttribute('aLink', link);
    const group = new THREE.Group();
    group.add(made(threads, { THREAD: '' }), made(drops, {}));
    return { group, drops, threads, from, push, link, flying: new Flying(MOST_SPRAY) };
  }, []);
  useEffect(() => {
    const splash = (e: Event): void => {
      const o = (e as CustomEvent<ImpactOptions>).detail;
      if (o?.kind !== 'water') return;
      throwUp(splashOf(o.position.x, o.position.y, o.position.z, o.strength ?? 1, sharedUniforms.uTime.value as number, o.direction), 14);
    };
    const spray = (e: Event): void => throwUp((e as CustomEvent<SprayDrop[]>).detail, 5);
    const throwUp = (thrown: readonly SprayDrop[], ringing: number): void => {
      if (!thrown.length) return;
      const now = sharedUniforms.uTime.value as number;
      for (const d of thrown) {
        const next = flying.place(now, d.at + (2 * d.vy) / FALL + 0.1);
        if (next < 0) break;
        from.setXYZW(next, d.x, d.y, d.z, d.at);
        push.setXYZW(next, d.vx, d.vy, d.vz, d.size);
        link.setXYZW(next, d.link?.vx ?? 0, d.link?.vy ?? 0, d.link?.vz ?? 0, d.link?.thick ?? 0);
      }
      from.needsUpdate = push.needsUpdate = link.needsUpdate = true;
      landings(thrown, sharedUniforms.uTime.value as number, undefined, ringing);
    };
    window.addEventListener('vc-impact', splash);
    window.addEventListener('vc-spray', spray);
    return () => { window.removeEventListener('vc-spray', spray); window.removeEventListener('vc-impact', splash); for (const m of group.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } };
  }, [group, from, push, link, flying]);
  // With nothing in the air one of each is left, far below: their shaders stay built.
  useFrame(() => { drops.instanceCount = threads.instanceCount = Math.max(1, flying.upTo(sharedUniforms.uTime.value as number)); });
  return <primitive object={group} />;
};
