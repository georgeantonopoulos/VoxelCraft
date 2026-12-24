import { describe, expect, it } from 'vitest';
import { SMITHING, Smithing } from '@features/building/logic/smithing';

describe('hinges from copper in a campfire', () => {
  it('two nuggets, a few seconds of heat, a few blows', () => {
    const s = new Smithing();
    expect(s.lay('a', 1)).toBe('few');
    expect(s.lay('a', 2)).toBe('laid');
    expect(s.strike()).toBe('cold');
    let glowed = 0;
    for (let t = 0; t < SMITHING.heatSeconds + 2; t += 0.1) if (s.warm(0.1)) glowed++;
    expect(glowed).toBe(1); // said once
    for (let i = 1; i < SMITHING.blows; i++) expect(s.strike()).toBe('beaten');
    expect(s.strike()).toBe('done');
    expect(s.fire).toBeNull();
    expect(s.lay('a', 2)).toBe('laid'); // and the next pair starts cold
    expect(s.strike()).toBe('cold');
  });

  it('a fire put out ends the work; another fire going out does not', () => {
    const s = new Smithing();
    s.lay('a', 2);
    s.leave('b');
    expect(s.lay('a', 2)).toBe('already');
    s.leave('a');
    expect(s.warm(100)).toBe(false);
    expect(s.lay('b', 2)).toBe('laid');
  });
});
