// Page heads for shared links and search engines. Plain JS so Node (tests, e2e server) and wrangler both run it.
export const SITE = 'Lit & Found';
const DESCRIPTION_MAX = 160;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE = /^[a-z]{2}$/i;

// The app's one-word screens (`src/app/`); any other path the app shows as "Page not found".
export const SCREENS = new Set(['me', 'add', 'login', 'admin', 'about', 'drive', 'hunt']);
const MISSING = { kind: 'missing' };

/**
 * Which public page a path is, with the arguments its database call (if any) takes; `missing` for a path the app
 * does not have; null for the app's other screens.
 */
export function pageFor(pathname) {
  if (pathname === '/') return { kind: 'home' };
  const parts = pathname.split('/').filter(Boolean).map(decodePart);
  if (parts.includes(null)) return MISSING;
  if (parts.length === 1) return SCREENS.has(parts[0]) ? null : MISSING;
  if (parts.length !== 2) return MISSING;
  const [first, second] = parts;
  if (first === 'd') return { kind: 'display', rpc: 'display_detail', args: { p_slug: second } };
  if (first === 'tour') return UUID.test(second) ? { kind: 'tour', rpc: 'tour_detail', args: { p_id: second } } : MISSING;
  if (first === 'u') return null;
  if (STATE.test(first)) return { kind: 'city', rpc: 'city_page', args: { p_state: first, p_city: second } };
  return MISSING;
}

function decodePart(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const cityName = (city) => city.replace(/,\s*[A-Za-z]{2}\s*$/, '').trim();

function clip(text) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= DESCRIPTION_MAX ? flat : `${flat.slice(0, DESCRIPTION_MAX - 1).replace(/\s+\S*$/, '')}…`;
}

const photoLink = (supabaseUrl, path) =>
  `${supabaseUrl}/storage/v1/object/public/photos/${path.split('/').map(encodeURIComponent).join('/')}`;

const ICON = { path: '/icon-512.png', size: 512, alt: `${SITE} app icon` };

/** The path a row's page is filed under, whatever case or trailing slash the link was typed with. */
function canonicalPath(page, row) {
  if (page.kind === 'display') return `/d/${encodeURIComponent(row.slug)}`;
  if (page.kind === 'city') return `/${row.state.toLowerCase()}/${encodeURIComponent(row.slug)}`;
  if (page.kind === 'tour') return `/tour/${row.id}`;
  return '/';
}

function pageHead(page, row, origin, fields) {
  return { image: `${origin}${ICON.path}`, imageAlt: ICON.alt, imageSize: ICON.size, large: false, url: `${origin}${canonicalPath(page, row)}`, ...fields };
}

/** The head for a page from its database row; a missing or unlisted row is kept out of search results. */
export function headFor(page, row, { origin, supabaseUrl }) {
  if (page.kind === 'missing') return { title: SITE, noindex: true };
  if (page.kind === 'home') {
    return pageHead(page, row, origin, {
      title: SITE,
      description: 'A night map of Christmas and holiday lights: photos, stars, what is lit tonight and the best lights routes near you.',
    });
  }
  if (page.kind === 'display' && row?.status === 'live') {
    const where = `${cityName(row.city)}${row.state ? `, ${row.state}` : ''}`;
    const photo = row.photos?.find((p) => !p.pending);
    const shown = photo ? { image: photoLink(supabaseUrl, photo.full), imageAlt: `Holiday lights at ${row.title}`, imageSize: null, large: true } : {};
    return pageHead(page, row, origin, {
      title: `${row.title} · Holiday lights in ${where}`,
      description: clip(row.description || `Holiday lights in ${where}: photos, hours and whether they are lit tonight.`),
      ...shown,
    });
  }
  if (page.kind === 'city' && row) {
    const count = `${row.display_count} holiday light display${row.display_count === 1 ? '' : 's'}`;
    return pageHead(page, row, origin, {
      title: `Christmas lights in ${row.name}, ${row.state}`,
      description: `${count} in ${row.name}, ${row.state}, with the best streets and what is lit tonight.`,
    });
  }
  if (page.kind === 'tour' && row) {
    const stops = row.stops?.length ?? 0;
    return pageHead(page, row, origin, {
      title: `${row.name} · a holiday lights tour`,
      description: `A ${row.travel === 'walk' ? 'walking' : 'driving'} tour of holiday lights with ${stops} stop${stops === 1 ? '' : 's'}.`,
    });
  }
  return { title: SITE, noindex: true };
}

/** The tags for a head, title first. */
export function headTags(head) {
  const title = head.title === SITE ? SITE : `${head.title} | ${SITE}`;
  const tags = [`<title>${escapeHtml(title)}</title>`];
  if (head.noindex) return [...tags, '<meta name="robots" content="noindex" />'].join('');
  const meta = (attr, key, value) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  return [
    ...tags,
    meta('name', 'description', head.description),
    `<link rel="canonical" href="${escapeHtml(head.url)}" />`,
    meta('property', 'og:site_name', SITE),
    meta('property', 'og:type', 'website'),
    meta('property', 'og:title', head.title),
    meta('property', 'og:description', head.description),
    meta('property', 'og:url', head.url),
    meta('property', 'og:image', head.image),
    meta('property', 'og:image:alt', head.imageAlt),
    ...(head.imageSize ? [meta('property', 'og:image:width', head.imageSize), meta('property', 'og:image:height', head.imageSize)] : []),
    meta('name', 'twitter:card', head.large ? 'summary_large_image' : 'summary'),
  ].join('');
}

/** The app page with its title swapped for the page's own tags. */
export function withHead(html, tags) {
  const titled = html.replace(/<title>[^<]*<\/title>/, () => tags);
  return titled === html ? html.replace('</head>', () => `${tags}</head>`) : titled;
}

export function sitemapXml(origin, { displays, cities }) {
  const paths = ['/', ...cities.map((c) => `/${c}`), ...displays.map((slug) => `/d/${encodeURIComponent(slug)}`)];
  const urls = paths.map((p) => `<url><loc>${escapeHtml(`${origin}${p}`)}</loc></url>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

export const robotsTxt = (origin) => `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`;
