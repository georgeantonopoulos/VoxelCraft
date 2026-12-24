#!/usr/bin/env node
/**
 * Licence texts of every library the game may ship -> public/licences.txt.
 * Run after changing dependencies: node scripts/licences.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const { packages } = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const seen = new Map();
for (const [dir, p] of Object.entries(packages)) {
  if (!dir || p.dev || p.optional || p.devOptional) continue;
  const name = dir.split('node_modules/').pop();
  if (name.startsWith('@types/') || !fs.existsSync(dir)) continue;
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
  const about = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const author = typeof about.author === 'string' ? about.author : about.author?.name ?? '';
  // Addresses of people are left out; their names and terms are not.
  const text = (file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : `Licence: ${p.license ?? about.license ?? 'see its home page'}. ${author}`).replace(/\s*<[^<>\s]+@[^<>\s]+>/g, '');
  const at = seen.get(text) ?? [];
  if (!at.includes(name)) at.push(name);
  seen.set(text, at);
}
const parts = [...seen].map(([text, names]) => [names.sort().join(', '), text]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const rule = '-'.repeat(72);
fs.writeFileSync('public/licences.txt', `Licences of the software in the game\n\n${parts.map(([n, t]) => `${rule}\n${n}\n${rule}\n\n${t}\n`).join('\n')}`);
console.log(`${parts.length} licences`);
