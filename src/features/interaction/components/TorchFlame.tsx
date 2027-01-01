import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { shaderMaterial } from '@core/render/materials';
import { useFrame } from '@react-three/fiber';
import { sharedUniforms } from '@core/graphics/SharedUniforms';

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

// A flame is a sheet of glowing soot, and as good as solid to the eye: what is
// behind it does not show. Three tongues side by side climb, lean and shrink on
// their own; rising noise tears at them, more the higher they get, until the
// tips come loose. Edges are crisp. Thin and see-through only at the root,
// where the gas has not caught yet.
const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uDay;
  varying vec2 vUv;
  varying float vPhase;
  varying float vTall;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  // Each finer layer is turned: lined up, the squares of the noise showed as a grid.
  float torn(vec2 p) {
    p = mat2(0.86, 0.51, -0.51, 0.86) * p;
    vec2 b = mat2(0.62, 0.78, -0.78, 0.62) * p, c = mat2(0.24, -0.97, 0.97, 0.24) * p;
    return n2(p) * 0.52 + n2(b * 2.03 + 7.7) * 0.30 + n2(c * 4.1 + 3.1) * 0.18;
  }
  // How far inside one tongue: its place across, its share of the height, its girth.
  float tongue(vec2 q, float at, float tall, float girth, float beat, float t) {
    float y = q.y / (tall * (0.80 + 0.28 * n2(vec2(t * 1.9, beat))));
    float lean = (n2(vec2(t * 1.1, beat + 2.0)) - 0.5) * 0.30 * y + (n2(vec2(y * 2.0 - t * 2.6, beat + 5.0)) - 0.5) * 0.46 * y;
    float wide = girth * pow(max(1.0 - y, 0.0), 0.72) * smoothstep(-0.14, 0.20, y);
    // Past its tip there is nothing for the noise to bring back.
    return wide - abs(q.x - at * (1.0 - 0.55 * y) - lean) - 1.4 * max(y - 0.72, 0.0);
  }
  void main() {
    float t = uTime + vPhase;
    vec2 q = vec2((vUv.x - 0.5) * 2.0, vUv.y);
    float inside = tongue(q, 0.04, 0.86, 0.33, vPhase, t);
    inside = max(inside, tongue(q, -0.34, 0.62, 0.23, vPhase + 13.0, t * 1.13));
    inside = max(inside, tongue(q, 0.40, 0.50, 0.20, vPhase + 27.0, t * 1.21));
    float air = torn(vec2(q.x * 2.3 + vPhase, q.y * 2.1 * vTall - t * 2.7));
    inside -= (air - 0.36) * (0.24 + q.y * 1.25);
    float body = smoothstep(0.0, 0.055, inside);
    float edge = (1.0 - smoothstep(0.90, 1.0, q.y)) * (1.0 - smoothstep(0.90, 1.0, abs(q.x)));
    float root = smoothstep(-0.02, 0.17, q.y);
    // Hottest low down and deep inside; the streaks are the noise it climbs through.
    float streak = torn(vec2(q.x * 5.0 + vPhase * 1.7, q.y * 1.6 * vTall - t * 3.1));
    float hot = clamp(inside * 2.6 + (0.42 - q.y) * 0.70 + (0.5 - streak) * 1.5 - (1.0 - root) * 0.45, 0.0, 1.0);
    vec3 col = mix(vec3(0.80, 0.075, 0.004), vec3(1.0, 0.235, 0.014), smoothstep(0.0, 0.30, hot));
    col = mix(col, vec3(1.0, 0.43, 0.045), smoothstep(0.22, 0.62, hot));
    col = mix(col, vec3(1.0, 0.60, 0.13), smoothstep(0.60, 1.0, hot));
    float a = body * edge * mix(0.60, 1.0, root);
    if (a < 0.01) discard;
    // It gives its own light and covers what is behind it.
    gl_FragColor = vec4(col * a * mix(0.34, 2.1, hot * hot) * uDay, a * mix(0.88, 0.98, hot));
  }
`;

/** A flame's brightness at night, against 1 in the sun. */
const DARK = 0.42;
/** How bright a flame is drawn under this air: the eye opens in the dark, and the same flame there would burn out to white. */
export const flameDay = (air: THREE.Color): number => THREE.MathUtils.lerp(DARK, 1, THREE.MathUtils.smoothstep(air.r * 0.2126 + air.g * 0.7152 + air.b * 0.0722, 0.02, 0.35));

/** One shared material for every flame (time is set from the clock). */
const flameMaterial = shaderMaterial({
  vertexShader: FLAME_VERT,
  fragmentShader: FLAME_FRAG,
  uniforms: { uTime: { value: 0 }, uDay: { value: 1 } },
  transparent: true,
  depthWrite: false,
  fleeting: true,
  // The colour is added as it is, the background goes by the flame's own cover:
  // only added, it vanished before sunlit grass.
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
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
  useEffect(() => () => geometry.dispose(), [geometry]);
  const s = useMemo(() => ({ last: new THREE.Vector3(), trail: new THREE.Vector3(), primed: false }), []);
  useFrame((state, delta) => {
    flameMaterial.uniforms.uTime.value = state.clock.elapsedTime;
    flameMaterial.uniforms.uDay.value = flameDay(sharedUniforms.uFogColor.value as THREE.Color);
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
