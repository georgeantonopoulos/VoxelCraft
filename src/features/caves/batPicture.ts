import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { litMaterial } from '@core/render/materials';
import type { Bat } from './bats';

/**
 * The body of a bat, metres: nose along +z, back along +y. Its wings are worked
 * out in the shader, from spread and beating to folded round it like a cloak.
 */
const BAT_VERTEX = /* glsl */ `
  attribute vec4 aPart;  // 0 body, 1 wing, 2 ear; along the span, from its front edge back, side
  attribute vec4 aPlace; // where it is, size
  attribute vec4 aTurned; // which way it faces
  attribute vec4 aHow;   // wingbeat, 1 folded, wingbeat a frame ago, own number
  attribute vec4 aWas;   // where it was a frame ago, how hard it beats
  varying vec4 vPart;
  varying vec4 vFur; // place on the body, own number
  vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  vec3 spread(float s, float c, float side, float beat, float eff) {
    // From the shoulder to the wrist, and on along the fingers.
    float wrist = 0.38, outer = max(s - wrist, 0.0), lead = 0.022 + 0.040 * smoothstep(0.0, wrist, s) - 0.088 * pow(outer / 0.62, 1.6);
    float finger = s < 0.38 ? s / 0.38 : (s < 0.62 ? (s - 0.38) / 0.24 : (s < 0.82 ? (s - 0.62) / 0.20 : (s - 0.82) / 0.18));
    float trail = mix(-0.066, -0.026, s * s * s) + 0.017 * sin(finger * 3.14159) * (1.0 - s * 0.6);
    float a = 0.12 + 0.80 * sin(beat) * eff, b = 0.62 * sin(beat - 1.05) * eff - 0.10, reach = 1.0 - 0.24 * max(cos(beat), 0.0) * eff;
    float x = 0.010 + 0.20 * (min(s, wrist) * cos(a) + outer * cos(a + b) * reach), y = 0.006 + 0.20 * (min(s, wrist) * sin(a) + outer * sin(a + b) * reach);
    y += 0.013 * sin(c * 3.14159) * min(s * 4.0, 1.0);
    return vec3(x * side, y, mix(lead, trail, c) - 0.02 * (1.0 - reach) * s);
  }
  vec3 cloak(float s, float c, float side) {
    float z = mix(0.060 - 0.006 * s, -0.056 + 0.020 * s, c), round = 0.20 + s * 2.05;
    float k = clamp((z + 0.062) / 0.125, 0.0, 1.0), r = 0.007 + 0.025 * smoothstep(0.0, 0.62, k) + 0.004 * abs(sin(s * 9.4)) * (1.0 - 0.6 * k);
    return vec3(sin(round) * r * side, cos(round) * r * 0.9, z);
  }
  vec3 wing(float s, float c, float side, float beat, float eff, float fold) { return mix(spread(s, c, side, beat, eff), cloak(s, c, side), fold); }
  void main() {
    float fold = aHow.y * aHow.y * (3.0 - 2.0 * aHow.y), eff = aWas.w;
    vec3 p = position, n = normal, was = position;
    if (aPart.x > 0.5 && aPart.x < 1.5) {
      float s = aPart.y, c = aPart.z, side = aPart.w, e = 0.03;
      p = wing(s, c, side, aHow.x, eff, fold);
      was = wing(s, c, side, aHow.z, eff, fold);
      vec3 ds = wing(min(s + e, 1.0), c, side, aHow.x, eff, fold) - wing(max(s - e, 0.0), c, side, aHow.x, eff, fold);
      vec3 dc = wing(s, min(c + e, 1.0), side, aHow.x, eff, fold) - wing(s, max(c - e, 0.0), side, aHow.x, eff, fold);
      n = cross(ds, dc) * side;
      n = length(n) > 1e-9 ? normalize(n) : vec3(0.0, 1.0, 0.0);
    } else {
      // The body rises as the wings go down.
      float bob = -0.010 * sin(aHow.x) * eff * (1.0 - fold), before = -0.010 * sin(aHow.z) * eff * (1.0 - fold);
      p.y += bob; was.y += before;
    }
    csm_Position = aPlace.xyz + turned(p * aPlace.w, aTurned);
    csm_PositionLast = aWas.xyz + turned(was * aPlace.w, aTurned);
    csm_Normal = turned(n, aTurned);
    vPart = aPart; vFur = vec4(position, aHow.w);
  }
`;

const BAT_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoiseTexture;
  varying vec4 vPart;
  varying vec4 vFur;
  void main() {
    float own = vFur.w;
    vec3 fur = mix(vec3(0.150, 0.108, 0.076), vec3(0.205, 0.155, 0.112), own), skin = vec3(0.062, 0.040, 0.036);
    vec3 col;
    float rough = 0.85;
    if (vPart.x > 0.5 && vPart.x < 1.5) {
      // Skin so thin that the fingers show, and light comes through it.
      float s = vPart.y, c = vPart.z;
      float bones = 1.0 - smoothstep(0.0, 0.022, min(min(abs(s - 0.38 - c * 0.02), abs(s - 0.62 * mix(0.75, 1.0, c))), abs(s - 0.82 * mix(0.62, 1.0, c))));
      bones = max(bones, 1.0 - smoothstep(0.0, 0.09, c));
      float veins = texture(uNoiseTexture, vec3(s * 1.3, c * 0.5, own)).g;
      col = skin * mix(0.75, 1.3, veins);
      col = mix(col, vec3(0.095, 0.062, 0.048), bones * 0.8);
      col = mix(col, fur, (1.0 - smoothstep(0.0, 0.16, s)) * 0.7);
      rough = 0.55;
    } else if (vPart.x > 1.5) {
      col = mix(skin * 1.3, vec3(0.30, 0.165, 0.145), vPart.y * (gl_FrontFacing ? 0.0 : 1.0));
      rough = 0.6;
    } else {
      float hair = texture(uNoiseTexture, vec3(vFur.x * 24.0, vFur.y * 24.0, vFur.z * 7.0) + own).r;
      col = fur * mix(0.55, 1.45, smoothstep(0.3, 0.7, hair));
      col = mix(col, fur * 1.5 + 0.02, (1.0 - smoothstep(-0.014, 0.004, vFur.y)) * 0.6);
      col = mix(col, skin, smoothstep(0.062, 0.068, vFur.z));
    }
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Roughness = rough;
  }
`;

const body = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, part: [number, number, number, number]): void => {
    g.deleteAttribute('uv');
    const n = g.attributes.position.count, a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set(part, i * 4);
    g.setAttribute('aPart', new THREE.BufferAttribute(a, 4));
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(new THREE.SphereGeometry(1, 10, 8).rotateX(Math.PI / 2).scale(0.0235, 0.021, 0.043).translate(0, 0, 0.002), [0, 0, 0, 0]);
  add(new THREE.SphereGeometry(1, 8, 6).rotateX(Math.PI / 2).scale(0.0175, 0.0165, 0.020).translate(0, 0.002, 0.049), [0, 0, 0, 0]);
  for (const side of [-1, 1]) add(new THREE.SphereGeometry(0.012, 7, 5, 0, Math.PI).scale(0.85, 1.25, 0.5).rotateY(Math.PI).rotateX(0.35).rotateZ(-side * 0.35).translate(side * 0.012, 0.022, 0.050), [2, 1, 0, side]);
  // Feet, by which it hangs.
  for (const side of [-1, 1]) add(new THREE.CylinderGeometry(0.0042, 0.0020, 0.040, 4, 1, true).rotateX(Math.PI / 2).translate(side * 0.006, 0.002, -0.055), [2, 0, 0, side]);
  const along = 12, back = 4;
  for (const side of [-1, 1]) {
    const pos: number[] = [], part: number[] = [];
    const corner = (i: number, j: number) => { pos.push(side * i / along * 0.2, 0, -j / back * 0.06); part.push(1, i / along, j / back, side); };
    for (let i = 0; i < along; i++) for (let j = 0; j < back; j++) {
      const q: [number, number][] = [[i, j], [i + 1, j], [i, j + 1], [i, j + 1], [i + 1, j], [i + 1, j + 1]];
      for (const [a, b] of side > 0 ? q : q.reverse()) corner(a, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 4));
    parts.push(g);
  }
  return mergeGeometries(parts);
};

const ahead = new THREE.Vector3(), top = new THREE.Vector3(), side = new THREE.Vector3(), basis = new THREE.Matrix4(), wish = new THREE.Quaternion(), hang = new THREE.Quaternion();
/** Which way a bat faces: head down from its perch, or along its flight, leaning into its turns. */
function facing(b: Bat, turn: THREE.Quaternion, dt: number, now: number): void {
  const a = b.own * 6.283 + Math.sin(now * (5 + 4 * b.own) + b.own * 40) * 0.30 * b.stir, sway = 0.05 + 0.25 * b.stir;
  ahead.set(b.perch.nx * 0.5 + Math.sin(now * 1.1 + b.own * 30) * sway * 0.4, -1, b.perch.nz * 0.5 + Math.cos(now * 0.9 + b.own * 50) * sway * 0.4).normalize();
  top.set(Math.cos(a), 0, Math.sin(a)); side.crossVectors(top, ahead).normalize(); top.crossVectors(ahead, side);
  hang.setFromRotationMatrix(basis.makeBasis(side, top, ahead));
  if (b.fold >= 1) { turn.copy(hang); return; }
  const v = Math.hypot(b.vx, b.vy, b.vz);
  if (v > 0.05) {
    ahead.set(b.vx / v, b.vy / v * 0.6 + 0.12, b.vz / v).normalize();
    // Leans over by how far it still has to turn.
    side.set(0, 0, 1).applyQuaternion(turn);
    const lean = Math.max(-1.1, Math.min(1.1, (side.x * ahead.z - side.z * ahead.x) * 2.2));
    top.set(0, 1, 0); side.crossVectors(top, ahead).normalize(); top.crossVectors(ahead, side);
    top.multiplyScalar(Math.cos(lean)).addScaledVector(side, -Math.sin(lean)); side.crossVectors(top, ahead).normalize();
    wish.setFromRotationMatrix(basis.makeBasis(side, top, ahead));
  } else wish.copy(hang);
  if (b.fold > 0.35) wish.slerp(hang, (b.fold - 0.35) / 0.65);
  turn.slerp(wish, 1 - Math.exp(-dt * 9));
}

const turns = new WeakMap<Bat, { turn: THREE.Quaternion; x: number; y: number; z: number; beat: number }>();

export class BatPicture {
  readonly mesh: THREE.Mesh;
  private readonly numbers: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(readonly most: number) {
    const shape = body();
    for (const [name, a] of Object.entries(shape.attributes)) this.geometry.setAttribute(name, a);
    this.numbers = new Float32Array(most * 16);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.numbers, 16, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aPlace', 'aTurned', 'aHow', 'aWas'].forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, metalness: 0, side: THREE.DoubleSide, vertexShader: BAT_VERTEX, fragmentShader: BAT_FRAGMENT, uniforms: { uNoiseTexture: { value: getNoiseTexture() } },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.cost = 'bats';
  }

  begin(): void { this.n = 0; }

  put(b: Bat, dt: number, now: number): void {
    if (this.n >= this.most) return;
    // Nudged awake, it opens its wings a little and draws them in again.
    const open = b.stir * 0.45 * Math.max(0, Math.sin(now * (3.1 + 2 * b.own) + b.own * 60)) ** 3, fold = Math.max(0, b.fold - open * b.fold), size = 1.2 + 0.35 * b.own;
    const low = 0.074 * size * b.fold, x = b.x + b.perch.nx * low * 0.5, y = b.y - low, z = b.z + b.perch.nz * low * 0.5;
    let was = turns.get(b);
    if (!was) turns.set(b, was = { turn: new THREE.Quaternion(), x, y, z, beat: b.beat });
    if (Math.hypot(was.x - x, was.y - y, was.z - z) > 1.5) { was.x = x; was.y = y; was.z = z; }
    facing(b, was.turn, dt, now);
    const { x: qx, y: qy, z: qz, w: qw } = was.turn;
    this.numbers.set([x, y, z, size, qx, qy, qz, qw, b.beat, fold, was.beat, b.own, was.x, was.y, was.z, b.effort], this.n++ * 16);
    was.x = x; was.y = y; was.z = z; was.beat = b.beat;
  }

  end(): void {
    const had = this.geometry.instanceCount > 0;
    this.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n > 0 || had) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, this.n * 16); this.buffer.needsUpdate = true; }
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
