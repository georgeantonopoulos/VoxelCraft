# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Start dev server (port 3000)
npm run build        # Production build
npm run test:unit    # Run Vitest tests
npm run preview      # Preview production build
npm run scene -- <scenario>   # Load a test scene in headless Chrome: screenshots, state, errors
npm run scene -- all          # Every scenario + contact sheet (visual smoke check)
```

## Seeing the game: always use test mode

The game has a test harness built for Claude (`src/testing/`, full reference in
`src/testing/README.md`). **Use it yourself for every change that shows up at
runtime** (visuals, shaders, gameplay, UI, physics, audio wiring). Do not ask
George to launch the game, click through menus or send screenshots to check your
work, and do not report visual work as done on unit tests alone.

- `npm run scene -- <scenario> [--time 21 --weather rain --at x,z --yaw 90 --give saw] [--do "<js with t = __vcTest>" --key KeyW:800 --click right --shot name]`
  boots straight into a fixed-seed world (no menus), waits until the scene is
  truly ready (~7 s), runs the steps, and writes PNGs + `report.json` + `console.log`
  to `output/scenes/`. Then Read the PNGs and look at them.
- Scenarios: meadow, making, heart, forest, shore, pebbles, river, brook, afloat, hollow, cave, night, rain, kiln, carpentry, workbench, hut, sky, desert
  (`--list`). Add a scenario to `src/testing/scenarios.ts` when a feature needs a
  setup none of them gives, instead of repeating steps.
- Before a release: `node scripts/release-checks.mjs --out <dir>` builds and plays every check on the built game, several at once; one that fails beside others is played again alone before it counts, and `--again` repeats only what failed on this build. A new check script gets a line in its table.
- Before calling a runtime change finished, run `npm run scene -- all` as well
  (80 s): it fails on any console error and writes `sheet.png`, one shot per scenario.
- Compare before and after on the same scene and seed (e.g. `git stash`, run it,
  `git stash pop`, run it again) when judging a visual change.
- In a live browser (Chrome/Playwright MCP): `http://localhost:3000/?test=<scenario>&time=..`,
  then `await __vcTest.ready()`.
- Improve the harness when it gets in the way: it is a dev tool for Claude, kept
  as carefully as game code.

## General Instructions

- **Exploration**: Read the code you are changing and its callers before proposing changes.
- **Incremental Development**: Break complex tasks into small, logical steps. Verify each step by running tests or builds.
- **Verification**: Always run `npm run test:unit` and `npm run build` after modifications. If changes affect anything visible or interactive, check it yourself with `npm run scene` (see "Seeing the game" above).
- **Clarification**: If an instruction is ambiguous or contradicts the existing architecture, stop and ask for clarification rather than making assumptions.
- **Code Standards**: Adhere to the "Senior Software Architect" persona. Use strict TypeScript (avoid `any`), maintain existing documentation, and follow the project's established modular patterns.
- **Safety**: Do not modify `.env` files or core infrastructure configs unless explicitly directed.



## Architecture Overview

VoxelCraft is a voxel terrain engine using React Three Fiber, Three.js, and Rapier physics. Heavy computation runs in web workers to maintain 60 FPS.

### Terrain Pipeline

```
Player moves → Calculate visible chunks (RENDER_DISTANCE=3)
    → ChunkDataManager checks memory cache (LRU, maxSize=150)
    → If miss: Check IndexedDB for player modifications (WorldDB)
    → If miss: Worker generates chunk via 3D Simplex noise
    → Apply persisted modifications if they exist
    → Generate voxel light grid (8×32×8 cells, sky + point lights)
    → Surface Nets meshing produces smooth geometry with baked GI
    → Trimesh colliders created (throttled via colliderEnableQueue)
    → ChunkMesh mounted with TriplanarMaterial
    → Player modifications tracked as dirty in ChunkDataManager
    → Dirty chunks persisted to IndexedDB (debounced 2s)
```

### Key Directories

- `src/core/` - Shared engine: materials, shaders, worker pools, math utilities, lighting
  - `items/ItemGeometry.ts` - Single source of truth for all item visuals, geometry, colors
- `src/features/terrain/` - Chunk generation, meshing, streaming
  - `components/VoxelTerrain.tsx` - Chunk streaming and rendering orchestration
  - `hooks/useTerrainInteraction.ts` - Dig, build, chop, smash interaction logic
  - `logic/mesher.ts`, `raycastUtils.ts` - Meshing and raycast utilities
- `src/features/flora/` - Trees, vegetation, particle systems
- `src/features/player/` - Movement, input, camera
- `src/features/interaction/` - Tools, digging, building, inventory
- `src/features/environment/` - Atmosphere, post-processing, lighting
- `src/state/` - Zustand stores (Settings, Inventory, World, Entity tracking)
- `src/tests/` - Vitest unit tests (mesher, terrain, stores)

### Worker Architecture

Workers handle expensive operations via `WorkerPool` (src/core/workers/WorkerPool.ts):
- `terrain.worker.ts` - Chunk generation, light grid, meshing
- `simulation.worker.ts` - Flora updates
- `fractal.worker.ts` - Tree geometry generation

Message format: `{ type: string, payload: {...} }`. Use transferables for Float32Arrays.

### Lighting System

**Voxel-based Global Illumination** (src/core/lighting/lightPropagation.ts):
- Low-res 3D light grid (8×32×8 cells, LIGHT_CELL_SIZE=4 voxels per cell)
- Sky light traces down from above, attenuates through solid voxels
- Point lights (torches, Lumina) seed grid with colored light
- 6-iteration flood-fill propagation spreads light through space
- Per-vertex light colors baked into mesh (aLightColor attribute)
- Zero runtime cost - light is fully baked during meshing

Columns open to the void at the chunk bottom (Sky Archipelago) also get haze light from below (`HAZE_FROM_BELOW` 0.55), so island undersides aren't cave-black; grounded worlds are unchanged. In the Sky Archipelago a roof with open sides counts as shade, not a cave (`estimateSkyVisibility`), `getHeightAt` returns the real island top (`skyIslandTop`), and spawn searches for solid island.

Ambient light reduced to minimal levels (surface: 0.08, cave: 0.04). GI provides all indirect lighting.

### Audio System

**AudioManager** (src/core/audio/AudioManager.ts) - Centralized audio playback system:
- **Singleton pattern**: One global instance initialized on app mount
- **Pool-based**: Each sound has multiple HTMLAudioElement instances for overlapping playback
- **Event-driven**: Listens to `vc-audio-*` custom events (play, stop, ambient-enter, ambient-exit)
- **Category-based volume**: SFX_IMPACT, SFX_DIG, SFX_CHOP, SFX_INTERACT, AMBIENT, UI, MUSIC

**Procedural ambience** (src/core/audio/ambience/ProceduralAmbience.ts), owned by AudioManager as `audioManager.ambience`:
- Leaf rustle is positional: up to 4 HRTF emitters attach to the nearest real trees (`chunk.treePositions`, crown height, per-type strength, cacti silent), each gusting on its own, over a faint bed scaled by nearby tree density. AmbienceDirector moves the Web Audio listener to the camera every frame (`setListener`) and re-picks trees every 0.5 s (`setLeafSources`). Stats: `__audioManager.ambience.getStats().leafEmitters`.
- Web Audio synthesis, no samples: wind (rumble + whistle, gusts), leaf rustle, river/sea water, bird species phrases (day, dawn chorus), crickets and owls (night), cicadas (heat), cave drone + drips through a generated reverb, underwater low-pass.
- Starts on the first pointerdown/keydown (autoplay policy). Driven by `AmbienceDirector` (features/environment/components) every 0.5 s from biome, climate, water proximity (getHeightAt rings), exposure, sun height, EnvironmentStore.
- Audition: `__audioManager.ambience.debugLockScene({...})`, `debugCapture(seconds)` (PCM for WAV export); `getStats()`.
- Woodwork: `vc-audio-woodwork` { kind: saw|sawDone|split|splitDone } → `ambience.woodwork()` (rasping push/pull saw strokes, a trunk creaking apart, the crack of a log splitting). Peaks ~0.15-0.33 vs a footstep's ~0.1 (measured with debugCapture).
- Footsteps: Player dispatches `vc-audio-footstep` { surface: grass|dirt|sand|stone|snow, loudness } once per stride (1.9 m, 1.1 m crouched) from the material under the feet; `ambience.footstep()` synthesises a filtered noise burst (+ low thump / grains per surface) through the underwater muffle.
- Water body sounds (`ambience/WaterSounds.ts`, event `vc-audio-water` { kind, depth, loudness } → `ambience.bodyInWater`): each is a surface slap, a low gloop, rising-pitch sine bubbles (small = high) and a limb's drag. Player sends `wade` per stride in water shallower than ~1.15 m at the feet (depth 0 ankle .. 1 waist: deeper is heavier and draggier), `stroke` every ~1 s while swimming and moving (alternating sides), `tread` when floating still, `under` when the eye is underwater, `plunge` (depth = strength) on falling in. Peaks (debugCapture): wade 0.07-0.12, stroke ~0.1, hard plunge ~0.32 vs a grass footstep ~0.12.
- Music (`ambience/GroveMusic.ts`): sparse generative score, mostly silence. Glass-bell phrases every 15-45 s (D major pentatonic by day, minor + flat six at night/underground), a slow pad at dawn/dusk/caves, long dark reverb. Motifs via `window.dispatchEvent(new CustomEvent('vc-music-cue', { detail: { kind } }))` (quest-start/-complete, rank-up, discovery from HUD toasts; hollow-restored from GroveDirector). Own volume (Settings → Music); `debugCapture` includes it.

**Sound Registry** (src/core/audio/soundRegistry.ts):
- Single source of truth for all sound definitions
- Each sound: id, URL, category, baseVolume, pitchVariation, poolSize
- Helpers: `getRandomDigSound()`, `isSoundRegistered()`

**Usage pattern**:
```typescript
// Dispatch event from anywhere in the codebase
window.dispatchEvent(new CustomEvent('vc-audio-play', {
  detail: { soundId: 'rock_hit', options: { pitch: 1.2, volume: 0.8 } }
}));
```

**Integration points**:
- `App.tsx`: `audioManager.initialize(SOUND_REGISTRY)` on mount
- `useTerrainInteraction.ts`: Dig/build/chop sounds
- `PhysicsItem.tsx`: Stone impact sounds

### State Management

11 Zustand stores handle different concerns:
- `SettingsStore` - Graphics quality, input mode
- `InventoryStore` - Player inventory (9 slots)
- `WorldStore` - Active entities (flora, torches, items)
- `EntityHistoryStore` - Health/damage tracking
- `ChunkCache` / `WorldDB` - IndexedDB persistence

**ChunkDataManager** (src/core/terrain/ChunkDataManager.ts):
- Single source of truth for all chunk data
- LRU cache (maxSize=150) with dirty chunk protection
- Event system (chunk-ready, chunk-updated, chunk-remove, chunk-dirty)
- Dirty tracking for player-modified chunks (digging, flora pickup, tree removal)
- Debounced persistence to WorldDB (2s delay)

### Material System

TriplanarMaterial uses custom shaders with:
- Sharp triplanar blending (power 8) across 16 materials
- Material weight channels (matWeightsA-D, 4 materials each)
- Per-vertex GI light (aLightColor attribute) from voxel light grid
- Shared uniforms updated once per frame in VoxelTerrain.tsx

### Item System

**ItemGeometry.ts** (src/core/items/ItemGeometry.ts) is the single source of truth for all item visuals:
- Unified color palette matching terrain materials for world coherence
- Geometry factories: createStickGeometry(), createStoneGeometry(), createShardGeometry(), createLargeRockGeometry(), createLashingGeometry()
- Material variant system (obsidian, basalt, sandstone, clay stones; flint, volcanic shards)
- Geometry caching for performance (geometries created once and reused)
- Used by: UniversalTool (held/crafting), GroundItemsLayer (terrain clutter), PhysicsItem (thrown)

Stones are procedural (`buildRockGeometry`: welded icosphere, fBm displacement, a few fracture-plane cuts, flattened underside; several shape variants, plus per-instance proportions in ROCK_SHADER). Shards are knapped flakes (`createShardGeometry`: thick central ridge, thin edges, flat facet scars; tip +Y, blade in XY for the crafting slots). Ground sticks use `createGroundStickGeometry` (tapered, bent, with a broken side twig); held sticks stay straight for attachments. Stone and flint are dielectrics: metalness 0 (metal reflected an empty environment and rendered black). In the item shaders the non-instanced branch must write `csm_Position` with the same transform as `csm_Normal`. Lashing geometry uses helix curves for realistic tool bindings. Hotbar pictures: see UI Design Language. Lumina flora (world LuminaLayer, placed/thrown LuminaFlora, held FloraMesh) is one plant shape from `createLuminaPlantGeometry` (dark arching stems, drooping glowing pods, base leaves), glow colour #62e6d8; never plain glowing spheres.

**A new carried item**: its count is a name in `COUNT_KEYS` and an entry in `ITEM_REGISTRY` (`ItemRegistry.ts`); the store, the save and the hotbar's numbers follow by themselves. It still needs its own mesh in `UniversalTool` (alone, and in `BoundItem` if it can be tied to a stick), a place in `computeSlots`, a body in `PhysicsItem`, a weight in `AGAINST_WATER` and `weightOf`, a picture (`item-pictures.mjs`) and a line in `SceneWarmup`.

### Item Shader System

**GroundItemShaders.ts** (src/core/graphics/GroundItemShaders.ts) is the single source of truth for all item shaders:

| Shader | Purpose | Key Effects |
|--------|---------|-------------|
| `STICK_SHADER` | Wood/bark materials | Wood grain, bark ridges, knots, weathering, micro fibers |
| `ROCK_SHADER` | Stone materials | Mineral crystals, mica shimmer, veins, iron staining, moss |
| `SHARD_SHADER` | Obsidian/flint shards | Conchoidal fractures, iridescence, flow banding, edge highlights |
| `FLORA_SHADER` | Bioluminescent flora | Cell structure, pulsing veins, subsurface scattering, breathing animation |

Each shader has both `vertex` and `fragment` properties. **When modifying item visuals, update the shader in GroundItemShaders.ts** - all consumers will inherit the change.

**Consumers of GroundItemShaders** (update ALL when changing shaders):
- `UniversalTool.tsx` - Held items, crafting preview (StickMesh, StoneMesh, ShardMesh, FloraMesh, Torch)
- `GroundItemsLayer.tsx` - Terrain clutter (instanced rendering with `uInstancing: true`)
- `PhysicsItem.tsx` - Thrown items (uses UniversalTool internally)
- `LuminaFlora.tsx` - World flora (has its own pooled material, may need sync with FLORA_SHADER)

**Uniform requirements by shader**:
- All shaders: `uSeed`, `uNoiseTexture`, `uColor`
- STICK: `uInstancing`, `uHeight`
- ROCK/SHARD: `uInstancing`, `uDisplacementStrength`
- FLORA: `uTime` (animated)
- Instanced rendering adds: `aInstancePos`, `aInstanceNormal`, `aSeed` attributes

### Grove Progression (Keeper's Path)

Gameplay layer that gives the world a goal: restore dormant Root Hollows.
- `src/features/grove/questLine.ts` - **Pure** rules: quest chain (+ endless "Renewal" tiers), ranks, essence, `computeVitality`, `strideMultiplier`. Unit tested in `src/tests/grove.test.ts`.
- `src/features/grove/gifts.ts` - What each woken hollow gives, in order: one entry in `GIFTS`, its numbers in `GIFT`, asked for with `gifted('<id>')` (GroveStore). Counted from the hollows awake, never saved, so older worlds have them too; `gifts.test.ts` fails when a gift does nothing. Told by a toast and on its verse's page in the book.
- `src/state/GroveStore.ts` - Progression state, persisted to localStorage per world seed (`vc-grove-v1-<seed>`). Debug: `window.__groveStore.getState()`.
- `src/features/grove/groveEvents.ts` - `vc-grove-event` bus (`hollow-awakened`, `hollow-restored`, `tree-felled`, `torch-placed`). Emit from gameplay code; never import GroveStore into terrain/flora logic.
- `src/features/grove/GroveDirector.tsx` - Headless: inventory deltas → stats, biome discovery, nights endured, Lumina Sense compass (loaded-chunk hollows, else long-range Sacred Grove centre scan). Slow timers only.
- `src/ui/GroveHUD.tsx` - Quest tracker, rank/essence/vitality, compass strip, toasts, H-toggle controls.
- RootHollow reads `restoredHollows` on mount, so restored hollows stay grown across chunk reloads.

### UI Design Language (2026-09)

Direction: calm, immersive, slightly eerie; nothing on screen that isn't needed right now.
- Tokens and components live in `src/index.css` (`@theme` colours night/bark/moss/lichen/parchment/lumina/ember/spore; `grove-panel`, `grove-button`, `grove-button-quiet`, `grove-choice`, `grove-key`, `grove-eyebrow`, `grove-text-shadow`). Fonts: Alegreya (display) + Alegreya Sans (body), loaded in `index.html`. No slate/emerald Tailwind defaults, no emoji icons, no dark boxes behind floating text (text shadow only).
- **Menus are things from the forest** (`src/ui/grove/Carved.tsx`, `src/ui/menus.css`): `Sign` (a carved board to press; knocks like wood), `Paper` (worn paper; inside it the text colours turn to ink by themselves; `plain` = no fern), `Place` (a full-window scene, `forest` or `stump`, that leans with the pointer and has live light). Every menu size derives from `--menu`. The pictures in `src/assets/ui/` are cut from the reference pictures by `scripts/hyperreal/cut_ui.py`; words are always live text. No caps labels, no middle dots, no boxes.
- Flow: title (`WorldSelectionScreen`: Continue / New land / Your lands / Settings) -> lands on the stump -> `StartupScreen` over the flyover -> one click on "Step in" starts the game and takes the mouse (`PauseVeil`). Esc shows the pause plank, with the settings on paper beside it. Test mode skips all of these: `node scripts/check-menus.mjs <out dir> [WxH]` walks and photographs them; do it on the built game too (`npx vite preview`), where a picture named by a wrong relative path goes missing.
- Shared ornaments: `src/ui/grove/GroveOrnaments.tsx` (VineRule, FireflyField).
- **Hotbar pictures** (`src/ui/grove/ItemPicture.tsx`, `src/assets/items/`) are photographs of the game's own items: after changing how an item looks run `node scripts/hyperreal/item-pictures.mjs` (dev server up; page `?debug=items&item=<name>`, poses in `src/testing/ItemPictures.tsx`).
- **Where play begins**: a new land starts on open, level ground facing the widest view (`features/player/startSpot.ts`, once the trees around are loaded); Continue returns to the last place (`state/placePersistence.ts`, `vc-place-v1-<seed>:<type>`). Test mode and `?autostart` use the fixed spot.
- **Credits** (`src/ui/credits.ts`, shown by `ui/grove/Credits.tsx` from the title and Settings): name every scan, animal, typeface and library there; `credits.test.ts` fails otherwise. After changing dependencies run `node scripts/licences.mjs` (writes `public/licences.txt`). Never add a sound or model whose licence is unknown or closed.
- Quiet HUD: `HudPresenceStore` + `HudPresenceDirector`. Quest tracker, vitality, controls fade out after calm spells; compass rests at 50%, hotbar at 28%. The hotbar is a rack of lashed branches (`grove-rack`, `grove-slot`); at rest the wood fades out and only the items stay, faintly. Woken by progress, pickups, item switches, Tab (hold), pause. Touch mode holds it awake.
- No hand or arm geometry on held items (George: it looked bad and is hard to get right); items float in view as before.
- Hotbar wheel: `wheelStepper.ts` treats clicks and flows apart (tests `wheelStepper.test.ts`, played with `node scripts/check-wheel.mjs <address>`). A mouse wheel's click is one step whatever it scrolls (4 px on a Mac, 100-120 on Windows). A trackpad flick is one step at its start, its glide none; fingers that keep moving go on stepping. Speed is taken over 48 ms, never per event: browsers melt events together. Sideways swipes count.
- Controls list opens by itself only on the first ever play (`vc-controls-seen-v1`), then waits behind H. Quest hints speak the player's input: `QuestDef.touchHint` (button names) in touch mode, `hint` (keys) otherwise, in the tracker and quest-start toasts.
- Touch controls (`TouchControls.tsx`, `grove-touch` hollows): buttons are named for what they do now (Gather/Set down, Use/Place, Dig/Chop/Saw/Strike/Turn from the held tool or carried log), plus Craft when a stick or tool is selected (`openCraftingForSelected`, shared with key C). At the bench, tapping a hotbar item picks it up (`draggedItem`) and tapping a glowing point attaches it; touch has no HTML drag and drop.
- Title screen lists saved worlds (`src/state/savedWorlds.ts`, localStorage `vc-worlds-v1`): Continue for the most recent, the others below, each named from its seed (`worldNameFor`). Each world keeps its own inventory (`src/state/inventoryPersistence.ts`, `vc-inventory-v1-<seed>:<type>`, bound in App on entry); returning to the title also clears dropped/thrown items. Campfires, placed torches, planted flora and dropped items persist per world (`src/state/worldObjectsPersistence.ts`, `vc-objects-v1-<seed>:<type>`): restored once `gameStarted` (colliders solid), saved at live physics positions (`physicsItemBodies`) on change, every 8 s, on unload, and flushed before the stores are reset when leaving a world. Letting a world go erases its IndexedDB rows (`<seed>:<type>:` prefix) and its per-seed Grove progress and builds unless another listed world shares the seed.
- Surface stones are placed as composed groups (tide-line stones, a boulder with stones at its foot), not an even scatter.
- Sun path is tilted (`ORBIT_TILT` in celestial.ts, noon ~56°) and the sky fill is ~1/6 of the sun, so light always has a direction. Fog: clear to ~30 m, soft distance (exp2 density 2.2/range).
- Night: shade is lit by the night sky times `NIGHT_SHADE` (AtmosphereManager; the sky itself is not brightened), and `grade.ts` takes colour out of what is dark at night. Look at `forest` at 1:00, the darkest place, after any change of light. Caves must be dark without a flame (the player found them too bright): the glow round the player is faint (`CAVE_GLOW`) and eyes open less there (`uCave` in `grade.ts`); it takes both, because the eye makes up for less light.
- Haze budget: bloom threshold 0.95 (only sun/Lumina/fire bloom; 0.4 bloomed the whole sky into a veil), sun shafts sample only sky near the sun, small sun disc without starburst, soft cloud layer in the sky dome.
- Underground: fog colour blends to near-black; terrain fog is scaled by baked GI so cave mouths read dark from outside. Keeper's glow (`uPlayerGlow` emissive in TriplanarShader + pooled `KeeperLight` for objects) lights a few metres around the player in caves and faintly at deep night.
- Wet ground roughness bottoms out at ~0.45 and caustics fade in with depth (ground just under sea level is usually dry). Water sheet drops interior pools shallower than 0.5 m (`dropShallowPools`).
- Dormant Root Hollow stump is procedural (`src/features/flora/trees/hollowStump.ts`, instanced by StumpLayer): broken hollow oak shell whose base swells into five buttress roots, one skin, still widening as they go under (no visible root tips), trees' bark shader via `getHollowBarkMaterial` (less moss, coarser vertical furrows: `uMoss`, `uBarkScale`). (The old stock stump model was deleted.)
- Dormant Root Hollows sit in drained DIRT over stone (no blade grass: `generateMaterialMaskTexture` skips grove columns). Wildlife is rare by design (one small flock, a lone deer or pair).

### Renderer and Picture

- **WebGPU for everyone** (`src/core/gpu/engine.ts`, loaded by `gpu.ts` before anything draws); three's WebGL 2 path takes over by itself where WebGPU is missing. Try it with `?gpu=webgl` or `npm run scene -- <scenario> --webgl`. Any extra canvas needs `gl={async (props) => gpuEngine().createRenderer(...)}` (see `ItemStage.tsx`): the default WebGLRenderer cannot draw our materials.
- **One set of shaders**: the game's GLSL text, turned into TSL at load by `core/gpu/glsl.ts`. Lit materials come from `litMaterial` (`core/render/materials.ts`, `core/gpu/litMaterial.ts`) and keep the `csm_*` names (`csm_Position`, `csm_Normal`, `csm_DiffuseColor`, `csm_Roughness`, `csm_AO`...). No backticks inside shader text, comments included.
- **The picture** (`GrovePicture.tsx`, `core/render/picture.ts`, `pictureShaders.ts`): scene with motion map -> openness (half size) -> light x openness + sun shafts -> built up over time (also the anti-aliasing) -> glow -> exposure, tone, grade (`effects/grade.ts`), sharpening. Grade uniforms are written in `useFrame`, never via props. Anything that moves by itself must write `csm_PositionLast`, or it leaves ghosts.
- Limits: 8 vertex buffers per mesh (`packAttributes.ts`), 16 fragment inputs, no sized points (use `sprites.ts`).
- On the WebGL 2 path `localVars.ts` moves three's global working variables into `main()`: on Macs they sat in slow memory and doubled the frame time.
- Rendering is capped at 60 fps (`FrameLimiter`, Canvas `frameloop="never"` driven from rAF): 120 Hz ProMotion MacBooks rendered 120 fps and ran hot. While paused (mouse free in mouse mode, or Settings open) it idles at 20 fps, so FPS benchmarks in an automated browser without pointer lock read 20. `advance()` takes seconds on the scene clock (milliseconds ran the world 1000x fast). Defaults are the Medium preset.
- `AdaptiveResolution.tsx` (rules in `environment/logic/sharpness.ts`, tests `sharpness.test.ts`; never measured while `isIdling()`: the 20 fps of a pause once blurred the picture for a minute): dynamic DPR (50/58 FPS, min 0.55x of the chosen resolution). Climbs back within seconds of a stall; a size that was too slow twice is retried only after ~15 s. Debug: `window.__vcDynamicResolution`.
- Presets are one table (`PRESETS` in `SettingsStore.ts`: shadows, ao, bloom, godRays, grassDensity, viewDistance); a new meaning needs a settings version bump. Debug: `window.__settings`.

### Engineering Guard Rails (added 2026-09)

- **Alike things are drawn as one crowd** (`core/render/crowd.ts`, `troops.ts`; tests `crowd.test.ts`): every hand-over to the graphics chip costs about 10 microseconds of processor, and 1500 of them (each chunk its own three stones and two oaks) took 16 ms a frame, more than all pixels. Chunks `crowds.join(key, kind, troop)` their trees, tree cards, stones, sticks, boulders and Lumina plants in world places; `crowds.gather` puts those in sight at the front of one buffer per shape, before the picture (`picture.ts`) and before each shadow map (`sunShadow.ts`; its meshes are on `SHADOW_LAYER`). Anything new that stands about in every chunk joins a crowd, never an `instancedMesh` per chunk. Far land is joined 4x4 tiles to a piece, the far sea is one mesh. Look at `drawn.calls` and `cpu` in `t.cost()` after adding something. Debug: `__crowds.stats()`.
- **Fewer pixels only where that helps** (`logic/sharpness.ts`): after two steps down, or a while at one smaller size, the larger size is drawn for one measurement and the quicker of the two is kept. Compare neighbouring measurements only, never with one from before: a place that gets heavier meanwhile misled an earlier version. `node scripts/check-taking.mjs <out> <url>` fells and gathers with real clicks and asks the crowds.
- **Golden terrain test** (`src/tests/terrainGolden.test.ts`): fingerprints voxel signs, materials, placements and meshes. Performance refactors must keep it green. Intentional generator changes: bump `GEN_VERSION` (src/constants.ts) and re-record with `UPDATE_GOLDEN=1 npx vitest run src/tests/terrainGolden.test.ts`.
- **Generation invariants** (`src/tests/generationInvariants.test.ts`): no NaN placements, sticks near trees, flora owned by one chunk, cave rocks exist, world types behave.
- **Benchmark**: `npm run bench` (src/bench/terrainPipeline.bench.ts) - per-chunk generate/light/mesh timings. Not part of test:unit.
- **World-scoped persistence**: IndexedDB chunk ids are `<seed>:<worldType>:g<GEN_VERSION>|cx,cz` (`src/state/worldKey.ts`). Main thread sets it in VoxelTerrain, workers on CONFIGURE.
- **ChunkDataManager.addChunk returns the canonical chunk** (merged for dirty chunks). Render/register that, never raw worker output. Merges keep only PLAYER_OWNED_FIELDS from the existing chunk.
- **Point lights**: use `<PooledPointLight>` (src/core/graphics/PointLightPool.tsx) for world lights, never raw `<pointLight>` in the main scene; the pool keeps the real light count constant so lit shaders never recompile. Separate canvases (thumbnails, crafting) may use `<pointLight>`.
- **The player's body** (`features/player/`): `walker.ts` holds the rules of moving (pure; tests `walker.test.ts`), stepped once per *drawn* frame with that frame's own time (driven from the physics steps it stuttered); `mover.ts` sweeps the body through the physics (slides, steps up, comes down with the ground). In solid ground for longer than `BURIED_GRACE` it is let out by `climbOut`, from the last clear place. `lastStood` (`PlayerState.ts`) is where the feet last had firm ground, and counts the frames on it.
- **The eye** (`Player.tsx`, `Eye` in `walker.ts`): `nearest` keeps it off everything solid that stands still, further than the corners of the near plane. What eases it takes the body's movement spread over the frame (`follow`, `shift`): added all at once, uneven frames shook the view. If it does end up inside something, a line `eye inside` goes into the log. Checks: `scripts/check-climb-view.mjs`, `scripts/check-see-through.mjs`.
- **Taking things up** (`interaction/logic/pickup.ts`, pure; tests `pickup.test.ts`): `hand` is what hand, body and flying item share, written and read per frame. Events: `vc-audio-gather` { what, fromGround }; `vc-swing` { style } swings the held thing without acting on the ground.
- **Scans** (`core/graphics/scans.ts`): every photographed surface of made or carried things is declared once here, for held, thrown, lying and built alike. `burns.ts`: the bare black ground under a settled fire (`setBurn`, `burntAt`), read by grass and flowers.
- **Quality by itself** (`QualityPicker.tsx`): behind the start screen of the very first start a few frames are timed and a preset is set. `SettingsStore.qualityBy` says who chose (`default`, `game`, or the player, who is never overruled). Another preset may need other shaders: `warmAgain` builds them before anyone steps in.
- **One line at a time**: hints and notes go through `tellInTurn` (`FieldNotes.tsx`), which waits for the one before.
- **Bubbles** (`environment/BubbleSystem.tsx`): solid to the picture, with `csm_PositionLast`, see-through by a grain that changes every frame. Anything small, bright and moving that skips this leaves a string of ghosts.
- **Checks to run by hand** (`scripts/`; dev server or built game up): `check-start.mjs` (title to play, timed), `check-update.mjs <live build> <new build> <out>` (a game in play survives a new version: before every publish), `check-continue.mjs`, `check-old-save.mjs`, `check-quality.mjs [--slow]`, `check-repeats.mjs` (does open ground repeat like wallpaper; `isLoose` layers are the ones broken up), `check-trails.mjs` (ghosts behind moving things; the picture keeps the last depth in `wasFar` for this), `check-hitches.mjs` and `t.hitches` (shaders built in play).
- **Biome climate** (`BiomeManager.getClimate`, single source for terrain shape, biomes, groves, vegetation): the climate maps vary over 1-2 km, so lookups are domain-warped (`climateLookup`: ~110 m bends at 400 m, ~26 m wiggles at 90 m) with a finer detail layer on temperature/humidity; without it every border and coastline was a ruler-straight line at walking scale. Beaches follow the real water line (surface within WATER_LEVEL-4..+2.2: sea shores, river banks, lake edges); `getBiomeAt` reads the ground from terrainShape via `setGroundProvider` (cached per metre). Grass reads the biome at a per-blade jittered spot so edges are ragged. Check shapes with `?mode=map`. Each land type is a `CLIMATE_PRESETS` entry (temperature centre, latitude pull, spread, humidity shift/floor, patch size), not special cases; Root Hollow groves form where the climate is mild *for that land* (near its preset centre), so every land has hollows; deserts have them too (rarely: an oasis once woken) (`generationInvariants.test.ts`). Trees: `BiomeManager.getTreeCover` gives a continuous chance per 4 m cell from the climate (no density step at borders), forest patches/clearings multiply it (uniform-mapped noise), cells roll with `hash01`, and over the 32-per-chunk cap trees are thinned by random rank (stopping in row order left the far rows of dense chunks bare). Sticks fall under every wood-bearing tree (by tree kind; cacti none), visiting trees in seeded random order. Lumina flora grows on dark floors: glowstone/obsidian in the Lumina Depths, or in the Sky Archipelago (no depths) floors roofed over by another island and open to the side (not sealed bubbles). `generationInvariants.test.ts` checks every land has sticks and flora within reach. Caves: three styles (winding grass tunnels, broad desert galleries, tight cold fissures) whose SDFs are blended by column climate (`caveStyleWeights`); picking one style per voxel biome ended tunnels in flat walls under every biome border.
- **Terrain shape** (`src/features/terrain/logic/terrainShape.ts`): the single source of the column surface height *and* of the ground's own climate. `generateChunk`, `getHeightAt`, the far land, `waterFlow` and the biomes all read `columnInfo()`; never duplicate the formula. Order: rivers first (signed distance in metres to the nearest one; land rises away from it), side valleys as a share of the height above the plain, gullies that follow the slope and branch (`gullies`), rock ledges, the channel, then the coast (beach or cliff). Steps 1-2 sit on a cached 8 m lattice read through a cubic B-spline. Overhang noise only works on steep rock and headlands, and fades out 5 m above the surface (`overhangFade`). Draw it with `scripts/hyperreal/land-map.entry.ts` (bundle with esbuild, run with node: out.ppm seed metresPerPixel cx cz land size) before looking in the game (scenes `valley`, `mountain`, `headland`, `river`). Tests: `terrainShape.test.ts`.
- **Each world has its own place on the climate maps** (`BiomeManager.getHome`): simplex noise is 0 at its origin for every seed, so all worlds used to start on a shoreline with much the same coast. The place is picked so the start is inland. `dryGround` (`features/player/startSpot.ts`) finds the nearest dry spot before anything loads. Rivers are one slow wave across the land, bent at two sizes, each bend weaker than its own length: that is what keeps them from closing into rings (`newLand.test.ts`).
- **When GEN_VERSION changes**, old saves meet new ground. `resettleWorld` (`src/state/resettle.ts`) runs once, when a world is chosen and before anything of it is read: things within 9 m of each other are one homestead and move as one (builds, fires, torches, plants, items, the saved place), to the nearest dry level ground if theirs is now water, keeping their height inside a build. Bump GEN_VERSION for *any* change of the land, even between unpublished commits: every rescue hangs on that number. Check on a running game with `node scripts/check-old-save.mjs <out>` and `GEN=<n> node scripts/check-continue.mjs` (test mode never takes the Continue path, and a hang there went unnoticed).
- **Ground atlas** (`groundAtlas.ts`): a 256 m map that wraps, read by grass, far land, far trees and far water. Texels carry whose they are: read them only through `groundTexel`/`groundAt` (GLSL) or `groundAtlas.at` (TS), never by raw index, or things stand at the height of ground 256 m away.
- **The land lights what stands on it** (`environment/logic/landColour.ts`): the ground half of the sky light has the mean colour of the ground within 26 m (`tint.ts`, water counts), asked again every 5 m walked. Snow lifts shaded sides, red sand warms them; turf is as it always was.
- **Blades follow the ground, not the land's name**: the generator picks turf or snow by a ragged temperature, the biome by the plain one, so near a border turf lies in a "snow" biome. `cover` 255 therefore means "grass grows here" (turf anywhere; earth and mossy rock only outside `BARREN`, `biomeIds.ts`), and the ground atlas trusts it.
- **Ground climate**: `BiomeManager.getClimate` is the region; `BiomeManager.getGround(x, z)` is the climate the land makes there: colder with height, cooler and damper in shade (the noon sun stands toward +Z), damp valley floors, dry ridges, a green strip along rivers in hot country; its `erosion` is high on bare high ground. Biomes, trees and the generator use the ground climate. `getGroundCover` decides snow, turf or rock by cold and steepness (generator and far land both call it). Oaks give way to pines tree by tree as the air cools, and trees shrink and stop at the tree line (`treePlacement.rollTreeCell`).
- **Cave mouths** (`logic/caveMouths.ts`; tests `caveMouths.test.ts`; scene `mouth`): at most one per 192 m square, found from seed and place (~20 ms per square, in workers only), cut in `generateChunk` (`passageAt` air, `floorUnder` rock over a crossing tunnel, bare rock and trodden earth round it, `inTheWayOf` no trees; the far forest asks the same). `getHeightAt` knows the open cutting before a mouth: workers look for mouths themselves (`seekMouths`), the main thread learns them from the chunks it gets (`payload.mouths`), so there it is only right near loaded land. Not a GEN_VERSION change: `state/openMouths.ts` decides once per world, before it is entered, which mouths stay shut because the player dug, built or left something there (`vc-mouths-v1-<seed>:<type>`), and every worker that makes land gets that list with CONFIGURE (`shut`). **Anything new the player can leave on the land must be added to `spotsOf`.** Rocks lie at their foot (`rocksAt`, part of the chunk's boulders, never in the `WALK` way in) and ferns grow beside them (`dampAt`, `mouths` in `flowerKinds`); a world begun before that keeps mouths somebody lives at `bare` (an id with `BARE` before it in the same list).
- **Terrain PBR textures** (`src/core/graphics/pbr/`): layers synthesised in workers, cached in IndexedDB by `PBR_SYNTH_VERSION` (bump when synthesis output changes). Preview/tune with a contact sheet rather than in-game. Debug: `window.__terrainView(n)` (5 GI light, 6 albedo, 7 normal; null restores).
- **Trees** (`src/features/flora/trees/`): `treeGrowth.ts` grows species skeletons (gravitropism, curvature noise, whorls for pines, buttress roots) into tapered bark tubes with parallel-transport frames, plus alpha-tested leaf cards with crown-shaped normals. `leafAtlas.ts` draws the leaf textures on a canvas at load. `TreeGeometryFactory` caches per (type, variant, LOD) and keeps the old interface (aBranchDepth/Axis/Origin, aLeafRand). Leaf cards need `customDepthMaterial` (TreeLayer) for cut-out shadows. Root flares are short thick roots that leave the trunk low and end ~0.45 m underground (long straight roots from high up read as stilts and black claws). Keep colliders to <= ~5 per tree (trunk pieces + thickest limbs). Both LODs grow the same skeleton and the same leaf cards (low only drops twig tubes and ring sides), and far crowns fade by each tree's own distance in the leaf shader, never by chunk LOD tier (tier steps made whole chunks of trees change shape and lose leaves at once; `treeGrowth.test.ts`). Bark noise is mapped in real distances (arc length around, length along the branch), never the raw angle (twigs smeared). Leaf atlas paints every leaf inside the canvas with a margin (`fitLeaf`/`inside`), or cards show straight cuts. Bark colours live in TreeLayer and FallingTree: keep them in step.
- **Creature bodies** (`features/creatures/body/`): every animal, the guide included, is a skinned mesh with a grown coat, declared in `SPECIES` (`species.ts`: files, size, how it moves). `scripts/creatures/bake.py -- <kind> <file.blend> src/assets/creatures` makes the files. The guide is grown by `scripts/creatures/rootling_rig.py` (source `-`): root strands melted together, bark along each strand, moss as its coat; skin part 4 glows. It rises from the soil and burrows through `agent.air` (negative = in the ground). Pose any of them, `rootling` too, with `__animals([...])`.
- **Wildlife** (`src/features/creatures/wildlife/`): `wildlifeSim.ts` is pure behaviour (bird flocks: boids, landing/feeding/take-off; deer herds: graze/walk/alert/flee, avoid water; fish schools: cruise/dart/leap; rootling guide: wait/lead/arrive/burrow). `WildlifeManager.tsx` spawns groups 35-80 m out by habitat, scales populations with world vitality, and draws them through `body/useCreatureBodies.ts`. Terrain queries go through a cached 1 m height grid. Rootlings lead to the Lumina compass target and grant the `creaturesGuided` stat. The rootling paces the player (strolls 3.4 m/s, runs up to max(9, 1.3x player speed) when they close within ~7 m or pass it; the run is a bounding gait) and stands on the physics terrain every frame (`surfaceAt` ray; the 1 m analytic grid sank it into slopes). Debug: `window.__wildlife.summary()`. Tests: `wildlife.test.ts`.
- **Needs** (`wildlife/needs.ts`, pure): herds (deer, boars) carry thirst and an aim. `nextPlace` picks where they walk next: water when thirsty (`seekWater` looks one ring further out per frame and remembers, states `walk` then `drink`), trees in rain and at night (`rest`), else the best food nearby (grass cover for deer, ground under trees for boars). Birds stay on their branches in rain and dark. A fright sets `group.alarm`; `spreadAlarm` makes others within 38 m look up or fly, and never passes it on twice. The world side (`food`, `cover`, `conditions`) is wired in WildlifeManager. See `__wildlife.summary()` for aims and thirst.
- **Animals and healed land** (`needs.ts` `nextPlace`, `wariness`; `healedLand.haven`; tests `haven.test.ts`): herds within `NEEDS.havenReach` of healed ground walk to it a leg at a time, round water, and stay on its grass; birds come back to it. There they let a quiet walker come to half the usual distance (never a runner, never a fox: `PlayerInfo.beast`). In `KINDS`, `travels` lets a kind set out from land it would not live on, `gathers` allows one more group there. What walks is never put down in view within 65 m.
- **The fox** (`wildlife/hunting.ts`, pure; tests `hunting.test.ts`): a herd of one with `hunger`. Hungry, it creeps up on a hare (`stalk`, then `hunt` for `FOX.chase` seconds; it never catches one: at `FOX.snap` it pulls up and leaves hares be for `FOX.leave` seconds, as it does when water is in the way) or, with no hare about, listens and leaps on mice (`pounce`; `agent.air` is its height, `pitch` its dive). `threatTo` makes hares run from it, their alarm warns the rest, and a hunting fox ignores alarms. Its body is a public domain dog remade by `scripts/creatures/fox_rig.py` (coat painted by place on the body; skin part 3 = eyes with their own colours). Any animal: pose with `__animals([...])` in scene `animals`, then `__wildlife.release()` lets it live.
- **Wolves** (`wildlife/pack.ts`, pure; tests `pack.test.ts`): snow lands and mountains, a pack of 3-5 that walks in one line on the leader's trail (`onTrail`). The leader lives by the rules of any herd (`updateDeer`), the others `file` or `mill`. Dusk and night: they howl one after another (`Agent.call` -> `world.voice` -> `vc-audio-howl` -> `AnimalVoices.playHowl`, made of sine waves, placed in space), a far pack may answer; in the dark they keep a walker company at `WOLF.near`..`far` (`shadow`), never nearer, and never in the light of a fire or torch (`world.fire`). They hunt deer and give up; they never attack anyone. Who runs from whom is the `FEARS` table in `hunting.ts`. Body: `scripts/creatures/wolf_rig.py`, made from the same dog as the fox (`fox_rig.prepare`, `Places`); `look.grizzle` gives long hair dark tips. Eyes of all animals answer the light you carry (`uEyeshine`). Scene `wolves`, `__pack(metres, state, count, right)`.
- **The pike** (`wildlife/pike.ts`, pure; tests `pike.test.ts`): alone, still by the bank (`lurk`), it creeps up on a school (`stalk`), strikes, mostly misses, and sulks. Fish flee from it only while it strikes. `world.weed(x, z)` says how thick the weed stands: fish seek it, a pike lies in it and does not strike into it (`PIKE.thicket`). Scene `pike` (under water), `__pike(metres, fishMetres)`, then `__wildlife.release()`.
- **Field notes** (N; `features/grove/journal.ts`, `FieldNotes.tsx`, `ui/grove/FieldJournal.tsx`; tests `journal.test.ts`): one page per animal kind and flower, declared in `ANIMAL_PAGES` / `FLOWER_PAGES`, and per old place in `PLACE_PAGES`: what is written on meeting it, and `deeds`, lines that appear once it has been seen doing something (`when` reads its state). The watcher looks 5 times a second at what is near the middle of the view, behind no ground. Saved per world in `vc-journal-v1-<seed>:<type>`. A new kind needs a page and a picture: `node scripts/creatures/journal-pictures.mjs` (dev server up).
- **The map the player draws** (M; `src/features/map/`, `ui/grove/DrawnMap.tsx`; tests `drawnMap.test.ts`): only land they have been near, in ink from memory. `seen.ts` keeps which 16 m squares were seen (one look every 1.5 s, not from deep underground); the land itself is never saved: `land.ts` draws it again from `columnInfo`, the biomes and `treeChance`, 128 m at a time, in a worker that lives only while the sheet is open. Every mark is seeded by its place and belongs to one square, so nothing jumps as more is seen. `pen.ts` is the hand (`onPaper` puts places up to ~22 m wrong, on purpose), `glyphs.ts` the little pictures, `landmarks.ts` what the player found or built (ring stones, hollows, roofs, fires), `painter.ts` the canvas. What they sketch (`sketch.ts`) is thinned and packed, and the oldest strokes go first above `ROOM`. Saved in `vc-map-v1-<seed>:<type>`. No grid, no numbers, no exact place: keep it so. Debug: `__map` (dev). Play it with `node scripts/check-map.mjs <out> <url>`.
- **Meadow flowers** (`src/features/flora/flowers/`): a kind is one entry in `flowerKinds.ts` (shape, colours, lands, when it sleeps). `meadowFlowers.ts` says where every flower stands (pure: seed + ground atlas, 4 m squares, drifts per kind) and is what butterflies ask (`pick`), so picture and animals agree; `headOf` repeats the shader's bend in the wind, keep both in step. A butterfly keeps to one kind and carries its pollen: the second flower of that kind may set seed (`setSeed`), saved per world in `sownFlowers.ts` (`vc-flowers-v1-<seed>:<type>`, grown after 4 minutes of real time). Debug: `window.__flowers`. Tests: `flowers.test.ts`.
- **The desert** (scene `desert`, `window.__cactus` is the near one): a saguaro is grown by `flora/trees/cactusGrowth.ts`, not by the trees' code: pleated column, arms by variant, a comb of spines on every crest (near LOD only), a cross-section at its broken foot. `uv.x` counts ribs; `CACTUS_SPINES` / `CACTUS_FLESH` in it mark spines and flesh, and `CACTUS_GLSL` paints all three. Bushes and dry tufts are flower kinds with `bare: true` (on dry sand or rock nobody dug or built on: `untouched` in meadowFlowers; they cast shadows). Wind ripples in dry sand are `sandRipples` in TriplanarShader, above the reach of the waves. Anything drawn into the shadow maps measures distance from `airEye`, never `cameraPosition` (there it is the sun's camera).
- **Look at photos first**: before drawing or changing how anything looks, look at real photographs of it (Wikimedia Commons categories work well). They are only for looking: nothing of them ships unless its licence is clear and it is in the credits.
- **Flames** (`TorchFlame.tsx`): a flame covers what is behind it (one / one-minus-alpha, never plain adding: that vanished before sunlit grass) and is marked `fleeting`, so the picture that is built up over time trusts its old frames less there. The noise of its finer layers is turned, or its squares show as a grid.
- **Roots go down on slopes** (`trunkFoot.ts`): roots dive as they go out and end at `footBottom`, deep enough for the steepest ground a tree of that kind stands on (`trunkFoot.test.ts`). A felled stump uses the same numbers.
- **The oak of a woken hollow grows along its own wood** (`LUMINA_GLSL`, `LuminaTree`): every point carries `aBorn`, the middle of its bough and its distance from the root (`treeGrowth` `born`, only in `getGrowingOak`). The sap passes it, the bough reaches it, thickens, its leaves open, while the whole tree gets bigger. `aBranchOrigin` is the start of a *segment*, not of a branch: growing from it left pieces in the air.
- **Mist close by is darker than mist far off** (end of `applyAir`): lit by the bright rim of the sky all along, dusk mist turned trees ten steps away flat and mauve.
- **Leaves against the sun** (`against` in `core/gpu/litMaterial.ts`): a leaf's lighting normal is the crown's, not its own, so its mirror shone brightest with the sun behind it and laid white over the green. `LEAF_FLAT` asks the drawn leaf which side the sun is on: seen through, it gives only light coming through. `LEAF_CARD` is the same for a card of a whole tree.
- **Tree cards of chunks without real trees are whole at any distance** (`ChunkTreeCards` `real={false}`, `uAlone`): the second ring of chunks begins 32 m away, nearer than where trees change into cards.
- **Lamps at chunk borders** (`lampsInReach.ts`, `LUMINA_REACH`): a chunk's baked light knows the glowing plants of its neighbours, or caves show a hard edge there. The third strongest layer is blended too in TriplanarShader, for the same reason.
- **Wear of the grass** (`src/features/terrain/logic/swardWear.ts`): one 256 m map (0.5 m texels, wraps, follows the player, never saved) of how far the grass is eaten and how flat it is trodden, and which way it lies. Deer and hares write with their mouths (`world.graze`), hooves and the player with their feet (`tread`, `SwardWearDirector`: one pass leaves a light trail, many a path); blades, flowers, the ground's colour (`TriplanarShader`: long grass shades its floor) and hungry animals (`food`, `eaten`) read it. Mends by itself (`WEAR`: 2.5 min to rise, 12 to grow back). Debug: `window.__sward`. Tests: `swardWear.test.ts`.
- **Footprints** (`terrain/logic/tracks.ts`; tests `tracks.test.ts`): boots and every walking animal leave single prints in snow and sand. A map of 128 m, each square metre holding up to six prints (place, heading, kind, depth); `TRACKS_GLSL` draws each from the shape of its kind, `footprints` in TriplanarShader lights it. The wind fills them in 15 minutes, the waves in 25 seconds, a dig under them at once; never saved. A new walker needs an entry in `GAITS`, a new foot one in `PRINTS` and a shape in `printShape`. A print over the edge of its square lies in both under one number and goes from both together. The field notes read them (`track` deeds in `journal.ts`, `readPrint`), also of an animal not met yet, so every walker needs a print of its own. Debug: `__tracks.press(kind, x, y, z, dx, dz)`, `.at(x, z)`.
- **Snow** (`snowDrifts` in TriplanarShader): crests carved by the wind, clean colour, crystals that glint close by. Phases and hashes there use `surfNoise` and small numbers: `uNoiseTexture` has seams that cut straight through crests, and the graphics chip's sine of a large number gives only a few values.
- **Falling snow** (`environment/logic/snowfall.ts`, rules; `SnowFX.tsx`, picture; tests `weather.test.ts`): what falls is snow where the ground's own climate is cold (`snowShare`), split in `WeatherDirector` into `uRain` and `uSnowfall`: nothing that gets wet, goes out or drips may ask for snow. It comes oftener than rain, lasts longer, fills tracks, hushes the world and sends animals under trees. Flakes are solid to the picture with `csm_PositionLast`, like bubbles. Rain and snow also veil the sky dome (`uVeil`), or hills stand white before a blue sky.
- **Snow on what stands there** (`terrain/logic/winterMap.ts`; tests `winterMap.test.ts`): a 2 km map, 16 m per texel, of how deep in snow things stand (`winterAt`), read in the vertex shader (`WINTER_GLSL`) by trees, tree cards, stones, boulders and standing stones; `snowOn` (`SNOW_ON_GLSL`) lays it on what faces up. Never on what lies in a cave. It thaws round a woken hollow. A placed roof board carries a layer of its own (`RoofSnow.tsx`). A struck, felled or brushed tree sheds it (`flora/logic/snowShed.ts`, impact kind `shed`; `node scripts/check-snow.mjs <out> <url>`). Light inside a crown is filtered green: `#define LEAF_COVERED` says how much of a leaf is under something that is not leaf. Coarse maps of the land for shaders are a `CoarseMap` (`coarseMap.ts`; beaches too): one line for a new one; it follows the eye, what is near is there at once and the rest comes at 1.5 ms a frame (asked all in one frame, the snow map stopped the game for half a second). Trees are at the limit of 16 values from vertex to pixel: pack new ones into `vLeafIs`, `vTreeIs`, `vYaw`.
- **Young trees** (`src/features/flora/trees/youngTrees.ts`, rules; `YoungTreeField.tsx`, picture): seeds come from birds (`world.plantSeed`), the wind and felled trees (`felled`), and take only with room, light ground and the right climate (`sow`). Three shapes of their own (`growTree(..., stage)`), an hour to a sapling, three more to full size, in real time. Once grown, and unseen or freshly loaded, a tree joins its chunk's `treePositions` and is a tree like any other; felled, its record keeps the stump. Deer bite them back (`browse`), paths, digs and builds within 2.5 m end them (`tend`). Each record carries the land version (`gen`) and is set down again when it changes; birds and wind stop at 10 sown trees within 40 m. Saved in `vc-trees-v1-<seed>:<type>` through `SavedList` (`state/savedList.ts`, shared with the sown flowers). Debug: `__youngTrees.pass(minutes)`. Tests: `youngTrees.test.ts`.
- **Rings of standing stones** (`terrain/logic/stoneRings.ts`, rules; `StoneRings.tsx`, `standingStone.ts`, picture; tests `stoneRings.test.ts`): at most one per 640 m square, on the barest hilltop that is high enough. They are things on the land, never a change of it (no GEN_VERSION). Found one square at a time in a worker (tens of ms each). Which stones make way for older builds is settled when a ring is first found and saved (`vc-stones-v1-<seed>:<type>`), so building beside one later never removes it. Ground dug away under a stone takes it down. Great stones and boulders take a blow without giving way (`GREAT STONES` in useTerrainInteraction). Scene `stones`, `__stoneRings.found()`, `node scripts/check-stones.mjs <out>`.
- **The stump is worked by hand** (C; `making/stump.ts`, rules, tests `stump.test.ts`; `StumpWood.tsx`, picture; `CraftingInterface.tsx`): no recipe list and no buttons, and it stays that way. Things from pack and pouch are laid on the wood (click and click, or drag); the *set of kinds* lying there says what comes of it (`onTheWood`), what is missing shows faint, what goes with it is bright in the pack (`fits`, `data-fits`), and the finished thing is taken up by clicking it. Each kind is laid once; the pile shows how many it takes. A stick lying alone shows its glowing points, where edges, stones, rope and Lumina are bound; a tool is taken up by its name. Nothing is spent before a thing is taken up. Checks make things through `scripts/stump.mjs`; `node scripts/check-stump.mjs <out> <url> [ladder|tools|touch]` makes all of them.
- **The climbing hook and its rope** (`features/rope/`; tests `rope.test.ts`, `ropeBody.test.ts`, `ropes.test.ts`): a flint cuts fibre from long grass (it stays short: `swardWear`) or bark (`fibre.ts`), `ROPE.fibre` handfuls twist into a rope on the stump, and tied to the `tail` slot of a stick with a flint at its side it is a hook (`isHook`). `rope.ts` holds the pure rules (`tug`: a trunk, an edge or earth holds; sand, snow and smooth rock let go; `RopeLine` bends over corners), `climber.ts` turns the player's keys into a `Wish` for the walker (`rope`, `steep`), `ropeBody.ts` is the rope as it hangs and lies, `ropes.ts` keeps every rope that is out (thrown, lying, pulled, held, falling, loose, returning; saved in `vc-ropes-v1-<seed>:<type>`, where what is not holding goes back into the pack), `RopeLayer.tsx` steps and draws them. Right click is the whole of it: throw, pull tight, take hold, let go; Q hauls it in, a jump lets go. While `ropes.inHand` is set the hands do nothing else. What it holds on to is looked at once a second, so digging that away drops it. `Around.thing` says whether something that is not land is there: a hook on a boulder or roof, or round a trunk, holds only on what is fixed, and is asked again only within `FELT` (far off nothing has a body). A throw is written down at once, before the pack is saved without it; coming home the pack goes first. A hook that never lands (over the void) comes home. Scene `cliff`, debug `__ropes`. `node scripts/check-rope.mjs <out> <url> [make|climb|slip|dig|save] [seed]` plays it with real clicks: run `climb` on a few seeds after any change to the walker or the climber.
- **The rope ladder** (`features/rope/ladder.ts`, pure rules; `ladders.ts`, every ladder that hangs, saved in `vc-ladders-v1-<seed>:<type>`; `ladderShapes.ts` and `LadderLayer.tsx`, picture; tests `ladder.test.ts`): let down from an edge at the top, climbed by walking (`LadderClimber`: towards the rock is up, away is down, a jump lets go), and it stays. Cliffs here are rounded and lean, so `edgeAhead` takes for an edge the place where the ground begins to fall, not where it is sheer. The line of its rungs keeps clear of the rock under both ends of a rung, not only in the middle, or it sinks into any face that is not flat. On a leaning face the feet are further out than the middle of the body (`lean`). `node scripts/check-ladder.mjs <out> <url> [make|climb|save] [seed]` plays it.
- **The raft** (`features/raft/`; tests `raft.test.ts`): right click with a rope in hand on a loose log of 1.8 m or more lashes it and the three nearest within `RAFT.near` into one loose body (`raft.ts`, pure rules; `rafts.ts`, every raft and the player on one, saved in `vc-rafts-v1-<seed>:<type>`; `RaftLayer.tsx`, picture and physics). Water carries it like any log (`AGAINST_WATER.raft`), but it feels only `RAFT.glide` of the drag along its logs (`GLIDES`). Right click shoves it while it lies on land, boards it once it floats. Aboard, nobody stands on it by the physics: `rafts.ride` tells the Player each frame where the feet are, read from the raft as it is *drawn*, so the deck is still under the eye; the player's body is a sensor meanwhile and their weight is given in `rafts.push`. `poling` pushes in strokes and turns the nearer end to the way wanted. `manned` in the save puts them back aboard after Continue. A raft nobody is on is held where it floats by its pole, stuck in the bed at one corner (`stake`, `heldBy`), as long as that is within `RAFT.reach`; else the river takes it. Between two logs one still looks at the raft (`ahead`). `node scripts/check-raft.mjs <out> <url> [seed]` plays it, debug `__rafts`.
- **The sun on calm water** (waterShader): close by the mirror is nearly smooth (`mix` by `px` in `rough` and `spread`), or the sun lies on it as a white pool; and rings of touch are held back softly, never cut off at a steepness: a patch that leans one way throws the whole sun back.
- **The Heart** (`features/heart/`; tests `heart.test.ts`; scene `heart`, debug `__heart`): one great dead oak per world, the end of the way. `heartPlace.ts` finds its spot from the seed in a worker, 260-760 m from the start, clear of trees, rings, cave mouths and of what the player has left; kept in `vc-heart-v1-<seed>:<type>`, so nothing built later moves it. A thing on the land, never a change of it (no GEN_VERSION). `heartShape.ts` makes the body: seven strands, each a root, a column of the bole and a limb; the bole is a distance skinned like the kiln, the rest tubes whose bark goes on where the bole's ends (`outwardOf`, `s / TILE`). `aBorn` = voice, openness, 0, metres from the root. `#define HEART` (with `LUMINA`) in treeMaterials draws light climbing one strand (`uLitA`, `uLitB`), dimmed at night by `uShine` because the eye opens; its leaves are those of the woken oak. After seven hollows the compass points to it, each root takes one Lumina plant laid by it (`GroveStore.lightRoot`), and a while after the last it wakes (`wakeHeart`). Play it with `node scripts/check-heart.mjs <out> <url> [seed] [land]`.
- **Finds** (`grove/finds.ts`, rules; `findShapes.ts` + `FIND_SHADER`, picture; `FindsLying.tsx`, in the world; tests `finds.test.ts`): two small old things lie at the feet of each ring's stones, one page each in `FIND_PAGES`. Q takes one up into the field notes, never into the pack; the note's `spot` is what keeps the place empty. What lies at a place is always something not found yet, and taking one never changes the other. A new find needs an entry there (its order is the shader's `uKind`), a shape, a branch in the shader and a picture (`journal-pictures.mjs <name>`). Debug: `__finds.lying()`, `__finds.show(place, kind?)`.
- **The body is felt, never shown** (`features/body/`; tests `wellbeing.test.ts`): no bars, no text, no death. `wellbeing.ts` holds the pure rules (`fed`, `warmth`, `air`), `body.ts` the player's own (saved in `vc-body-v1-<seed>:<type>`), `BodyDirector.tsx` says what is around (climate, wet, wind, fire, roof). Cold and hunger take pace, stride, and colour from the picture; out of air one is lifted to the surface whatever the keys say. `body.pace` is the one number the walker asks. Asleep in test mode: `__body.live(true)` wakes it, `.around({ temp })`, `.set({ fed })`. Play it with `node scripts/check-body.mjs <out> <url>`.
- **Food** (`features/food/`; tests `food.test.ts`): never from killing an animal. Blackberries (`brambles.ts`: a flower kind with `fruit`; picked ones are kept in `taken` of `forage.ts`) are taken with Q, mushrooms are a find of `FORAGE`, trout come out of deep water with the rod. `use: 'eat'` with `feeds` (and `hot`) in `MADE` makes a thing food; `found` instead of a making says that it grows. `cooked: true` in `MAKINGS` asks for a burning fire, as `beaten` does. `fishing.ts` is the line (pure), `FishingLine.tsx` water, picture and hand, `rodTip.ts` where the line leaves the rod. Debug `__fishing.look() / .soon(s)`. Play it with `node scripts/check-food.mjs <out> <url> [berries|cook|fish]`.
- **Finds of the living world and what is made of them** (`features/making/`; tests `makings.test.ts`, `called.test.ts`): `makings.ts` is the one table. `FORAGE` declares the finds (resin, feather, shell, antler: counts in the pouch, `MaterialsStore`), `MADE` the things that are carried by number (pitch torch, way marker, shell chime, firefly cage, antler whistle: name, weight, water, body, how it is held and used), `MAKINGS` the combinations. The count in the pack, the save, the weight, buoyancy, physics body, held pose, warm-up, `--give`, the stump, touch button and sketchbook pages all read it. **A new combination** of what exists is one entry in `MAKINGS` (a set of kinds no other has, or the stump offers both); a new thing also needs a name in `ItemType`, an entry in `MADE`, a mesh in `MADE_MESHES`, one in `SET` (`MadeThings.tsx`) if it is set or hung (all three fail to compile without), and a picture (`item-pictures.mjs <name>`); a new find an entry in `FORAGE`, a rule in `placesIn` (`forage.ts`), a shape and a branch in `FORAGE_SHADER`. Finds lie where something left them: feathers under trees birds like, shells at the water line, one antler per 3x3 chunks under a tree in deer country; `ForageLying` looks at one chunk per 0.4 s, remembers emptied places in `vc-forage-v1-<seed>:<type>` (bare for 15 min, then something new elsewhere, never within sight). A pine bleeds resin where an edge cuts it (`resin.ts`: flint or axe, twice, then dry for 10 min). The pouch shows beside the hotbar (`ui/grove/Pouch.tsx`: only what is in it, a new name in `MaterialsStore` does not compile without a picture in `POUCH_PICTURES`; poses in `testing/PouchPictures.tsx`). Set things are `WorldStore` entities with `held` (under, side, ground), saved with the torches; `setInPlace` puts them there, `stillHeld` lets them fall when their beam, wall or trunk is gone, Q asks `setThingAhead` before the build behind it. The wind (`wind.ts`) is the grass's own `gustAt`, stronger under a dark sky, so a chime foretells rain. Ask `isTorch(item)`, never `=== ItemType.TORCH`, when the question is "does it burn". The whistle (`wildlife/called.ts`, pure): a flock comes over and sits near by, deer come to look from ~15 m if you stand still, wolves or an owl answer at night; nobody comes twice within 90 s. Way markers show as feathers on the compass (`GroveHUD`). Scene `making`, debug `__forage.lying() / .places() / .lay(kind, x, z)`, `__made.flies(id)`; played with real clicks by `node scripts/check-making.mjs <out> <url> [finds|resin|torch|marker|chime|cage|whistle|save|back|touch|pages]`.
- **The wood's floor** (`src/features/terrain/logic/woodShade.ts`): a 256 m map (1 m texels, wraps) of how much the crowns shade the ground, worked out from `treePositions` of each chunk and its neighbours, and how near a trunk is. Grass thins into tufts (`tuftAt` in meadowTint, shared by blades and ground), ground shows fallen leaves (PBR layer 0) and moss, and flower kinds with `woodland` replace the meadow ones (`inShade`). It follows a felled or grown tree over `SHADE.follow` seconds; flowers look again through `woodShade.stamp`. Bluebells (`form: 'bells'`) and ferns (`form: 'fern'`, own `tall`) are flower kinds too. Debug: `__woodShade.at(x, z)`. Tests: `woodShade.test.ts`.
- **Bag, kiln, glass** (`features/kiln/`; tests `kiln.test.ts`): with a bag in the pack, soft ground that is dug goes into the pouch (`sand`, `earth`: `scoopOf`), and BUILD with the bag in hand pours it out (`outOfBag`). The bag on a burning campfire begins a clay kiln (`kilns.begin`: the fire goes, the kiln keeps burning), two rounds more close it; then sticks or a carried piece feed it, sand goes in, and glass comes out, all by right click (`kilns.use`; every step says the next). `kiln.ts` holds the pure rules, `kilns.ts` the world's kilns (`vc-kilns-v1-<seed>:<type>`; they fall when the ground under them is dug away), `kilnShape.ts` the clay as a distance to its wall, skinned once per round, `KilnLayer.tsx` the picture; heat, fire, melt and damp come through the instanced `aState`, so all share one material. `glassware.tsx`: glass, lamp, bag, heaps. **Everything that burns is in `features/making/fires.ts`** (`flames`, `hearths`): wolves, bats, glow-worms and the map ask there. `stands: true` in `MADE` = hangs but may also be set down. Scene `kiln`, debug `__kilns`; `node scripts/check-kiln.mjs <out> <url> [bag|kiln|lamp]`.
- **Life in the caves** (`src/features/caves/`; tests `caveLife.test.ts`, `bats.test.ts`): things on the rock, never a change of the land (no GEN_VERSION). `caveSpots.ts` finds floors and roofs in a chunk's voxels a few rows a frame, `caveGrowth.ts` says from the seed what grows there (dripstone and glow-worms where water seeps, mushrooms on soft damp ground and under a roost), `growthPicture.ts` draws it, `CaveLife.tsx` keeps the 3x3 chunks round the player and drops what has lost its rock to digging. Glow-worms go dark for a body or a flame (`lamps.ts`), the nearest first; `alight` repeats the shader, keep both in step. Dark things under the ground need a high `csm_Metalness` and `csm_AO`, or the sheen of the light one carries turns them pale.
- **Light on what grows in caves**: `lightOf` (caveGrowth) packs daylight and the glow of plants into one number per thing, `LIGHT_OF` / `plantLight` in growthPicture take it apart; without it dripstone stood black on lit rock.
- **Bats** (`caves/bats.ts`, pure): asleep by day in the chunks `chosenByBats` picks, `flit` when a light or a loud step comes near, `leave` at dusk one after another, `hunt` over water, grass and round flames, home before dawn or in heavy rain. `findWay` looks for the way out through the air. **No cave opens to the sky** (nothing in `terrainService` ever cuts the last metres of rock), so where the roof is thinnest they come out of a crack in a split outcrop (`crackShape.ts`, `crackPicture.ts`: solid, never pure black inside); after digging they look again and take a real opening. The way hangs on the seed alone: it is asked of `getHeightAt` and `rollTreeCell`, and only once the chunks around are there. Sound: `vc-audio-bats`. Pages: `CAVE_PAGES` in `journal.ts`. Scenes `bats`, `crack` (looks down into it), `__roost('roost' | 'crack' | 'over')`, `__caves.hold(true)` stops them in the air.
- **Fallen leaves** (`FallenLeaves.tsx`, `logic/fallenLeaves.ts`; tests `fallenLeaves.test.ts`): real curled leaves within 19 m, drawn like the grass (squares round the camera, the ground read in the shader), exactly where the ground shows painted ones (`litterOf` in meadowTint, shared with TriplanarShader). `LEAF_FALL` says how many each land has; `onLeaves` turns a step on turf into a rustle (`leaves` in `STEP_VOICES`). The shade under trees is blue-green: brown must be redder than it looks right on paper.
- **Brooks** (`terrain/logic/brooks.ts`, pure; `Brooks.tsx`, picture; tests `brooks.test.ts`): they spring where the rain of 2600 m2 gathers and run down the land's own furrows to the river. Things on the land, never a change of it (no GEN_VERSION). `findBrooks` looks at one 384 m square (~0.5 s, workers only: `brooks.worker.ts`, the map's worker): it lets water run over a 4 m lattice (`drain`), follows the largest up from its mouth, lays it into the deepest line, round trees and cave doorsteps, and drops what would have to climb, or runs through desert, snow or a grove's bare ground. One that passes within 4 m of something built or set down before it was first found stays away for good (`vc-brooks-v1-<seed>:<type>`). `brooks.at(x, z)` (0.5 at the water's edge) is what grass, flowers, ferns, leaves, stones (`BeachStones`) and ground read, in shaders through the third number of the shade map (`brookAt`). The water is the river's shader with `BROOK`: the strip lies on the ground atlas, so it follows digging; measure across it from its own middle, never from the world's. Heard through `setBrook` (one place, HRTF: thin rush and rising bubbles); steps in it are `wade`; animals drink there (`world.brook`). Ground under it has no shine of its own, or it stands white in the sun. Scene `brook`, debug `__brooks`; `node scripts/check-brook.mjs <out> <url> [seed]`.
- **Beaches** (`terrain/logic/beaches.ts`, rules; `beachMap.ts`, a 16 m map of them for the shaders; tests `beaches.test.ts`): `beachAt(x, z)` says of any shore how much of it is pebbles, how pale and how coarse its sand is, and how much sea reaches it (none on rivers and still water). Drawn, never a change of the land (no GEN_VERSION). `beachGround` in TriplanarShader paints sand and pebbles, `BeachStones.tsx` lays real stones and shells within 15 m, footsteps ask `onPebbles`, the far land `beachTint`. The sand itself (layer 5) is grown grain by grain in `textureSynth.ts`, not a scan: after changing it run `node scripts/hyperreal/bake-sand.mjs`. The end of the wave is `SWASH_GLSL` (`shaders/swash.ts`), one formula of place and time shared by water and ground, so film, foam and wet sand always meet; `uNoiseTexture` has seams, never use it there. Scenes `shore`, `pebbles`; debug `__beach.at(x, z)`.
- **Healing land** (`src/features/terrain/logic/healedLand.ts`): the drained ground of a grove (`GroundSource.cover` 1..254, from `generateMaterialMaskTexture`) turns to meadow around a woken hollow, 48 m in 8 minutes of real time, in every land (an oasis in the desert, a green island in the snow). The ground atlas keeps it as grass cover plus `life` (`groundAtlas.life`, GLSL `lifeAt`), so blades, flowers, young trees, grazers, the ground's colour (`TriplanarShader`) and the far land follow by themselves; `SwardWearDirector` moves it on. `GroveStore.wokenAt` says when each hollow woke (missing = long ago). The store is bound when a world is *chosen* (`settleOnPresentLand`): bound at "Step in", hollows had already loaded asleep. The woken oak uses the trees' own materials with `#define LUMINA` (`createLuminaTreeMaterials`). Debug: `__healedLand`. Tests: `healedLand.test.ts`.
- **Tree instances** are built by `buildTreeBatches` (`treeInstance.ts`) in the worker and on the page alike: a second copy of it once turned every tree of a chunk into another individual when one was felled.
- **Buffers that rarely change must not be `DynamicDrawUsage`**: three's WebGPU renderer uploads those every frame, changed or not (3 ms a frame for the flowers). `needsUpdate` alone is enough.
- **Things in the wind** write `csm_PositionLast` (in the world) or `csm_LocalLast` (inside an object that can also be moved whole, such as a tree) from `uTimeLast`, or they leave pale trails, and `#define SWAYS`, or the ground between them breaks up into specks (`core/gpu/motion.ts`).
- **Terrain colliders**: heightfield where no air sits under solid ground, otherwise the rendered mesh itself is the trimesh (a coarser collider sat up to 1 m off the surface; `colliderMatchesSurface.test.ts`). ChunkMesh gets `colliderEnabled` as a primitive prop and its memo comparison (`chunkMeshPropsEqual`) must include it: ignoring it left late-enabled chunks with no physics body (players fell through). Debug: `__vcDebug.terrainBodies()`, `rayDown(x,y,z)`, `collidersNear(x,y,z,r)`.
- **Daylight or glow** (`DAYLIGHT` in TriplanarShader): baked light mixes the sky with glowing plants, so its brightness does not say whether a place is under the sky; its red does. Lichen and rain ask for daylight; without it rock is damp (`caveDamp`).
- **Rock** (`beddedRock` in TriplanarShader): the stone scan is overlaid with beds, stains and lichen in world space, and broken into blocks at two sizes (`broken`: cells wider than high along the beds, each leaning its own way, cracks between them). A crack's width is measured in metres along the face, or a crack that lies in the face blots it black. It darkens the scan, so the far land's stone tint (`farLand.ts` TINT) must follow it. Beds and blocks live in `shaders/rock.ts`, which the far land draws too (only its largest blocks).
- **Terrain material blend** (TriplanarShader): anything that differs per layer must be weighted by the blend (never keyed to "c0" alone). c0/c1 swap where two layers are equal, and a c0-only term drew hard, triangle-aligned lines there (jitter sign, anti-tiling far sample).
- **Rock into rock** (`grown` in TriplanarShader) goes over by stains and grains in a wide band; the narrow height blend is for stones in grass and sand in cracks (between two rocks it drew cow-hide patches).
- **Cut ground** (TriplanarShader): textures are laid along the way the ground really faces (`lies`, from the picture's own derivatives), because the smoothed normal at the rim and in the corners of a pit drew them out into streaks. Turf gives way to earth where the smoothed normal is steep: which layer shows must follow the smoothed one, or its border runs along the triangles.
- **Placement randomness**: use `hash01` (uniform, seeded) from `@core/math/noise`; map coherent Perlin through `noiseToUniform` before comparing to probability thresholds (raw Perlin sigma is ~0.25).
- **Worker pool**: `postBulk` for generation, `postPriority` for remeshes; workers must always reply (ERROR on failure).
- **Worker construction**: always write `new Worker(new URL('./x.worker.ts', import.meta.url), { type: 'module' })` inline at the call site (`WorkerPool` takes a factory). Vite only bundles that exact form; anything else works in `npm run dev` but ships raw TypeScript in production builds, so no terrain at all. Enforced by `src/tests/workerBundling.test.ts`. Smoke-test `npm run build` output (e.g. `npx vite preview`), not just the dev server.
- **Shaders are built aside** (`buildAside` in `core/gpu/engine.ts`): in the game's scene, drawing never builds a shader on the spot; the thing is left out of the picture for the few frames until it is ready, and many are built at once. A first start on a computer that has never seen the game went from 22 s to 9 s. One-off passes (sky light, the picture's own passes) still build at once, because they are drawn only once. When something that was already in the picture needs a new shader (shadows switched on or off), `Picture` keeps the last whole picture on screen until it is there. `allBuilt()` waits for what is on its way. Measure with `node scripts/check-first-load.mjs cold` (makes every shader new to the system; `each` times them one by one), never with a second start: the system remembers.
- **Shader warm-up covers late arrivals**: `SceneWarmup` compiles only what is visible at load. Things that first appear mid-play (campfire, torch, logs/planks, flying items, the hand) are mounted far below the world during the warm-up and removed after. Never hide the held torch with `visible=false` (it is parked below the view instead): hidden objects are skipped, and the first light-up stalled ~250 ms. It polls programs itself instead of `gl.compileAsync`: three's version throws (and never resolves) when a material is disposed mid-wait, which terrain layers do during load.
- **Never call methods on a possibly-removed Rapier body**: a RigidBody whose `key` changes (planting a stick, anchoring a stone, placing a log) is a new body; the old one is gone. `translation()` on it panics inside Rapier and poisons the world (every later step throws "recursive use of an object ... aliasing in rust": the game froze after placing a second stick). Registries store getters (`physicsItemBodies`) or re-register on remount, and readers check `body.isValid()`. A try/catch does not help: the panic has already poisoned the world.
- **Constant light count**: never mount/unmount or toggle `visible` on lights during play; dim them to intensity 0 instead (TorchTool, FirstPersonTools). Any change in the number of visible lights recompiles every lit shader. `SceneWarmup` precompiles the scene once after load.
- **Material uniforms**: pass a memoized/module-level object, never an inline `uniforms={{...}}`: a new object is a new material, and a new material compiles.
- **Shared materials**: never write per-object uniform values in `onBeforeRender` on a material shared by several meshes. three.js skips material uniform uploads between consecutive draws of the same material. Pool materials per value instead (e.g. TreeLayer leaf LOD alpha).
- **Impact effects** (`src/features/interaction/components/ImpactFX.tsx`): `emitImpact({ position, direction, kind: stone|earth|sand|wood|leaf|snow, color, strength })` throws chips that land and rest, plus dust for earth/sand. Event-driven, GPU-animated; stamp times with the render clock (a page-time stamp put every burst in the future: debris never showed). useTerrainInteraction's `emitParticle` routes here (set `fx`), never through React state. Knapping: `knapShards` in useTerrainInteraction. Strike rays must skip untagged bodies (the player's capsule) and use `STRIKE_REACH`.
- **Loose things** (rules in `terrain/logic/looseBodies.ts`, wired to the world by `LooseThings.tsx`; stepped before every physics step for every dynamic body whose `userData.type` is in `AGAINST_WATER`): a new kind of loose thing needs one entry there. In water (`buoyancy.ts`) the body is cut into pieces from its own colliders and each piece is lifted and dragged, so trim, rolling, bobbing and drifting follow by themselves; the river carries at the speed its ripples are drawn (`RiverCurrent`, `RIVER_SPEED`). Stones sink, wood and tools float (tools on purpose, so none is lost). Land is solid to the physics only in the 3x3 chunks round the player, and only once its body is complete: ask `standsSolid(key)` (`staticBodies.tsx`), never the chunk's `colliderEnabled`. Without solid ground a thing is either held where it is (`rests`: it lay still; `waits`: land not loaded; `far`: in water beyond 70 m) and woken when that ends, or, if it moves, held up by the voxel densities (`farGround.ts`, contacts along its whole length). Whether land is loaded, its densities and its water must all be asked of `terrainRuntime` (`landOf`): ChunkDataManager keeps unloaded chunks and says yes too long. Never put a body to sleep outside a hold with no way to wake it. What hardly moves for 1.2 s is laid to sleep. Splashes, rings and the plunge sound start here too, not in the items. Tests: `buoyancy.test.ts`, `farGround.test.ts` (real Rapier); scene `afloat` with `__afloat()`.
- **Digging** (`terrain/logic/digging.ts`, `TerrainService.scoop`; tests `mining.test.ts`): a blow cuts the land to the distance from a ball that stands *before* the face, so nothing is hollowed out behind it; thin crusts before a cave go with it; rock set down keeps off the player's body. The land's shape at a chunk's edge is asked per voxel, so both chunks agree. Replies of one blow are applied together (`remeshBatches`); `terrainVersion` counts edits only, and new colours never go before a new shape.
- **Digging and mining** (`digging.ts` `isSoft`, `powerIn`; `ToolCapabilities.digs`): the carved shovel (`ItemType.SHOVEL`, use `dig` in `MADE`) cuts earth, sand, clay and snow about twice as deep as a pickaxe did and leaves rock standing; what is made for rock goes half as deep in soft ground as it used to. Copper is asked for only where rock is struck. Play it with `node scripts/check-making.mjs <out> <url> shovel`.
- **Bindings take fibre** (`crafting/craftingTransaction.ts` `fibreToBind`): one handful for each thing newly lashed to a stick; a rope's tail and the middle flake of a saw are free. Tools made before cost nothing. A check that binds a tool has to bring the fibre.
- **What says whether a chunk is redrawn must be a prop of its own** (`chunkMeshPropsEqual`: `visualVersion`): dug chunks are merged in place, so the chunk of the last picture and of this one are the same object. Compared through it, the first blow in every chunk stayed unseen and unfelt until the second.
- **A new collider is not felt by rays and sweeps until the physics has stepped.** Never remove the old ground at the moment the new one is made (a frame without ground: players and items sank in): `staticBodies.tsx` keeps it in `outgoing` until after a step, and only rebuilds the tiles that changed (`reshape`). What does end up in rock is let out: the player by `climbOut` (nearest room first), loose things by `sunk` in `looseBodies.ts`. Check with `scripts/check-mining.mjs`, `check-dig-delay.mjs`.
- **Colours wait for shapes**: a chunk whose new shape is on its way gets no material-only remesh (`shapeOnItsWay`), or the workers are kept from the next blow; replies to blows go ahead of generated land.
- **Baked light at chunk borders** (`lightSampler`): a chunk does not know the sky over its neighbour, so on the border the light comes only from the columns standing on it, which both chunks hold. Anything new that is baked per chunk needs the same care, or it draws a straight line that looks like a hole.
- **Bodies of thrown items** (`PhysicsItem`): speed and spin are given once, in an effect: as RigidBody props they came back whenever any option changed (an inline `userData` object does that on every render), and sent resting stones flying. a stone is a hull of its own shape at `STONE_WEIGHT`; every tool is the stick's capsule plus a small stone box at each lashed slot. Thrown things leave the hand turning over; the first touch raises their angular damping (grass holds back what rolls).
- **Pickups** fly the real item (`ItemPickupFlight`: lift, arc to the hotbar, shrink) from `useItemPickup` effects (`item` or `tool`). Torches and flora-bound tools fly as their light-free (`isThumbnail`) versions: their full versions mount raw point lights. Leaf hits drop drifting leaves (ImpactFX `leaf`, low gravity) to the tree's foot.
- **Carrying a load**: `LogStore.carried` is everything in the arms (last taken = in hand, placed first; `carriedId` is kept equal to it). Q takes up the piece looked at while it fits (`loadOf`: long plank/roof board 1, short 0.5, post 2 or 1, door 3, log 6/3/2 by length; `CARRY_CAPACITY` 6); with a load, only loose pieces are taken, never a piece of a build; Q elsewhere sets the whole load down as a pile, faces up. Right click places the piece in hand and `release`s it; the walk slows up to 0.65x with the load.
- **Weight in the arms** (`interaction/logic/heldLoad.ts`, pure; tests `heldLoad.test.ts`): the load hangs on a damped spring about `LOAD_HOLD` in FirstPersonTools and is fed the view's own movement (turns, changes of speed, `hand.footfall` from the strides); heavier swings slower, longer turns slower. `underLoad` is the one place for what a load does to the body: pace, setting off and stopping, jump, stride length, tread (Walker takes `heft` in its wish, Eye in `step`/`land`). The view itself must never lag behind the mouse.
- **Leaves give way** (`flora/components/BrushDirector.tsx`, `flora/logic/foliage.ts`; tests `foliage.test.ts`): `brushed` in treeMaterials bends leaves and twigs (not trunk or limbs) round `uBrush`, the player's body, and shivers them as it passes. `leavesRound` says how thick the leaves are at a place, from a coarse map of each tree's drawn leaf cards (`TreeGeometryFactory.crown`): it slows the walk a little (`paceThroughLeaves`), rustles (`vc-audio-woodwork` kind `leaves`) and drops a loose leaf now and then. Debug: `__brush.hold = [x, y, z, stir]` puts a body there to look at from outside, `__brush.at(x, y, z)`.
- **Fades by noise** (`swapNoise` in treeMaterials) must take another pattern every frame (`airSky.w`), or they stand still as a screen of dots; leaf cards seen edge-on within 18 m fade out by how squashed their picture lies on the screen.
- **Saw, logs and building** (built fresh 2026-09, inspired by the old `saw` branch): a Flint saw is three flakes on the `edge_1..3` slots (`canSaw`, `SAW` action, push-and-draw stroke). Felled trees (`FallingTree`, userData `fallen_tree`, `fallenTreeBodies`) are kept per world where they came to rest (`FelledTreeStore`, `vc-felled-v1-<seed>:<type>`); sawing emits `vc-tree-sawn` and VoxelTerrain splits the trunk into standard 3 m wall logs (2.4 m from small trees) plus an offcut. `LogStore` is the one source for every building piece, loose/carried/placed (`LogsLayer`, `logBodies`); `kind` is log (optional `notches` none/one/both), plank, post, roof or door, all with the long axis on local +Y (boards: width +X, face +Z; lying pieces have +Z up, `pieceFrame.lyingQuat`). Q carries/sets down (`useItemPickup`), carrying slows the walk and blocks tools; `BuildPreview` draws the ghost and places on right click (`vc-log-place-request`); R/wheel steps the kind's modes (`buildModeStore`: logs lying/upright, planks flat/standing/pitched, roof pitched/flat). Snapping is pure in `building/logic/buildSnap.ts` (`building.test.ts`): pieces near a build turn square to it; a lying log aimed near a notched (or raw) end turns the corner into the nearest free course (under the crossing log if there is ground room, else over, else higher), notched pairs lock half a log, raw logs sit a full log up; along a log it stacks flush with the aimed end (over a one-notch doorway log: flush with its corner end, so a lintel bridges the doorway); posts/standing boards level their tops with a neighbour; flat boards and logs span two uprights; roof boards on a wall top lean tangent from a 0.3 m eave to the ridge between that wall and the parallel one opposite; doors stand in a doorway hinged at the nearest wall end. Placed and loose pieces persist per seed (`vc-logs-v1-<seed>`; loose ones at their physics pose, snapshotted on store change, every 8 s and on unload; a carried piece saves as set down at the player's feet). Saves are `{ gen, logs }`; when GEN_VERSION changed since (or an old bare-array save), `settleLogs` re-seats each build (touching placed logs) as one piece on the new ground via `getHeightAt`, and lifts loose logs out of risen ground (`settleLogs.test.ts`). Debug: `window.__logStore`, `window.__buildMode`.
- **The workbench** (`building/logic/workbench.ts` and `furniture.ts`, pure; `WorkbenchMesh.tsx`; tests `workbench.test.ts`): a piece of kind `bench`, always `BENCH_SIZE`, made in one go from `BENCH_BOARDS` metres of plank in the arms (one split log). `placeModeOf` (`buildModeStore.ts`) offers it first until the world has a bench, afterwards R reaches it. Each leg is as long as the ground under it asks (`feet`), the top is level, it stands on laid floors too, never on the player (`SnapInput.eye`). It is furniture: `computePlacement` hides benches from every other snap. It holds up nothing but the piece being shaped on it, a saw leaves it whole, and `reseat` cuts its legs again when the land under an old save changed. It is hollow, so whatever asks "what is looked at" must also ask `furnitureInSight`. 
- **A new kind of building piece** is one entry in `PIECES` (`building/logic/pieces.ts`: name, thickness, round or flat, modes, load, whether it is `fitted` into a wall and so carries nothing, `clings`, `sawn`, `upright`) and a mesh in `PIECE_MESHES` (`PieceMeshes.tsx`; both fail to compile without), plus its cut in `carpentry.ts`. Store, ghost, body, support, arms and hotbar ask the table: never write `kind === 'door'` where a rule is meant.
- **Furniture** (`furniture` in `pieces.ts`: size, legs, a head board; rules in `building/logic/furniture.ts`, pure): the bench and the bed. Whatever stands on its own feet is one entry with a size; placing (level, never on the player, stepping up to 0.6 m aside from what is built), gravity, body, ghost, look (`furnitureInSight`), carrying and re-seating on new land follow. Ask `furnitureOf(kind)`, never `kind === 'bench'`, unless the *work* on a bench is meant. Grass is kept short under it.
- **Bed and sleep** (`features/rest/`; tests `bed.test.ts`): cut from a log and `BED_FIBRE` handfuls of grass on the bench. Right click from a little before sunset (`isTired`), under a roof: `SleepDirector` (mounted after the Player, whose eye it moves) lays the eye on the pillow, `EyeLids` closes, and `skyClock.ahead` (celestial.ts) runs the sky on to the morning. The hour is kept per world (`state/skyPersistence.ts`, `vc-sky-v1-<seed>:<type>`, `SkyKeeper`). Move time only through `skyClock`: an angle added to the sun would leave days and nights with the wrong lengths. Play it with `node scripts/check-bed.mjs <out> <url>`; `__sleep.dusk()` brings the evening (needs `time=live`).
- **Table, stools, sitting** (`TableMesh.tsx`; `rest/sit.ts`, `SitDirector.tsx`): cut from a log; furniture made on the bench goes straight into the arms. A right click on a stool sits down: only the eye moves (SitDirector, after the Player), the body stands where it stood, the first step gets up. Lamps, plants, torches and dropped things go onto wood that is nearer than the ground (`woodAhead` in setting.ts); a torch on wood carries `held` and falls as a stick when the wood goes. What a piece says once it stands is `hint` in `PIECES`. Play it with `node scripts/check-table.mjs <out> <url>`.
- **Shelves** (`building/logic/shelf.ts`, pure; `ShelfMesh.tsx`; tests `shelf.test.ts`): cut from a plank, hung on the broad side of a wall log, post or standing board, level with a shelf beside it; it needs wood behind its middle or behind both sides, and comes down with it. It is `fitted` (carries no build), but things are set on it: `groundInReach` in InteractionHandler lets a thing down gently on wood from any angle that shows its top, on a shelf in the middle of the board. Play it with `node scripts/check-shelf.mjs <out> <url>`.
- **What lies on wood** (`PhysicsItem`, `useItemPickup`; `check-table.mjs`): loose things keep how they lie (`rotation`, saved with the place); long and flat ones are laid down flat (`turned` in InteractionHandler). Q asks for the small thing looked at before the wood behind it (`small` in useItemPickup).
- **For a wall** (`flat: true` in `MADE`: the knotted hanging, the antlers): hung without a peg, before the widest line of a round log (`setInPlace`: the upper curve of a log is still the wall). Play it with `node scripts/check-hangings.mjs <out> <url>`.
- **Windows** (`building/logic/window.ts`, pure; `WindowMesh.tsx`): cut from a plank with two lumps of glass; `holeAt` finds the hole between the pieces of a wall round what is looked at and the frame takes its size (`Placement.size`). Play it with `node scripts/check-window.mjs <out> <url>`.
- **Gables** (`building/logic/gable.ts`, pure; `GableMesh.tsx`; tests `gable.test.ts`): two from a log. `gableAt` measures what is open between the wall looked at and the undersides of the roof over it, up to a post or another gable; the outline goes with the piece (`LogData.peak`), for its mesh, ghost and body. It faces out of the house. `placeGable` puts it nowhere else. Play it with `node scripts/check-gable.mjs <out> <url>`.
- **A board aimed at a board** (`besideBoard`) goes to the nearest free place of that row, never into one that is taken.
- **Right click with a thing in hand**: ground within 3 m below the view lays it there, anything else throws it (`InteractionHandler`). A campfire is a laid stone, four sticks within 1.5 m of it and about eleven strikes with another stone; check with `node scripts/check-campfire.mjs`.
- **Setting a load down** (Q): `building/setDown.ts` looks for a place the whole load fits, ahead first, then turned and to the sides; where there is none it stays in the arms and says so.
- **Commands** (`state/CommandStore.ts`, `ui/CommandLine.tsx`): `/` opens a line in play; a command is one entry in `COMMANDS`. Flying exists only there (`/fly`); in the harness `t.fly(on)`.
- **Workbench and carpentry**: besides the built bench, a plank lying flat across two supports at least 0.4 m apart is a workbench (`benches.findBenches`, derived from placed pieces, never stored): two standing planks (legs), or two short logs (<= `SAWHORSE_MAX_LENGTH` 1.6 m) lying on their sides (sawhorses). A second standing plank aimed near a lone one snaps `LEG_SPACING` (0.9 m) from it and `pairLegs` turns both face-on across the line between them and drives them into the ground to `BENCH_HEIGHT` (0.8 m) above the higher ground (`Placement.adjust` moves/turns the first leg; too steep to pair: it just stands). Any plank aimed near a lone level leg pair becomes the top whatever its mode (`benchLegPairNear`; after two standing legs the mode is still "standing"); a flat board aimed at one of two level parallel logs lies across both (`logPairNear`: sawhorses, floor joists). Hints (`vc-hud-note`) after each bench step. A saw cuts a loose log/plank/post/roof board >= 0.9 m in half. R ignores key repeat. A carried piece aimed at a free bench top lies on it (`onBench`) and opens `CarpentryInterface` (`vc-carpentry-open`, `CarpentryStore`; right click on the bench reopens it). Cuts are pure rules in `logic/carpentry.ts`: from a log, wall logs (notch formation x whole/halves/thirds), posts, tall/short planks, roof boards, a door; from a plank, short planks, a roof board. Axe to hew/notch/split, saw to cut lengths (any owned custom tool counts), a door costs a hinge pair and a log >= 1.85 m. Products drop loose on the bench. Doors are kinematic bodies swinging about their hinge edge (`open`, `swing`), toggled by right click (`useBuildPiece.tryUseBuildPiece`). Notched logs use `pieceGeometry.buildNotchedLogGeometry` (two draw groups: bark, cut wood) and the stick shader with `uSpin` 0 (every STICK_SHADER consumer must set `uSpin`: 1 spins round pieces about their length, 0 for boards and notched logs; a spun board left its bark strip and collider behind).
- **Building sketches** (`src/ui/grove/Sketchbook.tsx`, `SketchbookStore`): an old worn sheaf of drawings the player carries, not a blueprint: eight pages (bench, what the bench makes, notched corners, a doorway, posts on a slope, roof, hinges and door, what holds and what falls) with three numbered notes each. Seven drawings are ink-and-wash images in `src/assets/sketches/` generated by Codex image generation from harness screenshots of the real pieces (`scripts/sketches/`: steps, prompts, `make-sketches.sh`; paper mapped to white so they multiply onto the page); the last page is an SVG diagram (`Log`, `Box`, `iso`, `sk-ink` wobble filter). J toggles it (arrows / A D turn pages, Esc closes), the pause screen has a button, the controls list has a row, and the first wood picked up shows a one-time hint (`vc-sketch-hint-v1`). While open it blocks movement and pointer lock like the other menus. Update its pages when building rules change. Posts are plain squared timber (a stub tenon on top read as a notch).
- **Gravity** (`building/logic/support.ts`, `building.test.ts`): a placed piece must be held by the ground or by supported pieces below it: an upright piece by its foot; a lying piece under its middle (within 6% of its length) or on both sides of it (held at one end it tips); roof boards and doors by any contact; doors carry nothing. `supportedSet` grows support up from the ground to a fixed point; ground comes from the terrain colliders (`groundProbe.makeGroundProbe`, so digs count; tolerance 0.25 m). BuildPreview checks the ghost against the cached supported set (orange ghost = nothing holds it) and an unsupported placement is let go as a loose, falling piece. Taking a placed piece away (Q) runs `collapseUnsupportedNear` within 8 m: everything no longer held falls. Nothing collapses on world load. Posts snap one wall span apart (`POST_SPACINGS` 2.5/1.9 m, square to the first) and level as a group (sinking the new one or driving the group down); a log laid on a post spans to the level post opposite, and the second pair of sills crosses the first half a log up; a log on bare ground rests on the highest ground under it (on a steep slope it is held at one end only and falls: build on posts). Corner logs may bed 0.6 r into soil. Debug: `window.__buildSupport` (isHeld, supportedSet, holdersOf). Harness scenarios `hut` (a cabin built through the real placement path, ids on `window.__hut`) and `workbench` (loose planks and short logs, `window.__live(id)` for their settled positions; `src/testing/buildHut.ts`).
- **Copper, the pouch and the fire**: `MaterialsStore` (copper, hinges; `vc-materials-v1-<seed>`, bound in LogsLayer, erased with the world) holds things never held in the hand. Veins are thin noise sheets in stone/mossy stone/terracotta from 1.5 m under the land (`TerrainService.landOver`: also asked 2.5 m up the slope, so cliffs show them; `logic/copperVeins.ts`; not in the voxels, so no GEN_VERSION). The mesher bakes how strong the vein is into the fourth number of `aLightColor` (stride 4), and `copperVein` in TriplanarShader draws it as green crust with lumps of metal, so caves, cliffs and pits show it. A DIG asks `Prospect.strike` at the face that is seen, never in the air before it, and green rock gives a nugget within `GREEN_BLOWS`: chance near a vein, and after `DRY_SPELL` blows into deep rock with nothing, a nugget all the same; notes say where to look. What comes of it is made on the stump like everything else: entries of `MAKINGS` with `beaten: true` (a stone, which is kept, and a fire burning within `BY_THE_FIRE`): two nuggets are hinges (into the pouch: `gives` may be a `MaterialId`), three a **blade** (`ItemType.BLADE`), four a **bell** (`bell.ts`: rung with a click, wolves go, a rootling may come). Three things on offer say themselves what they are for (`tellsItself`), without the paper. The fire itself takes no clicks for copper; it only says where to go. It goes on a stick wherever a flint goes, except on a saw: ask `isEdge(item)` (`CraftingData.ts`), never `=== ItemType.SHARD`, when the question is "does it cut". Checks: `scripts/check-copper.mjs <out> [seeds]`, `scripts/check-hinges.mjs <out> <url>`, `scripts/check-blade.mjs <out> <url>`.
- **What a blow strikes** (`raycastUtils.ts`): materials stand on the corners of the grid. Ask `sampleMaterialAtWorldPoint` (nearest solid corner) and, for copper, `oreAtWorldPoint`, never the rounded-down place: that read air behind ceilings and half the walls, and four green spots in ten could not give copper. Tests: `greenRock.test.ts`; `node scripts/check-green.mjs <url> <out> [seed:TYPE ...]` digs with real clicks after Continue and belongs to every release.
- **Weather and shelter** (the reason to build): `WeatherDirector` cycles clear (25-45 min) / gathering / rain (1.5-3 min, three showers in four light, too light to put a fire out: `showerStrength`) / clearing and writes `uOvercast`/`uRain` (sky greys, clouds thicken, sun softens, open ground gets wet, `RainFX` streaks, rain bed + taps in ProceduralAmbience). `isSheltered()` (features/environment/logic/shelter.ts) = placed log/plank or rock straight above. `DousingDirector`: fires and placed torches in the open go out after ~25 s of rain (hiss, steam; fire leaves 2 sticks + stone, torch a stick); covered ones keep burning. In water both go out at once, and kindling there cannot be lit. Debug: `window.__weather.set('rain')`.
- **Strike timing** (FirstPersonTools + useTerrainInteraction): a press starts the swing (wind-up, blow, recover; styled per action CHOP/DIG/SMASH) and the hit is applied `STRIKE_CONTACT_MS` later, when the blow lands; one strike per press. The swing rotates about screen axes around a grip near the handle butt (adding to the pose's Euler angles turned about the wrong axes). Freeze a phase with `window.__vcSwingHold = { t, style }`.
- **Instanced orientation bases must be right-handed** (`bitangent = cross(tangent, up)` for `mat3(tangent, up, bitangent)`). A mirrored basis turns meshes inside-out; ground items are DoubleSide, so they still drew, lit from inside, and read as dark holes in the grass.
- **CSM `main()` is inlined** into three's main: never `return;` early in a CSM shader (the vertex path then never writes gl_Position, the fragment path never writes the colour). Use if/else. Enforced by `src/tests/csmShaderRules.test.ts`.
- **CSM `csm_AO`** is the occlusion *amount* (`indirectDiffuse *= 1 - csm_AO`), not visibility. Writing an AO map value (1 = open) straight into it removed all sky light from shadowed terrain (black shadows).
- **GLSL `smoothstep`**: edges must satisfy edge0 < edge1 (reversed or equal edges are undefined and can produce NaN). For a falling ramp write `1.0 - smoothstep(lo, hi, x)`. Also guard `atan(y, x)` at (0,0) and `normalize()` of possibly-zero vectors.

### Water (reworked 2026-09)

- Geometry (`generateWaterSurfaceMesh`): shared-vertex grid over the wet area = sea cells flood-filled across connected columns whose terrain top is below `WATER_LEVEL`, dilated one cell. Inland pits and roofed caves stay dry.
- Shading (`WaterMaterial.tsx`): one material per water chunk (clones share one program). Each gets the height of its own bed (`waterBedTex`: the first ground below the sea's level, so rock the player sets over the sea does not dry the water under it; under *natural* overhangs the generator still makes no sea: that needs a rule that keeps caves dry, and a GEN_VERSION) as a half-float seabed texture, so the shader knows true depth: shoreline fade at depth 0, turquoise-to-deep colour, animated shore foam, discard where depth <= 0. Camera/fog uniforms are shared objects updated once per frame.
- Surface (2026-09-26): reflects the real sky gradient + clouds (`uSkyTop`/`uSkyBottom` shared from SkyDomeRefLink), dimmed toward the horizon (stands in for the far shore); wind-gust ripples fade with distance; rain rings from `uRain`; see-through by light path length (deeper or lower angle hides the bed). Blending gives `fresnel*sky + (1-fresnel)*(body + bed*transmittance)`.
- River current (`logic/waterFlow.ts`): every column knows its signed distance to the river (`columnInfo().river`), so the flow runs along the perpendicular of its gradient. A 9x9 per-chunk flow texture (every 4 m; direction + strength, fading to the valley rim, none in open sea or deeper than ~5 m) drives streaked ripples and foam flecks advected downstream with two phase-shifted copies. Pure function of world position: chunk borders agree (`waterFlow.test.ts`). The direction is consistent along a river but not tied to downhill (all water is at sea level).
- **Under water** (`core/render/underWater.ts`, in the light pass of the picture while `uWet` is 1): what the water takes and gives back (`WATER_BODY_GLSL`, from the clear sea to a river with `silt`, `riverSilt`; the surface uses the same numbers from above), sunlight gathered by the real waves on the bed (`webOn`, also used by the water shader for a bed seen from the bank; none under clouds), and shafts. Whether the eye is under water is `terrainRuntime.depthOfEye` (a dry cave under a lake is not). From below, the surface shows the world above in a window and mirrors the bed outside it (`under` in waterShader; waves read through `smoothWaves`, or their map's squares show on its rim).
- **The copy water looks through** (`sceneBehind`): taken by `beforeWater`, the `onBeforeRender` of every *mesh* of water. The WebGPU renderer never calls a material's hook: hung there, rivers lost their mirrored banks and their bed without an error (`csmShaderRules.test.ts`).
- **The current's ripples** (`currentSlope`): each point of the flow map draws its own patch measured from itself, and neighbours melt together. Measured from the middle of the world, the least turn of the current shears them into saw teeth.
- **Weed on the bed**: a flower kind with `wet: true` (`form: 'ribbons'`), 0.7 to 7 m down, never above the surface; `Flower.drawn` is the way and strength of the current there, and `WET` in FlowerField bends it.
- Touch ripples: `addWaterRipple(x, z, strength)` (`core/graphics/waterRipples.ts`, 8-source ring buffer) from wading/landing (Player) and items entering water (PhysicsItem, plus ImpactFX `water` droplets). Debug: `window.__waterRipple(x, z, s)`.
- Debug: `window.__waterDebug(n)` (1 depth, 2 seabed bound, 3 contour stripes, 4 river current, 0 normal); `window.__vcDebug.teleport(x,y,z)` / `.look(yaw,pitch)` for browser checks without pointer lock.
- Vite's file watcher misses edits on external volumes: restart `npm run dev` after edits when running from /Volumes.

## Critical Constants (src/constants.ts)

```
CHUNK_SIZE_XZ = 32, CHUNK_SIZE_Y = 128, PAD = 2
ISO_LEVEL = 0.5 (density threshold)
RENDER_DISTANCE = 3 (49 chunks max)
WATER_LEVEL = 4.5

Light Grid (GI):
LIGHT_CELL_SIZE = 4 (each cell = 4×4×4 voxels)
LIGHT_GRID_SIZE_XZ = 8, LIGHT_GRID_SIZE_Y = 32 (2048 cells/chunk)
LIGHT_PROPAGATION_ITERATIONS = 6
LIGHT_FALLOFF = 0.82, SKY_LIGHT_ATTENUATION = 0.15 (retained per SOLID cell; air passes sky light fully)
```

Changing these breaks mesher output dimensions and worker communication. Light grid dimensions must divide evenly into chunk size.

## The web preview

Cloudflare Pages project, open only with its link: `functions/_middleware.js` wants the secret `PREVIEW_KEY` or `FRIEND_KEY` (as `?key=`, then a cookie) in front of every file, and stays shut without them. Two keys, so that the link given to others can be shut alone.

**The game's diary** (`core/log/gameLog.ts`, `functions/log.js`; the store is bound in `wrangler.toml`, which stays out of the public repository: `git show web-preview-N:wrangler.toml`): errors, how smoothly it runs, blows into rock and what the player types after `/bug` go from the published game to a store on Cloudflare (KV `LOGS`, kept 30 days). Read it first when something is reported: `node scripts/read-logs.mjs [how many] [--errors]`. `note(what, detail)` adds a line; never put anything about the person in it. Off in dev and test mode (`?log` turns it on). Settings tells the player about it: keep that true.

## Debug Flags

- `?debug` - Enable Leva debug panels (sun, shadows, fog controls, GI toggle)
- `?mode=map` - Biome/map debug view (`&world=FROZEN|LUSH|CHAOS|SKY_ISLANDS`, `&scale=N` metres per pixel, `&seed=N`)
- `?normals` - Normal material for geometry inspection
- `?profile` or `localStorage.vcProfiler = "1"` - Enable FrameProfiler with spike detection
- `?benchmark` or `?benchmark=N` - Run FPS benchmark for N seconds (default 5s), reports pass/fail against 40 FPS threshold
- `?nocolliders` - Disable all terrain colliders (physics debugging)
- `?nosim` - Disable simulation worker (performance isolation)
- `localStorage.vcDebugPlacement = "1"` - Vegetation placement debug
- `window.__chunkDataManager.getStats()` - View chunk cache stats (total, dirty, pending persistence, memory MB)
- `window.__fpsBenchmark.start()` - Manually trigger FPS benchmark from console
- `window.__fpsBenchmarkResult` - Access last benchmark results (avgFps, minFps, p1Fps, passed)
- `window.__audioManager.getStats()` - View audio pool stats (totalSounds, totalInstances, activeLoops, categories)

**GI Tuning**: uGIEnabled (0/1 toggle), uGIIntensity (multiplier, default 1.0: baked open-sky light is ~1.0, so albedo is neutral in the open and darkens in enclosed spaces) accessible via debug panel.

## Key Invariants

See `AGENTS.md` for the complete list. Most critical:

1. **Chunk data ownership**: ChunkDataManager is the single source of truth. Always use `chunkDataManager.getChunk(key)` to access chunk data. Never mutate chunk data directly - use `markDirty()` or `modifyTerrain()`.
2. **Collider throttling**: Trimesh creation causes 10-30ms stalls. Always use `colliderEnableQueue`.
3. **Lit shaders**: go through `litMaterial`. Never redeclare `normal`, `vNormal`, `vViewDir`, or `vViewPosition` in them.
4. **Material channels**: Mesher outputs matWeightsA-D bound in ChunkMesh.tsx. Shader expects this structure.
5. **Held item poses**: Never edit HeldItemPoses.ts directly - use in-game pose tooling. The tool is the dev-server endpoint `POST /__vc/held-item-poses` ({ kind: 'stick'|'stone'|'both'|'flora'|'shard', <kind>: { xOffset, y, z, scale, rotOffset } }); it rewrites one entry (single-line or multi-line) and keeps a `.bak`.
6. **Point light caps**: MAX_LIGHTS_PER_CHUNK = 8 to avoid React overhead.
7. **Light grid order**: Light grid generated BEFORE meshing in terrain.worker.ts. Mesher samples grid to bake per-vertex colors.
8. **Item visual consistency**: ItemGeometry.ts is the single source of truth for all item geometry, colors, and materials. Never define item visuals elsewhere.
9. **Item shader consistency**: GroundItemShaders.ts defines all item shaders (STICK, ROCK, SHARD, FLORA; torches use TorchModel). When adding visual detail to items, update the shader here - never copy shader code to individual components. All consumers (UniversalTool, GroundItemsLayer, LuminaFlora) must use both `vertex` AND `fragment` properties.
10. **Audio centralization**: AudioManager (src/core/audio/AudioManager.ts) is the single source of truth for all audio playback. NEVER call `new Audio()` or play sounds directly. Always dispatch `vc-audio-play` events. Sound definitions live in soundRegistry.ts. Only exception: 3D positional sounds (campfire `FireSound` in PhysicsItem.tsx) use drei `<PositionalAudio>` with the camera's AudioListener, since AudioManager has no spatialization. Ambient loops use dedicated elements, separate from the one-shot pools.

## Logging Best Practices

**Profile-only logging**: Console logs can cause significant performance overhead, especially in hot paths. Gate all timing/debug logs behind `?profile` URL param:

```typescript
// In React components - use shouldProfile()
const shouldProfile = () => typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).has('profile');

if (shouldProfile()) {
  console.log(`[Component] Operation took ${duration.toFixed(1)}ms`);
}

// In workers - check profileMode flag (set via CONFIGURE message)
let profileMode = false;
const profile = (label: string, fn: () => void) => {
  if (!profileMode) { fn(); return; }
  const start = performance.now();
  fn();
  const duration = performance.now() - start;
  if (duration > 1) console.log(`[worker] ${label}: ${duration.toFixed(1)}ms`);
};
```

**Never add console.log calls** that run every frame or on every chunk. Use `?profile` for performance debugging.

## Common Pitfalls

- `Array(n).fill(obj)` creates shared references - use `Array.from({length:n}, () => new Obj())`
- React StrictMode mounts effects twice - store timeout IDs in refs
- If `ShaderMaterial` has `fog=true`, must provide fogColor/fogNear/fogFar uniforms
- Ground items need original stride-8 data for interaction, not just optimized render buffers
- **React state batching**: Multiple `setState` calls per frame cause multiple reconciliations. Use batched update queues flushed once per frame (see `VoxelTerrain.tsx` `flushVersionUpdates`)
- **Version adds vs increments**: When adding new chunks to `chunkVersions`, use `queueVersionAdd` (sets value). `queueVersionIncrement` only works on existing entries

## Testing

Tests focus on math kernels (mesher, noise) and state logic. Located in `src/tests/`.

```bash
npm run test:unit    # Run all tests
```

### Testing Strategy

**Unit Tests (Vitest)**: Test pure math kernels, data structures, and logic functions.
- **When to use**: Mathematical operations, data transformations, store logic
- **Limitations**: Cannot test browser APIs (Audio, window events), React/R3F integration, or initialization-dependent singletons

**Integration Tests (Browser)**: Test systems that require DOM, browser APIs, or app initialization.
- **When to use**: Audio playback, event systems, singleton initialization, React component mounting
- **Method**: `npm run scene` (test mode; see "Seeing the game"), or `?test=<scenario>` in a live browser

### Audio System Testing

The AudioManager is a singleton that initializes on app mount and uses browser-native `HTMLAudioElement` and `CustomEvent` APIs. **It cannot be tested with Vitest** because:

1. **Singleton initialization**: `audioManager.initialize()` is called in `App.tsx` useEffect. Unit tests don't mount the app.
2. **Browser APIs**: Requires `new Audio()`, `window.addEventListener`, and `window.dispatchEvent`.
3. **Type imports**: `import type` vs value imports affect runtime but don't cause test failures.

**Testing approach**:
1. **Type errors**: Caught by `npm run build` (TypeScript compilation)
2. **Import errors**: Only caught at runtime in browser (e.g., `SoundCategory` must be value import, not type import)
3. **Event system**: Test by triggering audio events in-game and verifying console logs / audio playback

**Smoke test checklist** (after implementing audio features):
```bash
npm run build        # Verify TypeScript compilation
npm run dev          # Start dev server
# In browser:
# 1. Check console for "[AudioManager] Initialized with N sounds"
# 2. Trigger digging action (verify dig sounds play)
# 3. Hit rock with rock (verify rock_hit plays)
# 4. Place torch (verify fire_loop starts)
# 5. Open browser DevTools console, verify no import errors
```

**Common audio pitfalls**:
- **Type-only imports**: `import type { SoundCategory }` fails at runtime if used as a value. Use `import { SoundCategory }` for enums/values.
- **Pool size**: Too small = overlapping sounds cut off. Too large = memory waste.
- **Event naming**: Custom events must match exactly (`'vc-audio-play'`, not `'audio-play'`).
- **Initialization order**: AudioManager MUST initialize before any audio events are dispatched.

## Project Subagents

These agents exist for this project. Spawn one only when the user asks for it (or for delegation); otherwise use Read/Grep directly.

| Agent | Helps with |
|-------|-----------|
| **root-cause-analyst** | A deep investigation of an error or broken behaviour, before any fix |
| **shader-debugger** | GLSL compile errors, shader artifacts, CSM integration |
| **docs-sync** | Syncing CLAUDE.md / AGENTS.md after a significant change |
| **test-architect** | Regression or coverage tests after a hard fix or a finished feature |

When an agent runs, relay what matters from its result: its output is not visible to the user.

## Detailed Engineering Guidance

See `AGENTS.md` for:
- Complete list of known pitfalls with code pointers
- Debug workflows and verification checklists
- Performance optimization details
- Worklog of recent changes
- If you notice important refactoring opportunities while doing other changes, make a note of them here for the future.

## Refactoring Opportunities

### Crafting System Enhancements (Identified 2026-01-04)

1. ~~**Ground Item Shader Consistency**~~: RESOLVED (2026-01-05) - All item shaders now centralized in `GroundItemShaders.ts` with both vertex and fragment shaders. UniversalTool, GroundItemsLayer, and all rendering contexts use the same shaders.

2. **Material Variant Persistence**: `StoneMesh` and `ShardMesh` now accept `variant` and `seed` props for material variety (obsidian, basalt, sandstone, clay), but item instances don't store this data. To make harvested items retain their biome-specific appearance:
   - Extend `ItemType` or create item metadata in `InventoryStore`
   - Store variant/seed when item is picked up
   - Pass stored values to mesh components

3. **GI Light Query System**: Tools currently use standard Three.js lighting. To integrate with the voxel GI system:
   - Expose `lightGrid` data from `ChunkDataManager` at runtime
   - Create a `sampleLightAtPosition(worldPos)` utility
   - Pass sampled light color to tool shaders
   - This would make tools respond to cave/surface lighting like terrain does

4. **Recipe System Formalization**: Recipes in `CraftingData.ts` are defined but loosely enforced. Consider:
   - Adding a `validateRecipe(attachments)` function
   - Showing recipe hints before all ingredients are attached
   - Supporting partial recipe matching for guidance

## Known Bugs

Resolved in the 2026-09 rework (kept here so they are not reintroduced):
- FractalTree never growing: RootHollow memoised on a fresh `position` array each render, restarting the 10s timer forever. Key memos on scalar coordinates.
- Root Hollow persistence: restored hollows persist in GroveStore (per seed); interrupted charging completes the restoration.
- Digs/builds never saved: `markDirty` must receive voxel indices (`TerrainService.brushVoxelIndices`).

Also resolved (2026-09, second pass):
- Chunk-border shading seams: normals are smoothed over a non-rendered one-cell border band, and the material/cavity blend kernel shrinks to radius 1 next to border planes (`src/tests/chunkSeams.test.ts`).
- Water through caves/pits: the water sheet is built only over sea-level water cells (dilated one cell, merged into rectangles) instead of a chunk-wide quad.
- Grass floating over digs: REMESH rebuilds the grass height/material/normal/cave textures; BladeGrassLayer swaps textures in place instead of recreating its material.
- Felled trees returning: persisted as `'tree'` ground-pickup records keyed by position (`src/state/pickupKeys.ts`). Also: ChunkDataManager had no listener set for `chunk-generated`, so `on()` silently dropped the subscriber and no saved pickup (sticks, stones, flora, trees) re-applied on reload; `on()` now creates sets on demand. A felled tree leaves a stump (`chunk.felledStumps`, player-owned; `FelledStumpLayer` + `felledStump.ts`: the species' trunk base and root flares cut at knee height, ring-textured cut face).
- LuminaFlora shared uniforms: per-flora seed is a vertex attribute (`aSeed`); time comes from sharedUniforms.
- Production builds generated no terrain: the terrain worker was constructed from a URL variable, so Vite never bundled it (see Worker construction above).
- Crouch was on Ctrl (Ctrl+W closed the tab); it is now Z. Crouching keeps the feet planted and won't stand up under a ceiling.
- Log depth removed (`logarithmicDepthBuffer: false`): fog ends ~100m, so standard depth with near 0.1 is precise enough, and early-Z works again. Never write gl_FragDepth in custom shaders.

## Known Limitations

- Sharp terrain crests seen at grazing angles show a voxel-scale zig-zag silhouette (one Surface Nets vertex per cell). Fix idea: a constrained vertex relaxation pass in mesher.ts (move vertices toward the neighbour average, then re-project onto the isosurface along the gradient).

## Future Features (TODO)

### Sacred Grove Ecosystem
The drained zone, the hollow's oak and the healing of the land around it exist (see "Healing land"). Animals are drawn to it, and each of the first five hollows gives a gift (`grove/gifts.ts`).
