#!/usr/bin/env node
// Demo data for DEV and local databases, never PROD:
//   op run --env-file=db.dev.env -- node scripts/seed-demo.mjs [<database URL>] [--count N] [--real-addresses] [--remove]
// The same seed, count and database contents always give the same rows. Seeding replaces earlier demo data.
// Demo accounts also star, comment, check in and add photos on the real guide places (scripts/load-places.mjs).
import { authDefaults, copy, psql, rows, seasonYear } from './db.mjs';
import * as C from './demo-content.mjs';
import { databaseUrl, targetOf } from './projects.mjs';

export const SEED = 20261209;
export const ACCOUNTS = 200;
export const PHOTO_POOL = 48;
export const SPACING_M = 32;
const SNAP_M = 80;
const MIN = 60e3;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const M_PER_DEG = 111320;

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tools(seed) {
  const next = random(seed);
  const int = (a, b) => a + Math.floor(next() * (b - a + 1));
  const pick = (arr) => arr[Math.floor(next() * arr.length)];
  const hex = (n) => Array.from({ length: n }, () => Math.floor(next() * 16).toString(16)).join('');
  const sample = (arr, k) => {
    const copy = arr.slice();
    const n = Math.min(k, copy.length);
    for (let i = 0; i < n; i++) {
      const j = i + Math.floor(next() * (copy.length - i));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, n);
  };
  const weighted = (items, weightOf) => {
    let r = next() * items.reduce((s, x) => s + weightOf(x), 0);
    for (const x of items) if ((r -= weightOf(x)) < 0) return x;
    return items[items.length - 1];
  };
  const uuid = () => {
    const h = hex(32);
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${pick(['8', '9', 'a', 'b'])}${h.slice(17, 20)}-${h.slice(20)}`;
  };
  return { next, int, pick, hex, sample, weighted, uuid, chance: (p) => next() < p };
}

export function distanceM(a, b) {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(x, b.lat - a.lat) * M_PER_DEG;
}

function move(p, northM, eastM) {
  return { lat: p.lat + northM / M_PER_DEG, lng: p.lng + eastM / (M_PER_DEG * Math.cos(p.lat * (Math.PI / 180))) };
}

/** Points bucketed in square cells (cos 45° for longitude, so cells stay at least `cellM` wide in the metro). */
class Grid {
  constructor(cellM) {
    this.cell = cellM / M_PER_DEG;
    this.cells = new Map();
  }
  key(cx, cy) {
    return `${cx},${cy}`;
  }
  coords(p) {
    return [Math.floor((p.lng * Math.SQRT1_2) / this.cell), Math.floor(p.lat / this.cell)];
  }
  add(p) {
    const k = this.key(...this.coords(p));
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push(p);
  }
  near(p, radiusM) {
    const [cx, cy] = this.coords(p);
    const out = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const q of this.cells.get(this.key(cx + dx, cy + dy)) ?? []) if (distanceM(p, q) <= radiusM) out.push(q);
    return out;
  }
}

function ordinal(n) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}

function makeAccounts(t) {
  const handles = new Set();
  return Array.from({ length: ACCOUNTS }, (_, i) => {
    let handle;
    do handle = `${t.pick(C.HANDLE_A)}_${t.pick(C.HANDLE_B)}${t.int(1, 99)}`;
    while (handles.has(handle));
    handles.add(handle);
    return {
      id: t.uuid(),
      email: `demo-${i + 1}@demo.glowsota.invalid`,
      handle,
      display_name: `${t.pick(C.FIRST_NAMES)} ${t.pick([...C.LAST_INITIALS])}.`,
      trust_level: t.chance(0.3) ? 1 : 0,
    };
  });
}

/** A made-up street grid around a center, with house slots every 36 m on alternating sides. */
function makeNeighborhood(t, center) {
  const block = t.int(170, 230);
  const ew = t.int(2, 5);
  const ns = t.int(2, 5);
  const light = t.chance(0.15);
  const ewNames = t.sample(C.EW_NAMES, ew);
  const nsNames = t.sample(C.NS_NAMES, ns);
  const ordinals = t.chance(0.4) ? t.int(20, 120) : 0;
  const streets = [];
  const addStreet = (name, along) => {
    const base = t.int(1, 60) * 100;
    const length = (along === 'ew' ? ns : ew) * block;
    const hot = t.chance(0.22);
    const slots = [];
    for (let pos = 0, k = 0; pos <= length; pos += 18, k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const number = base + Math.floor(pos / block) * 100 + 2 * Math.floor((pos % block) / 18) + (side < 0 ? 1 : 0);
      slots.push({ pos, side, number });
    }
    streets.push({ name, along, hot, slots, length });
  };
  for (let i = 0; i < ew; i++)
    addStreet(ordinals ? `${ordinal(ordinals + i)} St` : `${ewNames[i]} ${t.pick(C.EW_SUFFIX)}`, 'ew');
  for (let i = 0; i < ns; i++) addStreet(`${nsNames[i]} ${t.pick(C.NS_SUFFIX)}`, 'ns');
  let ewIndex = 0;
  let nsIndex = 0;
  for (const s of streets) {
    const i = s.along === 'ew' ? ewIndex++ : nsIndex++;
    const count = s.along === 'ew' ? ew : ns;
    const offset = (i - (count - 1) / 2) * block;
    s.points = s.slots.map(({ pos, side, number }) => {
      const along = pos - s.length / 2;
      const p = s.along === 'ew' ? move(center, offset + side * 15, along) : move(center, along, offset + side * 15);
      return { ...p, number };
    });
  }
  return { streets, light, show: t.chance(0.05) };
}

function fill(text, values) {
  return text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
}

function describe(t, kind, owner, values) {
  if (t.chance(0.1)) return null;
  const usable = (lines) => lines.filter((l) => values.fm || !l.includes('{fm}'));
  const lines =
    kind === 'show'
      ? t.sample(C.SHOW_LINES, 2)
      : t.sample(usable(owner ? C.OWNER_LINES : C.VISITOR_LINES), owner ? t.int(2, 3) : t.int(1, 2));
  return lines.map((l) => fill(l, values)).join(' ');
}

function tagsFor(t, kind) {
  const tags = [];
  if (kind === 'show') {
    tags.push(t.chance(0.5) ? 'drive_by' : 'walk_through');
    if (t.chance(0.4)) tags.push('music_sync');
    tags.push(t.chance(0.4) ? 'ticketed' : 'free');
    if (t.chance(0.6)) tags.push('accessible');
    return tags;
  }
  tags.push(t.chance(0.15) ? 'walk_through' : 'drive_by');
  if (t.chance(0.18)) tags.push('music_sync');
  tags.push('free');
  if (t.chance(0.25)) tags.push('accessible');
  if (t.chance(0.06)) tags.push('contest');
  return tags;
}

function slugify(title) {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'display'
  );
}

/**
 * Every demo row, from the fixed seed. `addresses` are real address points ({full_address, city, zip, lng, lat});
 * `blocked` are points no display may be placed near (real displays and opt-outs). Times count back from `now`.
 */
export function generate({ count, now, addresses = [], blocked = [], real = [] }) {
  const t = tools(SEED);
  const year = seasonYear(now);
  const ts = (agoMs) => new Date(now - Math.round(agoMs)).toISOString();
  const accounts = makeAccounts(t);
  const trusted = accounts.filter((a) => a.trust_level >= 1);

  const taken = new Grid(SPACING_M * 1.1);
  for (const p of blocked) taken.add(p);
  const free = (p) => taken.near(p, SPACING_M).length === 0;
  const addressGrid = new Grid(SNAP_M * 1.1);
  for (const a of addresses) addressGrid.add({ ...a, used: false });

  const perPoster = Math.ceil(count / ACCOUNTS);
  const slotSpacing = Math.max(6 * HOUR, Math.floor((45 * DAY) / perPoster));
  const posterSlots = new Map();
  const slugs = new Set();
  const out = { accounts, displays: [], photos: [], comments: [], likes: [], checkins: [], tours: [], tourStars: [] };

  // A small address table fills up; after 20 empty neighborhoods in a row, made-up grids around the city list take over.
  let emptyInARow = 0;
  const onAddresses = () => addresses.length > 0 && emptyInARow < 20;
  const centerFor = () => {
    if (onAddresses()) {
      const a = t.pick(addresses);
      const c = move(a, t.int(-600, 600), t.int(-600, 600));
      return { ...c, city: a.city || 'Minneapolis', zip: a.zip || null };
    }
    const city = t.weighted(C.CITIES, (c) => c.weight);
    return { ...move(city, t.int(-4500, 4500), t.int(-4500, 4500)), city: city.name, zip: city.zip };
  };

  const place = (slot, street, center) => {
    if (onAddresses()) {
      const near = addressGrid
        .near(slot, SNAP_M)
        .filter((a) => !a.used)
        .sort((a, b) => distanceM(slot, a) - distanceM(slot, b));
      const a = near.find((x) => free(x));
      if (a) {
        a.used = true;
        const [number, ...rest] = a.full_address.split(' ');
        return {
          lng: a.lng, lat: a.lat, address: a.full_address, city: a.city || center.city, zip: a.zip || null,
          source: 'metrogis', street: rest.join(' ') || street.name, number,
        };
      }
      return null;
    }
    if (!free(slot)) return null;
    return {
      lng: slot.lng, lat: slot.lat, address: `${slot.number} ${street.name}`, city: center.city, zip: center.zip,
      source: 'pin', street: street.name, number: String(slot.number),
    };
  };

  for (let guard = 0; out.displays.length < count; guard++) {
    if (guard > 50000) throw new Error(`could only place ${out.displays.length} of ${count} demo displays`);
    const center = centerFor();
    const hood = makeNeighborhood(t, center);
    let showPlaced = !hood.show;
    const before = out.displays.length;
    for (const street of hood.streets) {
      const rate = street.hot ? 0.55 : hood.light ? 0.3 : 0.07;
      for (const slot of street.points) {
        if (out.displays.length >= count) break;
        const isShow = !showPlaced && t.chance(0.2);
        if (!isShow && !t.chance(rate)) continue;
        const spot = place(slot, street, center);
        if (!spot) continue;
        taken.add(spot);
        if (isShow) showPlaced = true;
        addDisplay({ spot, kind: isShow ? 'show' : 'house', hot: street.hot || hood.light });
      }
    }
    if (emptyInARow < 20) emptyInARow = out.displays.length === before ? emptyInARow + 1 : 0;
  }
  // Real places get activity as if listed 30 days ago; their counts and lit state are recounted in SQL.
  for (const d of real) {
    const createdAgo = 30 * DAY;
    const photographer = t.pick(accounts);
    if (t.chance(0.6)) {
      const name = `demo/night-${String(t.int(1, PHOTO_POOL)).padStart(2, '0')}`;
      out.photos.push({
        id: t.uuid(), display_id: d.id, user_id: photographer.id, path_full: `${name}.jpg`,
        path_thumb: `${name}-thumb.jpg`, created_at: ts(t.next() * createdAgo),
      });
    }
    addActivity({ ...d, created_by: null }, { others: accounts, createdAgo, yearsAgo: 0, season: 'christmas', hot: d.show, kind: d.show ? 'show' : 'house' });
  }
  addTours();
  return out;

  // About one saved tour for every 50 demo displays: 3 to 7 Christmas displays within 2.5 km, in nearest-next order.
  function addTours() {
    const xmas = out.displays.filter((d) => d.season === 'christmas' && d.confirmed_year >= year - 1);
    for (let i = 0; i < Math.floor(xmas.length / 50); i++) {
      const first = t.pick(xmas);
      const near = xmas.filter((d) => d !== first && distanceM(first, d) < 2500)
        .sort((a, b) => distanceM(first, a) - distanceM(first, b)).slice(0, 12);
      if (near.length < 2) continue;
      const left = t.sample(near, t.int(2, 6));
      const stops = [first];
      while (left.length) {
        const at = stops[stops.length - 1];
        left.sort((a, b) => distanceM(at, a) - distanceM(at, b));
        stops.push(left.shift());
      }
      const tour = {
        id: t.uuid(), created_by: t.pick(accounts).id,
        name: fill(t.pick(C.TOUR_NAMES), { city: first.city, street: first.address.replace(/^\S+\s+/, '') }).slice(0, 60),
        travel: t.chance(0.8) ? 'drive' : 'walk', season: 'christmas',
        stops: JSON.stringify(stops.map((d) => ({ kind: 'display', id: d.id }))),
        start: `SRID=4326;POINT(${first.lng} ${first.lat})`, is_demo: true, created_at: ts(t.int(1, 20 * 24) * HOUR),
      };
      out.tours.push(tour);
      for (const a of t.sample(accounts, t.weighted([0, 1, 3, 8, 20], (n) => ({ 0: 30, 1: 30, 3: 20, 8: 15, 20: 5 })[n]))) {
        out.tourStars.push({ tour_id: tour.id, user_id: a.id, created_at: tour.created_at });
      }
    }
  }

  function addDisplay({ spot, kind, hot }) {
    const poster = t.pick(accounts);
    const others = accounts.filter((a) => a.id !== poster.id);
    const season =
      kind === 'show' ? 'christmas' : t.weighted(['christmas', 'halloween', 'easter', 'july4'], (s) => ({ christmas: 95, halloween: 3, easter: 1, july4: 1 })[s]);
    const yearsAgo = t.weighted([0, 1, 2], (y) => [86, 11, 3][y]);
    const slot = posterSlots.get(poster.id) ?? 0;
    posterSlots.set(poster.id, slot + 1);
    const createdAgo = 30 * MIN + yearsAgo * 365 * DAY + slot * slotSpacing + t.int(0, 59) * MIN;

    const owner = kind === 'house' && t.chance(0.25);
    const tags = tagsFor(t, kind);
    const fm = tags.includes('music_sync') ? t.pick(C.FM) : null;
    const values = {
      surname: t.pick(C.SURNAMES), street: spot.street, number: spot.number, city: spot.city, fm,
      years: t.int(2, 25), count: `${t.int(5, 60)},000`,
    };
    const titles = season !== 'christmas' ? C.OTHER_SEASON_TITLES[season] : kind === 'show' ? C.SHOW_TITLES : C.HOUSE_TITLES;
    const title = fill(t.pick(titles), values).slice(0, 80);
    let slug;
    do slug = `${slugify(title)}-${t.hex(6)}`;
    while (slugs.has(slug));
    slugs.add(slug);

    const d = {
      id: t.uuid(), slug, season, confirmed_year: year - yearsAgo, title,
      description: describe(t, kind, owner, values), lng: spot.lng, lat: spot.lat, address: spot.address,
      city: spot.city, zip: spot.zip, address_source: spot.source, tags, fm_station: fm,
      hours: t.chance(0.85) ? t.pick(C.HOURS) : null, created_by: poster.id, owner_id: owner ? poster.id : null,
      created_at: ts(createdAgo), like_count: 0, comment_count: 0, last_lit_at: null, last_dark_at: null,
    };
    out.displays.push(d);

    t.sample([...Array(PHOTO_POOL).keys()], t.chance(0.65) ? 1 : 2).forEach((n, i) => {
      const name = `demo/night-${String(n + 1).padStart(2, '0')}`;
      out.photos.push({
        id: t.uuid(), display_id: d.id, user_id: poster.id, path_full: `${name}.jpg`, path_thumb: `${name}-thumb.jpg`,
        created_at: ts(createdAgo - (i + 1) * 1000),
      });
    });

    addActivity(d, { others, createdAgo, yearsAgo, season, hot, kind });
  }

  function addActivity(d, { others, createdAgo, yearsAgo, season, hot, kind }) {
    let r = t.next();
    if (hot) r = Math.max(r, t.next());
    if (kind === 'show') r = Math.max(r, t.next(), t.next());
    // Long tail: half get 2 or fewer, 1 in 10 about 7, 1 in 100 about 30, a rare few up to all 199 others.
    d.like_count = Math.min(others.length, Math.floor(2 / (1 - r) ** 0.6) - 1);
    for (const a of t.sample(others, d.like_count))
      out.likes.push({ display_id: d.id, user_id: a.id, created_at: ts(t.next() * createdAgo) });

    const commentCount = t.weighted([0, 1, 2, 3, 4, 5], (n) => [35, 25, 15, 10, 9, 6][n]) + (hot ? 1 : 0);
    for (const a of t.sample(others, commentCount))
      out.comments.push({ id: t.uuid(), display_id: d.id, user_id: a.id, body: t.pick(C.COMMENTS), created_at: ts(t.next() * createdAgo) });
    d.comment_count = commentCount;

    addCheckins(d, { others, createdAgo, yearsAgo, season, hot });
  }

  function addCheckins(d, { others, createdAgo, yearsAgo, season, hot }) {
    const users = t.sample(others, 6);
    const used = new Set();
    const lit = (agoMs) => {
      const who = users.pop();
      used.add(who.id);
      out.checkins.push({ display_id: d.id, user_id: who.id, state: 'lit', created_at: ts(agoMs) });
      if (!d.last_lit_at || ts(agoMs) > d.last_lit_at) d.last_lit_at = ts(agoMs);
    };
    if (season !== 'christmas' || yearsAgo > 0) {
      for (let i = t.int(0, 2); i > 0; i--) lit(createdAgo - t.next() * Math.min(20 * DAY, createdAgo - MIN));
      return;
    }
    for (let i = t.int(0, 2); i > 0 && createdAgo > 13 * HOUR; i--) lit(12 * HOUR + t.next() * (createdAgo - 13 * HOUR));
    const roll = t.next();
    if (roll < 0.06) {
      const who = t.pick(trusted.filter((a) => a.id !== d.created_by && !used.has(a.id)));
      const ago = t.next() * Math.min(6 * HOUR, createdAgo - MIN);
      out.checkins.push({ display_id: d.id, user_id: who.id, state: 'dark', created_at: ts(ago) });
      d.last_dark_at = ts(ago);
    } else if (roll < 0.06 + (hot ? 0.55 : 0.3)) {
      for (let i = t.int(1, 3); i > 0; i--) lit(t.next() * Math.min(11 * HOUR, createdAgo - MIN));
    }
  }
}

// ---------------------------------------------------------------- SQL

const TRIGGERS_OFF = 'alter table likes disable trigger user;\nalter table comments disable trigger user;\n';
const TRIGGERS_ON = 'alter table likes enable trigger user;\nalter table comments enable trigger user;\n';
// The count triggers are off while demo rows go, so the real displays demo accounts touched are recounted.
const DEMO_TOUCHED = `select a.display_id from (
    select display_id, user_id from likes union all select display_id, user_id from comments
    union all select display_id, user_id from checkins union all select display_id, user_id from photos) a
  join profiles p on p.id = a.user_id where p.is_demo`;
const MARK_TOUCHED = `create temp table if not exists touched (display_id uuid) on commit drop;
insert into touched ${DEMO_TOUCHED};
`;
const DELETE_DEMO = `delete from displays where is_demo;
delete from auth.users where id in (select id from profiles where is_demo);
`;
const RECOUNT_REAL = `update displays d set
    like_count = (select count(*) from likes l where l.display_id = d.id),
    comment_count = (select count(*) from comments c where c.display_id = d.id),
    last_lit_at = (select max(created_at) from checkins k where k.display_id = d.id and k.state = 'lit'),
    last_dark_at = (select max(created_at) from checkins k where k.display_id = d.id and k.state = 'dark')
  where d.id in (select display_id from touched) and not d.is_demo;
update displays d set cover_photo_id = c.id
  from (select distinct on (p.display_id) p.display_id, p.id from photos p order by p.display_id, p.created_at, p.id) c
 where d.id = c.display_id and d.cover_photo_id is null and d.id in (select display_id from touched) and not d.is_demo;
select refresh_display_scores();
`;
export const REMOVE_SQL = `${TRIGGERS_OFF}${MARK_TOUCHED}${DELETE_DEMO}${RECOUNT_REAL}${TRIGGERS_ON}`;

export function toSql(data) {
  const displays = data.displays.map((d) => ({
    ...d, location: `SRID=4326;POINT(${d.lng} ${d.lat})`, status: 'live', updated_at: d.created_at, is_demo: true,
  }));
  return [
    '\\set ON_ERROR_STOP 1',
    'begin;',
    'set local search_path = public, extensions;',
    TRIGGERS_OFF,
    MARK_TOUCHED,
    DELETE_DEMO,
    copy('auth.users', ['id', 'email'], data.accounts),
    'create temp table demo_profiles (id uuid, handle text, display_name text, trust_level smallint) on commit drop;',
    copy('demo_profiles', ['id', 'handle', 'display_name', 'trust_level'], data.accounts),
    `update profiles p set handle = d.handle, display_name = d.display_name, trust_level = d.trust_level, is_demo = true
  from demo_profiles d where p.id = d.id;`,
    authDefaults('select id from demo_profiles'),
    copy('displays', [
      'id', 'slug', 'season', 'confirmed_year', 'title', 'description', 'location', 'address', 'city', 'zip',
      'address_source', 'tags', 'fm_station', 'hours', 'created_by', 'owner_id', 'status', 'like_count',
      'comment_count', 'last_lit_at', 'last_dark_at', 'created_at', 'updated_at', 'is_demo',
    ], displays),
    copy('photos', ['id', 'display_id', 'user_id', 'path_full', 'path_thumb', 'width', 'height', 'moderation', 'created_at'],
      data.photos.map((p) => ({ ...p, width: 1200, height: 900, moderation: 'approved' }))),
    `update displays d set cover_photo_id = c.id
  from (select distinct on (p.display_id) p.display_id, p.id from photos p join displays x on x.id = p.display_id
        where x.is_demo order by p.display_id, p.created_at, p.id) c
 where d.id = c.display_id;`,
    copy('comments', ['id', 'display_id', 'user_id', 'body', 'status', 'created_at'], data.comments.map((c) => ({ ...c, status: 'approved' }))),
    copy('tours', ['id', 'created_by', 'name', 'travel', 'season', 'stops', 'start', 'is_demo', 'created_at'], data.tours),
    copy('tour_stars', ['tour_id', 'user_id', 'created_at'], data.tourStars),
    copy('likes', ['display_id', 'user_id', 'created_at'], data.likes),
    copy('checkins', ['display_id', 'user_id', 'state', 'created_at'], data.checkins),
    `insert into touched ${DEMO_TOUCHED};`,
    RECOUNT_REAL,
    TRIGGERS_ON,
    'commit;',
    'analyze displays; analyze photos; analyze comments; analyze likes; analyze checkins; analyze profiles; analyze tours;',
    '',
  ].join('\n');
}

// ---------------------------------------------------------------- command line

export function parseArgs(argv) {
  const opts = { count: 5000, remove: false, realAddresses: false };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--remove') opts.remove = true;
    else if (argv[i] === '--real-addresses') opts.realAddresses = true;
    else if (argv[i] === '--count') opts.count = Number(argv[++i]);
    else rest.push(argv[i]);
  }
  if (rest.length > 1)
    throw new Error('usage: node scripts/seed-demo.mjs [<database URL>] [--count N] [--real-addresses] [--remove]');
  if (!Number.isInteger(opts.count) || opts.count < 1 || opts.count > 100000)
    throw new Error('--count must be a whole number from 1 to 100000');
  const db = databaseUrl(rest[0]);
  if (targetOf(db) === 'prod') throw new Error('refusing PROD: demo data goes only on DEV and local databases');
  return { ...opts, db };
}

function main() {
  const { db, count, remove, realAddresses } = parseArgs(process.argv.slice(2));
  if (remove) {
    psql(db, ['-1', '-f', '-'], `set search_path = public, extensions;\n${REMOVE_SQL}`);
    console.log('Removed all demo data.');
    return;
  }
  // Off by default: a demo listing on a real family's address would send strangers to their door.
  const addresses = !realAddresses ? [] : rows(db, `select full_address, coalesce(city, ''), coalesce(zip, ''),
      st_x(geom::geometry), st_y(geom::geometry) from address_points order by id`)
    .map(([full_address, city, zip, lng, lat]) => ({ full_address, city, zip, lng: Number(lng), lat: Number(lat) }));
  const blocked = rows(db, `select st_x(location::geometry), st_y(location::geometry) from displays
      where not is_demo and status in ('pending', 'live')
    union all select st_x(location::geometry), st_y(location::geometry) from location_optouts
    order by 1, 2`).map(([lng, lat]) => ({ lng: Number(lng), lat: Number(lat) }));
  const real = rows(db, `select id, 'ticketed' = any(tags) or coalesce(light_count, 0) >= 100000 from displays
      where source is not null and status = 'live' order by id`).map(([id, show]) => ({ id, show: show === 't' }));
  const data = generate({ count, now: Math.floor(Date.now() / 1000) * 1000, addresses, blocked, real });
  psql(db, ['-f', '-'], toSql(data));
  const onAddresses = data.displays.filter((d) => d.address_source === 'metrogis').length;
  console.log(`Seeded ${data.displays.length} demo displays from ${ACCOUNTS} demo accounts (${onAddresses} on real addresses), with activity on ${real.length} guide places.`);
}

if (import.meta.main) {
  try {
    main();
  } catch (e) {
    console.error(`seed-demo: ${e.message}`);
    process.exit(1);
  }
}
