# Hyperreal renderer: plan and state

Goal (2026-12-23): the game should look photographic and still run in the
browser. The same day he added WebGPU to the goal. Look targets are Codex
(gpt-image-2) re-renders of in-game captures:
`node scripts/hyperreal/make-targets.mjs shots|targets` -> `output/refs`, `output/targets`.

Gameplay, world generation, physics and saves stay as they are. What changes is
everything between the world data and the pixel.

| # | Part | What | State |
|---|------|------|-------|
| 1 | Light | Physically based sky, environment light, automatic exposure, 3 shadow cascades + sky occlusion map | done (WebGL) |
| 2 | Air | One aerial perspective for every material; shaded air under trees | done (WebGL) |
| 3 | Ground | Photo-scanned layers | done (WebGL) |
| 4 | Far land | Real terrain to 2 km, tree cards to ~800 m | done (WebGL) |
| 5 | Grass | One field of blades to 110 m | blades done; ferns, flowers, litter to do |
| 6 | Trees | Scanned bark and leaves, full crowns, individuals per kind | done (WebGL) |
| 7 | Water | Wave spectrum, refraction, traced banks, sky reflection | done (WebGL); wet sand to do |
| 8 | WebGPU | Move to WebGPURenderer + TSL, WebGL2 as its fallback | trial first |
| 9 | Image | Temporal anti-aliasing, contact shadows, film response | after 8 |
| 10 | Things | Wood, stone, tools, cabin, creatures, cave, rain, night | after 8 |
| 11 | Speed | Frame budget per preset, compressed textures, load time | ongoing |

## WebGPU (8)

- One set of shaders in TSL, never a WGSL and a GLSL copy: three.js builds both from it.
- No new GLSL from here on, except to fix a fault.
- What cannot come along: `ShaderMaterial`, `three-custom-shader-material`, the
  `ShaderChunk` patches (`shaderPatches.ts`), `postprocessing`, `n8ao`, raw GL calls
  (`airBlock.ts`, `sceneBehind.ts`, `ExposureMeter.ts`).
- What it is for: blades and trees chosen by compute and drawn indirectly, so
  their number no longer costs CPU or vertex work outside the view.
- The old renderer stays the default until the new one draws every scenario at
  least as well and as fast.

Every step: same scene, same seed, before/after next to the target, `npm run scene -- all`.
