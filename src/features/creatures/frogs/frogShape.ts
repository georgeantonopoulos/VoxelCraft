import * as THREE from 'three';

/**
 * The body of a frog, metres: nose along +z, its feet on y = 0. It is built
 * twice with the same points, once folded up as it sits and once stretched out
 * as it leaps and swims (`aLeap`, `aLeapN`); the shader goes between the two.
 * `aPart`: 0 trunk, 1 hind leg, 2 fore leg, 3 eye; how far along it (0..1);
 * how far up its side (-1 belly .. 1 back); which side (-1, 1).
 */
type P = readonly [number, number, number];
/** Along the trunk, rump to nose: z, height of its middle, half its width, half its height. */
const SITS: readonly (readonly [number, number, number, number])[] = [
  [-0.0375, 0.0125, 0.001, 0.001], [-0.0345, 0.0135, 0.0095, 0.0075], [-0.026, 0.0170, 0.0168, 0.0120], [-0.014, 0.0215, 0.0212, 0.0152], [-0.001, 0.0262, 0.0222, 0.0166],
  [0.011, 0.0308, 0.0206, 0.0158], [0.021, 0.0345, 0.0186, 0.0132], [0.030, 0.0370, 0.0172, 0.0108], [0.038, 0.0380, 0.0140, 0.0082], [0.0445, 0.0378, 0.0088, 0.0056], [0.0485, 0.0370, 0.0036, 0.0028], [0.0495, 0.0367, 0.0004, 0.0004],
];
/** Leaping it is one line from nose to rump. */
const LEAPS = SITS.map(([z, , w, h]) => [z * 1.08, 0.022 + z * 0.10, w * 0.93, h * 0.92] as const);
const ROUND = 18;

const smooth = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** Between the points of a line, softly (Catmull-Rom). */
const along = <T extends readonly number[]>(line: readonly T[], t: number): number[] => {
  const at = Math.min(line.length - 1.0001, Math.max(0, t * (line.length - 1))), i = Math.floor(at), u = at - i;
  const p = (k: number): T => line[Math.min(line.length - 1, Math.max(0, k))];
  return line[0].map((_, c) => {
    const [a, b, d, e] = [p(i - 1)[c], p(i)[c], p(i + 1)[c], p(i + 2)[c]];
    return 0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u * u * u);
  });
};

class Skin {
  readonly at: number[] = []; readonly part: number[] = []; readonly faces: number[] = [];
  /** A sheet of rings; `ring(i, j)` gives the point and its part. */
  sheet(rings: number, round: number, ring: (i: number, j: number) => { p: P; part: readonly [number, number, number, number] }, flip = false): void {
    const first = this.at.length / 3;
    for (let i = 0; i <= rings; i++) for (let j = 0; j < round; j++) { const { p, part } = ring(i, j); this.at.push(...p); this.part.push(...part); }
    for (let i = 0; i < rings; i++) for (let j = 0; j < round; j++) {
      const a = first + i * round + j, b = first + i * round + ((j + 1) % round), c = a + round, d = b + round;
      this.faces.push(...(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
    }
  }
}

const trunk = (s: Skin, rings: typeof SITS | typeof LEAPS): void => s.sheet(30, ROUND, (i, j) => {
  const [z, y, w, h] = along(rings, i / 30), a = (j / ROUND) * Math.PI * 2, up = Math.cos(a), out = Math.sin(a), t = i / 30;
  // Two folds of skin run down the back; between them it is flat. The jaw is broad and sharp-edged.
  const fold = 1 + 0.055 * Math.exp(-(((Math.abs(a > Math.PI ? a - Math.PI * 2 : a) - 0.86) / 0.17) ** 2)) * smooth(0.12, 0.3, t) * (1 - smooth(0.62, 0.72, t));
  const flat = up > 0 ? 1 - 0.13 * up * up : 1 - 0.1 * smooth(0.65, 0.8, t);
  return { p: [out * Math.max(w, 1e-4) * fold, y + up * Math.max(h, 1e-4) * fold * flat, z], part: [0, t, up, Math.sign(out) || 1] };
});

const limb = (s: Skin, joints: readonly P[], thick: readonly number[], kind: number, side: number, from: number, to: number, steps: number, round = 8, flat = 1): void => {
  const line = joints.map(([x, y, z], i) => [x * side, y, z, thick[i]] as const), a = new THREE.Vector3(), b = new THREE.Vector3(), way = new THREE.Vector3(), out = new THREE.Vector3(), up = new THREE.Vector3();
  s.sheet(steps, round, (i, j) => {
    const t = i / steps, [x, y, z, r] = along(line, t);
    a.fromArray(along(line, Math.max(0, t - 0.03))); b.fromArray(along(line, Math.min(1, t + 0.03)));
    way.subVectors(b, a).normalize(); up.set(0, 1, 0).addScaledVector(way, -way.y);
    if (up.lengthSq() < 0.02) up.set(0, 0, 1).addScaledVector(way, -way.z);
    up.normalize(); out.crossVectors(up, way);
    const q = (j / round) * Math.PI * 2, c = Math.cos(q), d = Math.sin(q), k = i === 0 || i === steps ? 0.12 : 1, rr = Math.max(r, 0.0004) * k;
    return { p: [x + (out.x * d + up.x * c * flat) * rr, y + (out.y * d + up.y * c * flat) * rr, z + (out.z * d + up.z * c * flat) * rr], part: [kind, from + (to - from) * t, c, side] };
  });
};

const HIND = {
  sits: [[0.010, 0.0165, -0.026], [0.0225, 0.0190, -0.013], [0.0315, 0.0165, 0.0005], [0.0320, 0.0080, -0.007], [0.0290, 0.0046, -0.024], [0.0275, 0.0030, -0.030], [0.0315, 0.0022, -0.018]] as P[],
  leaps: [[0.009, 0.0190, -0.031], [0.0150, 0.0185, -0.046], [0.0185, 0.0175, -0.060], [0.0165, 0.0165, -0.078], [0.0130, 0.0155, -0.096], [0.0125, 0.0150, -0.101], [0.0145, 0.0140, -0.114]] as P[],
  thick: [0.0088, 0.0100, 0.0056, 0.0064, 0.0034, 0.0027, 0.0025],
};
const FORE = {
  sits: [[0.0145, 0.0265, 0.0125], [0.0215, 0.0200, 0.0100], [0.0262, 0.0130, 0.0085], [0.0245, 0.0070, 0.0150], [0.0228, 0.0026, 0.0205]] as P[],
  leaps: [[0.0145, 0.0205, 0.0125], [0.0195, 0.0170, 0.0060], [0.0215, 0.0145, -0.0010], [0.0200, 0.0130, -0.0090], [0.0180, 0.0120, -0.0150]] as P[],
  thick: [0.0060, 0.0050, 0.0038, 0.0035, 0.0022],
};

const legs = (s: Skin, leaping: boolean): void => {
  for (const side of [-1, 1]) {
    const hind = leaping ? HIND.leaps : HIND.sits, fore = leaping ? FORE.leaps : FORE.sits;
    limb(s, hind, HIND.thick, 1, side, 0, 0.8, 26, 10);
    limb(s, fore, FORE.thick, 2, side, 0, 0.8, 14);
    // Toes: five behind, the fourth far the longest, with skin between them; four before, bare and spread.
    const heel = hind[hind.length - 1], palm = fore[fore.length - 1];
    [0.010, 0.014, 0.019, 0.0255, 0.018].forEach((long, i) => {
      const a = leaping ? Math.PI - (i - 2) * 0.13 : -0.35 + i * 0.26, sx = Math.sin(a) * long, cz = Math.cos(a) * long, y = leaping ? heel[1] : 0.0016;
      limb(s, [heel, [heel[0] + sx * 0.5, y, heel[2] + cz * 0.5], [heel[0] + sx, y - 0.0002, heel[2] + cz]], [0.0021, leaping ? 0.0024 : 0.0021, 0.0009], 1, side, 0.82, 1, 5, 5, 0.55);
    });
    [0.0075, 0.0085, 0.0115, 0.0085].forEach((long, i) => {
      const a = (leaping ? Math.PI : 0) + (i - 1.2) * (leaping ? 0.2 : 0.52), sx = Math.sin(a) * long, cz = Math.cos(a) * long, y = leaping ? palm[1] : 0.0014;
      limb(s, [palm, [palm[0] + sx * 0.5, y, palm[2] + cz * 0.5], [palm[0] + sx, y - 0.0002, palm[2] + cz]], [0.0018, 0.0013, 0.0010], 2, side, 0.82, 1, 4, 5, 0.7);
    });
  }
};

/** Eyes: great, high, looking out to the sides, under a lid of skin. */
const eyes = (s: Skin, rings: typeof SITS | typeof LEAPS): void => {
  const [z, y, w, h] = along(rings, 0.655), lid = 0.0053, ball = 0.0047;
  for (const side of [-1, 1]) {
    const cx = side * w * 0.63, cy = y + h * 0.62;
    const round = (r: number, kind: number, dx: number, dy: number): void => s.sheet(8, 12, (i, j) => {
      const a = (i / 8) * Math.PI, b = (j / 12) * Math.PI * 2, up = Math.cos(a), sx = Math.sin(a) * Math.cos(b), sz = Math.sin(a) * Math.sin(b);
      return { p: [cx + dx * side + sx * r * (kind === 3 ? 1 : 1.0), cy + dy + up * r * (kind === 3 ? 1 : 0.92), z + sz * r * (kind === 3 ? 1 : 1.28)], part: [kind, kind === 3 ? sz * 0.5 + 0.5 : 0.655, kind === 3 ? up : 0.9, side] };
    }, true);
    round(lid, 0, -0.0012, 0);
    round(ball, 3, 0.0009, 0.0002);
  }
};

export const frogShape = (): THREE.BufferGeometry => {
  const make = (leaping: boolean): { skin: Skin; g: THREE.BufferGeometry } => {
    const skin = new Skin(), rings = leaping ? LEAPS : SITS;
    trunk(skin, rings); legs(skin, leaping); eyes(skin, rings);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(skin.at, 3)); g.setIndex(skin.faces); g.computeVertexNormals();
    return { skin, g };
  };
  const sits = make(false), leaps = make(true);
  sits.g.setAttribute('aLeap', leaps.g.attributes.position); sits.g.setAttribute('aLeapN', leaps.g.attributes.normal);
  sits.g.setAttribute('aPart', new THREE.Float32BufferAttribute(sits.skin.part, 4));
  return sits.g;
};
