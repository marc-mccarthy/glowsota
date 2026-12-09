#!/usr/bin/env node
// Pulls GiveMeTheMike's public holiday lights map into data/givemethemike-2026.json:
//   node scripts/pull-places.mjs [--from <dir with map.kml and viewer.html>]
// Hand-set `public` choices in the existing file are kept, matched by source_id.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MAP_ID = '1-gBA6eciYbKhzsrCWZoQk5lLc_F20Nc';
export const SOURCE = 'givemethemike-2026';
export const DATA_FILE = fileURLToPath(new URL(`../data/${SOURCE}.json`, import.meta.url));
const KML_URL = `https://www.google.com/maps/d/kml?mid=${MAP_ID}&forcekml=1`;
const VIEWER_URL = `https://www.google.com/maps/d/viewer?mid=${MAP_ID}`;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function text(raw) {
  const s = raw.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1');
  return s
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .trim();
}

/** Each KML placemark as { name, fields: {Address, City, ...} }. */
export function parseKml(kml) {
  return [...kml.matchAll(/<Placemark>([\s\S]*?)<\/Placemark>/g)].map(([, body]) => {
    const fields = {};
    for (const [, key, value] of body.matchAll(/<Data name="([^"]+)">\s*<value>([\s\S]*?)<\/value>/g))
      fields[key] = text(value);
    return { name: text(body.match(/<name>([\s\S]*?)<\/name>/)?.[1] ?? ''), fields };
  });
}

/** Each map feature as { id, lat, lng, name, address } from the viewer page's embedded data. */
export function parseViewer(html) {
  const m = html.match(/var _pageData = "([\s\S]*?)";<\/script>/);
  if (!m) throw new Error('viewer page has no _pageData; Google may have changed the page');
  const data = JSON.parse(JSON.parse(`"${m[1]}"`));
  const out = [];
  const walk = (x) => {
    if (!Array.isArray(x)) return;
    const ll = x[1]?.[0]?.[0];
    if (typeof x[0] === 'string' && Array.isArray(ll) && ll.length === 2 && ll.every((v) => typeof v === 'number')) {
      const attr = {};
      const grab = (e) => {
        if (!Array.isArray(e)) return;
        if (typeof e[0] === 'string' && Array.isArray(e[1]) && e.length === 3) {
          attr[e[0]] = String(e[1].find((v) => v !== null) ?? '');
        } else e.forEach(grab);
      };
      grab(x[5]);
      out.push({ id: x[0], lat: ll[0], lng: ll[1], name: attr['Name of Display'] ?? '', address: attr.Address ?? '' });
      return;
    }
    x.forEach(walk);
  };
  walk(data);
  return out;
}

export function isoDate(us) {
  const m = us.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
}

const key = (name, address) => `${name.trim().toLowerCase()}|${address.trim().toLowerCase()}`;

/** Joins the KML fields to the viewer's ids and points; `previous` keeps hand-set `public` choices. */
export function buildPlaces(placemarks, features, previous = []) {
  const byKey = new Map(features.map((f) => [key(f.name, f.address), f]));
  const kept = new Map(previous.map((p) => [p.source_id, p]));
  return placemarks.map(({ name, fields: f }) => {
    const feature = byKey.get(key(name, f.Address ?? ''));
    if (!feature) throw new Error(`no map point for "${name}"`);
    const website = f.Website || null;
    const lights = Number.parseFloat(f['Number of Lights']);
    const place = {
      source_id: feature.id,
      title: name,
      address: f.Address || null,
      city: f.City || null,
      state: f.State || null,
      zip: f.Zip || null,
      lat: Math.round(feature.lat * 1e7) / 1e7,
      lng: Math.round(feature.lng * 1e7) / 1e7,
      starts_on: isoDate(f['Start Date'] ?? ''),
      ends_on: isoDate(f['End Date'] ?? ''),
      nights: f['Nights Display is On'] || null,
      hours: f.Hours || null,
      light_count: Number.isFinite(lights) ? Math.round(lights) : null,
      fm_station: f['Radio Station'] || null,
      website,
      cost: f.Cost || null,
      highlight: Boolean(f.Highlight),
      public: Boolean(website),
      public_why: website ? 'website' : null,
    };
    const old = kept.get(place.source_id);
    if (old && old.public_why !== 'website') {
      place.public = old.public;
      place.public_why = old.public_why;
      if (old.public_url) place.public_url = old.public_url;
    }
    return place;
  });
}

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

async function main() {
  const i = process.argv.indexOf('--from');
  const dir = i > 0 ? process.argv[i + 1] : null;
  const kml = dir ? readFileSync(`${dir}/map.kml`, 'utf8') : await get(KML_URL);
  const html = dir ? readFileSync(`${dir}/viewer.html`, 'utf8') : await get(VIEWER_URL);
  const previous = existsSync(DATA_FILE) ? JSON.parse(readFileSync(DATA_FILE, 'utf8')) : [];
  const places = buildPlaces(parseKml(kml), parseViewer(html), previous);
  writeFileSync(DATA_FILE, `${JSON.stringify(places, null, 2)}\n`);
  console.log(`Wrote ${places.length} places (${places.filter((p) => p.public).length} public) to ${DATA_FILE}`);
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`pull-places: ${e.message}`);
    process.exit(1);
  });
}
