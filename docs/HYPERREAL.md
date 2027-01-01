# Hyperreal renderer: plan and state

Goal (2026-12-23): the game should look photographic and still run in the
browser. WebGPU is part of the goal. Look targets are Codex
(gpt-image-2) re-renders of in-game captures:
`node scripts/hyperreal/make-targets.mjs shots|targets` -> `output/refs`, `output/targets`.

Later that day the goal grew from the picture to the whole game: better land,
better logic, more to create, a better story and progression. The parts are below
("The whole game"). Saves keep loading: a change to land generation bumps
`GEN_VERSION`, builds settle on the new ground (`settleLogs`).

## The picture

| # | Part | What | State |
|---|------|------|-------|
| 1 | Light | Physically based sky, environment light, automatic exposure, 3 shadow cascades + sky occlusion map | done |
| 2 | Air | One aerial perspective for every material; shaded air under trees | done |
| 3 | Ground | Photo-scanned layers | done |
| 4 | Far land | Real terrain to 2 km, tree cards to ~800 m | done |
| 5 | Grass | One field of blades to 110 m | blades and flowers done; ferns and the wood's floor done |
| 6 | Trees | Scanned bark and leaves, full crowns, individuals per kind | done |
| 7 | Water | Wave spectrum, refraction, traced banks, sky reflection | done; wet sand to do |
| 8 | WebGPU | WebGPURenderer for everyone, WebGL 2 as its fallback | done; next: blades and trees chosen on the graphics chip |
| 9 | Image | Temporal anti-aliasing, contact shadows, film response | done (`core/render/picture.ts`) |
| 10 | Things | Wood, stone, tools, cabin, fire, creatures, cave, rain, night | done but for the cave |
| 11 | Speed | Frame budget per preset, compressed textures, load time | presets differ now; load time to do |

## The whole game

A sandbox first: explore, find things, make better things, reach further. Not a
story game; the lore is short, fun and optional (`THE_KEEPERS_PATH.md` holds it).

| # | Part | What | State |
|---|------|------|-------|
| A | Creatures | Realistic animals up close: anatomy, fur, feathers, scales, eyes, weight in the walk; more kinds per land; needs and daily habits | in work |
| B | Discovery | Landmarks to walk toward, rare finds, places worth entering, a journal of what you have met | field notes done: a page for every animal and flower, filled in by watching them; rings of standing stones on open hilltops, with small old things to find at their feet; more landmarks and rare finds to do |
| C | Progression | Materials that open the next tool, tools that open the next place; gifts from woken hollows | gifts done (soft step, night eyes, strong back, far sense, friend of the river); flint, copper, bronze: tin from the brooks, melted in the kiln, opens geodes deep in the caves, whose crystals make a sun-catcher; what crystals open next to do |
| D | Land | Rivers that run downhill, eroded valleys and scree, cliffs, lakes, landmarks | done (lakes to do; first landmarks stand) |
| E | Creative | Free building beyond the hut: more pieces, shaping, decoration | begun: windows, bed, table, stools, shelves, stairs, a nest box for birds, things to hang on a wall; more pieces to do |
| F | Land heals | Grass, flowers and animals return around each woken hollow, for good | done: 48 m in 8 minutes, in every land; deer, boars, birds and the fox come to it from afar |
| G | Logic | One table of what each thing is and can do, instead of checks spread over files | to do |
| H | Lore | Hollows ask for more each time; a page for the book from each; the Heart at the end | done: `features/heart`; after the fifth hollow lights wander among the stars, the first sign of visitors (to come) |
| I | Living world | Every creature and plant has needs, affects others, and is something the player can notice or use: food web, seeds, pollination, grazing, cover, water; weather and felling have consequences | begun: thirst, food, shelter, alarm; a fox that hunts; flowers that butterflies feed on and spread. grass that is eaten short and trodden into trails, and grows back; young trees from seed that birds and wind carry and deer bite back. Woods have a floor of their own: thin tufts, fallen leaves, moss, ferns, bluebells and anemones, and it turns back to meadow where trees are felled. Land heals around a woken hollow. Wolves in the cold; a pike, and weed that hides the small fish from it |
| J | Physics | One step at a time, each tuned before the next: weight of carried and thrown things, rolling, floating, plants and branches that give way | trees fall, pickups have weight; things float, drift with the river or sink, and stones and tools have their own shape and weight, tumble when thrown and come to rest; a load swings in the arms, leaves give way, a rope holds a climber |

## Cave mouths

Done (`terrain/logic/caveMouths.ts`, tests `caveMouths.test.ts`, scene `mouth`, `&which=1` for the next one). Some 5 to 12 in
1.5 x 1.5 km of three worlds: a dark arch where rock comes out of a slope, level ground before it, a passage of 8 to 40 m that
comes out on the floor of a real tunnel. The test walks every one of them through the generated land: floor, headroom, no pits, no trees.

- **No new GEN_VERSION**: land without a mouth is the same to the last voxel (golden test), so digs, builds and felled trees stay valid.
  In a world begun earlier the mouths near anything of the player's stay shut for good (`state/openMouths.ts`).
- What they need: a face that rises 6 m within 6 m by the real ground (with its bumps, not the smooth column), nothing in view on the
  way up, 45 m of cave behind, a roof from 5 m in. Where another tunnel runs right under the passage its floor is laid in rock.
- Left for later: a dark spot in the far land, broken blocks at the foot, a page in the field notes.

## WebGPU (8)

- One set of shaders: the game's GLSL text, turned into TSL at load by `core/gpu/glsl.ts`. Never a second copy.
- What it is for: blades and trees chosen by compute and drawn indirectly, so
  their number no longer costs CPU or vertex work outside the view.
- Every scenario draws on both paths. The fallback costs about twice as much per frame on an M1 Max.

Every step: same scene, same seed, before/after next to the target, `npm run scene -- all`.
