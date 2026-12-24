import * as THREE from 'three';

/**
 * Physically based clear-sky model (Rayleigh + Mie + ozone, single scattering
 * with an isotropic multiple-scattering term), after Hillaire 2020.
 *
 * The same constants drive the GPU sky (`ATMOSPHERE_GLSL`) and the CPU side
 * here, which gives the sun's colour through the air and the haze colours used
 * for aerial perspective, so light, sky, fog and reflections always agree.
 *
 * Units: distances in km, radiance relative to `SUN_ILLUMINANCE` (the sun
 * above the air). A noon sun arrives at ~5, as three.js light intensity.
 */
export const SUN_ILLUMINANCE = 6.2;

type V3 = [number, number, number];

const RG = 6360;
const RT = 6460;
const BETA_R: V3 = [5.802e-3, 13.558e-3, 33.1e-3];
const BETA_M_S = 3.996e-3;
const BETA_M_E = 4.4e-3 + 3.996e-3;
const BETA_O: V3 = [0.65e-3, 1.881e-3, 0.085e-3];
/** Brightness of light scattered more than once, per channel. */
const MULTI: V3 = [0.036, 0.05, 0.07];

export const ATMOSPHERE_GLSL = /* glsl */ `
  const float ATM_RG = ${RG.toFixed(1)};
  const float ATM_RT = ${RT.toFixed(1)};
  const vec3 ATM_BR = vec3(${BETA_R.join(', ')});
  const float ATM_BMS = ${BETA_M_S};
  const float ATM_BME = ${BETA_M_E};
  const vec3 ATM_BO = vec3(${BETA_O.join(', ')});

  float atmExit(vec3 p, vec3 d) {
    float b = dot(p, d);
    float c = dot(p, p) - ATM_RT * ATM_RT;
    return -b + sqrt(max(b * b - c, 0.0));
  }
  bool atmHitsGround(vec3 p, vec3 d) {
    float b = dot(p, d);
    float c = dot(p, p) - ATM_RG * ATM_RG;
    return b < 0.0 && b * b - c > 0.0;
  }
  vec3 atmDensity(float h) {
    return vec3(exp(-h / 8.0), exp(-h / 1.2), max(0.0, 1.0 - abs(h - 25.0) / 15.0));
  }
  vec3 atmExtinction(vec3 d, float mie) { return ATM_BR * d.x + ATM_BME * mie * d.y + ATM_BO * d.z; }

  vec3 atmTransmittance(vec3 p, vec3 dir, float mie) {
    float len = atmExit(p, dir);
    vec3 od = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      float s = (float(i) + 0.5) / 10.0;
      od += atmDensity(length(p + dir * s * s * len) - ATM_RG) * (2.0 * s / 10.0) * len;
    }
    return exp(-atmExtinction(od, mie));
  }

  // Sky radiance toward dir, for a sun of illuminance 1.
  vec3 atmSky(vec3 dir, vec3 sun, float mie) {
    vec3 o = vec3(0.0, ATM_RG + 0.15, 0.0);
    float len = atmExit(o, dir);
    if (atmHitsGround(o, dir)) {
      float b = dot(o, dir);
      len = -b - sqrt(max(b * b - (dot(o, o) - ATM_RG * ATM_RG), 0.0));
    }
    float mu = dot(dir, sun);
    float phR = 0.0596831 * (1.0 + mu * mu);
    const float g = 0.8;
    float phM = 0.1193662 * (1.0 - g * g) * (1.0 + mu * mu) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * mu, 1e-4), 1.5));
    vec3 T = vec3(1.0), L = vec3(0.0);
    float prev = 0.0;
    for (int i = 0; i < 28; i++) {
      float s = (float(i) + 1.0) / 28.0;
      float t = s * s * len;
      float dt = t - prev;
      float tm = prev + dt * 0.5;
      prev = t;
      vec3 p = o + dir * tm;
      vec3 d = atmDensity(max(length(p) - ATM_RG, 0.0));
      vec3 ext = atmExtinction(d, mie);
      vec3 stepT = exp(-ext * dt);
      vec3 sunT = atmHitsGround(p, sun) ? vec3(0.0) : atmTransmittance(p, sun, mie);
      vec3 scatR = ATM_BR * d.x;
      float scatM = ATM_BMS * mie * d.y;
      vec3 ms = vec3(${MULTI.join(', ')}) * smoothstep(-0.22, 0.35, dot(normalize(p), sun));
      vec3 S = sunT * (scatR * phR + scatM * phM) + (scatR + scatM) * ms;
      L += T * (S - S * stepT) / max(ext, vec3(1e-7));
      T *= stepT;
    }
    return L;
  }
`;

const density = (h: number): V3 => [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
const extinction = (d: V3, mie: number, c: number) => BETA_R[c] * d[0] + BETA_M_E * mie * d[1] + BETA_O[c] * d[2];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const exitDistance = (px: number, py: number, pz: number, d: THREE.Vector3) => {
  const b = px * d.x + py * d.y + pz * d.z;
  const c = px * px + py * py + pz * pz - RT * RT;
  return -b + Math.sqrt(Math.max(b * b - c, 0));
};
const hitsGround = (px: number, py: number, pz: number, d: THREE.Vector3) => {
  const b = px * d.x + py * d.y + pz * d.z;
  const c = px * px + py * py + pz * pz - RG * RG;
  return b < 0 && b * b - c > 0;
};

const transmittanceFrom = (px: number, py: number, pz: number, d: THREE.Vector3, mie: number, out: V3): V3 => {
  const len = exitDistance(px, py, pz, d);
  const od: V3 = [0, 0, 0];
  for (let i = 0; i < 10; i++) {
    const s = (i + 0.5) / 10;
    const t = s * s * len;
    const dt = ((2 * s) / 10) * len;
    const den = density(Math.hypot(px + d.x * t, py + d.y * t, pz + d.z * t) - RG);
    od[0] += den[0] * dt;
    od[1] += den[1] * dt;
    od[2] += den[2] * dt;
  }
  for (let c = 0; c < 3; c++) out[c] = Math.exp(-extinction(od, mie, c));
  return out;
};

const scratch: V3 = [0, 0, 0];

/** Colour of direct sunlight at the ground (relative to SUN_ILLUMINANCE). Fades out just below the horizon. */
export const sunTransmittance = (sun: THREE.Vector3, mie: number, out: THREE.Color): THREE.Color => {
  // The disc sinks gradually: hold the ray just above the horizon and fade.
  const d = new THREE.Vector3(sun.x, Math.max(sun.y, 0.004), sun.z).normalize();
  transmittanceFrom(0, RG + 0.15, 0, d, mie, scratch);
  const up = smooth(-0.03, 0.03, sun.y);
  return out.setRGB(scratch[0] * up, scratch[1] * up, scratch[2] * up);
};

/** Sky radiance toward `dir` for a unit sun (same integral as the GPU sky). */
export const skyRadiance = (dir: THREE.Vector3, sun: THREE.Vector3, mie: number, out: THREE.Color): THREE.Color => {
  const oy = RG + 0.15;
  let len = exitDistance(0, oy, 0, dir);
  if (hitsGround(0, oy, 0, dir)) {
    const b = oy * dir.y;
    len = -b - Math.sqrt(Math.max(b * b - (oy * oy - RG * RG), 0));
  }
  const mu = dir.dot(sun);
  const phR = 0.0596831 * (1 + mu * mu);
  const g = 0.8;
  const phM = (0.1193662 * (1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(Math.max(1 + g * g - 2 * g * mu, 1e-4), 1.5));
  const T: V3 = [1, 1, 1];
  const L: V3 = [0, 0, 0];
  const sunT: V3 = [0, 0, 0];
  let prev = 0;
  for (let i = 0; i < 20; i++) {
    const s = (i + 1) / 20;
    const t = s * s * len;
    const dt = t - prev;
    const tm = prev + dt / 2;
    prev = t;
    const px = dir.x * tm;
    const py = oy + dir.y * tm;
    const pz = dir.z * tm;
    const r = Math.hypot(px, py, pz);
    const den = density(Math.max(r - RG, 0));
    if (hitsGround(px, py, pz, sun)) sunT.fill(0);
    else transmittanceFrom(px, py, pz, sun, mie, sunT);
    const msK = smooth(-0.22, 0.35, (px * sun.x + py * sun.y + pz * sun.z) / r);
    for (let c = 0; c < 3; c++) {
      const ext = Math.max(extinction(den, mie, c), 1e-7);
      const st = Math.exp(-ext * dt);
      const sr = BETA_R[c] * den[0];
      const sm = BETA_M_S * mie * den[1];
      const S = sunT[c] * (sr * phR + sm * phM) + (sr + sm) * MULTI[c] * msK;
      L[c] += (T[c] * (S - S * st)) / ext;
      T[c] *= st;
    }
  }
  return out.setRGB(L[0], L[1], L[2]);
};
