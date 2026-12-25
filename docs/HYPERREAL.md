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
| C | Progression | Materials that open the next tool, tools that open the next place; gifts from woken hollows | gifts done (soft step, night eyes, strong back, far sense, friend of the river); the chain of materials and tools to do |
| D | Land | Rivers that run downhill, eroded valleys and scree, cliffs, lakes, landmarks | done (lakes to do; first landmarks stand) |
| E | Creative | Free building beyond the hut: more pieces, shaping, decoration | to do |
| F | Land heals | Grass, flowers and animals return around each woken hollow, for good | done: 48 m in 8 minutes, in every land; deer, boars, birds and the fox come to it from afar |
| G | Logic | One table of what each thing is and can do, instead of checks spread over files | to do |
| H | Lore | Hollows ask for more each time; a page for the book from each; the Heart at the end | asking and book done, the Heart to do |
| I | Living world | Every creature and plant has needs, affects others, and is something the player can notice or use: food web, seeds, pollination, grazing, cover, water; weather and felling have consequences | begun: thirst, food, shelter, alarm; a fox that hunts; flowers that butterflies feed on and spread. grass that is eaten short and trodden into trails, and grows back; young trees from seed that birds and wind carry and deer bite back. Woods have a floor of their own: thin tufts, fallen leaves, moss, ferns, bluebells and anemones, and it turns back to meadow where trees are felled. Land heals around a woken hollow. Wolves in the cold; a pike, and weed that hides the small fish from it |
| J | Physics | One step at a time, each tuned before the next: weight of carried and thrown things, rolling, floating, plants and branches that give way | trees fall, pickups have weight; things float, drift with the river or sink, and stones and tools have their own shape and weight, tumble when thrown and come to rest; a load swings in the arms, leaves give way, a rope holds a climber |

## Cave mouths (next; changes the land, so GEN_VERSION 17)

**State: a trial, on the branch `cave-mouths` only. Not to be released.** Mouths are cut (`passageAt`, asked in
`generateChunk`), GEN_VERSION is 17, and one can stand inside and look out (scene `mouth`). Seen on three of them:

- (mended: chips of rock hung in the air where the roof was thin; under 2 m of roof the cutting is now open to the sky;)
- trees stand on the doorstep, and their roots come through the roof as pale slabs (third mouth, jungle): none within some 8 m;
- they sit in grassy slopes of earth. Ask for bare rock, or lay rock round the mouth;
- the ground right before the first is too steep: seen from 10 m below, the opening is hidden by the slope;
- behind the second the floor drops about 4 m into the tunnel: the end must meet the tunnel's floor, not its air.

Not looked at: grass and trees on the lip, `getHeightAt` in the cutting, bats, baked light, chunk borders, old saves,
and what looking for mouths costs each worker the first time. The golden land test has no mouth in its chunks: add one.

Why there are none: in `generateChunk` a cave may cut the last 3 m under the surface only where its own
distance is below `MIN_SURFACE_CAVE_SIZE` (-12), deeper than any tunnel is wide. The rule can never be true, and
loosening it would only give pinholes wherever a tunnel happens to graze the grass.

What real ones look like (photos, Commons "Cave entrances"): a dark arch in bare steep rock, wider than it is
high, a floor of earth and rubble that runs in level or gently down, broken blocks at its foot, plants hanging over the lip.

Steps 1 and 2 are written (`caveMouths.ts`, `caveMouths.test.ts`): 20 to 31 mouths in 1.9 x 1.9 km of three worlds.
Of the first 91 finds 38 ended in a pocket; `leadsOn` now
asks for a cave that goes on for 45 m, and nearly all measured since go 50 m and more (one of 75 only 31 m on a finer
grid: a step of 2 m can jump a thin wall). The plan:

1. **A mouth is a place, not an accident of noise.** `caveMouths.ts`, pure, like `stoneRings.ts`: at most one per
   square of about 200 m, on steep dry rock (`columnInfo`), foot above `WATER_LEVEL` + 2, facing downhill.
2. **It leads somewhere.** From the face a passage goes in and down to the nearest tunnel (`caveSdfAt` well below
   zero, 2.5 m of room). No tunnel within about 40 m: no mouth there.
3. **Shape**: a bent tube, at the face about 5 m wide and 3.5 m high, narrowing to 2.5 m, joined to the land by a
   smooth minimum and roughened by the cliff noise. Both chunks at a border ask the same function.
4. **Who has to know**: `getHeightAt` (the ground before the mouth), trees, grass and sticks on its floor and lip,
   the bats' way out (`findWay` already looks for real openings), the far land (a dark spot), a page in the field notes.
5. **Checks**: golden terrain recorded again, a test that every mouth reaches a tunnel on foot, chunk seams,
   `check-old-save.mjs`, `GEN=17 check-continue.mjs`, `check-update.mjs`, a scene `mouth` by day and at dusk.

## WebGPU (8)

- One set of shaders: the game's GLSL text, turned into TSL at load by `core/gpu/glsl.ts`. Never a second copy.
- What it is for: blades and trees chosen by compute and drawn indirectly, so
  their number no longer costs CPU or vertex work outside the view.
- Every scenario draws on both paths. The fallback costs about twice as much per frame on an M1 Max.

Every step: same scene, same seed, before/after next to the target, `npm run scene -- all`.
