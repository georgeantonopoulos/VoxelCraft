import { describe, expect, it } from 'vitest';
import { Diary } from '@core/log/gameLog';

describe('the diary of a visit', () => {
  it('counts an error that keeps coming instead of filling up with it', () => {
    const d = new Diary();
    expect(d.add({ s: 1, what: 'error', text: 'broken' })).toBe(true);
    expect(d.add({ s: 9, what: 'error', text: 'broken' })).toBe(false);
    expect(d.lines).toEqual([{ s: 1, what: 'error', text: 'broken', times: 2, last: 9 }]);
  });
  it('stops at thirty different errors', () => {
    const d = new Diary();
    for (let i = 0; i < 99; i++) d.add({ s: i, what: 'error', text: `chunk ${i}` });
    expect(d.lines.length).toBe(30);
  });
  it('lets old blows go, never errors, the start or what the player said', () => {
    const d = new Diary();
    for (const what of ['start', 'error', 'bug']) d.add({ s: 0, what, text: what });
    for (let i = 0; i < 1000; i++) d.add({ s: i, what: 'dig' });
    expect(d.lines.length).toBe(300);
    expect(d.dropped).toBe(703);
    expect(d.lines.slice(0, 3).map((l) => l.what)).toEqual(['start', 'error', 'bug']);
    expect(d.lines.at(-1)!.s).toBe(999);
  });
});

describe('/bug', () => {
  it('says where one stands and what is in the hand', async () => {
    const { runCommand } = await import('@/state/CommandStore');
    const { updatePlayerState } = await import('@core/player/PlayerState');
    const { lastLine } = await import('@core/log/gameLog');
    updatePlayerState(1.234, 5, -6, 0.5);
    runCommand('/bug a pale slab');
    expect(lastLine()).toMatchObject({ what: 'bug', text: 'a pale slab', at: [1.23, 5, -6], facing: 0.5 });
    expect(lastLine()).toHaveProperty('hand');
  });
});
