import { crowds } from '@core/render/crowd';
import { WindowMesh } from '@features/building/components/WindowMesh';
import { FishMesh } from '@features/food/foodMeshes';
import { CraftBody } from '@features/visitors/Craft';
import { FORAGE_KINDS, MADE_ITEMS } from '@features/making/makings';
import { ForageMesh } from '@features/making/MadeMeshes';
import React, { Suspense, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { Campfire } from '@features/interaction/components/Campfire';
import { TorchModel } from '@features/interaction/components/TorchModel';
import { UniversalTool } from '@features/interaction/components/UniversalTool';
import { WorkbenchMesh } from '@features/building/components/WorkbenchMesh';
import { BedMesh } from '@features/building/components/BedMesh';
import { LogMesh, PlankMesh, PostMesh, RoofBoardMesh, DoorMesh } from '@features/building/components/PieceMeshes';
import { TreeLayer } from '@features/terrain/components/TreeLayer';
import { FelledStumpLayer } from '@features/terrain/components/FelledStumpLayer';
import { StumpLayer } from '@features/terrain/components/StumpLayer';
import { LuminaLayer } from '@features/terrain/components/LuminaLayer';
import { GroundItemsLayer } from '@features/terrain/components/GroundItemsLayer';
import { ChunkTreeCards } from '@features/terrain/components/ChunkTreeCards';
import { beforeWater, WaterMaterial } from '@features/terrain/materials/WaterMaterial';
import { RockVariant } from '@features/terrain/logic/GroundItemKinds';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { HollowFireflies } from '@features/flora/components/HollowFireflies';
import { LumaSwarm } from '@features/flora/components/LumaSwarm';
import { LuminaPlant } from '@features/flora/components/LuminaFlora';
import { LuminaTree } from '@features/flora/components/LuminaTree';
import { gpuEngine } from '@core/gpu/gpu';
import type { Picture } from '@core/render/picture';
import { SpotsSample } from '@features/making/SunSpots';
import { GeodeSample } from '@features/caves/GeodeLayer';
import { KilnSample } from '@features/kiln/KilnLayer';
import { HearthSample } from '@features/hearth/HearthLayer';
import { RopeSample } from '@features/rope/RopeLayer';
import { ItemType } from '@/types';

/**
 * Everything that can first appear in the middle of play is drawn once while
 * the world loads, far below it, so its shaders exist before they are needed.
 * A felled tree used to stop the game for two seconds while they were built.
 *
 * Three rules, each learned from a freeze:
 * - They are built for the picture's own target (`Picture.compile`). Built for
 *   the bare screen they are different programs, and help nobody.
 * - They are never taken away: three.js throws a program out with the last
 *   object using it, and the next one starts from nothing.
 * - They skip culling while warming, or the camera never asks for them; and
 *   they are really drawn for a while, which builds their shadow half too.
 *
 * Anything new that is not there from the start belongs in <Prototypes>.
 * Check with `__vcTest.hitches(...)`: `built` and `ahead` must stay empty
 * (what is built late is seen late).
 */
const DRAWN_MS = 700;
/** A computer that builds shaders this slowly may start anyway. */
const LONGEST_MS = 25000;

const TREES = [TreeType.OAK, TreeType.PINE, TreeType.PALM, TreeType.JUNGLE, TreeType.ACACIA, TreeType.CACTUS, TreeType.GUM];
const ONE_OF_EACH_TREE = new Float32Array(TREES.flatMap((type, i) => [i * 8, 0, 0, type, 1]));
const ONE_HOLLOW = new Float32Array([0, 0, 0, 0, 1, 0]);
const TREES_BELOW = ONE_OF_EACH_TREE.map((v, i) => (i % 5 === 1 ? -4000 : v));
/** Plants are handed over in world places. */
const ONE_FLOWER = new Float32Array([0, -4000, 0, 0]);
const ONE_LYING = new Float32Array([0, 0, 0, 0, 1, 0, 0.5]); // x, y, z, normal, seed
const ROCKS = [RockVariant.MOUNTAIN, RockVariant.CAVE, RockVariant.BEACH, RockVariant.MOSSY];
const ONE_OF_EACH_STONE = Object.fromEntries(ROCKS.map((v) => [v, ONE_LYING]));
const ONE_OF_EACH_BOULDER = new Float32Array(ROCKS.flatMap((v) => [v * 8, 0, 0, 1, v, 0.5]));
const SEABED = new Float32Array(32 * 32);
/** Same attributes as a chunk's water sheet: a spare one (uv) would make it another program. */
const ONE_POOL = new THREE.PlaneGeometry(1, 1).deleteAttribute('uv');

/** Far under the world, where the rest of these stand. */
const BELOW = [0, -4000, 0] as const;

const Prototypes: React.FC = React.memo(() => (
  <>
    <Campfire />
    <TorchModel length={0.5} />
    <LogMesh length={1} radius={0.15} bark="#5b4a38" />
    <LogMesh length={1} radius={0.15} bark="#5b4a38" notches="both" />
    <PlankMesh length={1} halfWidth={0.14} bark="#5b4a38" />
    <PostMesh length={1} halfSide={0.12} />
    <RoofBoardMesh length={1} halfWidth={0.12} />
    <DoorMesh height={1.85} halfWidth={0.46} />
    <WorkbenchMesh bark="#5b4a38" />
    <BedMesh bark="#5b4a38" />
    <WindowMesh height={0.8} halfWidth={0.45} />
    <RopeSample />
    <KilnSample />
    <HearthSample />
    <GeodeSample />
    <SpotsSample />
    <UniversalTool item={ItemType.ROPE} />
    {MADE_ITEMS.map((t) => <UniversalTool key={t} item={t} isThumbnail />)}
    <FishMesh />
    {FORAGE_KINDS.map((k) => <ForageMesh key={k} kind={k} />)}
    {[ItemType.STICK, ItemType.STONE, ItemType.SHARD, ItemType.FLORA].map((t) => <UniversalTool key={t} item={t} />)}
    <TreeLayer data={ONE_OF_EACH_TREE} collidersEnabled={false} chunkKey="warmup" corner={BELOW} />
    <FelledStumpLayer data={ONE_OF_EACH_TREE} collidersEnabled={false} />
    <StumpLayer positions={ONE_HOLLOW} chunkKey="warmup" />
    <LuminaLayer data={ONE_FLOWER} collidersEnabled={false} />
    <GroundItemsLayer drySticks={ONE_LYING} jungleSticks={ONE_LYING} rockDataBuckets={ONE_OF_EACH_STONE} largeRockData={ONE_OF_EACH_BOULDER} chunkKey="0,0" corner={BELOW} collidersEnabled={false} />
    <ChunkTreeCards cx={0} cz={0} trees={TREES_BELOW} />
    <ChunkTreeCards cx={0} cz={0} trees={TREES_BELOW} real={false} />
    <HollowFireflies />
    <Suspense fallback={null}><LumaSwarm dissipating={false} /></Suspense>
    <LuminaTree seed={1} grown />
    <LuminaPlant />
    <CraftBody />
    <mesh geometry={ONE_POOL} onBeforeRender={beforeWater}><WaterMaterial seabedHeights={SEABED} cx={0} cz={0} /></mesh>
  </>
));

/**
 * Builds what the scene holds, also what it does not show yet: animals wait at
 * a count of none, rain is hidden. They are only shown while the list is taken,
 * which happens before `compile` returns, so nothing flashes up.
 */
const compileAll = (gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<unknown> => {
  crowds.gather(camera, false);
  const back: (() => void)[] = [];
  scene.traverse((o) => {
    const mesh = o as THREE.InstancedMesh, form = mesh.geometry as THREE.InstancedBufferGeometry | undefined;
    if (!mesh.isMesh) return;
    const { visible, frustumCulled, count } = mesh, instances = form?.instanceCount;
    back.push(() => {
      mesh.visible = visible; mesh.frustumCulled = frustumCulled;
      if (mesh.isInstancedMesh) mesh.count = count;
      if (form?.isInstancedBufferGeometry) form.instanceCount = instances!;
    });
    mesh.visible = true; mesh.frustumCulled = false;
    if (mesh.isInstancedMesh && !count) mesh.count = 1;
    if (form?.isInstancedBufferGeometry && !instances) form.instanceCount = 1;
  });
  const built = picture()?.compile(gl, scene, camera).catch(() => undefined);
  back.forEach((f) => f());
  return Promise.race([built, wait(LONGEST_MS)]);
};

const picture = () => (window as unknown as { __picture?: Picture }).__picture;
/** Shown for a while, which asks for what only drawing needs (shadows), and until that is built as well. */
const drawn = async (): Promise<void> => {
  await wait(DRAWN_MS);
  await Promise.race([gpuEngine().allBuilt(), wait(LONGEST_MS)]);
};
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** All of it once more: another quality may need other shaders for nearly everything, hidden things too. */
export const warmAgain = async (gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> => {
  crowds.all = true;
  await compileAll(gl, scene, camera);
  await drawn();
  crowds.all = false;
};

/** `playing`: the player is in the world. `onWarm` fires once, as soon as nothing is left to build. */
export const SceneWarmup: React.FC<{ playing: boolean; onWarm: () => void }> = ({ playing, onWarm }) => {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const group = useRef<THREE.Group>(null);
  const warm = useRef<Promise<void> | null>(null);
  const report = useRef(onWarm);
  report.current = onWarm;

  useEffect(() => {
    warm.current ??= (async () => {
      await wait(50); // the picture and its lights are up
      const culled: THREE.Object3D[] = [];
      group.current?.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
      crowds.all = true;
      await compileAll(gl, scene, camera);
      await drawn();
      crowds.all = false;
      culled.forEach((o) => { o.frustumCulled = true; });
      report.current();
    })();
  }, [gl, scene, camera]);

  // Entering brings the last few things (animals, rain, the hands); then test mode may call the scene ready.
  useEffect(() => {
    if (!playing) return;
    let gone = false;
    void (async () => {
      await warm.current;
      await wait(1000);
      if (gone) return;
      await warmAgain(gl, scene, camera);
      if (!gone) window.dispatchEvent(new Event('vc-warmup-done'));
    })();
    return () => { gone = true; };
  }, [playing, gl, scene, camera]);

  return <><primitive object={crowds.group} /><group ref={group} position={[0, -4000, 0]}><Prototypes /></group></>;
};
