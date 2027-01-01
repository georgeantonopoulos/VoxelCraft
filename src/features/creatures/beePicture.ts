import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';

/** The one material of all lumabees. The body (beeShape.ts) moves as a whole; only the wings beat here. */
const VERTEX = /* glsl */ `
  attribute vec4 aPart;
  attribute vec4 aHinge;
  uniform float uTime;
  uniform float uTimeLast;
  varying vec4 vPart;
  varying vec3 vOn;
  // Swept forward and back in a flat eight, the way bees fly; the small wing hangs on the great one.
  vec3 beaten(float time) {
    float beat = sin(time * 71.0), lift = 0.30 + 0.85 * beat, sweep = 0.35 * cos(time * 71.0) - 0.12 - 0.28 * aPart.w;
    vec3 a = vec3(position.x * cos(sweep) - position.z * sin(sweep), 0.0, position.z * cos(sweep) + position.x * sin(sweep));
    return aHinge.xyz + vec3(a.x * cos(lift) * aHinge.w, a.x * sin(lift), a.z);
  }
  void main() {
    csm_Position = position; csm_LocalLast = position; csm_Normal = normal;
    if (aPart.x > 3.5) { csm_Position = beaten(uTime); csm_LocalLast = beaten(uTimeLast); }
    vPart = aPart; vOn = position;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec4 vPart;
  varying vec3 vOn;
  void main() {
    float z = vPart.z, own = vPart.w;
    vec3 col = vec3(0.0), light = vec3(0.0);
    float rough = 0.9, dim = 0.0;
    if (vPart.x > 3.5) {
      // A film with brown veins, and a glint of the oak's light along them.
      float veins = max(1.0 - smoothstep(0.03, 0.10, abs(fract(z * 4.0 + vPart.y * 0.7) - 0.5)), 1.0 - smoothstep(0.03, 0.09, z));
      float solid = mix(0.15, 0.62, veins);
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
      if (grain > solid) discard;
      col = mix(vec3(0.34, 0.36, 0.33), vec3(0.055, 0.032, 0.014), veins);
      light = vec3(0.05, 0.36, 0.31) * veins * 0.16;
      rough = 0.32;
    } else if (vPart.x > 2.5) { col = vec3(0.010, 0.008, 0.007); rough = 0.55; dim = 0.3; }
    else if (vPart.x > 1.5) { col = vec3(0.006, 0.005, 0.007); rough = 0.14; dim = 0.35; }
    else {
      // Bands from tail to head, each ending raggedly, hair by hair.
      float at = z + (own - 0.5) * 0.035;
      vec3 black = vec3(0.010, 0.008, 0.008), gold = mix(vec3(0.52, 0.235, 0.020), vec3(0.70, 0.40, 0.055), own);
      float band = smoothstep(0.27, 0.29, at) * (1.0 - smoothstep(0.42, 0.44, at)) + smoothstep(0.72, 0.74, at) * (1.0 - smoothstep(0.84, 0.86, at));
      float tail = 1.0 - smoothstep(0.17, 0.20, at);
      col = mix(black, gold, band);
      col = mix(col, vec3(0.13, 0.36, 0.32), tail);
      float root = vPart.x > 0.5 ? vPart.y : 0.0;
      col *= mix(0.30, 1.0, root);
      light = vec3(0.10, 0.80, 0.70) * tail * mix(0.06, 0.40, root) * (0.82 + 0.18 * sin(uTime * 1.9 + own));
      dim = 0.55 * (1.0 - root);
    }
    // Seen from behind, a hair is still lit as the coat it lies in.
    csm_FragNormal = gl_FrontFacing ? csm_FragNormal : -csm_FragNormal;
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Emissive = light;
    csm_Roughness = rough; csm_Metalness = 0.0; csm_AO = dim;
  }
`;

let material: THREE.Material | null = null;
export const beeMaterial = (): THREE.Material => (material ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
  uniforms: { uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast },
}));
