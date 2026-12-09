import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEV_REF, PROD_REF } from './projects.mjs';
import { ACCOUNTS, PHOTO_POOL, SPACING_M, distanceM, generate, parseArgs, REMOVE_SQL, toSql } from './seed-demo.mjs';

const NOW = Date.UTC(2026, 11, 9, 3, 0, 0);
const HOUR = 3600e3;
const big = generate({ count: 20000, now: NOW });

function maxInWindow(rows, keyOf, windowMs) {
  const byKey = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(Date.parse(r.created_at));
  }
  let max = 0;
  for (const times of byKey.values()) {
    times.sort((a, b) => a - b);
    for (let i = 0, j = 0; i < times.length; i++) {
      while (times[i] - times[j] >= windowMs) j++;
      max = Math.max(max, i - j + 1);
    }
  }
  return max;
}

test('the same input gives the same rows', () => {
  const a = generate({ count: 1000, now: NOW });
  const b = generate({ count: 1000, now: NOW });
  assert.equal(toSql(a), toSql(b));
});

test('makes exactly the asked count from 200 accounts', () => {
  for (const count of [1000, 5000]) assert.equal(generate({ count, now: NOW }).displays.length, count);
  assert.equal(big.displays.length, 20000);
  assert.equal(big.accounts.length, ACCOUNTS);
  assert.equal(new Set(big.displays.map((d) => d.id)).size, 20000);
  assert.equal(new Set(big.displays.map((d) => d.slug)).size, 20000);
  assert.equal(new Set(big.accounts.map((a) => a.handle)).size, ACCOUNTS);
});

test('no two displays, and no display and blocked point, are closer than the duplicate rule allows', () => {
  const blocked = [{ lng: -93.265, lat: 44.9778 }];
  const { displays } = generate({ count: 3000, now: NOW, blocked });
  const sorted = displays.toSorted((a, b) => a.lat - b.lat);
  for (let i = 0; i < sorted.length; i++) {
    assert.ok(distanceM(sorted[i], blocked[0]) > SPACING_M);
    for (let j = i + 1; j < sorted.length && (sorted[j].lat - sorted[i].lat) * 111320 <= SPACING_M; j++)
      assert.ok(distanceM(sorted[i], sorted[j]) > SPACING_M, `${sorted[i].slug} and ${sorted[j].slug}`);
  }
});

test('every row fits the table rules', () => {
  for (const a of big.accounts) assert.match(a.handle, /^[a-z0-9_]{3,24}$/);
  for (const d of big.displays) {
    assert.ok(d.title.length >= 3 && d.title.length <= 80, d.title);
    assert.ok(!d.title.includes('{') && !(d.description ?? '').includes('{'), d.title);
    assert.ok(d.description === null || d.description.length <= 2000);
    assert.ok(d.address.length >= 3 && d.address.length <= 200);
    assert.ok(d.tags.includes('drive_by') || d.tags.includes('walk_through'));
    assert.equal(d.fm_station !== null, d.tags.includes('music_sync'));
  }
  for (const c of big.comments) assert.ok(c.body.length >= 1 && c.body.length <= 500);
  const latest = new Date(NOW).toISOString();
  for (const r of [...big.displays, ...big.photos, ...big.comments, ...big.likes, ...big.checkins])
    assert.ok(r.created_at <= latest, 'nothing is dated in the future');
});

test('posting and comment limits hold: 5 displays a day, 30 comments an hour', () => {
  assert.ok(maxInWindow(big.displays, (d) => d.created_by, 24 * HOUR) <= 5);
  assert.ok(maxInWindow(big.comments, (c) => c.user_id, HOUR) <= 30);
});

test('each person checks in at most once per display, and only after it was posted', () => {
  const created = new Map(big.displays.map((d) => [d.id, d.created_at]));
  const seen = new Set();
  for (const c of big.checkins) {
    const k = `${c.display_id}/${c.user_id}`;
    assert.ok(!seen.has(k), k);
    seen.add(k);
    assert.ok(c.created_at >= created.get(c.display_id));
  }
});

test('counts on displays match their stars and comments', () => {
  const likes = new Map();
  const comments = new Map();
  for (const l of big.likes) likes.set(l.display_id, (likes.get(l.display_id) ?? 0) + 1);
  for (const c of big.comments) comments.set(c.display_id, (comments.get(c.display_id) ?? 0) + 1);
  for (const d of big.displays) {
    assert.equal(d.like_count, likes.get(d.id) ?? 0);
    assert.equal(d.comment_count, comments.get(d.id) ?? 0);
  }
});

test('stars have a long tail: most displays have a few, very few have many', () => {
  const stars = big.displays.map((d) => d.like_count).sort((a, b) => a - b);
  const at = (q) => stars[Math.floor(q * (stars.length - 1))];
  assert.ok(at(0.5) <= 3, `median ${at(0.5)}`);
  assert.ok(at(0.99) >= 40, `99th percentile ${at(0.99)}`);
  assert.ok(stars.filter((n) => n >= 150).length < 0.005 * stars.length, 'few at the top');
  assert.ok(stars.at(-1) <= ACCOUNTS - 1);
});

test('each display has 1 or 2 pool photos and nobody stars their own display', () => {
  const photos = new Map();
  for (const p of big.photos) {
    assert.match(p.path_full, /^demo\/night-\d\d\.jpg$/);
    assert.ok(Number(p.path_full.slice(11, 13)) >= 1 && Number(p.path_full.slice(11, 13)) <= PHOTO_POOL);
    photos.set(p.display_id, (photos.get(p.display_id) ?? 0) + 1);
  }
  const poster = new Map(big.displays.map((d) => [d.id, d.created_by]));
  for (const d of big.displays) assert.ok([1, 2].includes(photos.get(d.id)));
  for (const l of big.likes) assert.notEqual(l.user_id, poster.get(l.display_id));
});

test('lit tonight, dark and not-yet-seen displays are all present; dark only by trusted people', () => {
  const twelve = new Date(NOW - 12 * HOUR).toISOString();
  const states = { lit: 0, dark: 0, unknown: 0 };
  for (const d of big.displays) {
    if (d.last_lit_at > twelve && (!d.last_dark_at || d.last_lit_at > d.last_dark_at)) states.lit++;
    else if (d.last_dark_at > twelve) states.dark++;
    else states.unknown++;
  }
  for (const n of Object.values(states)) assert.ok(n > 500, JSON.stringify(states));
  assert.ok(states.lit < 0.5 * big.displays.length, `${states.lit} lit tonight is too many`);
  const trust = new Map(big.accounts.map((a) => [a.id, a.trust_level]));
  for (const c of big.checkins.filter((x) => x.state === 'dark')) assert.ok(trust.get(c.user_id) >= 1);
});

test('displays cluster into hot streets', () => {
  const sorted = big.displays.toSorted((a, b) => a.lat - b.lat);
  let clustered = 0;
  for (let i = 0; i < sorted.length; i++) {
    let near = 0;
    for (let j = i - 1; j >= 0 && (sorted[i].lat - sorted[j].lat) * 111320 <= 100; j--) if (distanceM(sorted[i], sorted[j]) <= 100) near++;
    for (let j = i + 1; j < sorted.length && (sorted[j].lat - sorted[i].lat) * 111320 <= 100; j++) if (distanceM(sorted[i], sorted[j]) <= 100) near++;
    if (near >= 3) clustered++;
  }
  assert.ok(clustered > 0.25 * sorted.length, `${clustered} of ${sorted.length} have 3 neighbors within 100 m`);
});

test('with address points given, every display sits on a real address, each used once', () => {
  const addresses = [];
  for (let i = 0; i < 40; i++)
    for (let j = 0; j < 40; j++)
      addresses.push({ full_address: `${100 + i * 40 + j} Real St`, city: 'Edina', zip: '55424', lng: -93.35 + j * 0.0004, lat: 44.89 + i * 0.0003 });
  const { displays } = generate({ count: 300, now: NOW, addresses });
  const onAddress = displays.filter((d) => d.address_source === 'metrogis');
  assert.equal(onAddress.length, displays.length);
  const byText = new Map(addresses.map((a) => [a.full_address, a]));
  for (const d of onAddress) {
    const a = byText.get(d.address);
    assert.ok(a && a.lng === d.lng && a.lat === d.lat && d.city === 'Edina');
  }
  assert.equal(new Set(onAddress.map((d) => d.address)).size, onAddress.length);
});

test('a small address table still gives the full count', () => {
  const addresses = [{ full_address: '150 W Kellogg Blvd', city: 'St Paul', zip: '55102', lng: -93.1, lat: 44.95 }];
  assert.equal(generate({ count: 10000, now: NOW, addresses }).displays.length, 10000);
});

const real = Array.from({ length: 120 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, show: i % 10 === 0 }));

test('real guide places get demo stars, comments, check-ins and photos, all from demo accounts', () => {
  const data = generate({ count: 500, now: NOW, real });
  const realIds = new Set(real.map((d) => d.id));
  const accountIds = new Set(data.accounts.map((a) => a.id));
  for (const kind of ['likes', 'comments', 'checkins', 'photos']) {
    const onReal = data[kind].filter((r) => realIds.has(r.display_id));
    assert.ok(onReal.length > 0, `no demo ${kind} on real places`);
    assert.ok(onReal.every((r) => accountIds.has(r.user_id)), `${kind} on real places from a non-demo account`);
  }
  assert.ok(data.displays.every((d) => !realIds.has(d.id)), 'a real place became a demo display');
  const pairs = data.likes.map((l) => `${l.display_id}|${l.user_id}`);
  assert.equal(new Set(pairs).size, pairs.length, 'someone starred a display twice');
});

test('adding real places leaves the demo displays and their rows unchanged', () => {
  const plain = generate({ count: 500, now: NOW });
  const withReal = generate({ count: 500, now: NOW, real });
  const demoIds = new Set(plain.displays.map((d) => d.id));
  const onDemo = (rows) => rows.filter((r) => demoIds.has(r.display_id));
  assert.deepEqual(withReal.displays, plain.displays);
  assert.deepEqual(withReal.accounts, plain.accounts);
  for (const kind of ['likes', 'comments', 'checkins', 'photos']) assert.deepEqual(onDemo(withReal[kind]), plain[kind]);
});

test('removal recounts only the real displays demo accounts touched', () => {
  assert.match(REMOVE_SQL, /insert into touched/);
  assert.match(REMOVE_SQL, /where d\.id in \(select display_id from touched\) and not d\.is_demo/);
  assert.ok(REMOVE_SQL.indexOf('insert into touched') < REMOVE_SQL.indexOf('delete from displays where is_demo'));
});

test('seeding refuses PROD and takes the database from SUPABASE_DB_URL', () => {
  const url = (ref) => `postgresql://postgres.${ref}:pw@aws-1-us-east-2.pooler.supabase.com:5432/postgres`;
  assert.throws(() => parseArgs([url(PROD_REF)]), /refusing PROD/);
  assert.equal(parseArgs([url(DEV_REF), '--count', '10']).db, url(DEV_REF));
  const saved = process.env.SUPABASE_DB_URL;
  try {
    process.env.SUPABASE_DB_URL = url(PROD_REF);
    assert.throws(() => parseArgs(['--remove']), /refusing PROD/);
    process.env.SUPABASE_DB_URL = 'glowsota_test';
    assert.equal(parseArgs([]).db, 'glowsota_test');
  } finally {
    if (saved === undefined) delete process.env.SUPABASE_DB_URL;
    else process.env.SUPABASE_DB_URL = saved;
  }
});
