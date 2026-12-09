#!/usr/bin/env node
// Loads the guide's places (data/givemethemike-2026.json) as live displays:
//   op run --env-file=db.<dev|prod>.env -- node scripts/load-places.mjs [<database URL>] [--file <json>]
// PROD gets only public-facing places; DEV and local databases get every place. Safe to re-run:
// rows are matched on (source, source_id), and a display a moderator removed stays removed.
import { readFileSync } from 'node:fs';
import { authDefaults, copy, psql, seasonYear } from './db.mjs';
import { databaseUrl, targetOf } from './projects.mjs';
import { DATA_FILE, SOURCE } from './pull-places.mjs';

export const GUIDE_ACCOUNT = {
  id: '00000000-0000-4000-a000-000000000001',
  email: 'guide-import@glowsota.invalid',
  handle: 'glowsota_guide',
  display_name: 'Lit & Found',
};

function slugify(s) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function cityOf(p) {
  const city = p.city || p.title;
  return p.state && p.state !== 'MN' ? `${city}, ${p.state}` : city;
}

/** One guide place as a displays row; null when it cannot be a valid row. */
export function toDisplay(p) {
  const title = p.title.trim().slice(0, 80);
  if (title.length < 3 || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null;
  const city = cityOf(p);
  const tags = [/^free/i.test(p.cost ?? 'free') ? 'free' : 'ticketed'];
  if (p.fm_station) tags.push('music_sync');
  const hours = [p.hours, p.nights && `(${p.nights})`].filter(Boolean).join(' ') || null;
  return {
    source: SOURCE,
    source_id: p.source_id,
    slug: `${slugify(title).slice(0, 60)}-${slugify(city)}`.slice(0, 90),
    confirmed_year: seasonYear(p.starts_on ? `${p.starts_on}T12:00:00Z` : Date.now()),
    title,
    location: `SRID=4326;POINT(${p.lng} ${p.lat})`,
    address: (p.address || `${p.title}, ${city}`).slice(0, 200),
    city,
    zip: p.zip,
    tags,
    fm_station: p.fm_station,
    hours,
    website: /^https?:\/\//.test(p.website ?? '') ? p.website : null,
    starts_on: p.starts_on,
    ends_on: p.ends_on,
    light_count: p.light_count,
    cost: p.cost ? p.cost.slice(0, 80) : null,
  };
}

/** The rows a target gets: PROD only public-facing places. */
export function selectPlaces(places, target) {
  const seen = new Set();
  return places
    .filter((p) => target !== 'prod' || p.public)
    .map(toDisplay)
    .filter(Boolean)
    .map((d) => {
      const slug = seen.has(d.slug) ? `${d.slug}-${d.source_id.toLowerCase()}` : d.slug;
      seen.add(slug);
      return { ...d, slug };
    });
}

const COLS = [
  'source', 'source_id', 'slug', 'confirmed_year', 'title', 'location', 'address', 'city', 'zip', 'tags',
  'fm_station', 'hours', 'website', 'starts_on', 'ends_on', 'light_count', 'cost',
];
const UPDATED = COLS.filter((c) => !['source', 'source_id', 'slug'].includes(c));

export function toSql(rows) {
  const a = GUIDE_ACCOUNT;
  return [
    '\\set ON_ERROR_STOP 1',
    'begin;',
    'set local search_path = public, extensions;',
    `insert into auth.users (id, email) values ('${a.id}', '${a.email}') on conflict (id) do nothing;`,
    authDefaults(`select '${a.id}'::uuid`),
    `update profiles set handle = '${a.handle}', display_name = '${a.display_name}' where id = '${a.id}';`,
    `create temp table places on commit drop as select ${COLS.join(', ')} from displays limit 0;`,
    copy('places', COLS, rows),
    // A slug a user already took gets the guide id on the end.
    `update places p set slug = p.slug || '-' || lower(p.source_id)
      where exists (select 1 from displays d where d.slug = p.slug
                     and (d.source, d.source_id) is distinct from (p.source, p.source_id));`,
    `insert into displays (${COLS.join(', ')}, address_source, created_by, status)
     select ${COLS.map((c) => `p.${c}`).join(', ')}, 'guide', '${a.id}', 'live' from places p
      where not exists (select 1 from location_optouts o where st_dwithin(o.location, p.location, 30))
     on conflict (source, source_id) do update
       set ${UPDATED.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = now();`,
    // A place that left the guide or stopped being public goes off the map; a moderator's choice stays.
    `update displays set status = 'removed', updated_at = now()
      where source = '${SOURCE}' and status = 'live' and source_id not in (select source_id from places);`,
    `select count(*) filter (where status = 'live') || ' live, ' || count(*) filter (where status <> 'live') || ' not live'
       from displays where source = '${SOURCE}';`,
    'commit;',
    '',
  ].join('\n');
}

function parseArgs(argv) {
  const opts = { file: DATA_FILE };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file') opts.file = argv[++i];
    else rest.push(argv[i]);
  }
  if (rest.length > 1) throw new Error('usage: node scripts/load-places.mjs [<database URL>] [--file <json>]');
  return { ...opts, db: databaseUrl(rest[0]) };
}

function main() {
  const { db, file } = parseArgs(process.argv.slice(2));
  const target = targetOf(db);
  const rows = selectPlaces(JSON.parse(readFileSync(file, 'utf8')), target);
  const out = psql(db, ['-At', '-f', '-'], toSql(rows));
  console.log(`Loaded ${rows.length} guide places into ${target.toUpperCase()}: ${out.trim()}.`);
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    console.error(`load-places: ${e.message}`);
    process.exit(1);
  }
}
