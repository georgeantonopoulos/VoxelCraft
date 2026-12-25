import * as THREE from 'three';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { litMaterial, shaderMaterial, type UniformMaterial } from '@core/render/materials';
import { STRIDE, WORM_STRIDE } from './caveGrowth';

/** Shapes and surfaces of what grows in caves (`caveGrowth.ts` says where). */

/** A mesh drawn many times from one flat list of numbers. */
export interface Many { mesh: THREE.Mesh; numbers: Float32Array; fill: (count: number) => void; dispose: () => void }

const many = (shape: THREE.BufferGeometry, material: THREE.Material, most: number, stride: number, cost: string): Many => {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(shape.index);
  for (const [name, a] of Object.entries(shape.attributes)) geometry.setAttribute(name, a);
  const numbers = new Float32Array(most * stride), buffer = new THREE.InstancedInterleavedBuffer(numbers, stride, 1);
  geometry.setAttribute('aAt', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
  geometry.setAttribute('aOut', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
  geometry.setAttribute('aOwn', new THREE.InterleavedBufferAttribute(buffer, 4, 6));
  if (stride > STRIDE) geometry.setAttribute('aHush', new THREE.InterleavedBufferAttribute(buffer, 1, STRIDE));
  geometry.instanceCount = 0;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.userData.cost = cost;
  return {
    mesh, numbers,
    fill: (count) => { geometry.instanceCount = count; mesh.visible = count > 0; buffer.needsUpdate = true; },
    dispose: () => { geometry.dispose(); shape.dispose(); material.dispose(); },
  };
};

/** A skin laid out flat: x once round (0..1), y from one end to the other (0..1). */
const sleeve = (round: number, along: number): THREE.BufferGeometry => {
  const g = new THREE.PlaneGeometry(1, 1, round, along), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + 0.5, p.getY(i) + 0.5, 0);
  g.deleteAttribute('uv');
  return g;
};

const AT = /* glsl */ `
  attribute vec3 aAt;
  attribute vec3 aOut;
  attribute vec4 aOwn; // size, slimness, own number, light (lightOf)
`;
/** Daylight, and the light of glowing plants (see lightOf in caveGrowth). */
const LIGHT_OF = 'vec2 lightOf(float packed) { float g = floor(packed * 0.5); return vec2(packed - 2.0 * g, g / 255.0); }';
/** Matched by eye to the rock beside it (giLamp in TriplanarShader, whose colour is dimmer by then). */
const PLANT_LIGHT = 'vec3 plantLight(vec3 col, vec2 light) { return vec3(0.55, 0.95, 1.0) * col * light.y * 0.05 * (1.0 - clamp(light.x, 0.0, 1.0)); }';

const STONE_VERTEX = /* glsl */ `
  ${AT}
  varying vec3 vWhere;
  varying vec3 vOwnAt;
  varying vec4 vHow; // 0 at the rock .. 1 at the tip, own number, daylight, light of glowing plants
  ${LIGHT_OF}
  float ease(float a, float b, float x) { float k = clamp((x - a) / (b - a), 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }
  // Where its skin is: a turn round it, t from the rock to the tip. Metres, the axis along y.
  vec3 skin(float turn, float t, float hangs) {
    float size = aOwn.x, own = aOwn.z * 61.0, a = turn * (hangs > 0.5 ? 6.2831853 : -6.2831853), wide = aOwn.y, r;
    float folds = sin(a * 3.0 + own) * 0.10 + sin(a * 5.0 - own * 1.7 + t * 2.0) * 0.07;
    if (hangs > 0.5) {
      float straw = step(wide, 0.02);
      r = wide * mix(0.50 * pow(max(1.0 - t, 0.0), 0.36) * (1.0 - 0.35 * t) + 0.75 * exp(-t * 12.0), 0.36 * step(t, 0.985) + 0.7 * exp(-t * 30.0), straw);
      r *= 1.0 + folds * (1.3 - t) + 0.03 * sin(t * size * 58.0 + own + sin(a) * 0.9) + 0.17 * sin(t * size * 17.0 + own * 2.0 + sin(a + own)) * ease(0.05, 0.3, t) + 0.10 * sin(t * size * 31.0 + own * 5.0);
      r += 0.0035 * step(t, 0.985);
    } else {
      float blunt = sqrt(max(1.0 - pow(t, 5.0), 0.0));
      r = wide * (0.54 - 0.14 * t + 0.55 * exp(-t * 9.0)) * blunt;
      float tier = 0.5 + 0.5 * sin(t * size * 34.0 + aOwn.z * 9.0 + 0.8 * sin(a + own) + 0.5 * sin(a * 3.0 + own + t * 9.0));
      r *= 1.0 + folds * 0.8 + 0.30 * (sqrt(tier) - 0.6) * (0.6 + 0.8 * fract(floor(t * size * 5.4 + aOwn.z * 1.43) * 0.618 + aOwn.z)) * (1.0 - t * 0.5) + 0.12 * sin(t * size * 11.0 + own * 3.0);
    }
    vec2 round = vec2(cos(a), sin(a)) * r;
    round += vec2(sin(own + t * 2.6) - sin(own), cos(own * 1.3 + t * 2.2) - cos(own * 1.3)) * size * 0.035;
    return vec3(round.x, t * size, round.y);
  }
  vec3 stand(vec3 p, float t, float hangs) {
    float down = hangs > 0.5 ? -1.0 : 1.0;
    // Its foot follows the slope of the rock and goes a little way in.
    float slope = -(p.x * aOut.x + p.z * aOut.z) / (abs(aOut.y) < 0.3 ? 0.3 * down : aOut.y);
    float foot = 1.0 - ease(0.0, 0.35, t);
    return aAt + vec3(p.x, p.y * down + slope * foot - down * (0.02 + 0.45 * aOwn.y) * foot, p.z);
  }
  void main() {
    float hangs = aOut.y < 0.0 ? 1.0 : 0.0, t = position.y;
    // Rows lie closer together at both ends, where it bends most.
    t = mix(t, t * t * (3.0 - 2.0 * t), 0.6);
    float up = min(t + 0.012, 1.0), low = max(up - 0.024, 0.0);
    vec3 at = stand(skin(position.x, t, hangs), t, hangs);
    vec3 round = stand(skin(position.x + 0.02, min(t, 0.97), hangs), min(t, 0.97), hangs) - stand(skin(position.x - 0.02, min(t, 0.97), hangs), min(t, 0.97), hangs);
    vec3 along = stand(skin(position.x, up, hangs), up, hangs) - stand(skin(position.x, low, hangs), low, hangs);
    vec3 n = cross(round, along);
    vec3 tip = vec3(0.0, hangs > 0.5 ? -1.0 : 1.0, 0.0);
    n = length(n) > 1e-9 ? normalize(n) : tip;
    csm_Normal = normalize(mix(n, tip, ease(0.965, 1.0, t)));
    csm_Position = at;
    vWhere = at; vOwnAt = at - aAt; vHow = vec4(t, aOwn.z, lightOf(aOwn.w));
  }
`;

const STONE_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoiseTexture;
  varying vec3 vWhere;
  varying vec3 vOwnAt;
  varying vec4 vHow;
  ${PLANT_LIGHT}
  void main() {
    vec3 off = vec3(vHow.y * 3.7, vHow.y * 1.9, vHow.y * 5.3);
    float broad = texture(uNoiseTexture, vWhere * 0.31).r, mid = texture(uNoiseTexture, vWhere * 1.7 + 0.3).g, fine = texture(uNoiseTexture, vWhere * 7.9).r;
    // Every drip left its streak on the way down.
    float streak = texture(uNoiseTexture, vec3(vOwnAt.x * 5.0, vOwnAt.y * 0.9 + broad * 0.6, vOwnAt.z * 5.0) + off).r;
    float ring = texture(uNoiseTexture, vec3(vOwnAt.x * 0.4, vOwnAt.y * 4.5, vOwnAt.z * 0.4) + off).g;
    float grit = texture(uNoiseTexture, vWhere * 17.0).g;
    vec3 rub = vec3(fine, texture(uNoiseTexture, vWhere * 7.9 + 0.37).r, texture(uNoiseTexture, vWhere * 7.9 + 0.71).r) - 0.5;
    csm_FragNormal = normalize(csm_FragNormal + rub * 0.9 + (vec3(grit, mid, broad) - 0.5) * 0.35);
    vec3 young = vec3(0.285, 0.245, 0.182), old = vec3(0.150, 0.124, 0.090), iron = vec3(0.25, 0.145, 0.075);
    float fresh = clamp(vHow.x * 0.75 + 0.15 + (broad - 0.5) * 1.1, 0.0, 1.0);
    vec3 col = mix(old, young, fresh);
    col = mix(col, iron, smoothstep(0.56, 0.72, streak) * 0.5);
    col *= mix(0.86, 1.10, smoothstep(0.30, 0.70, ring)) * mix(0.72, 1.18, mid) * mix(0.8, 1.2, grit) * mix(0.80, 1.18, fine);
    // It grows out of the rock and is as grey as the rock there.
    col = mix(vec3(0.135, 0.135, 0.118) * mix(0.7, 1.25, mid), col, smoothstep(0.0, 0.22, vHow.x + (mid - 0.5) * 0.18));
    float wet = smoothstep(0.42, 0.60, streak + (vHow.x - 0.5) * 0.12);
    csm_DiffuseColor = vec4(col * mix(1.0, 0.78, wet), 1.0);
    csm_Emissive = plantLight(csm_DiffuseColor.rgb, vHow.zw);
    csm_Roughness = mix(0.72, 0.24, wet);
    csm_AO = 1.0 - clamp(0.25 + vHow.z * 1.6, 0.0, 1.0) * mix(0.55, 1.0, smoothstep(0.0, 0.25, vHow.x));
  }
`;

const FUNGUS_VERTEX = /* glsl */ `
  ${AT}
  attribute vec3 aPart; // how far up it is held, 0 stem .. 1 cap, 1 underneath
  varying vec4 vHow;    // height, cap, underneath, own number
  varying vec4 vMore;   // turn (as a circle), daylight, light of glowing plants
  ${LIGHT_OF}
  void main() {
    float size = aOwn.x, own = aOwn.z, a = own * 40.0, open = 0.75 + 0.6 * fract(own * 7.3);
    vec3 p = position;
    // Young ones are closed bells, old ones nearly flat.
    if (aPart.y > 0.5) { p.xz *= open * aOwn.y; p.y = aPart.x + (p.y - aPart.x) * (1.55 - 0.6 * open); }
    float held = p.y * (0.45 + 0.55 * p.y);
    vec2 lean = vec2(cos(a), sin(a)) * 0.08 + aOut.xz;
    p.xz += lean * held;
    float turn = own * 91.0, c = cos(turn), s = sin(turn);
    mat2 r = mat2(c, s, -s, c);
    p.xz = r * p.xz;
    vec3 n = normal; n.xz = r * n.xz; n.y -= dot(r * lean, n.xz) * p.y;
    csm_Position = aAt + vec3(0.0, -0.006, 0.0) + p * size;
    csm_Normal = normalize(n);
    vHow = vec4(p.y, aPart.y, aPart.z, own);
    vMore = vec4(position.xz, lightOf(aOwn.w));
  }
`;

const FUNGUS_FRAGMENT = /* glsl */ `
  varying vec4 vHow;
  varying vec4 vMore;
  ${PLANT_LIGHT}
  void main() {
    float cap = vHow.y, under = vHow.z, out1 = length(vMore.xy) * 2.9, turn = atan(vMore.y, vMore.x + 1e-5);
    // Fine lines run in from the rim, where the gills show through.
    float lines = 0.5 + 0.5 * sin(turn * 30.0);
    vec3 top = mix(vec3(0.115, 0.066, 0.031), vec3(0.205, 0.158, 0.100), smoothstep(0.05, 0.7, out1)) * mix(1.0, 0.76, lines * smoothstep(0.35, 0.9, out1));
    vec3 gills = vec3(0.175, 0.142, 0.100) * mix(0.5, 1.0, lines);
    vec3 stem = mix(vec3(0.080, 0.048, 0.026), vec3(0.175, 0.145, 0.103), smoothstep(0.0, 0.35, vHow.x)) * (0.85 + 0.3 * fract(vHow.w * 5.7));
    csm_DiffuseColor = vec4(mix(stem, mix(top, gills, under), cap), 1.0);
    csm_Emissive = plantLight(csm_DiffuseColor.rgb, vMore.zw);
    csm_Roughness = mix(0.62, 0.38, cap * (1.0 - under));
    // Thin flesh lets some of the light through to the shaded side.
    csm_AO = 1.0 - clamp(0.3 + vMore.z * 1.5, 0.0, 1.0) * mix(1.0, 0.75, under);
  }
`;

/** One slender mushroom of height 1: stem, bell and what is under it. */
const mushroomShape = (): THREE.BufferGeometry => {
  const pos: number[] = [], nor: number[] = [], part: number[] = [], index: number[] = [];
  const lathe = (line: [number, number][], round: number, cap: number, under: number, held: number): void => {
    const first = pos.length / 3;
    line.forEach(([r, y], j) => {
      const [r0, y0] = line[Math.max(0, j - 1)], [r1, y1] = line[Math.min(line.length - 1, j + 1)], l = Math.hypot(r1 - r0, y1 - y0) || 1;
      for (let i = 0; i <= round; i++) {
        const a = (i / round) * Math.PI * 2, out = (y0 - y1) / l * -1, up = (r0 - r1) / l;
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
        nor.push(Math.cos(a) * out, up, Math.sin(a) * out);
        part.push(held, cap, under);
      }
    });
    for (let j = 0; j + 1 < line.length; j++) for (let i = 0; i < round; i++) {
      const a = first + j * (round + 1) + i, b = a + 1, c = a + round + 1, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  };
  lathe([[0.062, 0], [0.048, 0.12], [0.041, 0.35], [0.036, 0.6], [0.035, 0.86]], 6, 0, 0, 0);
  // From the rim to the crown, then back in under it.
  lathe([[0.262, 0.70], [0.27, 0.745], [0.245, 0.835], [0.19, 0.92], [0.115, 0.975], [0.045, 0.997], [0.0005, 1]], 14, 1, 0, 0.8);
  lathe([[0.03, 0.86], [0.13, 0.82], [0.262, 0.70]], 14, 1, 1, 0.8);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  return g;
};

export const WORM_LIGHT = {
  /** Seconds to go out, and how long it stays dark before it dares again (shortest, longest), and to come back. */
  out: 0.7, dark: [16, 30] as const, back: 7,
};
/** 0 dark .. 1 alight, for a glow-worm frightened at `hush` (the shader does the same). */
export const alight = (now: number, hush: number, own: number): number => {
  const s = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const t = now - hush, wait = WORM_LIGHT.dark[0] + (WORM_LIGHT.dark[1] - WORM_LIGHT.dark[0]) * own;
  return Math.max(1 - s(0, WORM_LIGHT.out, t), s(wait, wait + WORM_LIGHT.back, t));
};

/** The new `hush` of a glow-worm while somebody is too near: asked over and over, it goes out once and stays out. */
export const frighten = (now: number, hush: number, own: number, wait: number): number => {
  // About to go out, or going.
  if (now - hush < WORM_LIGHT.out) return hush;
  const lit = alight(now, hush, own);
  if (lit < 0.02) return now - WORM_LIGHT.out - 0.01;
  if (lit > 0.98) return now + wait;
  // Only just coming back: out again from as bright as it is.
  return now - WORM_LIGHT.out * (0.5 - Math.sin(Math.asin(2 * lit - 1) / 3));
};

const WORM_VERTEX = /* glsl */ `
  ${AT}
  attribute float aHush;
  uniform float uTime;
  uniform float uPixel; // how much of a metre one pixel covers, a metre away
  varying vec3 vCorner; // corner of the piece, and which piece it is
  varying float vGlow;
  void main() {
    float own = aOwn.z, kind = position.z, t = uTime - aHush;
    float wait1 = ${WORM_LIGHT.dark[0].toFixed(1)} + ${(WORM_LIGHT.dark[1] - WORM_LIGHT.dark[0]).toFixed(1)} * own;
    float lit = max(1.0 - smoothstep(0.0, ${WORM_LIGHT.out.toFixed(1)}, t), smoothstep(wait1, wait1 + ${WORM_LIGHT.back.toFixed(1)}, t));
    lit *= aOwn.y * (0.86 + 0.14 * sin(uTime * (0.35 + own * 0.5) + own * 40.0));
    vec3 lamp = aAt + aOut * 0.012 + vec3(0.0, -0.004, 0.0), at;
    float away = max(length(cameraPosition - lamp), 0.05);
    vec3 view = (cameraPosition - lamp) / away;
    vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), view) + vec3(1e-4, 0.0, 0.0)), high = cross(view, side);
    vCorner = vec3(position.xy, kind);
    if (kind < 0.5) {
      // The rock it sits on, faintly lit.
      vec3 u = normalize(cross(aOut, vec3(0.31, 0.2, 0.93))), v = cross(aOut, u);
      at = aAt + aOut * 0.02 + (u * position.x + v * position.y) * 0.21;
      vGlow = lit * 0.045;
    } else if (kind < 1.5) {
      // The light itself: never smaller than a pixel and a half, only fainter.
      float real = 0.0045 + 0.002 * own, r = max(real, away * uPixel * 0.8);
      at = lamp + (side * position.x + high * position.y) * r * 2.4;
      vGlow = lit * 3.4 * min(1.0, pow(real / r, 1.25) + 0.05);
    } else {
      // Its thread: beads of glue on a hair of silk.
      float which = kind - 2.0, turn = own * 60.0 + which * 2.1, down = position.y * aOwn.x * (1.7 - 0.45 * which), real = 0.0014, r = max(real, away * uPixel * 0.55);
      lamp += aOut * 0.004 + vec3(cos(turn), 0.0, sin(turn)) * 0.03 * step(0.5, which);
      float drift = down * down * 1.6;
      at = lamp + vec3(sin(uTime * 0.6 + own * 30.0 + aAt.x) * drift, -down, cos(uTime * 0.47 + own * 50.0 + aAt.z) * drift) + side * position.x * r;
      vGlow = (0.05 + 0.5 * lit) * exp(-position.y * 2.6) * min(1.0, real / r + 0.04);
    }
    vGlow *= exp(-away * 0.035);
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  }
`;

const WORM_FRAGMENT = /* glsl */ `
  varying vec3 vCorner;
  varying float vGlow;
  void main() {
    float r = length(vCorner.xy), a;
    vec3 col = vec3(0.07, 0.54, 0.86);
    if (vCorner.z < 0.5) a = pow(max(1.0 - r, 0.0), 2.0);
    else if (vCorner.z < 1.5) { a = exp(-r * r * 7.0) * step(r, 1.0); col = mix(col, vec3(0.50, 0.92, 1.0), exp(-r * r * 22.0) * 0.6); }
    else { float bead = abs(fract(vCorner.y * 12.0) - 0.5) * 2.0; a = (1.0 - abs(vCorner.x)) * mix(0.16, 1.9, smoothstep(0.5, 0.85, bead)); col = mix(col, vec3(0.5, 0.75, 0.85), 0.4); }
    gl_FragColor = vec4(col * a * vGlow, 1.0);
  }
`;

const wormShape = (): THREE.BufferGeometry => {
  const pos: number[] = [], index: number[] = [];
  const quad = (kind: number): void => { const o = pos.length / 3; pos.push(-1, -1, kind, 1, -1, kind, 1, 1, kind, -1, 1, kind); index.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  quad(0); quad(1);
  for (let which = 0; which < 3; which++) {
    const steps = 4, first = pos.length / 3;
    for (let i = 0; i <= steps; i++) pos.push(-1, i / steps, 2 + which, 1, i / steps, 2 + which);
    for (let i = 0; i < steps; i++) { const o = first + i * 2; index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
};

/** `fine`: for what is close by. */
export const dripstoneMany = (most: number, fine: boolean): Many => {
  const m = many(fine ? sleeve(20, 46) : sleeve(8, 13), litMaterial({
    baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: STONE_VERTEX, fragmentShader: STONE_FRAGMENT, uniforms: { uNoiseTexture: { value: getNoiseTexture() } },
  }), most, STRIDE, 'dripstone');
  m.mesh.receiveShadow = true;
  return m;
};
export const mushroomMany = (most: number): Many => {
  const m = many(mushroomShape(), litMaterial({ baseMaterial: THREE.MeshStandardMaterial, metalness: 0, vertexShader: FUNGUS_VERTEX, fragmentShader: FUNGUS_FRAGMENT, uniforms: {} }), most, STRIDE, 'cave mushrooms');
  m.mesh.receiveShadow = true;
  return m;
};
export const wormMany = (most: number): Many & { material: UniformMaterial } => {
  const material = shaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: WORM_VERTEX, fragmentShader: WORM_FRAGMENT,
    uniforms: { uTime: sharedUniforms.uTime, uPixel: { value: 0.001 } },
  });
  return { ...many(wormShape(), material, most, WORM_STRIDE, 'glow-worms'), material };
};
