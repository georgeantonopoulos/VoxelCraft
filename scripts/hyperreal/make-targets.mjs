#!/usr/bin/env node
/**
 * Photoreal look targets for the renderer.
 *
 *   node scripts/hyperreal/make-targets.mjs shots [scene...]    capture output/refs/<scene>.png from the game
 *   node scripts/hyperreal/make-targets.mjs targets [scene...]  Codex image generation -> output/targets/<scene>.png
 *
 * The targets are what the renderer is tuned toward. They never ship.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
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
  shore: 'A low sandy shore with a flat weathered rock slab in the sand at left, looking over calm open sea to the horizon. Clear shallow water turning blue with depth, small wavelets, thin foam at the edge, damp sand.',
  river: 'A river running away between steep grassy banks with sandy edges, hills beyond in haze. Clear moving water, sky reflections, wet sand.',
  hollow: 'A bare patch of drained reddish-brown earth on a grassy hilltop with one old broken hollow oak stump in the middle distance, small trees around, hazy hills.',
  cave: 'Inside a natural cave, nearly dark, lit only by a small plant with drooping softly glowing turquoise pods and a few more further away. Wet limestone and earth walls, moisture glints, visible rock structure in the light of the plant. Expose like a long exposure so the rock can be read.',
  night: 'The meadow valley at night under a clear starry sky with moonlight. Expose like a careful night photograph: cool, dim but readable grass and tree silhouettes, no pure black areas.',
  rain: 'The meadow valley in steady rain: overcast flat light, wet glistening grass and leaves, fine rain, mist between the hills.',
  hut: 'A small hand-built log cabin with notched corners, a plank door with copper strap hinges and a board roof, on a grassy meadow with trees behind; a primitive flint axe with a cord-lashed handle held in view at the right.',
  sky: 'The top of a floating island: grass over reddish soil on steep mounds, a broadleaf tree close at the right, more trees beyond, pale open sky.',
  carpentry: 'Looking down a grassy slope at a simple plank bench with a short log on it, loose boards and logs with bark in the grass, a primitive flint axe with a cord-lashed handle held at the right.',
};

const run = (cmd, args, { input, log, cwd = ROOT } = {}) => new Promise((resolve) => {
  const child = spawn(cmd, args, { cwd, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('exit', async (code) => { if (log) await fs.writeFile(log, out); resolve({ code, out }); });
  if (input != null) child.stdin.end(input);
});

const [mode, ...names] = process.argv.slice(2);
const scenes = names.length ? names : Object.keys(SCENES);
await fs.mkdir(REFS, { recursive: true });
await fs.mkdir(TARGETS, { recursive: true });

if (mode === 'shots') {
  for (const s of scenes) {
    const dir = path.join(REFS, s);
    const r = await run('node', ['scripts/scene.mjs', s, '--hud', 'hidden', '--size', '1536x1024', '--out', dir]);
    const shot = (await fs.readdir(dir)).filter((f) => f.endsWith('final.png')).sort().pop();
    await fs.copyFile(path.join(dir, shot), path.join(REFS, `${s}.png`));
    console.log(s, r.out.match(/errors: \d+/)?.[0]);
  }
} else if (mode === 'targets') {
  await Promise.all(scenes.map(async (s) => {
    await run('codex', ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '--image', `../refs/${s}.png`, '-'], {
      cwd: TARGETS, input: COMMON(`${s}.png`) + SCENES[s], log: path.join(TARGETS, `codex-${s}.log`),
    });
    const ok = await fs.stat(path.join(TARGETS, `${s}.png`)).then(() => true, () => false);
    console.log(s, ok ? 'ok' : 'MISSING (see log)');
  }));
} else {
  console.log('usage: make-targets.mjs shots|targets [scene...]');
}
