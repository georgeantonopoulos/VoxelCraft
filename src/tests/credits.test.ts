import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { CREDITS } from '@/ui/credits';

const covered = new Set(CREDITS.flatMap((g) => g.credits.flatMap((c) => c.covers)));
const read = (f: string) => fs.readFileSync(f, 'utf8');
const missing = (used: string[]) => [...new Set(used)].filter((u) => !covered.has(u));

describe('credits', () => {
  it('name every photo scan', () => {
    const scans = [
      ...['terrain', 'bark'].flatMap((f) => [...read(`scripts/hyperreal/build_${f}_textures.py`).matchAll(/: \('([a-z0-9_]+)'/g)].map((m) => m[1])),
      ...[...read('scripts/hyperreal/build_prop_textures.py').matchAll(/load\('([a-z0-9_]+)'/g)].map((m) => m[1]),
    ];
    expect(scans.length).toBeGreaterThan(20);
    expect(missing(scans)).toEqual([]);
  });

  it('name every animal', () => {
    const bodies = fs.readdirSync('src/assets/creatures').filter((f) => f.endsWith('.bin')).map((f) => f.slice(0, -4));
    expect(bodies.length).toBeGreaterThan(5);
    expect(missing(bodies)).toEqual([]);
  });

  it('name every library, with its licence', () => {
    const used = Object.keys((JSON.parse(read('package.json')) as { dependencies: Record<string, string> }).dependencies);
    expect(missing(used)).toEqual([]);
    const licences = read('public/licences.txt');
    expect(used.filter((u) => !licences.includes(u))).toEqual([]);
  });

  it('name every typeface', () => {
    const faces = [...read('index.html').matchAll(/family=([A-Za-z+]+)/g)].map((m) => m[1].replace(/\+/g, ' '));
    expect(faces.length).toBeGreaterThan(0);
    expect(missing(faces)).toEqual([]);
  });
});
