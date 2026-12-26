import { describe, expect, it } from 'vitest';
import { ABLE, judgedShare, eventsOf, verdictOf, type Fault, type Sample, type Track } from '@/testing/animalFaults';

const DT = 1 / 60;
/** An animal that goes as `at` says, on level ground at height 10. */
const track = (kind: string, seconds: number, at: (t: number, i: number) => Partial<Sample>): Track => ({
  name: kind, kind,
  samples: Array.from({ length: Math.round(seconds / DT) }, (_, i) => {
    const s: Sample = { t: i * DT, dt: DT, x: 0, y: 10, z: 0, yaw: 0, state: 'walk', air: 0, goal: 30, inside: '', ground: 10, depth: -1, feet: [], ...at(i * DT, i) };
    if (!s.feet.length) s.feet = [{ x: s.x, y: s.y, z: s.z, ground: s.ground }];
    return s;
  }),
});
const found = (t: Track): Fault[] => [...new Set(eventsOf(t).map((e) => e.fault))];
/** A foot that stands while the body goes on, step by step. */
const step = (z: number) => Math.round(z / 0.5) * 0.5;
const feet = (z: number, ground = 10) => [{ x: 0.1, y: ground, z: step(z), ground }, { x: -0.1, y: ground, z: step(z + 0.25) - 0.25, ground }];

describe('faults in how an animal moves', () => {
  it('finds nothing wrong with a walk, a run or a turn', () => {
    expect(found(track('deer', 4, (t) => ({ z: 1.3 * t, feet: feet(1.3 * t) })))).toEqual([]);
    expect(found(track('deer', 4, (t) => ({ z: 11 * t, state: 'flee', feet: feet(11 * t) })))).toEqual([]);
    expect(found(track('hare', 3, (t) => { const yaw = Math.sin(t * 5) * 0.8; return { x: 0, z: 0, yaw, state: 'graze', goal: null }; }))).toEqual([]);
  });
  it('a body in a trunk, not one beside it, and not where nothing is solid', () => {
    expect(found(track('deer', 1, (t) => ({ z: t, feet: feet(t), inside: t > 0.4 && t < 0.6 ? 'flora_tree' : '' })))).toEqual(['solid']);
    expect(found(track('deer', 1, (t) => ({ z: t, feet: feet(t), inside: '?' })))).toEqual([]);
  });
  it('feet in the ground and above it', () => {
    const at = (over: number, state = 'graze') => track('wolf', 1, () => ({ state, goal: null, y: 10 + over }));
    expect(found(at(0.03))).toEqual([]);
    expect(found(at(-0.1))).toEqual(['sunk']);
    expect(found(at(0.15))).toEqual(['floats']);
    // One foot of four on a stone is no fault as long as another carries.
    expect(found(track('wolf', 1, () => ({ goal: null, feet: [{ x: 0, y: 10.2, z: 0, ground: 10 }, { x: 0, y: 10, z: 1, ground: 10 }] })))).toEqual([]);
    // In a gallop all four are off the ground for a moment, never for half a second.
    const gallop = (up: number) => track('deer', 2, (t) => { const y = 10 + (t % 0.6 < up ? 0.3 : 0); return { z: 9 * t, y: 10, state: 'flee', feet: [{ x: 0, y, z: 9 * t, ground: 10 }] }; });
    expect(found(gallop(0.2))).not.toContain('floats');
    expect(found(gallop(0.55))).toContain('floats');
    // A leap is no floating.
    expect(found(track('fox', 0.7, (t) => { const air = Math.max(0, 3.7 * t - 4.9 * t * t); return { state: 'pounce', goal: null, air, y: 10 + air }; }))).toEqual([]);
  });
  it('jumps, dead stops and jerks', () => {
    expect(found(track('deer', 1, (_, i) => ({ z: i > 30 ? 2 : 0, state: 'graze', goal: null })))).toEqual(['jump']);
    expect(found(track('deer', 1, (_, i) => ({ y: i > 30 ? 10.3 : 10, ground: i > 30 ? 10.3 : 10, state: 'graze', goal: null })))).toEqual(['jump']);
    expect(found(track('deer', 1.2, (t) => { const z = 9 * Math.min(t, 0.5); return { z, feet: feet(z), state: 'flee' }; }))).toEqual(['jolt']);
    expect(found(track('fish', 1, (_, i) => ({ yaw: i > 30 ? 1.57 : 0, air: null, depth: 2, feet: [], ground: null })))).toEqual(['snap']);
  });
  it('spinning and shaking', () => {
    expect(found(track('deer', 3, (t) => ({ yaw: t * 4.5, state: 'graze', goal: null })))).toEqual(['spin']);
    expect(found(track('boar', 2, (t) => ({ yaw: Math.sin(t * 25) * 0.1, state: 'graze', goal: null })))).toEqual(['shakes']);
  });
  it('sideways, stuck, wet and up a wall', () => {
    expect(found(track('wolf', 1, (t) => ({ x: t, feet: [{ x: 0, y: 10, z: 0, ground: 10 }] })))).toEqual(['slides']);
    expect(found(track('deer', 3, () => ({ state: 'flee' })))).toEqual(['stuck']);
    expect(found(track('deer', 3, () => ({ state: 'walk', goal: 2 })))).toEqual([]); // it is there
    expect(found(track('hare', 1, () => ({ depth: 0.3, state: 'graze', goal: null })))).toEqual(['wet']);
    expect(found(track('fish', 1, () => ({ depth: -0.2, air: null, ground: null, feet: [] })))).toEqual(['wet']);
    expect(found(track('boar', 2, (t) => { const y = 10 + 2 * t; return { z: t, y, ground: y, feet: feet(t, y) }; }))).toEqual(['climbs']);
  });
  it('one that cannot make up its mind, stares for good, or shakes itself without end', () => {
    const does = (seconds: number, at: (t: number) => Partial<Sample>) => found(track('deer', seconds, (t) => ({ goal: null, ...at(t) })));
    expect(does(3, (t) => ({ state: Math.floor(t * 16) % 2 ? 'walk' : 'alert' }))).toEqual(['dithers']);
    expect(does(4, (t) => ({ state: t < 1 ? 'graze' : t < 1.3 ? 'alert' : t < 1.6 ? 'graze' : 'flee', goal: 3 }))).toEqual([]);
    expect(does(40, () => ({ state: 'press' }))).toEqual(['stares']);
    expect(does(40, () => ({ state: 'graze' }))).toEqual([]);
    expect(does(8, (t) => ({ state: 'graze', habit: 'shake', habitFor: t % 0.8 }))).toEqual(['fidgets']);
    expect(does(8, (t) => ({ state: 'graze', ...(t < 0.8 ? { habit: 'shake', habitFor: t } : {}) }))).toEqual([]);
  });
  it('feet that slip while they carry', () => {
    expect(found(track('deer', 2, (t) => ({ z: 1.3 * t })))).toEqual(['skates']); // its one foot rides along with it
  });
  it('sums up a kind; a foot now and then is forgiven, a trunk never', () => {
    const v = verdictOf('deer', [track('deer', 20, (t) => ({ state: 'graze', goal: null, y: t < 0.2 ? 9.9 : 10, feet: [{ x: 0, y: t < 0.2 ? 9.9 : 10, z: 0, ground: 10 }] })), track('boar', 1, () => ({ inside: 'log' }))]);
    expect(v.watched).toBeCloseTo(20);
    expect(v.faults.sunk).toMatchObject({ times: 1, ok: true });
    expect(verdictOf('boar', [track('boar', 1, () => ({ inside: 'log', state: 'graze' }))]).faults.solid).toMatchObject({ times: 1, ok: false, worst: expect.closeTo(1, 1) });
    expect(Object.keys(ABLE)).toContain('rootling');
  });
  it('says when it has hardly seen their feet', () => {
    const far = track('deer', 4, () => ({}));
    far.samples.forEach((q) => { if (q.t >= 1) q.feet = []; });
    expect(judgedShare([far])).toBeCloseTo(0.25, 1);
    expect(judgedShare([track('fish', 4, () => ({ air: null, feet: [] }))])).toBe(1);
    expect(judgedShare([track('deer', 2, () => ({}))])).toBe(1);
  });
});
