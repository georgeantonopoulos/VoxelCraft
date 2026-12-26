/**
 * Keeps what a game says about its visit (`src/core/log/gameLog.ts`), one entry per visit, for 30 days. The key in `_middleware.js`
 * stands before this too. Nothing about the sender is added.
 */
const LONGEST = 200_000, DAYS = 30;

export async function onRequestPost({ request, env }) {
  if (!env.LOGS) return new Response(null, { status: 204 });
  const text = await request.text();
  if (text.length > LONGEST) return new Response('too long', { status: 413 });
  let visit;
  try { visit = JSON.parse(text).visit; } catch { return new Response('not a log', { status: 400 }); }
  if (typeof visit !== 'string' || !/^[\w-]{8,40}$/.test(visit)) return new Response('not a log', { status: 400 });
  await env.LOGS.put(`visit/${visit}`, text, { expirationTtl: DAYS * 86400 });
  return new Response(null, { status: 204 });
}
