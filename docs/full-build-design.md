# Lit & Found — Full Build Design

Dec 9, 2026 · @Marc McCarthy

Lit & Found is a crowd-sourced, live map of holiday light displays. It is built once in Expo for iOS, Android and web, on Supabase with PostGIS, with MapLibre maps and free open data for addresses. It costs about $52 a month to run, ships a web beta this winter to seed the map, and launches in both app stores on September 15, 2027.

The system diagram is on the [Lit & Found architecture whiteboard](https://claude.ai/artifact/GUdnoBJZ3C8ZK2cZiEGXer).

## Decisions at a glance

Each layer below was checked against its strongest alternative using vendor documentation and pricing pages as of December 9, 2026. Every choice can be reversed without a rewrite: the database is plain Postgres, the map is open source, and the client is one TypeScript codebase.

| Layer                 | Choice                                                             | Runner-up                         | Deciding reason                                                  |
|-----------------------|--------------------------------------------------------------------|-----------------------------------|------------------------------------------------------------------|
| Apps                  | Expo SDK 58 + Expo Router: iOS, Android and web from one codebase  | Flutter                           | One TypeScript codebase for all three platforms; no new language |
| Web and SEO           | Expo Router server rendering on EAS Hosting                        | Next.js public site               | Indexable display and city pages from the same code              |
| Map renderer          | MapLibre (React Native v11 + GL JS)                                | Mapbox                            | Same open-source renderer everywhere; no per-view fees           |
| Map tiles             | OpenFreeMap, dark custom style                                     | MapTiler or Stadia (paid)         | Free with no view limits, commercial use allowed                 |
| Addresses             | MetroGIS address points in PostGIS, Geocodio outside the metro     | Mapbox Permanent Geocoding        | Results may be stored forever; $0 in the metro                   |
| Database and API      | Supabase Pro: Postgres + PostGIS, RPC functions, Edge Functions    | AWS RDS + Lambda (Terraform)      | Real spatial queries plus auth, storage and realtime included    |
| Login                 | Supabase Auth: Sign in with Apple, Google, email magic link        | AWS Cognito                       | Native sign-in, 100,000 monthly users included                   |
| Photos                | Supabase Storage, resized on the phone                             | Cloudflare R2                     | One vendor; no image-processing fees                             |
| Moderation            | OpenAI moderation (free) + trust ladder + reports + admin queue    | Hive (paid)                       | Meets both stores' content rules at $0                           |
| Live status           | Check-ins + a status file on the CDN, refreshed every minute       | None                              | The feature no competitor has                                    |
| Push                  | Expo Push Service                                                  | Firebase Cloud Messaging directly | Free; one API for both platforms                                 |
| Analytics and crashes | PostHog + Sentry free tiers                                        | Firebase Analytics + Crashlytics  | Generous free tiers, no Google lock-in                           |
| Tours                 | In-app stop picking and ordering, hand-off to Google or Apple Maps | Paid routing API                  | Free; real drive times added in phase 2                          |
| Company               | Minnesota LLC, D-U-N-S, organization store accounts                | Personal developer accounts       | Skips Google Play's 14-day, 12-tester test                       |

## Design review

A second pass on December 9, 2026 tried to break the design; it found nine weaknesses, all fixed in the sections below, and no reason to change any stack choice. Each finding was confirmed by a test on PostgreSQL 16 with PostGIS 3.4 or by the vendor's own documentation.

| Weakness found                                   | Evidence                                                                                                                                                            | Fix now in the design                                                                                                                                               |
|--------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Address autocomplete was far slower than claimed | Tested on 1.3 million addresses: trigram search took 0.4 to 0.9 s, not under 50 ms                                                                                  | Prefix index (under 1 ms); trigram only as a typo fallback within 3 km (about 60 ms)                                                                                |
| Every map view hit the database                  | Micro compute is small; map reads would compete with posting on peak nights                                                                                         | Pins and lit status served as CDN files; database handles writes and detail pages                                                                                   |
| Live updates relied on Supabase Realtime         | [Supabase docs](https://supabase.com/docs/guides/realtime/reports): Postgres Changes runs on a single thread and bottlenecks at scale; Pro includes 500 connections | Realtime dropped at launch; status file reloads every 60 seconds                                                                                                    |
| Displays were tied to one year                   | A new row each December would lose likes, followers and the page's search ranking                                                                                   | One lasting row per house per holiday with `confirmed_year`; a lit check-in or the owner re-confirms it; unconfirmed pins dim, then drop after 2 seasons            |
| Check-ins exposed where users had been           | With no policy, a client could read who checked in where and when                                                                                                   | Check-ins, reports, claims and push tokens are unreadable by clients (tested)                                                                                       |
| One person could mark any display dark           | Check-in function accepted a single dark vote                                                                                                                       | Dark needs the owner, a trusted user or 2 people within 3 hours (tested). A faked GPS can still add a lit vote; limits: 1 per display per 6 hours, account required |
| Apple account deletion could not work as written | [Supabase auth issue 1308](https://github.com/supabase/auth/issues/1308): native sign-in gives Supabase no Apple refresh token to revoke                            | Re-show the Apple sheet at deletion; Edge Function exchanges the code, revokes, then deletes                                                                        |
| The dev database did not fit its plan            | Tested: the address table is about 410 MB with indexes; a Free project allows 500 MB                                                                                | Develop against local Supabase; hosted Free project only with one city loaded                                                                                       |
| Tile host was fixed inside the app               | OpenFreeMap has no uptime guarantee; a swap would need an app release                                                                                               | Style file served from your own domain; swap hosts by editing one file                                                                                              |

Checked and found sound: the map query (3 ms for a neighborhood, 47 ms for the whole metro, at 50,000 displays); nearest-address lookup (13 ms); OpenAI's moderation endpoint, which its [current guide](https://platform.openai.com/docs/guides/moderation) lists as free to use with no restriction to OpenAI content; a custom domain on EAS Hosting, which needs a paid plan, already budgeted. Still open by nature: seeding the map, the December 20 beta date and the Marcotte partnership.

## Product

The app is a live, crowd-sourced map of holiday light displays: open it, see your location, tap a glowing pin, see photos and the address, and know whether it is lit tonight. It launches in the Twin Cities for Christmas and adds Halloween, Easter and Fourth of July as seasons on the same map.

### Core user flows

1. **Explore.** The map opens on your location with clustered pins and a glowing "hot streets" layer that marks blocks with many lit houses. Tapping a pin opens a bottom sheet with a photo carousel, the address, tags (drive-by, walk-through, synced to music, FM station, ticketed or free), hours, the latest "lit tonight" check-in, likes and comments, and buttons for Directions and Add to tour.
2. **Plan a tour.** Pick "near me" or an area plus a time budget (30, 60 or 90 minutes). The app orders the stops and hands the route to Apple Maps or Google Maps.
3. **Add a display.** The + button asks: "My house" or "A place I saw." Take or pick photos, confirm the spot (GPS snapped to the address, or drag the pin), add tags and a description, then submit. New posts go through moderation before they show.
4. **Own a listing.** A homeowner claims a listing, sets hours, flips a nightly on/off switch, answers comments, or removes the listing entirely.
5. **Check in.** Near a display (within about 150 m), a one-tap "Lit tonight / Dark" prompt keeps the map fresh. Check-ins fade after 12 hours.
6. **Social.** Like, comment, save favorites, follow neighbors' displays, and share a link that opens a public web page for that display.
7. **Contests.** City decorating contests (Fridley, Ramsey, Richfield, the North Suburban map) show as a filter. In-app awards ("Best block in Blaine") run on likes and check-ins.

### How it beats the existing options

| Competitor                                                                                                | What it does well                                                                                          | Gap this app takes                                                                                                                 |
|-----------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------|
| [Minnesota Holiday Lights Guide](https://givemethemike.com/mn-holiday-lights-guide) (Mike Marcotte, KSTP) | 225+ confirmed Minnesota displays in 2026, ZIP search, a driving-route builder, 10 years of trust          | One editor curates it through a submission form; no user photos, comments, likes or live status. Treat as a partner, not a target. |
| [ChristmasPrism](https://apps.apple.com/us/app/christmasprism/id1540103741)                               | National map, user-added displays with photos, owner hours, route planning, Santa truck tracking, contests | Its own listing says it does not confirm a display is on tonight. National, so thin in any one metro.                              |
| [LightScout](https://hostedos.com/about_us)                                                               | Halloween and Christmas, feed plus map, photos and video, likes, saved favorites, approved submissions     | No local depth or live status.                                                                                                     |

Three features no competitor shows together: **live "lit tonight" status from check-ins**, a **hot-streets layer** that answers "which roads should I drive down," and **Minnesota-first data** seeded from city contest maps and owner claims.

The MVP for this season is Explore, Add a display, and Check in. Tours, owner claims, follows and contests follow in phase 2.

## Name and brand

The app is **Lit & Found**; its Christmas season is branded **Twinkle Cities**. Lit & Found works for any holiday that lights up (Halloween glow, Fourth of July) and any Minnesota town; Twinkle Cities is the warm, local launch hook for the Twin Cities this winter. Web searches found no app or business using either name.

| Name                              | Role                                            | Why                                                                |
|-----------------------------------|-------------------------------------------------|--------------------------------------------------------------------|
| Lit & Found                       | App and company brand                           | Minnesota + glow; holiday-neutral; one word, easy to say and spell |
| Twinkle Cities                    | Christmas season inside the app                 | Pun on "Twin Cities"; says lights instantly                        |
| Spooksota / Lit & Found Halloween | Halloween season                                | Same pattern, same map                                             |
| Ten Thousand Lights               | Backup name                                     | Plays on "Land of 10,000 Lakes"                                    |
| Uff Da Lights                     | Backup or a feature name ("Uff Da of the week") | The reaction to a huge display                                     |

- [ ] Check domains: glowsota.com, twinklecities.com, and the .app versions
- [ ] Search USPTO trademarks for both names before buying
- [ ] Reserve the App Store and Google Play names and the social handles once the developer accounts exist

## Client platform

Build all three platforms at once from one TypeScript codebase with **Expo SDK 58** (React Native 0.88, React 19.3) and **Expo Router**. It produces a real native iOS app, a real native Android app and a web app. You already write TypeScript and React-style code, so there is no new language to learn, and one person can ship all three.

| Option                                | Verdict                  | Why                                                                                                                                                                                                                  |
|---------------------------------------|--------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Expo / React Native**               | **Chosen**               | One codebase for iOS, Android and web. Native UI, not a web view. Camera, GPS and push through Expo modules. Fixes ship over the air without store review. Cloud builds, so no Mac is required for iOS builds.       |
| Flutter                               | Runner-up                | Strong performance and pixel-identical UI. Costs you a new language (Dart), a smaller ecosystem for web and maps, and weaker web SEO. Its edge is heavy animation, which this app does not need.                     |
| Native Swift + Kotlin                 | Rejected                 | Best feel, but two codebases and two release pipelines for one developer. Worth it for AR or games, not a map with pins.                                                                                             |
| PWA (web only)                        | Rejected as the main app | On iPhone there is no install button and push only works after Add to Home Screen. Background sync and share targets are missing on iOS. No App Store listing. The web version still ships, from the same Expo code. |
| Capacitor (web app in a native shell) | Rejected                 | Maps and camera inside a web view feel slower than native, and you would still need a separate native map plugin.                                                                                                    |

### Version facts (checked against Expo docs, Dec 2026)

- Expo SDK 58: React Native 0.88, React 19.3.0, Node.js 22.13+, Android 7+, iOS 16.4+, Xcode 26.4+.
- The New Architecture is mandatory since SDK 55; every library you pick must support it.
- Expo Router 58 made data loaders, server middleware and server rendering stable, which matters for the web section.

### Expo services you will use

| Plan       | Price              | What you get                                                                                                                 |
|------------|--------------------|------------------------------------------------------------------------------------------------------------------------------|
| Free       | $0                 | 15 Android + 15 iOS cloud builds a month (low-priority queue), store submission, over-the-air updates to 1,000 monthly users |
| Starter    | $19/month + usage  | $45 of build credit, high-priority queue, updates to 3,000 monthly users                                                     |
| Production | $199/month + usage | $225 of build credit, updates to 50,000 monthly users                                                                        |

Use Starter from the web beta on: a custom domain on EAS Hosting needs a paid plan, and free-queue build waits are reported past 90 minutes at peak.

Store accounts: Apple Developer Program $99 a year; Google Play $25 one time.

## Web app and SEO

The web app is the same Expo Router codebase exported with `web.output: "server"` and hosted on **EAS Hosting**. Public pages for each display and each city render on the server, so Google can index them and a shared link shows a photo preview. Search is how people will find you in December ("Christmas lights Blaine MN"), and ChristmasPrism already runs a state-and-city web directory for the same reason.

### Public routes (server-rendered, indexable)

| Route          | Content                                                        | Why                                                                 |
|----------------|----------------------------------------------------------------|---------------------------------------------------------------------|
| `/`            | Live map plus "Lit tonight near you"                           | The front door; opens the app if installed                          |
| `/d/[slug]`    | One display: photos, address, tags, hours, check-ins, comments | The page every share link points to; Open Graph image = cover photo |
| `/mn/[city]`   | All displays in one city, hot streets, top-rated               | Ranks for "Christmas lights in \[city\]"                            |
| `/tour/[id]`   | A saved light tour                                             | Shareable routes                                                    |
| `/sitemap.xml` | Every public display and city page                             | Generated from the database                                         |

App-only routes (`/add`, `/me`, `/settings`) stay client-rendered behind login.

### Decisions

- **Universal links:** the same `/d/[slug]` URL opens the native app when it is installed and the web page when it is not. Expo Router handles both from the file-based routes.
- **Maps on web:** Expo picks a file by platform. `Map.native.tsx` uses MapLibre React Native; `Map.web.tsx` uses MapLibre GL JS. Every other screen is shared.
- **Hosting:** EAS Hosting runs on Cloudflare Workers, deploys with `eas deploy`, gives preview URLs per pull request, and works on the Free plan. A custom domain needs a paid Expo plan, which you will have by launch.

| Option                                | Verdict    | Why                                                                                                                                  |
|---------------------------------------|------------|--------------------------------------------------------------------------------------------------------------------------------------|
| **Expo Router web, server output**    | **Chosen** | One codebase. Server rendering, data loaders and middleware became stable in Expo Router 58.                                         |
| Next.js site + Expo app in a monorepo | Runner-up  | More mature meta-tag, sitemap and structured-data tooling, but two UI codebases. Switch only if Expo web SEO falls short in testing. |
| Plain single-page app                 | Rejected   | Crawlers see an empty page; share links show no preview.                                                                             |

Hosting fallback: the exported server bundle also deploys to Vercel, Netlify or Cloudflare Pages.

## Maps, tiles and pin clustering

Use **MapLibre** on every platform with **OpenFreeMap** tiles and a custom dark "night drive" style. It is the same open-source renderer on iOS, Android and web, costs nothing per map view, and draws clustering, heatmaps and glowing street lines on the GPU, which the hot-streets feature needs.

### Stack

- **Native:** `@maplibre/maplibre-react-native` v11. It supports only the New Architecture (required by Expo SDK 58 anyway), ships an Expo config plugin, and needs a development build, not Expo Go.
- **Web:** `maplibre-gl` (MapLibre GL JS) through `react-map-gl/maplibre`.
- **Tiles:** OpenFreeMap public instance. No API key, no limit on map views or requests, commercial use allowed. You must show the OpenStreetMap attribution. It runs on donations; sponsor it monthly.
- **Style:** a dark base map so glowing pins and street lines pop. One style JSON file, shared by all three platforms and served from your own domain, so the tile host can be swapped without an app release.

### Rendering pins

1. The app loads two files from the CDN instead of querying the database: a pins file per region and season (every live display: id, position, title, thumbnail; rebuilt when a display changes) and a small status file (lit or dark by id; rebuilt every minute by a scheduled Edge Function). Map traffic never touches the database, so a busy December night cannot slow posting or check-ins.
2. A GeoJSON source with `cluster: true` groups nearby pins into numbered bubbles; tapping one zooms in. MapLibre's built-in clustering covers this on native and web, so no extra library.
3. Pins are colored by status: bright = checked in lit tonight, normal = no recent check-in, dim = reported dark.
4. The hot-streets layer is a line layer drawn from precomputed street segments, glowing brighter as more lit displays line the block (see Light tours and hot streets).
5. Reload the status file every 60 seconds while the map is open. The bounding-box query in the Data model section stays for search, tours and regions too large for one file.

The Twin Cities will hold a few thousand pins in year one, well within what a GeoJSON source handles. Past about 50,000 pins, switch to vector tiles generated by PostGIS (`ST_AsMVT`) and served from the API.

### Cross-check

| Option                            | Cost model                                                                           | Verdict                                                                                                   |
|-----------------------------------|--------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| **MapLibre + OpenFreeMap**        | $0, no per-view fees                                                                 | **Chosen.** Same renderer everywhere, full style control, no lock-in.                                     |
| Mapbox (`@rnmapbox/maps`, GL JS)  | 50,000 free web map loads a month, then paid; mobile billed by monthly users         | Runner-up. Best tooling, but bills grow with success, and MapLibre has the same features you need.        |
| Google Maps (`react-native-maps`) | Native loads without a map ID are free; web map loads cost $7 per 1,000 after 10,000 | Rejected. Different maps on each platform, limited custom styling, no GPU heatmap or glowing line layers. |
| Apple MapKit                      | Free on iPhone                                                                       | Rejected. iOS only.                                                                                       |

**Fallback if OpenFreeMap goes down or changes terms:** swap the style URL to a paid host (MapTiler or Stadia Maps), or self-host a Minnesota extract from OpenFreeMap's weekly PMTiles downloads. One config value changes; no code does.

## Addresses and geocoding

Run your own geocoder for the Twin Cities from the **MetroGIS Metro Address Points** dataset loaded into PostGIS, and fall back to **Geocodio** outside the metro. Both let you store coordinates forever, which a pin map must do. Google and Mapbox's default tier do not.

### Why storage rights decide this

Every display is a stored point that you show on your own map indefinitely.

- **Google Geocoding API:** you may cache latitude and longitude for at most 30 consecutive days, then must delete them, and Google content may not be shown on a non-Google map. Disqualified.
- **Mapbox Temporary Geocoding:** free up to 100,000 requests a month, but results may not be stored. **Mapbox Permanent:** storable, $5 per 1,000, no free tier.
- **Geocodio:** results storable for US addresses; 2,500 free lookups a day, then $1.00 per 1,000 (Geocodio's own published terms).
- **MetroGIS Metro Address Points:** a compilation of address points from metro cities and counties, public domain under the Minnesota Government Data Practices Act, aggregated nightly. Free, storable, and accurate to the address point.

### How it works

1. **Nightly import job:** download the Metro Address Points GeoPackage from the Minnesota Geospatial Commons and upsert it into an `address_points` table (point geometry, full address text, city, ZIP).
2. **Address search (forward):** as the user types, query `address_points` with a trigram index (`pg_trgm`) on the normalized address. Autocomplete starts at 4 typed characters and uses a prefix match on a text\_pattern\_ops index: under 1 ms on 1.3 million test addresses. Plain trigram matching took 0.4 to 0.9 seconds in the same test, so it runs only as a typo fallback limited to 3 km around the user (about 60 ms).
3. **"Use my location" (reverse):** take the device GPS point and return the nearest address point with a K-nearest-neighbor query (`ORDER BY geom <-> point LIMIT 1`). The user confirms or drags the pin.
4. **Outside the 7-county metro, or no match:** call Geocodio from the API server, store the result, and mark its source.
5. **Duplicate check:** before creating a display, look for an existing one within 25 m of the same address and offer "Is this the one?" instead.

The same Commons publishes **Metro Road Centerlines**, which the hot-streets feature uses to group displays by street segment.

| Option                                    | Can store results? | Cost                             | Verdict                                               |
|-------------------------------------------|--------------------|----------------------------------|-------------------------------------------------------|
| **MetroGIS address points (self-hosted)** | Yes, public domain | $0                               | **Chosen** for the metro                              |
| **Geocodio**                              | Yes (US)           | 2,500/day free, then $1.00/1,000 | **Chosen** for everywhere else                        |
| Mapbox Permanent                          | Yes                | $5.00/1,000                      | Rejected: 5x the cost                                 |
| Mapbox Temporary                          | No                 | 100,000/month free               | Rejected: cannot keep pins                            |
| Google Geocoding                          | No (30-day cache)  | 10,000/month free                | Rejected: storage and map rules                       |
| OSM Nominatim public server               | Yes (ODbL)         | Free, strict usage policy        | Rejected for production: no heavy or autocomplete use |

## Backend: database, auth and API

The backend is **Supabase on the Pro plan ($25/month)**: Postgres with PostGIS, login, photo storage, realtime updates and serverless functions in one service. Map apps live or die on spatial queries, and PostGIS answers "pins in this map view" and "nearest displays" in the database with a real spatial index. Because it is plain Postgres, you can move it to AWS later with `pg_dump`, and Supabase has an official Terraform provider for your infrastructure-as-code habit.

### What each Supabase piece does

| Piece                         | Use in this app                                                                  | Pro plan allowance                                           |
|-------------------------------|----------------------------------------------------------------------------------|--------------------------------------------------------------|
| Postgres + PostGIS + pg\_trgm | Displays, photos, comments, check-ins, address search, hot streets               | 8 GB database, then $0.125/GB                                |
| Auth                          | Sign in with Apple, Google, email magic link; JWTs that row-level security reads | 100,000 monthly users, then $0.00325 each                    |
| Storage                       | Photos, behind a CDN                                                             | 100 GB, then $0.0213/GB; 250 GB cached egress, then $0.03/GB |
| Realtime                      | Live "lit tonight" updates: not used at launch, reserved for later               | 500 peak connections, 5 million messages                     |
| Edge Functions                | Code that needs secrets: geocoding, moderation, push, Geocodio calls             | 2 million invocations, then $2 per million                   |

Pro projects never pause and include daily backups kept 7 days. Free projects pause after a week of low activity, so the Free plan is for the dev project only.

### API design

- **Reads:** Postgres functions called through `supabase.rpc()`: `displays_in_bbox`, `display_detail`, `hot_streets_in_bbox`, `search_addresses`, `nearby_displays`. One round trip each, spatial index used, results shaped for the map.
- **Simple writes** (like, save, comment, check-in): direct inserts protected by row-level security policies, with database triggers for rate limits and counters.
- **Complex writes** (create display, finalize photo upload, report, claim listing): Edge Functions in TypeScript. They validate input, geocode, check for duplicates, call moderation, and write in one transaction.
- **Web pages:** Expo Router data loaders read public data on the server with the public key; nothing secret ships to the browser.
- **Types:** `supabase gen types typescript` creates TypeScript types from the schema, shared by app, web and functions.

### Login

- Browsing, the map and display pages need **no account**.
- Posting, commenting, liking and checking in need an account, which keeps spam down.
- **Sign in with Apple** (native sheet via `expo-apple-authentication`) and **Google** (native via `@react-native-google-signin/google-signin`), both passed to `supabase.auth.signInWithIdToken`. Email magic link as the third option.
- Connect your own email sender (Resend, Postmark or Amazon SES). Supabase's built-in sender allows only 2 emails an hour.

### Environments

- `glowsota-dev`: runs on your machine with the Supabase CLI (Docker). The full address table is about 410 MB with indexes, too large for a 500 MB Free project; a hosted Free project works for previews with one city's addresses loaded.
- `glowsota-prod`: Pro plan from the first public beta.
- Schema changes live in `supabase/migrations/*.sql`, applied with `supabase db push` from CI. Never edit production by hand.

### Cross-check

| Option                                                                                  | Verdict                 | Why                                                                                                                                                                    |
|-----------------------------------------------------------------------------------------|-------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **Supabase (Postgres + PostGIS)**                                                       | **Chosen**              | Real spatial queries, relational social data, auth + storage + realtime included, no per-request fees, open source, exportable.                                        |
| AWS built by hand (RDS Postgres + PostGIS, Cognito, S3 + CloudFront, Lambda, Terraform) | Runner-up and exit path | Same database engine, full control, fits your Terraform stack. Costs weeks of plumbing before the first pin shows. Move here if Supabase pricing or limits ever pinch. |
| Firebase (Firestore)                                                                    | Rejected                | No native radius or bounding-box queries; needs a geohash workaround that queries 9 cells and filters on the device. Document store fits comments and follows poorly.  |
| Convex                                                                                  | Rejected                | Good realtime developer experience, but no PostGIS-class spatial indexing.                                                                                             |
| PocketBase / self-hosted                                                                | Rejected                | One server you babysit in December, the one month you cannot afford downtime.                                                                                          |

## Data model

Fourteen tables carry the whole product, and the schema and queries below run as written on PostgreSQL 16 with PostGIS 3.4 (tested December 9, 2026: map query, check-in rules, hot streets and address search). Every display is a PostGIS `geography` point with a spatial (GiST) index, every user-created row is protected by row-level security, and counters (likes, comments, last lit) live on the display row so the map query never joins more than it must.

| Table             | Holds                                                           | Key columns                                                                 |
|-------------------|-----------------------------------------------------------------|-----------------------------------------------------------------------------|
| `profiles`        | Public user profile, one per auth user                          | handle, display\_name, trust\_level                                         |
| `displays`        | One display per house per holiday, kept across years            | location, address, season, tags, status, last\_lit\_at, street\_segment\_id |
| `photos`          | Images of a display                                             | path\_full, path\_thumb, blurhash, moderation                               |
| `comments`        | Comments on a display                                           | body, status                                                                |
| `likes`, `saves`  | Likes and saved favorites                                       | (display\_id, user\_id) primary key                                         |
| `checkins`        | "Lit tonight" / "Dark" votes                                    | state, created\_at                                                          |
| `reports`         | Flags on displays, photos, comments, users                      | target, reason, resolved\_at                                                |
| `user_blocks`     | Who blocked whom; address\_optouts holds homes removed for good | (blocker\_id, blocked\_id)                                                  |
| `owner_claims`    | Homeowner claims of a listing                                   | evidence, status                                                            |
| `push_tokens`     | Expo push tokens per device                                     | token, platform                                                             |
| `address_points`  | MetroGIS addresses for search                                   | full\_address, geom                                                         |
| `street_segments` | Metro road centerlines for hot streets                          | name, geom                                                                  |

### Schema (first migration)

```sql
create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;

create type season as enum ('christmas','halloween','easter','july4','other');
create type display_status as enum ('pending','live','hidden','removed');
create type checkin_state as enum ('lit','dark');
create type moderation_state as enum ('pending','approved','rejected');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text unique not null check (handle ~ '^[a-z0-9_]{3,24}$'),
  display_name text,
  avatar_path text,
  trust_level smallint not null default 0,  -- 0 new, 1 trusted, 2 moderator
  created_at timestamptz not null default now()
);

create table street_segments (
  id bigint primary key,                     -- from Metro Road Centerlines
  name text,
  city text,
  geom geometry(Geometry, 4326) not null
);
create index street_segments_gix on street_segments using gist (geom);

create table address_points (
  id bigint primary key,                     -- from Metro Address Points
  full_address text not null,
  city text,
  zip text,
  geom geography(Point, 4326) not null,
  search text generated always as (lower(full_address)) stored
);
create index address_points_trgm on address_points using gin (search extensions.gin_trgm_ops);
create index address_points_gix on address_points using gist (geom);
create index address_points_prefix on address_points (search text_pattern_ops);  -- autocomplete

create table displays (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  season season not null default 'christmas',
  confirmed_year smallint not null,          -- last year someone confirmed it is up
  title text not null check (char_length(title) between 3 and 80),
  description text check (char_length(description) <= 2000),
  location geography(Point, 4326) not null,
  address text not null,
  city text not null,
  zip text,
  address_source text not null default 'metrogis',  -- metrogis | geocodio | pin
  tags text[] not null default '{}',  -- drive_by, walk_through, music_sync, ticketed, free, accessible
  fm_station text,
  hours text,
  created_by uuid not null references profiles,
  owner_id uuid references profiles,               -- set when a claim is approved
  status display_status not null default 'pending',
  cover_photo_id uuid,
  street_segment_id bigint references street_segments,
  like_count int not null default 0,
  comment_count int not null default 0,
  last_lit_at timestamptz,
  last_dark_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index displays_location_gix on displays using gist (location);
create index displays_live_season on displays (season, confirmed_year) where status = 'live';

create table photos (
  id uuid primary key default gen_random_uuid(),
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  path_full text not null,
  path_thumb text not null,
  width int, height int,
  blurhash text,
  moderation moderation_state not null default 'pending',
  created_at timestamptz not null default now()
);
alter table displays add constraint displays_cover_fk
  foreign key (cover_photo_id) references photos on delete set null;

create table comments (
  id uuid primary key default gen_random_uuid(),
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  status moderation_state not null default 'approved',
  created_at timestamptz not null default now()
);
create index comments_display on comments (display_id, created_at desc);

create table likes (
  display_id uuid references displays on delete cascade,
  user_id uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (display_id, user_id)
);
create table saves (
  display_id uuid references displays on delete cascade,
  user_id uuid references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (display_id, user_id)
);

create table checkins (
  id bigint generated always as identity primary key,
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  state checkin_state not null,
  created_at timestamptz not null default now()
);
create index checkins_recent on checkins (display_id, created_at desc);

create table reports (
  id bigint generated always as identity primary key,
  reporter_id uuid not null references profiles on delete cascade,
  target_type text not null check (target_type in ('display','photo','comment','user')),
  target_id text not null,
  reason text not null,  -- not_lit_up, wrong_address, my_home_remove, offensive, spam, safety
  details text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table user_blocks (
  blocker_id uuid references profiles on delete cascade,
  blocked_id uuid references profiles on delete cascade,
  primary key (blocker_id, blocked_id)
);

create table owner_claims (
  id bigint generated always as identity primary key,
  display_id uuid not null references displays on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  evidence text,  -- e.g. photo taken on site, or verified mail code
  status moderation_state not null default 'pending',
  created_at timestamptz not null default now()
);

create table address_optouts (               -- homes removed for good; create-display refuses them
  address_point_id bigint primary key references address_points,
  created_at timestamptz not null default now()
);

create table push_tokens (
  token text primary key,
  user_id uuid not null references profiles on delete cascade,
  platform text not null check (platform in ('ios','android','web')),
  updated_at timestamptz not null default now()
);
```

### Key queries

**Pins in the map view** (called on every map move outside the cached margin):

```sql
create or replace function displays_in_bbox(
  min_lng float8, min_lat float8, max_lng float8, max_lat float8,
  p_season season default 'christmas', p_year int default null)
returns table (id uuid, slug text, title text, lng float8, lat float8,
               lit_state text, confirmed boolean, like_count int, thumb text)
language sql stable
set search_path = public, extensions
as $$
  select d.id, d.slug, d.title,
         st_x(d.location::geometry), st_y(d.location::geometry),
         case
           when d.last_lit_at > now() - interval '12 hours'
                and (d.last_dark_at is null or d.last_lit_at > d.last_dark_at) then 'lit'
           when d.last_dark_at > now() - interval '12 hours' then 'dark'
           else 'unknown'
         end,
         d.confirmed_year >= coalesce(p_year, extract(year from now())::int),  -- false: shown dim, "not confirmed this year"
         d.like_count, p.path_thumb
  from displays d
  left join photos p on p.id = d.cover_photo_id
  where d.status = 'live'
    and d.season = p_season
    and d.confirmed_year >= coalesce(p_year, extract(year from now())::int) - 1  -- drop after 2 seasons unconfirmed
    and d.location && st_makeenvelope(min_lng, min_lat, max_lng, max_lat, 4326)::geography
  limit 2000;
$$;
```

**Check in** (one per user per display per 6 hours, only within 150 m):

```sql
create or replace function check_in(p_display uuid, p_lng float8, p_lat float8, p_state checkin_state)
returns void language plpgsql security definer
set search_path = public, extensions
as $$
declare v_owner uuid; v_trust smallint; v_dark int;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  select owner_id into v_owner from displays
   where id = p_display and status = 'live'
     and st_dwithin(location, st_point(p_lng, p_lat, 4326)::geography, 150);
  if not found then raise exception 'too far from display'; end if;
  if exists (select 1 from checkins
             where display_id = p_display and user_id = auth.uid()
               and created_at > now() - interval '6 hours') then
    raise exception 'already checked in';
  end if;
  insert into checkins (display_id, user_id, state) values (p_display, auth.uid(), p_state);
  if p_state = 'lit' then
    update displays set last_lit_at = now(),
                        confirmed_year = extract(year from now())::int
     where id = p_display;
  else
    -- one stranger cannot switch a display to dark:
    -- it takes the owner, a trusted user, or 2 people within 3 hours
    select trust_level into v_trust from profiles where id = auth.uid();
    select count(distinct user_id) into v_dark from checkins
     where display_id = p_display and state = 'dark'
       and created_at > now() - interval '3 hours';
    if v_owner = auth.uid() or v_trust >= 1 or v_dark >= 2 then
      update displays set last_dark_at = now() where id = p_display;
    end if;
  end if;
end $$;
```

**Snap a new display to its street** (run in the create-display function):

```sql
select id from street_segments
where st_dwithin(geom::geography, $1::geography, 60)
order by geom <-> $1::geometry
limit 1;
```

**Row-level security pattern** (repeat per table):

```sql
alter table displays enable row level security;
create policy "read live or own" on displays for select
  using (status = 'live' or created_by = auth.uid());
create policy "owner or creator edits" on displays for update
  using (owner_id = auth.uid() or created_by = auth.uid());
-- no insert policy: displays are created only by the create-display Edge Function
```

**Private tables** (check-ins reveal where a user was and when, so clients can never read them):

```sql
-- row-level security on, no select policy: readable and writable only through functions
alter table checkins enable row level security;
alter table reports enable row level security;
alter table owner_claims enable row level security;
alter table push_tokens enable row level security;
alter table address_optouts enable row level security;
alter table likes enable row level security;
create policy "own likes" on likes for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
```

Counters (`like_count`, `comment_count`) update through `after insert` / `after delete` triggers. Account deletion cascades through every user table from `auth.users`.

## Photos and media pipeline

Photos are resized and re-encoded on the phone, uploaded straight to Supabase Storage with a one-time signed URL, screened by an AI moderation check, then published. The app server never handles image bytes, uploads stay small on a cold-night cell signal, and the location data inside the camera file never reaches the server.

### Upload flow

1. **Pick or shoot** with `expo-image-picker` (up to 6 photos per post). Read the photo's own GPS on the device, if present, to suggest the display's location.
2. **Resize on the device** with `expo-image-manipulator`: a 2048 px long-edge JPEG at quality 0.8 ("full") and a 480 px version ("thumb"). Night photos average a few hundred KB at these settings, not the 3–8 MB a phone camera produces.
3. **Compute a blurhash** for the thumb so the map card shows a soft color placeholder before the image loads.
4. **Request upload slots:** the app calls the `photo-upload-url` Edge Function, which checks login and rate limits and returns two signed upload URLs under `displays/{display_id}/{photo_id}/`.
5. **Upload** both files directly to Storage.
6. **Finalize:** the app calls `photo-finalize`. The function confirms both files exist, rejects any JPEG that still carries an EXIF block (camera location must never be public), sends the thumb to the moderation check, and inserts the `photos` row as `approved` or `pending`.
7. **Serve** through Supabase's CDN. Lists and map cards load the thumb; the detail page loads the full image.

Resizing on the device means you do not need Supabase's image transformation service (Pro includes 100 origin images, then $5 per 1,000).

### Rules

- Accepted types: JPEG, HEIC (converted to JPEG on the device), PNG. Maximum 6 photos per display per user per day.
- Storage buckets: `photos` is public-read for approved images; `pending` is private until approval.
- Deleting a display or an account deletes its files through a cleanup function triggered on row delete.
- Video is out of scope for the MVP; it multiplies storage, egress and moderation cost. Revisit for synced music shows in phase 3.

| Option                                  | Verdict          | Why                                                                                                         |
|-----------------------------------------|------------------|-------------------------------------------------------------------------------------------------------------|
| **Supabase Storage + on-device resize** | **Chosen**       | One vendor, access rules shared with the database, 100 GB storage and 250 GB cached egress included in Pro. |
| Cloudflare R2 + Images                  | Runner-up        | No egress fees; worth moving to if photo bandwidth passes a few TB a month.                                 |
| Amazon S3 + CloudFront + Lambda resize  | Rejected for now | Fits your AWS stack, but more moving parts for the same result.                                             |
| Server-side resizing on every upload    | Rejected         | Uploads the full camera file over cell data and pays to process it.                                         |

## Social features, moderation and safety

Moderation runs in three layers from day one: an automatic AI screen on every photo and text post, a trust ladder that holds new users' first posts for review, and a report button on everything with a 24-hour response target. Both app stores require filtering, reporting, blocking and published contact information before they approve a social app, and posting other people's homes makes safety a product feature, not an afterthought.

### Social features

| Feature                                | Phase   | Notes                                                                             |
|----------------------------------------|---------|-----------------------------------------------------------------------------------|
| Like, save, share link                 | MVP     | Share opens `/d/[slug]` with a photo preview                                      |
| Comments                               | MVP     | 500 characters; owners can reply and delete comments on their own listing         |
| Lit tonight / Dark check-ins           | MVP     | Within 150 m; one per display per 6 hours                                         |
| Owner claims and nightly on/off switch | Phase 2 | Claim needs an on-site photo or a code mailed to the address                      |
| Follow displays and neighbors          | Phase 2 | Push when a followed display posts or lights up                                   |
| Contests and awards                    | Phase 2 | City contests as a filter; in-app "Best block in \[city\]" by likes and check-ins |

### Moderation layers

1. **Automatic screen.** Every photo thumb, title, description and comment goes to OpenAI's `omni-moderation-latest` endpoint, which is free and handles text and images. Anything flagged is held as `pending`. A short blocked-words list catches slurs and spam links before the call.
2. **Trust ladder.** A new account's first 3 displays wait in the review queue even if the screen passes. After 3 approvals the account becomes trusted and later posts go live as soon as the screen passes. Comments from any account go live unless flagged.
3. **Reports.** A report button on every display, photo, comment and profile. Reasons: not lit / gone, wrong address, offensive, spam, safety concern, and **"This is my home, remove it."** Every report is acknowledged in the app.
4. **Review queue.** An `/admin` web route for accounts with `trust_level = 2` lists pending posts, reports and claims with one-tap approve, hide or ban. Target: act within 24 hours; in December, clear it each morning and evening.
5. **Block.** Blocking a user hides their displays, photos and comments from you everywhere.

### Home-safety rules

- **Owner removal always wins.** A "This is my home" report hides the listing at once; a moderator confirms within 24 hours.
- **Opt-out list.** Removed addresses go into an `address_optouts` table; the create-display function refuses them, so a removed home cannot be re-posted.
- **No occupancy signals.** The app never shows when people are home, live crowds at a house, or who owns it. Check-ins say only lit or dark.
- **Owner-first badge.** Owner-posted and claimed listings get a badge and sort first, which steers the map toward people who want visitors.
- **Visiting etiquette** on every display page: stay on the street, keep driveways clear, lights-off means closed.

### Anti-spam limits

| Action       | Limit                             |
|--------------|-----------------------------------|
| New displays | 5 per account per day             |
| Photos       | 6 per display per account per day |
| Comments     | 30 per account per hour           |
| Check-ins    | 1 per display per 6 hours         |
| Reports      | 20 per account per day            |

Limits are enforced in the database functions and Edge Functions, not in the app, so they cannot be skipped.

## Privacy, legal and store compliance

Form an LLC and get a free D-U-N-S number this week. Both stores treat an organization account better, and on Google Play an organization account skips the 14-day, 12-tester closed test that new personal accounts must pass before every new app goes live. Google says a D-U-N-S number can take up to 30 days, so this is on the critical path for a 2027 launch.

### Apple App Store requirements

| Rule                        | What the app must do                                                                                                                                                                                                                                                                                                                                                                                            |
|-----------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1.2 User-generated content  | Filter objectionable material, let users report content with timely responses, let users block abusive users, publish contact information. Rejections commonly ask for Terms with zero-tolerance wording and action on reports within 24 hours.                                                                                                                                                                 |
| 5.1.1(v) Account deletion   | If users can create an account, they must be able to delete it inside the app, which deletes their data. With Sign in with Apple, revoke the user's Apple tokens on deletion. Supabase's native sign-in keeps no Apple refresh token, so the Delete account button shows the Apple sheet once more, and an Edge Function exchanges the fresh authorization code for a token, revokes it, then deletes the user. |
| 4.8 Login services          | Offering Google login requires an equivalent privacy-focused option; Sign in with Apple meets it. Show it at equal size wherever Google sign-in appears.                                                                                                                                                                                                                                                        |
| 5.1.1 Data collection       | Browsing works without an account. Location permission is "While Using" only, with a plain purpose string ("Shows light displays near you"). No background location.                                                                                                                                                                                                                                            |
| Privacy labels and manifest | Declare location, photos, user content and identifiers in App Store Connect; ship the privacy manifest Expo generates.                                                                                                                                                                                                                                                                                          |

### Google Play requirements

- **User-generated content policy:** users accept Terms of Use before posting; in-app reporting and blocking; ongoing moderation.
- **Account deletion:** in the app **and** from a web page usable without reinstalling; the web URL goes into the Data safety form. Build `/account/delete` on the web app.
- **Data safety form:** must match what the app and every SDK collect.
- **Account type:** a personal account created after November 13, 2023 needs a closed test with 12 testers opted in for 14 straight days before production; an organization account with a D-U-N-S number is exempt.

### Law

- **Minnesota Consumer Data Privacy Act** (in force July 31, 2025) applies once you process data of 100,000+ consumers in a year, or 25,000+ while earning over 25% of revenue from selling data. You will not hit it at launch, but build to it now: a clear privacy policy, data export and deletion on request, and no selling of personal data.
- **Children:** Terms require users to be 13 or older; no account creation under 13.
- **Photo takedowns:** register a DMCA designated agent with the U.S. Copyright Office and publish the address, so you have safe harbor when someone claims a photo is theirs.
- **Documents to publish before launch:** Terms of Use (zero tolerance for objectionable content and harassment, 13+ age rule, homeowner removal right), Privacy Policy, Community Guidelines, and a support email shown in Settings and on the website. Have a Minnesota attorney review the Terms and Privacy Policy once; it is a one-time cost.

### Launch checklist

- [ ] LLC formed (Minnesota Secretary of State) and D-U-N-S number requested
- [ ] Apple Developer Program enrolled as the organization
- [ ] Google Play Console account opened as the organization
- [ ] Terms, Privacy Policy and Community Guidelines live on the website
- [ ] In-app and web account deletion working, Apple token revocation included
- [ ] Report, block, contact and moderation queue demonstrated in App Review notes
- [ ] DMCA agent registered

## Light tours and hot streets

Hot streets answer "which roads should I drive down": any street segment with 3 or more live displays glows on the map, brighter as more of them check in lit tonight. Tours turn that into a route: the app picks and orders the best stops for your time budget, then hands navigation to Google Maps or Apple Maps.

### Hot streets

Each new display is snapped to the nearest Metro Road Centerlines segment within 60 m (query in the Data model section). A materialized view scores segments and refreshes every 15 minutes with `pg_cron`:

```sql
create materialized view hot_streets as
select s.id, s.name, s.city, s.geom,
       count(d.id)                                                         as display_count,
       count(d.id) filter (where d.last_lit_at > now() - interval '12 hours') as lit_tonight,
       count(d.id) + 2 * count(d.id) filter (where d.last_lit_at > now() - interval '12 hours') as glow_score
from street_segments s
join displays d on d.street_segment_id = s.id and d.status = 'live'
group by s.id
having count(d.id) >= 3;

create unique index hot_streets_id on hot_streets (id);
create index hot_streets_gix on hot_streets using gist (geom);

select cron.schedule('refresh-hot-streets', '*/15 * * * *',
  $$refresh materialized view concurrently hot_streets$$);
```

The app draws them as a MapLibre line layer under the pins: line width and glow (blur) scale with `glow_score`. Light neighborhoods (blocks of streets, like a Candy Cane Lane) come from `ST_ClusterDBSCAN` over live displays (150 m radius, 4+ displays) and show as a labeled halo at lower zoom levels.

### Tour builder

1. **Inputs:** start point (current location by default), time budget (30, 60 or 90 minutes), mode (drive or walk), filters (free only, music shows, lit tonight).
2. **Candidates:** live displays within reach: about 8 km by car or 1.2 km on foot for 60 minutes.
3. **Score:** likes + 5 if lit tonight + 3 if owner-listed + 2 per other display on a hot street (rewards blocks over lone houses).
4. **Pick and order:** greedy nearest-neighbor from the start, adding the best-scoring reachable stop while time remains, then a 2-opt pass to remove crossings. Travel time in the MVP = straight-line distance × 1.4 at 25 km/h in neighborhoods (walking 4.5 km/h), plus 3 minutes per stop. No routing API cost.
5. **Navigate:** the tour opens in Google Maps through a Maps URL with up to 9 waypoints (Google's documented limit; 3 on mobile browsers). Longer tours split into legs. Apple Maps opens one stop at a time with a "Next stop" button in the app.
6. **Save and share:** tours save to `/tour/[id]`.

Phase 2 replaces the straight-line estimate with real drive times from an open-source routing engine (OSRM or Valhalla) run on OpenStreetMap data for Minnesota, and draws the road path in the app.

## Night out: Tonight, drive mode, light hunt and date night

Added Dec 10, 2026: the owner picked these four from `docs/feature-ideas.md` to build next. They turn the map and the route planner into a guided night out. Build them in this order, because each uses the one before. Keep each to what a family needs; leave out anything that is not described here.

### Tonight in one tap

A family opens the app after dinner and wants one answer: where to go, and home by bedtime.

1. **The card.** After 4 p.m. local time, the map shows a "Tonight" card at the top of the list (the sheet's peek on phones): "60-minute drive · 28 displays · home by 8:15", with **Go** (starts drive mode) and **Change** (opens the existing route planner with these settings).
2. **Defaults.** Start at your location (the map center when location is refused). 60 minutes, drive, goal "Most lights". The route ends back where it started: today only "start to finish" sets an end point (`src/lib/route.ts:187`), so "around me" and "around home" gain a return leg.
3. **Only lights that are on.** Stops are displays confirmed this season and not reported dark tonight. A stop is dropped when the planned arrival falls outside its nightly hours. Today `hours` is free text (`src/lib/types.ts:28`), so add `lights_on` and `lights_off` (local times) to `displays`, set in the add form and the owner panel; unknown hours count as on from dusk to 10 p.m. New columns need their own `grant select` (`0030_hide_posters.sql`).
4. **Best stops first.** After the solver orders the stops, use the route or its reverse, whichever has the higher total score in its first five stops, because young kids fall asleep early.
5. **Cold nights.** When the wind chill at the start is below −10 °F, the card says so and offers only driving. The weather comes from Open-Meteo (free, no key) behind a small interface like the geocoder; if it fails, the card shows no weather line.
6. **Nothing nearby.** When no stop qualifies, the card says "Nothing confirmed lit near you yet tonight" and offers to look 10 miles out.
7. **Privacy.** The routing and weather services get only a rounded location, as the router does today.

### Drive mode

The screen the family uses in the car, run by a passenger.

1. **Opens** from Tonight's Go, or from a "Start" button on any planned route or tour.
2. **Shows** one big card for the next stop: its name, minutes away, and "Tune to 106.7 FM" in large type when the display has a station. Buttons: **Navigate** (Google Maps, Apple Maps or Waze, `https://waze.com/ul?ll=<lat>,<lng>&navigate=yes`, for this stop), **Next stop**, **Lit**, **Dark**, and **Light hunt**. When location is allowed, the card moves to the next stop by itself within 150 m of the current one.
3. **Passengers only.** The first Lit or Dark tap asks "Are you a passenger?". "No" hides those buttons for the trip. Every target is at least 56 points, nothing needs typing, and check-ins keep the 150 m rule.
4. **Dark and awake.** The screen uses the darkest theme colors so it does not glare at the driver or wake a sleeping child, and stays awake (the Wake Lock API on the web, `expo-keep-awake` on native; check the SDK 58 docs) until drive mode closes.
5. **Offline.** A route that has loaded keeps working without signal.

### Kids' light hunt

Keeps the back seat busy until the last stop.

1. **Opens** from drive mode or the map menu. Add 1 to 4 players by first name; names stay on the phone.
2. **Cards.** Each player gets a 3×3 card of things to spot, drawn from a fixed list of about 40 (an inflatable, a nativity scene, a show synced to music, all blue lights, a Grinch, a light tunnel, a star on a roof, and so on), each with a simple picture for kids who can't read yet. A 4×4 card is the harder option. Siblings get different cards.
3. **Modes.** *Together*: one shared card. *Race*: first to a line wins. *Race another car*: share a 4-letter code and both cars play the same cards. *That's my house*: players take turns claiming the next house; the app shows whose turn it is.
4. **Playing.** Tap a square to mark it. A line gets a short celebration (under 250 ms of motion, none with reduced motion).
5. **The end.** Each player picks a favorite stop from the route. The signed-in adult can star those in one tap; players never star on their own.
6. **On the phone only.** Cards, names and marks are kept on the device and work offline. The driver is never a player.

### Date-night route

A walk through the lights that ends somewhere warm.

1. **A new goal** in the route planner, "Date night", which sets walking and 30 to 60 minutes and favors displays tagged walk-through or photo spot.
2. **The finish.** Near the last stop, the app looks up the nearest cafe, ice cream or dessert place (within 800 m) through the Photon geocoder's OpenStreetMap places, and makes it the route's end. If none is found, the walk loops back to the start. Photon may not include opening hours, so the finish says "Check hours" with a link.
3. **A new tag**, "Photo spot", in the filter chips and the add form.
4. **Getting there.** The maps buttons take you to the walk's start, as for any route.

## Notifications, realtime, analytics and ops

Every operational piece uses a free tier at launch: Expo's push service, Supabase Realtime, PostHog for product analytics and Sentry for crashes. Paid upgrades only when usage proves the app.

| Need                    | Tool                                     | Free allowance                                            | Notes                                                                                                                                                                                                           |
|-------------------------|------------------------------------------|-----------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Push notifications      | Expo Push Service + `expo-notifications` | Free to send; 600 notifications a second per project      | One API for iOS and Android. Sent from Edge Functions in batches of 100.                                                                                                                                        |
| Live pin updates        | Supabase Realtime                        | Pro: 500 peak connections, 5 million messages a month     | Not used at launch: the map reloads a small status file from the CDN every 60 seconds. If live push is added later, use Broadcast from the database, which Supabase recommends over Postgres Changes for scale. |
| Product analytics       | PostHog                                  | 1 million events a month, 2,500 mobile session recordings | Track map opens, pin taps, posts, check-ins, tours started.                                                                                                                                                     |
| Crash and error reports | Sentry (`@sentry/react-native`)          | Developer plan: 5,000 errors a month, 1 user              | Native crash symbols from EAS builds.                                                                                                                                                                           |
| Uptime                  | Better Stack or UptimeRobot free tier    | A ping every few minutes                                  | Watch the web app, an API health function and the tile style URL.                                                                                                                                               |

### Push notifications to send

- Your display got its first like, comment or a "lit tonight" check-in (owners).
- A display you follow lit up tonight (phase 2).
- "5 new displays near you this week" (weekly digest, Thursday 5 p.m., opt-in).
- Moderation outcome for your post.

Cap at 1 promotional push per user per week. Every category has its own switch in Settings.

### Ops routine

- **CI:** GitHub Actions runs type checks, lint, unit tests and SQL migration tests on every pull request; merges to `main` deploy the web app (`eas deploy`) and Edge Functions, and publish an over-the-air update to the preview channel.
- **Releases:** native builds through EAS Build; store submission through EAS Submit. JavaScript-only fixes go out over the air with EAS Update.
- **Backups:** Supabase Pro daily backups (kept 7 days) plus a weekly `pg_dump` from CI to your own S3 bucket, kept 90 days.
- **Secrets:** API keys (Geocodio, OpenAI moderation, Expo push access token) live only in Supabase Edge Function secrets and EAS environment variables, never in the app bundle.
- **December on-call:** check the moderation queue morning and evening, watch Sentry and the Supabase usage dashboard daily.

## Costs

The app runs for about **$52 a month** at launch, plus $180 one time to set up the company and the Play account. A peak December with 50,000 monthly users costs roughly **$290–$360 that month**, then falls back to launch levels off-season. Maps, geocoding, moderation and push stay free at both sizes.

### One-time

| Item                                             | Cost                       |
|--------------------------------------------------|----------------------------|
| Minnesota LLC, Articles of Organization (online) | $155                       |
| Google Play developer registration               | $25                        |
| D-U-N-S number                                   | $0                         |
| Attorney review of Terms and Privacy Policy      | Open: get a flat-fee quote |

### Monthly

| Item                               | Launch (beta, under 3,000 users) | Peak month (50,000 users)                                                     |
|------------------------------------|----------------------------------|-------------------------------------------------------------------------------|
| Supabase Pro (prod) + Free (dev)   | $25                              | $25 + about $50 for Medium compute + about $3 egress over 250 GB              |
| Expo services                      | $19 Starter                      | $199 Production (over-the-air updates to 50,000 users), or Starter plus usage |
| Apple Developer Program ($99/year) | $8                               | $8                                                                            |
| Map tiles (OpenFreeMap)            | $0                               | $0 (sponsor monthly anyway)                                                   |
| Geocoding (MetroGIS + Geocodio)    | $0                               | $0 (well under 2,500 lookups a day)                                           |
| Moderation (OpenAI)                | $0                               | $0                                                                            |
| Push (Expo)                        | $0                               | $0                                                                            |
| Analytics (PostHog)                | $0                               | $0–$75, depending on events per user; set a billing cap                       |
| Crashes (Sentry)                   | $0                               | $0                                                                            |
| **Total**                          | **about $52**                    | **about $290–$360**                                                           |

Assumptions behind the peak column: 20,000 photos at about 450 KB each (9 GB, inside the 100 GB included), and each user viewing about 60 thumbnails and 10 full photos (about 345 GB of cached egress, with 40 KB thumbnails). The compute step is an estimate; move up only when the Supabase dashboard shows CPU or connection pressure.

Domain and email sender (Resend, Postmark or Amazon SES) add a few dollars a month; you already use Namecheap for domains.

## Build plan

Ship a bare web beta by December 20 to collect pins and photos from this season's lights, then build the native apps through spring and launch in both stores on September 15, 2027, in time for Halloween and a full Christmas season. One Expo codebase means the web beta is the first release of the real app, not throwaway work.

&#91;embedded content: build plan · 7 phases, 1 launch date\]

The beta code exists as of December 9: map, display page, Add a display with photos, check-ins, likes, comments, reports, email sign-in and the moderation queue. It type-checks, builds, passes 36 database tests and a browser run with mocked data; it has not yet run against a live Supabase project. For speed the beta reads pins straight from the database, posts through database functions with a manual review queue, and renders in the browser only; CDN pin files, AI photo screening and server-rendered pages follow before the store launch. Left before December 20: create the Supabase project, connect an email sender, point the domain, deploy, and test on a phone.

### What ships in each phase

1. **Company, accounts, data imports.** LLC and D-U-N-S request; Apple and Google organization accounts; domain; Supabase dev and prod projects; first migration; MetroGIS address points and road centerlines imported.
2. **Web beta to seed pins.** Map with clustered pins, display page, Add a display with photos, check-ins, magic-link login, report button, admin queue. Share it in neighborhood Facebook groups and Nextdoor to collect this winter's displays.
3. **Native apps and moderation.** iOS and Android builds; camera flow; Apple and Google sign-in; AI moderation and trust ladder; owner claims; in-app and web account deletion; Sentry and PostHog; TestFlight internal testing.
4. **Tours, hot streets, push.** Hot-streets layer and light neighborhoods; tour builder; push notifications; follows; contests; city pages and sitemap; Halloween as a season.
5. **Store testing and review.** Public TestFlight and Play closed testing with real neighbors; App Review notes that point to report, block, contact and deletion; Play production access.
6. **Store launch** with Halloween displays open for posting.
7. **Christmas 2027 season,** the first full season with native apps.

### Repository layout

One repository, one Expo app for iOS, Android and web; no monorepo needed.

```text
glowsota/
  app/                         # Expo Router routes (iOS, Android, web)
    (tabs)/index.tsx           # map
    (tabs)/saved.tsx
    (tabs)/me.tsx
    d/[slug].tsx               # display page, server-rendered on web
    mn/[city].tsx              # city page
    tour/[id].tsx
    add/                       # add-a-display flow
    admin/                     # moderation queue (web, moderators only)
    account/delete.tsx         # in-app and web account deletion
  components/
    map/Map.native.tsx         # MapLibre React Native
    map/Map.web.tsx            # MapLibre GL JS
    map/layers.ts              # pins, clusters, hot streets
    map/night-style.json       # shared dark map style
  lib/
    supabase.ts                # client + generated types
    geo.ts                     # bbox, distance helpers
    tour.ts                    # tour picking and ordering
  supabase/
    migrations/*.sql
    functions/create-display/
    functions/photo-upload-url/
    functions/photo-finalize/
    functions/report/
    functions/notify/
  scripts/import-metrogis.ts   # nightly address + centerline import
  .github/workflows/ci.yml
  app.config.ts
  eas.json
```

### Core libraries

`expo-router`, `@maplibre/maplibre-react-native`, `maplibre-gl` + `react-map-gl`, `@supabase/supabase-js`, `@tanstack/react-query` (caching and retries), `expo-image` (fast cached images with blurhash), `expo-image-picker`, `expo-image-manipulator`, `expo-location`, `expo-notifications`, `expo-apple-authentication`, `@react-native-google-signin/google-signin`, `@sentry/react-native`, `posthog-react-native`. Run `npx expo-doctor` after adding each one; it flags libraries that do not support the New Architecture.

### First ten tasks

- [ ] File the LLC online and request a D-U-N-S number
- [ ] Buy glowsota.com and twinklecities.com at Namecheap
- [ ] `npx create-expo-app@latest glowsota` and push to GitHub
- [ ] Create Supabase `glowsota-dev` (Free) and `glowsota-prod` (Pro); enable PostGIS, pg\_trgm, pg\_cron
- [ ] Write and apply the first migration from the Data model section
- [ ] Write `import-metrogis.ts`; load address points and road centerlines
- [ ] Build `Map.web.tsx` with the night style and `displays_in_bbox`
- [ ] Build the display page `/d/[slug]` with server rendering
- [ ] Build Add a display: address search, photo upload, create-display function
- [ ] Deploy with `eas deploy`, point the domain, invite 10 neighbors

## Risks and open questions

The biggest risk is an empty map, not the technology: a lights app with few pins in its first December loses users for a year. The stack choices above are reversible; seeding data and keeping homeowners comfortable are what decide whether it works.

| Risk                                    | Mitigation                                                                                                                                                                                                                                             |
|-----------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Empty map at launch                     | Seed this winter with the web beta; ask cities running contests (Fridley, Ramsey, Richfield, North Suburban) for permission to import their maps; recruit owners through neighborhood groups. Never scrape the Marcotte guide; ask to partner instead. |
| Homeowners object to being listed       | Owner-first badge and sorting, instant removal on "This is my home," permanent opt-out list, no occupancy signals.                                                                                                                                     |
| Moderation load in December, solo       | AI screen plus trust ladder handles most posts; recruit 2–3 trusted volunteer moderators before November.                                                                                                                                              |
| App Store rejection under guideline 1.2 | Ship report, block, contact and filtering in the first build; explain each in App Review notes with a short screen recording.                                                                                                                          |
| D-U-N-S number takes up to 30 days      | Request it now. Fallback: a personal Play account plus the 14-day, 12-tester closed test, started by mid-August.                                                                                                                                       |
| OpenFreeMap outage or change of terms   | No SLA, so keep a paid tile host (MapTiler or Stadia) ready as a one-line style URL swap; watch the style URL with uptime checks.                                                                                                                      |
| Expo web SEO falls short                | Measure indexing of `/d/` and `/mn/` pages in Google Search Console in the beta; fall back to a small Next.js site for public pages only.                                                                                                              |
| Six weeks of use a year                 | Halloween, Easter and Fourth of July seasons on the same map; costs drop to about $52 a month off-season.                                                                                                                                              |
| Fake check-ins or brigading             | One check-in per display per 6 hours within 150 m; weight check-ins from trusted accounts higher; rate limits in the database.                                                                                                                         |
| Geocoding outside the 7-county metro    | Geocodio fallback; drag-the-pin confirmation on every new display.                                                                                                                                                                                     |

### Open questions

- Are glowsota.com, twinklecities.com and both trademarks available?
- Will Mike Marcotte partner (link, co-brand or data sharing) or treat the app as a competitor?
- What does a Minnesota attorney charge for a flat-fee Terms and Privacy Policy review?
- Should check-ins allow anonymous users later, to get more "lit tonight" data at the cost of more spam?

## Sources

Checked December 9, 2026.

**Platform and web**

- [Expo SDK reference: versions and requirements](https://docs.expo.dev/versions/latest/)
- [Expo services pricing](https://expo.dev/pricing)
- [Expo Router static rendering](https://docs.expo.dev/router/web/static-rendering) and [server rendering](https://docs.expo.dev/router/web/server-rendering)
- [Introduction to EAS Hosting](https://docs.expo.dev/eas/hosting/introduction) and [getting started](https://docs.expo.dev/eas/hosting/get-started)
- [Expo New Architecture guide](https://docs.expo.dev/guides/new-architecture)
- [Expo Router vs Next.js for universal apps (Kanopy Labs)](https://kanopylabs.com/blog/expo-router-vs-nextjs-app-router-universal-apps)
- [React Native vs Flutter for startups (Mavik Labs)](https://www.maviklabs.com/blog/react-native-vs-flutter-for-startup-app-development-2026)
- [PWA capabilities on iPhone (MobiLoud)](https://www.mobiloud.com/blog/progressive-web-apps-ios)

**Maps and addresses**

- [MapLibre React Native agent guide (v11, New Architecture only)](https://github.com/maplibre/maplibre-react-native/blob/main/AGENTS.md)
- [OpenFreeMap](https://openfreemap.org)
- [MapLibre vs Google Maps pricing (Capawesome)](https://capawesome.io/blog/maplibre-vs-google-maps)
- [react-native-maps vs Mapbox vs MapLibre (PkgPulse)](https://www.pkgpulse.com/guides/react-native-maps-vs-mapbox-rn-vs-maplibre-rn-mobile-2026)
- [Google Maps Platform service terms (Geocoding caching)](https://cloud.google.com/maps-platform/terms/maps-service-terms/index-20230509)
- [Google Maps URLs: directions and waypoints](https://developers.google.com/maps/documentation/urls/get-started)
- [Geocodio: geocoder storage terms compared](https://www.geocod.io/geocoding-terms-of-use-comparison) and [Geocodio vs Mapbox](https://www.geocod.io/compare-geocoding-services/geocodio-vs-mapbox-geocoding-comparison)
- [Mapbox: temporary vs permanent geocoding](https://docs.mapbox.com/help/ja/dive-deeper/understand-temporary-vs-permanent-geocoding)
- [Metro Address Points dataset (Minnesota Geospatial Commons)](https://gisdata.mn.gov/dataset/us-mn-state-metrogis-loc-address-points) and [MetroGIS datasets including Metro Road Centerlines](https://gisdata.mn.gov/organization/us-mn-state-metrogis)

**Backend and services**

- [Supabase pricing](https://supabase.com/pricing)
- [Supabase PostGIS guide](https://supabase.com/docs/guides/database/extensions/postgis)
- [Supabase free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing)
- [Supabase Sign in with Apple](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple)
- [Supabase Terraform provider](https://supabase.com/docs/guides/deployment/terraform/tutorial)
- [Supabase Storage pricing](https://supabase.com/docs/guides/storage/pricing)
- [Firestore geo queries (Fireship)](https://fireship.io/lessons/geolocation-query-in-firestore-realtime)
- [Expo push notifications limits (Courier)](https://www.courier.com/blog/expo-notifications)
- [OpenAI Moderation pricing and alternatives (Eden AI)](https://www.edenai.co/post/content-moderation-apis-text-image-and-video-compared)
- [PostHog pricing (Rybbit)](https://rybbit.com/blog/posthog-pricing)
- [React Native analytics tools, Sentry free tier (Vexo)](https://www.vexo.co/blogs/react-native-analytics-tools)

**Stores and law**

- [App Store guideline 1.2 explained (Safeguard)](https://safeguard.sh/resources/blog/apple-ugc-guideline-1-2-report-block-filter-for-marketplace-apps)
- [App Store guideline 5.1.1(v) account deletion (AppSubmitter)](https://www.appsubmitter.io/app-rejection-guides/app-store-guideline-5-1-1-v-account-deletion)
- [App Store guideline 4.8 login services (AppSubmitter)](https://www.appsubmitter.io/app-rejection-guides/app-store-guideline-4-8-login-services)
- [Google Play Developer Program Policy](https://support.google.com/googleplay/android-developer/answer/18265346?hl=en)
- [Google Play closed testing rule (Cadrant)](https://cadrant.ai/blog/google-play-closed-testing) and [personal vs organization accounts (onTest)](https://ontest.app/blog/personal-vs-organization-google-play-account-12-testers)
- [Minnesota Consumer Data Privacy Act reference](https://etalondata.com/minnesota-privacy-law)
- [Minnesota LLC filing fees (LegalGlass)](https://legalglass.org/minnesota-articles-of-organization)

**Competitors**

- [Minnesota Holiday Lights Guide (Mike Marcotte)](https://givemethemike.com/mn-holiday-lights-guide)
- [ChristmasPrism on the App Store](https://apps.apple.com/us/app/christmasprism/id1540103741)
- [LightScout](https://hostedos.com/about_us)
