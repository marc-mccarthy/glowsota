// The site's Worker. Files in dist are served before it runs, except `/` (wrangler.jsonc); every other path reaches
// it: the app page (with a page's own head for the home, display, city and tour links), /sitemap.xml and /robots.txt.
import { headFor, headTags, pageFor, robotsTxt, sitemapXml, withHead } from './meta.mjs';

// Responses made here skip public/_headers, so the page gets its `/*` headers here (a test keeps them equal).
export const PAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
};
// A slow database must not hold up the page; past this the plain app page goes out.
const DB_TIMEOUT_MS = 2500;
const HEAD_CACHE_SECONDS = 300;

async function rpc(env, name, args) {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(DB_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return response.json();
}

const configured = (env) => !!(env.SUPABASE_URL && env.SUPABASE_KEY);
// The custom domain once there is one, so every host files its pages under it.
const siteOrigin = (env, url) => (env.SITE_ORIGIN || url.origin).replace(/\/+$/, '');

/** The page's own head, or null for a plain app path, an unset database or a failed call. */
async function headOf(page, env, url) {
  if (!page || (page.rpc && !configured(env))) return null;
  try {
    const row = page.rpc ? await rpc(env, page.rpc, page.args) : null;
    return headFor(page, row, { origin: siteOrigin(env, url), supabaseUrl: env.SUPABASE_URL });
  } catch (error) {
    console.error(`page head for ${url.pathname}: ${error.message}`);
    return null;
  }
}

// `caches` exists only on Cloudflare, and works only on a custom domain (not workers.dev or behind Access).
const edgeCache = () => globalThis.caches?.default;

/** A head kept at the edge for a few minutes, so a link shared widely does not call the database on every load. */
async function keptHeadOf(page, env, url, ctx) {
  const cache = edgeCache();
  if (!cache || !page?.rpc) return headOf(page, env, url);
  const key = new Request(`${url.origin}/__head/${page.rpc}?${new URLSearchParams(page.args)}`);
  const kept = await cache.match(key);
  if (kept) return kept.json();
  const head = await headOf(page, env, url);
  if (head) {
    const put = cache.put(key, Response.json(head, { headers: { 'Cache-Control': `max-age=${HEAD_CACHE_SECONDS}` } }));
    if (ctx?.waitUntil) ctx.waitUntil(put);
    else await put;
  }
  return head;
}

async function appPage(request, env, url, ctx) {
  const [shell, head] = await Promise.all([env.ASSETS.fetch(new Request(new URL('/', url))), keptHeadOf(pageFor(url.pathname), env, url, ctx)]);
  if (!shell.ok) return shell;
  const html = head ? withHead(await shell.text(), headTags(head)) : await shell.text();
  // A missing or unlisted page still sends the app, which says so, but crawlers drop the link.
  return new Response(request.method === 'HEAD' ? null : html, {
    status: head?.noindex ? 404 : 200,
    headers: { ...PAGE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
}

async function sitemap(env, url) {
  if (!configured(env)) return new Response('The sitemap is not set up here.', { status: 404 });
  try {
    const entries = await rpc(env, 'sitemap_entries', {});
    return new Response(sitemapXml(siteOrigin(env, url), entries), {
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    });
  } catch (error) {
    console.error(`sitemap: ${error.message}`);
    return new Response('The sitemap is not available right now.', { status: 503, headers: { 'Retry-After': '300' } });
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/sitemap.xml') return sitemap(env, url);
    if (url.pathname === '/robots.txt') return new Response(robotsTxt(siteOrigin(env, url)), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    // A missing file (a stale bundle name) is a 404, not the app page.
    if (/\.[a-z0-9]+$/i.test(url.pathname.split('/').pop())) return new Response('Not found', { status: 404 });
    return appPage(request, env, url, ctx);
  },
};
