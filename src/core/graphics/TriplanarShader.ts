import { STANDS_GLSL } from '@features/terrain/logic/standing';
import { WEAR_GLSL } from '@features/terrain/logic/swardWear';
import { SHADE_GLSL } from '@features/terrain/logic/woodShade';
import { GROUND_ATLAS_GLSL } from '@features/terrain/logic/groundAtlas';
import { MEADOW_TINT_GLSL } from '@features/terrain/shaders/meadowTint';
import { BURN_GLSL } from './burns';
import { BEACH_MAP_GLSL } from '@features/terrain/logic/beachMap';
import { ROCK_GLSL } from '@features/terrain/shaders/rock';
import { DRY_EARTH_GLSL } from '@features/terrain/shaders/dryEarth';
import { BEACH_TINT_GLSL } from '@features/terrain/logic/beaches';
import { TRACKS_GLSL } from '@features/terrain/logic/tracks';
import { SWASH_GLSL } from '@features/terrain/shaders/swash';

export const triplanarVertexShader = `
  attribute vec4 aMatWeightsA;
  attribute vec4 aMatWeightsB;
  attribute vec4 aMatWeightsC;
  attribute vec4 aMatWeightsD;
  attribute float aVoxelWetness;
  attribute float aVoxelMossiness;
  attribute float aVoxelCavity;
  attribute vec4 aLightColor;  // Per-vertex GI light from light grid; w: copper in the rock
  attribute float aBaseHumidity;  // Per-vertex base humidity from biome + water proximity

  varying vec4 vWa;
  varying vec4 vWb;
  varying vec4 vWc;
  varying vec4 vWd;
  varying vec4 vSoil; // wetness, moss, cavity, humidity (biome and water)
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;
  varying vec4 vBaked;  // GI light; w: copper in the rock

  void main() {
    vWa = aMatWeightsA;
    vWb = aMatWeightsB;
    vWc = aMatWeightsC;
    vWd = aMatWeightsD;
    vSoil = vec4(aVoxelWetness, aVoxelMossiness, aVoxelCavity, aBaseHumidity);
    vBaked = aLightColor;
    vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    csm_Position = position;
    csm_Normal = normal; // surface detail comes from the scanned normal maps
  }
`;

export const triplanarFragmentShader = `
  precision highp float;
  precision highp sampler3D;
  // The air inside a cave seen from outside is dark (core/render/airAndSun.ts).
  #define AIR_LIGHT mix(0.03, 1.0, smoothstep(0.03, 0.45, dot(vBaked.rgb, vec3(0.3333))))
  // The sky light baked into the ground, for the lighting to take out again where it knows better (core/gpu/litMaterial.ts).
  #define SKY_BAKED clamp(dot(vBaked.rgb, vec3(0.3333)) * uGIIntensity, 0.0, 1.0)

  uniform sampler3D uNoiseTexture;
  ${GROUND_ATLAS_GLSL}
  ${MEADOW_TINT_GLSL}
  ${WEAR_GLSL}
  ${SHADE_GLSL}
  ${BEACH_MAP_GLSL}
  ${BEACH_TINT_GLSL}
  ${SWASH_GLSL}
  ${TRACKS_GLSL}
  uniform vec3 uSkyTop;
  uniform vec3 uSkyBottom;
  uniform vec3 uColorStone;
  uniform vec3 uColorGrass;
  uniform vec3 uColorDirt;
  uniform vec3 uColorSand;
  uniform vec3 uColorSnow;
  uniform vec3 uColorWater;
  uniform vec3 uColorClay;
  uniform vec3 uColorMoss;
  uniform vec3 uColorBedrock;
  uniform vec3 uColorRedSand;
  uniform vec3 uColorTerracotta;
  uniform vec3 uColorIce;
  uniform vec3 uColorJungleGrass;
  uniform vec3 uColorGlowStone;
  uniform vec3 uColorObsidian;

  uniform float uOpacity;
  uniform float uTriplanarDetail;
  uniform float uWetnessEnabled;
  uniform float uRain;
  uniform float uMossEnabled;
  uniform float uRoughnessMin;
  uniform int uWeightsView;
  uniform float uMacroStrength;
  uniform float uCavityStrength;
  uniform vec2 uWindDirXZ;
  uniform float uNormalStrength;
  uniform float uTime;
  uniform vec3 uSunDirection;
  uniform float uWaterLevel;

  // Voxel GI - received as per-vertex attribute (baked from light grid)
  uniform float uGIEnabled;       // Toggle for GI (0 = off, 1 = on)
  uniform float uGIIntensity;     // GI strength multiplier


  // Fragment normal perturbation (Phase 1 AAA improvement)
  uniform float uFragmentNormalStrength; // 0.0 = off, 0.3-0.5 = subtle, 1.0 = strong
  uniform float uFragmentNormalScale;    // Base frequency (0.2-0.5 typical)

  // Color grading (in-shader, not post-processing)
  uniform float uTerrainSaturation;      // 1.0=neutral, >1=more saturated
  uniform float uPlayerGlow;             // Keeper's glow strength (caves, deep night)
  uniform float uPlayerGlowReach;        // how much further than usual it reaches
  uniform vec3 uPlayerGlowColor;

  varying vec4 vWa;
  varying vec4 vWb;
  varying vec4 vWc;
  varying vec4 vWd;
  varying vec4 vSoil; // wetness, moss, cavity, humidity
  ${BURN_GLSL}
  varying vec3 vWorldPosition;
  varying vec3 vWorldNormal;
  varying vec4 vBaked;  // GI light interpolated from vertices; w: copper in the rock
  // Of the baked light, what the sky gave: glowing plants give almost no red.
  #define DAYLIGHT (vBaked.r)

  vec3 safeNormalize(vec3 v) {
      float len = length(v);
      if (len < 0.0001) return vec3(0.0, 1.0, 0.0);
      return v / len;
  }

  // === PBR texture arrays (see core/graphics/pbr) ===
  // A: albedo (sRGB) + height, B: tangent normal XY + roughness + AO.
  uniform highp sampler2DArray uPbrA;
  uniform highp sampler2DArray uPbrB;
  uniform float uPbrScale[16];

  // Ground that lies open, with nothing growing on it: dirt, sand, snow, clay, red sand.
  float isLoose(int c) { return c == 3 || c == 5 || c == 6 || c == 7 || c == 10 ? 1.0 : 0.0; }

  // Triplanar PBR sample of one layer. Normals use the whiteout blend
  // (per-axis tangent normals reoriented onto the geometry normal).
  // uv.x and the tangent x flip together on negative-facing axes, which keeps
  // bumps pointing outwards on every side.
  void samplePbrLayer(int layer, vec3 p, vec3 N, vec3 lies, vec3 tw, out vec4 albedoH, out vec3 nWorld, out float rough, out float ao) {
    float sc = uPbrScale[layer];
    float fl = float(layer);
    albedoH = vec4(0.0); nWorld = vec3(0.0); rough = 0.0; ao = 0.0;
    // By the way the ground faces, as the weights are: by the smoothed normal the picture turned round along a line in the middle of a wall.
    vec3 sgn = vec3(lies.x < 0.0 ? 1.0 : -1.0, lies.y < 0.0 ? -1.0 : 1.0, lies.z < 0.0 ? -1.0 : 1.0);
    if (tw.x > 0.02) {
      vec2 uv = vec2(p.z * sgn.x, p.y) * sc;
      vec4 a = texture(uPbrA, vec3(uv, fl));
      vec4 b = texture(uPbrB, vec3(uv, fl));
      vec2 t = (b.xy * 2.0 - 1.0) * vec2(sgn.x, 1.0);
      vec3 w = vec3(t + N.zy, sqrt(max(1.0 - dot(t, t), 0.0)) * N.x);
      albedoH += a * tw.x; nWorld += w.zyx * tw.x; rough += b.z * tw.x; ao += b.w * tw.x;
    }
    if (tw.y > 0.02) {
      vec2 uv = vec2(p.x * sgn.y, p.z) * sc;
      vec4 a; vec4 b;
      if (isLoose(layer) > 0.5) {
        // Open ground shows a tile that comes back every few steps, its relief most of all. So the
        // tile lies shifted in every patch of a noise, and the taller grains win where two patches meet.
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        float patches = texture(uNoiseTexture, vec3(p.xz * 0.041, 0.37)).g * 17.0 + texture(uNoiseTexture, vec3(p.zx * 0.13, 0.71)).r * 5.0;
        float one = floor(patches), f = patches - one;
        vec2 ua = uv + fract(sin(vec2(12.99, 78.23) * (one + 1.0)) * 43.7), ub = uv + fract(sin(vec2(12.99, 78.23) * (one + 2.0)) * 43.7);
        vec4 a2 = textureGrad(uPbrA, vec3(ub, fl), dx, dy);
        a = textureGrad(uPbrA, vec3(ua, fl), dx, dy);
        float k = smoothstep(0.3, 0.7, f + (a2.w - a.w) * 0.35);
        a = mix(a, a2, k);
        b = mix(textureGrad(uPbrB, vec3(ua, fl), dx, dy), textureGrad(uPbrB, vec3(ub, fl), dx, dy), k);
      } else {
        a = texture(uPbrA, vec3(uv, fl));
        b = texture(uPbrB, vec3(uv, fl));
      }
      vec2 t = (b.xy * 2.0 - 1.0) * vec2(sgn.y, 1.0);
      vec3 w = vec3(t + N.xz, sqrt(max(1.0 - dot(t, t), 0.0)) * N.y);
      albedoH += a * tw.y; nWorld += w.xzy * tw.y; rough += b.z * tw.y; ao += b.w * tw.y;
    }
    if (tw.z > 0.02) {
      vec2 uv = vec2(p.x * sgn.z, p.y) * sc;
      vec4 a = texture(uPbrA, vec3(uv, fl));
      vec4 b = texture(uPbrB, vec3(uv, fl));
      vec2 t = (b.xy * 2.0 - 1.0) * vec2(sgn.z, 1.0);
      vec3 w = vec3(t + N.xy, sqrt(max(1.0 - dot(t, t), 0.0)) * N.z);
      albedoH += a * tw.z; nWorld += w.xyz * tw.z; rough += b.z * tw.z; ao += b.w * tw.z;
    }
    float tsum = max(tw.x * step(0.02, tw.x) + tw.y * step(0.02, tw.y) + tw.z * step(0.02, tw.z), 1e-4);
    albedoH /= tsum; rough /= tsum; ao /= tsum;
    float nl = length(nWorld);
    nWorld = nl > 1e-5 ? nWorld / nl : N;
  }

  float isRock(int c) { return c == 1 || c == 2 ? 1.0 : (c == 9 ? 0.6 : 0.0); }

  ${ROCK_GLSL}
  // Living rock: the scan is a flat grey face; a cliff is beds laid on beds,
  // split by upright joints, stained where water runs and pale with lichen on top.
  float speckOf(vec3 p) { return texture(uNoiseTexture, p * 19.0).g - 0.5; }
  // Broad noise in space that neither repeats nor has seams; one flat sheet of it would draw stripes on some faces.
  float spread3(vec3 p) { return (surfNoise(p.xy + 5.0) + surfNoise(p.yz + 47.0) + surfNoise(p.zx + 83.0)) / 3.0; }
  // Rock no daylight reaches was not split by frost but eaten out by water: smooth, set with shallow dishes whose rims are
  // sharp and pale, clad here and there in folds of flowstone, and with hardly a crack.
  void wornRock(vec3 p, vec3 face, float dist, inout vec3 col, inout vec3 n, inout float ao) {
    float grime = texture(uNoiseTexture, p * 0.21 + 0.6).g, near = 1.0 - smoothstep(24.0, 60.0, dist);
    float broad = spread3(p * 0.35 + 11.0), blots = spread3(p * 1.7 + 71.0);
    float grey = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 tone = mix(vec3(0.66, 0.66, 0.65), vec3(0.98, 0.80, 0.56), smoothstep(0.36, 0.64, broad * 0.75 + blots * 0.25));
    col = mix(vec3(0.15), mix(vec3(grey), col, 0.35), 0.55) * tone * mix(0.78, 1.14, blots);
    float grain = texture(uNoiseTexture, p * 8.0 + 0.3).g - 0.5, speck = texture(uNoiseTexture, p * 26.0 + 0.7).b - 0.5;
    col *= 1.0 + (grain * 0.55 + speck * 0.9 * (1.0 - smoothstep(4.0, 14.0, dist))) * near;
    n = normalize(n + vec3(grain, speck, -grain) * 0.22 * near);
    float flow = smoothstep(0.55, 0.62, spread3(p * vec3(0.33, 0.16, 0.33) + 37.0)) * (1.0 - smoothstep(0.12, 0.42, abs(face.y)));
    float dished = (1.0 - flow) * smoothstep(0.40, 0.54, spread3(p * 0.5 + 23.0)) * near;
    if (dished > 0.01) {
      // The dishes: which hollow a point lies in, and how far it is to the next.
      vec3 q = p * vec3(3.3, 4.3, 3.3) + wander(p * 1.7) * 1.6 + wander(p * 9.0 + 3.0) * 0.5
             + (vec3(texture(uNoiseTexture, p * 1.3).r, texture(uNoiseTexture, p * 1.3 + 0.4).g, texture(uNoiseTexture, p * 1.3 + 0.8).b) - 0.5) * 0.4, base = floor(q - 0.5), to = vec3(0.0);
      float first = 9.0, second = 9.0;
      for (int i = 0; i < 8; i++) {
        vec3 c = base + vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1));
        vec3 way = c + 0.5 + (blockHash(c + 48.0) - 0.5) * 0.52 - q;
        float d = dot(way, way);
        if (d < first) { second = first; first = d; to = way; } else if (d < second) { second = d; }
      }
      // A rim is sharp in one place and worn away in the next: an even net of lines would be a tortoise shell.
      float edge = sqrt(second) - sqrt(first), kept = smoothstep(0.35, 0.68, blots + grain * 0.25), rim = (1.0 - smoothstep(0.0, mix(0.55, 0.24, kept), edge)) * mix(0.25, 1.0, kept);
      to -= face * dot(to, face);
      n = normalize(n + to * smoothstep(0.0, 0.22, edge) * mix(0.55, 1.05, kept) * dished);
      col *= 1.0 + (rim * 0.20 - (1.0 - smoothstep(0.0, 0.5, sqrt(first))) * 0.22) * dished;
      ao *= 1.0 - (1.0 - rim) * 0.18 * dished;
    }
    if (flow > 0.01) {
      // Flowstone hangs in folds, one beside the other, that wander a little on their way down.
      vec2 f = p.xz * 2.6 + vec2(sin(p.y * 1.1 + p.x), cos(p.y * 0.9 + p.z)) * 0.22;
      float here = surfNoise(f), wide = surfNoise(f * 2.7 + 9.0);
      vec2 falls = vec2(surfNoise(f + vec2(0.12, 0.0)) - here, surfNoise(f + vec2(0.0, 0.12)) - here) / 0.12
                 + vec2(surfNoise(f * 2.7 + vec2(9.12, 9.0)) - wide, surfNoise(f * 2.7 + vec2(9.0, 9.12)) - wide) / 0.12 * 0.5;
      vec3 bend = vec3(falls.x, 0.0, falls.y);
      bend -= face * dot(bend, face);
      n = normalize(mix(n, face, flow * 0.6) - bend * 0.5 * flow);
      vec3 clad = mix(vec3(0.21, 0.135, 0.07), vec3(0.42, 0.34, 0.235), smoothstep(0.25, 0.75, here * 0.65 + wide * 0.35)) * (1.0 + grain * 0.3);
      col = mix(col, clad, flow * 0.85);
      ao *= 1.0 - (1.0 - smoothstep(0.2, 0.5, here)) * 0.35 * flow;
    }
    // A few of the great joints water has not closed.
    if (dist < 60.0) broken(p + wander(p) * vec3(0.7, 0.4, 0.7), face, vec3(7.0, 3.6, 6.0), 0.16 * near * (1.0 - flow), near, grime, col, n, ao);
  }
  void beddedRock(vec3 p, vec3 face, float dist, inout vec3 col, inout vec3 n, inout float ao) {
    float y = bedLevel(p);
    float hard = smoothstep(0.40, 0.60, bedAt(p, y));
    float upright = 1.0 - smoothstep(0.55, 0.9, abs(n.y));
    vec3 tone = bedTone(p, y, hard);
    float near = 1.0 - smoothstep(60.0, 140.0, dist);
    float stain = rockStain(p) * upright, day = smoothstep(0.15, 0.5, DAYLIGHT);
    col *= tone * mix(1.0, 0.72, stain * 0.7);
    vec3 bent = vec3(p.x, y, p.z);
    // Grit, drawn out along the beds: what one sees of a whole face from close by.
    if (dist < 60.0) {
      float close = 1.0 - smoothstep(24.0, 60.0, dist);
      vec3 g = vec3(p.x * 0.8, y * 4.6, p.z * 0.8);
      float leaf = texture(uNoiseTexture, g).r - 0.5, under = texture(uNoiseTexture, g - vec3(0.0, 0.06, 0.0)).r - 0.5;
      float grain = texture(uNoiseTexture, p * vec3(7.0, 13.0, 7.0) + 0.3).g - 0.5, speck = texture(uNoiseTexture, p * 26.0 + 0.7).b - 0.5;
      col *= max(1.0 + (leaf * 1.5 + grain * 1.7 + speck * 2.0 * (1.0 - smoothstep(4.0, 16.0, dist))) * close, 0.3);
      n = normalize(n + vec3(grain * 0.9, (under - leaf) * 1.7 * upright, speck * 0.9) * close);
    }
    // Broken into blocks along its beds: great ones, and in places small ones in them.
    if (dist < 110.0) {
      vec3 w1 = wander(p), w2 = wander(p * 6.1 + 2.0);
      float grime = texture(uNoiseTexture, p * 0.21 + 0.6).g;
      vec3 q = bent + w1 * vec3(0.45, 0.13, 0.45) + w2 * vec3(0.10, 0.07, 0.10);
      broken(q, face, vec3(4.6, 1.5, 4.0), 1.0 - smoothstep(60.0, 110.0, dist), 1.0 - smoothstep(20.0, 60.0, dist), grime, col, n, ao);
      if (dist < 32.0) {
        vec3 w3 = wander(p * 21.0 + 5.0);
        float shattered = smoothstep(0.02, 0.14, wander(p * 0.6 + 9.0).y); // most faces are whole
        if (shattered > 0.01) broken(q + w3 * vec3(0.03, 0.018, 0.03), face, vec3(0.95, 0.31, 0.85), 0.8 * shattered * (1.0 - smoothstep(14.0, 32.0, dist)), 1.0 - smoothstep(6.0, 20.0, dist), grime + 0.1, col, n, ao);
      }
    }
    // Where water runs down the rock it is black, with a ragged edge. What is broad here comes from surfNoise: the noise
    // map repeats every few metres and has seams, and a crisp edge shows both.
    float dry = smoothstep(0.1, 1.4, p.y - uWaterLevel);
    if (dry * day * near > 0.01) {
      vec2 fall = p.xz + p.y * vec2(0.05, -0.04);
      float run = surfNoise(fall * 0.8 + 61.0) * 0.6 + surfNoise(fall * 2.1 + 17.0) * 0.4 + (texture(uNoiseTexture, p * vec3(1.9, 0.5, 1.9)).r - 0.5) * 0.30 + (texture(uNoiseTexture, p * 9.0).b - 0.5) * 0.12;
      col *= mix(vec3(1.0), vec3(0.34, 0.33, 0.31), smoothstep(0.63, 0.73, run) * upright * dry * day * near * 0.85);
      // Lichen on what the light reaches: crusts with a crisp edge, pale grey-green, some of them ochre; none in a cave.
      float where = spread3(p * 0.45), spot = spread3(p * 5.5) + (texture(uNoiseTexture, p * 3.7 + 0.5).r - 0.5) * 0.60 + (texture(uNoiseTexture, p * 15.0 + 0.1).g - 0.5) * 0.25;
      float lichen = smoothstep(0.69, 0.75, spot + (where - 0.5) * 0.7 + speckOf(p) * 0.22) * dry * day * near * smoothstep(-0.3, 0.3, n.y);
      vec3 crust = mix(vec3(0.27, 0.29, 0.22), vec3(0.30, 0.17, 0.05), smoothstep(0.56, 0.62, spread3(p * 0.6 + 29.0)));
      col = mix(col, crust * (1.0 + 1.9 * speckOf(p)), lichen * 0.68);
    }
    ao *= 1.0 - (1.0 - hard) * upright * 0.3;
    // Each hard bed overhangs the soft one below: its lip catches the light.
    float lip = (bedAt(p, y + 0.35) - bedAt(p, y - 0.35)) * upright * near;
    n = normalize(n - vec3(0.0, lip * 3.2, 0.0));
  }

  // Copper where a vein comes out: a green crust in the hollows of the rock, threads of bare metal down the middle of it.
  void copperVein(vec3 p, float vein, inout vec3 col, inout float rough) {
    float broad = texture(uNoiseTexture, p * 0.31 + 0.17).g, fine = texture(uNoiseTexture, p * 2.7).r;
    float grit = texture(uNoiseTexture, p * 9.1 + 0.31).g * 0.6 + texture(uNoiseTexture, p * 23.0 + 0.77).b * 0.4;
    float rock = dot(col, vec3(0.333)), worn = smoothstep(0.03, 0.24, rock);
    // The crust sits in the hollows of the rock and has flaked off what stands out.
    float crust = smoothstep(0.34, 0.60, vein * 0.72 + (broad - 0.5) * 0.9 + (fine - 0.5) * 0.45 + (grit - 0.5) * 0.75 - (worn - 0.5) * 0.14);
    vec3 green = mix(vec3(0.014, 0.062, 0.044), vec3(0.066, 0.165, 0.125), smoothstep(0.34, 0.66, fine * 0.5 + grit * 0.5)) * mix(0.75, 1.2, broad);
    // Here and there it is pale and powdery.
    green = mix(green, vec3(0.13, 0.215, 0.18), smoothstep(0.56, 0.72, grit) * 0.45);
    col = mix(col, green * mix(0.7, 1.45, worn), crust * 0.8);
    // Lumps of metal in the heart of it: jagged, brown with age in their hollows, bright on what sticks out.
    float jag = (grit - 0.5) * 0.42 + (fine - 0.5) * 0.12;
    float lump = texture(uNoiseTexture, p * vec3(1.15, 1.6, 1.15) + 0.43).b + jag;
    float heart = smoothstep(0.55, 0.9, vein + (broad - 0.5) * 0.6);
    float thread = smoothstep(0.618, 0.645, lump) * heart, edge = smoothstep(0.560, 0.618, lump) * heart * (1.0 - thread);
    col *= 1.0 - 0.55 * edge; // it stands in a dark seam
    float lit = smoothstep(0.64, 0.79, lump) * 0.55 + smoothstep(0.42, 0.66, grit) * 0.45;
    vec3 metal = mix(vec3(0.030, 0.011, 0.007), vec3(0.205, 0.066, 0.030), lit) + vec3(0.30, 0.125, 0.06) * smoothstep(0.72, 0.98, lit);
    col = mix(col, metal, thread * 0.94);
    rough = mix(rough, mix(0.62, 0.34, lit), thread);
  }

  // Loose sand the wind can move.
  float isSand(int c) { return c == 5 || c == 10 ? 1.0 : 0.0; }
  float isSnow(int c) { return c == 6 ? 1.0 : 0.0; }

  ${DRY_EARTH_GLSL}

  // Wind ripples: long low waves, small ones riding on them, steep on the lee side. They wander, fork and die out.
  // Returns height 0..1 and slope along the wind.
  vec2 rippleAt(float phase) {
    float s = sin(phase), c = cos(phase);
    // A second wave in step with the first leans the crest forward.
    return vec2(0.5 + 0.38 * s + 0.12 * sin(2.0 * phase + 0.9), 0.38 * c + 0.24 * cos(2.0 * phase + 0.9));
  }
  void sandRipples(vec3 p, float up, float amount, inout vec3 n, inout vec3 col, inout float ao) {
    vec2 wind = normalize(vec2(0.92, 0.38));
    float bend = (surfNoise(p.xz * 0.15 + 11.0) - 0.5) * 0.7, wander = (surfNoise(p.xz * 0.7 + 23.0) - 0.5) * 0.7; // not from uNoiseTexture: it has seams
    float patchy = smoothstep(0.22, 0.60, surfNoise(p.xz * 0.09 + 41.0));
    amount *= patchy * smoothstep(0.86, 0.96, up);
    if (amount < 0.01) return;
    float along = dot(p.xz, wind);
    float fine = along * 52.0 + bend * 60.0 + wander * 13.0, broad = along * 7.4 + bend * 21.0 + wander * 2.6;
    float a = amount * (1.0 - smoothstep(0.7, 2.2, fwidth(fine))), b = amount * 0.55 * (1.0 - smoothstep(0.5, 1.8, fwidth(broad)));
    vec2 small = rippleAt(fine), big = rippleAt(broad);
    n = normalize(n - vec3(wind.x, 0.0, wind.y) * (small.y * 0.42 * a + big.y * 0.22 * b));
    // Coarse dark grains gather in the hollows.
    col *= 1.0 + (small.x - 0.5) * 0.26 * a + (big.x - 0.5) * 0.12 * b;
    ao *= 1.0 - (1.0 - small.x) * 0.22 * a;
  }

  // What the wind carves in snow: broken, curling crests a long step apart, a gentle back to the wind and a sharp fall behind.
  // q in metres, along the wind and across it. (Not from uNoiseTexture: its seams would cut straight through the crests.)
  float driftAt(vec2 q) {
    float curl = surfNoise(q * vec2(0.20, 0.27) + 7.0) - 0.5, nick = surfNoise(q * vec2(0.45, 1.20) + 31.0) - 0.5;
    float t = fract(q.x * 0.42 + curl * 3.0 + nick * 1.0);
    float tall = smoothstep(0.48, 0.86, surfNoise(q * vec2(0.42, 0.72) + 53.0));
    return smoothstep(0.0, 0.82, t) * (1.0 - smoothstep(0.80, 1.0, t)) * (0.10 + 0.90 * tall);
  }
  void snowDrifts(vec3 p, float up, float far, float amount, inout vec3 n, inout vec3 col, inout float rough, inout float ao) {
    // Clean: of the photo only its fine grain stays, not its twigs and stains.
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 clean = vec3(0.80, 0.835, 0.885) * mix(1.0, clamp(lum / 0.78, 0.9, 1.05), 0.6);
    float open = amount * smoothstep(0.72, 0.92, up) * (1.0 - smoothstep(35.0, 70.0, far));
    if (open > 0.01) {
      vec2 wind = normalize(vec2(0.92, 0.38)), side = vec2(-wind.y, wind.x), q = vec2(dot(p.xz, wind), dot(p.xz, side));
      float h = driftAt(q), reach = 0.035 + far * 0.004;
      vec2 slope = vec2(driftAt(q + vec2(reach, 0.0)), driftAt(q + vec2(0.0, reach))) - h;
      slope *= 0.10 / reach * open;
      n = normalize(n - vec3(wind.x, 0.0, wind.y) * slope.x - vec3(side.x, 0.0, side.y) * slope.y);
      // The hollows hold the blue of the sky.
      clean *= mix(vec3(1.0), mix(vec3(0.86, 0.92, 1.0), vec3(1.06, 1.05, 1.03), smoothstep(0.0, 0.7, h)), open);
      ao *= 1.0 - 0.18 * open * (1.0 - smoothstep(0.0, 0.35, h));
    }
    col = mix(col, clean, amount);
    // Here and there a crystal lies just so, and flashes.
    float close = 1.0 - smoothstep(3.0, 7.5, far);
    if (close * amount > 0.01) {
      vec3 cell = mod(floor(p * 170.0), 251.0); // small numbers, or the chip's quick sine knows no difference between them
      vec3 any = fract(sin(vec3(dot(cell, vec3(12.99, 78.23, 37.72)), dot(cell, vec3(39.35, 11.14, 83.16)), dot(cell, vec3(73.16, 52.24, 9.15)))) * 4375.85);
      if (any.x > 0.978) {
        n = normalize(n + vec3(any.y - 0.5, 0.0, any.z - 0.5) * 0.7 * close * amount);
        rough = mix(rough, 0.16, close * amount);
      }
    }
  }

  // Feet have gone over it: a pit with a soft brim, blue at the bottom in snow, dark in sand.
  void footprints(vec3 p, float far, float inSnow, float inSand, inout vec3 n, inout vec3 col, inout float ao) {
    float amount = (inSnow + inSand) * (1.0 - smoothstep(30.0, 48.0, far)) * smoothstep(0.55, 0.75, n.y) * step(abs(p.y - groundTexel(ivec2(floor(p.xz))).x), 1.2);
    if (amount < 0.05) return;
    vec4 t = tracksAt(p, airSun.xyz, mix(0.030, 0.070, inSnow), mix(0.012, 0.009, inSnow), surfNoise(p.xz * 46.0) * 0.6 + surfNoise(p.xz * 130.0) * 0.4 - 0.5);
    // Too small to shape from afar: there only its shade is left.
    n = normalize(n + vec3(t.y, 0.0, t.z) * amount * (1.0 - smoothstep(8.0, 22.0, far)));
    float down = clamp(t.x, 0.0, 1.0) * amount;
    col *= mix(vec3(1.0), mix(vec3(0.80, 0.78, 0.76), vec3(0.62, 0.72, 0.87), inSnow), down);
    col *= mix(vec3(1.0), mix(vec3(0.60, 0.58, 0.58), vec3(0.50, 0.60, 0.76), inSnow), t.w * amount);
    ao *= 1.0 - 0.35 * down;
  }

  // Pebbles, tiles shifted in patches so that no stone comes back at every step.
  void pebbleBed(vec2 xz, float sc, out vec4 a, out vec4 b) {
    vec2 uv = xz * sc, dx = dFdx(uv), dy = dFdy(uv);
    float patches = surfNoise(xz * 0.31 + 5.0) * 9.0 + surfNoise(xz * 1.3) * 1.6;
    float one = floor(patches), f = patches - one;
    vec2 ua = uv + fract(sin(vec2(12.99, 78.23) * (one + 1.0)) * 43.7), ub = uv + fract(sin(vec2(12.99, 78.23) * (one + 2.0)) * 43.7);
    // Two patches are read only where they meet; elsewhere one is enough.
    if (f < 0.30 || f > 0.70) {
      if (f > 0.5) ua = ub;
      a = textureGrad(uPbrA, vec3(ua, 8.0), dx, dy);
      b = textureGrad(uPbrB, vec3(ua, 8.0), dx, dy);
    } else {
      a = textureGrad(uPbrA, vec3(ua, 8.0), dx, dy);
      vec4 a2 = textureGrad(uPbrA, vec3(ub, 8.0), dx, dy);
      float k = smoothstep(0.40, 0.60, f + clamp((a2.w - a.w) * 0.6, -0.1, 0.1));
      a = mix(a, a2, k);
      b = mix(textureGrad(uPbrB, vec3(ua, 8.0), dx, dy), textureGrad(uPbrB, vec3(ub, 8.0), dx, dy), k);
    }
  }

  // The beach: what kind of sand, pebbles, and where the waves have been. share: how much of the ground is sand.
  // wetNow: how wet (0..1), shine: the film of water on it, foam: how much of it foam covers.
  void beachGround(vec3 p, vec3 flatN, float dist, float share, inout vec3 col, inout vec3 n, inout float rough, inout float ao, out float wetNow, out float shine, out float foam) {
    vec4 kind = beachAt(p.xz);
    float h = p.y - uWaterLevel, sky = smoothstep(0.35, 0.7, DAYLIGHT);
    // Soft hollows and swells a step across, the size of old footprints, worn down where the waves reach.
    float near = 1.0 - smoothstep(25.0, 60.0, dist), high = smoothstep(0.12, 0.7, h);
    float broad = surfNoise(p.xz * 0.9), wide = surfNoise(p.xz * 0.23 + 9.0);
    if (near > 0.01) {
      const float e = 0.12;
      vec2 q = p.xz * 2.1 + broad * 0.6;
      float here = surfNoise(q);
      vec2 slope = vec2(surfNoise(q + vec2(e, 0.0)), surfNoise(q + vec2(0.0, e))) - here;
      n = normalize(n - vec3(slope.x, 0.0, slope.y) * (1.1 * near * share * mix(0.22, 1.0, high)));
      col *= 1.0 + (here - 0.5) * 0.10 * near * high * share;
    }
    vec3 tone = beachTone(kind.y, h);
    // Fine sand is even, coarse sand shows every grain; dark grains gather in drifts.
    float lum = dot(col, vec3(0.3333)) / 0.285;
    vec3 even = vec3(0.373, 0.291, 0.190) * mix(1.0, lum, 0.45);
    vec3 sandy = mix(even, col, clamp(0.25 + kind.z * 0.9, 0.0, 1.0)) * tone;
    sandy *= mix(1.0, 0.86, smoothstep(0.55, 0.85, wide + (broad - 0.5) * 0.5) * (1.0 - kind.y * 0.6));
    col = mix(col, sandy, share);

    // Pebbles: small at the water, larger up the beach; where they thin out, the tallest still stand out of the sand.
    float cover = kind.x * (1.0 - smoothstep(2.4, 4.4, h + (wide - 0.5) * 2.0)) * smoothstep(-5.0, -2.0, h);
    cover = clamp(cover * 1.15 + (wide - 0.5) * 0.9 * smoothstep(0.03, 0.35, cover) * (1.0 - smoothstep(0.75, 1.0, cover)), 0.0, 1.1);
    float stones = 0.0;
    if (cover > 0.02) {
      vec4 pa; vec4 pb;
      float size = smoothstep(0.54, 0.76, clamp(h * 0.55, 0.0, 1.0) + (broad - 0.5) * 0.7);
      if (size < 0.99) pebbleBed(p.xz, 0.72, pa, pb);
      if (size > 0.01) {
        vec4 pa2; vec4 pb2;
        pebbleBed(p.xz + 3.7, 0.36, pa2, pb2);
        float k = size < 0.99 ? smoothstep(0.35, 0.65, size + (pa2.w - pa.w) * 0.5) : 1.0;
        pa = size < 0.99 ? mix(pa, pa2, k) : pa2; pb = size < 0.99 ? mix(pb, pb2, k) : pb2;
      }
      stones = smoothstep(0.0, 0.16, pa.w - (1.0 - cover)) * share;
      vec2 t = pb.xy * 2.0 - 1.0;
      vec3 pn = normalize(vec3(flatN.x + t.x * 1.25, flatN.y, flatN.z + t.y * 1.25));
      vec3 pc = pa.rgb * mix(vec3(1.02, 1.04, 1.02), vec3(1.42, 1.24, 0.98), kind.y) * mix(0.5, 1.12, smoothstep(0.1, 0.6, pa.w));
      col = mix(col, pc, stones);
      n = normalize(mix(n, pn, stones));
      rough = mix(rough, 0.72, stones);
      ao = mix(ao, pb.w * mix(0.55, 1.0, smoothstep(0.05, 0.55, pa.w)), stones);
    }

    // The waves.
    wetNow = 0.0; shine = 0.0; foam = 0.0;
    if (h < 0.6) {
      float ragged = (broad - 0.5) * 0.10 + (wide - 0.5) * 0.08;
      float damp = 1.0 - mix(smoothstep(0.02, 0.08, h + ragged * 0.3), smoothstep(0.17, 0.25, h + ragged), kind.w);
      wetNow = damp;
      if (h > -0.08 && h < 0.34 && dist < 120.0) {
        vec4 w = swashAt(p.xz, h, uTime, kind.w);
        float dries = mix(1.0, 0.55, stones); // stones shed the water, it runs in between them
        shine = w.z * dries * smoothstep(-0.05, 0.0, h);
        wetNow = max(wetNow, w.z);
        w.y *= foamSpread(p.xz, length(flatN.xz) / max(flatN.y, 0.2));
        if (w.y > 0.01) foam = foamShows(w.y * dries, foamLace(p.xz + uTime * 0.013)) * smoothstep(-0.006, 0.002, h) * (1.0 - smoothstep(70.0, 120.0, dist));
        n = normalize(mix(n, flatN, shine * 0.8 * (1.0 - stones * 0.6)));
      }
      col *= mix(1.0, 0.80, wetNow * share * sky);
      wetNow *= share * sky; shine *= share * sky; foam *= share;
    }
  }

  // Rock that carries copper (COPPER_ROCK in copperVeins.ts).
  float isOre(int c) { return c == 2 || c == 9 || c == 11 ? 1.0 : 0.0; }

  float isTurf(int c) { return c == 4 || c == 13 ? 1.0 : 0.0; }

  vec2 safeNormalize2(vec2 v) {
      float len = length(v);
      if (len < 0.0001) return vec2(1.0, 0.0);
      return v / len;
  }

  // Get GI light from per-vertex attribute (baked from light grid in mesher)
  vec3 getGILight() {
      if (uGIEnabled < 0.5) {
          // Fallback to simple ambient when GI is disabled
          return vec3(0.35);
      }
      // vBaked.rgb comes from the vertex attribute, already interpolated
      return vBaked.rgb * uGIIntensity;
  }

  // Apply saturation adjustment (in-shader color grading)
  // sat=1.0 is neutral, >1 increases saturation, <1 decreases
  vec3 adjustSaturation(vec3 color, float sat) {
      float luma = dot(color, vec3(0.299, 0.587, 0.114));
      return mix(vec3(luma), color, sat);
  }

  #ifdef EDGE
    ${STANDS_GLSL}
  #endif

  void main() {
    #ifdef EDGE
      if (standsGrain(gl_FragCoord.xy) >= standsHere(vWorldPosition.xz)) discard;
    #endif
    vec3 N = safeNormalize(vWorldNormal);
    float distSq = dot(vWorldPosition - cameraPosition, vWorldPosition - cameraPosition);
    bool lowDetail = distSq > 1024.0; // Beyond 32 units (1 chunk)

    vec4 nMacro = texture(uNoiseTexture, vWorldPosition * 0.012 + vec3(0.11, 0.07, 0.03));
    float macro = (nMacro.r * 2.0 - 1.0) * clamp(uMacroStrength, 0.0, 2.0);

    // === HUMIDITY FIELD SYSTEM ===
    // From biome and water, baked per vertex.
    float totalHumidity = clamp(vSoil.w, 0.0, 1.0);
    // Only lush up soil that already exists here (adding grass weight unconditionally
    // tinted pure sand, snow and cave rock near water green).
    // Smooth gate: a hard step() here drew a saw-tooth grass edge along the
    // zig-zag contour where interpolated soil weight crosses ~0.
    float soilPresent = smoothstep(0.05, 0.5, vWb.x + vWa.w);

    // === MATERIAL SELECTION: top two channels by (humidity-adjusted) weight ===
    float w[16];
    w[0] = vWa.x; w[1] = vWa.y; w[2] = vWa.z - totalHumidity * 0.2; w[3] = vWa.w + totalHumidity * 0.3 * soilPresent;
    w[4] = vWb.x + totalHumidity * 0.6 * soilPresent; w[5] = vWb.y; w[6] = vWb.z; w[7] = vWb.w;
    w[8] = vWc.x; w[9] = vWc.y; w[10] = vWc.z - totalHumidity * 0.8; w[11] = vWc.w - totalHumidity * 0.5;
    w[12] = vWd.x; w[13] = vWd.y; w[14] = vWd.z; w[15] = vWd.w;
    // Drained earth a woken hollow gave back to life carries turf.
    if (w[3] > 0.01) {
      ivec2 here = ivec2(floor(vWorldPosition.xz));
      float life = lifeAt(vWorldPosition.xz) * step(abs(vWorldPosition.y - groundTexel(here).x), 2.0);
      w[4] += w[3] * life; w[3] *= 1.0 - life;
    }
    // Which way the ground really faces here. The smoothed normal is far off at the rim and in the
    // corners of a pit, and a texture laid along it is drawn out into streaks down the wall.
    vec3 lies = cross(dFdx(vWorldPosition), dFdy(vWorldPosition));
    lies = dot(lies, lies) > 1e-16 ? normalize(lies) : N;
    if (dot(lies, N) < 0.0) lies = -lies;
    float cornered = smoothstep(0.03, 0.16, 1.0 - dot(N, lies));
    lies = safeNormalize(mix(N, lies, cornered));
    // Turf lies on the ground, it does not hang on a wall: where the land is cut steep the earth shows,
    // with a ragged edge of sod above it. (Asked of the smoothed normal: the other changes at every triangle.)
    float bared = 0.0; // share of the turf that is gone
    if (w[4] + w[13] > 0.01 && N.y < 0.96) {
      float ragged = texture(uNoiseTexture, vWorldPosition * 0.31 + vec3(0.4, 0.2, 0.9)).g + texture(uNoiseTexture, vWorldPosition * 1.7).r * 0.6 - 0.8;
      bared = 1.0 - smoothstep(0.64, 0.74, N.y + ragged * 0.42);
      w[3] += (w[4] + w[13]) * bared; w[4] *= 1.0 - bared; w[13] *= 1.0 - bared;
    }
    int c0 = 2; int c1 = 2; float w0 = -1.0; float w1 = -1.0; float w2 = 0.0;
    for (int i = 1; i < 16; i++) {
      if (i == 8) continue; // water is rendered by the water mesh
      float wi = w[i];
      if (wi > w0) { w2 = max(w2, w1); c1 = c0; w1 = w0; c0 = i; w0 = wi; }
      else if (wi > w1) { w2 = max(w2, w1); c1 = i; w1 = wi; }
      else w2 = max(w2, wi);
    }
    w0 = max(w0, 0.0); w1 = max(w1, 0.0);
    if (w0 < 0.001) { c0 = 2; w0 = 1.0; }
    // Only two layers are sampled. Both are measured against the third: the second fades in and out as the
    // pair changes, and where the first two swap places each has half. (With the second alone measured so, the
    // stronger one kept more than half right up to the swap, and three kinds of ground met in hard, toothed edges.)
    w0 = max(w0 - w2, 1e-4); w1 = max(w1 - w2, 0.0);

    // === TRIPLANAR PBR ===
    // Softer where the way it lies jumps from triangle to triangle, so the textures melt over the edges.
    vec3 tw = pow(abs(lies), vec3(mix(6.0, 2.5, cornered)));
    tw /= max(dot(tw, vec3(1.0)), 1e-5);
    vec3 P = vWorldPosition;

    vec4 A0; vec3 N0; float r0; float ao0;
    samplePbrLayer(c0, P, N, lies, tw, A0, N0, r0, ao0);

    vec4 albedoH = A0; vec3 Nm = N0; float rough = r0; float ao = ao0;
    float wSum = w0 + w1;
    float turf = isTurf(c0); // share of the surface that is turf
    float ore = isOre(c0);
    float sand = isSand(c0);
    float snow = isSnow(c0);
    float rock = isRock(c0);
    float kLayer1 = 0.0; // share of the second layer in the final blend (for anti-tiling)
    if (w1 > 0.02 * wSum && !(distSq > 6400.0 && w1 < 0.25 * wSum)) {
      vec4 A1; vec3 N1; float r1; float ao1;
      samplePbrLayer(c1, P, N, lies, tw, A1, N1, r1, ao1);
      // Height blend: the taller texel wins near the boundary (stones poke out of
      // grass, sand fills cracks) instead of a soft cross-fade.
      // Noise-jittered weights break up boundaries that follow the voxel grid.
      // Strong enough to move the boundary ~1 m: per-vertex weights ramp across a
      // single triangle, which otherwise shows as a saw-tooth edge.
      float jitter = (texture(uNoiseTexture, P * 0.07 + vec3(0.3, 0.1, 0.7)).g - 0.5) * 1.1
                   + (texture(uNoiseTexture, P * 0.45 + vec3(0.8, 0.4, 0.2)).b - 0.5) * 0.8;
      // Rock into rock has no top to poke through: one goes over into the other by veins, stains and grains, not at an edge.
      float grown = (isRock(c0) + (c0 == 15 ? 1.0 : 0.0)) * (isRock(c1) + (c1 == 15 ? 1.0 : 0.0));
      if (grown > 0.5) jitter = jitter * 0.75 + (texture(uNoiseTexture, P * 1.9 + vec3(0.2, 0.6, 0.1)).r - 0.5) * 0.55 + (texture(uNoiseTexture, P * 7.3 + vec3(0.7, 0.2, 0.5)).g - 0.5) * 0.45;
      // The jitter must vanish where the second layer's weight does: at full
      // strength it could make that layer win outright right up to the
      // cutoff above, which follows the triangles and drew hard,
      // jagged sand/grass lines. Fading it in keeps the boundary continuous
      // while the middle of the transition still follows the noise.
      float share1 = w1 / wSum;
      jitter *= smoothstep(0.02, 0.22, share1);
      // Tie the jitter to a fixed layer (the lower channel index), not to "c0":
      // where the two layers swap dominance, c0/c1 swap too, and a c0-relative
      // jitter flipped sign there (a 2x-jitter jump along a triangle-aligned line).
      if (c0 > c1) jitter = -jitter;
      float b0 = clamp(1.0 - share1 + jitter, 0.0, 1.0), b1 = 1.0 - b0;
      float h0 = A0.a + b0, h1 = A1.a + b1;
      float top = max(h0, h1) - (grown > 0.5 ? 0.95 : 0.3);
      float k0 = max(h0 - top, 0.0), k1 = max(h1 - top, 0.0);
      // A tall texel in a barely-present layer must not pop in at the cutoff either.
      k1 *= smoothstep(0.02, 0.08, share1);
      float kInv = 1.0 / max(k0 + k1, 1e-4);
      k0 *= kInv; k1 *= kInv;
      kLayer1 = k1;
      turf = isTurf(c0) * k0 + isTurf(c1) * k1;
      ore = isOre(c0) * k0 + isOre(c1) * k1;
      sand = isSand(c0) * k0 + isSand(c1) * k1;
      snow = isSnow(c0) * k0 + isSnow(c1) * k1;
      rock = isRock(c0) * k0 + isRock(c1) * k1;
      albedoH = A0 * k0 + A1 * k1;
      Nm = normalize(N0 * k0 + N1 * k1);
      rough = r0 * k0 + r1 * k1;
      ao = ao0 * k0 + ao1 * k1;
    }

    // Anti-tiling: blend in a second, larger-scale sample of each blended layer's
    // albedo, driven by low-frequency noise, so repeats don't line up. Both
    // layers are sampled in their blend proportion: using only the dominant
    // layer (c0) made 45% of the colour jump where the dominant layer swaps,
    // a line that follows the triangles (jagged sand/grass edges).
    if (!lowDetail || distSq < 9216.0) {
      vec3 twd = step(max(tw.yzx, tw.zxy), tw); // dominant axis
      vec2 uvBase = (twd.x > 0.5 ? P.zy : (twd.y > 0.5 ? P.xz : P.xy)) * 0.29;
      // Mip bias keeps only broad colour variation (fine ripples/cracks at 3.5x
      // scale read as giant stripes).
      float blur = mix(3.0, 5.6, rock); // on rock the blots of the lesser blur read as camouflage
      vec3 far = texture(uPbrA, vec3(uvBase * uPbrScale[c0] + vec2(0.37, 0.61), float(c0)), blur).rgb;
      if (kLayer1 > 0.001) {
        vec3 far1 = texture(uPbrA, vec3(uvBase * uPbrScale[c1] + vec2(0.37, 0.61), float(c1)), blur).rgb;
        far = mix(far, far1, kLayer1);
      }
      float mixK = smoothstep(0.35, 0.75, nMacro.g) * 0.45;
      albedoH.rgb = mix(albedoH.rgb, far, mixK);
    }

    if (rock > 0.01) {
      vec3 rc = albedoH.rgb; vec3 rn = Nm; float ra = ao;
      float inside = 1.0 - smoothstep(0.08, 0.32, DAYLIGHT);
      if (inside < 0.99) beddedRock(P, N, sqrt(distSq), rc, rn, ra);
      if (inside > 0.01) {
        vec3 ic = albedoH.rgb; vec3 in3 = Nm; float ia = ao;
        wornRock(P, N, sqrt(distSq), ic, in3, ia);
        rc = mix(rc, ic, inside); rn = mix(rn, in3, inside); ra = mix(ra, ia, inside);
      }
      albedoH.rgb = mix(albedoH.rgb, rc, rock);
      Nm = normalize(mix(Nm, rn, rock));
      ao = mix(ao, ra, rock);
    }

    // Above the reach of the waves.
    // Sand by the water (channel 5 only: red sand is the desert's own).
    float shoreSand = (c0 == 5 ? 1.0 - kLayer1 : 0.0) + (c1 == 5 ? kLayer1 : 0.0);
    float beachWet = 0.0, beachShine = 0.0, beachFoam = 0.0;
    if (shoreSand > 0.01) beachGround(P, N, sqrt(distSq), shoreSand, albedoH.rgb, Nm, rough, ao, beachWet, beachShine, beachFoam);
    float dune = sand * smoothstep(1.5, 5.0, P.y - uWaterLevel) * smoothstep(0.35, 0.7, DAYLIGHT);
    if (dune > 0.01 && distSq < 4900.0) sandRipples(P, N.y, dune, Nm, albedoH.rgb, ao);

    if (snow > 0.01) snowDrifts(P, N.y, sqrt(distSq), snow, Nm, albedoH.rgb, rough, ao);
    if (snow + sand > 0.05 && distSq < 2304.0) footprints(P, sqrt(distSq), snow, sand, Nm, albedoH.rgb, ao);

    // Baked earth round a sleeping hollow: no life has come back, nobody dug there, and it is not a cave's floor below.
    float earth = (c0 == 3 ? 1.0 - kLayer1 : 0.0) + (c1 == 3 ? kLayer1 : 0.0);
    if (earth > 0.01) {
      vec2 bare = bakedAt(P.xz);
      float dry = earth * bare.y * (1.0 - smoothstep(0.7, 1.0, bare.x)) * smoothstep(0.55, 0.8, N.y) * smoothstep(0.35, 0.7, DAYLIGHT) * step(abs(P.y - groundTexel(ivec2(floor(P.xz))).x), 2.0);
      if (dry > 0.01) dryEarth(P, sqrt(distSq), dry, bare.x, lifeAt(P.xz), Nm, albedoH.rgb, rough, ao);
    }

    if (vBaked.w > 0.02 && ore > 0.02) {
      vec3 cc = albedoH.rgb; float cr = rough;
      copperVein(P, vBaked.w, cc, cr);
      albedoH.rgb = mix(albedoH.rgb, cc, ore);
      rough = mix(rough, cr, ore);
    }

    // Turf takes the colour of the grass growing on it: thatch and shade between
    // the blades up close, the whole sward where the blades have faded out.
    float turfUp = turf * smoothstep(0.45, 0.68, N.y);
    if (turfUp > 0.01) {
      Meadow m = meadowAt(P.xz, groundTexel(ivec2(floor(P.xz))).z);
      float detail = clamp(dot(albedoH.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.10, 0.35, 1.9);
      vec3 sward = farSward(m, P.xz) * mix(1.0, detail, 0.3);
      vec3 thatch = mix(m.root * 1.1, albedoH.rgb * vec3(0.62, 0.58, 0.42), 0.45) * mix(1.0, detail, 0.7);
      // Blades cast no shadow of their own: long grass keeps its floor dark, cropped grass lets the sun in.
      float top = step(abs(P.y - groundTexel(ivec2(floor(P.xz))).x), 2.0); // not a cave's floor below it
      vec2 wood = shadeAt(P.xz) * top;
      thatch *= mix(mix(0.62, 0.36, smoothstep(0.2, 0.5, m.height) * (1.0 - wood.x)), 0.95, wearAt(P.xz).x * top);
      float whole = smoothstep(12.0, 75.0, sqrt(distSq));
      if (wood.x > 0.01) {
        // Under the trees: last year's leaves in drifts on dark soil, moss about the trunks.
        float bare = 1.0 - tuftAt(P.xz) * 0.75;
        vec4 leaves = texture(uPbrA, vec3(P.xz * uPbrScale[0] * 1.35, 0.0));
        leaves.rgb = mix(vec3(0.92, 0.66, 0.42) * dot(leaves.rgb, vec3(0.3, 0.6, 0.1)), leaves.rgb, 0.35) * 0.74;
        float litter = litterOf(wood.x, tuftAt(P.xz), leaves.a);
        vec3 mossy = vec3(0.050, 0.060, 0.012) * mix(0.45, 1.3, leaves.a);
        float moss = smoothstep(0.55, 0.95, wood.y + (leaves.a - 0.5) * 0.7 + (tuftAt(P.xz * 2.3) - 0.5) * 0.5) * 0.85;
        thatch = mix(mix(thatch, leaves.rgb, litter), mossy, moss);
        sward = mix(sward, mix(sward * 0.8, vec3(0.060, 0.052, 0.024), bare * 0.7), wood.x);
      }
      albedoH.rgb = mix(albedoH.rgb, mix(thatch, sward, whole), turfUp);
      Nm = normalize(mix(Nm, N, turfUp * whole * 0.6));
    }

    float brook = brookAt(P.xz) * step(abs(P.y - groundTexel(ivec2(floor(P.xz))).x), 1.5);
    if (brook > 0.1 && distSq < 16900.0) {
      // Beside a brook: dark trodden earth, ragged at the turf; in it, gravel washed out of the earth.
      float e = brook + (surfNoise(P.xz * 1.9) - 0.5) * 0.11 + (surfNoise(P.xz * 6.0) - 0.5) * 0.05;
      float bank = smoothstep(0.34, 0.43, e), bed = smoothstep(0.42, 0.56, e);
      vec4 pa; vec4 pb;
      pebbleBed(P.xz, 0.6, pa, pb);
      float lum = clamp(dot(albedoH.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.10, 0.5, 1.6);
      vec3 earth = vec3(0.050, 0.035, 0.022) * mix(0.75, 1.25, surfNoise(P.xz * 11.0)) * mix(1.0, lum, 0.4);
      vec3 gravel = pa.rgb * vec3(0.62, 0.52, 0.38) * mix(0.35, 1.0, smoothstep(0.1, 0.6, pa.w));
      float stones = smoothstep(0.0, 0.2, pa.w - (1.0 - mix(0.35, 1.25, bed)) + (surfNoise(P.xz * 0.7) - 0.5) * 0.4) * bank;
      // Under water they are grown over: olive and brown, each its own shade.
      gravel *= mix(vec3(1.0), mix(vec3(0.62, 0.56, 0.34), vec3(0.95, 0.80, 0.62), smoothstep(0.35, 0.65, surfNoise(P.xz * 2.7 + 4.0))), bed);
      vec2 t = pb.xy * 2.0 - 1.0;
      albedoH.rgb = mix(albedoH.rgb, mix(earth, gravel, stones), bank);
      Nm = normalize(mix(Nm, normalize(vec3(N.x + t.x, N.y, N.z + t.y)), stones));
      float brookWet = smoothstep(0.38, 0.5, e);
      albedoH.rgb *= mix(1.0, 0.62, brookWet);
      rough = mix(rough, 0.95, bank); // no shine of its own: that is the water's, and damp earth with one stood white in the sun
      turfUp *= 1.0 - bank;
    }

    // The bed of a river and its water's edge: cobbles in silt, dark with algae, and only silt where it is deep.
    float overBed = P.y - uWaterLevel;
    if (overBed < 0.35 && overBed > -4.5 && distSq < 16900.0 && N.y > 0.5) {
      float e = overBed + (surfNoise(P.xz * 0.9) - 0.5) * 0.30 + (surfNoise(P.xz * 5.0) - 0.5) * 0.08;
      float cobbles = (1.0 - smoothstep(0.02, 0.16, e)) * smoothstep(-4.5, -2.0, overBed) * (1.0 - smoothstep(0.02, 0.2, beachAt(P.xz).w)) * smoothstep(0.35, 0.7, DAYLIGHT) * (1.0 - snow);
      if (cobbles > 0.01) {
        vec4 pa; vec4 pb;
        pebbleBed(P.xz + 11.3, 0.42, pa, pb);
        float laid = smoothstep(0.0, 0.2, pa.w - 0.42 + (surfNoise(P.xz * 0.45 + 2.0) - 0.42) * 0.9);
        vec3 silty = vec3(0.105, 0.080, 0.050) * mix(0.8, 1.2, surfNoise(P.xz * 9.0));
        vec3 grown = mix(vec3(0.60, 0.54, 0.34), vec3(0.95, 0.82, 0.64), smoothstep(0.35, 0.65, surfNoise(P.xz * 1.7 + 4.0)));
        vec3 cobble = pa.rgb * mix(vec3(0.72, 0.64, 0.52), grown * 0.75, 1.0 - smoothstep(-0.05, 0.03, overBed)) * mix(0.35, 1.0, smoothstep(0.1, 0.6, pa.w));
        vec2 t = pb.xy * 2.0 - 1.0;
        albedoH.rgb = mix(albedoH.rgb, mix(silty, cobble, laid), cobbles);
        Nm = normalize(mix(Nm, normalize(vec3(N.x + t.x, N.y, N.z + t.y)), laid * cobbles));
        albedoH.rgb *= mix(1.0, 0.7, (1.0 - smoothstep(0.0, 0.12, e)) * cobbles);
        rough = mix(rough, 0.9, cobbles);
        turfUp *= 1.0 - cobbles;
      }
    }

    vec3 accColor = albedoH.rgb;
    float accRoughness = mix(rough, 1.0, turfUp); // thatch has no shine
    float accEmission = ((c0 == 14 ? w0 : 0.0) + (c1 == 14 ? w1 : 0.0)) / wSum;
    int dominantChannel = c0;
    // Glow stone emits only from its bright veins, not the dark host rock.
    vec3 glow = accEmission * 2.0 * accColor * smoothstep(0.3, 0.6, max(accColor.r, max(accColor.g, accColor.b)));
    vec3 col = accColor;
    // Texture AO shows as contact shadow in crevices.
    col *= mix(1.0, ao, 0.65);
    N = Nm;

    // === MOSS (simulation mossiness + mossy stone) ===
    float mossMatWeight = vWc.y; float effectiveMoss = max(vSoil.y, mossMatWeight);
    if (uMossEnabled > 0.5 && effectiveMoss > 0.001 && c0 != 9) {
      float organicNoise = texture(uNoiseTexture, P * 0.35).r;
      float threshold = 1.0 - effectiveMoss;
      // Moss settles in low texels first.
      float mossMix = smoothstep(threshold - 0.4, threshold + 0.4, organicNoise + (0.5 - albedoH.a) * 0.6);
      // Moss lives on light: thin and dark in a cave, full near its mouth.
      float mossLight = smoothstep(0.04, 0.45, dot(vBaked.rgb, vec3(0.3333)));
      mossMix *= mix(0.45, 1.0, mossLight);
      col = mix(col, uColorMoss * (0.65 + 0.5 * albedoH.a) * mix(0.4, 1.0, mossLight), mossMix);
      accRoughness = mix(accRoughness, 0.92, mossMix);
    }

    // === HUMIDITY-BASED VISUAL WETNESS ===
    // Sand, stone, dirt, clay get darker and shinier; grass, snow, ice don't.
    float wettableMaterials = vWa.z + vWa.w + vWb.y + vWb.w + vWc.z + vWc.w + (vWb.x + vWd.y) * bared;
    float nonWettableMaterials = vWb.z + (vWb.x + vWd.y) * (1.0 - bared);
    float wettabilityFactor = clamp(wettableMaterials / max(wettableMaterials + nonWettableMaterials, 0.001), 0.0, 1.0);
    float humidityWetness = totalHumidity * wettabilityFactor * 0.7;
    // Rain wets open ground (sky-lit per the baked GI), not cave floors.
    float skyOpenWet = smoothstep(0.35, 0.8, DAYLIGHT);
    float rainWetness = uRain * 0.7 * wettabilityFactor * skyOpenWet;
    // Where no daylight comes the rock is damp in wide patches, most of all underfoot.
    float caveDamp = smoothstep(0.42, 0.62, texture(uNoiseTexture, P * vec3(0.11, 0.05, 0.11) + 0.63).r) * mix(0.45, 0.85, smoothstep(0.2, 0.8, N.y))
                   * (1.0 - smoothstep(0.05, 0.25, DAYLIGHT)) * max(rock, clamp(vWa.w + vWb.w, 0.0, 1.0)); // rock, dirt and clay: sand lets it through
    // The damp of the air is not what wets a beach: the waves are.
    float seaDamp = 1.0 - shoreSand * (1.0 - smoothstep(6.0, 10.0, P.y - uWaterLevel)) * smoothstep(0.1, 0.4, DAYLIGHT);
    humidityWetness *= seaDamp;
    float combinedWetness = max(max(max(vSoil.x * seaDamp, humidityWetness), rainWetness), max(caveDamp, beachWet * 0.95));
    // Water pools in low texels: wet darkening follows the height map.
    float wetMask = combinedWetness * mix(1.0, 1.4 - albedoH.a, 0.6);
    if (uWetnessEnabled > 0.5) col = mix(col, col * 0.5, clamp(wetMask, 0.0, 1.0) * 0.9);
    col *= (1.0 + macro * 0.06); accRoughness += macro * 0.05;
    col = mix(col, vec3(0.80, 0.82, 0.82), beachFoam);


    float cav = clamp(vSoil.z, 0.0, 1.0) * clamp(uCavityStrength, 0.0, 2.0);
    col *= mix(1.0, 0.65, cav); accRoughness = mix(accRoughness, 1.0, cav * 0.25);

    // Apply terrain saturation boost (in-shader, not post-processing)
    // This affects base material colors before lighting, giving natural results
    col = adjustSaturation(col, uTerrainSaturation);

    // Keeper's glow: a soft light around the camera underground and at deep
    // night. Emissive, because baked GI is ~0 in caves and scales every lit
    // term, so a real point light could never show there.
    vec3 keeperGlow = vec3(0.0);
    if (uPlayerGlow > 0.001) {
      vec3 toCam = cameraPosition - vWorldPosition;
      float d = length(toCam);
      float near = d / uPlayerGlowReach;
      float fall = (1.0 / (1.0 + near * near * 0.08)) * (1.0 - smoothstep(6.0, 16.0, near));
      float facing = max(dot(N, toCam / max(d, 1e-3)), 0.0) * 0.75 + 0.25;
      keeperGlow = col * uPlayerGlowColor * (uPlayerGlow * fall * facing);
    }

    // Apply voxel-based global illumination
    if (!lowDetail) {
      // Black and grey where a fire has burnt.
      float ember = texture(uNoiseTexture, vWorldPosition * 1.9).r;
      vec2 burnt = burnsAt(vWorldPosition, ember - 0.5);
      // Before a hearth: dry earth, trodden hard.
      col = mix(col, vec3(0.105, 0.078, 0.052) * mix(0.6, 1.3, texture(uNoiseTexture, vWorldPosition * 4.1).r), max(burnt.x - burnt.y, 0.0) * 0.9);
      col = mix(col, mix(vec3(0.016, 0.014, 0.012), vec3(0.10, 0.095, 0.09), smoothstep(0.5, 0.75, texture(uNoiseTexture, vWorldPosition * 6.3).g)), burnt.y * 0.92);
    }
    vec3 giLight = getGILight();
    float giSky = clamp(dot(giLight, vec3(0.3333)), 0.0, 1.0); // baked sky light: scales indirect light, the sun has real shadows
    // Coloured light baked from lamps and Lumina, beyond what the sky explains.
    vec3 lampTint = max(giLight - vec3(min(giLight.r, min(giLight.g, giLight.b))), vec3(0.0));
    // The tint alone is a pure colour; a real lamp is mostly white with a cast.
    vec3 giLamp = mix(lampTint, vec3(max(lampTint.r, max(lampTint.g, lampTint.b))), 0.55) * col * 0.22 * (1.0 - giSky);

    col = clamp(col, 0.0, 5.0); col += glow;
    csm_DiffuseColor = vec4(col, clamp(uOpacity, 0.0, 1.0));
    csm_Emissive = glow + keeperGlow + giLamp;
    // Apply combined wetness (simulation + humidity) to roughness - wet surfaces are shinier
    if (uWetnessEnabled > 0.5) {
      float roughnessWetness = max(max(vSoil.x * seaDamp, humidityWetness), uRain * 0.7 * wettabilityFactor * smoothstep(0.35, 0.8, DAYLIGHT));
      roughnessWetness = max(roughnessWetness, caveDamp);
      // Damp soil, not a mirror: at 0.2 wet ground below sea level caught the
      // sun as a white glare patch.
      accRoughness = mix(accRoughness, 0.45, max(roughnessWetness, beachWet * 0.7) * 0.8);
      accRoughness = mix(mix(accRoughness, 0.22, beachShine * 0.85), 0.95, beachFoam);
    }
    if (beachShine > 0.01) {
      // The film mirrors the sky, most of all along the beach toward the light.
      vec3 toEye = normalize(cameraPosition - P), away = reflect(-toEye, N);
      float glance = 0.02 + 0.98 * pow(1.0 - clamp(dot(toEye, N), 0.0, 1.0), 5.0);
      csm_Emissive += mix(uSkyBottom, uSkyTop, smoothstep(0.0, 0.55, away.y)) * (airSun.w * glance * beachShine * (1.0 - beachFoam) * 0.85 * ao);
    }
    accRoughness = max(accRoughness, clamp(uRoughnessMin, 0.0, 1.0));
    csm_Roughness = accRoughness;
    // Per-pixel normal from the PBR maps (view space) and texture AO for indirect light.
    csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    // CSM semantics: csm_AO is the occlusion AMOUNT (indirectDiffuse *= 1 - csm_AO).
    csm_AO = 1.0 - ao * giSky;

    // Debug views (window.__terrainView). Applied as overrides at the end: CSM
    // inlines this main(), so an early return would skip writing the output.
    if (uWeightsView != 0) {
      vec3 dbg = vec3(0.5);
      if (uWeightsView == 1) dbg = vec3(vWb.z);
      else if (uWeightsView == 2) dbg = vec3(vWb.x);
      else if (uWeightsView == 3) dbg = vec3(clamp((vWb.z - vWb.x) * 2.0 + 0.5, 0.0, 1.0));
      else if (uWeightsView == 4) dbg = vec3(float(c0) / 15.0, float(c1) / 15.0, w1 / max(w0 + w1, 1e-4));
      else if (uWeightsView == 5) dbg = getGILight();
      else if (uWeightsView == 6) dbg = accColor;
      else if (uWeightsView == 7) dbg = N * 0.5 + 0.5;
      csm_DiffuseColor = vec4(0.0, 0.0, 0.0, uOpacity);
      csm_Emissive = dbg;
      csm_Roughness = 1.0;
      csm_AO = 1.0;
    }
    csm_Metalness = 0.0;
  }
`;
