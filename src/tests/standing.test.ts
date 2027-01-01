import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EDGE, Standing, leanTo } from '@features/terrain/logic/standing';
import { gather, troop } from '@core/render/crowd';

const around = (s: Standing, skip?: string) => {
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if (`${x},${z}` !== skip) s.come(`${x},${z}`, x, z);
};
const run = (s: Standing, seconds: number, x = 16, z = 16) => { for (let t = 0; t < seconds; t += 1 / 60) s.step({ x, z }, 1 / 60); };

describe('what stands near and what stands far', () => {
  it('comes in over a while, and is whole near the player', () => {
    const s = new Standing();
    around(s);
    run(s, EDGE.seconds / 2);
    expect(s.at(16, 16)).toBeGreaterThan(0.2);
    expect(s.at(16, 16)).toBeLessThan(0.8);
    run(s, EDGE.seconds);
    expect(s.at(16, 16)).toBe(1);
    expect(s.at(16 + EDGE.to + 1, 16)).toBe(0);
    expect(s.whole).toBe(EDGE.from);
  });

  it('reaches further the way one walks, where more is loaded', () => {
    const s = new Standing();
    for (let x = -2; x <= 4; x++) for (let z = -3; z <= 3; z++) s.come(`${x},${z}`, x, z);
    for (let t = 0; t < 4; t += 1 / 60) s.step({ x: 1, z: 16 }, 1 / 60, { x: 1, z: 0 });
    expect(s.at(1 + EDGE.to, 16)).toBe(1);
    expect(s.at(1 + EDGE.to + EDGE.ahead + 1, 16)).toBe(0);
    expect(s.at(1, 16 + EDGE.to + 1)).toBe(0);
  });

  it('leaves a late chunk to the far land, however near it is', () => {
    const s = new Standing();
    around(s, '1,0');
    run(s, 2);
    expect(s.at(40, 16)).toBe(0);
    expect(s.whole).toBe(16); // it begins 16 m from the player
    s.come('1,0', 1, 0);
    run(s, 2);
    expect(s.whole).toBe(EDGE.from);
  });

  it('keeps a chunk that leaves until it has gone from the picture', () => {
    const s = new Standing();
    around(s);
    run(s, 2);
    expect(s.leave('0,0')).toBe(false);
    run(s, EDGE.seconds + 0.1);
    expect(s.leave('0,0')).toBe(true);
    expect(s.at(16, 16)).toBe(0);
  });

  it('has room for what leaves on one side while more comes on the other', () => {
    const s = new Standing();
    around(s);
    run(s, 2);
    for (let z = -3; z <= 3; z++) { s.leave(`-3,${z}`); s.come(`4,${z}`, 4, z); s.come(`5,${z}`, 5, z); }
    s.step({ x: 1, z: 16 }, 1 / 60);
    expect(s.at(-70, 16)).toBeGreaterThan(0.9); // it goes little by little all the same
  });

  it('ends softly behind one too, where less is loaded', () => {
    const s = new Standing();
    for (let x = -2; x <= 4; x++) for (let z = -3; z <= 3; z++) s.come(`${x},${z}`, x, z);
    for (let t = 0; t < 4; t += 1 / 60) s.step({ x: 1, z: 16 }, 1 / 60, { x: 1, z: 0 });
    let last = 1;
    for (let d = 1; d < 80; d++) { const now = s.at(1 - d, 16); expect(last - now).toBeLessThan(0.1); last = now; }
    expect(last).toBe(0);
    expect(s.whole).toBe(EDGE.from + EDGE.behind);
  });

  it('keeps land the player changed as they left it, as long as it is loaded', () => {
    const s = new Standing();
    s.changed = (key) => key === '3,0';
    around(s);
    run(s, 2, 1);
    expect(s.at(126, 16)).toBe(1);
    expect(s.at(126, 40)).toBe(0);
  });

  it('starts new ground after a blow where the old one was', () => {
    const s = new Standing();
    const down = s.come('0,0', 0, 0);
    run(s, 2);
    down();
    s.come('0,0', 0, 0);
    s.step({ x: 16, z: 16 }, 1 / 60);
    expect(s.at(16, 16)).toBe(1);
  });
});

describe('islands in the sky, with no far land behind them', () => {
  it('stand whole for as far as they are loaded', () => {
    const s = new Standing();
    s.hasFarLand(false);
    around(s);
    run(s, 2);
    expect(s.at(110, 110)).toBe(1);
    expect(s.reach).toBe(Infinity);
    expect(s.leave('3,3')).toBe(false); // it can still be seen there
    s.hasFarLand(true);
    expect(s.leave('3,3')).toBe(false); // 80 m off: the edge runs through it
    expect(s.reach).toBeGreaterThan(EDGE.to * Math.SQRT2);
  });
});

describe('a kind drawn only within some distance', () => {
  it('asks each thing for its own', () => {
    const rows = new Float32Array([10, 0, 0, 1, 50, 0, 0, 1, 90, 0, 0, 1]);
    const t = troop(rows, 4, (i, out, o) => { out.set([rows[i * 4], 0, 0, 2], o); });
    const out = new Float32Array(12);
    expect(gather([t], 4, null, out, { x: 0, z: 0, from: 20, to: 80 })).toBe(1);
    expect(out[0]).toBe(50);
    expect(gather([t], 4, null, out)).toBe(3);
  });

  it('leans with a turn by the second border, and not for a step over one and back', () => {
    const way = new THREE.Vector3(1, 0, 0);
    expect(leanTo(way, -1, 4)).toBe(false);
    expect(way.toArray()).toEqual([1, 0, 0]);
    leanTo(way, -32, 0);
    expect(Math.abs(way.x)).toBeLessThan(0.35); // as much on both sides
    leanTo(way, -32, 0);
    expect(way.x).toBeLessThan(-0.35); // the row ahead
  });
});
