import { test } from '@playwright/test';

import { DETAIL, mockBackend, mockRouting, PIN, signIn } from './mock';

// Screenshots for design review, not checks; the config leaves them out of normal runs.
// `npx playwright test e2e/screens.spec.ts` writes them to test-results/screens/.

const PINS = [PIN, { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'elm-glow', lng: PIN.lng + 0.01, lat: PIN.lat + 0.005, lit_state: null }];
const DETAIL_WITH_COMMENT = {
  ...DETAIL,
  poster: 'maple_family',
  comments: [
    { id: 'c2', user_id: null, handle: null, body: 'Thank you! New songs every Friday.', created_at: '2026-12-02T00:00:00Z', reply_to: 'c1', mine: false, by_owner: true },
    { id: 'c1', user_id: '00000000-0000-4000-8000-000000000002', handle: 'snowfan', body: 'Kids loved the music show!', created_at: '2026-12-01T00:00:00Z', reply_to: null, mine: false, by_owner: false },
  ],
};
const SCREENS = {
  map: '/',
  display: '/?at=44.97000,-93.20000,13.00&d=maple-street-lights',
  // Close enough for star counts under the pins (the test build has no map font, so only the star icon draws).
  stars: '/?at=44.97000,-93.19500,15.00',
  filters: '/?at=44.97000,-93.20000,13.00&f=lit,music_sync',
};

for (const [name, url] of Object.entries(SCREENS)) {
  test(`${name} @screens`, async ({ page }, info) => {
    await mockBackend(page, { displays_in_bbox: PINS, display_detail: DETAIL_WITH_COMMENT });
    await page.goto(url);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png` });
  });
}

const FOUND = [
  { slug: 'maple-street-lights', title: 'Maple Street Lights', city: 'Minneapolis', lng: -93.25, lat: 44.95 },
  { slug: 'maple-grove-glow', title: 'Maple Grove Holiday Glow on the Lake', city: 'Maple Grove', lng: -93.45, lat: 45.07 },
];
const PLACES = [
  { geometry: { coordinates: [-93.46, 45.07] }, properties: { type: 'city', name: 'Maple Grove', city: 'Maple Grove', state: 'Minnesota', country: 'United States' } },
  { geometry: { coordinates: [-93.1, 44.9] }, properties: { type: 'street', name: 'Maple Street', city: 'St Paul', state: 'Minnesota', country: 'United States' } },
];

test('search @screens', async ({ page }, info) => {
  await mockBackend(page, { displays_in_bbox: PINS, search_displays: FOUND }, () => PLACES);
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.getByRole('combobox', { name: 'Search the map' }).fill('maple');
  await page.getByRole('option').first().waitFor();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-search.png` });
});

const NEAR = [
  { ...PIN, meters: 640 },
  { ...PIN, id: '10000000-0000-4000-8000-000000000003', slug: 'candy-cane-lane', title: 'Candy Cane Lane', like_count: 31, meters: 1450 },
  { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'elm-glow', title: 'Elm Street Glow', lit_state: 'unknown', like_count: 2, meters: 5150 },
];

test('near me @screens', async ({ page }, info) => {
  await mockBackend(page, {
    displays_in_bbox: PINS,
    nearby_displays: (a) => NEAR.filter((r) => !a.p_lit_only || r.lit_state === 'lit'),
    trending_near: [{ ...NEAR[1], people: 9 }, { ...NEAR[2], people: 3 }],
  });
  await page.goto('/?at=44.97000,-93.20000,13.00');
  await page.getByTestId('near-row-candy-cane-lane').waitFor();
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-near.png` });
});

test('heat map @screens', async ({ page }, info) => {
  // Two crowded towns and a scatter between them, as a metro view would show.
  const heat = Array.from({ length: 120 }, (_, i) => {
    const town = i % 3;
    const spread = town === 2 ? 0.25 : 0.04;
    return { lng: -93.2 + (town === 1 ? 0.3 : 0) + Math.sin(i * 7.1) * spread, lat: 44.97 + (town === 1 ? 0.1 : 0) + Math.cos(i * 3.3) * spread * 0.6, n: 1 + ((i * 13) % 20) };
  });
  await mockBackend(page, { displays_in_bbox: PINS, display_heat: heat });
  await page.goto('/?at=45.00000,-93.10000,10.00');
  await page.getByRole('button', { name: 'Heat map' }).click();
  await page.locator('[data-heat="120"]').waitFor();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-heat.png` });
});

test('season chips @screens', async ({ page }, info) => {
  await mockBackend(page, { displays_in_bbox: PINS });
  await page.goto('/?at=44.97000,-93.20000,13.00&f=top');
  await page.getByRole('button', { name: 'Season: Christmas' }).click();
  await page.waitForTimeout(1_500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-seasons.png` });
});

const NIGHT_PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1020"/><stop offset="1" stop-color="#3a2a10"/></linearGradient></defs><rect width="800" height="560" fill="url(#g)"/>${Array.from({ length: 40 }, (_, i) => `<circle cx="${20 + i * 19}" cy="${300 + 30 * Math.sin(i)}" r="5" fill="#ffd166"/>`).join('')}</svg>`;

test('display panel @screens', async ({ page }, info) => {
  await mockBackend(page, {
    displays_in_bbox: PINS,
    display_detail: {
      ...DETAIL_WITH_COMMENT,
      hours: '5 to 10 pm nightly through Jan 1',
      owner_listed: true,
      saved: true,
      tags: ['drive_by', 'music_sync', 'free'],
      last_lit_at: new Date(Date.now() - 25 * 60_000).toISOString(),
      photos: [1, 2, 3].map((n) => ({ id: `p${n}`, full: `demo/${n}.svg`, thumb: `demo/${n}_t.svg`, pending: false })),
    },
  });
  await page.route('**/storage/v1/object/public/photos/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: NIGHT_PHOTO }));
  await page.goto('/?at=44.97000,-93.20000,13.00&d=maple-street-lights');
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-panel.png` });
  await page.getByRole('button', { name: 'Open photo 1 of 3 full screen' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-photo-viewer.png` });
});

const HOT = [
  { id: 41, name: 'Candy Ln', city: 'Edina', display_count: 9, lit_tonight: 6, glow_score: 21, geom: { type: 'LineString', coordinates: [[-93.212, 44.972], [-93.196, 44.972]] } },
  { id: 42, name: 'Elm St', city: 'Edina', display_count: 3, lit_tonight: 0, glow_score: 3, geom: { type: 'LineString', coordinates: [[-93.19, 44.962], [-93.19, 44.95]] } },
];
const HOODS = [{
  id: 'n1', street: 'Candy Ln', city: 'Edina', display_count: 14, lit_tonight: 6, lng: -93.204, lat: 44.972,
  halo: { type: 'Polygon', coordinates: [[[-93.215, 44.969], [-93.193, 44.969], [-93.193, 44.976], [-93.215, 44.976], [-93.215, 44.969]]] },
}];
const BEST = HOT.map((h, i) => ({ ...h, geom: undefined, lng: -93.2, lat: 44.97, meters: [900, 2400][i] }));

test('hot streets @screens', async ({ page }, info) => {
  await mockBackend(page, {
    displays_in_bbox: PINS, nearby_displays: (a) => NEAR.filter((r) => !a.p_lit_only || r.lit_state === 'lit'),
    hot_streets_in_bbox: HOT, light_neighborhoods_in_bbox: HOODS, hot_streets_near: BEST,
  });
  await page.goto('/?at=44.96800,-93.20000,13.50');
  await page.getByTestId('best-streets').waitFor({ state: 'attached' });
  const handle = page.getByTestId('sheet-handle');
  if (await handle.count()) await handle.click();
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-streets.png` });
});

const ROUTE_STOPS = [
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: -93.196, lat: 44.972, displays: 6, lit: 4, popular: 18, lights: 10 },
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: -93.206, lat: 44.968, displays: 1, lit: 0, popular: 4, lights: 1 },
];

for (const step of ['map button', 'route']) {
  test(`route planner, ${step} @screens`, async ({ page }, info) => {
    await mockBackend(page, { displays_in_bbox: PINS, route_stops: ROUTE_STOPS });
    // The public OSRM server, answered here so screenshots never reach it.
    await page.route('https://router.project-osrm.org/**', (route) => route.fulfill({ status: 503, body: '' }));
    await page.goto('/?at=44.97000,-93.20000,14.00');
    if (step === 'route') {
      await page.getByRole('button', { name: 'Best route here' }).click();
      await page.getByTestId('route-summary').waitFor();
    }
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-route-${step.replace(' ', '-')}.png` });
  });
}

for (const step of ['card', 'cold']) {
  test(`tonight, ${step} @screens`, async ({ page }, info) => {
    await page.clock.install({ time: new Date(2026, 11, 20, 19, 0) });
    await mockBackend(page, { displays_in_bbox: PINS, route_stops: ROUTE_STOPS });
    await page.addInitScript(() => window.localStorage.removeItem('tonight-hidden'));
    await mockRouting(page);
    const now = step === 'cold' ? { temperature_2m: -5, wind_speed_10m: 20 } : { temperature_2m: 20, wind_speed_10m: 5 };
    await page.route('https://api.open-meteo.com/**', (route) => route.fulfill({ json: { current: now } }));
    await page.goto('/?at=44.97000,-93.20000,14.00');
    await page.getByTestId('tonight-line').waitFor();
    await page.waitForTimeout(2_000);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-tonight-${step}.png` });
  });
}

for (const step of ['next', 'passenger', 'navigate']) {
  test(`drive mode, ${step} @screens`, async ({ page, context }, info) => {
    // Standing at the first house: the card shows the next stop and Lit and Dark ask about this one.
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: PIN.lat, longitude: PIN.lng });
    const trip = { stops: [ROUTE_STOPS[1], { ...ROUTE_STOPS[1], id: 'd4', slug: 'elm-glow', title: 'Elm Street Glow', lng: -93.212, lat: 44.966 }, ROUTE_STOPS[2]], travel: 'drive', start: { lng: -93.21, lat: 44.96 }, finish: { lng: -93.21, lat: 44.96 }, at: 0, passenger: null };
    await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(trip));
    await mockBackend(page, {}, () => [], { '/rest/v1/displays': () => ({ status: 200, json: [{ id: 'd4', fm_station: '106.7' }] }) });
    await page.goto('/drive');
    await page.getByTestId('drive-fm').waitFor();
    if (step === 'passenger') await page.getByRole('button', { name: /^Lit:/ }).click();
    if (step === 'navigate') await page.getByRole('button', { name: /^Navigate to/ }).click();
    await page.screenshot({ path: `test-results/screens/${info.project.name}-drive-${step}.png` });
  });
}

for (const step of ['setup', 'race', 'house', 'end']) {
  test(`light hunt, ${step} @screens`, async ({ page }, info) => {
    const trip = { stops: ROUTE_STOPS, travel: 'drive', start: null, finish: null, at: 0, passenger: null };
    await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(trip));
    await mockBackend(page);
    await page.goto('/hunt');
    await page.getByLabel('Player 1 first name').fill('Ava');
    await page.getByRole('button', { name: '+ Add a player' }).click();
    await page.getByLabel('Player 2 first name').fill('Ben');
    if (step === 'house') await page.getByRole('radio', { name: /^That's my house:/ }).click();
    if (step !== 'setup') {
      await page.getByRole('button', { name: 'Start the hunt' }).click();
      if (step !== 'house') for (const i of [0, 1, 2]) await page.getByTestId('hunt-card').getByRole('checkbox').nth(i).click();
      if (step === 'end') {
        await page.getByRole('button', { name: 'Finish the hunt' }).click();
        await page.getByRole('radio').first().click();
      }
    }
    await page.waitForTimeout(500);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-hunt-${step}.png`, fullPage: step === 'setup' });
  });
}

test('owner panel @screens', async ({ page }, info) => {
  await signIn(page);
  await mockBackend(page, { displays_in_bbox: PINS, display_detail: { ...DETAIL, owner: true, owner_listed: true, hours: '5 to 10 pm' } });
  await page.goto('/d/maple-street-lights');
  await page.getByTestId('owner-panel').getByRole('button', { name: 'Save times' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-owner-panel.png` });
});

test('tour page @screens', async ({ page }, info) => {
  await signIn(page);
  await mockBackend(page, {
    tour_detail: {
      id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', travel: 'drive', season: 'christmas', created_at: '2026-12-08T02:00:00Z',
      handle: 'snowfamily', mine: true, is_demo: false, star_count: 7, starred: false, stops: ROUTE_STOPS,
    },
  });
  await mockRouting(page, { fail: true });
  await page.goto('/tour/20000000-0000-4000-8000-000000000001');
  await page.getByTestId('tour-page').waitFor();
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-tour.png`, fullPage: true });
});

test('profile pages @screens', async ({ page }, info) => {
  await signIn(page);
  const displays = [
    { slug: PIN.slug, title: PIN.title, city: 'Minneapolis', like_count: 12, status: 'live', thumb: null },
    { slug: 'elm-glow', title: 'Elm Street Glow', city: 'Edina', like_count: 0, status: 'pending', thumb: null },
  ];
  const tours = [{ id: '20000000-0000-4000-8000-000000000001', name: 'Lake loop', stops: 6, star_count: 3 }];
  await mockBackend(page, {
    display_detail: { ...DETAIL_WITH_COMMENT, owner: true, mine: true },
    profile_detail: (args) => ({
      id: '00000000-0000-4000-8000-000000000002', handle: args.p_handle, joined: '2025-11-20T00:00:00Z',
      mine: args.p_handle === 'user_0123456789ab', blocked: false, following: true, displays, tours,
    }),
    my_social: {
      saved: [{ slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Edina', thumb: null, lit_state: 'lit' }],
      following: [{ slug: PIN.slug, title: PIN.title, city: 'Minneapolis', thumb: null, lit_state: 'unknown' }],
      people: [{ id: '00000000-0000-4000-8000-000000000004', handle: 'jingle_jo' }],
      blocked: [],
    },
  });
  await page.goto('/d/maple-street-lights');
  await page.getByText('Thank you! New songs every Friday.').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-display-owner.png` });
  for (const handle of ['maple_family', 'user_0123456789ab']) {
    await page.goto(`/u/${handle}`);
    await page.getByTestId('profile-page').waitFor();
    await page.waitForTimeout(1_000);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-profile-${handle.startsWith('user') ? 'mine' : 'other'}.png`, fullPage: true });
  }
});

test('owner controls and claim @screens', async ({ page }, info) => {
  await signIn(page);
  let owned = true;
  await mockBackend(page, {
    display_detail: () => (owned ? { ...DETAIL, owner: true, owner_listed: true, hours: '5 to 10 pm nightly', lit_state: 'lit' } : DETAIL),
    claim_code: () => 'A1B2C3',
    admin_queue: [{ kind: 'claim', id: '7', display_id: PIN.id, created_at: '2026-12-08T02:00:00Z', title: PIN.title, detail: '123 Maple St, Minneapolis\nCode: A1B2C3\nWe put these up every year', slug: PIN.slug, thumb: 'u/d/1.jpg', reporter: 'maple_fam' }],
  });
  await page.route('**/storage/v1/object/sign/**', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ json: { signedURL: '/object/sign/claims/u/d/1.jpg?token=t' } })
      : route.fulfill({ contentType: 'image/svg+xml', body: NIGHT_PHOTO }));
  await page.goto('/d/maple-street-lights');
  await page.getByTestId('owner-panel').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-owner-panel.png` });
  owned = false;
  await page.reload();
  await page.getByRole('button', { name: 'Is this your home or place? Claim it' }).click();
  await page.getByTestId('claim-form').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-claim-form.png` });
  await page.goto('/admin');
  await page.getByText('Queue (1)').waitFor();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-admin-claim.png` });
});

for (const kind of ['My house', 'A place I saw']) {
  test(`add ${kind} @screens`, async ({ page }, info) => {
    await signIn(page);
    await mockBackend(page, { nearest_address: [{ full_address: '123 Maple St', city: 'Minneapolis', zip: '55401', lng: -93.2, lat: 44.97, meters: 6 }] });
    await page.goto('/add');
    await page.screenshot({ path: `test-results/screens/${info.project.name}-add-question.png` });
    await page.getByRole('button', { name: kind }).click();
    await page.waitForTimeout(2_500);
    const shot = `test-results/screens/${info.project.name}-add-${kind === 'My house' ? 'mine' : 'seen'}`;
    await page.screenshot({ path: `${shot}.png` });
    // The form scrolls inside its own view, so the bottom is a second picture.
    await page.getByRole('button', { name: 'Post display' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shot}-bottom.png` });
  });
}

test('city page @screens', async ({ page }, info) => {
  const top = Array.from({ length: 8 }, (_, i) => ({
    ...PIN, id: `10000000-0000-4000-8000-00000000010${i}`, slug: `city-${i}`, title: ['Maple Street Lights', 'The Johnson Spectacular', 'Candy Cane Lane', 'Northern Star House', 'Elm Glow', 'Winter Wonderland Yard', 'Snowflake Corner', 'Reindeer Ridge'][i],
    lng: PIN.lng + (i % 4) * 0.01 - 0.015, lat: PIN.lat + Math.floor(i / 4) * 0.01 - 0.005, lit_state: i % 3 ? 'unknown' : 'lit', like_count: 40 - i * 4,
  }));
  await mockBackend(page, {
    city_page: { name: 'Minneapolis', state: 'MN', slug: 'minneapolis', display_count: 214, lit_tonight: 57, contest_count: 6, bounds: [PIN.lng - 0.03, PIN.lat - 0.02, PIN.lng + 0.03, PIN.lat + 0.02], top },
    city_streets: [
      { id: 41, name: 'Candy Ln', city: 'Minneapolis', display_count: 9, lit_tonight: 5, glow_score: 19, lng: PIN.lng, lat: PIN.lat },
      { id: 42, name: 'Lake Harriet Pkwy', city: 'Minneapolis', display_count: 6, lit_tonight: 0, glow_score: 6, lng: PIN.lng, lat: PIN.lat },
    ],
    best_block: [{ id: 52, name: 'Star Ave', display_count: 7, lit_tonight: 3, score: 21.5, lng: PIN.lng, lat: PIN.lat }],
  });
  await page.goto('/mn/minneapolis');
  await page.getByTestId('city-page').waitFor();
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: `test-results/screens/${info.project.name}-city.png` });
  // The page scrolls inside its own view, so the bottom is a second picture.
  await page.getByTestId('city-streets').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/screens/${info.project.name}-city-bottom.png` });
});

for (const [name, url] of Object.entries({ login: '/login?next=/add', about: '/about' })) {
  test(`${name} page @screens`, async ({ page }, info) => {
    await mockBackend(page, {});
    await page.goto(url);
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png`, fullPage: true });
  });
}
