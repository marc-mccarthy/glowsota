import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { seasonYear } from './db.mjs';
import { GUIDE_ACCOUNT, guideTimes, selectPlaces, toDisplay, toSql } from './load-places.mjs';
import { DEV_REF, PROD_REF, databaseUrl, projectRef, targetOf } from './projects.mjs';
import { DATA_FILE, buildPlaces, isoDate, parseKml, parseViewer } from './pull-places.mjs';

const places = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
const pooler = (ref) => `postgresql://postgres.${ref}:secret@aws-1-us-east-2.pooler.supabase.com:5432/postgres`;

const KML = `<kml><Document><Placemark>
  <name><![CDATA[Sam's Village & Tour]]></name>
  <ExtendedData>
    <Data name="Address"><value>710 Spring St.</value></Data>
    <Data name="City"><value>Somerset</value></Data>
    <Data name="State"><value>WI</value></Data>
    <Data name="Start Date"><value>11/27/2026</value></Data>
    <Data name="End Date"><value>1/2/2027</value></Data>
    <Data name="Number of Lights"><value>2000000.0</value></Data>
    <Data name="Website"><value>https://example.com/</value></Data>
    <Data name="Cost"><value>$12-25</value></Data>
    <Data name="Highlight"><value>X</value></Data>
  </ExtendedData></Placemark><Placemark>
  <name>Lights on Elm</name>
  <ExtendedData><Data name="Address"><value>1 Elm St.</value></Data><Data name="Cost"><value>FREE</value></Data></ExtendedData>
</Placemark></Document></kml>`;

const page = (features) =>
  `<script>var _pageData = ${JSON.stringify(JSON.stringify([[features]]))};</script>`;
const VIEWER = page([
  ['ID1', [[[45.12, -92.67]]], null, null, 0, [['Name of Display', ["Sam's Village & Tour"], 1], null, null, [['Address', ['710 Spring St.'], 1]]]],
  ['ID2', [[[44.9, -93.2]]], null, null, 0, [['Name of Display', ['Lights on Elm'], 1], null, null, [['Address', ['1 Elm St.'], 1]]]],
]);

test('the guide map parses into places joined to their map ids and points', () => {
  const built = buildPlaces(parseKml(KML), parseViewer(VIEWER));
  assert.equal(built.length, 2);
  assert.deepEqual(
    { ...built[0] },
    {
      source_id: 'ID1', title: "Sam's Village & Tour", address: '710 Spring St.', city: 'Somerset', state: 'WI', zip: null,
      lat: 45.12, lng: -92.67, starts_on: '2026-11-27', ends_on: '2027-01-02', nights: null, hours: null,
      light_count: 2000000, fm_station: null, website: 'https://example.com/', cost: '$12-25', highlight: true,
      public: true, public_why: 'website',
    },
  );
  assert.equal(built[1].public, false);
  assert.equal(isoDate('not a date'), null);
});

test('a re-pull keeps hand-checked choices and fails on a place with no map point', () => {
  const previous = [{ source_id: 'ID2', public: true, public_why: 'facebook', public_url: 'https://facebook.com/x' }];
  const built = buildPlaces(parseKml(KML), parseViewer(VIEWER), previous);
  assert.equal(built[1].public, true);
  assert.equal(built[1].public_url, 'https://facebook.com/x');
  assert.throws(() => buildPlaces(parseKml(KML), parseViewer(page([]))), /no map point/);
  assert.throws(() => parseViewer('<html></html>'), /no _pageData/);
});

test('the committed guide file is whole and every place is a valid display', () => {
  assert.equal(places.length, 235);
  assert.equal(new Set(places.map((p) => p.source_id)).size, 235);
  for (const p of places) {
    assert.ok(toDisplay(p), p.title);
    assert.ok(p.lat > 43 && p.lat < 49.5 && p.lng > -97.5 && p.lng < -89, `${p.title} is outside MN and WI`);
    assert.ok(['website', 'venue', 'facebook', 'web', 'news', 'checked'].includes(p.public_why), p.title);
    assert.equal(p.public, p.public_why !== 'checked', p.title);
    if (p.public && p.public_why !== 'website') assert.match(p.public_url, /^https:\/\//, p.title);
  }
});

test('PROD gets only public-facing places; DEV and local get every place', () => {
  const prod = selectPlaces(places, 'prod');
  const publicIds = new Set(places.filter((p) => p.public).map((p) => p.source_id));
  assert.equal(prod.length, publicIds.size);
  assert.ok(prod.every((d) => publicIds.has(d.source_id)));
  assert.equal(selectPlaces(places, 'dev').length, 235);
  assert.equal(selectPlaces(places, 'local').length, 235);
});

test('rows fit the displays table rules, with unique slugs', () => {
  const rows = selectPlaces(places, 'dev');
  assert.equal(new Set(rows.map((d) => d.slug)).size, rows.length);
  for (const d of rows) {
    assert.ok(d.title.length >= 3 && d.title.length <= 80, d.title);
    assert.ok(d.address.length >= 3 && d.address.length <= 200, d.title);
    assert.match(d.slug, /^[a-z0-9-]+$/);
    assert.ok(d.website === null || /^https?:\/\//.test(d.website));
    assert.ok(d.tags.includes('free') !== d.tags.includes('ticketed'));
    assert.equal(d.source, 'givemethemike-2026');
  }
  const sam = toDisplay({ ...places[0], fm_station: '87.9 FM' });
  assert.equal(sam.city, 'Somerset, WI');
  assert.deepEqual(sam.tags, ['ticketed', 'music_sync']);
  assert.equal(toDisplay({ ...places[0], title: 'ab' }), null);
});

test('the SQL keeps removed displays removed and never touches demo or user rows', () => {
  const sql = toSql(selectPlaces(places.slice(0, 3), 'dev'));
  assert.match(sql, /on conflict \(source, source_id\) do update/);
  assert.doesNotMatch(sql.match(/do update\s+set ([^;]+);/)[1], /status|slug|created_by|owner_id/);
  assert.match(sql, /update displays set status = 'removed'[\s\S]+where source = 'givemethemike-2026'/);
  assert.match(sql, new RegExp(`'${GUIDE_ACCOUNT.id}'`));
  assert.match(sql, /location_optouts/);
});

test('guide hours text becomes the nightly times every listed night shares', () => {
  const t = (on, off) => ({ lights_on: on, lights_off: off });
  assert.deepEqual(guideTimes('5-10 p.m.'), t('17:00', '22:00'));
  assert.deepEqual(guideTimes('Approximately 4:45–10:30 p.m.'), t('16:45', '22:30'));
  assert.deepEqual(guideTimes('5 p.m.–midnight'), t('17:00', '00:00'));
  assert.deepEqual(guideTimes('5 p.m.-12 a.m.'), t('17:00', '00:00'));
  assert.deepEqual(guideTimes('4 p.m.–1 a.m.'), t('16:00', '01:00'));
  assert.deepEqual(guideTimes('5-10 p,m. Mondays-Thursdays, 5-11 p.m. Fridays-Sundays'), t('17:00', '22:00'));
  assert.deepEqual(guideTimes('5–11 p.m. Sundays–Thursdays; 5 p.m.–midnight Fridays–Saturdays'), t('17:00', '23:00'));
  assert.deepEqual(guideTimes('5–11 p.m. Mondays–Fridays; 4 p.m.–1 a.m. Saturdays–Sundays'), t('17:00', '23:00'));
  assert.deepEqual(guideTimes('6-8 p.m. Fridays; 5-8 p.m. Saturdays-Sundays'), t('18:00', '20:00'));
  assert.deepEqual(guideTimes('4:30-10:30 p.m. Mondays-Thursdays; 7 a.m.-11:30 p.m. Fridays'), t('16:30', '22:30'));
  assert.deepEqual(guideTimes('5:30–7:30 a.m. and 5–10 p.m. daily'), t('17:00', '22:00'));
  assert.deepEqual(guideTimes('Dusk-10 p.m.'), t(null, '22:00'));
  assert.deepEqual(guideTimes('5–11 p.m.; dusk to dawn during Christmas week'), t('17:00', '23:00'));
  for (const none of ['Dusk to dawn', '24 hours a day', 'On 24 hours daily', null, '']) {
    assert.deepEqual(guideTimes(none), t(null, null), String(none));
  }
  assert.deepEqual(
    { lights_on: toDisplay(places[2]).lights_on, lights_off: toDisplay(places[2]).lights_off },
    t('17:00', '22:00'),
  );
});

test('the season year runs July 1 to June 30, as season_year() in the database', () => {
  assert.equal(seasonYear('2026-12-09T12:00:00Z'), 2026);
  assert.equal(seasonYear('2027-01-02T12:00:00Z'), 2026);
  assert.equal(seasonYear('2026-06-30T12:00:00Z'), 2025);
  assert.equal(seasonYear('2026-07-01T12:00:00Z'), 2026);
  assert.equal(toDisplay({ ...places[0], starts_on: '2027-01-05' }).confirmed_year, 2026);
  assert.equal(toDisplay(places[0]).confirmed_year, 2026);
});

test('database URLs map to the right project, and unknown Supabase projects are refused', () => {
  assert.equal(projectRef(pooler(PROD_REF)), PROD_REF);
  assert.equal(projectRef(`postgresql://postgres:x@db.${DEV_REF}.supabase.co:5432/postgres`), DEV_REF);
  assert.equal(targetOf(pooler(PROD_REF)), 'prod');
  assert.equal(targetOf(pooler(DEV_REF)), 'dev');
  assert.equal(targetOf('glowsota_test'), 'local');
  assert.throws(() => targetOf(pooler('abcdefghijklmnopqrst')), /unknown Supabase project/);
  const saved = process.env.SUPABASE_DB_URL;
  try {
    process.env.SUPABASE_DB_URL = 'from_env';
    assert.equal(databaseUrl(undefined), 'from_env');
    assert.equal(databaseUrl('given'), 'given');
    delete process.env.SUPABASE_DB_URL;
    assert.throws(() => databaseUrl(undefined), /no database/);
  } finally {
    if (saved === undefined) delete process.env.SUPABASE_DB_URL;
    else process.env.SUPABASE_DB_URL = saved;
  }
});
