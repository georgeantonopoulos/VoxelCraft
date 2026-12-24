import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { hash01 } from '@core/math/noise';
import { litMaterial } from '@core/render/materials';
import type { Bat } from './bats';

/**
 * The body of a bat, metres: nose along +z, back along +y. Its wings are worked
 * out in the shader, from spread and beating to folded round it like a cloak.
 */
const BAT_VERTEX = /* glsl */ `
  attribute vec4 aPart;  // 0 body, 1 wing, 2 ear, 3 foot, 4 eye; along the span, from its front edge back, side
  attribute vec4 aPlace; // where it is, 1 under the ground
  attribute vec4 aTurned; // which way it faces
  attribute vec4 aHow;   // wingbeat, 1 folded, wingbeat a frame ago, own number
  attribute vec4 aWas;   // where it was a frame ago, how hard it beats
  attribute vec4 aFaced; // which way it faced then
  varying vec4 vPart;
  varying vec4 vFur; // place on the body, own number
  varying float vDark;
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
    // Along its sides from the hips to the wrists, which stick out beside the head; the fingers lie back along the arm.
    float front = 0.036 + 0.020 * smoothstep(0.30, 0.55, s) * (1.0 - smoothstep(0.55, 0.85, s)) - 0.010 * smoothstep(0.75, 1.0, s);
    float z = mix(front, -0.052 + 0.014 * s, c), round = 0.42 + s * 1.62;
    float k = clamp((z + 0.060) / 0.080, 0.0, 1.0), r = 0.0060 + 0.0195 * k * k * (3.0 - 2.0 * k) + 0.0030 * abs(sin(s * 9.4)) * (1.0 - 0.5 * k) - 0.0040 * smoothstep(0.030, 0.056, z);
    return vec3(sin(round) * r * side, cos(round) * r * 0.92, z);
  }
  vec3 wing(float s, float c, float side, float beat, float eff, float fold) { return mix(spread(s, c, side, beat, eff), cloak(s, c, side), fold); }
  void main() {
    float fold = aHow.y * aHow.y * (3.0 - 2.0 * aHow.y), eff = aWas.w;
    vec3 p = position, n = normal, was = position;
    float size = 1.2 + 0.35 * aHow.w;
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
    csm_Position = aPlace.xyz + turned(p * size, aTurned);
    csm_PositionLast = aWas.xyz + turned(was * size, aFaced);
    csm_Normal = turned(n, aTurned);
    vDark = aPlace.w;
    vPart = aPart; vFur = vec4(position, aHow.w);
  }
`;

const BAT_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoiseTexture;
  varying vec4 vPart;
  varying vec4 vFur;
  varying float vDark;
  void main() {
    float own = vFur.w;
    vec3 fur = mix(vec3(0.030, 0.0185, 0.012), vec3(0.054, 0.037, 0.024), own), skin = vec3(0.012, 0.0075, 0.007);
    vec3 col;
    float rough = 0.95;
    if (vPart.x > 0.5 && vPart.x < 1.5) {
      // Skin so thin that the fingers show, and light comes through it.
      float s = vPart.y, c = vPart.z;
      float bones = 1.0 - smoothstep(0.0, 0.022, min(min(abs(s - 0.38 - c * 0.02), abs(s - 0.62 * mix(0.75, 1.0, c))), abs(s - 0.82 * mix(0.62, 1.0, c))));
      bones = max(bones, 1.0 - smoothstep(0.0, 0.09, c));
      float veins = texture(uNoiseTexture, vec3(s * 1.3, c * 0.5, own)).g;
      col = skin * mix(0.75, 1.3, veins);
      col = mix(col, vec3(0.046, 0.026, 0.024), bones * 0.8);
      col = mix(col, fur, (1.0 - smoothstep(0.0, 0.16, s)) * 0.7);
      rough = 0.94;
    } else if (vPart.x > 3.5) {
      col = vec3(0.004); rough = 0.25;
    } else if (vPart.x > 2.5) {
      col = mix(skin * 1.6, vec3(0.055, 0.026, 0.021), vPart.y);
    } else if (vPart.x > 1.5) {
      // Ears: thin skin, pink inside, dark at the rim.
      float rim = smoothstep(0.45, 1.0, vPart.z);
      col = mix(fur * 0.55, mix(vec3(0.20, 0.098, 0.078), skin * 2.0, rim), gl_FrontFacing ? 1.0 : 0.0);
      rough = 0.9;
    } else {
      vec3 at = vec3(vFur.x * 34.0, vFur.y * 34.0, vFur.z * 9.0) + own;
      float hair = texture(uNoiseTexture, at).r, tuft = texture(uNoiseTexture, at * 0.4 + 0.3).g;
      csm_FragNormal = normalize(csm_FragNormal + (vec3(hair, texture(uNoiseTexture, at + 0.37).r, texture(uNoiseTexture, at + 0.71).r) - 0.5) * 1.5);
      col = fur * mix(0.45, 1.5, smoothstep(0.28, 0.72, hair)) * mix(0.75, 1.2, tuft);
      col = mix(col, fur * mix(1.2, 2.1, hair) + 0.008, (1.0 - smoothstep(-0.014, 0.006, vFur.y)) * 0.6);
      col = mix(col, vec3(0.135, 0.066, 0.054), smoothstep(0.0655, 0.0705, vFur.z));
    }
    // Under the ground hardly any light comes but what one brings.
    csm_AO = vDark * 0.72;
    // Fur and wing skin have none of the sheen of polished things: as dark as this, it would turn them pale.
    csm_Metalness = vPart.x > 3.5 ? 0.0 : (vPart.x > 0.5 && vPart.x < 1.5 ? 0.85 : 0.72);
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
  // From the tail to the nose: broadest at the shoulders, hardly a neck, a blunt snout.
  const rings: [number, number, number][] = [[-0.046, 0.004, 0], [-0.040, 0.0088, 0], [-0.028, 0.0140, 0], [-0.012, 0.0182, 0], [0.004, 0.0212, 0], [0.018, 0.0230, 0], [0.029, 0.0218, 0], [0.038, 0.0188, 0.001], [0.047, 0.0182, 0.002], [0.055, 0.0165, 0.002], [0.062, 0.0122, 0], [0.067, 0.0082, -0.001], [0.0715, 0.0062, -0.002], [0.074, 0.0030, -0.002]];
  const round = 12, trunk = new THREE.BufferGeometry(), at: number[] = [], faces: number[] = [];
  rings.forEach(([z, r, up], i) => {
    for (let k = 0; k < round; k++) {
      // Fur is never smooth.
      const a = (k + (i % 2) * 0.5) / round * 6.2832, shag = 1 + (i > 1 && i < 10 ? 0.13 : 0.03) * (hash01(i, k, 1, 77) - 0.5);
      at.push(Math.cos(a) * r * shag, Math.sin(a) * r * 0.93 * shag + up, z);
      if (i === 0) continue;
      const q = (i - 1) * round, w = i * round, n = (k + 1) % round, odd = i % 2 === 0;
      if (odd) faces.push(q + k, q + n, w + n, q + k, w + n, w + k); else faces.push(q + k, q + n, w + k, q + n, w + n, w + k);
    }
  });
  at.push(0, -0.002, 0.0752);
  for (let k = 0; k < round; k++) faces.push((rings.length - 1) * round + k, (rings.length - 1) * round + (k + 1) % round, rings.length * round);
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); trunk.setIndex(faces); trunk.computeVertexNormals();
  add(trunk, [0, 0, 0, 0]);
  for (const side of [-1, 1]) {
    // An ear: a pointed leaf, hollow towards the front.
    const ear = new THREE.PlaneGeometry(2, 1, 6, 5), p = ear.attributes.position, how = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const v = p.getX(i), u = p.getY(i) + 0.5, wide = 0.0098 * Math.sin(Math.PI * Math.min(1, 0.16 + u * 0.84)) ** 0.75;
      p.setXYZ(i, v * wide + side * 0.002 * u * u, u * 0.0225, 0.0055 * v * v * (1 - u * 0.6) - 0.003);
      how.set([2, 1, Math.max(Math.abs(v), u * u), side], i * 4);
    }
    ear.computeVertexNormals();
    ear.rotateX(0.55).rotateZ(-side * 0.55).translate(side * 0.0105, 0.0105, 0.047);
    ear.deleteAttribute('uv'); ear.setAttribute('aPart', new THREE.BufferAttribute(how, 4));
    parts.push(ear.toNonIndexed());
    add(new THREE.SphereGeometry(0.0019, 5, 4).translate(side * 0.0088, 0.0072, 0.0605), [4, 0, 0, side]);
    // A long thin leg, and the toes it hangs by.
    const leg = new THREE.Vector3(side * 0.0065, 0.001, -0.036), foot = new THREE.Vector3(side * 0.0115, 0.001, -0.070), way = foot.clone().sub(leg), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
    add(new THREE.CylinderGeometry(0.0014, 0.0046, way.length(), 5, 1, true).applyQuaternion(turn).translate((leg.x + foot.x) / 2, 0.001, (leg.z + foot.z) / 2), [3, 0, 0, side]);
    for (const toe of [-1, 0, 1]) add(new THREE.CylinderGeometry(0.0004, 0.0010, 0.0062, 3, 1, true).rotateX(-Math.PI / 2).rotateY(-toe * 0.45).translate(foot.x + toe * 0.0014, 0.001, foot.z - 0.0022), [3, 1, 0, side]);
  }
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

const turns = new WeakMap<Bat, { turn: THREE.Quaternion; x: number; y: number; z: number; beat: number; dark: number }>();

/** Numbers per bat. */
const WIDE = 20;

export class BatPicture {
  readonly mesh: THREE.Mesh;
  private readonly numbers: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(readonly most: number) {
    const shape = body();
    for (const [name, a] of Object.entries(shape.attributes)) this.geometry.setAttribute(name, a);
    this.numbers = new Float32Array(most * WIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.numbers, WIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aPlace', 'aTurned', 'aHow', 'aWas', 'aFaced'].forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, metalness: 0, side: THREE.DoubleSide, vertexShader: BAT_VERTEX, fragmentShader: BAT_FRAGMENT, uniforms: { uNoiseTexture: { value: getNoiseTexture() } },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.cost = 'bats';
  }

  begin(): void { this.n = 0; }

  /** `under`: is it under the ground? */
  put(b: Bat, dt: number, now: number, under: boolean): void {
    if (this.n >= this.most) return;
    // Nudged awake, it opens its wings a little and draws them in again.
    const open = b.stir * 0.45 * Math.max(0, Math.sin(now * (3.1 + 2 * b.own) + b.own * 60)) ** 3, fold = Math.max(0, b.fold - open * b.fold), size = 1.2 + 0.35 * b.own;
    const low = 0.074 * size * b.fold, x = b.x + b.perch.nx * low * 0.5, y = b.y - low, z = b.z + b.perch.nz * low * 0.5;
    let was = turns.get(b);
    if (!was) turns.set(b, was = { turn: new THREE.Quaternion(), x, y, z, beat: b.beat, dark: under ? 1 : 0 });
    if (Math.hypot(was.x - x, was.y - y, was.z - z) > 1.5) { was.x = x; was.y = y; was.z = z; }
    was.dark += ((under ? 1 : 0) - was.dark) * (1 - Math.exp(-dt * 4));
    const { x: fx, y: fy, z: fz, w: fw } = was.turn;
    facing(b, was.turn, dt, now);
    const { x: qx, y: qy, z: qz, w: qw } = was.turn;
    this.numbers.set([x, y, z, was.dark, qx, qy, qz, qw, b.beat, fold, was.beat, b.own, was.x, was.y, was.z, b.effort, fx, fy, fz, fw], this.n++ * WIDE);
    was.x = x; was.y = y; was.z = z; was.beat = b.beat;
  }

  end(): void {
    const had = this.geometry.instanceCount > 0;
    this.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n > 0 || had) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, this.n * WIDE); this.buffer.needsUpdate = true; }
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
