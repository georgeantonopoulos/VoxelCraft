import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { shaderMaterial } from '@core/render/materials';
import { useFrame } from '@react-three/fiber';

const FLAME_VERT = /* glsl */ `
  attribute vec2 uv2; // its rhythm; how tall it is for its width
  varying vec2 vUv;
  varying float vPhase;
  varying float vTall;
  void main() {
    vUv = uv;
    // Its own rhythm, so that flames side by side do not dance in step. From
    // where it is mounted, not where it is: a carried flame would jump.
    vPhase = uv2.x;
    vTall = uv2.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// A flame is a sheet of hot soot torn by the air it drags up: rising noise eats
// into a drop shape from the outside, more the higher it gets, until tongues
// come loose. Dark at the root, where the gas has not caught yet.
const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vPhase;
  varying float vTall;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float torn(vec2 p) { return n2(p) * 0.52 + n2(p * 2.03 + 7.7) * 0.28 + n2(p * 4.1 + 3.1) * 0.20; }
  void main() {
    float t = uTime + vPhase;
    float y = vUv.y;
    // The whole sheet bends as it climbs; the root stays where it burns.
    float bend = (n2(vec2(t * 1.3, vPhase)) - 0.5) * 0.34 * y + (n2(vec2(y * 2.2 - t * 2.4, vPhase + 4.0)) - 0.5) * 0.36 * y;
    vec2 q = vec2((vUv.x - 0.5 - bend) * 2.0, y);
    float air = torn(vec2(q.x * 2.1 + vPhase, y * 1.7 * vTall - t * 2.5));
    float reach = 0.74 + 0.2 * n2(vec2(t * 2.1, vPhase + 9.0));
    // Half width: full a little above the root, drawn out to a point.
    float wide = 0.60 * pow(max(1.0 - y / reach, 0.0), 0.62) * smoothstep(-0.10, 0.16, y);
    float inside = wide - abs(q.x) - (air - 0.36) * (0.30 + y * 1.35);
    float body = smoothstep(0.0, 0.10, inside);
    float hot = smoothstep(0.04, 0.40, inside + 0.14 * (1.0 - y)) * smoothstep(0.02, 0.22, y);
    float root = mix(0.25, 1.0, smoothstep(0.0, 0.2, y));
    // Deep orange skin, yellow body, pale heart.
    vec3 col = mix(vec3(0.95, 0.12, 0.006), vec3(1.0, 0.32, 0.022), body);
    col = mix(col, vec3(1.0, 0.44, 0.055), smoothstep(0.0, 0.6, hot));
    col = mix(col, vec3(1.0, 0.60, 0.16), smoothstep(0.55, 1.0, hot));
    float a = body * root * (1.0 - smoothstep(0.86, 1.0, y)) * (1.0 - smoothstep(0.86, 1.0, abs(vUv.x * 2.0 - 1.0)));
    if (a < 0.01) discard;
    gl_FragColor = vec4(col * a * (0.30 + 0.34 * hot) * mix(0.72, 1.18, air), a);
  }
`;

/** One shared material for every flame (time is set from the clock). */
const flameMaterial = shaderMaterial({
  vertexShader: FLAME_VERT,
  fragmentShader: FLAME_FRAG,
  uniforms: { uTime: { value: 0 } },
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
  side: THREE.DoubleSide,
});

/** A card with its pivot at the bottom edge: the flame stays on what it burns from. */
const flameCard = (width: number, height: number, phase: number): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);
  const extra = new Float32Array(8);
  for (let i = 0; i < 4; i++) extra.set([phase, height / width / 1.6], i * 2);
  g.setAttribute('uv2', new THREE.BufferAttribute(extra, 2));
  return g;
};

const now = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), face = new THREE.Vector3();
const basis = new THREE.Matrix4(), turn = new THREE.Quaternion(), holder = new THREE.Quaternion();

/**
 * A flame. It climbs straight up whatever way the thing under it is held, is
 * turned to the camera about that line, and streams back when it is carried
 * along: `position` is where it burns from.
 */
export const TorchFlame: React.FC<{ position: [number, number, number]; scale?: number; width?: number; height?: number; phase?: number }> = ({ position, scale = 1, width = 0.24, height = 0.36, phase = 0 }) => {
  const ref = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => flameCard(width, height, phase), [width, height, phase]);
  const s = useMemo(() => ({ last: new THREE.Vector3(), trail: new THREE.Vector3(), primed: false }), []);
  useFrame((state, delta) => {
    flameMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    const m = ref.current;
    if (!m?.parent) return;
    m.getWorldPosition(now);
    const dt = Math.max(delta, 1e-3);
    if (s.primed) {
      up.subVectors(s.last, now).divideScalar(dt);
      if (up.length() > 15) up.set(0, 0, 0); // set down elsewhere
      s.trail.lerp(up, 1 - Math.exp(-dt / 0.09));
    }
    s.last.copy(now);
    s.primed = true;
    // Hot gas rises at some 2.2 m/s; the rest is where it was left behind.
    up.set(s.trail.x, 2.2 + s.trail.y * 0.3, s.trail.z).normalize();
    face.subVectors(state.camera.position, now).normalize();
    side.crossVectors(up, face);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0).applyQuaternion(state.camera.quaternion);
    side.normalize();
    face.crossVectors(side, up);
    turn.setFromRotationMatrix(basis.makeBasis(side, up, face));
    m.parent.getWorldQuaternion(holder);
    m.quaternion.copy(holder.invert()).multiply(turn);
  });
  return <mesh ref={ref} position={position} scale={scale} geometry={geometry} material={flameMaterial} renderOrder={2} />;
};
