import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { ANIMAL_PAGES, FLOWER_PAGES, inView, journal, newsOf, PAGES } from '@features/grove/journal';
import { FLOWER_IDS } from '@features/flora/flowers/flowerKinds';
import { makeAgent } from '@features/creatures/wildlife/wildlifeSim';

const animal = (over = {}) => Object.assign(makeAgent(0, 10, 0, 0, () => 0.5), over);

describe('field notes', () => {
  beforeEach(() => journal.kept.load(null));

  it('has a page and a picture for every animal and every flower', () => {
    const manager = readFileSync('src/features/creatures/wildlife/WildlifeManager.tsx', 'utf8');
    const kinds = [...manager.slice(manager.indexOf('const KINDS'), manager.indexOf('const KIND_LIST')).matchAll(/^ {2}(\w+): \{$/gm)].map((m) => m[1]);
    expect(kinds.length).toBeGreaterThan(5);
    expect(Object.keys(ANIMAL_PAGES).sort()).toEqual([...kinds, 'rootling'].sort());
    expect(Object.keys(FLOWER_PAGES).sort()).toEqual([...FLOWER_IDS].sort());
    for (const id of Object.keys(PAGES)) expect(existsSync(`src/assets/journal/${id}.webp`), id).toBe(true);
  });

  it('asks only for states the animals really have', () => {
    const dir = 'src/features/creatures/wildlife/';
    const sim = readdirSync(dir).map((f) => readFileSync(dir + f, 'utf8')).join('\n');
    const asked = [...readFileSync('src/features/grove/journal.ts', 'utf8').matchAll(/inState\(('[^)]*)\)/g)].flatMap((m) => m[1].match(/\w+/g) ?? []);
    expect(asked.length).toBeGreaterThan(8);
    for (const state of asked) expect(new RegExp(`(state|mode) = [^;]*'${state}'`).test(sim), state).toBe(true);
  });

  it('notes the meeting first, then each deed once', () => {
    const stalking = { state: 'stalk', agent: animal() };
    expect(newsOf('fox', stalking)).toEqual({});
    expect(journal.write({ page: 'fox', at: 1 })).toBe(true);
    expect(journal.write({ page: 'fox', at: 2 })).toBe(false);
    expect(newsOf('fox', stalking)?.deed?.id).toBe('stalk');
    journal.write({ page: 'fox', deed: 'stalk', at: 3 });
    expect(newsOf('fox', stalking)).toBeNull();
    expect(newsOf('fox', { state: 'pounce', agent: animal() })?.deed?.id).toBe('pounce');
    expect(journal.count().met).toBe(1);
  });

  it('keeps what it knows and drops what no longer exists', () => {
    journal.kept.load([{ page: 'deer', at: 1 }, { page: 'dodo', at: 2 }, { page: 'deer', deed: 'sings', at: 3 }, { page: 'deer', deed: 'flee', at: 4 }, { page: 'constructor', at: 5 }, null]);
    expect(journal.kept.all.map((n) => [n.page, n.deed])).toEqual([['deer', undefined], ['deer', 'flee']]);
  });

  it('sees what is near and ahead only', () => {
    const eye = { x: 0, y: 0, z: 0 }, dir = { x: 0, y: 0, z: 1 };
    expect(inView(eye, dir, { x: 0.5, y: 0, z: 5 }, 10)).toBe(true);
    expect(inView(eye, dir, { x: 0, y: 0, z: 12 }, 10)).toBe(false);
    expect(inView(eye, dir, { x: 0, y: 0, z: -5 }, 10)).toBe(false);
    expect(inView(eye, dir, { x: 5, y: 0, z: 5 }, 10)).toBe(false);
  });
});
