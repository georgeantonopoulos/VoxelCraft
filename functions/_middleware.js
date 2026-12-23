/**
 * Cloudflare Pages: a preview that only opens with its link (`/?key=...`).
 * The first visit stores the key in a cookie; every file is behind it.
 * The key is the Pages secret PREVIEW_KEY. Without that secret the site stays shut.
 */
const COOKIE = 'grove_key';

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const key = env.PREVIEW_KEY;
  if (key && url.searchParams.get('key') === key) {
    url.searchParams.delete('key');
    return new Response(null, {
      status: 302,
      headers: {
        Location: url.pathname + url.search,
        'Set-Cookie': `${COOKIE}=${key}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
      },
    });
  }
  const cookies = (request.headers.get('Cookie') ?? '').split(/;\s*/);
  if (!key || !cookies.includes(`${COOKIE}=${key}`)) {
    return new Response('This preview opens with its link.', {
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    });
  }
  const page = await next();
  const out = new Response(page.body, page);
  out.headers.set('X-Robots-Tag', 'noindex');
  // Private: shared caches must not hand the files to someone without the key.
  out.headers.set('Cache-Control', url.pathname.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-cache');
  return out;
}
