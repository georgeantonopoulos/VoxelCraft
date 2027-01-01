import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A triton's shell, a hand and a half long: a tube wound about +Y, wider at
 * every turn. Its tip (+Y) is worn open, which is where one blows; the mouth
 * is below. `uv.x`: turns from the tip; `uv.y`: 0..1 round the tube, 0.5 at the
 * outermost, + 2 inside the mouth, 4 the worn hole.
 */
export const CONCH = { turns: 6.2, long: 0.34 } as const;
/** How much wider each turn is; the tube's middle, half its width, half its height, and how high the tip stands, all against the last turn. */
const WIDER = 1.62, OUT = 0.36, WIDE = 0.5, HIGH = 0.62, TIP = 2.3, UNIT = CONCH.long / 3.05;
const { smoothstep } = THREE.MathUtils;

const place = (turn: number, a: number, thin: number, out: THREE.Vector3): THREE.Vector3 => {
  const s = WIDER ** (turn - CONCH.turns), end = smoothstep(turn, CONCH.turns - 0.2, CONCH.turns), o = Math.cos(a), u = Math.sin(a);
  // Old lips stay on as ribs, two in three turns; fine cords run round the whole of it.
  const rib = (turn * 1.5 + 0.06) % 1, ribbed = 1 + 0.075 * Math.exp(-(((rib - 0.5) / 0.045) ** 2)) * (1 - end) * Math.max(0, o);
  const cords = 1 + 0.011 * Math.cos(a * 22) * smoothstep(o, -0.2, 0.4);
  // The last lip flares and is wavy at its edge.
  const flare = 1 + end * end * (0.30 * Math.max(0, o + 0.35) + 0.045 * Math.cos(a * 13) * smoothstep(o, -0.3, 0.3));
  const k = thin * ribbed * cords * flare;
  const r = Math.max(0.015, OUT + WIDE * o * k) * s, y = TIP * (1 - s) + HIGH * u * k * (u < 0 ? 1.22 : 1) * s, w = turn * Math.PI * 2;
  return out.set(Math.cos(w) * r, y - 0.78, Math.sin(w) * r).multiplyScalar(UNIT);
};

const tube = (from: number, to: number, along: number, round: number, thin: (t: number) => number, mark: number): THREE.BufferGeometry => {
  const at: number[] = [], uv: number[] = [], index: number[] = [], p = new THREE.Vector3(), row = round + 1;
  for (let i = 0; i <= along; i++) for (let j = 0; j <= round; j++) {
    const t = i / along, turn = from + (to - from) * t;
    // The seam runs where the turns lie on each other.
    place(turn, (j / round) * Math.PI * 2 - Math.PI, thin(t), p);
    at.push(p.x, p.y, p.z); uv.push(turn, j / round + mark);
  }
  for (let i = 0; i < along; i++) for (let j = 0; j < round; j++) { const a = i * row + j, b = a + row; index.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};

export const conchShape = (): THREE.BufferGeometry => {
  const N = CONCH.turns;
  // Outside from the tip to the lip; inside from the lip back round the bend.
  const outside = tube(0, N, 300, 66, () => 1, 0), inside = tube(N, N - 0.62, 34, 66, (t) => 1 - 0.07 * smoothstep(t, 0, 0.12), 2);
  const hole = new THREE.CircleGeometry(0.0052, 12).rotateX(-Math.PI / 2).translate(0, place(0, Math.PI / 2, 1, new THREE.Vector3()).y + 0.0004, 0);
  (hole.attributes.uv as THREE.BufferAttribute).array.fill(4);
  return mergeGeometries([outside, inside, hole])!;
};
