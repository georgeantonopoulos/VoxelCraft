#!/usr/bin/env node
/**
 * Photographic leaf sprays for the tree crowns, made with Codex image generation.
 *
 *   node scripts/hyperreal/make-leaves.mjs [species...]   -> output/leaves/<species>.png
 *   output/venv/bin/python -I scripts/hyperreal/build_leaf_atlas.py   -> public/textures/leaves/
 *
 * Each image is a 2x2 sheet of four sprays on flat magenta, each growing up from
 * the bottom middle of its quarter, evenly lit so the game can light it.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), 'output/leaves');

const COMMON = (file) => `Use your built-in image generation tool (gpt-image-2) to create ONE image and save it as a PNG file at ${file} in the current directory. Square, 1024x1024. Do not edit any other files. Do not write code to draw it.

A botanical texture sheet for a 3D renderer: a 2 x 2 grid of four DIFFERENT real specimens, photographed flat from straight above like a herbarium scan, on a completely flat pure magenta (#FF00FF) background. Perfectly even, shadowless, diffuse light: no highlights, no cast shadows, no gradient on the background, no magenta reflections on the leaves. Each specimen fills its own quarter with a small clear margin on every side and never crosses into another quarter. In each quarter the cut end of the twig is at the bottom middle and the specimen grows upward and outward. Natural true-to-life colours, visible veins, slight natural damage, leaves at varied angles, some seen from below. Sharp everywhere. No text, no labels, no grid lines.

Specimens: `;

const SPECIES = {
  oak: 'four leafy end twigs of an English oak (Quercus robur) in early summer, each about 45 cm long with 35 to 60 small lobed leaves of 6 to 9 cm in dense overlapping clusters at several side twigs, thin brown twigs partly visible between them.',
  pine: 'four flat boughs of Scots pine / Norway spruce, each about 60 cm long with many side shoots densely covered with short dark green needles, brown twigs visible, a few lighter fresh tips.',
  jungle: 'four leafy branch ends of a tropical rainforest tree (Ficus / mahogany type), each about 70 cm long with 20 to 35 glossy but evenly lit elliptical dark green leaves with drip tips, a few young lighter leaves.',
  acacia: 'four branch ends of an umbrella thorn acacia (Vachellia tortilis), each about 40 cm long, with many fine bipinnate feathery leaves of tiny leaflets, pale thorns, grey-brown thin twigs.',
  palm: 'four single complete coconut palm fronds, each as one long feather-shaped frond with a central stem running straight up from the bottom middle to the top and many long narrow leaflets hanging to both sides, slightly frayed.',
};

const run = (args, input, log) => new Promise((resolve) => {
  const child = spawn('codex', args, { cwd: OUT, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  child.on('exit', async () => { await fs.writeFile(log, out); resolve(); });
  child.stdin.end(input);
});

await fs.mkdir(OUT, { recursive: true });
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SPECIES);
await Promise.all(names.map(async (n) => {
  await run(['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-'], COMMON(`${n}.png`) + SPECIES[n], path.join(OUT, `codex-${n}.log`));
  console.log(n, await fs.stat(path.join(OUT, `${n}.png`)).then(() => 'ok', () => 'MISSING (see log)'));
}));
