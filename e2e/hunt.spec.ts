import { expect, type Page, test } from '@playwright/test';

import { mockBackend, type PathMock, PIN, signIn, USER_ID } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const STOPS = [
  { kind: 'display', id: PIN.id, slug: PIN.slug, title: PIN.title, city: 'Minneapolis', lng: PIN.lng, lat: PIN.lat, displays: 1, lit: 1, popular: 9, lights: 2 },
  { kind: 'street', id: '41', slug: null, title: 'Candy Ln', city: 'Edina', lng: PIN.lng + 0.004, lat: PIN.lat, displays: 6, lit: 4, popular: 18, lights: 10 },
  { kind: 'display', id: 'd3', slug: 'oak-avenue-glow', title: 'Oak Avenue Glow', city: 'Minneapolis', lng: PIN.lng - 0.006, lat: PIN.lat, displays: 1, lit: 0, popular: 4, lights: 1 },
];
const TRIP = { stops: STOPS, travel: 'drive', start: null, finish: null, at: 0, passenger: null };

/** Counts every Supabase request, so a test can show the game never leaves the phone. */
async function openHunt(page: Page, paths: Record<string, PathMock> = {}, at = '/hunt') {
  const calls: string[] = [];
  page.on('request', (r) => r.url().startsWith('http://supabase.e2e.test') && calls.push(`${r.method()} ${new URL(r.url()).pathname}`));
  unmocked = await mockBackend(page, { displays_in_bbox: [PIN] }, () => [], paths);
  await page.goto(at);
  return calls;
}

const squares = (page: Page) => page.getByTestId('hunt-card').getByRole('checkbox');
const cardNames = (page: Page) => squares(page).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));

async function setUp(page: Page, names: string[], mode: string, size = '3 × 3 · Easier') {
  for (const [i, n] of names.entries()) {
    if (i > 0) await page.getByRole('button', { name: '+ Add a player' }).click();
    await page.getByLabel(`Player ${i + 1} first name`).fill(n);
  }
  await page.getByRole('radio', { name: new RegExp(`^${mode}:`) }).click();
  if (mode !== "That's my house") await page.getByRole('button', { name: size }).click();
}

test('opens from the map, deals each player a different card, and the first line wins; all on the phone', async ({ page }) => {
  const calls = await openHunt(page, {}, '/');
  await page.getByRole('link', { name: "Kids' light hunt" }).click();
  await expect(page).toHaveURL(/\/hunt$/);
  const before = calls.length;

  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(page.getByRole('alert')).toHaveText('Add at least one player.');
  await setUp(page, ['Ava', 'Ben'], 'Race');
  await page.getByRole('button', { name: 'Start the hunt' }).click();

  await expect(page.getByRole('heading', { name: "Ava's card" })).toBeVisible();
  await expect(squares(page)).toHaveCount(9);
  const ava = await cardNames(page);
  await page.getByRole('button', { name: "Ben's card" }).click();
  await expect(page.getByRole('heading', { name: "Ben's card" })).toBeVisible();
  const ben = await cardNames(page);
  expect([...ava].sort()).not.toEqual([...ben].sort());

  // An empty live region waits on the page, so screen readers say the cheer put inside it.
  await expect(page.getByTestId('hunt-cheers')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('hunt-cheers')).toBeEmpty();
  // Ben marks the top row: a line, and the race is his.
  for (const i of [0, 1, 2]) await squares(page).nth(i).click();
  await expect(squares(page).nth(1)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('hunt-cheer')).toHaveText('Ben wins! First line.');
  await expect(page.getByTestId('hunt-cheers').getByTestId('hunt-cheer')).toHaveCount(1);
  await expect(page.getByTestId('hunt-winner')).toHaveText('🏆 Ben got the first line');
  // A tap again unmarks, and a stray tap's win goes back until the line is made again.
  await squares(page).nth(1).click();
  await expect(squares(page).nth(1)).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('hunt-winner')).toBeHidden();
  await squares(page).nth(1).click();
  await expect(page.getByTestId('hunt-winner')).toHaveText('🏆 Ben got the first line');

  // Kept on the phone: a reload shows the same cards and marks.
  await page.reload();
  await page.getByRole('button', { name: "Ben's card" }).click();
  expect(await cardNames(page)).toEqual(ben);
  await expect(squares(page).nth(0)).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('hunt-winner')).toBeVisible();
  // The map can finish loading its pins after the hunt opens; the game itself sends nothing.
  expect(calls.slice(before).filter((call) => !call.endsWith('/rpc/displays_in_bbox'))).toEqual([]);
});

test('race another car: the same code gives both cars the same cards', async ({ page, browser }) => {
  await openHunt(page);
  await setUp(page, ['Ava'], 'Race another car', '4 × 4 · Harder');
  const code = (await page.getByTestId('hunt-code').getByText(/^[A-Z]{4}$/).textContent())!;
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(page.getByTestId('hunt-car-code')).toHaveText(`Racing the other car · code ${code}`);
  await expect(squares(page)).toHaveCount(16);
  const mine = await cardNames(page);

  const other = await browser.newPage();
  const otherUnmocked = await mockBackend(other);
  await other.goto('/hunt');
  await setUp(other, ['Cy'], 'Race another car', '4 × 4 · Harder');
  await other.getByLabel("The other car's code").fill(code.toLowerCase());
  await other.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(other.getByTestId('hunt-car-code')).toHaveText(`Racing the other car · code ${code}`);
  expect(await cardNames(other)).toEqual(mine);
  expect(otherUnmocked).toEqual([]);
  await other.close();
});

test("that's my house: shows whose turn it is and counts each claim", async ({ page }) => {
  await openHunt(page);
  await setUp(page, ['Ava', 'Ben'], "That's my house");
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(page.getByTestId('hunt-turn')).toHaveText("Ava's turn");
  await page.getByRole('button', { name: 'Ava claims the next house' }).click();
  await expect(page.getByTestId('hunt-turn')).toHaveText("Ben's turn");
  await page.getByRole('button', { name: 'Ben claims the next house' }).click();
  await page.getByRole('button', { name: 'Ava claims the next house' }).click();
  await expect(page.getByText('Ava: 2 houses')).toBeVisible();
  await expect(page.getByText('Ben: 1 house')).toBeVisible();
});

test('opens from drive mode; at the end each player picks a favorite and the signed-in adult stars them in one tap', async ({ page }) => {
  await signIn(page);
  await page.addInitScript((trip) => window.localStorage.getItem('drive-trip') ?? window.localStorage.setItem('drive-trip', trip), JSON.stringify(TRIP));
  const likes: unknown[] = [];
  await openHunt(page, {
    '/rest/v1/displays': () => ({ status: 200, json: [] }),
    '/rest/v1/likes': (method, body) => (likes.push(body), { status: 201 }),
  }, '/drive');
  await page.getByRole('button', { name: "Open the kids' light hunt" }).click();
  await expect(page).toHaveURL(/\/hunt$/);

  await setUp(page, ['Ava', 'Ben', 'Cy'], 'Together');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(page.getByRole('heading', { name: "Everyone's card" })).toBeVisible();
  for (const i of [0, 4, 8]) await squares(page).nth(i).click();
  await expect(page.getByTestId('hunt-cheer')).toHaveText('A line!');
  await page.getByRole('button', { name: 'Finish the hunt' }).click();

  // Only displays can be picked: a street has no one display to star.
  const ava = page.getByRole('radiogroup', { name: "Ava's favorite" });
  await expect(ava.getByRole('radio')).toHaveText(['Maple Street Lights', 'Oak Avenue Glow']);
  await ava.getByRole('radio', { name: 'Maple Street Lights' }).click();
  await page.getByRole('radiogroup', { name: "Ben's favorite" }).getByRole('radio', { name: 'Maple Street Lights' }).click();
  await page.getByRole('radiogroup', { name: "Cy's favorite" }).getByRole('radio', { name: 'Oak Avenue Glow' }).click();
  expect(likes).toEqual([]);

  await page.getByRole('button', { name: 'Star the 2 picked displays on your account' }).click();
  await expect(page.getByText('Starred all 2 favorites.')).toBeVisible();
  expect(likes).toEqual([{ display_id: PIN.id, user_id: USER_ID }, { display_id: 'd3', user_id: USER_ID }]);

  // Back returns to the drive, which still holds the route.
  await page.getByRole('button', { name: 'Back: leave the light hunt' }).click();
  await expect(page.getByTestId('drive-progress')).toHaveText('Stop 1 of 3');
});

test('every square, even on a 4 × 4 card, is at least 56 points', async ({ page }) => {
  await openHunt(page);
  await setUp(page, ['Ava'], 'Race', '4 × 4 · Harder');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(squares(page)).toHaveCount(16);
  for (const box of await squares(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
    expect(box.width).toBeGreaterThanOrEqual(56);
    expect(box.height).toBeGreaterThanOrEqual(56);
  }
});
