import { isEdge } from '@features/crafting/CraftingData';
import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { litMaterial } from '@core/render/materials';
import { ROPE_SHADER } from '@core/graphics/GroundItemShaders';
import { cordUniforms } from '@core/graphics/scans';
import { ITEM_COLORS } from '@core/items/ItemGeometry';
import { MaterialType, ItemType } from '@/types';
import { CHUNK_SIZE_XZ } from '@/constants';
import { standsSolid } from '@core/physics/staticBodies';
import { useInventoryStore } from '@/state/InventoryStore';
import { useLogStore } from '@/state/LogStore';
import { useCommandStore } from '@/state/CommandStore';
import { UniversalTool } from '@features/interaction/components/UniversalTool';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { tellInTurn } from '@features/grove/FieldNotes';
import { isHook, ROPE } from './rope';
import { longGrass } from './fibre';
import { byTouch, ropes, tellOfRope, useRopeHands, type RopeOut } from './ropes';

const SOFT = new Set<MaterialType>([MaterialType.GRASS, MaterialType.JUNGLE_GRASS, MaterialType.DIRT, MaterialType.CLAY]);
const LOOSE = new Set<MaterialType>([MaterialType.SAND, MaterialType.RED_SAND, MaterialType.SNOW, MaterialType.ICE]);
/** What stands upright and holds, and what else a flying hook strikes. */
const STANDS = new Set(['flora_tree', 'standing_stone', 'log']);
const STRIKES = new Set(['flora_tree', 'standing_stone', 'log', 'fallen_tree', 'large_rock', 'geode']);
const typeOf = (c: { parent: () => { userData?: unknown } | null }): string => (c.parent()?.userData as { type?: string } | undefined)?.type ?? '';

/** Where the rope is seen to go into the hands: right of the view and below it. */
const HAND = new THREE.Vector3(0.14, -0.3, -0.38);

/** Rings of the tube between two points of the rope, and corners of a ring. */
const FINE = 4, SIDES = 6, RADIUS = 0.0095;

let cord: THREE.Material | null = null;
export const ropeMaterial = (): THREE.Material => (cord ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, metalness: 0,
  vertexShader: ROPE_SHADER.vertex, fragmentShader: ROPE_SHADER.fragment, uniforms: cordUniforms(ITEM_COLORS.rope, 330),
}));

/** A tube round a rope's points, made anew whenever it moves. */
export class Tube {
  readonly geometry = new THREE.BufferGeometry();
  private readonly rings: number;
  private readonly place: THREE.BufferAttribute;
  private readonly last: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private fresh = true;
  /** Drawn since it came to rest: nothing more to do. */
  private settled = false;

  constructor(points: number, private readonly thick = RADIUS) {
    this.rings = (points - 1) * FINE + 1;
    const n = this.rings * (SIDES + 1), uv = new Float32Array(n * 2), index: number[] = [];
    for (let r = 0; r < this.rings; r++) for (let k = 0; k <= SIDES; k++) {
      const i = r * (SIDES + 1) + k;
      uv[i * 2] = r / (this.rings - 1); uv[i * 2 + 1] = k / SIDES;
      if (r + 1 < this.rings && k < SIDES) index.push(i, i + 1, i + SIDES + 1, i + 1, i + SIDES + 2, i + SIDES + 1);
    }
    this.place = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.last = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.normal = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.geometry.setAttribute('position', this.place);
    this.geometry.setAttribute('normal', this.normal);
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geometry.setAttribute('aLast', this.last);
    this.geometry.setIndex(index);
  }

  /** `inHand`: its end is out of sight, otherwise it is closed to a point. `eye`: far off it is drawn a little thicker, or it breaks up into dots. */
  draw(points: readonly THREE.Vector3[], still: boolean, eye: THREE.Vector3, inHand = false): void {
    if (still && this.settled) return;
    this.settled = still && !this.fresh;
    const pos = this.place.array as Float32Array, was = this.last.array as Float32Array, nor = this.normal.array as Float32Array;
    if (!this.fresh) was.set(pos);
    const p = new THREE.Vector3(), along = new THREE.Vector3(), side = new THREE.Vector3(0.3, 0.1, 1), up = new THREE.Vector3();
    for (let r = 0; r < this.rings; r++) {
      const i = Math.min(points.length - 2, Math.floor(r / FINE)), t = r / FINE - i, t2 = t * t, t3 = t2 * t;
      const a = points[Math.max(0, i - 1)], b = points[i], c = points[i + 1], d = points[Math.min(points.length - 1, i + 2)];
      const wa = -0.5 * t + t2 - 0.5 * t3, wb = 1 - 2.5 * t2 + 1.5 * t3, wc = 0.5 * t + 2 * t2 - 1.5 * t3, wd = -0.5 * t2 + 0.5 * t3;
      p.set(0, 0, 0).addScaledVector(a, wa).addScaledVector(b, wb).addScaledVector(c, wc).addScaledVector(d, wd);
      along.set(0, 0, 0).addScaledVector(a, -0.5 + 2 * t - 1.5 * t2).addScaledVector(b, -5 * t + 4.5 * t2).addScaledVector(c, 0.5 + 4 * t - 4.5 * t2).addScaledVector(d, -t + 1.5 * t2);
      if (along.lengthSq() < 1e-10) along.set(0, 1, 0);
      along.normalize();
      // The ring before turned as little as it must.
      side.addScaledVector(along, -side.dot(along));
      if (side.lengthSq() < 1e-6) side.set(along.y, -along.x, 0.01).addScaledVector(along, -side.dot(along));
      side.normalize();
      up.crossVectors(along, side);
      const thick = r === this.rings - 1 && !inHand ? 0.002 : Math.max(this.thick, p.distanceTo(eye) * (this.thick < RADIUS ? 0.0006 : 0.0014));
      for (let k = 0; k <= SIDES; k++) {
        const o = (r * (SIDES + 1) + k) * 3, an = (k / SIDES) * Math.PI * 2, cs = Math.cos(an), sn = Math.sin(an);
        for (const [j, s, u, m] of [[0, side.x, up.x, p.x], [1, side.y, up.y, p.y], [2, side.z, up.z, p.z]]) {
          nor[o + j] = s * cs + u * sn;
          pos[o + j] = m + nor[o + j] * thick;
        }
      }
    }
    if (this.fresh) { was.set(pos); this.fresh = false; }
    this.place.needsUpdate = this.normal.needsUpdate = this.last.needsUpdate = true;
    this.geometry.computeBoundingSphere();
  }
}

const RopeSeen: React.FC<{ rope: RopeOut }> = ({ rope }) => {
  const hook = useRef<THREE.Group>(null), mesh = useRef<THREE.Mesh>(null);
  const tube = useMemo(() => new Tube(rope.body.count), [rope]);
  useEffect(() => () => tube.geometry.dispose(), [tube]);
  useFrame(({ camera }) => {
    if (!hook.current || !mesh.current) return;
    const seen = camera.position.distanceTo(rope.at) < 90;
    hook.current.visible = seen;
    mesh.current.visible = seen && rope.laid;
    if (!seen) return;
    rope.middle(hook.current.position);
    hook.current.quaternion.copy(rope.turn);
    if (rope.laid) tube.draw(rope.body.at, rope.body.still, camera.position, ropes.inHand === rope);
  });
  return (
    <>
      <group ref={hook}><UniversalTool item={rope.tool} ropeOut /></group>
      <mesh ref={mesh} geometry={tube.geometry} material={ropeMaterial()} castShadow receiveShadow />
    </>
  );
};

/** For the warm-up: a rope as it is drawn in the world. */
export const RopeSample: React.FC = () => {
  const geometry = useMemo(() => {
    const t = new Tube(2);
    t.draw([new THREE.Vector3(), new THREE.Vector3(0, 1, 0)], false, new THREE.Vector3());
    return t.geometry;
  }, []);
  return <mesh geometry={geometry} material={ropeMaterial()} castShadow receiveShadow />;
};

/** Steps the ropes after the player has moved, and draws them. */
export const RopeLayer: React.FC<{ seed: number; worldType: string }> = ({ seed, worldType }) => {
  const list = useRopeHands((s) => s.list);
  const { world, rapier } = useRapier();
  const camera = useThree((s) => s.camera);
  const wait = useRef(0), stuck = useRef<{ on: string | null; for: number; told: number }>({ on: null, for: 0, told: 0 });

  useEffect(() => ropes.bind(seed, worldType), [seed, worldType]);
  useEffect(() => {
    const ball = new rapier.Ball(0.3), near = new rapier.Ball(0.56), none = { x: 0, y: 0, z: 0, w: 1 };
    const kind = (x: number, y: number, z: number) => terrainRuntime.getMaterialAtWorld(x, y, z);
    const way = new THREE.Vector3();
    ropes.around = {
      density: (x, y, z) => terrainRuntime.densityAtWorld(x, y, z) ?? 0,
      soft: (x, y, z) => SOFT.has(kind(x, y, z) as MaterialType),
      loose: (x, y, z) => LOOSE.has(kind(x, y, z) as MaterialType),
      knows: (x, z) => terrainRuntime.knows(x, z),
      solid: (x, z) => standsSolid(`${Math.floor(x / CHUNK_SIZE_XZ)},${Math.floor(z / CHUNK_SIZE_XZ)}`),
      thing: (x, y, z) => {
        let on: 'fixed' | 'loose' | null = null;
        world.intersectionsWithShape({ x, y: y + 0.1, z }, none, near, (c) => { on = c.parent()!.isFixed() ? 'fixed' : on ?? 'loose'; return on !== 'fixed'; }, undefined, undefined, undefined, undefined, (c) => STRIKES.has(typeOf(c)));
        return on;
      },
      upright: (x, y, z) => {
        let any = false;
        world.intersectionsWithShape({ x, y: y + 0.35, z }, none, ball, () => { any = true; return false; }, undefined, undefined, undefined, undefined, (c) => {
          const type = typeOf(c);
          if (!STANDS.has(type)) return false;
          // A log on its side is a sill, not a post.
          if (type !== 'log') return true;
          const r = c.parent()!.rotation();
          return Math.abs(1 - 2 * (r.x * r.x + r.z * r.z)) > 0.8 && c.parent()!.isFixed();
        });
        return any;
      },
      strike: (from, to) => {
        way.copy(to).sub(from);
        const far = way.length();
        if (far < 1e-5) return null;
        way.divideScalar(far);
        const hit = world.castRayAndGetNormal(new rapier.Ray(from, way), far + 0.05, false, undefined, undefined, undefined, undefined, (c) => STRIKES.has(typeOf(c)));
        return hit ? { at: from.clone().addScaledVector(way, Math.max(0, hit.timeOfImpact - 0.02)), normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) } : null;
      },
    };
    return () => { ropes.around = null; };
  }, [world, rapier]);

  useFrame((_, delta) => {
    camera.updateMatrixWorld();
    ropes.hand.copy(HAND).applyMatrix4(camera.matrixWorld);
    ropes.step(Math.min(delta, 0.1), useLogStore.getState().carried.length > 0 || useCommandStore.getState().flying);

    // What there is to know, each when it is first of use.
    if ((wait.current += delta) < 1.5) return;
    wait.current = 0;
    // Stuck half way, one is told again what comes next.
    const mine = ropes.inHand, idle = mine && !ropes.climber.hanging && ropes.climber.climbed === 0 && (mine.state === 'lying' || (mine.state === 'held' && mine.at.y > ropes.body.y + 2)) ? mine.state : null;
    stuck.current = idle && idle === stuck.current.on ? { ...stuck.current, for: stuck.current.for + 1.5 } : { on: idle, for: 0, told: 0 };
    if (idle && stuck.current.for >= 7.5 && stuck.current.told < 2) {
      stuck.current.for = -7.5;
      stuck.current.told++;
      tellInTurn( idle === 'lying' ? `${byTouch() ? 'Pull' : 'Right click'} pulls the rope tight` : byTouch() ? 'Push forward to climb. Jump lets go' : 'Walk forward to climb. A jump lets go');
    }
    const inv = useInventoryStore.getState(), item = inv.inventorySlots[inv.selectedSlotIndex];
    if (isEdge(item) && longGrass(ropes.body.x, ropes.body.y - 0.95, ropes.body.z)) tellOfRope('fibre', `${item === ItemType.SHARD ? 'A flint' : 'A blade'} cuts long grass and bark into fibre. It binds tools together, and ${ROPE.fibre} handfuls twist into a rope`);
    else if (item && isHook(inv.customTools[item])) tellOfRope('throw', `${byTouch() ? 'Throw' : 'Right click'} sends the hook up. Aim just over the edge you want to climb`);
  });

  return <>{list.map((r) => <RopeSeen key={r.key} rope={r} />)}</>;
};
