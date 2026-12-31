import * as THREE from 'three';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { litMaterial } from '@core/render/materials';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { frogShape } from './frogShape';
import { FROG, type Frog } from './frogs';

const VERTEX = /* glsl */ `
  attribute vec3 aLeap;
  attribute vec3 aLeapN;
  attribute vec4 aPart;
  attribute vec4 aPlace;  // where it is; w: own number
  attribute vec4 aTurned; // which way it lies
  attribute vec4 aWas;    // where it was a frame ago; w: how far stretched then
  attribute vec4 aHow;    // how far stretched, how full its throat, spare, breath
  varying vec4 vPart;
  varying vec4 vOn;       // place on the body as it sits, own number
  vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  void main() {
    vec3 p = mix(position, aLeap, aHow.x), last = mix(position, aLeap, aWas.w);
    // The throat goes in and out all the time, and swells to a bubble when it calls.
    float chin = aPart.x < 0.5 ? smoothstep(0.50, 0.66, aPart.y) * (1.0 - smoothstep(0.80, 0.93, aPart.y)) * (1.0 - smoothstep(-0.55, 0.25, aPart.z)) : 0.0;
    float flank = aPart.x < 0.5 ? smoothstep(0.12, 0.35, aPart.y) * (1.0 - smoothstep(0.45, 0.62, aPart.y)) * (1.0 - abs(aPart.z)) : 0.0;
    vec3 swell = vec3(aPart.w * 0.25, -0.75, 0.35) * chin * (aHow.w * 0.0011 + aHow.y * 0.0105) + vec3(aPart.w, 0.0, 0.0) * flank * (0.0004 * aHow.w + 0.0018 * aHow.y);
    p += swell; last += swell;
    float size = 1.08 + 0.40 * aPlace.w;
    csm_Position = aPlace.xyz + turned(p * size, aTurned);
    csm_PositionLast = aWas.xyz + turned(last * size, aTurned);
    csm_Normal = turned(normalize(mix(normal, aLeapN, aHow.x) + vec3(0.0, -0.6, 0.3) * chin * aHow.y), aTurned);
    vPart = aPart; vOn = vec4(position, aPlace.w);
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoiseTexture;
  varying vec4 vPart;
  varying vec4 vOn;
  void main() {
    float own = vOn.w, along = vPart.y, up = vPart.z;
    vec3 at = vOn.xyz + own * 7.0;
    float broad = texture(uNoiseTexture, at * 9.0).r, fine = texture(uNoiseTexture, at * 26.0).g, grit = texture(uNoiseTexture, at * 120.0).r, wart = texture(uNoiseTexture, at * 62.0).b;
    // Brown, olive or russet: no two alike.
    vec3 brown = vec3(0.150, 0.088, 0.040), olive = vec3(0.098, 0.105, 0.030), russet = vec3(0.200, 0.092, 0.040);
    vec3 skin = own < 0.5 ? mix(brown, olive, smoothstep(0.15, 0.45, own)) : mix(olive, russet, smoothstep(0.55, 0.9, own));
    skin *= (0.45 + 1.1 * smoothstep(0.25, 0.75, broad)) * (0.72 + 0.56 * smoothstep(0.3, 0.7, wart));
    vec3 dark = vec3(0.020, 0.012, 0.007), pale = mix(vec3(0.44, 0.38, 0.23), vec3(0.42, 0.33, 0.12), own);
    vec3 col = skin;
    float rough = 0.42;
    if (vPart.x > 2.5) {
      // Gold round a pupil that lies level; black at its rim.
      vec2 e = vec2((along - 0.5) * 2.0, up);
      float pupil = 1.0 - smoothstep(0.85, 1.05, length(e / vec2(0.66, 0.46))), rim = smoothstep(0.72, 0.86, length(e));
      col = mix(vec3(0.36, 0.20, 0.035) * (0.35 + 1.2 * wart), vec3(0.003), max(pupil, rim));
      rough = 0.09;
    } else if (vPart.x > 0.5) {
      // Dark bars across the legs, and paler, redder skin towards the toes and beneath.
      float bars = sin(along * (vPart.x < 1.5 ? 44.0 : 34.0) + broad * 2.6);
      col = mix(col, dark, smoothstep(0.25, 0.6, bars) * smoothstep(-0.35, 0.2, up) * (1.0 - smoothstep(0.78, 0.86, along)) * 0.82);
      col = mix(col, vec3(0.27, 0.13, 0.075), smoothstep(0.76, 0.95, along) * 0.65);
      col = mix(col, pale * vec3(1.0, 0.8, 0.7), (1.0 - smoothstep(-0.7, -0.1, up)) * 0.6);
    } else {
      // Spots on the back, the two folds pale along it, a pale belly with a net of rust.
      float spots = smoothstep(0.545, 0.60, fine * 0.72 + wart * 0.30);
      col = mix(col, dark, spots * smoothstep(-0.25, 0.25, up) * 0.85);
      float off = (up - 0.66) / 0.10, fold = exp(-off * off) * smoothstep(0.12, 0.26, along) * (1.0 - smoothstep(0.62, 0.72, along));
      col = mix(col, skin * 1.75 + 0.012, fold * 0.7);
      float belly = 1.0 - smoothstep(-0.42, 0.02, up + (broad - 0.5) * 0.5);
      col = mix(col, mix(pale, vec3(0.33, 0.13, 0.035), smoothstep(0.52, 0.68, fine) * 0.55), belly);
      // The dark mask from the eye back over the ear, with the pale line of the lip under it.
      float mask = smoothstep(0.525, 0.56, along) * (1.0 - smoothstep(0.88, 0.95, along)) * smoothstep(-0.10, 0.06, up) * (1.0 - smoothstep(0.56, 0.70, up));
      col = mix(col, dark * 1.3, mask * 0.93);
      float lip = smoothstep(0.58, 0.64, along) * smoothstep(-0.34, -0.22, up) * (1.0 - smoothstep(-0.12, -0.04, up));
      col = mix(col, pale * 0.95, lip * 0.75);
      col = mix(col, dark, smoothstep(0.62, 0.66, along) * (1.0 - smoothstep(0.018, 0.045, abs(up + 0.36))) * 0.8);
    }
    if (vPart.x < 2.5) {
      csm_FragNormal = normalize(csm_FragNormal + (vec3(grit, wart, texture(uNoiseTexture, at * 120.0 + 0.4).r) - 0.5) * 0.75);
      rough = mix(0.22, 0.58, smoothstep(0.3, 0.7, grit));
    }
    csm_AO = 0.35 * (1.0 - smoothstep(0.0, 0.012, vOn.y));
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Roughness = rough;
  }
`;

const WIDE = 16;
const up = new THREE.Vector3(), ahead = new THREE.Vector3(), side = new THREE.Vector3(), basis = new THREE.Matrix4(), turn = new THREE.Quaternion();
const lasts = new WeakMap<Frog, { x: number; y: number; z: number; stretch: number; yaw: number }>();

export class FrogPicture {
  readonly mesh: THREE.Mesh;
  private readonly numbers: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(readonly most: number) {
    const shape = frogShape();
    this.geometry.setIndex(shape.index);
    for (const [name, a] of Object.entries(shape.attributes)) this.geometry.setAttribute(name, a);
    this.numbers = new Float32Array(most * WIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.numbers, WIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aPlace', 'aTurned', 'aWas', 'aHow'].forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uNoiseTexture: { value: getNoiseTexture() } },
    }));
    this.mesh.name = 'frogs'; this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.castShadow = true;
    this.mesh.userData.cost = 'frogs';
  }

  begin(): void { this.n = 0; }

  put(f: Frog, dt: number, ground: (x: number, z: number) => number): void {
    if (this.n >= this.most) return;
    let was = lasts.get(f);
    if (!was) lasts.set(f, was = { x: f.x, y: f.y, z: f.z, stretch: f.stretch, yaw: f.yaw });
    was.yaw += Math.atan2(Math.sin(f.yaw - was.yaw), Math.cos(f.yaw - was.yaw)) * (1 - Math.exp(-dt * 14));
    // On the bank it lies as the ground does; in the air and the water along its way.
    if (f.state === 'sit' || f.state === 'hide') { const e = 0.06; up.set(ground(f.x - e, f.z) - ground(f.x + e, f.z), 2 * e, ground(f.x, f.z - e) - ground(f.x, f.z + e)).normalize(); } else up.set(0, 1, 0);
    ahead.set(Math.sin(was.yaw), f.climb, Math.cos(was.yaw)).normalize();
    if (f.climb) { side.crossVectors(up, ahead).normalize(); up.crossVectors(ahead, side); } else { side.crossVectors(up, ahead).normalize(); ahead.crossVectors(side, up); }
    turn.setFromRotationMatrix(basis.makeBasis(side, up, ahead));
    const now = sharedUniforms.uTime.value as number, k = f.call > 0 ? 1 - f.call / FROG.call : 0;
    const sac = f.call > 0 ? Math.min(1, k * 9) * Math.min(1, (1 - k) * 5) * (0.86 + 0.14 * Math.sin(now * 150)) : 0;
    // Floating, only eyes and nose are out.
    const low = f.state === 'float' ? 0.030 + 0.0025 * Math.sin(now * 1.7 + f.own * 20) : 0;
    this.numbers.set([f.x, f.y - low, f.z, f.own, turn.x, turn.y, turn.z, turn.w, was.x, was.y, was.z, was.stretch, f.stretch, sac, 0, 0.5 + 0.5 * Math.sin(now * (9 + 4 * f.own) + f.own * 40)], this.n++ * WIDE);
    was.x = f.x; was.y = f.y - low; was.z = f.z; was.stretch = f.stretch;
  }

  end(): void {
    const had = this.geometry.instanceCount > 0;
    this.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n > 0 || had) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, this.n * WIDE); this.buffer.needsUpdate = true; }
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
