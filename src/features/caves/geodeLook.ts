import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';

/** Skin of a geode and of its crystals. `aState`: its own number, how far it is cracked, light there (`lightOf`), 1 for crystals away from the cave. */
const VERTEX = /* glsl */ `
  attribute vec3 aPart;
  attribute vec4 aState;
  varying vec3 vPart;
  varying vec4 vState;
  varying vec3 vAt;
  varying vec3 vN;
  varying vec3 vWhere;
  varying vec3 vTurnX;
  varying vec3 vTurnY;
  varying vec3 vTurnZ;
  void main() {
    csm_Position = position;
    csm_Normal = normal;
    vWhere = (modelMatrix * vec4(position, 1.0)).xyz;
    vPart = aPart; vState = aState; vAt = position; vN = normal;
    vTurnX = (modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
    vTurnY = (modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    vTurnZ = (modelMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
  }
`;
const FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoiseTexture;
  varying vec3 vPart;
  varying vec4 vState;
  varying vec3 vAt;
  varying vec3 vN;
  varying vec3 vWhere;
  varying vec3 vTurnX;
  varying vec3 vTurnY;
  varying vec3 vTurnZ;
  void main() {
    float own = vState.x, g = floor(vState.z * 0.5 + 0.01), day = clamp(vState.z - 2.0 * g, 0.0, 1.0), plants = g / 255.0;
    vec3 off = vec3(own * 3.7, own * 1.9, own * 5.3);
    float broad = texture(uNoiseTexture, vAt * 0.27 + off).r, mid = texture(uNoiseTexture, vAt * 1.1 + off).g, fine = texture(uNoiseTexture, vAt * 3.7).b, grit = texture(uNoiseTexture, vAt * 9.0).r;
    vec3 rub = vec3(fine, texture(uNoiseTexture, vAt * 3.7 + 0.37).b, texture(uNoiseTexture, vAt * 3.7 + 0.71).b) - 0.5;
    vec3 deep = own < 0.5 ? vec3(0.115, 0.022, 0.265) : (own < 0.75 ? vec3(0.330, 0.105, 0.012) : vec3(0.250, 0.275, 0.290));
    vec3 pale = own < 0.5 ? vec3(0.430, 0.330, 0.560) : (own < 0.75 ? vec3(0.560, 0.400, 0.200) : vec3(0.560, 0.580, 0.590));
    vec3 n = vN, col, lit = vec3(0.0);
    float rough = 0.9, open = 1.0;
    if (vPart.x < 0.5) {
      // The rind: baked clay colours, dark in the creases between the knobs, dust on top.
      float knob = smoothstep(0.855, 0.97, length(vAt) + (broad - 0.5) * 0.10);
      col = mix(vec3(0.052, 0.041, 0.034), mix(vec3(0.150, 0.108, 0.078), vec3(0.205, 0.172, 0.140), smoothstep(0.42, 0.62, broad)), knob);
      col = mix(col, vec3(0.175, 0.080, 0.048), smoothstep(0.50, 0.75, broad * 0.5 + texture(uNoiseTexture, vAt * 0.6 + off).b * 0.5) * 0.5);
      col *= mix(0.70, 1.25, fine) * mix(0.82, 1.15, grit);
      n = normalize(n + (rub * 0.9 + (vec3(grit, texture(uNoiseTexture, vAt * 9.0 + 0.37).r, texture(uNoiseTexture, vAt * 9.0 + 0.71).r) - 0.5) * 0.6));
      open = mix(0.35, 1.0, knob);
      // Blows leave cracks that run along where it will break.
      float seam = abs(vAt.x + 0.09 * (texture(uNoiseTexture, vAt * 0.9 + 0.2).r - 0.5) + 0.03 * (fine - 0.5));
      float reach = vState.y * 1.6 - 0.35 - abs(atan(vAt.z, vAt.y + 1e-4)) * 0.35 + (mid - 0.5) * 0.5;
      float crack = (1.0 - smoothstep(0.004, 0.018, seam)) * smoothstep(0.0, 0.12, reach) * step(0.01, vState.y);
      col = mix(col, vec3(0.012, 0.010, 0.012), crack);
      open *= 1.0 - 0.7 * crack;
    } else if (vPart.x < 1.5) {
      // The break: brown rind, then agate in fine bands, then the milky foot of the crystals.
      float t = clamp(vPart.y + (mid - 0.5) * 0.10, 0.0, 1.0), along = t + (broad - 0.5) * 0.14 + (mid - 0.5) * 0.05;
      // No two bands alike: some broad, some a hair, some dark with iron.
      float wideB = texture(uNoiseTexture, vec3(along * 0.62, 0.31, own)).r, thinB = texture(uNoiseTexture, vec3(along * 2.3, 0.77, own)).g;
      float band = smoothstep(0.36, 0.64, wideB * 0.6 + thinB * 0.4 + 0.06 * sin(along * 74.0));
      vec3 agate = mix(vec3(0.185, 0.135, 0.105), vec3(0.430, 0.400, 0.365), band);
      col = mix(vec3(0.120, 0.085, 0.062), agate, smoothstep(0.10, 0.24, t));
      col = mix(col, mix(vec3(0.50, 0.48, 0.48), pale, 0.6), smoothstep(0.66, 0.86, t));
      col *= mix(0.85, 1.1, grit);
      rough = mix(0.8, 0.32, smoothstep(0.15, 0.3, t));
      n = normalize(n + rub * 0.35);
    } else {
      float t = vPart.x > 2.5 ? vPart.y : 0.0, id = vPart.z;
      // Milky where they are rooted, deep in colour towards the point; each takes the light of its neighbours in turn.
      float into = smoothstep(0.05, 0.75, t + (mid - 0.5) * 0.3);
      col = mix(mix(pale, vec3(0.50), 0.25), deep, into) * mix(0.75, 1.35, id);
      col = mix(col, pale, (1.0 - smoothstep(0.02, 0.05, abs(fract(t * 2.0 + id * 7.0 + mid * 0.8) - 0.5))) * 0.35);
      vec3 seen = normalize(cameraPosition - vWhere);
      vec3 out1 = normalize(vTurnX * n.x + vTurnY * n.y + vTurnZ * n.z);
      float rimmed = pow(1.0 - clamp(abs(dot(seen, out1)), 0.0, 1.0), 2.0);
      col += pale * rimmed * 0.25;
      rough = mix(0.16, 0.05, into);
      open = vPart.x > 2.5 ? mix(0.35, 1.0, smoothstep(0.0, 0.7, t)) : 0.25;
      // A face here and there throws the light of whoever comes near straight back.
      float turned = fract(dot(out1, vec3(3.1, 5.7, 4.3)) * 2.0 + dot(seen, vec3(6.1, 2.3, 7.7)) * 1.6 + id * 9.0);
      float flash = pow(max(1.0 - abs(turned - 0.5) * 7.0, 0.0), 3.0) * step(0.5, t);
      float near1 = 1.0 - smoothstep(1.5, 7.0, length(cameraPosition - vWhere));
      lit += mix(vec3(1.0), pale * 1.8, 0.4) * flash * near1 * mix(0.35, 0.10, vState.w);
      // Light goes in on one side and glows out at the points.
      lit += deep * (0.10 + 0.25 * into) * near1 * 0.55 * (1.0 - 0.7 * vState.w);
    }
    csm_FragNormal = normalize((viewMatrix * vec4(vTurnX * n.x + vTurnY * n.y + vTurnZ * n.z, 0.0)).xyz);
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Emissive = lit + vec3(0.55, 0.95, 1.0) * col * plants * 0.05 * (1.0 - day);
    csm_Roughness = rough;
    csm_Metalness = 0.0;
    float sky = max(vState.w, clamp(0.12 + day * 1.6, 0.0, 1.0));
    csm_AO = 1.0 - sky * open;
  }
`;
let kept: THREE.Material | null = null;
export const geodeMaterial = (): THREE.Material => kept ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uNoiseTexture: { value: getNoiseTexture() } },
}) as THREE.Material;
