#!/usr/bin/env node
/**
 * Photoreal look targets for the renderer.
 *
 *   node scripts/hyperreal/make-targets.mjs shots [scene...]    capture output/refs/<scene>.png from the game
 *   node scripts/hyperreal/make-targets.mjs tools               capture output/refs/tool-<name>.png, each tool close up
 *   node scripts/hyperreal/make-targets.mjs targets [scene...]  Codex image generation -> output/targets/<scene>.png
 *                                                               (also tool-*, thing-*, ui-*, land-*: see EXTRA)
 *
 * One picture at a time, and none once the allowance is nearly at its limit (MOST_USED).
 * The targets are what the renderer is tuned toward. They never ship,
 * but for the menus' materials, which cut_ui.py takes from plate-* and ui-*.
 * One picture costs 5 to 11% of the weekly allowance.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REFS = path.join(ROOT, 'output/refs');
const TARGETS = path.join(ROOT, 'output/targets');

const COMMON = (out) => `Use your built-in image generation tool (gpt-image-2) to create ONE image by editing the attached image, then save it as a PNG file at ${out} in the current directory. Landscape, 1536x1024. Do not edit any other files. Do not write code to draw it.

The attached image is a screenshot from a first-person nature exploration game. Re-render the very same view as a real photograph: full-frame camera, 24mm lens at eye height, f/8, natural daylight exposure, correct white balance, real dynamic range, no colour grading tricks. Keep the camera position, horizon, landforms, trees, objects and their placement exactly where they are. Replace only how things look: real vegetation, real bark, real soil and rock, real water, real sky and atmosphere, physically plausible light and shadow. It must be a look that a very good real-time renderer could reach. No text, no interface, no people, no vignette, no added buildings.

What this view shows:
`;

const SCENES = {
  meadow: 'A rolling meadow valley in the morning between grassy hills, broadleaf trees at left and right, conifers in the distance. Dense natural meadow grass with mixed species, seed heads, dry blades, clover and a few small wildflowers.',
  forest: 'Inside an old forest among several massive trunks with root flares, close together. The screenshot is far too dark: expose it like a photograph, with soft green light through the canopy, dappled sun, leaf litter, moss, ferns and sticks on the ground.',
  wood: 'The floor of an open oak wood in late spring, in shade with patches of sun. Under the crowns the meadow grass gives way: short, thin, dark green woodland grass in loose tufts, brown fallen oak leaves and twigs on dark soil between them, a few ferns, moss at the feet of the trunks, a loose drift of bluebells and some white wood anemones. Where the sun reaches the ground at the back the tall meadow grass begins again. Grey-brown fissured oak bark.',
  shore: 'A low sandy shore with a flat weathered rock slab in the sand at left, looking over calm open sea to the horizon. Clear shallow water turning blue with depth, small wavelets, thin foam at the edge, damp sand.',
  river: 'A river running away between steep grassy banks with sandy edges, hills beyond in haze. Clear moving water, sky reflections, wet sand.',
  hollow: 'A bare patch of drained reddish-brown earth on a grassy hilltop with one old broken hollow oak stump in the middle distance, small trees around, hazy hills.',
  cave: 'Inside a natural cave, nearly dark, lit only by a small plant with drooping softly glowing turquoise pods and a few more further away. Wet limestone and earth walls, moisture glints, visible rock structure in the light of the plant. Expose like a long exposure so the rock can be read.',
  cliff: 'A weathered grey cliff a few metres high under a grassy rim, close by, trees behind. Hard bedded rock, split by a few straight upright joints into blocks of very unequal size: some stand proud and catch the light on their upper edge, some have fallen out and leave a dark recess with a sharp shadow under the ledge above. Whole faces run for a metre or two without any crack. Between them hairline cracks, grit, rust and black water stains, grey and ochre lichen, moss and small ferns on the ledges. No even web of cracks.',
  headland: 'A rocky headland falling into the sea, its rock face very close at the right. Hard bedded rock with straight joints, ledges, deep recesses and fallen-out blocks of very unequal size, whole smooth faces between them, wet and dark with barnacles near the water, pale lichen higher up. No even web of cracks. A pebble shore with thin foam at its foot, a wooded rocky shore across the bay.',
  night: 'The meadow valley at night under a clear starry sky with moonlight. Expose like a careful night photograph: cool, dim but readable grass and tree silhouettes, no pure black areas.',
  rain: 'The meadow valley in steady rain: overcast flat light, wet glistening grass and leaves, fine rain, mist between the hills.',
  hut: 'A small hand-built log cabin with notched corners, a plank door with copper strap hinges and a board roof, on a grassy meadow with trees behind; a primitive flint axe with a cord-lashed handle held in view at the right.',
  sky: 'The top of a floating island: grass over reddish soil on steep mounds, a broadleaf tree close at the right, more trees beyond, pale open sky.',
  carpentry: 'Looking down a grassy slope at a simple plank bench with a short log on it, loose boards and logs with bark in the grass, a primitive flint axe with a cord-lashed handle held at the right.',
};

const NEW = (out, size) => `Use your built-in image generation tool (gpt-image-2) to create ONE image, then save it as a PNG file at ${out} in the current directory. Landscape, ${size}. Do not edit any other files. Do not write code to draw it.

`;
const HELD = 'A close first-person view over grass; what matters is the hand-made object floating at the right (no hand, no arm: do not add one). Keep its shape, size, angle and place. Show the finest real detail of a museum photograph of a stone-age find: ';
const PLACE = 'A real landscape photograph from a low hill, full-frame camera, 24mm, f/8, morning light, natural colour, no people, no buildings, no text. ';
const THING = 'A real photograph, full-frame camera, 35mm, natural exposure, no people, no text, everything made only from what a forest gives. ';
const SCREEN = 'A finished screen of a top studio first-person nature exploration game called GROVE, a quiet, slightly eerie, hyperreal forest sandbox (gather, craft with flint and cord, build log cabins, wake sleeping hollow oaks with turquoise glowing plants called Lumina). The interface is made of real things from that world: carved and worn wood, bark, flint, twisted cord, pressed leaves, beeswax light; refined, legible, plenty of quiet space, elegant old serif lettering; no glass cards, no rounded web buttons, no neon, no fantasy gold. ';

/** `from`: the picture to work over (default output/refs/<name>.png); null: made from words alone. */
const EXTRA = {
  'thing-bench': { from: null, text: THING + 'A woodworker\'s first workbench in a woodland clearing, seen from standing height at three metres, slightly from one corner, the whole bench in frame. Built with a flint axe only: a top of two broad riven oak boards side by side, thick, wavy edges with strips of bark left on, axe facets, end grain with growth rings and small drying cracks; four stout split legs splayed a little outward, let through round holes in the top and held with wedges; one stretcher low on each side pegged with wooden pins; a row of peg holes with two holdfast pegs, a few curled shavings and knife scars on top, chips in the short grass below. About 1.6 m long and 0.8 m high. Soft morning sun.' },
  'tool-axe': { text: HELD + 'a flint axe. Split and scraped ash handle with grain, small knots, dents and hand polish; two dark knapped flint blades with conchoidal scars, translucent thin edges; tight twisted plant-fibre cord with loose hairs and a tucked end.' },
  'tool-maul': { text: HELD + 'a stone maul: a pecked, slightly polished river cobble bound to a wooden handle with twisted cord.' },
  'tool-saw': { text: HELD + 'a flint saw: small knapped flint teeth set in a row in a groove of a wooden handle, fixed with dark birch pitch and cord.' },
  'tool-stone': { text: HELD + 'a fist-sized field stone, weathered, with lichen specks, grain and broken faces.' },
  'tool-shard': { text: HELD + 'a freshly knapped flint flake: glassy dark grey, rippled conchoidal scars, razor-thin translucent edge, a little chalky white rind.' },
  'tool-stick': { text: HELD + 'a fallen dead branch with peeling bark, lichen, a side twig and splintered broken ends.' },
  'thing-wading': { text: 'A real photograph of the very same view as the attached one: first-person, eye height, 24mm, fast shutter, natural early afternoon daylight, looking a little down while running through knee-deep clear sea water along a sandy beach. No legs, no body, no people, no text. Keep the camera, the sand bed, the eelgrass and the shore where they are. At the lower middle a foot has just struck the water: show exactly how real water answers, the torn sheet and ragged fan of drops thrown forward, white aerated froth where it struck, the ragged trail of froth and small bubbles, the ring waves with fine sharp ripples riding on them, and how all this bends the picture of the bed and breaks up the reflection of the sky.' },
  'thing-swimming': { text: 'A real photograph of the very same view as the attached one: first-person, eyes a hand above the surface, 24mm, fast shutter, natural early afternoon daylight, a slow breaststroke forward in clear sea water two metres deep over sand and eelgrass. No arms, no hands, no people, no text. Keep the camera, bed, plants and horizon where they are. Show exactly how real water answers: the low bow wave spreading as a V, fine sharp ripples on its back, broken small pieces of sky reflection, small glints of sun, a few drops and short threads of froth and bubbles, light gathered on the bed.' },
  'thing-campfire': { from: null, text: THING + 'A small campfire on forest ground at dusk, seen from standing height two metres away: a ring of eight sooty field stones half sunk in ash and soil, five charred branches leaning together over glowing coals with grey ash flakes, real flames, a thin wisp of smoke, a few sparks, warm light on the nearest grass.' },
  'thing-hearth': { text: 'A real photograph of the very same view as the attached one, full-frame camera, 35mm f/2, night, the wood fire the only light in the room. Keep the camera, the dry-laid stone hearth, its lintel, the log walls and where the fire lies. The fire is a real one: split logs charred black and cracked into squares, edges and cracks glowing orange, a deep bed of red and orange coals under grey-white ash, clear tall tongues of flame that rise from the wood with sharp torn edges, nearly white at their heart, orange further out, thin and see-through at the tips, a little blue at the root, gaps of black between them, a few sparks. True high dynamic range: the heart of the flame bright but not a flat white blob, the stones inside the firebox lit strongly and sooted black above and behind the fire, light falling off fast with distance, the front of the hearth lit only by what spills out, edges and undersides catching the light, deep warm shadows in the joints, the log walls at the sides sinking into darkness. Dry swept stone and earth floor before it, no grass indoors. No text, no people.' },
  'thing-torch': { from: null, text: THING + 'A hand-made torch, held up in view at the left against a dark forest at night (no hand, no arm): a rough ash stick with some bark left on, its head wrapped in resin-soaked birch bark and plant fibre bound tightly with twisted cord, blackened and glowing at the edges, a real flame with a dark root and torn tongues.' },
  'thing-crafts': { from: null, text: THING + 'Six stages of stone-age work laid out on bare earth, seen from above: a round cobble, a cobble with one flake struck off, sharp flint flakes, a stripped straight stick, twisted plant-fibre cord, a finished flint axe.' },
  'thing-young-trees': { from: null, text: THING + 'Young trees growing wild in short meadow grass at the edge of a wood, soft daylight, seen from standing height, side by side from left to right: an oak seedling a hand high with one thin stem and five full-size lobed leaves; a knee-high oak with a few thin side shoots; a two-metre oak sapling, thin smooth grey stem, sparse open crown of full-size leaves; a knee-high pine seedling, one upright shoot with a bottlebrush of long needles; a two-metre young pine, a clear leader with three whorls of upswept branches reaching nearly to the ground.' },
  'thing-standing-stones': { from: null, text: PLACE + 'A small prehistoric ring of nine standing stones on the open top of a grassy hill, seen from thirty metres down the slope so that the stones stand against the sky, one great stone close at the right filling a third of the height of the picture. Rough unworked slabs of grey gneiss, one and a half to three and a half metres high, each its own shape, none straight: broad and thin, leaning, one fallen and half sunk in the turf, one broken off. Weathered edges, vertical runnels and cracks, quartz bands, crusts of pale grey, sulphur yellow and orange lichen on the sunny faces, dark moss low on the shaded ones, grass worn short and bare earth in a shallow hollow round each foot, longer grass against the stone where nothing grazes. In the middle a low flat slab. Wooded valley far below in haze.' },
  'thing-woken': { text: 'A real photograph of the very same view as the attached one, full-frame camera, 24mm, natural daylight. An old, broad, broken hollow oak stump, silver-grey and weathered, its thick buttress roots sinking into the ground, and out of its hollow a strong young oak has grown: real fissured brown-grey bark, moss at its foot, a full natural crown of fresh green leaves. It is quietly magical: hair-thin turquoise light glimmers deep in a few bark furrows, and here and there in the crown single small leaves are lit from within by a soft turquoise glow, no more than one in thirty. Around it lush healed meadow grass with wildflowers, a few ferns and seedlings, thinning to bare earth at the far edge. Subtle, believable, no fantasy glow, no text.' },
  'ui-title': { from: 'title', text: SCREEN + 'The title screen. The attached picture is the present one: keep the wooden, mossy word GROVE as the logo, but set the whole screen in a breathtaking photoreal forest at first light with depth, mist and sun shafts. Few choices: Continue, New land, Settings, as carved wooden or cut-in-bark entries at the lower left, one of them chosen and softly lit.' },
  'ui-lands': { from: null, text: SCREEN + 'The screen to choose a land for a new world: five hand-carved wooden tokens hanging on cord or lying on a mossy stump, each with a small landscape painted or burnt into it (temperate valley, sky islands, frozen waste, jungle, strange desert), the chosen one lifted and lit; its name and one line of text beneath; a small seed field; a Begin action.' },
  'ui-hud': { from: 'meadow', text: SCREEN + 'The view while playing. Work over the attached game picture, making it photoreal. Very little on screen: a slim row of nine small slots at the bottom centre made of worn wood and cord, real miniature items lying in some (stick, stone, flint flake, flint axe, saw, torch), the chosen one raised and lit; a hair-thin compass at the top; one short line about the current goal at the upper left with a small carved mark.' },
  'ui-pause': { from: 'meadow', text: SCREEN + 'The pause menu over the attached game picture, softened and darkened: a tall narrow plank of weathered oak bound with cord at the left with the entries Resume, Sketchbook, Settings, Leave; at the right a worn sheet with sound and picture settings as simple carved sliders.' },
  'ui-craft': { from: null, text: SCREEN + 'The crafting screen: seen from above, a flat mossy stone work surface in soft forest light; a wooden handle lies in the middle with three marked places for parts, flint flakes, stones, sticks and cord lie around it ready to be used, a small handwritten name of what is being made.' },
  // The menus' two places with nothing on them; cut_ui.py takes the rest out of the ui-* pictures.
  'plate-title': { from: '../targets/ui-title', text: 'The very same photograph as the attached one, but with nothing of the interface in it: no word GROVE, no wooden signs, no post, no candle, no text. Where they were, only the dark forest, the mossy trunk at the left edge, ferns and mist. Keep everything else exactly as it is.' },
  'plate-lands': { from: '../targets/ui-lands', text: 'The very same photograph as the attached one, but the top of the stump is empty: no wooden tokens, no cords on them, no text, no logo, no dice, no Begin plank. Keep the candle, the forest behind, moss, ferns, flint, cord and glowing plants at the edges exactly as they are.' },
  'land-ecotone': { from: null, text: PLACE + 'The gradual change from temperate broadleaf forest through scattered trees, shrubs and tall grass into dry open grassland, following soil, slope and water: trees thicker along the stream and in the hollows, thin on the ridge.' },
  'land-valley': { from: null, text: PLACE + 'A river valley shaped by water over a long time: branching side valleys and gullies, spurs, a meandering river with gravel bars, cut banks, terraces and a flood plain, woods on the shaded slopes.' },
  'land-mountain': { from: null, text: PLACE + 'A mountain range beyond foothills: sharp ridges, cirques, scree fans below cliffs, layered rock, tree line, snow in gullies, a lake in the valley.' },
  'land-coast': { from: null, text: PLACE + 'A coast with a headland of layered cliffs, a sea stack, a bay with a curved beach, dunes with marram grass and a small river mouth.' },
  'land-arid': { from: null, text: PLACE + 'Dry canyon land: a stepped canyon with hard and soft rock layers, talus slopes, a dry wash with a line of green shrubs, mesas behind.' },
};

const run = (cmd, args, { input, log, cwd = ROOT } = {}) => new Promise((resolve) => {
  const child = spawn(cmd, args, { cwd, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('exit', async (code) => { if (log) await fs.writeFile(log, out); resolve({ code, out }); });
  if (input != null) child.stdin.end(input);
});

/** Image generation shares its allowance with other work: never start a picture above this (percent of either window). */
const MOST_USED = 50;

/** Percent used of the fuller window, as the newest session log has it; null when no log tells. */
const used = async () => {
  const root = path.join(os.homedir(), '.codex/sessions');
  const logs = (await fs.readdir(root, { recursive: true }).catch(() => [])).filter((f) => f.endsWith('.jsonl')).sort((a, b) => path.basename(b).localeCompare(path.basename(a)));
  for (const f of logs.slice(0, 5)) {
    const line = (await fs.readFile(path.join(root, f), 'utf8')).split('\n').reverse().find((l) => l.includes('"rate_limits":{'));
    if (!line) continue;
    const limits = JSON.parse(line).payload?.rate_limits;
    const open = [limits?.primary, limits?.secondary].filter((w) => w && w.resets_at * 1000 > Date.now());
    if (limits) return Math.max(0, ...open.map((w) => w.used_percent));
  }
  return null;
};

const [mode, ...names] = process.argv.slice(2);
const scenes = names.length ? names : Object.keys(SCENES);
await fs.mkdir(REFS, { recursive: true });
await fs.mkdir(TARGETS, { recursive: true });

if (mode === 'tools') {
  // Every tool in the hand, by a real zoom of the camera.
  const kinds = ['stick', 'stone', 'shard', 'axe', 'maul', 'saw'], dir = path.join(REFS, 'tools');
  const zoom = '(()=>{const c=window.__three.camera,w=innerWidth,h=innerHeight;c.setViewOffset(w,h,w*0.5,h*0.44,w*0.5,h*0.5);c.updateProjectionMatrix()})()';
  await run('node', ['scripts/scene.mjs', 'meadow', '--hud', 'hidden', '--size', '1536x1024', '--out', dir, '--give', 'flintaxe,maul,saw,stone:3,shard:3,stick:3', '--do', zoom,
    ...kinds.flatMap((k, i) => ['--do', `t.select(${6 + i})`, '--do', 't.wait(800)', '--shot', k])]);
  for (const f of await fs.readdir(dir)) { const k = kinds.find((n) => f.endsWith(`-${n}.png`)); if (k) await fs.copyFile(path.join(dir, f), path.join(REFS, `tool-${k}.png`)); }
} else if (mode === 'shots') {
  for (const s of scenes) {
    const dir = path.join(REFS, s);
    const r = await run('node', ['scripts/scene.mjs', s, '--hud', 'hidden', '--size', '1536x1024', '--out', dir]);
    const shot = (await fs.readdir(dir)).filter((f) => f.endsWith('final.png')).sort().pop();
    await fs.copyFile(path.join(dir, shot), path.join(REFS, `${s}.png`));
    console.log(s, r.out.match(/errors: \d+/)?.[0]);
  }
} else if (mode === 'targets') {
  for (const s of scenes) {
    const now = await used();
    if (now === null || now >= MOST_USED) { console.log(`${s}: not made, allowance ${now === null ? 'unknown' : `at ${now}%`} (limit ${MOST_USED}%)`); break; }
    const extra = EXTRA[s];
    const from = extra && 'from' in extra ? extra.from : s;
    const held = s.startsWith('tool-');
    const input = (extra && !held ? NEW(`${s}.png`, '1536x1024') : COMMON(`${s}.png`)) + (extra?.text ?? SCENES[s]);
    await run('codex', ['exec', '--skip-git-repo-check', '-s', 'workspace-write', ...(from ? ['--image', `../refs/${from}.png`] : []), '-'], {
      cwd: TARGETS, input, log: path.join(TARGETS, `codex-${s}.log`),
    });
    const ok = await fs.stat(path.join(TARGETS, `${s}.png`)).then(() => true, () => false);
    console.log(s, ok ? 'ok' : 'MISSING (see log)', `allowance was at ${now}%`);
  }
} else {
  if (mode === 'used') console.log(await used());
  else console.log('usage: make-targets.mjs shots|tools|used|targets [scene...]');
}
