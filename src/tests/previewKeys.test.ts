import { describe, expect, it } from 'vitest';
import { onRequest } from '../../functions/_middleware.js';

const ask = (env: Record<string, string>, path = '/', cookie = ''): Promise<Response> =>
  onRequest({ request: new Request(`https://game.test${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env, next: async () => new Response('the game') });
const both = { PREVIEW_KEY: 'mine', FRIEND_KEY: 'theirs' };

describe('the links of the private preview', () => {
  it('opens with either key, and each browser keeps the key it came with', async () => {
    for (const key of ['mine', 'theirs']) {
      const first = await ask(both, `/?key=${key}`);
      expect(first.status).toBe(302);
      expect(first.headers.get('Set-Cookie')).toContain(`grove_key=${key};`);
      expect((await ask(both, '/', `grove_key=${key}`)).status).toBe(200);
    }
  });
  it('taking the shared key away shuts that link and leaves the other open', async () => {
    const one = { PREVIEW_KEY: 'mine' };
    expect((await ask(one, '/', 'grove_key=theirs')).status).toBe(401);
    expect((await ask(one, '/?key=theirs')).status).toBe(401);
    expect((await ask(one, '/', 'grove_key=mine')).status).toBe(200);
  });
  it('stays shut without a key, with a wrong or empty one, and with no secret set', async () => {
    for (const path of ['/', '/?key=', '/?key=wrong', '/?key=undefined']) expect((await ask(both, path)).status).toBe(401);
    for (const cookie of ['grove_key=', 'grove_key=undefined', 'grove_key=null']) expect((await ask({}, '/', cookie)).status).toBe(401);
    for (const env of [{}, { PREVIEW_KEY: '', FRIEND_KEY: '' }]) expect((await ask(env as Record<string, string>, '/?key=')).status).toBe(401);
  });
});
