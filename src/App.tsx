import { FishingLine } from '@features/food/FishingLine';
import { Visitor } from '@features/visitors/Craft';
import { ForageLying } from '@features/making/ForageLying';
import { MadeThings } from '@features/making/MadeThings';
import React, { useState, Suspense, useEffect, useCallback, useMemo, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { PointerLockControls, KeyboardControls } from '@react-three/drei';
import { Physics } from '@react-three/rapier';
import { Leva } from 'leva';
import * as THREE from 'three';

// Core & State
import { useSettingsStore } from '@state/SettingsStore';

// Features
import { VoxelTerrain } from '@features/terrain/components/VoxelTerrain';
import { Player } from '@features/player/Player';
import { FloraPlacer } from '@features/flora/components/FloraPlacer';
import { BedrockPlane } from '@features/terrain/components/BedrockPlane';
import { AmbientLife } from '@features/environment/AmbientLife';
import { FirstPersonTools } from '@features/interaction/components/FirstPersonTools';
import { PhysicsItemRenderer } from '@features/interaction/components/PhysicsItemRenderer';
import { InteractionHandler } from '@features/interaction/logic/InteractionHandler';
import { InventoryInput } from '@features/interaction/components/InventoryInput';
import { SparkSystem } from '@features/interaction/components/SparkSystem';
import { ImpactFX } from '@features/interaction/components/ImpactFX';
import { Frogs } from '@features/creatures/frogs/FrogLife';
import { Demoiselles } from '@features/creatures/demoiselles/DemoiselleLife';
import { WeatherDirector } from '@features/environment/components/WeatherDirector';
import { RainFX } from '@features/environment/components/RainFX';
import { SnowFX } from '@features/environment/components/SnowFX';
import { Motes } from '@features/water/Motes';
import { DriftingSeeds } from '@features/environment/components/DriftingSeeds';
import { DousingDirector } from '@features/environment/components/DousingDirector';
import { Spray } from '@features/water/Spray';
import { FireFeeding } from '@features/air/FireFeeding';
import { LiveFire } from '@features/air/LiveFire';
import { BubbleSystem } from '@features/environment/BubbleSystem';
import { CraftingInterface } from '@features/crafting/components/CraftingInterface';
import { CarpentryInterface } from '@features/building/components/CarpentryInterface';
import { useCarpentryStore } from '@state/CarpentryStore';
import { useSketchbookStore } from '@state/SketchbookStore';
import { BookOfTheGrove } from '@ui/grove/BookOfTheGrove';
import { FieldJournal } from '@ui/grove/FieldJournal';
import { DrawnMap } from '@ui/grove/DrawnMap';
import { Sketchbook } from '@/ui/grove/Sketchbook';
import { SleepDirector } from '@features/rest/SleepDirector';
import { BodyDirector } from '@features/body/BodyDirector';
import { SitDirector } from '@features/rest/SitDirector';
import { EyeLids } from '@features/rest/EyeLids';
import { GLASS, useGlass } from '@features/spyglass/spyglass';
import { GlassRim } from '@features/spyglass/GlassRim';
import { SpyglassDirector } from '@features/spyglass/SpyglassDirector';
import { CommandLine } from '@/ui/CommandLine';
import { useCraftingStore } from '@state/CraftingStore';

// Environment Features (Refactored)
import { SkyKeeper } from '@features/environment/components/SkyKeeper';
import { AtmosphereManager } from '@features/environment/components/AtmosphereManager';
import { GrovePicture } from '@features/environment/components/GrovePicture';
import { PerformanceMonitor } from '@features/environment/components/PerformanceMonitor';
import { CinematicCamera } from '@features/environment/components/CinematicCamera';
import { AdaptiveResolution } from '@features/environment/components/AdaptiveResolution';
import { EnvironmentProbe } from '@features/environment/components/EnvironmentProbe';
import { AmbienceDirector } from '@features/environment/components/AmbienceDirector';
import { CaveLife } from '@features/caves/CaveLife';
import { Geodes } from '@features/caves/GeodeLayer';
import { WildlifeManager } from '@features/creatures/wildlife/WildlifeManager';
import { PointLightPool } from '@core/graphics/PointLightPool';
import { DebugHandles } from '@core/utils/DebugHandles';
import { GroveDirector } from '@features/grove/GroveDirector';
import { FieldNotes } from '@features/grove/FieldNotes';
import { useGroveStore } from '@state/GroveStore';
import { useEnvironmentStore } from '@state/EnvironmentStore';

// UI
import { HUD as UI } from '@ui/HUD';
import { StaticBuilder } from '@core/physics/staticBodies';
import { SceneWarmup } from '@features/environment/components/SceneWarmup';
import { QualityPicker } from '@features/environment/components/QualityPicker';
import { KeeperLight } from '@features/environment/components/KeeperLight';
import { StartupScreen } from '@ui/StartupScreen';
import { WorldSelectionScreen } from '@ui/WorldSelectionScreen';
import { recordWorldEntered } from '@state/savedWorlds';
import { bindFelledTrees } from '@state/FelledTreeStore';
import { FrameLimiter } from '@core/graphics/FrameLimiter';
import { gpuEngine } from '@core/gpu/gpu';
import { inThePack } from '@/state/inThePack';
import { note, noteAbout, notePace } from '@core/log/gameLog';
import { RopeLayer } from '@features/rope/RopeLayer';
import { LadderLayer } from '@features/rope/LadderLayer';
import { RaftLayer } from '@features/raft/RaftLayer';
import { KilnLayer } from '@features/kiln/KilnLayer';
import { HearthLayer } from '@features/hearth/HearthLayer';
import { bindInventoryToWorld } from '@state/inventoryPersistence';
import { CHUNK_SIZE_XZ, GEN_VERSION } from '@/constants';
import { bindPlace, loadPlace } from '@state/placePersistence';
import { dryGround, findStart, trunksOf } from '@features/player/startSpot';
import { useLogStore } from '@state/LogStore';
import { resettleWorld } from '@state/resettle';
import { openMouths, recallMouths } from '@state/openMouths';
import { bindWorldObjects, flushWorldObjects } from '@state/worldObjectsPersistence';
import { usePhysicsItemStore } from '@state/PhysicsItemStore';
import { SettingsMenu } from '@/ui/SettingsMenu';
import { TouchControls } from '@/ui/TouchControls';

import { TouchCameraControls } from '@features/player/TouchCameraControls';
import { TerrainService, tunnelAt } from '@features/terrain/logic/terrainService';

// Logic
import { BiomeManager, BiomeType, WorldType } from '@features/terrain/logic/BiomeManager';
import { WorldSeed } from '@core/WorldSeed';
import { initializeNoise } from '@core/math/noise';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { metadataDB } from '@state/MetadataDB';
import { clearAllFireflies } from '@features/environment/fireflyRegistry';
import { useInputStore } from '@/state/InputStore';
import { useWorldStore } from '@state/WorldStore';
import { useInventoryStore } from '@state/InventoryStore';
import { useEntityHistoryStore } from '@state/EntityHistoryStore';
import { playerState } from '@core/player/PlayerState';

// Audio System
import { audioManager, SOUND_REGISTRY } from '@core/audio';

// Test mode (?test=<scenario>): straight into a prepared world, see src/testing/README.md
import { TEST, prepareTestWorld, resolveTestSpawn } from '@/testing/testMode';
import { orbitOffsetForHour } from '@/testing/testConfig';
import { TestHarness, TestFrameProbe } from '@/testing/TestHarness';
import type { SpawnSpot } from '@/testing/scenarios';

const MapDebug = React.lazy(() => import('@/ui/MapDebug').then((module) => ({ default: module.MapDebug })));
const BeeDebugScene = React.lazy(() => import('@features/creatures/BeeDebugScene').then((module) => ({ default: module.BeeDebugScene })));
const BeeManager = React.lazy(() => import('@features/creatures/BeeManager').then((module) => ({ default: module.BeeManager })));
const ItemPictures = React.lazy(() => import('@/testing/ItemPictures').then((module) => ({ default: module.ItemPictures })));
const DebugControls = React.lazy(() => import('@/ui/DebugControls').then((module) => ({ default: module.DebugControls })));

// Keyboard Map
const keyboardMap = [
  { name: 'forward', keys: ['ArrowUp', 'w', 'W'] },
  { name: 'backward', keys: ['ArrowDown', 's', 'S'] },
  { name: 'left', keys: ['ArrowLeft', 'a', 'A'] },
  { name: 'right', keys: ['ArrowRight', 'd', 'D'] },
  { name: 'jump', keys: ['Space'] },
  { name: 'shift', keys: ['Shift'] },
  // Not Ctrl: crouch-walking (Ctrl+W) closed the browser tab, and pages cannot
  // intercept that shortcut.
  { name: 'crouch', keys: ['KeyZ'] },
];

/**
 * SpatialAudioListener - Attaches a Three.js AudioListener to the camera.
 *
 * Required for drei's PositionalAudio to work. The listener tracks the
 * camera's position and orientation, enabling 3D spatialization for
 * campfires, ambient sounds, and other positional audio sources.
 */
const SpatialAudioListener: React.FC = () => {
  const { camera } = useThree();
  const listenerRef = useRef<THREE.AudioListener | null>(null);

  useEffect(() => {
    // Create and attach listener to camera
    const listener = new THREE.AudioListener();
    camera.add(listener);
    listenerRef.current = listener;

    return () => {
      // Cleanup on unmount
      camera.remove(listener);
      listenerRef.current = null;
    };
  }, [camera]);

  return null;
};

/** Full day/night cycle = 2 * 2PI / speed seconds: 0.0087 gives ~24 min. */
const SUN_ORBIT_SPEED = 0.0087;

/** The passes after the scene: one set per renderer. */

/** The main thread's own copy of the world's noise (heights, biomes). */
const setNoise = (type: WorldType, seed: number): void => {
  WorldSeed.set(seed);
  BiomeManager.reinitialize(seed);
  initializeNoise(seed);
  BiomeManager.setWorldType(type);
};
/** Before anything of a world is read: things saved on older land move to the present one. */
const settleOnPresentLand = (type: WorldType, seed: number): number => {
  setNoise(type, seed);
  const moved = resettleWorld(type, seed, (x, z) => TerrainService.getHeightAt(x, z), type === WorldType.SKY_ISLANDS);
  // Before any land loads: a hollow asks once, as it appears, whether it was woken.
  useGroveStore.getState().bindWorld(seed);
  return moved;
};


const App: React.FC = () => {
  const [gameStarted, setGameStarted] = useState(false);
  const [terrainLoaded, setTerrainLoaded] = useState(false);
  /** Every shader the game can need is built (SceneWarmup): nothing freezes after this. */
  const [warm, setWarm] = useState(false);
  /** The picture is set for this computer (QualityPicker; at once except on the very first start). */
  const [picked, setPicked] = useState(false);
  const onPicked = useCallback(() => setPicked(true), []);
  const [collidersReady, setCollidersReady] = useState(false);
  const [spawnPos, setSpawnPos] = useState<[number, number, number] | null>(null);
  /** Which way the player looks at first; null keeps the camera's own. */
  const [spawnYaw, setSpawnYaw] = useState<number | null>(null);
  /** The start may still move to open ground once the trees around it are known. */
  const spawnIsFree = useRef(false);
  // The autostart route is a repeatable fast path for profiling and browser smoke tests.
  // Test mode sets the world once its old saves are erased (prepareTestWorld).
  const [worldType, setWorldType] = useState<WorldType | null>(() =>
    !TEST && new URLSearchParams(window.location.search).has('autostart') ? WorldType.DEFAULT : null
  );
  const [worldSeed, setWorldSeed] = useState<number>(() => TEST ? TEST.seed : WorldSeed.fromURLOrRandom());
  const [testSpawn, setTestSpawn] = useState<SpawnSpot | null>(null);

  useEffect(() => {
    if (!TEST) return;
    const test = TEST;
    let cancelled = false;
    prepareTestWorld(test).then(() => { setNoise(test.world, test.seed); return openMouths(test.world, test.seed, tunnelAt); }).then(() => { if (!cancelled) setWorldType(test.world); });
    return () => { cancelled = true; };
  }, []);

  // Each world has its own inventory: load it on entry, keep it saved.
  useEffect(() => {
    if (!worldType) return;
    noteAbout({ world: `${worldSeed}:${worldType}`, gen: GEN_VERSION });
    return bindInventoryToWorld(worldType, worldSeed);
  }, [worldType, worldSeed]);

  // What they came in with, and how it runs, for the game's diary.
  useEffect(() => {
    if (!worldType || !gameStarted) return;
    note('play', { ...inThePack(), quality: useSettingsStore.getState().qualityPreset });
    return notePace();
  }, [worldType, worldSeed, gameStarted]);

  // How far the player's builds had to move when the land changed under them.
  const movedBy = useRef(0);
  /** A world was picked and is being looked through (`openMouths`); a second click changes nothing. */
  const entering = useRef(false);
  // The autostart link skips the menu where this normally happens; the layers below read their saves as they mount.
  useMemo(() => { if (!TEST && worldType) { settleOnPresentLand(worldType, worldSeed); recallMouths(worldType, worldSeed); } }, []);
  useEffect(() => {
    if (!gameStarted || movedBy.current < 5) return;
    movedBy.current = 0;
    const id = window.setTimeout(() => window.dispatchEvent(new CustomEvent('vc-hud-note', { detail: { text: 'The land has changed. What you built was under water, and stands on the nearest shore now.' } })), 5000);
    return () => window.clearTimeout(id);
  }, [gameStarted]);

  // Fires, torches, planted flora and dropped items: restored once the ground
  // is solid (gameStarted), saved while playing.
  useEffect(() => {
    if (!worldType || !gameStarted) return;
    return bindWorldObjects(worldType, worldSeed);
  }, [worldType, worldSeed, gameStarted]);

  useEffect(() => {
    if (!worldType || !gameStarted) return;
    return bindFelledTrees(worldType, worldSeed);
  }, [worldType, worldSeed, gameStarted]);

  useEffect(() => {
    if (!worldType || !gameStarted || TEST) return;
    return bindPlace(worldType, worldSeed);
  }, [worldType, worldSeed, gameStarted]);

  // Handler for restarting with a new world (returns to world selection)
  const handleRestartWorld = useCallback(() => {
    // Save what lies in this world before the stores below are cleared.
    flushWorldObjects();
    // Clear all cached data from singletons FIRST, before resetting React state
    // This ensures the new world doesn't spawn on stale terrain
    chunkDataManager.clear(); // flushes pending edits under the outgoing world key
    terrainRuntime.clear();
    metadataDB.clear();
    clearAllFireflies();
    useWorldStore.getState().resetAll();
    useInputStore.getState().resetInput();
    useEntityHistoryStore.getState().reset();
    useGroveStore.getState().resetWorld();
    // Dropped and thrown items, fires, belong to the world being left.
    usePhysicsItemStore.setState({ items: [] });

    // Reset all React state to return to world selection
    setGameStarted(false);
    setTerrainLoaded(false);
    setCollidersReady(false);
    setWarm(false);
    setSpawnPos(null);
    setWorldType(null);
    // Generate a fresh seed for the next world
    setWorldSeed(WorldSeed.generateRandom());
  }, []);

  // Wait for colliders to be created after terrain loads
  // Initial load chunks now create colliders immediately (spawnedAt === 0 in ChunkMesh),
  // but we still add a small delay to ensure Rapier has processed the trimesh BVH
  // Initialize AudioManager once on app mount
  useEffect(() => {
    audioManager.initialize(SOUND_REGISTRY);
    return () => {
      audioManager.dispose();
    };
  }, []);

  useEffect(() => {
    // Defeated entities remain visible briefly for hit feedback, then leave the
    // global history so long sessions do not accumulate dead health-bar records.
    const cleanupHandle = window.setInterval(() => {
      useEntityHistoryStore.getState().clearDeadEntities();
    }, 1000);
    return () => window.clearInterval(cleanupHandle);
  }, []);

  // Concise live state for automated gameplay checks and accessibility tooling.
  useEffect(() => {
    (window as any).advanceTime = (ms: number) => new Promise<void>((resolve) => {
      window.setTimeout(resolve, Math.max(0, ms));
    });
    (window as any).render_game_to_text = () => {
      const inventory = useInventoryStore.getState();
      return JSON.stringify({
        coordinateSystem: 'Y is up; X/Z are the ground plane; player rotation is radians around Y.',
        mode: !worldType ? 'world-selection' : gameStarted ? 'playing' : terrainLoaded ? 'ready' : 'loading',
        worldType,
        player: gameStarted ? {
          x: Number(playerState.x.toFixed(2)),
          y: Number(playerState.y.toFixed(2)),
          z: Number(playerState.z.toFixed(2)),
          rotation: Number(playerState.rotation.toFixed(3)),
        } : null,
        spawn: spawnPos,
        environment: (() => {
          const env = useEnvironmentStore.getState();
          return {
            sunY: Number(sunDirection.y.toFixed(3)),
            undergroundBlend: Number(env.undergroundBlend.toFixed(2)),
            skyVisibility: Number(env.skyVisibility.toFixed(2)),
            underwaterBlend: Number(env.underwaterBlend.toFixed(2)),
          };
        })(),
        grove: (() => {
          const grove = useGroveStore.getState();
          return {
            questIndex: grove.progression.questIndex,
            essence: grove.progression.essence,
            vitality: Number(grove.vitality.toFixed(2)),
            hollowsRestored: grove.progression.stats.hollowsRestored,
            compass: grove.compass ? { kind: grove.compass.kind, distance: Math.round(grove.compass.distance) } : null,
          };
        })(),
        inventory: {
          flora: inventory.inventoryCount,
          sticks: inventory.stickCount,
          stones: inventory.stoneCount,
          shards: inventory.shardCount,
          torches: inventory.torchCount,
          selectedSlot: inventory.selectedSlotIndex + 1,
        },
      });
    };
    return () => {
      delete (window as any).advanceTime;
      delete (window as any).render_game_to_text;
    };
  }, [gameStarted, terrainLoaded, worldType, spawnPos]);

  useEffect(() => {
    if (terrainLoaded && !collidersReady) {
      const handle = setTimeout(() => setCollidersReady(true), 150);
      return () => clearTimeout(handle);
    }
  }, [terrainLoaded, collidersReady]);

  // Graphics & Input Settings (Zustand)
  const resolutionScale = useSettingsStore(s => s.resolutionScale);
  const inputMode = useSettingsStore(s => s.inputMode);
  const debugShadowsEnabled = useSettingsStore(s => s.shadows);
  const setDebugShadowsEnabled = useSettingsStore(s => s.setShadows);
  const aoEnabled = useSettingsStore(s => s.ao);
  const setAoEnabled = useSettingsStore(s => s.setAo);
  const bloomEnabled = useSettingsStore(s => s.bloom);
  const setBloomEnabled = useSettingsStore(s => s.setBloom);
  const viewDistance = useSettingsStore(s => s.viewDistance);
  const godRaysEnabled = useSettingsStore(s => s.godRays);
  const dynamicResolution = useSettingsStore(s => s.dynamicResolution);

  // Crafting State
  const isCraftingOpen = useCraftingStore(s => s.isOpen);
  const isCarpentryOpen = useCarpentryStore(s => s.benchId !== null);
  const isSketchbookOpen = useSketchbookStore(s => s.open);
  const throughGlass = useGlass((s) => s.up);

  // Debug Local State (Leva managed)
  const [triplanarDetail, setTriplanarDetail] = useState(1.0);
  const [postProcessingEnabled, setPostProcessingEnabled] = useState(true);
  const [aoIntensity, setAoIntensity] = useState(1.15);
  const [terrainShaderFogEnabled, setTerrainShaderFogEnabled] = useState(true);
  const [terrainShaderFogStrength, setTerrainShaderFogStrength] = useState(0.8);
  const [terrainThreeFogEnabled, setTerrainThreeFogEnabled] = useState(true);
  const [terrainWetnessEnabled, setTerrainWetnessEnabled] = useState(true);
  const [terrainMossEnabled, setTerrainMossEnabled] = useState(true);
  const [terrainRoughnessMin, setTerrainRoughnessMin] = useState(0.0);
  const [bedrockPlaneEnabled, setBedrockPlaneEnabled] = useState(true);
  const [terrainPolygonOffsetEnabled, setTerrainPolygonOffsetEnabled] = useState(false);
  const [terrainPolygonOffsetFactor, setTerrainPolygonOffsetFactor] = useState(-1.0);
  const [terrainPolygonOffsetUnits, setTerrainPolygonOffsetUnits] = useState(-1.0);
  const [levaScale, setLevaScale] = useState(1.15);
  const [levaWidth, setLevaWidth] = useState(520);
  const [terrainChunkTintEnabled, setTerrainChunkTintEnabled] = useState(false);
  const [terrainWireframeEnabled, setTerrainWireframeEnabled] = useState(false);
  const [terrainWeightsView, setTerrainWeightsView] = useState('off');
  const [caOffset, setCaOffset] = useState(0.00001);
  const [vignetteDarkness, setVignetteDarkness] = useState(0.16);

  const [fogNear, setFogNear] = useState(30);
  const [fogFar, setFogFar] = useState(96);
  const [atmosphereHaze, setAtmosphereHaze] = useState(0.25);
  const [atmosphereBrightness, setAtmosphereBrightness] = useState(1.0);
  const [sunIntensityMul, setSunIntensityMul] = useState(1.0);
  const [ambientIntensityMul, setAmbientIntensityMul] = useState(1.0);
  const [moonIntensityMul, setMoonIntensityMul] = useState(1.0);
  const [exposureSurface, setExposureSurface] = useState(1.0);
  const [exposureCaveMax, setExposureCaveMax] = useState(1.0);
  const [exposureUnderwater, setExposureUnderwater] = useState(0.9);
  const [bloomIntensity, setBloomIntensity] = useState(0.06);
  // 0.95: only real highlights bloom (sun, Lumina, fire). At 0.4 the whole
  // daylight sky bloomed into a milky veil over the scene.
  const [bloomThreshold, setBloomThreshold] = useState(0.0);

  const [heightFogEnabled, setHeightFogEnabled] = useState(true);
  const [heightFogStrength, setHeightFogStrength] = useState(0.16);
  const [heightFogRange, setHeightFogRange] = useState(50.0);
  const [heightFogOffset, setHeightFogOffset] = useState(4.0);

  // Biome Fog - atmosphere varies by biome (desert haze, jungle mist, mountain clarity)
  const [biomeFogEnabled, setBiomeFogEnabled] = useState(true);

  // Fragment Normal Perturbation (AAA terrain quality)
  const [fragmentNormalStrength, setFragmentNormalStrength] = useState(0.4);
  const [fragmentNormalScale, setFragmentNormalScale] = useState(0.35);

  // Global Illumination (voxel light grid)
  const [giEnabled, setGiEnabled] = useState(true);
  const [giIntensity, setGiIntensity] = useState(1.0);

  // Terrain Color Grading (in-shader, not post-processing)
  const [terrainSaturation, setTerrainSaturation] = useState(1.1);

  // Sun Shadow Params
  const [sunShadowBias, setSunShadowBias] = useState(-0.0005);
  const [sunShadowNormalBias, setSunShadowNormalBias] = useState(0.02);
  const [sunShadowMapSize, setSunShadowMapSize] = useState(2048);
  const [sunShadowCamSize, setSunShadowCamSize] = useState(200);

  // Sun Orbit Params
  const [sunOrbitRadius, setSunOrbitRadius] = useState(300);
  // ~19 min of daylight, ~5 min of night (see DAY_FRACTION in celestial.ts).
  // Test mode holds the sun still at its hour unless time=live.
  const testHour = TEST && TEST.hour !== 'live' ? TEST.hour : null;
  const [sunOrbitSpeed, setSunOrbitSpeed] = useState(testHour != null ? 0 : SUN_ORBIT_SPEED);
  const [sunTimeOffset, setSunTimeOffset] = useState(testHour != null ? orbitOffsetForHour(testHour) : 0.0);

  const orbitConfig = useMemo(() => ({
    radius: sunOrbitRadius,
    speed: sunOrbitSpeed / 2.0,
    offset: sunTimeOffset
  }), [sunOrbitRadius, sunOrbitSpeed, sunTimeOffset]);

  const sunDirection = useMemo(() => new THREE.Vector3(), []);

  // Flags from URL
  const skipPost = useMemo(() => new URLSearchParams(window.location.search).has('noPP'), []);
  const debugMode = useMemo(() => new URLSearchParams(window.location.search).has('debug'), []);
  const itemPictures = useMemo(() => new URLSearchParams(window.location.search).get('debug') === 'items', []);
  const debugBeeMode = useMemo(() => new URLSearchParams(window.location.search).get('debug') === 'bee', []);
  const mapMode = useMemo(() => new URLSearchParams(window.location.search).get('mode') === 'map', []);
  const autoStart = useMemo(() => !!TEST || new URLSearchParams(window.location.search).has('autostart'), []);

  // Initial Logic & Fallback Spawning
  const findSpawnForBiome = useCallback((target: BiomeType): { x: number; z: number } | null => {
    const MAX_RADIUS = 4096;
    const STEP = 64;
    for (let r = 0; r <= MAX_RADIUS; r += STEP) {
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const x = 16 + Math.cos(a) * r;
        const z = 16 + Math.sin(a) * r;
        if (BiomeManager.getBiomeAt(x, z) === target) return { x, z };
      }
    }
    return null;
  }, []);

  useEffect(() => {
    if (!worldType) return;

    setNoise(worldType, worldSeed);

    // console.log(`[App] World initialized: type=${worldType}, seed=${worldSeed}`);

    const params = new URLSearchParams(window.location.search);
    const requestedBiome = params.get('vcSpawnBiome') as BiomeType | null;

    let targetX = 16, targetZ = 16;
    const testSpot = TEST ? resolveTestSpawn(TEST) : null;
    if (TEST) setTestSpawn(testSpot);
    if (testSpot) {
      targetX = testSpot.x; targetZ = testSpot.z;
    } else if (requestedBiome) {
      const hit = findSpawnForBiome(requestedBiome);
      if (hit) { targetX = hit.x; targetZ = hit.z; }
    }

    // Floating islands: start on top of solid ground, not over the void or
    // wedged between two islands (the column at the origin is often empty).
    if (worldType === WorldType.SKY_ISLANDS && !requestedBiome && !testSpot) {
      const solid = (x: number, z: number) => TerrainService.skyIslandTop(x, z) != null;
      search: for (let r = 0; r <= 160; r += 4) {
        for (let k = 0; k < Math.max(1, r * 1.5); k++) {
          const a = (k / Math.max(1, r * 1.5)) * Math.PI * 2;
          const x = 16 + Math.cos(a) * r, z = 16 + Math.sin(a) * r;
          // Some island around the spot too, so the first step isn't off an edge.
          if (solid(x, z) && solid(x + 3, z) && solid(x - 3, z) && solid(x, z + 3) && solid(x, z - 3)) {
            targetX = Math.round(x); targetZ = Math.round(z);
            break search;
          }
        }
      }
    }

    // Continue: back to where the player was.
    const saved = autoStart || requestedBiome ? null : loadPlace(worldType, worldSeed);
    // Between floating islands there is nothing to stand on.
    const place = saved && worldType === WorldType.SKY_ISLANDS && TerrainService.skyIslandTop(saved.x, saved.z) == null ? null : saved;
    // A place saved before the land changed is only a wish: it may be under water now.
    const kept = place?.gen === GEN_VERSION;
    spawnIsFree.current = !autoStart && !requestedBiome && !kept;
    setSpawnYaw(place?.yaw ?? null);
    if (place) { targetX = place.x; targetZ = place.z; }
    if (!kept && !testSpot && !requestedBiome && worldType !== WorldType.SKY_ISLANDS) {
      ({ x: targetX, z: targetZ } = dryGround(targetX, targetZ, (x, z) => TerrainService.getHeightAt(x, z)));
    }

    // Instant surface scan
    const surface = TerrainService.getHeightAt(targetX, targetZ);
    // The saved height counts in a cave or on a floor; not in mid-air, nor on ground that has changed since.
    const onFoot = place && kept && place.y < surface + 12;
    setSpawnPos([targetX, onFoot ? place.y + 0.15 : surface + 2.5, targetZ]);
    if (autoStart) setGameStarted(true);
  }, [worldType, worldSeed, findSpawnForBiome, autoStart]);

  const handleInitialLoad = useCallback(() => {
    if (spawnIsFree.current && spawnPos) {
      spawnIsFree.current = false;
      const cx = Math.floor(spawnPos[0] / CHUNK_SIZE_XZ), cz = Math.floor(spawnPos[2] / CHUNK_SIZE_XZ);
      const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => chunkDataManager.getChunk(`${cx + dx},${cz + dz}`)));
      // Between floating islands there is nothing to stand on: far below the water, so never chosen.
      const islands = worldType === WorldType.SKY_ISLANDS;
      // Not inside a wall of one's own hut either.
      const walls = Object.values(useLogStore.getState().logs).map((l): [number, number] => [l.position[0], l.position[2]]);
      const { x, z, yaw } = findStart(spawnPos[0], spawnPos[2], [...trunksOf(around), ...walls], (px, pz) =>
        islands ? TerrainService.skyIslandTop(px, pz) ?? -60 : TerrainService.getHeightAt(px, pz));
      setSpawnPos([x, TerrainService.getHeightAt(x, z) + 2.5, z]);
      setSpawnYaw(yaw);
    }
    setTerrainLoaded(true);
  }, [spawnPos, worldType]);

  // Browser checks: window.__vcSetTimeOffset(radians) shifts the sun/moon orbit (~2.4 = night).
  useEffect(() => {
    (window as unknown as { __vcSetTimeOffset?: (v: number) => void }).__vcSetTimeOffset = setSunTimeOffset;
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--vc-leva-scale', String(levaScale));
  }, [levaScale]);

  const handleUnlock = useCallback(() => {
    // We no longer quit the game on unlock. 
    // This allows the player to use the settings menu or just regain cursor control
    // without losing their progress in the world.
    // console.log('[App] Pointer unlocked');
  }, []);

  if (mapMode) return <Suspense fallback={null}><MapDebug /></Suspense>;
  if (itemPictures) return <Suspense fallback={null}><ItemPictures /></Suspense>;
  if (debugBeeMode) return <Suspense fallback={null}><BeeDebugScene /></Suspense>;

  return (
    <div className="w-full h-full relative bg-night">
      {debugMode && (
        <style>{`#leva__root { transform: scale(var(--vc-leva-scale, 1)); transform-origin: top right; }`}</style>
      )}
      <Leva
        hidden={!debugMode}
        theme={{ sizes: { rootWidth: `${levaWidth}px` }, fontSizes: { root: '14px' } }}
      />
      {debugMode && (
        <Suspense fallback={null}>
          <DebugControls
          setDebugShadowsEnabled={setDebugShadowsEnabled}
          setTriplanarDetail={setTriplanarDetail}
          setPostProcessingEnabled={setPostProcessingEnabled}
          setAoEnabled={setAoEnabled}
          setAoIntensity={setAoIntensity}
          setBloomEnabled={setBloomEnabled}
          setBloomIntensity={setBloomIntensity}
          setBloomThreshold={setBloomThreshold}
          setExposureSurface={setExposureSurface}
          setExposureCaveMax={setExposureCaveMax}
          setExposureUnderwater={setExposureUnderwater}
          setFogNear={setFogNear}
          setFogFar={setFogFar}
          setAtmosphereHaze={setAtmosphereHaze}
          setAtmosphereBrightness={setAtmosphereBrightness}
          setSunIntensityMul={setSunIntensityMul}
          setAmbientIntensityMul={setAmbientIntensityMul}
          setMoonIntensityMul={setMoonIntensityMul}
          setTerrainShaderFogEnabled={setTerrainShaderFogEnabled}
          setTerrainShaderFogStrength={setTerrainShaderFogStrength}
          setTerrainThreeFogEnabled={setTerrainThreeFogEnabled}
          setTerrainWetnessEnabled={setTerrainWetnessEnabled}
          setTerrainMossEnabled={setTerrainMossEnabled}
          setTerrainRoughnessMin={setTerrainRoughnessMin}
          setBedrockPlaneEnabled={setBedrockPlaneEnabled}
          setTerrainPolygonOffsetEnabled={setTerrainPolygonOffsetEnabled}
          setTerrainPolygonOffsetFactor={setTerrainPolygonOffsetFactor}
          setTerrainPolygonOffsetUnits={setTerrainPolygonOffsetUnits}
          setLevaScale={setLevaScale}
          setLevaWidth={setLevaWidth}
          setTerrainChunkTintEnabled={setTerrainChunkTintEnabled}
          setTerrainWireframeEnabled={setTerrainWireframeEnabled}
          setTerrainWeightsView={setTerrainWeightsView}
          setCaOffset={setCaOffset}
          setVignetteDarkness={setVignetteDarkness}
          setSunShadowBias={setSunShadowBias}
          setSunShadowNormalBias={setSunShadowNormalBias}
          setSunShadowMapSize={setSunShadowMapSize}
          setSunShadowCamSize={setSunShadowCamSize}
          setSunOrbitRadius={setSunOrbitRadius}
          setSunOrbitSpeed={setSunOrbitSpeed}
          setSunTimeOffset={setSunTimeOffset}
          values={{
            debugShadowsEnabled, triplanarDetail, postProcessingEnabled, aoEnabled, bloomEnabled, aoIntensity,
            bloomIntensity, bloomThreshold, exposureSurface, exposureCaveMax, exposureUnderwater,
            fogNear, fogFar, atmosphereHaze, atmosphereBrightness, sunIntensityMul, ambientIntensityMul, moonIntensityMul,
            terrainShaderFogEnabled, terrainShaderFogStrength,
            terrainThreeFogEnabled, terrainWetnessEnabled, terrainMossEnabled,
            terrainRoughnessMin, bedrockPlaneEnabled, terrainPolygonOffsetEnabled,
            terrainPolygonOffsetFactor, terrainPolygonOffsetUnits, levaScale, levaWidth,
            terrainChunkTintEnabled, terrainWireframeEnabled, terrainWeightsView,
            caOffset, vignetteDarkness, sunShadowBias, sunShadowNormalBias,
            sunShadowMapSize, sunShadowCamSize, sunOrbitRadius, sunOrbitSpeed, sunTimeOffset,
            heightFogEnabled, heightFogStrength, heightFogRange, heightFogOffset,
            giEnabled, giIntensity, terrainSaturation
          }}
          setHeightFogEnabled={setHeightFogEnabled}
          setHeightFogStrength={setHeightFogStrength}
          setHeightFogRange={setHeightFogRange}
          setHeightFogOffset={setHeightFogOffset}
          setBiomeFogEnabled={setBiomeFogEnabled}
          setFragmentNormalStrength={setFragmentNormalStrength}
          setFragmentNormalScale={setFragmentNormalScale}
          setGiEnabled={setGiEnabled}
          setGiIntensity={setGiIntensity}
          setTerrainSaturation={setTerrainSaturation}
          />
        </Suspense>
      )}

      {TEST ? null : !worldType ? (
        <WorldSelectionScreen onSelect={(type, seed) => {
          if (entering.current) return;
          entering.current = true;
          recordWorldEntered(type, seed);
          movedBy.current = settleOnPresentLand(type, seed);
          void openMouths(type, seed, tunnelAt).then(() => {
            entering.current = false;
            setWorldSeed(seed);
            setWorldType(type);
          });
        }} />
      ) : (
        !gameStarted && (
          <StartupScreen
            loaded={terrainLoaded && warm && picked}
            onEnter={() => setGameStarted(true)}
          />
        )
      )}

      <KeyboardControls map={keyboardMap}>
        <Canvas
          shadows={debugShadowsEnabled ? 'basic' : false}
          dpr={resolutionScale}
          gl={async (props) => await gpuEngine().createRenderer(props.canvas as HTMLCanvasElement) as unknown as THREE.WebGLRenderer}
          // near 0.05: the near plane's corners reach ~0.09 m at fov 75, inside
          // Player's 0.15 m camera wall margin (0.1 reached ~0.18 m and clipped walls).
          camera={{ fov: 75, near: 0.05, far: 3600 }}
          // Driven by FrameLimiter (60 fps cap: 120 Hz displays doubled the work).
          frameloop="never"
        >
          <FrameLimiter />
          {TEST && <TestFrameProbe />}
          {!TEST && !gameStarted && terrainLoaded && warm && !picked && <QualityPicker onPicked={onPicked} />}
          <AdaptiveResolution baseDpr={resolutionScale} enabled={dynamicResolution && gameStarted} />
          {gameStarted && <EnvironmentProbe />}
          {gameStarted && terrainLoaded && <AmbienceDirector />}
          {gameStarted && <WeatherDirector />}
          {/* Constant real point-light count: see PointLightPool (no shader recompiles). */}
          <PointLightPool />
          {gameStarted && <KeeperLight />}
          <DebugHandles />
          <SpatialAudioListener />
          <PerformanceMonitor visible={debugMode} />

          {worldType && <SkyKeeper key={`${worldSeed}:${worldType}`} type={worldType} seed={worldSeed} playing={gameStarted} speed={orbitConfig.speed} />}
          <AtmosphereManager
            sunDirection={sunDirection}
            sunIntensityMul={sunIntensityMul}
            ambientIntensityMul={ambientIntensityMul}
            moonIntensityMul={moonIntensityMul}
            hazeAmount={atmosphereHaze}
            orbitConfig={orbitConfig}
          />

          <Suspense fallback={null}>
            <Physics gravity={[0, -20, 0]}>
              <StaticBuilder />
              {gameStarted && spawnPos && collidersReady && <><Player position={spawnPos} yaw={spawnYaw} /><SitDirector /><SleepDirector speed={orbitConfig.speed} />{worldType && <SpyglassDirector worldType={worldType} />}{worldType && <BodyDirector seed={worldSeed} worldType={worldType} />}</>}
              {gameStarted && spawnPos && collidersReady && worldType && <><RopeLayer seed={worldSeed} worldType={worldType} /><LadderLayer seed={worldSeed} worldType={worldType} /><RaftLayer seed={worldSeed} worldType={worldType} /><KilnLayer seed={worldSeed} worldType={worldType} /><HearthLayer seed={worldSeed} worldType={worldType} /></>}
              {!gameStarted && <CinematicCamera spawnPos={spawnPos} />}
              <AmbientLife enabled={gameStarted} />
              {gameStarted && terrainLoaded && worldType && <WildlifeManager enabled seed={worldSeed} worldType={worldType} />}
              {gameStarted && terrainLoaded && worldType && <><CaveLife seed={worldSeed} worldType={worldType} /><Frogs worldType={worldType} /><Demoiselles worldType={worldType} /><Geodes seed={worldSeed} worldType={worldType} /></>}
              {gameStarted && terrainLoaded && worldType && <FieldNotes seed={worldSeed} worldType={worldType} />}
              {gameStarted && (
                <Suspense fallback={null}>
                  <BeeManager enabled />
                </Suspense>
              )}
              {worldType && <SceneWarmup playing={gameStarted && terrainLoaded} onWarm={() => setWarm(true)} />}
              {worldType && (
                <VoxelTerrain
                  sunDirection={sunDirection}
                  triplanarDetail={triplanarDetail}
                  terrainShaderFogEnabled={terrainShaderFogEnabled}
                  terrainShaderFogStrength={terrainShaderFogStrength}
                  terrainThreeFogEnabled={terrainThreeFogEnabled}
                  terrainWetnessEnabled={terrainWetnessEnabled}
                  terrainMossEnabled={terrainMossEnabled}
                  terrainRoughnessMin={terrainRoughnessMin}
                  terrainPolygonOffsetEnabled={terrainPolygonOffsetEnabled}
                  terrainPolygonOffsetFactor={terrainPolygonOffsetFactor}
                  terrainPolygonOffsetUnits={terrainPolygonOffsetUnits}
                  terrainChunkTintEnabled={terrainChunkTintEnabled}
                  terrainWireframeEnabled={terrainWireframeEnabled}
                  terrainWeightsView={terrainWeightsView}
                  fogNear={fogNear}
                  fogFar={fogFar * viewDistance}
                  heightFogEnabled={heightFogEnabled}
                  heightFogStrength={heightFogStrength}
                  heightFogRange={heightFogRange}
                  heightFogOffset={heightFogOffset}
                  biomeFogEnabled={biomeFogEnabled}
                  fragmentNormalStrength={fragmentNormalStrength}
                  fragmentNormalScale={fragmentNormalScale}
                  giEnabled={giEnabled}
                  giIntensity={giIntensity}
                  terrainSaturation={terrainSaturation}
                  initialSpawnPos={spawnPos}
                  onInitialLoad={handleInitialLoad}
                  worldType={worldType}
                  seed={worldSeed}
                />
              )}
              <FloraPlacer />
              {bedrockPlaneEnabled && <BedrockPlane />}
              <PhysicsItemRenderer />
              <LiveFire />
              <FireFeeding />
              {gameStarted && <RainFX />}
              {gameStarted && <SnowFX />}
              {gameStarted && <Motes />}
              {gameStarted && <DriftingSeeds />}
              {gameStarted && <DousingDirector />}
              {gameStarted && worldType && <><ForageLying seed={worldSeed} worldType={worldType} /><FishingLine /></>}
              {/* From the moment the world is entered: what it finds then was there before. */}
              {gameStarted && <MadeThings />}
              {gameStarted && <Visitor />}
              <InteractionHandler />
            </Physics>
            <FirstPersonTools />
          </Suspense>

          <GrovePicture
            aoEnabled={aoEnabled}
            aoIntensity={aoIntensity}
            bloomEnabled={bloomEnabled}
            bloomThreshold={bloomThreshold}
            bloomIntensity={bloomIntensity}
            exposureSurface={exposureSurface}
            exposureCaveMax={exposureCaveMax}
            exposureUnderwater={exposureUnderwater}
            caOffset={caOffset}
            vignetteDarkness={vignetteDarkness}
            sunDirection={sunDirection}
            godRays={godRaysEnabled}
            skipPost={skipPost || !postProcessingEnabled}
          />

          {gameStarted && inputMode === 'mouse' && !isCraftingOpen && !isCarpentryOpen && !isSketchbookOpen && <PointerLockControls pointerSpeed={throughGlass ? 1 / GLASS.power : 1} onUnlock={handleUnlock} />}
          {gameStarted && inputMode === 'touch' && <TouchCameraControls />}

          <SparkSystem />
          <ImpactFX />
          <BubbleSystem />
          <Spray />
        </Canvas>

        {gameStarted && (
          <>
            <GroveDirector seed={worldSeed} sunDirection={sunDirection} />
            <GlassRim />
            <InventoryInput enabled={gameStarted} />
            <UI onLeave={handleRestartWorld} />
          </>
        )}
      </KeyboardControls>

      {gameStarted && <CraftingInterface />}
      {gameStarted && <CarpentryInterface />}
      {gameStarted && <Sketchbook />}
      {gameStarted && <EyeLids />}
      {gameStarted && <CommandLine />}
      {gameStarted && <BookOfTheGrove />}
      {gameStarted && <FieldJournal />}
      {gameStarted && worldType && <DrawnMap seed={worldSeed} worldType={worldType} />}

      {gameStarted && <TouchControls />}
      <SettingsMenu onRestartWorld={worldType ? handleRestartWorld : undefined} />
      {TEST && (
        <TestHarness
          test={TEST}
          spawn={testSpawn}
          gameStarted={gameStarted}
          terrainLoaded={terrainLoaded}
          setSunTimeOffset={setSunTimeOffset}
          setSunOrbitSpeed={setSunOrbitSpeed}
          liveOrbitSpeed={SUN_ORBIT_SPEED}
        />
      )}
    </div>
  );
};

export default App;
