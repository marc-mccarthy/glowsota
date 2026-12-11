// The site's Worker. Files in dist are served before it runs; every other path reaches it: the app page (with a
// page's own head for display, city and tour links), /sitemap.xml and /robots.txt.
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

async function appPage(request, env, url) {
  const shell = await env.ASSETS.fetch(new Request(new URL('/', url)));
  if (!shell.ok) return shell;
  let html = await shell.text();
  const page = pageFor(url.pathname);
  let status = 200;
  if (page && configured(env)) {
    try {
      const row = await rpc(env, page.rpc, page.args);
      const head = headFor(page, row, { origin: url.origin, supabaseUrl: env.SUPABASE_URL, pathname: url.pathname });
      // A missing or unlisted page still sends the app, which says so, but crawlers drop the link.
      if (head.noindex) status = 404;
      html = withHead(html, headTags(head));
    } catch (error) {
      console.error(`page head for ${url.pathname}: ${error.message}`);
    }
  }
  return new Response(request.method === 'HEAD' ? null : html, {
    status,
    headers: { ...PAGE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
}

async function sitemap(env, url) {
  if (!configured(env)) return new Response('The sitemap is not set up here.', { status: 404 });
  try {
    const entries = await rpc(env, 'sitemap_entries', {});
    return new Response(sitemapXml(url.origin, entries), {
      headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    });
  } catch (error) {
    console.error(`sitemap: ${error.message}`);
    return new Response('The sitemap is not available right now.', { status: 503, headers: { 'Retry-After': '300' } });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/sitemap.xml') return sitemap(env, url);
    if (url.pathname === '/robots.txt') return new Response(robotsTxt(url.origin), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    // A missing file (a stale bundle name) is a 404, not the app page.
    if (/\.[a-z0-9]+$/i.test(url.pathname.split('/').pop())) return new Response('Not found', { status: 404 });
    return appPage(request, env, url);
  },
};
