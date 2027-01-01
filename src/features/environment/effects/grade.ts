import * as THREE from 'three';

/** Exposure, AgX tone mapping, world-vitality grade, restoration pulse, underwater, vignette and grain: the last pass of the picture. */
export const GRADE_FRAGMENT = /* glsl */ `
uniform float uExposure;
uniform float uVitality;
uniform float uUnderwater;
uniform float uNight;
uniform float uCave;
uniform float uPulse;
uniform float uBreathless; // 0..1, want of air: the edges close in, colour goes
uniform float uChilled;    // 0..1, cold to the bone
uniform float uHungry;     // 0..1
uniform float uPulseRadius;
uniform float uVignette;
uniform float uGrain;
uniform float uAspect;
uniform float uSeed;
uniform highp sampler2D uMeter; // log2 of the average scene luminance (ExposureMeter)

// AgX (Troy Sobotka), polynomial fit by bwrensch — matches three.js AgX.
const mat3 AGX_IN = mat3(
  0.842479062253094, 0.0423282422610123, 0.0423756549057051,
  0.0784335999999992, 0.878468636469772, 0.0784336,
  0.0792237451477643, 0.0791661274605434, 0.879142973793104);
const mat3 AGX_OUT = mat3(
  1.19687900512017, -0.0528968517574562, -0.0529716355144438,
  -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
  -0.0990297440797205, -0.0989611768448433, 1.15107367264116);

vec3 agxContrast(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 agx(vec3 c) {
  const float minEv = -12.47393;
  const float maxEv = 4.026069;
  c = AGX_IN * max(c, vec3(1e-10));
  c = clamp(log2(c), minEv, maxEv);
  c = (c - minEv) / (maxEv - minEv);
  c = agxContrast(c);
  return AGX_OUT * c; // display-referred (sRGB-encoded)
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void mainImage(in vec4 inputColor, in vec2 uv, out vec4 outputColor) {
  // Eye adaptation: dark places stay darker than bright ones, but readable.
  vec2 meter = texture2D(uMeter, vec2(0.5)).rg;
  float seen = exp2(meter.r);
  // Underground they open less: a cave without a flame is dark. The day at its mouth is as it was.
  float lit = max(seen, 1e-5) / 0.35;
  float adapted = 0.29 / (0.35 * pow(lit, lit < 1.0 ? mix(0.78, 0.42, uCave) : 0.78));
  // A flame in the dark keeps the eye from opening to what is round it: there it stays dark, and the fire is the brightest thing.
  float glare = max(meter.g - 1.1, 0.0) * max(uNight, uCave);
  vec3 c = inputColor.rgb * uExposure * clamp(adapted, 0.12, 36.0) * exp2(-min(glare * 0.75, 2.5));

  // Restoration pulse: a Lumina-coloured ring sweeping outward from the centre.
  vec2 centered = (uv - 0.5) * vec2(uAspect, 1.0);
  float r = length(centered);
  float ring = exp(-pow((r - uPulseRadius) * 6.0, 2.0)) * uPulse;
  c += c * vec3(0.4, 1.6, 1.4) * ring + vec3(0.04, 0.22, 0.2) * ring;
  // Whole-frame lift while the pulse is alive: the world "breathes in".
  c *= 1.0 + uPulse * 0.18 * vec3(0.8, 1.1, 1.05);

  // Eyes under water never quite get used to the colour of it (the water itself: core/render/underWater.ts).
  c = mix(c, c * vec3(0.86, 0.98, 1.0), uUnderwater);

  c = agx(c);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.3)); // film-like contrast on the flat AgX base

  // --- Display-space grade ---
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));

  // A fading world is muted and a little eerie; restoration brings colour back.
  float sat = mix(1.06, 1.18, uVitality);
  c = mix(vec3(luma), c, sat);

  // Split toning: cool shadows, highlights warm up as the world heals.
  vec3 shadowTint = vec3(0.98, 1.0, 1.03);
  vec3 highlightTint = mix(vec3(1.0), vec3(1.03, 1.01, 0.96), uVitality);
  c *= mix(shadowTint, highlightTint, smoothstep(0.08, 0.75, luma));

  // Moonlit nights: eyes see little colour in the dark, and what is left leans to blue. What a flame lights keeps its own.
  float dim = uNight * (1.0 - smoothstep(0.15, 0.6, luma));
  float flame = smoothstep(0.25, 0.6, (c.r - c.b) / max(c.r, 0.02));
  c = mix(c, mix(c * vec3(0.9, 0.97, 1.12), mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.55) * vec3(0.9, 0.98, 1.16), 1.0 - flame), dim);


  // The body as the eyes know it: hunger dulls, cold takes the warm colours and pales the edges, want of air closes in from the sides.
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(grey), clamp(0.6 * uBreathless + 0.42 * uChilled + 0.24 * uHungry, 0.0, 0.8) * (1.0 - 0.7 * flame * uChilled));
  c *= mix(vec3(1.0), vec3(0.92, 0.985, 1.07), uChilled);
  c = mix(c, vec3(0.80, 0.87, 0.94) * (0.25 + 0.75 * grey), uChilled * 0.42 * smoothstep(0.55, 1.15, r * 1.25));
  c *= 1.0 - 0.10 * uHungry;
  c *= 1.0 - uBreathless * smoothstep(mix(0.75, 0.05, uBreathless), mix(1.4, 0.75, uBreathless), r);

  // Vignette (aspect-correct, soft).
  float vig = 1.0 - uVignette * smoothstep(0.25, 1.05, r * 1.25);
  c *= vig;

  // Luminance-weighted grain doubles as dithering against banding.
  float n = hash12(uv * vec2(1920.0, 1080.0) + uSeed) - 0.5;
  c += n * uGrain * (1.0 - luma * 0.5);

  c = clamp(c, 0.0, 1.0);
  outputColor = vec4(pow(c, vec3(2.2)), inputColor.a);
}
`;

export type GradeUniform =
  | 'uExposure' | 'uVitality' | 'uUnderwater' | 'uNight' | 'uCave' | 'uPulse' | 'uBreathless' | 'uChilled' | 'uHungry'
  | 'uPulseRadius' | 'uVignette' | 'uGrain' | 'uAspect' | 'uSeed';

export const gradeUniforms = (): Record<GradeUniform | 'uMeter', THREE.Uniform> => ({
  uExposure: new THREE.Uniform(1), uVitality: new THREE.Uniform(0.3), uUnderwater: new THREE.Uniform(0), uNight: new THREE.Uniform(0), uCave: new THREE.Uniform(0),
  uBreathless: new THREE.Uniform(0), uChilled: new THREE.Uniform(0), uHungry: new THREE.Uniform(0),
  uPulse: new THREE.Uniform(0), uPulseRadius: new THREE.Uniform(0), uVignette: new THREE.Uniform(0.5), uGrain: new THREE.Uniform(0.025),
  uAspect: new THREE.Uniform(1), uSeed: new THREE.Uniform(0), uMeter: new THREE.Uniform(null),
});
