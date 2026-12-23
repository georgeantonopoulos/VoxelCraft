import * as THREE from 'three';
import { AIR_BLOCK_GLSL } from './airBlock';

/**
 * Engine-wide replacements for three.js shader chunks. Import this module
 * before any material compiles.
 *
 *  - Air: `fog_*` becomes aerial perspective with height falloff, ground mist
 *    and forward scattering toward the sun, the same for every material.
 *  - Sun: four shadow maps make one sun. Maps 0-2 are cascades (near to far,
 *    soft, sharper at contact); map 3 looks straight down and tells how much
 *    sky a point sees, which shades everything under trees and roofs.
 *
 * The four shadow coordinates are worked out per pixel, not carried by every
 * vertex: grass and leaves have far more vertices than one matrix costs.
 *
 * A shader can define SUN_CHEAP to take few shadow samples (thin, busy things:
 * grass, leaves), and AIR_LIGHT (a float expression) to say how much daylight
 * reaches its own air, e.g. terrain inside a cave seen from outside.
 */

/** Aerial perspective: `applyAir(colour, vector from camera to point, light 0..1)`. */
export const AIR_GLSL = /* glsl */ `
${AIR_BLOCK_GLSL}
#ifndef AIR_FUNCTIONS
#define AIR_FUNCTIONS
float airColumn(float density, float invH, float base, float camY, float dy, float dist) {
  float start = density * exp(-clamp((camY - base) * invH, -1.5, 60.0));
  float k = dy * invH;
  float f = abs(k) < 1e-3 ? 1.0 - 0.5 * k : (1.0 - exp(-clamp(k, -8.0, 60.0))) / k;
  return start * f * dist;
}
vec3 airInscatter(vec3 dir) {
  float mu = dot(dir, airSun.xyz);
  float g = airGlow.w;
  float ph = (1.0 - g) * (1.0 - g) * (1.0 - g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-3), 1.5);
  return airHaze.rgb + airGlow.rgb * ph;
}
vec3 applyAir(vec3 col, vec3 ray, float light) {
  float dist = length(ray);
  vec3 dir = ray / max(dist, 1e-3);
  float od = airColumn(airHaze.w, airShape.x, airShape.y, cameraPosition.y, ray.y, dist);
  float mist = airColumn(airShape.z, airShape.w, airShape.y, cameraPosition.y, ray.y, dist);
  vec3 T = exp(-od * airTint.rgb - mist);
  // Air under the trees is in shade; sunlit haze only starts where the forest opens.
  vec3 shaded = pow(T, vec3(min(1.0, airShade.y / max(dist, 1e-3))));
  vec3 lit = (1.0 - shaded) * airShade.z * mix(vec3(1.0), vec3(0.92, 1.04, 0.74), airShade.x) + (shaded - T);
  return col * T + airInscatter(dir) * lit * airSun.w * light;
}
#endif
`;

const FOG_PARS_VERTEX = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vAirRay;
#endif
`;
const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG
  vAirRay = mvPosition.xyz * mat3(viewMatrix); // v * M = transpose(M) * v: view back to world directions
#endif
`;
const FOG_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying vec3 vAirRay;
  ${AIR_GLSL}
#endif
`;
const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  #ifndef AIR_LIGHT
    #define AIR_LIGHT 1.0
  #endif
  gl_FragColor.rgb = applyAir(gl_FragColor.rgb, vAirRay, AIR_LIGHT);
#endif
`;

/** Reading the sun's four maps. The old renderer appends it to the shadow helpers when the four-map sun is in the scene. */
export const SUN_SHADOW_GLSL = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  float shadowNoise() {
    // Interleaved gradient noise, shifted every frame (temporal AA averages it).
    vec2 p = gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0);
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }
  vec2 shadowDisk(int i, int n, float phi) {
    float r = sqrt((float(i) + 0.5) / float(n));
    float a = float(i) * 2.39996323 + phi;
    return r * vec2(cos(a), sin(a));
  }
  bool shadowInside(vec3 c, float m) {
    return all(greaterThan(c, vec3(m, m, 0.0))) && all(lessThan(c, vec3(1.0 - m, 1.0 - m, 1.0)));
  }
  // The maps are plain depth (App asks for basic shadow maps): the softening is all ours.
  float sunLit(sampler2D map, vec2 uv, float z) { return step(z, texture2D(map, uv).r); }
  // World-space softness: a sharp contact that widens with distance to the caster.
  float sunCascade(sampler2D map, vec3 c, float texel, float bias, float depthRange, float phi) {
    float inv = 1.0 / (texel * directionalLightShadows[ 0 ].shadowMapSize.x);
    #ifdef SUN_CHEAP
    float few = 0.0;
    for (int j = 0; j < 3; j++) few += sunLit(map, c.xy + shadowDisk(j, 3, phi) * max(texel * 1.5, 0.03) * inv, c.z + bias);
    return few / 3.0;
    #else
    float blockers = 0.0, sum = 0.0;
    float search = max(0.35, texel * 2.0) * inv;
    for (int j = 0; j < 5; j++) {
      float d = texture2D(map, c.xy + shadowDisk(j, 5, phi) * search).r;
      if (d < c.z + bias) { blockers += 1.0; sum += d; }
    }
    if (blockers < 0.5) return 1.0;
    float gap = (c.z - sum / blockers) * depthRange; // metres between caster and receiver
    float soft = clamp(gap * 0.022, texel * 1.1, 0.45) * inv;
    float lit = 0.0;
    for (int j = 0; j < 9; j++) lit += sunLit(map, c.xy + shadowDisk(j, 9, phi) * soft, c.z + bias);
    return lit / 9.0;
    #endif
  }
  float sunShadow() {
    float phi = shadowNoise() * 6.2831853;
    float dither = fract(phi * 1.7) * 0.06;
    vec3 c0 = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
    if (shadowInside(c0, 0.02 + dither)) return sunCascade(directionalShadowMap[ 0 ], c0, airCascade.x, directionalLightShadows[ 0 ].shadowBias, 600.0, phi);
    vec3 c1 = vDirectionalShadowCoord[ 1 ].xyz / vDirectionalShadowCoord[ 1 ].w;
    if (shadowInside(c1, 0.02 + dither)) return sunCascade(directionalShadowMap[ 1 ], c1, airCascade.y, directionalLightShadows[ 1 ].shadowBias, 600.0, phi);
    vec3 c2 = vDirectionalShadowCoord[ 2 ].xyz / vDirectionalShadowCoord[ 2 ].w;
    if (shadowInside(c2, 0.01)) {
      float s = 0.0;
      float r = 1.6 / directionalLightShadows[ 2 ].shadowMapSize.x;
      for (int j = 0; j < 4; j++) s += sunLit(directionalShadowMap[ 2 ], c2.xy + shadowDisk(j, 4, phi) * r, c2.z + directionalLightShadows[ 2 ].shadowBias);
      vec2 e = abs(c2.xy - 0.5) * 2.0;
      return mix(s * 0.25, 1.0, smoothstep(0.82, 0.98, max(e.x, e.y)));
    }
    return 1.0;
  }
  // Share of open sky above: a wide look at the map drawn from straight above.
  float skyOpen() {
    vec3 c = vDirectionalShadowCoord[ 3 ].xyz / vDirectionalShadowCoord[ 3 ].w;
    if (!shadowInside(c, 0.02)) return 1.0;
    float phi = shadowNoise() * 6.2831853;
    float inv = 1.0 / (airCascade.w * directionalLightShadows[ 3 ].shadowMapSize.x);
    float open = 0.0;
    #ifdef SUN_CHEAP
    const int LOOKS = 3;
    #else
    const int LOOKS = 7;
    #endif
    for (int j = 0; j < LOOKS; j++) {
      vec2 o = shadowDisk(j, LOOKS, phi);
      // Farther samples only count casters that rise above a slanted cone.
      float rise = length(o) * 1.2 / 300.0;
      open += sunLit(directionalShadowMap[ 3 ], c.xy + o * 3.4 * inv, c.z - rise - 0.0009);
    }
    vec2 e = abs(c.xy - 0.5) * 2.0;
    float v = mix(open / float(LOOKS), 1.0, smoothstep(0.8, 0.98, max(e.x, e.y)));
    return mix(1.0, v, airSky.x);
  }
`;
const SUN_SHADOW_PARS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 4
${SUN_SHADOW_GLSL}
#endif
`;

const DIR_LIGHT_OPEN = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';

const SUN_LIGHT = /* glsl */ `
#if ( NUM_DIR_LIGHTS >= 4 ) && ( NUM_DIR_LIGHT_SHADOWS == 4 ) && defined( RE_Direct )

  DirectionalLight directionalLight;
  directionalLight = directionalLights[ 0 ];
  getDirectionalLightInfo( directionalLight, directLight );
  #if defined( USE_SHADOWMAP )
    vec3 sunAt = cameraPosition + geometryPosition * mat3( viewMatrix );
    #ifdef SUN_PUSH
    sunAt += airSun.xyz * ( SUN_PUSH );
    #endif
    vec3 sunOff = nonPerturbedNormal * mat3( viewMatrix );
    vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * vec4( sunAt + sunOff * directionalLightShadows[ 0 ].shadowNormalBias, 1.0 );
    vDirectionalShadowCoord[ 1 ] = directionalShadowMatrix[ 1 ] * vec4( sunAt + sunOff * directionalLightShadows[ 1 ].shadowNormalBias, 1.0 );
    vDirectionalShadowCoord[ 2 ] = directionalShadowMatrix[ 2 ] * vec4( sunAt + sunOff * directionalLightShadows[ 2 ].shadowNormalBias, 1.0 );
    vDirectionalShadowCoord[ 3 ] = directionalShadowMatrix[ 3 ] * vec4( sunAt + sunOff * directionalLightShadows[ 3 ].shadowNormalBias, 1.0 );
    float sunVisible = receiveShadow ? sunShadow() : 1.0;
    float skyVisible = receiveShadow ? skyOpen() : 1.0;
    directLight.color *= sunVisible;
  #endif
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #ifdef LEAF_TRANSMIT
  {
    // Light through a thin leaf: seen from its shaded side, strongest against the sun.
    float leafBack = saturate( 0.25 - 0.75 * dot( geometryNormal, directLight.direction ) );
    float leafSee = 0.55 + 1.6 * pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 5.0 );
    reflectedLight.directDiffuse += directLight.color * ( LEAF_TRANSMIT ) * ( leafBack * leafSee * RECIPROCAL_PI );
  }
  #endif
  // Lights after the four sun maps.
  #pragma unroll_loop_start
  for ( int i = 4; i < NUM_DIR_LIGHTS; i ++ ) {
    directionalLight = directionalLights[ i ];
    getDirectionalLightInfo( directionalLight, directLight );
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
  #pragma unroll_loop_end

#elif ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )`;

const SKY_VISIBLE = /* glsl */ `
#if ( NUM_DIR_LIGHTS >= 4 ) && ( NUM_DIR_LIGHT_SHADOWS == 4 ) && defined( USE_SHADOWMAP ) && defined( RE_Direct ) && defined( RE_IndirectDiffuse )
  // Where leaves hide the sky, some of its light still comes through them, green and warm.
  vec3 skyShade = vec3( skyVisible ) + vec3( 0.30, 0.34, 0.12 ) * ( ( 1.0 - skyVisible ) * airShade.x );
  #ifdef LEAF_TRANSMIT
    // Inside a crown the sky's blue is filtered to green.
    skyShade *= vec3( 0.92, 1.0, 0.62 );
  #endif
  irradiance *= skyShade;
  iblIrradiance *= skyShade;
  #if defined( RE_IndirectSpecular )
    radiance *= skyVisible * skyVisible;
    #ifdef LEAF_TRANSMIT
      // Leaves mirror each other far more than the open sky.
      radiance *= 0.22;
    #endif
  #endif
#endif
`;

let applied = false;
export function applyShaderPatches(): void {
  if (applied) return;
  applied = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.fog_pars_vertex = FOG_PARS_VERTEX;
  C.fog_vertex = FOG_VERTEX;
  C.fog_pars_fragment = FOG_PARS_FRAGMENT;
  C.fog_fragment = FOG_FRAGMENT;
  if (!C.lights_fragment_begin.includes(DIR_LIGHT_OPEN)) throw new Error('three.js light chunk changed: update shaderPatches.ts');
  C.lights_fragment_begin = C.lights_fragment_begin.replace(DIR_LIGHT_OPEN, SUN_LIGHT);
  C.lights_fragment_maps += SKY_VISIBLE;
  const swap = (chunk: string, from: string, to: string) => {
    if (!C[chunk].includes(from)) throw new Error(`three.js ${chunk} changed: update shaderPatches.ts`);
    C[chunk] = C[chunk].replace(from, to);
  };
  const COORD = 'varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];';
  swap('shadowmap_pars_vertex', COORD, `#if NUM_DIR_LIGHT_SHADOWS != 4\n${COORD}\n#endif`);
  swap('shadowmap_vertex', '#if NUM_DIR_LIGHT_SHADOWS > 0', '#if NUM_DIR_LIGHT_SHADOWS > 0 && NUM_DIR_LIGHT_SHADOWS != 4');
  swap('shadowmap_pars_fragment', COORD, `#if NUM_DIR_LIGHT_SHADOWS == 4
    uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
    vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
  #else
    ${COORD}
  #endif`);
  C.shadowmap_pars_fragment += SUN_SHADOW_PARS;
}

applyShaderPatches();
