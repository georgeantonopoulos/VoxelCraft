import { describe, expect, it } from 'vitest';
import { shareOut } from '@core/gpu/passes';

describe('what each pass of the picture costs', () => {
  it('counts no moment twice where passes overlap', () => {
    // The small pass was begun while the scene was still being painted.
    const r = shareOut([{ name: 'scene', frame: 0, a: 0, b: 8 }, { name: 'glow', frame: 0, a: 2, b: 9 }], 1);
    expect(r.passes.scene.mean).toBe(8);
    expect(r.passes.glow.mean).toBe(1);
    expect(r.whole.middle).toBe(9);
  });

  it('gives shadows their own time though the scene was begun before them', () => {
    const r = shareOut([{ name: 'scene', frame: 0, a: 3, b: 10 }, { name: 'shadows', frame: 0, a: 0, b: 3 }], 1);
    expect(r.passes.shadows.mean).toBe(3);
    expect(r.passes.scene.mean).toBe(7);
  });

  it('spreads what is not drawn in every frame, and leaves out times that run backwards', () => {
    const r = shareOut([{ name: 'sky', frame: 1, a: 20, b: 24 }, { name: 'sky', frame: 3, a: 9, b: 1 }], 4);
    expect(r.passes.sky).toEqual({ mean: 1, middle: 4, most: 4, frames: 1, calls: 1 });
  });
});
