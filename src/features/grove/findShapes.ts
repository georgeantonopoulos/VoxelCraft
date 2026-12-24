import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FIND_SHADER } from '@core/graphics/GroundItemShaders';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { fbm3, hash3 } from '@core/math/shapeNoise';
import { litMaterial, type UniformMaterial } from '@core/render/materials';
import { FIND_KINDS, type FindKind } from './finds';

/** The shapes of the finds, in metres, lying flat: up is +Y. Drawn this much larger than real ones, or nobody would see them in the grass. */
const LARGER: Record<FindKind, number> = { flute: 1.6, comb: 2, amber: 2.5, whorl: 2.4, arrowhead: 2.4 };

/** Pushes every point about by noise, so that nothing looks turned on a lathe. */
const worn = (g: THREE.BufferGeometry, by: number, size: number): THREE.BufferGeometry => {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), at = (s: number) => (fbm3(x / size, y / size, z / size, s, 3) - 0.5) * 2 * by;
    p.setXYZ(i, x + at(1), y + at(2), z + at(3));
  }
  return g;
};
const plain = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-6);
  m.computeVertexNormals();
  return m;
};
const lathe = (outline: [number, number][], round: number): THREE.BufferGeometry => new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), round);

const SHAPES: Record<FindKind, () => THREE.BufferGeometry> = {
  // A wing bone, hollow, wider at its ends.
  flute: () => {
    const outside: [number, number][] = [], inside: [number, number][] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, y = (t - 0.5) * 0.19, r = 0.0078 + 0.0034 * Math.abs(t - 0.45) ** 1.6 * 3;
      outside.push([r, y]);
      inside.unshift([r * 0.68, y]);
    }
    const g = lathe([...outside, ...inside, outside[0]], 20);
    g.rotateZ(Math.PI / 2);
    return plain(worn(g, 0.0011, 0.03));
  },
  // Cut from antler: a curved back, and teeth, two of them broken.
  comb: () => {
    const s = new THREE.Shape(), half = 0.048, teeth = 13, pitch = (half * 2 - 0.006) / teeth;
    s.moveTo(-half, 0);
    for (let i = 0; i <= 14; i++) { const t = i / 14; s.lineTo(-half + t * half * 2, 0.026 + Math.sin(t * Math.PI) * 0.012); }
    s.lineTo(half, 0);
    for (let i = teeth - 1; i >= 0; i--) {
      const x = -half + 0.003 + i * pitch, long = i === 3 ? 0.014 : i === 4 ? 0.026 : 0.041 - Math.abs(i - 6) * 0.0008;
      s.lineTo(x + pitch * 0.86, 0); s.lineTo(x + pitch * 0.64, -long); s.lineTo(x + pitch * 0.36, -long); s.lineTo(x + pitch * 0.14, 0);
    }
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0011, bevelSize: 0.0009, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -0.002);
    g.rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    return g; // hard edges: it was sawn
  },
  amber: () => {
    const g = plain(new THREE.IcosahedronGeometry(1, 14)), p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = 0.72 + fbm3(x * 0.9, y * 0.9, z * 0.9, 4, 3) * 0.56;
      p.setXYZ(i, x * r * 0.026, y * r * 0.0135, z * r * 0.019);
    }
    g.computeVertexNormals();
    return g;
  },
  // A weight for spinning thread: a round stone with a hole.
  whorl: () => {
    const out: [number, number][] = [];
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      out.push([0.0155 + Math.cos(a) * 0.0105, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.75 * 0.0085]);
    }
    return plain(worn(lathe(out, 44), 0.0009, 0.016));
  },
  // Flint, struck thin from both sides.
  arrowhead: () => {
    const long = 48, wide = 22, points: number[] = [], index: number[] = [];
    for (const side of [1, -1]) for (let i = 0; i <= long; i++) for (let j = 0; j <= wide; j++) {
      const t = i / long, u = (j / wide) * 2 - 1;
      // Point at t = 1; barbs and a stem at the other end.
      const half = t < 0.16 ? 0.0046 : 0.0155 * (1 - ((t - 0.16) / 0.84) ** 1.45) + 0.0004;
      const nick = 1 - 0.09 * hash3(Math.floor(t * 21), Math.sign(u) + 2, side, 3) * Math.abs(u);
      const x = (t - 0.45) * 0.056, z = u * half * nick;
      // Scars run in from the edge: each its own hollow.
      const run = t * 9 + Math.abs(u) * 1.1 + (u > 0 ? 0.4 : 0) + (fbm3(t * 5, u * 1.4, side, 8, 3) - 0.5) * 3.2;
      const scar = Math.abs(run - Math.floor(run) - 0.5) * (0.4 + 1.1 * hash3(Math.floor(run), Math.sign(u) + 2, side, 6));
      const y = side * (0.0034 * Math.sqrt(Math.max(0, 1 - u * u)) * (0.62 + 0.55 * scar) * Math.min(1, (1 - t) * 6 + 0.12));
      points.push(x, y, z);
    }
    const row = wide + 1, half = (long + 1) * row;
    for (const [from, up] of [[0, true], [half, false]] as const) for (let i = 0; i < long; i++) for (let j = 0; j < wide; j++) {
      const a = from + i * row + j, b = a + row;
      index.push(...(up ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  },
};

const shapes = new Map<FindKind, THREE.BufferGeometry>(), materials = new Map<FindKind, UniformMaterial>();
export const findGeometry = (kind: FindKind): THREE.BufferGeometry => {
  let g = shapes.get(kind);
  if (!g) shapes.set(kind, g = SHAPES[kind]().scale(LARGER[kind], LARGER[kind], LARGER[kind]));
  return g;
};
export const findMaterial = (kind: FindKind): UniformMaterial => {
  let m = materials.get(kind);
  if (!m) {
    materials.set(kind, m = litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, metalness: 0,
      vertexShader: FIND_SHADER.vertex, fragmentShader: FIND_SHADER.fragment,
      uniforms: { uKind: { value: FIND_KINDS.indexOf(kind) }, uLarger: { value: LARGER[kind] }, uNoiseTexture: { value: getNoiseTexture() }, uRain: sharedUniforms.uRain, uSunDir: sharedUniforms.uSunDir },
    }));
  }
  return m;
};
