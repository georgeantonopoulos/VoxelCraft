import * as THREE from 'three';
import { GIFT } from '@features/grove/gifts';
import { useCommandStore } from '@/state/CommandStore';
import { useRef, useState, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { RigidBody, CapsuleCollider, useRapier } from '@react-three/rapier';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { useSettingsStore } from '@/state/SettingsStore';
import { mount, RIDE, shallowFor, wayRound } from '@features/riding/riding';
import { useSitStore } from '@features/rest/sit';
import { isAsleep } from '@features/rest/sleep';
import { ISO_LEVEL, PLAYER_SPEED, PLAYER_RUN_SPEED, JUMP_FORCE, WATER_LEVEL } from '@/constants';
import { note } from '@core/log/gameLog';
import { MaterialType } from '@/types';
import { useLogStore, CARRY_CAPACITY } from '@/state/LogStore';
import { gifted, useGroveStore } from '@state/GroveStore';
import { strideMultiplier } from '@features/grove/questLine';
import { makeMover } from './mover';
import { climbOut } from './climbOut';
import { Eye, Walker, type Mover, type Wish } from './walker';
import { ropes } from '@features/rope/ropes';
import { rafts } from '@features/raft/rafts';
import { ladders } from '@features/rope/ladders';
import { hand } from '@features/interaction/logic/pickup';
import { amongLeaves, paceThroughLeaves } from '@features/flora/logic/foliage';
import { underLoad } from '@features/interaction/logic/heldLoad';
import { body as wellbeing } from '@features/body/body';
import { GLASS, glass } from '@features/spyglass/spyglass';
import { onLeaves } from '@features/terrain/logic/fallenLeaves';
import { onPebbles } from '@features/terrain/logic/beaches';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { addWaterRipple } from '@core/graphics/waterRipples';
import { bowBeads, footfall, stroke, throwSpray, wade } from '@features/water/wading';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { brooks } from '@features/terrain/logic/brooks';
import { bedOfBrook } from '@features/terrain/logic/brookBed';
import { laid, levelOn, topOver } from '@features/terrain/logic/ledges';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { usePlayerInput } from './usePlayerInput';
import { useWorldStore } from '@/state/WorldStore';
import { useEnvironmentStore } from '@/state/EnvironmentStore';
import { LuminaExitFinder } from '@features/terrain/logic/LuminaExitFinder';
import { frameProfiler } from '@core/utils/FrameProfiler';
import { tracks } from '@features/terrain/logic/tracks';
import { playerState, updatePlayerState, markStanding, notifyListeners } from '@core/player/PlayerState';

const FLY_SPEED = 24; // Increased for faster testing
const SWIM_SPEED = 4.0;
const SWIM_VERTICAL_SPEED = 4.5;

// Scratch objects to avoid per-frame allocations
const scratchPos = new THREE.Vector3();
const scratchMoveDir = new THREE.Vector3();
const scratchCamDir = new THREE.Vector3();
const scratchForward = new THREE.Vector3();
const scratchSide = new THREE.Vector3();
const scratchUp = new THREE.Vector3(0, 1, 0);
/** What a foot comes down on: turf under trees is covered in dry leaves, some beaches are of pebbles. */
const withCover = <S,>(surface: S, x: number, feet: number, z: number): S | 'leaves' | 'stone' => {
  if (surface === 'grass' && onLeaves(x, feet, z)) return 'leaves';
  return surface === 'sand' && onPebbles(x, feet, z) ? 'stone' : surface;
};
/** Ankle deep in a brook (on the ground, not on a bridge over it). */
const inBrook = (x: number, feet: number, z: number): boolean => {
  if (brooks.at(x, z) < 0.53) return false;
  const o = groundAtlas.at(x, z), run = brooks.near(x, z, 0.5), level = run && levelOn(bedOfBrook(run.brook).ledges, run.i);
  if (level !== null && Math.abs(level - feet) < 0.25) return true;
  return o >= 0 && Math.abs(groundAtlas.data[o] - feet) < 0.5;
};
/** Surface family for footstep sounds (null = nothing solid underfoot). */
const footstepSurface = (m: MaterialType | null): 'grass' | 'dirt' | 'sand' | 'stone' | 'snow' | null => {
  switch (m) {
    case MaterialType.GRASS: case MaterialType.JUNGLE_GRASS: return 'grass';
    case MaterialType.DIRT: case MaterialType.CLAY: return 'dirt';
    case MaterialType.SAND: case MaterialType.RED_SAND: return 'sand';
    case MaterialType.SNOW: case MaterialType.ICE: return 'snow';
    case MaterialType.STONE: case MaterialType.BEDROCK: case MaterialType.MOSSY_STONE:
    case MaterialType.TERRACOTTA: case MaterialType.OBSIDIAN: case MaterialType.GLOW_STONE: return 'stone';
    default: return null;
  }
};

/** The player's boots in snow and sand; `side` +1 the left, -1 the right. */
const printBoot = (at: { x: number; z: number }, feet: number, look: THREE.Vector3, side: number, firm: number): void => {
  tracks.press('boot', at.x + look.z * side * 0.13, feet, at.z - look.x * side * 0.13, look.x, look.z, firm);
};

const scratchVelocity = new THREE.Vector3();
const scratchCameraPos = new THREE.Vector3();
const scratchPushDir = new THREE.Vector3();
const scratchAway = new THREE.Vector3();

/** Camera wall probes only consider terrain (not items, flora, etc.). */
const isTerrainCollider = (collider: { parent: () => { userData?: unknown } | null }): boolean =>
  (collider.parent()?.userData as { type?: string } | undefined)?.type === 'terrain';

// Camera collision constants
const EYE_HEIGHT = 0.75;
const EYE_HEIGHT_CROUCHED = 0.25;
/** Nearer than this to anything solid the eye is eased away from it (m). */
const CAMERA_CLIP_MARGIN = 0.17;

// Crouch constants
/** How far the corners of the picture's near edge are from the eye: with anything solid nearer than that, one sees through it. */
const nearCorner = (camera: THREE.Camera): number => {
  const { near, fov, aspect } = camera as THREE.PerspectiveCamera, up = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  return near * Math.sqrt(1 + up * up * (1 + aspect * aspect));
};
/** Under the lowest rock there is. */
const BEDROCK_Y = -35.5;
const CROUCH_SPEED_MULTIPLIER = 0.5;
const CAPSULE_HALF_HEIGHT_NORMAL = 0.4;
const CAPSULE_HALF_HEIGHT_CROUCHED = 0.1;
const CAPSULE_RADIUS = 0.4;
/** How far below the spawn point to look for a terrain collider before releasing the player. */
const SPAWN_GROUND_SEARCH = 64;
/** Seconds the body's centre may sit in solid terrain before it is taken out. */
const BURIED_GRACE = 0.1;
/** Downward reach of the unloaded-ground guard (deeper than any column: surface to bedrock). */
const UNLOADED_GROUND_SEARCH = 256;
export const Player = ({ position = [16, 32, 16], yaw = null }: { position?: [number, number, number]; yaw?: number | null }) => {
  const body = useRef<any>(null);
  const collider = useRef<any>(null);
  const [isLuminaDashing, setIsLuminaDashing] = useState(false);
  const luminaTarget = useRef<THREE.Vector3 | null>(null);

  const getInput = usePlayerInput();
  const { rapier, world } = useRapier();
  // Reused every frame for the camera wall probes (no per-frame allocations).
  const cameraRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 }), [rapier]);
  const rideRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), [rapier]);
  const groundProbeRay = useMemo(() => new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier]);
  /** Only by command (/fly): see CommandStore. */
  const isFlying = useCommandStore((s) => s.flying);
  const isCrouching = useRef(false);
  const aboardLast = useRef(false);
  /** Height of the frame before, and how long the body has pressed up against something for want of air (s). */
  const lastSwimY = useRef(0), pressedUp = useRef(0);
  const wasJumpPressed = useRef<boolean>(false);
  const walker = useMemo(() => new Walker(JUMP_FORCE), []);
  const eye = useMemo(() => new Eye(), []);
  const push = useMemo(() => new THREE.Vector3(), []);
  /** Strides walked: whole numbers are footfalls. */
  const strides = useRef(0);
  const leftArm = useRef(false);
  /** Water over the feet, a frame ago: it holds the legs back more the deeper it is. */
  const paddling = useRef(0);
  // Rings on the water around the body (wading, swimming, landing in it).
  // Swim strokes / treading sounds while floating or underwater.
  const swimSoundTimer = useRef(0);
  const wasAtSurface = useRef(false);
  /** Seconds since the rope last took the weight. */
  const sinceHung = useRef(9);
  /** Seconds until it is told again that the eye is inside something. */
  const toldInside = useRef(0);

  /** How far the nearest solid thing that stands still is from a point (below 0: in it); `scratchAway` becomes the way off it. */
  const nearest = useMemo(() => {
    const ball = new rapier.Ball(CAMERA_CLIP_MARGIN), upright = { x: 0, y: 0, z: 0, w: 1 };
    return (p: THREE.Vector3): number => {
    const { EXCLUDE_SENSORS, EXCLUDE_DYNAMIC } = rapier.QueryFilterFlags, flags = EXCLUDE_SENSORS | EXCLUDE_DYNAMIC;
    // Is there anything at all? Looking for the nearest point asks every triangle of a piece of land, and stops the physics dead where there is none.
    if (!world.intersectionWithShape(p, upright, ball, flags, undefined, undefined, body.current ?? undefined)) return Infinity;
    const hit = world.projectPoint(p, false, flags, undefined, undefined, body.current ?? undefined);
    if (!hit) return Infinity;
    scratchAway.set(p.x - hit.point.x, p.y - hit.point.y, p.z - hit.point.z);
    const far = scratchAway.length();
    if (far < 1e-5) { scratchAway.set(0, 0, 0); return far; }
    // Land is a skin without an inside: which side one is on is for the ray from the body to say.
    const inside = hit.isInside && !isTerrainCollider(hit.collider);
    scratchAway.divideScalar(inside ? -far : far);
    return inside ? -far : far;
    };
  }, [world, rapier]);

  const setPlayerParams = useWorldStore((state) => state.setPlayerParams);

  // Debug/automation hooks (browser checks without pointer lock):
  // window.__vcDebug.teleport(x, y, z) and window.__vcDebug.look(yawRad, pitchRad)
  const camera = useThree((st) => st.camera);

  // First view on waking: level with the land, a touch below the horizon.
  // (The camera kept the title flyover's steep downward look, or with
  // ?autostart whatever it had, so the first frame was often sky or ground.)
  useEffect(() => {
    camera.rotation.set(-0.08, yaw ?? camera.rotation.y, 0, 'YXZ');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const api = {
      teleport: (x: number, y: number, z: number) => {
        walker.place(x, y, z);
        body.current?.setTranslation({ x, y, z }, true);
      },
      look: (yaw: number, pitch: number) => {
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
      },
      /** Player body position, velocity and gravity scale, plus the current input. */
      player: () => {
        const b = body.current;
        if (!b) return null;
        return { t: { ...walker.at }, v: { ...walker.velocity }, grounded: walker.grounded, input: getInput() };
      },
      /** Terrain rigid bodies in the physics world: chunk key, translation, collider shape types. */
      terrainBodies: () => {
        const out: { key: string; t: [number, number, number]; shapes: number[] }[] = [];
        world.forEachRigidBody((b) => {
          const ud = b.userData as { type?: string; key?: string } | undefined;
          if (ud?.type !== 'terrain') return;
          const t = b.translation();
          const shapes: number[] = [];
          for (let i = 0; i < b.numColliders(); i++) shapes.push(b.collider(i).shapeType());
          out.push({ key: ud.key ?? '?', t: [t.x, t.y, t.z], shapes });
        });
        return out;
      },
      /** Colliders whose bounding boxes overlap a cube of half-size r at (x, y, z): owner userData, shape type, body translation. */
      collidersNear: (x: number, y: number, z: number, r = 2) => {
        const out: { owner: unknown; shape: number; at: number[] }[] = [];
        world.collidersWithAabbIntersectingAabb({ x, y, z }, { x: r, y: r, z: r }, (c) => {
          const t = c.translation();
          out.push({ owner: c.parent()?.userData, shape: c.shapeType(), at: [t.x, t.y, t.z] });
          return true;
        });
        return out;
      },
      /** First terrain hit straight down from (x, y, z), or null. */
      rayDown: (x: number, y: number, z: number, max = 256) => {
        const ray = new rapier.Ray({ x, y, z }, { x: 0, y: -1, z: 0 });
        const hit = world.castRay(ray, max, true, undefined, undefined, undefined, undefined, isTerrainCollider);
        return hit ? y - hit.timeOfImpact : null;
      },
      /** How far the solid ground is from (x, y, z) in a direction, or null. */
      groundRay: (o: [number, number, number], d: [number, number, number], max = 12) => {
        const ray = new rapier.Ray({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] });
        return world.castRay(ray, max, true, undefined, undefined, undefined, undefined, isTerrainCollider)?.timeOfImpact ?? null;
      },
      /** How far the eye is from anything solid that stands still, and how far it has to be. */
      eyeGap: () => ({ gap: nearest(camera.position), least: nearCorner(camera) }),
      /** What solid thing a short ray meets (its kind), or null. */
      near: (x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) => {
        const hit = world.castRay(new rapier.Ray({ x, y, z }, { x: dx, y: dy, z: dz }), far, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, body.current ?? undefined);
        return hit ? (hit.collider.parent()?.userData as { type?: string } | undefined)?.type ?? 'something' : null;
      },
      /** What the crosshair rests on (the player's own body skipped): hit point, distance, owner userData. */
      aim: (max = 12) => {
        const o = camera.getWorldPosition(new THREE.Vector3());
        const d = camera.getWorldDirection(new THREE.Vector3());
        const ray = new rapier.Ray({ x: o.x, y: o.y, z: o.z }, { x: d.x, y: d.y, z: d.z });
        const hit = world.castRay(ray, max, true, undefined, undefined, undefined, body.current ?? undefined);
        if (!hit) return null;
        const p = ray.pointAt(hit.timeOfImpact);
        return { point: [p.x, p.y, p.z], distance: hit.timeOfImpact, owner: hit.collider.parent()?.userData ?? null };
      },
    };
    (window as unknown as { __vcDebug?: typeof api }).__vcDebug = api;
    return () => { delete (window as unknown as { __vcDebug?: typeof api }).__vcDebug; };
  }, [camera, world, rapier, walker, nearest]);

  // The body is moved by us, not by forces: swept through the world each drawn
  // frame, sliding along what it meets, up small steps and down with the ground.
  const mover = useRef<Mover | null>(null);
  useEffect(() => {
    const made = makeMover(world, rapier, walker, () => ({ body: body.current, shape: collider.current }));
    mover.current = made.move;
    return () => { mover.current = null; made.free(); };
  }, [world, rapier, walker]);

  // Throttle WorldStore sync for backward compatibility (10Hz instead of 60fps)
  const lastStoreSyncTime = useRef(0);
  const lastStoreSyncPos = useRef({ x: 0, z: 0 });
  const STORE_SYNC_INTERVAL = 100; // ms
  const STORE_SYNC_DISTANCE_SQ = 0.25; // 0.5m squared

  // Spawn guard: the player's chunk collider can arrive a few frames after the
  // player mounts. During a load hitch Rapier catch-up steps dropped the body
  // straight through the (not yet present) surface into caves below. Hold the
  // body weightless at its spawn point until a downward ray finds ground.
  const [spawnSettled, setSpawnSettled] = useState(false);
  const lastClear = useRef(new THREE.Vector3(...position));
  const buriedFor = useRef(0);

  useEffect(() => {
    const handleLumina = () => {
      if (!body.current) return;
      const pos = walker.at;
      const exit = LuminaExitFinder.findClosestExit(pos.x, pos.y, pos.z);

      if (exit) {
        // The veil (LuminaVeil) rises first; the passage happens behind it.
        window.dispatchEvent(new CustomEvent('lumina-glow-start', { detail: { duration: 1000 } }));
        window.setTimeout(() => {
          luminaTarget.current = new THREE.Vector3(exit.x, exit.y, exit.z);
          setIsLuminaDashing(true);
        }, 380);
      }
    };
    window.addEventListener('lumina-special-action', handleLumina);
    return () => window.removeEventListener('lumina-special-action', handleLumina);
  }, []);

  useFrame((state, delta) => {
    frameProfiler.begin('player');
    if (!body.current || !collider.current || !mover.current) {
      frameProfiler.end('player');
      return;
    }

    if (!spawnSettled) {
      const ray = new rapier.Ray({ x: position[0], y: position[1], z: position[2] }, { x: 0, y: -1, z: 0 });
      // Real ground only: anything else down there (warm-up samples, a dropped item) let the player fall.
      const ground = world.castRay(ray, SPAWN_GROUND_SEARCH, true, undefined, undefined, undefined, body.current, isTerrainCollider);
      walker.place(...position);
      if (ground) setSpawnSettled(true);
    }

    const pos = walker.at;
    scratchPos.copy(pos);

    // Never lost inside the ground: a long stall while a chunk swaps its collider, or
    // earth built onto the player, can leave the body in solid terrain.
    // Not aboard a raft: it puts the body where it goes, also under a rock that hangs low.
    if (spawnSettled && !isFlying && !isLuminaDashing && !rafts.aboard) {
      // Continued on the rock of a fall, before that was there: up onto it.
      const foot = (isCrouching.current ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL) + CAPSULE_RADIUS;
      for (const l of laid) {
        const top = topOver(l, pos.x, pos.y - foot, pos.z);
        if (top !== null) { walker.place(pos.x, top + foot + 0.05, pos.z); scratchPos.copy(walker.at); break; }
      }
      const under = pos.y < BEDROCK_Y;
      if (!under && !terrainRuntime.isSolidAtWorld(pos.x, pos.y, pos.z)) {
        lastClear.current.copy(scratchPos);
        buriedFor.current = 0;
      } else if (under || (buriedFor.current += delta) > BURIED_GRACE) {
        const out = climbOut(lastClear.current, (x, y, z) => terrainRuntime.isSolidAtWorld(x, y, z) === true);
        console.warn(`[Player] inside the ground at ${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}; back to y ${out.y.toFixed(1)}`);
        walker.place(out.x, out.y, out.z);
        scratchPos.copy(out);
        buriedFor.current = 0;
      }
    }

    if (isLuminaDashing && luminaTarget.current) {
      const dist = scratchPos.distanceTo(luminaTarget.current);
      if (dist < 0.5) {
        setIsLuminaDashing(false);
        luminaTarget.current = null;
      } else {
        scratchMoveDir.copy(luminaTarget.current).sub(scratchPos);
        if (scratchMoveDir.lengthSq() > 0.001) {
          scratchMoveDir.normalize();
          scratchMoveDir.multiplyScalar(Math.min(dist, delta * 120));
          walker.place(pos.x + scratchMoveDir.x, pos.y + scratchMoveDir.y, pos.z + scratchMoveDir.z);
          body.current.setTranslation(walker.at, true);
        } else {
          setIsLuminaDashing(false);
          luminaTarget.current = null;
        }
        frameProfiler.end('player');
        return;
      }
    }

    const { move, jump, shift, crouch } = getInput();
    scratchVelocity.copy(walker.velocity);

    const camera = state.camera;

    // Water/Swimming logic
    const footY = pos.y - 0.65;
    const midY = pos.y;
    const headY = pos.y + 0.65;
    const footInWater = terrainRuntime.isLiquidAtWorld(pos.x, footY, pos.z);
    const midInWater = terrainRuntime.isLiquidAtWorld(pos.x, midY, pos.z);
    const headInWater = terrainRuntime.isLiquidAtWorld(pos.x, headY, pos.z);
    const waterHits = (footInWater ? 1 : 0) + (midInWater ? 1 : 0) + (headInWater ? 1 : 0);
    const inWater = waterHits > 0;
    const submersion = waterHits / 3.0;

    // Underwater visuals (grade, fringing, bubbles, vignette) follow the CAMERA,
    // not the body: standing in the shallows or swimming at the surface used to
    // blend in 1/3-2/3 underwater look. Voxel lookups also round a whole cell to
    // water, so compare the eye against the real surface height instead.
    const eyeY = pos.y + (isCrouching.current ? EYE_HEIGHT_CROUCHED : EYE_HEIGHT);
    const seaSurfaceY = terrainRuntime.getSeaSurfaceYAtWorld(pos.x, pos.z);
    const eyeDepth = terrainRuntime.depthOfEye(pos.x, eyeY, pos.z);
    const underwaterVisual = THREE.MathUtils.smoothstep(eyeDepth, 0.0, 0.2);
    const setUnderwaterBlend = useEnvironmentStore.getState().setUnderwaterBlend;
    const setUnderwaterState = useEnvironmentStore.getState().setUnderwaterState;
    setUnderwaterBlend(underwaterVisual);
    const isFullyUnderwater = eyeDepth > 0;
    const currentUnderwaterState = useEnvironmentStore.getState().isUnderwater;
    if (isFullyUnderwater !== currentUnderwaterState) {
      setUnderwaterState(isFullyUnderwater, state.clock.getElapsedTime());
    }

    // Crouching resizes the capsule around its centre, so shift the body by the
    // height change to keep the feet planted (shrinking used to drop the player
    // 0.3m every crouch and growing pushed the capsule into the ground).
    const setCrouched = (next: boolean) => {
      if (!collider.current || !body.current) return;
      const delta = CAPSULE_HALF_HEIGHT_NORMAL - CAPSULE_HALF_HEIGHT_CROUCHED;
      const t = walker.at;
      if (!next) {
        // Stand up only with headroom above the crouched capsule.
        const top = t.y + CAPSULE_HALF_HEIGHT_CROUCHED + CAPSULE_RADIUS;
        const ray = new rapier.Ray({ x: t.x, y: top, z: t.z }, { x: 0, y: 1, z: 0 });
        if (world.castRay(ray, delta * 2 + 0.05, true, undefined, undefined, undefined, body.current)) return;
      }
      isCrouching.current = next;
      collider.current.setHalfHeight(next ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL);
      const lower = next ? -delta : delta;
      t.y += lower;
      eye.shift(lower + (next ? EYE_HEIGHT_CROUCHED - EYE_HEIGHT : EYE_HEIGHT - EYE_HEIGHT_CROUCHED)); // the view goes down with the knees
    };
    const low = crouch && !ropes.climber.hanging;
    if (low !== isCrouching.current && !isFlying && !inWater) setCrouched(low);
    // Reset crouch when flying or in water
    if ((isFlying || inWater) && isCrouching.current) setCrouched(false);

    // Calculate rotation for minimap
    camera.getWorldDirection(scratchCamDir);
    const rotation = Math.atan2(-scratchCamDir.x, -scratchCamDir.z);

    // Update singleton every frame (no allocations, no subscriptions triggered)
    updatePlayerState(pos.x, pos.y, pos.z, rotation);
    playerState.low = isCrouching.current;
    if (spawnSettled && walker.grounded && !isFlying) markStanding();
    notifyListeners(); // Throttled internally to 10Hz

    // Sync to WorldStore at reduced frequency for backward compatibility
    const now = performance.now();
    const dx = pos.x - lastStoreSyncPos.current.x;
    const dz = pos.z - lastStoreSyncPos.current.z;
    const distSq = dx * dx + dz * dz;
    if (now - lastStoreSyncTime.current > STORE_SYNC_INTERVAL || distSq > STORE_SYNC_DISTANCE_SQ) {
      setPlayerParams({ x: pos.x, y: pos.y, z: pos.z, rotation });
      lastStoreSyncTime.current = now;
      lastStoreSyncPos.current = { x: pos.x, z: pos.z };
    }

    // Movement calculation: Use horizontal heading to avoid speed loss when looking down
    scratchForward.copy(scratchCamDir);
    scratchForward.y = 0;
    scratchForward.normalize();

    // Cross product with Up gives Side vector (Right)
    scratchSide.crossVectors(scratchUp, scratchForward).normalize();

    // move.z is forward/back (-1 is W), move.x is left/right
    scratchMoveDir.set(0, 0, 0);
    scratchMoveDir.addScaledVector(scratchForward, -move.z);
    scratchMoveDir.addScaledVector(scratchSide, -move.x);

    const crouchMul = isCrouching.current ? CROUCH_SPEED_MULTIPLIER : 1.0;
    // Keeper rank perk: faster stride on foot (see questLine.strideMultiplier).
    const strideMul = strideMultiplier(useGroveStore.getState().progression.essence);
    // Carrying slows the walk, more for a heavier load (a full load: 0.65).
    const logStore = useLogStore.getState();
    const load = logStore.carried.length && !isFlying ? Math.min(1, logStore.carryLoad() / CARRY_CAPACITY) * (gifted('strongBack') ? GIFT.strongBack : 1) : 0;
    // Cold, hunger and want of air weigh on the body as a load does (features/body).
    const heft = isFlying ? 0 : wellbeing.burden(load);
    const carryMul = wellbeing.pace(load) * paceThroughLeaves(amongLeaves.thick) * (glass.power > 1 && !isFlying ? GLASS.pace : 1);
    // Swimming, not wading: the water carries the body (the same depth as the strokes below).
    const afloat = headInWater || (inWater && seaSurfaceY != null && seaSurfaceY - (pos.y - CAPSULE_HALF_HEIGHT_NORMAL - CAPSULE_RADIUS) > 1.15);
    const swimMul = (afloat && gifted('riverFriend') ? GIFT.swim : 1) * wellbeing.stroke;
    const pace = shift && !isCrouching.current && move.z < 0 ? PLAYER_RUN_SPEED : PLAYER_SPEED;
    const baseSpeed = isFlying ? FLY_SPEED : (inWater ? SWIM_SPEED * swimMul : THREE.MathUtils.lerp(pace, Math.min(pace, SWIM_SPEED), THREE.MathUtils.smoothstep(paddling.current, 0.12, 0.8)) * crouchMul * strideMul * carryMul);
    const drag = (inWater && !isFlying) ? (1.0 - 0.35 * submersion) : 1.0;

    if (scratchMoveDir.lengthSq() > 1.0) scratchMoveDir.normalize();
    /** Swimming or flying: the vertical speed wanted (gravity rules otherwise). */
    let lift: number | undefined;
    let leap = false;

    if (isFlying) {
      if (jump) lift = FLY_SPEED;
      else if (shift) lift = -FLY_SPEED;
      else lift = 0;
    } else if (inWater) {
      // Under a roof there is no way up: then the player may look for one, downwards too.
      const rising = (pos.y - lastSwimY.current) / Math.max(delta, 1e-3) > 0.3;
      lastSwimY.current = pos.y;
      pressedUp.current = wellbeing.spent && isFullyUnderwater && !rising ? pressedUp.current + delta : 0;
      if (wellbeing.spent && isFullyUnderwater && !(shift && pressedUp.current > 0.7)) {
        // Out of air: the body goes up, whatever one wants.
        lift = SWIM_VERTICAL_SPEED * 0.85;
      } else if (jump) {
        lift = SWIM_VERTICAL_SPEED * swimMul;
      } else if (shift && (!wellbeing.spent || isFullyUnderwater)) {
        // The less air is left, the harder it is to go further down.
        lift = -SWIM_VERTICAL_SPEED * swimMul * (1 - 0.6 * wellbeing.breathless);
      } else {
        const surfaceY = terrainRuntime.getSeaSurfaceYAtWorld(pos.x, pos.z);
        if (surfaceY != null) {
          const targetCenterY = surfaceY - 0.55;
          const error = targetCenterY - pos.y;
          lift = THREE.MathUtils.clamp(error * 2.2, -3.0, 3.0);
        } else {
          lift = 0;
        }
      }
    } else {
      leap = jump && !wasJumpPressed.current;
    }

    // Unloaded-ground guard: every loaded column has terrain (at worst bedrock)
    // below it. If a downward ray finds no terrain collider at all, the chunk
    // under the player has not got its collider yet (fast travel into a chunk
    // still generating), so hold height instead of falling through the world.
    if (lift === undefined && !walker.grounded) {
      groundProbeRay.origin.x = pos.x;
      groundProbeRay.origin.y = pos.y;
      groundProbeRay.origin.z = pos.z;
      const below = world.castRay(groundProbeRay, UNLOADED_GROUND_SEARCH, true, undefined, undefined, undefined, undefined, isTerrainCollider);
      if (!below) lift = 0;
    }

    const jumpNow = jump && !wasJumpPressed.current;
    wasJumpPressed.current = jump;
    const feetBelow = () => (isCrouching.current ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL) + CAPSULE_RADIUS;

    const fallSpeed = walker.velocity.y;
    // A stall (a tab left alone) is not walked through in one go.
    const dt = Math.min(delta, 0.1);
    // As the body was the frame before: a click sets rafts.aboard between two frames.
    const wasAboard = aboardLast.current;
    const deck = spawnSettled ? rafts.ride(dt, scratchVelocity.copy(walker.at).setY(walker.at.y - feetBelow()), scratchMoveDir.x, scratchMoveDir.z, jumpNow || isFlying) : null;
    if (wasAboard !== (deck !== null)) {
      aboardLast.current = deck !== null;
      // Taken along by the raft, the body must not push it.
      collider.current.setSensor(deck !== null);
      if (deck) ladders.climber.letGo();
    }
    if (deck) {
      walker.place(deck.x, deck.y + feetBelow(), deck.z);
      ropes.body.copy(walker.at);
      body.current.setTranslation(walker.at, true);
      // Continue goes on from here.
      markStanding();
      mount.end('asked');
    } else if (spawnSettled) {
      const walk: Wish = { x: scratchMoveDir.x, z: scratchMoveDir.z, speed: baseSpeed * drag, jump: leap, lift, heft };
      // Off the raft with a leap, the way one looks.
      if (wasAboard && !isFlying) { walk.kick = { x: scratchForward.x * 3.6, y: 6.5, z: scratchForward.z * 3.6 }; walk.lift = undefined; }
      const { climber } = ropes;
      if (mount.on && (isFlying || climber.line || ladders.climber.on || useSitStore.getState().seat || isAsleep())) mount.end('asked');
      if (mount.on && inWater && paddling.current > RIDE.wades + 0.25) {
        if (mount.fresh && terrainRuntime.waterOverFeet(mount.at.x, mount.at.y, mount.at.z) < RIDE.wades) {
          // It stands on the bank, they swim before it: up to it, or the water would have them off again at once.
          scratchVelocity.copy(walker.at);
          walker.place(mount.at.x, mount.at.y + feetBelow() + 0.05, mount.at.z); // just where it stood: there is room, and the ground is known
          eye.follow(scratchVelocity.sub(walker.at));
          paddling.current = 0;
        } else mount.end('water');
      }
      mount.fresh = false;
      if (mount.on) {
        if (inWater) walk.lift = undefined; // it stands on the bed
        // As far as it sees: rock, trunks, walls at the height of its chest, beams at the rider's, and water too deep for it.
        const see = RIDE.sees + mount.speed * RIDE.foresees, { EXCLUDE_SENSORS, EXCLUDE_DYNAMIC } = rapier.QueryFilterFlags;
        const free = (heading: number): number => {
          const sx = Math.sin(heading), sz = Math.cos(heading);
          let clear = Infinity;
          for (const side of [0, -RIDE.half, RIDE.half]) {
            rideRay.origin = { x: walker.at.x + sz * side, y: walker.at.y + 0.15, z: walker.at.z - sx * side }; rideRay.dir = { x: sx, y: 0, z: sz };
            // Rising ground is no wall, but may hide one: on from there, as high over it as before.
            for (let gone = 0, hop = 0; hop < 4 && gone < see; hop++) {
              const met = world.castRayAndGetNormal(rideRay, see - gone, true, EXCLUDE_SENSORS | EXCLUDE_DYNAMIC, undefined, undefined, body.current);
              if (!met) break;
              gone += met.timeOfImpact;
              if (met.normal.y < 0.55) { clear = Math.min(clear, gone); break; }
              const { origin } = rideRay; rideRay.origin = { x: origin.x + sx * met.timeOfImpact, y: origin.y + 0.95, z: origin.z + sz * met.timeOfImpact };
            }
          }
          rideRay.origin = { x: walker.at.x, y: walker.at.y + EYE_HEIGHT + RIDE.seat, z: walker.at.z };
          const beam = world.castRayAndGetNormal(rideRay, see, true, EXCLUDE_SENSORS | EXCLUDE_DYNAMIC, undefined, undefined, body.current);
          if (beam && beam.normal.y < 0.55) clear = Math.min(clear, beam.timeOfImpact);
          return Math.min(clear, shallowFor(Math.min(see, clear), (far) => {
            const wx = walker.at.x + sx * far, wz = walker.at.z + sz * far, bed = TerrainService.getHeightAt(wx, wz);
            // Where the land is not there yet nothing knows of its water: by its shape, low ground is under it.
            const deep = terrainRuntime.knows(wx, wz) ? terrainRuntime.waterOverFeet(wx, bed, wz) : WATER_LEVEL - bed;
            if (deep <= RIDE.wades) return deep;
            // A bridge over it?
            groundProbeRay.origin.x = wx; groundProbeRay.origin.y = walker.at.y + 0.6; groundProbeRay.origin.z = wz;
            const deck = world.castRay(groundProbeRay, 4, true, EXCLUDE_SENSORS | EXCLUDE_DYNAMIC, undefined, undefined, body.current);
            return deck ? terrainRuntime.waterOverFeet(wx, walker.at.y + 0.6 - deck.timeOfImpact, wz) : deep;
          }, paddling.current));
        };
        // A thumb has no Shift: pushed all the way, it gallops.
        const touching = useSettingsStore.getState().inputMode === 'touch';
        const going = scratchMoveDir.lengthSq() > 0.01, want = going ? Math.atan2(scratchMoveDir.x, scratchMoveDir.z) : mount.yaw;
        // Coming round first, it looks where it faces; else where it is to go.
        const comes = Math.cos(want - mount.yaw) < 0.5, round = comes ? { by: 0, clear: free(mount.yaw) } : wayRound(want, see, mount.swerve || Math.sin(mount.yaw - want), free);
        // Swerving, the way it still faces counts: along a wall every side looks open until it is too late.
        if (round.by) round.clear = free(mount.yaw);
        const way = mount.step(dt, scratchMoveDir.x, scratchMoveDir.z, shift || touching && scratchMoveDir.lengthSq() > 0.9, round.clear, walker.grounded, round.by);
        walk.x = way.x; walk.z = way.z; walk.speed = way.speed * drag; walk.jump = false; walk.heft = 0;
        // Asked for between two bounds, it leaps from the next.
        mount.asked = leap ? 0.25 : Math.max(0, mount.asked - dt);
        if (mount.asked > 0 && walker.grounded) { mount.asked = 0; walk.kick = { x: way.x * (way.speed + RIDE.on), y: RIDE.up, z: way.z * (way.speed + RIDE.on) }; mount.speed += RIDE.on; window.dispatchEvent(new CustomEvent('vc-audio-animal', { detail: { what: 'huff', x: walker.at.x, y: walker.at.y, z: walker.at.z, seed: 0.5 } })); }
      }
      if (climber.line || isFlying) ladders.climber.letGo();
      // A rope in the hands: it takes the weight wherever the ground does not.
      const wish = climber.line && ropes.around && !isFlying ? climber.wish(dt, walker.at, walker.grounded || inWater, {
        on: -move.z, side: move.x, leap, sideX: -scratchSide.x, sideZ: -scratchSide.z, aheadX: scratchForward.x, aheadZ: scratchForward.z,
      }, walk, ropes.around) : isFlying ? walk : ladders.climber.wish(dt, walker.at, walker.velocity.y > 0.5, walker.grounded, inWater, leap, walk, ladders.near(walker.at));
      // A moment longer than it hangs: on ledges it is on and off the rock in turns. Not for the walk after it: the view would trail behind.
      sinceHung.current = climber.line && (climber.hanging || (wish as Wish).steep) || ladders.climber.on ? 0 : sinceHung.current + dt;
      const climbing = 1 - THREE.MathUtils.smoothstep(sinceHung.current, 0.3, 1.1);
      scratchVelocity.copy(walker.at);
      const fromX = walker.at.x, fromZ = walker.at.z;
      walker.step(dt, wish, mover.current);
      // Hand over hand past bumps and ledges the body goes by fits and starts; the head rides it out.
      if (climbing > 0) eye.follow(scratchVelocity.sub(walker.at).multiplyScalar(climbing));
      if (mount.on) {
        if (dt > 0) mount.went(Math.hypot(walker.at.x - fromX, walker.at.z - fromZ) / dt / drag, walker.grounded);
        const feet = walker.at.y - feetBelow(), sx = Math.sin(mount.yaw), sz = Math.cos(mount.yaw), under = TerrainService.getHeightAt(walker.at.x, walker.at.z);
        // On a bridge the rider is dry, but the land under it is not.
        if (walker.grounded && !inWater && paddling.current < 0.1 && terrainRuntime.waterOverFeet(walker.at.x, under, walker.at.z) < 0.1) Object.assign(mount.dry, { x: walker.at.x, z: walker.at.z, known: true });
        Object.assign(mount.at, { x: walker.at.x + sx * RIDE.ahead, y: feet, z: walker.at.z + sz * RIDE.ahead, yaw: mount.yaw, vx: walker.velocity.x, vy: walker.velocity.y, vz: walker.velocity.z, air: walker.grounded ? 0 : Math.max(0, Math.min(6, feet - under)) });
      }
      ropes.body.copy(walker.at);
      body.current.setTranslation(walker.at, true);
      eye.shift(walker.stepped * (1 - climbing));
      if (walker.landed) eye.land(walker.landed, heft);
    }
    scratchVelocity.copy(walker.velocity);
    if (walker.landed > 4 && !inWater) {
      const under = footstepSurface(terrainRuntime.getMaterialAtWorld(pos.x, pos.y - 1.2, pos.z));
      if (under) window.dispatchEvent(new CustomEvent('vc-audio-footstep', { detail: { surface: withCover(under, pos.x, pos.y - (isCrouching.current ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL) - CAPSULE_RADIUS, pos.z), loudness: Math.min(1, 0.5 + walker.landed * 0.05) } }));
      for (const side of [1, -1]) printBoot(pos, pos.y - (isCrouching.current ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL) - CAPSULE_RADIUS, scratchForward, side, 1);
    }

    // Footsteps: one per stride while walking on the ground or wading.
    const horizSpeed = Math.hypot(scratchVelocity.x, scratchVelocity.z);
    // How deep the water is at the feet: wading below ~1.15 m, floating above it.
    const bodyFeetY = pos.y - (isCrouching.current ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL) - CAPSULE_RADIUS;
    const wadesIn = terrainRuntime.waterOverFeet(pos.x, bodyFeetY, pos.z), wet = inWater || wadesIn > 0.02;
    const waterAtFeet = wadesIn > 0 ? wadesIn : inWater ? 0.6 : 0;
    paddling.current = waterAtFeet;
    const swimming = inWater && !isFlying && (waterAtFeet > 1.15 || isFullyUnderwater);
    // The way the body goes through the water; standing still, the way it looks.
    const going = horizSpeed > 0.3, wayX = going ? scratchVelocity.x / horizSpeed : scratchForward.x, wayZ = going ? scratchVelocity.z / horizSpeed : scratchForward.z;
    if (swimming) {
      // Strokes while moving (every ~1 s, alternating arms), a slow slosh treading water;
      // underwater, muffled swirls and bubble trails.
      swimSoundTimer.current -= delta;
      if (swimSoundTimer.current <= 0) {
        const moving = horizSpeed > 0.5 || Math.abs(scratchVelocity.y) > 1.2;
        const kind = isFullyUnderwater ? 'under' : moving ? 'stroke' : 'tread';
        swimSoundTimer.current = isFullyUnderwater ? (moving ? 1.2 : 3.5) : moving ? 1.0 : 2.4;
        window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind, depth: 1, loudness: moving ? 0.8 : 0.5 } }));
        if (kind === 'stroke' && going && seaSurfaceY != null) throwSpray(stroke({ x: pos.x, z: pos.z, wayX, wayZ }, seaSurfaceY, leftArm.current = !leftArm.current, sharedUniforms.uTime.value as number));
      }
      strides.current = 0;
    } else if (!isFlying && horizSpeed > 0.6) {
      const before = Math.floor(strides.current);
      strides.current += (horizSpeed * dt) / (mount.on ? 0.75 + 0.09 * horizSpeed : (isCrouching.current ? 1.1 : 1.45 + 0.09 * horizSpeed) * underLoad.stride(heft));
      if (Math.floor(strides.current) > before) {
        if (wet || walker.grounded) hand.footfall = Math.min(1, horizSpeed / PLAYER_SPEED);
        const halfHeight = isCrouching.current ? CAPSULE_HALF_HEIGHT_CROUCHED : CAPSULE_HALF_HEIGHT_NORMAL;
        const feetY = pos.y - halfHeight - CAPSULE_RADIUS;
        const ankleDeep = !wet && walker.grounded && inBrook(pos.x, feetY, pos.z);
        // The foot comes down in it, left and right in turn.
        if (wet || ankleDeep) {
          const side = Math.floor(strides.current) % 2 ? -0.12 : 0.12, depth = ankleDeep ? 0.08 : waterAtFeet, surfaceY = feetY + depth;
          throwSpray(footfall(pos.x + wayZ * side + wayX * 0.42, surfaceY, pos.z - wayX * side + wayZ * 0.42, { wayX, wayZ, speed: horizSpeed, depth }, sharedUniforms.uTime.value as number));
        }
        const surface = wet || ankleDeep ? 'water' : walker.grounded
          ? (footstepSurface(terrainRuntime.getMaterialAtWorld(pos.x, feetY - 0.35, pos.z))
            ?? footstepSurface(terrainRuntime.getMaterialAtWorld(pos.x, feetY - 1.0, pos.z)))
          : null;
        if (surface) {
          const loudness = Math.min(1, (isCrouching.current ? 0.35 : 0.75) * Math.min(1, horizSpeed / PLAYER_SPEED) * (0.6 + 0.4 * underLoad.tread(heft)));
          if (surface === 'water') {
            // Wading: a splash, bubbles and the drag of the leg, heavier the deeper it is.
            window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'wade', depth: ankleDeep ? 0 : THREE.MathUtils.clamp(waterAtFeet / 1.1, 0, 1), loudness: loudness * 1.2 } }));
          } else {
            window.dispatchEvent(new CustomEvent('vc-audio-footstep', { detail: { surface: withCover(surface, pos.x, feetY, pos.z), loudness } }));
            if (!mount.on) printBoot(pos, feetY, scratchForward, Math.floor(strides.current) % 2 ? 1 : -1, isCrouching.current ? 0.7 : 0.85 + 0.15 * underLoad.tread(heft));
          }
        }
      }
    } else if (strides.current % 1 > 0) {
      // Stopping: the foot in the air comes down softly.
      strides.current = Math.min(Math.ceil(strides.current), strides.current + dt * 2.5);
      if (strides.current % 1 === 0 && walker.grounded && !wet && !mount.on) printBoot(pos, bodyFeetY, scratchForward, strides.current % 2 ? 1 : -1, 0.8);
    }

    // The body breaks the surface: rings spread from it, more often and
    // stronger when moving; dropping in throws up a splash.
    const atSurface = seaSurfaceY != null && footY - 0.4 < seaSurfaceY && headY + 0.4 > seaSurfaceY;
    if (atSurface && seaSurfaceY != null) {
      if (!wasAtSurface.current && fallSpeed < -3) {
        const strength = Math.min(2, -fallSpeed / 6);
        addWaterRipple(pos.x, pos.z, 1.2 + strength * 0.9);
        window.dispatchEvent(new CustomEvent('vc-audio-water', { detail: { kind: 'plunge', depth: strength, loudness: 1 } }));
        emitImpact({ position: new THREE.Vector3(pos.x, seaSurfaceY, pos.z), kind: 'water', color: '#d6e4e2', strength, floorY: seaSurfaceY });
      }
    }
    // Whatever part of the body is in the water moves it (`features/water`): deep down it is hardly noticed above. Treading water it goes up and down a little.
    if (wadesIn > 0) {
      const over = Math.max(0, WATER_LEVEL - headY), tread = swimming && over === 0 ? 0.05 * Math.sin(state.clock.elapsedTime * 2.6) : 0;
      const body = { x: pos.x, z: pos.z, wayX, wayZ, speed: horizSpeed, depth: waterAtFeet, strides: strides.current, swimming, over, tread };
      wade(body);
      const beads = bowBeads(body, seaSurfaceY ?? WATER_LEVEL, delta, sharedUniforms.uTime.value as number);
      if (beads.length) throwSpray(beads);
    } else if (inBrook(pos.x, bodyFeetY, pos.z)) wade({ x: pos.x, z: pos.z, wayX, wayZ, speed: horizSpeed, depth: 0.08, strides: strides.current, swimming: false, over: 0, tread: 0 });
    wasAtSurface.current = atSurface;

    // Sync camera to body eye level with wall collision detection
    // Start with intended eye position (lower when crouching)
    const eyeHeight = isCrouching.current ? EYE_HEIGHT_CROUCHED : EYE_HEIGHT;
    scratchCameraPos.set(pos.x, pos.y + eyeHeight + mount.seat(dt, walker.grounded), pos.z);
    if (hand.stoop > 0) { eye.stoop(hand.stoop); hand.stoop = 0; }
    scratchCameraPos.add(eye.step(dt, horizSpeed, walker.grounded && !mount.on && !inWater && !isFlying, strides.current, scratchSide.x, scratchSide.z, heft));
    if (wellbeing.shiver !== 0) scratchCameraPos.addScaledVector(scratchSide, wellbeing.shiver * 0.004).setY(scratchCameraPos.y + wellbeing.shiver * 0.003);
    scratchPushDir.set(0, 0, 0);

    // Whatever stands still and is solid keeps the eye off: rock, trunks, boulders, roofs.
    const least = Math.min(CAMERA_CLIP_MARGIN, nearCorner(camera) + 0.012);
    const gap = nearest(scratchCameraPos);
    if (gap < CAMERA_CLIP_MARGIN) scratchPushDir.copy(scratchAway).multiplyScalar(CAMERA_CLIP_MARGIN - gap);
    // Eased: a push that came and went with each bump shook the view.
    push.lerp(scratchPushDir, 1 - Math.exp(-dt / 0.05));
    scratchCameraPos.add(push);
    // Eased or not, never nearer than this: the picture's own edge would cut into it and show what is behind.
    for (let pass = 0; pass < 4; pass++) {
      const near = nearest(scratchCameraPos);
      if (near >= least) break;
      scratchCameraPos.addScaledVector(scratchAway, least - near + 0.001);
    }
    // Nor through it: what lies between the body and the eye stops the eye.
    scratchPushDir.set(scratchCameraPos.x - pos.x, scratchCameraPos.y - pos.y, scratchCameraPos.z - pos.z);
    const far = scratchPushDir.length();
    if (far > 0.01) {
      scratchPushDir.divideScalar(far);
      cameraRay.origin.x = pos.x; cameraRay.origin.y = pos.y; cameraRay.origin.z = pos.z;
      cameraRay.dir = scratchPushDir;
      // In the saddle the eye is above the body: there roofs and beams stop it too.
      const hit = mount.up > 0 ? world.castRay(cameraRay, far + least, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS | rapier.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, undefined, body.current)
        : world.castRay(cameraRay, far + least, true, undefined, undefined, undefined, undefined, isTerrainCollider);
      if (hit) scratchCameraPos.copy(pos).addScaledVector(scratchPushDir, Math.max(0, hit.timeOfImpact - least));
    }

    camera.position.copy(scratchCameraPos);
    // For all that, inside something: whoever mends the game wants to know where.
    toldInside.current -= delta; // asked four times a second
    if (toldInside.current <= 0 && spawnSettled && !isFlying) {
      toldInside.current = 0.25;
      const near = nearest(scratchCameraPos), inRock = (ropes.around?.density(scratchCameraPos.x, scratchCameraPos.y, scratchCameraPos.z) ?? 0) > ISO_LEVEL;
      if (near < nearCorner(camera) || inRock) {
        toldInside.current = 20;
        note('eye inside', { at: scratchCameraPos.toArray().map((v) => Math.round(v * 100) / 100), facing: Math.round(camera.rotation.y * 100) / 100, gap: Number.isFinite(near) ? Math.round(near * 1000) / 1000 : null, inRock, onRope: !!ropes.climber.line });
      }
    }
    frameProfiler.end('player');
  });

  return (
    <RigidBody
      ref={body}
      colliders={false}
      type="kinematicPosition"
      position={position}
    >
      <CapsuleCollider ref={collider} args={[CAPSULE_HALF_HEIGHT_NORMAL, CAPSULE_RADIUS]} />
    </RigidBody>
  );
};

