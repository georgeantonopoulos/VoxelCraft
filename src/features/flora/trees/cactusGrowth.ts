import * as THREE from 'three';
import type { TreeMeshData } from './treeGrowth';

/**
 * A saguaro: a pleated column, arms that leave it thin, swell and turn up, a crest of spines along every
 * rib. Pure, like the trees. Both LODs grow the same stems; `low` has no pleats and no spines of its own
 * (the shader paints them), which nobody sees from where it is used.
 *
 * uv tells the shader where on the plant it is: x counts ribs (whole numbers on the crests), y runs along
 * the stem in metres. On the spines x is SPINES + 0..1 from the crest outward; on the broken foot,
 * seen once it lies on the ground, x is FLESH and y runs 0..1 from its heart to its skin.
 */
export const CACTUS_SPINES = 100;
export const CACTUS_FLESH = 200;

interface Ring { p: THREE.Vector3; dir: THREE.Vector3; r: number; along: number; pleat: number }
interface Stem { rings: Ring[]; ribs: number }

const SUNK = 0.4;
/** How deep the pleats go, as a share of the stem's radius. */
const PLEAT = 0.2;
export const SPINE_LENGTH = 0.042;

/** How many arms the individuals have: a young bare column, then older ones. */
const ARMS = [0, 2, 3, 1];

const swell = (t: number): number => t * t * (3 - 2 * t);

export function growCactus(rand: () => number, variant: number, low: boolean): TreeMeshData {
  const rr = (a: number, b: number) => a + (b - a) * rand();
  const up = new THREE.Vector3(0, 1, 0);

  /** Rings along a line of points, closed by a dome. */
  const stem = (line: THREE.Vector3[], radius: (along: number, length: number) => number, ribs: number): Stem => {
    const rings: Ring[] = [];
    let along = 0, length = 0;
    for (let i = 1; i < line.length; i++) length += line[i].distanceTo(line[i - 1]);
    line.forEach((p, i) => {
      if (i) along += p.distanceTo(line[i - 1]);
      const dir = (line[i + 1] ?? p).clone().sub(line[i - 1] ?? p).normalize();
      rings.push({ p, dir, r: radius(along, length), along, pleat: 1 });
    });
    const last = rings[rings.length - 1];
    for (const a of low ? [0.6, 0.93] : [0.3, 0.55, 0.76, 0.9, 0.98]) {
      const r = Math.sqrt(1 - a * a);
      rings.push({ p: last.p.clone().addScaledVector(last.dir, a * last.r * 1.15), dir: last.dir, r: last.r * r, along: last.along + a * last.r * 1.3, pleat: r });
    }
    return { rings, ribs };
  };

  const arms = ARMS[variant % ARMS.length];
  const height = arms ? rr(3.9, 5.0) : rr(2.7, 3.3), thick = arms ? rr(0.25, 0.29) : rr(0.2, 0.23);
  const lean = new THREE.Vector3(rr(-0.03, 0.03), 0, rr(-0.03, 0.03));
  const at = (y: number) => new THREE.Vector3(0, y, 0).addScaledVector(lean, y * y * 0.35);
  const steps = low ? 6 : 15;
  const girth = (y: number) => thick * (0.8 + 0.2 * swell(Math.min(1, Math.max(0, y / (height * 0.4))))) * (1 - 0.14 * swell(Math.max(0, y / height - 0.45) / 0.55));
  const stems = [stem(Array.from({ length: steps + 1 }, (_, i) => at(-SUNK + ((height + SUNK) * i) / steps)), (a) => girth(a - SUNK), 16)];

  let azimuth = rand() * Math.PI * 2;
  for (let i = 0; i < arms; i++) {
    azimuth += (Math.PI * 2) / Math.max(2, arms) + rr(-0.5, 0.5);
    const out = new THREE.Vector3(Math.cos(azimuth), 0, Math.sin(azimuth));
    const y = height * rr(0.34, 0.52), r = thick * rr(0.66, 0.8), bend = rr(0.26, 0.36);
    const reach = girth(y) * 0.7 + rr(0.12, 0.3), rise = Math.min(height * 0.95 - y - bend, rr(0.7, 2.0));
    const base = at(y).addScaledVector(out, girth(y) * 0.55);
    const line = [base];
    const elbow = low ? 3 : 6, column = low ? 2 : 6, sag = rr(-0.12, 0.05);
    const corner = base.clone().addScaledVector(out, reach - girth(y) * 0.3).addScaledVector(up, sag);
    for (let k = 0; k <= elbow; k++) {
      const a = (k / elbow) * Math.PI * 0.5;
      line.push(corner.clone().addScaledVector(out, Math.sin(a) * bend).addScaledVector(up, (1 - Math.cos(a)) * bend));
    }
    const foot = line[line.length - 1], tilt = out.clone().multiplyScalar(rr(-0.06, 0.1));
    for (let k = 1; k <= column; k++) line.push(foot.clone().addScaledVector(up, (rise * k) / column).addScaledVector(tilt, (rise * k) / column));
    const thin = rr(0.5, 0.62);
    stems.push(stem(line, (a, length) => r * (thin + (1 - thin) * swell(Math.min(1, a / 0.75))) * (1 - 0.1 * swell(a / length)), 12));
  }

  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], axis: number[] = [], idx: number[] = [];
  const add = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, dir: THREE.Vector3): number => {
    pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(u, v); axis.push(dir.x, dir.y, dir.z);
    return pos.length / 3 - 1;
  };
  const collision: TreeMeshData['collision'] = [];
  for (const { rings, ribs } of stems) {
    const sides = low ? 10 : ribs * 4;
    // The frame is carried along the stem, so a rib stays one rib round the elbow.
    let dir = rings[0].dir.clone();
    const ax = new THREE.Vector3(0, 0, 1).cross(dir);
    if (ax.lengthSq() < 1e-4) ax.set(1, 0, 0);
    ax.normalize();
    const points: THREE.Vector3[][] = [], outward: THREE.Vector3[][] = [];
    for (const ring of rings) {
      ax.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(dir, ring.dir));
      dir = ring.dir;
      const az = ax.clone().cross(dir);
      const round = Array.from({ length: sides + 1 }, (_, s) => { const a = ((s % sides) / sides) * Math.PI * 2; return ax.clone().multiplyScalar(Math.cos(a)).addScaledVector(az, Math.sin(a)); });
      outward.push(round);
      // Rounded crests, sharp valleys.
      points.push(round.map((o, s) => ring.p.clone().addScaledVector(o, ring.r * (low ? 1 - PLEAT * 0.35 : 1 - PLEAT * ring.pleat * (1 - Math.sqrt(Math.abs(Math.cos((s / sides) * ribs * Math.PI))))))));
    }
    const first = pos.length / 3, du = new THREE.Vector3(), dv = new THREE.Vector3();
    rings.forEach((ring, i) => {
      for (let s = 0; s <= sides; s++) {
        du.copy(points[i][(s + 1) % sides]).sub(points[i][(s - 1 + sides) % sides]);
        dv.copy(points[Math.min(rings.length - 1, i + 1)][s]).sub(points[Math.max(0, i - 1)][s]);
        const n = dv.clone().cross(du).normalize();
        if (n.dot(outward[i][s]) < 0) n.negate();
        if (i >= rings.length - 2) n.lerp(ring.dir, 0.5).normalize();
        add(points[i][s], n, (s / sides) * ribs, ring.along, ring.dir);
      }
    });
    const row = sides + 1;
    for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) {
      const a = first + i * row + s, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const end = rings[rings.length - 1], top = first + (rings.length - 1) * row;
    const tip = add(end.p.clone().addScaledVector(end.dir, end.r * 0.25), end.dir, 0, end.along + end.r, end.dir);
    for (let s = 0; s < sides; s++) idx.push(top + s, tip, top + s + 1);

    // Where the column snaps when it is felled.
    if (!low && stems[0].rings === rings) {
      const { p, dir: d } = rings[0], down = d.clone().negate();
      const rows = [0, 0.5, 1].map((share) => Array.from({ length: sides }, (_, s) => add(p.clone().lerp(points[0][s], share).addScaledVector(down, 0.05 * (1 - share) + 0.02 * share * (1 - share) * Math.sin(s * 1.7)), down, CACTUS_FLESH, share, d)));
      for (let k = 0; k < 2; k++) for (let s = 0; s < sides; s++) {
        const t = (s + 1) % sides, [a, b, c, e] = [rows[k][s], rows[k][t], rows[k + 1][s], rows[k + 1][t]];
        if (k) idx.push(a, c, b);
        idx.push(b, c, e);
      }
    }

    // A comb of spines on every crest, seen from both sides.
    if (!low) for (let rib = 0; rib < ribs; rib++) {
      let before = -1;
      rings.forEach((ring, i) => {
        const s = rib * 4, o = outward[i][s].clone().addScaledVector(ring.dir, 1 - ring.pleat).normalize();
        const along = ring.along + (rib % 2) * 0.5 * AREOLE;
        const root = add(points[i][s].clone().addScaledVector(o, -0.002), o, CACTUS_SPINES, along, ring.dir);
        add(points[i][s].clone().addScaledVector(o, SPINE_LENGTH), o, CACTUS_SPINES + 1, along, ring.dir);
        if (before >= 0) idx.push(before, before + 1, root, before + 1, root + 1, root, before, root, before + 1, before + 1, root, root + 1);
        before = root;
      });
    }

    // Three straight pieces for the column, two for an arm.
    const pieces = stems[0].rings === rings ? 3 : 2, per = Math.ceil((rings.length - 1) / pieces);
    for (let i = 0; i < rings.length - 1; i += per) {
      const a = rings[i], b = rings[Math.min(rings.length - 1, i + per)], v = b.p.clone().sub(a.p), length = v.length();
      const r = (Math.max(a.r, rings[Math.min(rings.length - 1, i + (per >> 1))].r)) / 0.25;
      collision.push({ position: a.p.clone(), quaternion: new THREE.Quaternion().setFromUnitVectors(up, v.normalize()), scale: new THREE.Vector3(r, length, r) });
    }
  }

  const count = pos.length / 3;
  let tall = 0;
  for (let i = 1; i < pos.length; i += 3) tall = Math.max(tall, pos[i]);
  return {
    wood: {
      positions: new Float32Array(pos), normals: new Float32Array(nrm), uvs: new Float32Array(uv), indices: new Uint32Array(idx),
      depth: new Float32Array(count), axis: new Float32Array(axis), origin: new Float32Array(count * 3),
    },
    leaves: { positions: new Float32Array(0), normals: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0), rand: new Float32Array(0), ao: new Float32Array(0) },
    collision,
    roosts: new Float32Array(0), // no bough
    perches: new Float32Array(stems.flatMap(({ rings }) => { const e = rings[rings.length - 1].p; return [e.x, e.y + 0.03, e.z]; })),
    height: tall,
  };
}

/** From one tuft of spines to the next along a rib (m). */
export const AREOLE = 0.032;

/** The skin of a cactus and its spines, for the wood shader: writes csm_* itself. Needs `swapNoise`, `uNoiseTexture`, `uRain`. */
export const CACTUS_GLSL = /* glsl */ `
  const vec3 SPINE = vec3(0.50, 0.43, 0.31);

  // How much of a spine from a to b covers this place; q in metres, px the size of a pixel there.
  float spineAt(vec2 q, vec2 a, vec2 b, float px) {
    vec2 ab = b - a;
    float t = clamp(dot(q - a, ab) / dot(ab, ab), 0.0, 1.0);
    float thick = 0.0011 * (1.0 - 0.75 * t), w = max(thick, px * 0.6);
    return (1.0 - smoothstep(w * 0.6, w * 1.4, length(q - a - ab * t))) * min(1.0, thick / w + 0.12);
  }

  // The comb of spines on a crest: some long ones outward, short ones to both sides.
  float spineComb(float out01, float along) {
    float cell = floor(along / ${AREOLE.toFixed(3)});
    vec2 q = vec2(out01 * ${SPINE_LENGTH.toFixed(3)}, 0.0);
    float px = max(fwidth(along), fwidth(q.x)), cover = 0.0;
    for (int i = -1; i <= 1; i++) {
      float at = (cell + float(i) + 0.5) * ${AREOLE.toFixed(3)}, turn = fract(sin((cell + float(i)) * 12.9898) * 43758.5453) - 0.5;
      q.y = along - at;
      for (int j = -2; j <= 2; j++) {
        float a = float(j) * 0.52 + turn * 0.7, reach = ${SPINE_LENGTH.toFixed(3)} * (0.95 - 0.2 * abs(float(j)) + turn * 0.25);
        cover = max(cover, spineAt(q, vec2(0.0), vec2(cos(a), sin(a)) * reach, px));
      }
    }
    return cover;
  }

  // Broken through: wet green flesh, darker under the skin, and the ring of wooden rods that holds it up.
  void cactusFlesh(vec3 p, float out01, float fine) {
    float a = atan(p.z, p.x + 1e-5) / 6.2831853 * 16.0;
    vec2 rod = vec2((fract(a) - 0.5) * out01 * 0.40, (out01 - 0.56) * 1.0);
    float d = length(rod) + (fine - 0.5) * 0.04, wood = 1.0 - smoothstep(0.045, 0.062, d);
    vec3 col = mix(vec3(0.42, 0.45, 0.24), vec3(0.24, 0.31, 0.11), smoothstep(0.55, 0.98, out01)) * mix(0.75, 1.2, fine);
    col = mix(col, vec3(0.46, 0.35, 0.20) * mix(0.7, 1.15, fine), wood);
    csm_AO = 0.0;
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Roughness = mix(0.38, 0.8, wood);
  }

  void cactusSkin(vec3 p, vec2 where, float broad, float seed) {
    float side = fract(where.x + 0.5) - 0.5, valley = abs(side) * 2.0;
    float far = smoothstep(0.15, 0.7, fwidth(where.x));
    valley = mix(valley, 0.5, far);
    float fine = texture(uNoiseTexture, p * 5.0).g;
    // Growth comes in spurts: faint rings of lighter and darker skin.
    float spurt = texture(uNoiseTexture, vec3(seed * 7.0, where.y * 0.9, 0.3)).r;
    vec3 col = mix(vec3(0.205, 0.222, 0.118), vec3(0.082, 0.104, 0.050), smoothstep(0.05, 0.95, valley));
    col *= mix(0.78, 1.18, spurt) * mix(0.82, 1.16, broad) * mix(0.92, 1.08, fine);
    col = mix(col, col * vec3(1.18, 1.02, 0.72), smoothstep(0.45, 0.7, broad) * 0.5);
    // The foot of an old one is cork: grey-brown, cracked.
    float cork = smoothstep(0.3, 0.7, 1.05 - p.y / 1.5 + (broad - 0.5) * 1.3 + (fine - 0.5) * 0.7) * step(0.0, 0.9 - length(p.xz));
    col = mix(col, vec3(0.150, 0.112, 0.074) * mix(0.45, 1.4, fine) * mix(1.0, 0.6, valley), cork * 0.92);
    // Old wounds, healed over with cork.
    float scar = smoothstep(0.66, 0.70, texture(uNoiseTexture, p * vec3(1.5, 1.0, 1.5) + seed * 9.0).b + (fine - 0.5) * 0.16) * (1.0 - cork);
    col = mix(col, vec3(0.170, 0.135, 0.090) * mix(0.5, 1.3, fine), scar * 0.85);

    // Tufts along the crests: a grey felt cushion, spines lying flat all round it.
    float shift = step(0.5, fract(floor(where.x + 0.5) * 0.5)) * 0.5;
    vec2 q = vec2(side * 0.098, (fract(where.y / ${AREOLE.toFixed(3)} + shift) - 0.5) * ${AREOLE.toFixed(3)});
    float r = length(q), px = fwidth(where.y);
    float cushion = 1.0 - smoothstep(0.0028, 0.0048 + px, r);
    float ray = r < 0.0006 ? 1.0 : 1.0 - smoothstep(0.0004, 0.0011 + px * 0.5, abs(sin(atan(q.y, q.x) * 4.5 + 0.4)) * r / 4.5);
    ray *= 1.0 - smoothstep(0.013, 0.0165, r);
    float near = 1.0 - smoothstep(0.002, 0.007, px);
    col = mix(col, SPINE * 0.62, cushion * 0.85 * near);
    col = mix(col, SPINE * 0.9, ray * 0.75 * near);
    col = mix(col, SPINE * 0.7, (1.0 - near) * 0.30 * (1.0 - smoothstep(0.1, 0.6, valley)));

    csm_AO = smoothstep(0.25, 1.0, valley) * 0.6;
    csm_DiffuseColor = vec4(col * (1.0 - 0.35 * smoothstep(0.5, 1.0, valley)) * mix(1.0, 0.75, uRain), 1.0);
    csm_Roughness = mix(mix(0.58, 0.92, max(cork, scar)), 0.4, uRain * 0.6);
  }
`;
