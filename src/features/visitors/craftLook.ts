import * as THREE from 'three';
import { shaderMaterial, type UniformMaterial } from '@core/render/materials';
import { FACETS } from './cutStone';

/** Everything that moves the picture, shared by its parts and written once a frame by `Visitor`. */
export const look = {
  uTime: { value: 0 }, uBeat: { value: 0 }, uPlay: { value: 0 }, uShape: { value: 0 }, uGather: { value: 0 }, uTrail: { value: 0 },
  /** The orb: its brightness and half its size (m). */
  uOrb: { value: 0 }, uOrbSize: { value: 1 },
  uTint: { value: new THREE.Color(1, 1, 1) },
  /** Metres from it to the land, and half its width. */
  uDeep: { value: 20 }, uWide: { value: 8 },
  /** The eye, as the stone sees it. */
  uEye: { value: new THREE.Vector3(0, 0, 5) },
  uFacets: { value: FACETS.map(([x, y, z, w]) => new THREE.Vector4(x, y, z, w)) },
};

/** Light over a night sky: the brighter, the less is seen through it. */
const GLOW = /* glsl */ `
  vec4 glow(vec3 c) { return vec4(c, min(0.9, max(c.r, max(c.g, c.b)) * 5.0)); }
`;
const HUE = /* glsl */ `
  vec3 hue(float h) { vec3 c = 0.5 + 0.5 * cos(6.2832 * (h + vec3(0.0, 0.33, 0.67))); return c * c * (1.4 - 0.4 * c); }
`;

const STONE_VERT = /* glsl */ `
  varying vec3 vAt;
  varying vec3 vOut;
  void main() {
    vAt = position;
    vOut = normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
/** Light is followed into the stone and from facet to facet, as in a real one; every facet is a lamp besides. */
const STONE_FRAG = /* glsl */ `
  uniform vec4 uFacets[${FACETS.length}];
  uniform vec3 uEye;
  uniform vec3 uTint;
  uniform float uTime;
  uniform float uBeat;
  uniform float uPlay;
  uniform float uShape;
  uniform float uGather;
  varying vec3 vAt;
  varying vec3 vOut;
  ${HUE}
  // What a line of light meets outside: night sky, a paler rim, dark land, and a few far lamps that make it glitter.
  vec3 night(vec3 d) {
    vec3 c = mix(vec3(0.012, 0.018, 0.034), vec3(0.004, 0.007, 0.018), smoothstep(0.0, 0.8, d.y));
    c = mix(c, vec3(0.002, 0.003, 0.004), 1.0 - smoothstep(-0.12, 0.02, d.y));
    float a = atan(d.z, d.x + 1e-5) + uTime * 0.11;
    float bars = pow(0.5 + 0.5 * cos(a * 5.0), 26.0) * smoothstep(-0.55, -0.1, d.y) * (1.0 - smoothstep(0.35, 0.9, d.y));
    float high = pow(0.5 + 0.5 * cos(a * 3.0 + 1.3), 40.0) * smoothstep(0.35, 0.6, d.y);
    return c + vec3(0.75, 0.88, 1.0) * (bars * 0.22 + high * 0.5);
  }
  // The lamp behind a facet that faces along n.
  vec3 lamp(vec3 n) {
    float a = atan(n.z, n.x + 1e-5) / 6.2832, part = mod(floor(uBeat / 8.0), 4.0), b = uBeat;
    float chase = pow(0.5 + 0.5 * cos(6.2832 * (a * 2.0 - b * 0.5)), 5.0);
    float falls = pow(0.5 + 0.5 * cos(6.2832 * (n.y * 0.9 + b * 0.5)), 5.0);
    float r = fract(sin(dot(floor(n * 37.0), vec3(12.99, 78.23, 37.72)) + floor(b * 2.0) * 4.17) * 43758.5);
    float glints = step(0.7, r) * exp(-fract(b * 2.0) * 2.2) * 1.5;
    float two = pow(0.5 + 0.5 * cos(6.2832 * (a * 4.0 + n.y * 0.7 + b * 0.25)), 4.0);
    float on = part < 0.5 ? falls : part < 1.5 ? chase : part < 2.5 ? glints : two;
    vec3 c = mix(uTint, hue(a + n.y * 0.35 + b * 0.0625), 0.72);
    return c * (on * on * 1.5 + 0.004) * uPlay + uTint * 0.012 * uShape;
  }
  void main() {
    vec3 n = normalize(vOut), v = normalize(vAt - uEye);
    float facing = clamp(-dot(v, n), 0.0, 1.0), k = 1.0 / 2.42;
    float shine = 0.17 + 0.83 * pow(1.0 - facing, 5.0);
    vec3 col = night(v + 2.0 * facing * n) * shine;

    // How far this point is from the next edge of its facet.
    float edge = 1.0;
    for (int i = 0; i < ${FACETS.length}; i++) {
      vec4 f = uFacets[i];
      float same = dot(f.xyz, n);
      if (same < 0.9995) edge = min(edge, (f.w - dot(f.xyz, vAt)) / sqrt(max(1.0 - same * same, 1e-5)));
    }

    vec3 d = normalize(k * v + (k * facing - sqrt(max(1.0 - k * k * (1.0 - facing * facing), 0.0))) * n), p = vAt;
    float left = 1.0 - shine;
    vec3 inside = vec3(0.0);
    for (int b = 0; b < 5; b++) {
      float way = 100.0;
      vec3 m = n;
      for (int i = 0; i < ${FACETS.length}; i++) {
        vec4 f = uFacets[i];
        float toward = dot(f.xyz, d);
        if (toward > 0.0001) {
          float s = max((f.w - dot(f.xyz, p)) / toward, 0.0);
          if (s < way) { way = s; m = f.xyz; }
        }
      }
      // The heart it burns with.
      vec3 c = vec3(0.0, -0.16, 0.0) - p;
      vec3 off = c - d * clamp(dot(c, d), 0.0, way);
      float r2 = dot(off, off);
      float heart = 0.35 * uShape + 0.65 * uPlay * (0.7 + 0.3 * exp(-fract(uBeat) * 3.0)) + uGather * 6.0;
      inside += left * (uTint * exp(-r2 * 40.0) * 0.055 + vec3(1.0) * exp(-r2 * 420.0) * 0.4) * heart;
      p += d * way;
      inside += left * lamp(m) * 0.2;
      float c1 = clamp(dot(d, m), 0.0, 1.0), s2 = (1.0 - c1 * c1);
      // Each colour leaves at its own angle: the fire of the stone.
      vec3 bend = vec3(2.36, 2.42, 2.50);
      vec3 open = vec3(1.0) - bend * bend * s2;
      float out1 = open.g > 0.0 ? 1.0 - (0.17 + 0.83 * pow(1.0 - sqrt(max(open.g, 0.0)), 5.0)) : 0.0;
      if (out1 > 0.0) {
        vec3 flatWay = d - m * c1;
        vec3 seen = vec3(
          night(normalize(flatWay * bend.r + m * sqrt(max(open.r, 0.0)))).r,
          night(normalize(flatWay * bend.g + m * sqrt(max(open.g, 0.0)))).g,
          night(normalize(flatWay * bend.b + m * sqrt(max(open.b, 0.0)))).b);
        inside += left * out1 * seen;
      }
      left *= (1.0 - out1) * 0.94;
      d = d - 2.0 * c1 * m;
    }
    col += inside;
    col += lamp(n) * (0.035 + 0.12 * pow(1.0 - facing, 2.0));

    // It is drawn first, from its point upward, and filled after.
    float height = (vAt.y + 0.75) / 1.05;
    float drawn = smoothstep(height * 0.6, height * 0.6 + 0.12, uShape * 1.1), filled = smoothstep(0.38 + height * 0.4, 0.62 + height * 0.4, uShape * 1.05);
    float fine = max(fwidth(edge), 0.0008);
    float line = 1.0 - smoothstep(0.0, 0.006 + fine * 1.2, edge), haze = exp(-edge * 38.0);
    float bright = (1.0 - filled) * 0.55 + 0.022 + 0.09 * uPlay * exp(-fract(uBeat) * 2.5) + uGather * 0.6;
    vec3 lines = mix(uTint, vec3(1.0), 0.45) * (line + haze * 0.07) * bright * drawn;
    float cover = filled * 0.97;
    col = col * filled + lines + vec3(1.0) * uGather * uGather * 0.35;
    cover = max(cover, min(1.0, line * drawn * 0.8));
    // Where nothing of it is there yet, the light behind is seen.
    if (max(cover, max(col.r, max(col.g, col.b))) < 0.004) discard;
    gl_FragColor = vec4(col, cover);
  }
`;

const ORB_VERT = /* glsl */ `
  uniform float uOrbSize;
  varying vec2 vQ;
  void main() {
    vQ = position.xy;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uOrbSize;
    // A little toward the eye, or its own stone would cut it.
    mv.xyz *= 1.0 - min(0.3, uOrbSize * 0.35 / max(-mv.z, 1.0));
    gl_Position = projectionMatrix * mv;
  }
`;
const ORB_FRAG = /* glsl */ `
  uniform float uOrb;
  uniform float uTime;
  uniform vec3 uTint;
  varying vec2 vQ;
  ${GLOW}
  void main() {
    float r2 = dot(vQ, vQ), rim = 1.0 - smoothstep(0.5, 1.0, sqrt(r2));
    float breath = 1.0 + 0.08 * sin(uTime * 7.0) + 0.05 * sin(uTime * 17.3);
    vec3 c = uTint * (0.34 * exp(-r2 * 26.0) + 0.045 * exp(-r2 * 6.0)) * breath + vec3(1.0) * 2.0 * exp(-r2 * 240.0);
    gl_FragColor = glow(c * rim * uOrb);
  }
`;

/** Beams, the column under it and the line it leaves: flat bands that turn to the eye. */
const RAY_VERT = /* glsl */ `
  attribute vec4 aRay; // which, 0..1 along it, side -1..1, kind: 0 beam, 1 column, 2 line
  uniform float uTime;
  uniform float uBeat;
  uniform float uDeep;
  uniform float uWide;
  varying vec4 vRay;
  void main() {
    vRay = aRay;
    float turn = aRay.x * 2.39996 + uTime * (mod(aRay.x, 2.0) < 0.5 ? 0.42 : -0.33), swing = sin(uBeat * 0.7854 + aRay.x * 1.7);
    float lift = mix(-1.05, 0.75, 0.5 + 0.5 * swing);
    vec3 way = vec3(cos(turn) * cos(lift), sin(lift), sin(turn) * cos(lift));
    vec3 from = vec3(way.x, 0.0, way.z) * uWide * 0.8;
    float far = 70.0, wide = mix(0.12, 3.4, aRay.y);
    if (aRay.w > 0.5) { way = vec3(0.0, -1.0, 0.0); from = vec3(0.0, -uWide * 0.55, 0.0); far = uDeep - uWide * 0.5; wide = mix(0.6, uWide * 1.1, aRay.y); }
    if (aRay.w > 1.5) { way = vec3(0.0, 1.0, 0.0); from = vec3(0.0); far = 2400.0; wide = mix(1.5, 9.0, aRay.y); }
    vec4 mv = viewMatrix * vec4(vec3(modelMatrix[3].x, modelMatrix[3].y, modelMatrix[3].z) + from + way * far * aRay.y, 1.0);
    vec3 along = mat3(viewMatrix) * way, across = cross(mv.xyz, along);
    mv.xyz += across / max(length(across), 1e-4) * aRay.z * wide;
    gl_Position = projectionMatrix * mv;
  }
`;
const RAY_FRAG = /* glsl */ `
  uniform float uPlay;
  uniform float uTrail;
  uniform float uBeat;
  uniform vec3 uTint;
  varying vec4 vRay;
  ${HUE}
  ${GLOW}
  void main() {
    float s = vRay.z, soft = exp(-s * s * 5.0) * (1.0 - smoothstep(0.75, 1.0, abs(s)));
    vec3 c = mix(uTint, hue(vRay.x * 0.083 + uBeat * 0.0625), 0.7) * soft * pow(1.0 - vRay.y, 1.4) * 0.1 * uPlay;
    if (vRay.w > 0.5) c = uTint * soft * (1.0 - 0.55 * vRay.y) * 0.035 * uPlay * (0.8 + 0.2 * exp(-fract(uBeat) * 2.0));
    if (vRay.w > 1.5) c = (uTint * soft + vec3(1.0) * exp(-s * s * 60.0) * 1.8) * 0.5 * uTrail * (1.0 - vRay.y * 0.6);
    gl_FragColor = glow(c);
  }
`;

const RING_VERT = /* glsl */ `
  varying vec2 vQ;
  void main() { vQ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const RING_FRAG = /* glsl */ `
  uniform float uPlay;
  uniform float uBeat;
  uniform vec3 uTint;
  varying vec2 vQ;
  ${HUE}
  ${GLOW}
  void main() {
    float q = length(vQ);
    vec3 c = vec3(0.0);
    for (int i = 0; i < 3; i++) {
      float at = fract(uBeat / 6.0 + float(i) / 3.0), r = 0.24 + 0.76 * at, off = (q - r) * 130.0;
      c += mix(uTint, hue(float(i) * 0.21 + uBeat * 0.0625), 0.6) * (exp(-off * off) + 0.12 * exp(-abs(off) * 0.35)) * (1.0 - at) * (1.0 - at) * smoothstep(0.0, 0.06, at);
    }
    gl_FragColor = glow(c * uPlay * 0.2 * (1.0 - smoothstep(0.9, 1.0, q)));
  }
`;

const SPARK_VERT = /* glsl */ `
  attribute vec3 aSpark; // three numbers of its own
  uniform float uTime;
  uniform float uBeat;
  uniform float uWide;
  varying vec2 vQ;
  varying vec2 vOwn;
  void main() {
    vQ = position.xy;
    vOwn = aSpark.xy;
    float a = aSpark.x * 6.2832 + uTime * (0.07 + 0.16 * aSpark.y), r = uWide * (1.12 + 0.9 * aSpark.z * aSpark.z + 0.06 * sin(uBeat * 3.1416 + aSpark.x * 40.0));
    vec3 at = vec3(cos(a) * r, sin(a * (1.0 + floor(aSpark.z * 3.0)) + aSpark.y * 30.0) * uWide * 0.42 * aSpark.z, sin(a) * r);
    vec4 mv = modelViewMatrix * vec4(at, 1.0);
    mv.xy += position.xy * (0.22 + 0.3 * aSpark.y);
    gl_Position = projectionMatrix * mv;
  }
`;
const SPARK_FRAG = /* glsl */ `
  uniform float uPlay;
  uniform float uTime;
  uniform float uBeat;
  uniform vec3 uTint;
  varying vec2 vQ;
  varying vec2 vOwn;
  ${HUE}
  ${GLOW}
  void main() {
    float r2 = dot(vQ, vQ), tw = 0.45 + 0.55 * sin(uTime * (3.0 + vOwn.y * 7.0) + vOwn.x * 50.0);
    vec3 c = mix(uTint, hue(vOwn.x + uBeat * 0.0625), 0.6) * exp(-r2 * 6.0) + vec3(1.0) * exp(-r2 * 30.0) * 0.8;
    gl_FragColor = glow(c * tw * uPlay * (1.0 - smoothstep(0.4, 1.0, sqrt(r2))) * 0.35);
  }
`;

/** Colour is added as it is, and covers by the alpha: the picture that is built up over time reads there how little to keep (`motion.ts`). */
const OVER_IT = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;
const lights = (vertexShader: string, fragmentShader: string): UniformMaterial => shaderMaterial({
  vertexShader, fragmentShader, uniforms: look, transparent: true, depthWrite: false, ...OVER_IT, side: THREE.DoubleSide, toneMapped: false, fog: false, fleeting: true,
});
export interface CraftParts { stone: UniformMaterial; orb: UniformMaterial; rays: UniformMaterial; rings: UniformMaterial; sparks: UniformMaterial }
let made: CraftParts | null = null;
export const craftParts = (): CraftParts => (made ??= {
  stone: shaderMaterial({
    vertexShader: STONE_VERT, fragmentShader: STONE_FRAG, uniforms: look, transparent: true, depthWrite: true, fleeting: true, toneMapped: false, fog: false,
    ...OVER_IT,
  }),
  orb: lights(ORB_VERT, ORB_FRAG), rays: lights(RAY_VERT, RAY_FRAG), rings: lights(RING_VERT, RING_FRAG), sparks: lights(SPARK_VERT, SPARK_FRAG),
});

const geometry = (at: number[], index: number[], own: string, numbers: number[], size: number): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute(own, new THREE.Float32BufferAttribute(numbers, size));
  g.setIndex(index);
  return g;
};
const BEAMS = 14, SPARKS = 150, PIECES = 8;
export const raysShape = (): THREE.BufferGeometry => {
  const at: number[] = [], ray: number[] = [], index: number[] = [];
  for (let i = 0; i < BEAMS + 2; i++) for (let j = 0; j <= PIECES; j++) {
    const n = at.length / 3;
    for (const side of [-1, 0, 1]) { at.push(0, 0, 0); ray.push(i, j / PIECES, side, Math.max(0, i - BEAMS + 1)); }
    if (j < PIECES) index.push(n, n + 1, n + 3, n + 3, n + 1, n + 4, n + 1, n + 2, n + 4, n + 4, n + 2, n + 5);
  }
  return geometry(at, index, 'aRay', ray, 4);
};
export const sparksShape = (): THREE.BufferGeometry => {
  const at: number[] = [], own: number[] = [], index: number[] = [];
  for (let i = 0; i < SPARKS; i++) {
    const n = i * 4, three = [(i * 0.61803) % 1, (i * 0.75488) % 1, (i * 0.56984) % 1];
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { at.push(x, y, 0); own.push(...three); }
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return geometry(at, index, 'aSpark', own, 3);
};
