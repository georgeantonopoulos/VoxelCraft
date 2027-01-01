import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CREDITS, UNTRACED } from '@/ui/credits';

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
    // Each under a heading of its own, with a real licence below it.
    const parts = read('public/licences.txt').split(/^-{72}\n/m).slice(1);
    const bodies = new Map<string, string>();
    for (let i = 0; i + 1 < parts.length; i += 2) parts[i].trim().split(', ').forEach((n) => bodies.set(n, parts[i + 1]));
    expect(used.filter((u) => !bodies.has(u))).toEqual([]);
    const bare = [...bodies].filter(([, text]) => !/Permission is hereby granted|Permission to use, copy|Apache License|Redistribution and use|public domain/i.test(text)).map(([n]) => n);
    expect(bare).toEqual([]);
  });

  it('name every sound, model and older picture that is used, or own up to not knowing', () => {
    const code = (fs.readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('tests') && !f.endsWith('credits.ts')).map((f) => read(path.join('src', f))).join('\n');
    const used = ['sounds', 'models', 'images'].flatMap((d) => fs.readdirSync(`src/assets/${d}`)).filter((f) => code.includes(`/${f}`));
    expect(used.length).toBeGreaterThan(4);
    expect(missing(used).filter((f) => !UNTRACED.includes(f))).toEqual([]);
    expect(UNTRACED.filter((f) => !used.includes(f))).toEqual([]);
  });

  it('name every typeface', () => {
    const css = read('src/index.css'), faces = [...new Set([...css.matchAll(/@font-face \{ font-family: '([^']+)'/g)].map((m) => m[1]))];
    expect(read('index.html') + css, 'letters come with the game, or somebody else hears of every visit').not.toMatch(/fonts\.(googleapis|gstatic)/);
    expect(faces.length).toBeGreaterThan(0);
    expect(missing(faces)).toEqual([]);
  });
});
