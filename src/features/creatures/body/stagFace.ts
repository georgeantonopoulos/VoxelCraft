/** Sculpt the stag once in bind space (metres, +Z toward the nose). Return
 * per-vertex offsets for closing the lids and drawing breath, before skinning.
 * Keep the original file intact: it is shared by every loaded world. */
export function stagFace(source: Float32Array, coat: Float32Array) {
  const position = source.slice();
  const motion = new Float32Array(source.length / 3 * 4);
  const ramp = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let i = 0, j = 0; i < source.length; i += 3, j += 4) {
    const x = source[i], y = source[i + 1], z = source[i + 2], side = Math.sign(x);
    if (y < 1.33 || y > 1.63 || z < 0.73 || Math.abs(x) > 0.14) continue;
    const eye = coat[i + 2] === 1;
    const dy = y - 1.5195, dz = z - 0.803;
    const socket = 1 - ramp(0.7, 1.6, Math.hypot((Math.abs(x) - 0.078) / 0.029, dy / 0.031, dz / 0.035));
    if (eye) {
      // The cornea sits just proud of the fur. Draw it back beneath the lids.
      position[i] += side * 0.002;
      motion[j] = -side * 0.009;
    } else if (socket > 0) {
      // The upper lid travels further. Let the brow and cheek follow softly.
      const lift = dy > 0 ? 0.003 : -0.001;
      position[i + 1] += lift * socket;
      motion[j] = side * 0.004 * socket;
      motion[j + 1] = (1.516 - y - lift) * socket * (1 - ramp(0.012, 0.032, Math.abs(dy)));
    }
    const muzzle = ramp(0.89, 1.07, z) * (1 - ramp(1.51, 1.56, y));
    const pad = ramp(1.428, 1.465, y) * (1 - ramp(1.485, 1.509, y)) * ramp(1.01, 1.06, z);
    // Broaden the nose leather, taper the chin and relax the corners of the lips.
    position[i] += x * (0.22 * pad - 0.10 * muzzle * (1 - ramp(1.40, 1.425, y)));
    position[i + 1] -= 0.012 * muzzle + 0.012 * ramp(0.92, 0.98, z) * (1 - ramp(1.0, 1.07, z)) * (1 - ramp(1.42, 1.46, y));
    motion[j + 2] = x * 0.13 * pad;
    motion[j + 3] = 0.004 * muzzle + 0.002 * pad;
  }
  return { position, motion };
}

export const STAG_SKIN = /* glsl */ `
  // Coordinates follow the head through every pose, including grazing.
  vec3 face = vec3(abs(vFace.x), vFace.yz);
  if (vCoat.z > 0.5 && vCoat.z < 1.5) {
    // A horizontal pupil under a wet cornea. Reflect the bright upper sky
    // toward the viewer, fading into the existing night eyeshine.
    vec2 iris = (face.zy - vec2(0.805, 1.5195)) / vec2(0.019, 0.014);
    float pupil = 1.0 - smoothstep(0.8, 1.0, length(iris * vec2(1.35, 3.8)));
    colour.rgb = mix(vec3(0.030, 0.012, 0.005), vec3(0.004, 0.002, 0.001), max(pupil, smoothstep(0.7, 1.1, length(iris))));
    // Brow and lashes keep most of the sky out of it: at a few steps a deer's eye is all but black.
    csm_AO = 0.86;
    csm_Roughness = 0.24;
    vec3 eyeView = normalize((viewMatrix * vec4(cameraPosition - vAt, 0.0)).xyz);
    vec3 glint = normalize(eyeView + mat3(viewMatrix) * vec3(0.0, 0.43, 0.0));
    // A small spark, and only a breath of sky round it: a wide one made the eye a ball of metal.
    float facing = clamp(dot(n, glint), 0.0, 1.0);
    float catchLight = pow(facing, 420.0) * 0.8 + pow(facing, 24.0) * 0.035;
    csm_Emissive += vec3(1.05, 1.16, 1.28) * catchLight * max(0.0, 1.0 - uEyeshine) * (1.0 - vFace.w);
  } else if (face.z > 0.92 && face.y < 1.52 && face.y > 1.34) {
    float tip = smoothstep(1.012, 1.065, face.z);
    float leather = tip * smoothstep(1.419, 1.438, face.y) * (1.0 - smoothstep(1.475, 1.493, face.y));
    float nostril = 1.0 - smoothstep(0.006, 0.014, length(face.xy - vec2(0.021, 1.461)));
    colour.rgb = mix(colour.rgb, vec3(0.019, 0.013, 0.011) * (1.0 - 0.92 * nostril), leather * 0.88);
    csm_Roughness = mix(csm_Roughness, 0.29 + nostril * 0.4, leather);
  }
`;
