/**
 * Clay of a kiln: earth with straw and grit in it, smeared on by hand, cracked
 * by the fire, blackened over the mouth, glowing inside. And the sand in its
 * pan, from a dull heap to a bright pool.
 */
export const KILN_SHADER = {
  vertex: /* glsl */ `
    attribute vec4 aLook;  // part (0 clay, 1 what melts), how far inside, soot, how open
    attribute vec4 aState; // heat, fire, melted, damp (in the pan: metal instead of sand)
    varying vec3 vAt;
    varying vec3 vN;
    varying vec4 vLook;
    varying vec4 vState;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    void main() {
      vec3 at = position;
      // The heap sinks into a pool that is a little lower than the rim.
      vec3 n = normal;
      if (aLook.x > 0.5) {
        float sunk = smoothstep(0.1, 0.9, aState.z);
        at.y = mix(at.y, 0.040, sunk);
        n = normalize(mix(normal, vec3(0.0, 1.0, 0.0), sunk));
      }
      vAt = at;
      vN = n;
      vLook = aLook;
      vState = aState;
      vAxisX = (modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
      vAxisY = (modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
      vAxisZ = (modelMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
      csm_Position = at;
      csm_Normal = n;
    }
  `,
  fragment: /* glsl */ `
    uniform highp sampler3D uNoiseTexture;
    uniform float uTime;
    varying vec3 vAt;
    varying vec3 vN;
    varying vec4 vLook;
    varying vec4 vState;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    // Thin where two slow noises cross their middle: cracks that wander and end.
    float crackAt(vec3 p) {
      vec3 q = p * vec3(1.0, 0.45, 1.0);
      float a = texture(uNoiseTexture, q * 0.23 + 0.13).r - 0.5, b = texture(uNoiseTexture, p * 1.1 + 0.7).g - 0.5, c = texture(uNoiseTexture, p * 5.0).b - 0.5;
      float where = smoothstep(0.46, 0.60, texture(uNoiseTexture, p * 0.33 + 0.55).b);
      return (1.0 - smoothstep(0.002, 0.0035 + 0.006 * where, abs(a + b * 0.10 + c * 0.02))) * where;
    }
    // Strokes of the hand run round the wall; grit and straw stand out of it.
    float heightAt(vec3 p) {
      float around = atan(p.x, p.z + 0.0001) * 0.7;
      float smear = texture(uNoiseTexture, vec3(around * 0.9, p.y * 4.6, 0.3)).r;
      float lumps = texture(uNoiseTexture, p * 3.1).g, grit = texture(uNoiseTexture, p * 13.0).b;
      return smear * 0.55 + lumps * 0.5 + grit * 0.22 - crackAt(p) * 0.3;
    }
    void main() {
      float heat = vState.x, fire = vState.y;
      float grit = texture(uNoiseTexture, vAt * 17.0).r, broad = texture(uNoiseTexture, vAt * 1.3 + 0.2).g, fine = texture(uNoiseTexture, vAt * 41.0).b;
      if (vLook.x > 0.5) {
        // Sand: pale grains, first glazed at the edge, then a pool that shines by itself.
        float gone = smoothstep(0.0, 0.85, vState.z + (broad - 0.5) * 0.25 - vLook.y * 0.15);
        vec3 grain = mix(vec3(0.19, 0.145, 0.085), vec3(0.36, 0.29, 0.19), fine) * mix(0.8, 1.1, grit);
        csm_DiffuseColor = vec4(mix(grain, vec3(0.05, 0.06, 0.03), gone), 1.0);
        // Or metal: red nuggets with black stones between them.
        float ore = vState.w, stone = smoothstep(0.50, 0.56, texture(uNoiseTexture, vAt * 4.3 + 0.4).g);
        vec3 lump = mix(mix(vec3(0.26, 0.085, 0.04), vec3(0.62, 0.25, 0.12), fine), vec3(0.018, 0.014, 0.012), stone) * mix(0.6, 1.1, grit);
        csm_DiffuseColor.rgb = mix(csm_DiffuseColor.rgb, mix(lump, vec3(0.05, 0.03, 0.01), gone), ore);
        csm_Roughness = mix(mix(0.95, 0.45, ore), 0.12, gone);
        csm_Metalness = 0.7 * ore * (1.0 - stone) * (1.0 - gone);
        float skin = texture(uNoiseTexture, vec3(vAt.xz * 5.0, uTime * 0.03)).r;
        vec3 pool = mix(vec3(0.85, 0.17, 0.01), vec3(1.0, 0.46, 0.09), smoothstep(0.35, 0.65, skin));
        // Molten bronze shines brighter, under a darker skin that breaks up.
        pool = mix(pool, mix(vec3(0.30, 0.05, 0.004), vec3(1.0, 0.48, 0.085), smoothstep(0.40, 0.60, skin)), ore);
        csm_Emissive = (pool * gone * mix(0.35, 0.8, skin) + vec3(0.5, 0.07, 0.004) * (1.0 - gone) * smoothstep(0.3, 0.8, heat)) * smoothstep(0.25, 0.9, heat);
        csm_AO = 0.0;
      } else {
        float inside = vLook.y, soot = clamp(vLook.z * 1.25 + (broad - 0.5) * 0.7 * vLook.z, 0.0, 1.0);
        float crack = crackAt(vAt) * (1.0 - vState.w);
        float straw = smoothstep(0.66, 0.72, texture(uNoiseTexture, vec3(vAt.x * 9.0 + vAt.y * 5.0, vAt.y * 34.0, vAt.z * 9.0)).r);
        vec3 dry = mix(vec3(0.092, 0.060, 0.035), vec3(0.170, 0.122, 0.076), smoothstep(0.30, 0.70, broad + (grit - 0.5) * 0.55));
        dry = mix(dry, vec3(0.27, 0.21, 0.115), straw * 0.45);
        // The foot stays damp from the ground; fresh clay is dark all over.
        float damp = max(vState.w * (0.75 + 0.5 * (broad - 0.3)), 0.6 * (1.0 - smoothstep(0.0, 0.16, vAt.y + (grit - 0.5) * 0.12)));
        vec3 clay = mix(dry, dry * vec3(0.42, 0.38, 0.35), clamp(damp, 0.0, 1.0));
        // Fired red round the mouth and inside, where the heat has been.
        float near = clamp(inside + soot * 0.4, 0.0, 1.0) * (1.0 - vState.w);
        clay = mix(clay, clay * vec3(1.35, 0.80, 0.55), near * 0.7);
        clay = mix(clay, vec3(0.016, 0.014, 0.012), clamp(soot * 0.92 + inside * mix(0.45, 0.8, broad), 0.0, 0.94) * (1.0 - 0.8 * vState.w));
        clay *= 1.0 - 0.8 * crack;
        // Grey ash lies on the hearth and drifts into its corners.
        float ash = inside * smoothstep(0.55, 0.9, normalize(vN).y) * smoothstep(0.25, 0.6, grit * 0.6 + broad * 0.6);
        clay = mix(clay, mix(vec3(0.030, 0.028, 0.026), vec3(0.115, 0.108, 0.100), fine), ash);
        csm_DiffuseColor = vec4(clay, 1.0);
        csm_Roughness = mix(0.94, 0.55, clamp(vState.w, 0.0, 1.0));
        csm_Metalness = clamp(0.8 * soot + 0.8 * crack + 0.4 * inside, 0.0, 0.8) * (1.0 - ash);
        csm_AO = clamp((1.0 - vLook.w) * 0.85 + inside * 0.35 + crack * 0.4, 0.0, 0.97);
        // Lit from the fire within, then glowing by itself.
        float flicker = 0.82 + 0.10 * sin(uTime * 7.3) + 0.06 * sin(uTime * 13.1 + 1.3);
        float low = 1.0 - smoothstep(0.15, 0.95, vAt.y);
        float lit = inside * inside * fire * flicker * mix(0.35, 1.0, low);
        float white = inside * smoothstep(0.35, 1.0, heat) * mix(0.7, 1.15, broad);
        csm_Emissive = (vec3(0.15, 0.030, 0.004) * lit * mix(0.4, 1.5, grit) + mix(vec3(0.75, 0.09, 0.004), vec3(1.0, 0.30, 0.04), heat) * white * mix(0.25, 0.75, smoothstep(0.3, 0.7, grit * 0.5 + broad * 0.5))) * (1.0 - 0.85 * ash);
        // Through a crack one sees the glow, a little.
        csm_Emissive += vec3(0.8, 0.12, 0.01) * crack * inside * smoothstep(0.6, 1.0, heat) * 0.3;
      }
      if (vLook.x < 0.5 || vState.z < 0.6) {
        float e = 0.004, h = heightAt(vAt);
        vec3 slope = vec3(heightAt(vAt + vec3(e, 0.0, 0.0)), heightAt(vAt + vec3(0.0, e, 0.0)), heightAt(vAt + vec3(0.0, 0.0, e))) - h;
        vec3 n = normalize(vN);
        slope -= n * dot(slope, n);
        n = normalize(n - slope / e * 0.016);
        csm_FragNormal = normalize((viewMatrix * vec4(vAxisX * n.x + vAxisY * n.y + vAxisZ * n.z, 0.0)).xyz);
      }
    }
  `,
};
