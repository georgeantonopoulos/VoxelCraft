import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { demoiselleShape } from './demoiselleShape';
import type { Demoiselle } from './demoiselles';

const VERTEX = /* glsl */ `
  attribute vec4 aPart;
  attribute vec4 aHinge;
  attribute vec4 aPlace;  // where it is; w: own number
  attribute vec4 aTurned; // which way it lies
  attribute vec4 aWas;    // where it was a frame ago; w: how far its wings were shut
  attribute vec4 aHow;    // wings shut, where in the beat, where a frame ago, male
  varying vec4 vPart;
  varying vec3 vOn;       // place on a wing (m), own number
  varying vec4 vGaze;     // from the eye to it, male
  vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  // A wing: swept back and lifted from its hinge. The pairs beat against each other.
  vec3 laid(vec3 p, float shut, float beat, float side, float hind) {
    float lift = mix(0.18 + 0.95 * sin(beat + hind * 2.6), 1.50 - 0.05 * hind, shut), back = mix(0.12 + 0.18 * hind, 1.20, shut);
    // Carried shut, the front edge lies uppermost.
    vec3 a = vec3(p.x * cos(back) + p.z * sin(back), p.y, p.z * cos(back) - p.x * sin(back));
    return vec3((a.x * cos(lift) - a.y * sin(lift)) * side, a.x * sin(lift) + a.y * cos(lift), a.z);
  }
  void main() {
    float size = 1.50 + 0.15 * aPlace.w;
    vec3 p = position, last = position, n = normal;
    if (aPart.x > 2.5) {
      p = aHinge.xyz + laid(position, aHow.x, aHow.y, aHinge.w, aPart.w);
      last = aHinge.xyz + laid(position, aWas.w, aHow.z, aHinge.w, aPart.w);
      n = laid(normal, aHow.x, aHow.y, aHinge.w, aPart.w);
    } else if (aPart.x > 1.5) {
      // In the air the legs are drawn up under the breast.
      float up = 0.72 * (1.0 - aHow.x), was = 0.72 * (1.0 - aWas.w);
      p.y = mix(p.y, 0.0095, up); last.y = mix(last.y, 0.0095, was);
    }
    csm_Position = aPlace.xyz + turned(p * size, aTurned);
    csm_PositionLast = aWas.xyz + turned(last * size, aTurned);
    csm_Normal = turned(normalize(n), aTurned);
    vPart = aPart; vOn = vec3(position.xz, aPlace.w); vGaze = vec4(cameraPosition - csm_Position, aHow.w);
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec4 vPart;
  varying vec3 vOn;
  varying vec4 vGaze;
  void main() {
    float male = vGaze.w, along = vPart.y, facing = abs(dot(normalize(csm_FragNormal), normalize(vGaze.xyz)));
    // Metal: the colour goes from green to blue with the way one looks at it.
    vec3 blue = mix(vec3(0.004, 0.030, 0.24), vec3(0.003, 0.115, 0.170), facing), green = mix(vec3(0.010, 0.095, 0.085), vec3(0.028, 0.120, 0.022), facing);
    vec3 col = mix(green, blue, male);
    float rough = 0.34, metal = 0.92, dim = 0.35;
    if (vPart.x > 2.5) {
      float u = along, v = vPart.z * 0.5 + 0.5;
      // The dark band of the male, soft at its ends; the female's wings are clear and green.
      float band = male * smoothstep(0.30, 0.42, u + 0.05 * sin(v * 9.0)) * (1.0 - smoothstep(0.86, 0.95, u));
      // Veins: long ones that spread, and a net of cross ones between.
      float far = length(vGaze.xyz), fine = 1.0 - smoothstep(0.5, 1.6, far);
      float rays = abs(fract(v * 7.0 + u * 0.8) - 0.5), rungs = abs(fract(vOn.x * 1150.0 + floor(v * 7.0 + u * 0.8) * 0.37) - 0.5);
      float vein = max(1.0 - smoothstep(0.06, 0.16, rays), (1.0 - smoothstep(0.10, 0.20, rungs)) * 0.7) * fine;
      vein = max(vein, 1.0 - smoothstep(0.02, 0.06, v));
      float solid = mix(mix(0.20, 0.30, 1.0 - male), 0.93, max(band, vein * 0.75));
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0), vec2(0.06711056, 0.00583715))));
      if (grain > solid) discard;
      vec3 clear1 = mix(vec3(0.15, 0.19, 0.055), vec3(0.13, 0.16, 0.05), male);
      col = mix(clear1, mix(vec3(0.002, 0.004, 0.017), vec3(0.003, 0.018, 0.060), 1.0 - facing), band);
      col = mix(col, mix(vec3(0.03, 0.09, 0.05), vec3(0.006, 0.035, 0.13), band), vein * 0.8);
      // So dark a thing would be white with sky if it shone like glass.
      rough = mix(0.45, 0.40, band); metal = mix(0.75, 0.97, band); dim = mix(0.55, 0.72, band);
    } else if (vPart.x > 1.5) { col = vec3(0.008, 0.009, 0.012); rough = 0.6; metal = 0.9; }
    else if (vPart.x > 0.5) { col = mix(vec3(0.030, 0.016, 0.012), vec3(0.070, 0.036, 0.024), smoothstep(-0.3, 0.8, vPart.z)); rough = 0.22; metal = 0.95; dim = 0.6; }
    else {
      // Joints of the tail, and the breast darker below.
      float joints = abs(fract(along * 15.0) - 0.5);
      col *= 1.0 - 0.45 * (1.0 - smoothstep(0.03, 0.12, joints));
      col *= mix(0.45, 1.0, smoothstep(-0.8, 0.1, vPart.z));
    }
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Roughness = rough; csm_Metalness = metal; csm_AO = dim;
  }
`;

const WIDE = 16;
const turn = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
const lasts = new WeakMap<Demoiselle, { x: number; y: number; z: number; fold: number; beat: number }>();

export class DemoisellePicture {
  readonly mesh: THREE.Mesh;
  private readonly numbers: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private n = 0;

  constructor(readonly most: number) {
    const shape = demoiselleShape();
    this.geometry.setIndex(shape.index);
    for (const [name, a] of Object.entries(shape.attributes)) this.geometry.setAttribute(name, a);
    this.numbers = new Float32Array(most * WIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.numbers, WIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    ['aPlace', 'aTurned', 'aWas', 'aHow'].forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, litMaterial({ baseMaterial: THREE.MeshStandardMaterial, metalness: 0, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: {} }));
    this.mesh.name = 'demoiselles'; this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.userData.cost = 'demoiselles';
  }

  begin(): void { this.n = 0; }

  put(f: Demoiselle): void {
    if (this.n >= this.most) return;
    let was = lasts.get(f);
    if (!was) lasts.set(f, was = { x: f.x, y: f.y, z: f.z, fold: f.fold, beat: f.beat });
    turn.setFromEuler(euler.set(-f.pitch, f.yaw, 0));
    this.numbers.set([f.x, f.y, f.z, f.own, turn.x, turn.y, turn.z, turn.w, was.x, was.y, was.z, was.fold, f.fold, f.beat % 6.283185, was.beat % 6.283185, f.male ? 1 : 0], this.n++ * WIDE);
    was.x = f.x; was.y = f.y; was.z = f.z; was.fold = f.fold; was.beat = f.beat;
  }

  end(): void {
    const had = this.geometry.instanceCount > 0;
    this.geometry.instanceCount = this.n; this.mesh.visible = this.n > 0;
    if (this.n > 0 || had) { this.buffer.clearUpdateRanges(); this.buffer.addUpdateRange(0, this.n * WIDE); this.buffer.needsUpdate = true; }
  }

  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
