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

Story and progression follow `THE_KEEPERS_PATH.md`.

| # | Part | What | State |
|---|------|------|-------|
| A | Story | Hollows ask for more each time; a verse for each one woken; the Book of the Grove | next |
| B | Land heals | Grass, flowers and birds return around each woken hollow, for good | to do |
| C | Gifts | Each hollow gives an ability you choose (stride, night-sight, deep sense, soft step) | to do |
| D | Making | Resin and fibre; lantern, offering bowl, rope | to do |
| E | Home | The Keeper's Hearth: where you wake, store and read; grows with the story | to do |
| F | The Weave | Wayshrines on hilltops, threads of light between woken hollows, the Heart as the ending | to do |
| G | Land | Rivers that run downhill, eroded valleys and scree, cliffs, lakes, landmarks to walk toward | to do |
| H | Life | Animals with needs and daily habits, more kinds per land | to do |
| I | Logic | One table of what each thing is and can do, instead of checks spread over files | to do |
| J | Creative | Free building beyond the hut: more pieces, shaping, decoration | to do |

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
