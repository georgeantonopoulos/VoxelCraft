/**
 * Cloudflare Pages: a preview that only opens with its link (`/?key=...`).
 * The first visit stores the key in a cookie; every file is behind it.
 * The keys are the Pages secrets PREVIEW_KEY and FRIEND_KEY: two links, so that one can be shut (delete its secret, publish again) and the
 * other goes on. With neither secret the site stays shut.
 */
const COOKIE = 'grove_key';

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const keys = [env.PREVIEW_KEY, env.FRIEND_KEY].filter(Boolean);
  const key = url.searchParams.get('key');
  if (keys.includes(key)) {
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
  if (!keys.some((k) => cookies.includes(`${COOKIE}=${k}`))) {
    return new Response('This preview opens with its link.', {
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    });
  }
  const page = await next();
  const asset = url.pathname.startsWith('/assets/');
  // A file that is not there (a page opened while a new version goes up) is answered with the start page: never let that be kept in its name.
  if (asset && (page.headers.get('Content-Type') ?? '').includes('text/html')) {
    return new Response('Not here (yet).', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    });
  }
  const out = new Response(page.body, page);
  out.headers.set('X-Robots-Tag', 'noindex');
  // Private: shared caches must not hand the files to someone without the key.
  out.headers.set('Cache-Control', asset ? 'private, max-age=31536000, immutable' : 'private, no-cache');
  return out;
}
