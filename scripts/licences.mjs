#!/usr/bin/env node
/**
 * Licence texts of every library the game may ship -> public/licences.txt.
 * Run after changing dependencies: node scripts/licences.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const { packages } = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const seen = new Map();
/** Packages that ship without their licence file: whose they are. The terms are the standard ones, below. */
const HOLDERS = {
  '@dimforge/rapier3d-compat': 'Dimforge', '@mediapipe/tasks-vision': 'The MediaPipe Authors', draco3d: 'The Draco Authors',
  '@react-three/fiber': 'Paul Henschel and Poimandres', '@react-three/rapier': 'Hugo Wiledal and Poimandres', maath: 'Poimandres',
  '@stitches/react': 'WorkOS', 'stats-gl': 'Renaud Rohlinger',
};
const holderOf = (name) => HOLDERS[name] ?? (name.startsWith('@radix-ui/') ? 'WorkOS' : null);
const MIT = (who) => `MIT License

Copyright (c) ${who}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
/** The full text, from a package that does bring it along. */
const APACHE = fs.readFileSync('node_modules/typescript/LICENSE.txt', 'utf8').trim();
const standard = (name, licence) => {
  const who = holderOf(name);
  // The physics bindings name no licence in their package; their repository says MIT.
  const kind = licence ?? (name === '@react-three/rapier' ? 'MIT' : null);
  if (!who || !['MIT', 'Apache-2.0'].includes(kind)) throw new Error(`${name} brings no licence text (${kind}): find out whose it is and add it to HOLDERS`);
  return kind === 'MIT' ? MIT(who) : `Copyright ${who}\n\n${APACHE}`;
};
for (const [dir, p] of Object.entries(packages)) {
  if (!dir || p.dev || p.optional || p.devOptional) continue;
  const name = dir.split('node_modules/').pop();
  if (name.startsWith('@types/') || !fs.existsSync(dir)) continue;
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
  const about = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  // Addresses of people are left out; their names and terms are not.
  const text = (file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : standard(name, p.license ?? about.license)).replace(/\s*<[^<>\s]+@[^<>\s]+>/g, '');
  const at = seen.get(text) ?? [];
  if (!at.includes(name)) at.push(name);
  seen.set(text, at);
}
const parts = [...seen].map(([text, names]) => [names.sort().join(', '), text]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const rule = '-'.repeat(72);
fs.writeFileSync('public/licences.txt', `Licences of the software in the game\n\n${parts.map(([n, t]) => `${rule}\n${n}\n${rule}\n\n${t}\n`).join('\n')}`.replace(/\r\n?/g, '\n'));
console.log(`${parts.length} licences`);
