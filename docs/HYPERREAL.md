# Hyperreal renderer: plan and state

Goal (2026-12-23): the game should look photographic and still run in the
browser. The same day he added WebGPU to the goal. Look targets are Codex
(gpt-image-2) re-renders of in-game captures:
`node scripts/hyperreal/make-targets.mjs shots|targets` -> `output/refs`, `output/targets`.

Later that day the goal grew from the picture to the whole game: better land,
better logic, more to create, a better story and progression. The parts are below
("The whole game"). Saves keep loading: a change to land generation bumps
`GEN_VERSION`, builds settle on the new ground (`settleLogs`).

## The picture

| # | Part | What | State |
|---|------|------|-------|
| 1 | Light | Physically based sky, environment light, automatic exposure, 3 shadow cascades + sky occlusion map | done (WebGL) |
| 2 | Air | One aerial perspective for every material; shaded air under trees | done (WebGL) |
| 3 | Ground | Photo-scanned layers | done (WebGL) |
| 4 | Far land | Real terrain to 2 km, tree cards to ~800 m | done (WebGL) |
| 5 | Grass | One field of blades to 110 m | blades done; ferns, flowers, litter to do |
| 6 | Trees | Scanned bark and leaves, full crowns, individuals per kind | done (WebGL) |
| 7 | Water | Wave spectrum, refraction, traced banks, sky reflection | done (WebGL); wet sand to do |
| 8 | WebGPU | Move to WebGPURenderer, WebGL2 as its fallback | every scenario draws (`?gpu`); fallback checked in meadow and shore; not the default yet |
| 9 | Image | Temporal anti-aliasing, contact shadows, film response | done (`core/render/picture.ts`) |
| 10 | Things | Wood, stone, tools, cabin, creatures, cave, rain, night | night, rain, cave light done |
| 11 | Speed | Frame budget per preset, compressed textures, load time | ongoing |

## The whole game

A sandbox first: explore, find things, make better things, reach further. Not a
story game; the lore is short, fun and optional (`THE_KEEPERS_PATH.md` holds it).

| # | Part | What | State |
|---|------|------|-------|
| A | Creatures | Realistic animals up close: anatomy, fur, feathers, scales, eyes, weight in the walk; more kinds per land; needs and daily habits | in work |
| B | Discovery | Landmarks to walk toward, rare finds, places worth entering, a journal of what you have met | to do |
| C | Progression | Materials that open the next tool, tools that open the next place; gifts from woken hollows | to do |
| D | Land | Rivers that run downhill, eroded valleys and scree, cliffs, lakes, landmarks | to do |
| E | Creative | Free building beyond the hut: more pieces, shaping, decoration | to do |
| F | Land heals | Grass, flowers and animals return around each woken hollow, for good | to do |
| G | Logic | One table of what each thing is and can do, instead of checks spread over files | to do |
| H | Lore | Hollows ask for more each time; a page for the book from each; the Heart at the end | asking and book done, the Heart to do |

## WebGPU (8)

- One set of shaders: the game's GLSL text, turned into TSL at load by `core/gpu/glsl.ts`. Never a second copy.
- What cannot come along: `ShaderMaterial`, `three-custom-shader-material`, the
  `ShaderChunk` patches (`shaderPatches.ts`), `postprocessing`, `n8ao`, raw GL calls
  (`airBlock.ts`, `sceneBehind.ts`, `ExposureMeter.ts`).
- What it is for: blades and trees chosen by compute and drawn indirectly, so
  their number no longer costs CPU or vertex work outside the view.
- The old renderer stays the default until the new one draws every scenario at
  least as well and as fast.

Every step: same scene, same seed, before/after next to the target, `npm run scene -- all`.
