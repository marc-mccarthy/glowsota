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

test('race another car: the code carries the card size, so the same code gives both cars the same cards', async ({ page, browser }) => {
  await openHunt(page);
  await setUp(page, ['Ava'], 'Race another car', '4 × 4 · Harder');
  const code = (await page.getByTestId('hunt-code').getByText(/^[A-Z]{4}[34]$/).textContent())!;
  expect(code.endsWith('4')).toBe(true);
  await expect(page.getByTestId('hunt-code-used')).toHaveText('Playing on your code. The other car types it.');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(page.getByTestId('hunt-car-code')).toHaveText(`Racing the other car · code ${code}`);
  await expect(squares(page)).toHaveCount(16);
  const mine = await cardNames(page);

  const other = await browser.newPage();
  const otherUnmocked = await mockBackend(other);
  await other.goto('/hunt');
  // The other car left the size at 3 × 3: the typed code sets it.
  await setUp(other, ['Cy'], 'Race another car');
  await other.getByLabel("The other car's code").fill(code.toLowerCase());
  await expect(other.getByTestId('hunt-code-used')).toHaveText("Playing on their code, 4 × 4. They don't type yours.");
  await expect(other.getByRole('button', { name: '3 × 3 · Easier' })).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Ava claims it: the next house' }).click();
  await expect(page.getByTestId('hunt-turn')).toHaveText("Ben's turn");
  await page.getByRole('button', { name: 'Ben claims it: the next house' }).click();
  await page.getByRole('button', { name: 'Ava claims it: the next house' }).click();
  await expect(page.getByText('Ava: 2 houses')).toBeVisible();
  await expect(page.getByText('Ben: 1 house')).toBeVisible();
  // A claim made by mistake is taken back, turn and all.
  await page.getByRole('button', { name: "Undo Ava's last claim" }).click();
  await expect(page.getByText('Ava: 1 house')).toBeVisible();
  await expect(page.getByTestId('hunt-turn')).toHaveText("Ava's turn");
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
  await expect(page.getByRole('button', { name: 'Star the 2 picked displays on your account' })).toBeDisabled();
  // A changed pick makes the button ready again, and the old message goes.
  await page.getByRole('radiogroup', { name: "Cy's favorite" }).getByRole('radio', { name: 'Oak Avenue Glow' }).click();
  await expect(page.getByText('Starred all 2 favorites.')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Star the picked display on your account' })).toBeEnabled();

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

test('on a 320-wide phone a 4 × 4 square holds its picture and a two-line name', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openHunt(page);
  await setUp(page, ['Ava'], 'Race', '4 × 4 · Harder');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(squares(page)).toHaveCount(16);
  const shapes = await squares(page).evaluateAll((els) => els.map((e) => {
    const box = e.getBoundingClientRect();
    const style = getComputedStyle(e);
    const edge = parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth);
    const inner = [...e.children].map((c) => c.getBoundingClientRect());
    const top = Math.min(...inner.map((r) => r.top)) - box.top;
    const bottom = box.bottom - Math.max(...inner.map((r) => r.bottom));
    return { name: e.getAttribute('aria-label'), square: Math.abs(box.height - box.width) <= 1, inside: top >= edge && bottom >= edge };
  }));
  expect(shapes.filter((s) => !s.square || !s.inside)).toEqual([]);
  await page.screenshot({ path: info.outputPath('hunt-narrow.png') });
});

test('on a 320-wide phone no 4 × 4 name breaks inside a word, marked or not', async ({ page }, info) => {
  const longest = ['gingerbread', 'peppermint', 'nutcracker', 'twinkle', 'snowflake', 'stockings', 'projector', 'roofline',
    'dinosaur', 'reindeer', 'presents', 'nativity', 'trunk', 'candles', 'mailbox', 'rainbow'];
  const hunt = { mode: 'together', size: 4, code: 'BCDE', names: ['Everyone'], cards: [longest], marks: [[0, 2, 5, 7, 8, 10, 13, 15]],
    winner: null, turn: 0, houses: [0], favorites: [null], choices: [], ended: false };
  await page.addInitScript((h) => window.localStorage.setItem('light-hunt', h), JSON.stringify(hunt));
  await page.setViewportSize({ width: 320, height: 640 });
  await openHunt(page);
  await expect(squares(page)).toHaveCount(16);
  // Each word of a name, measured where it is drawn: a word split across two lines has boxes on two lines.
  const broken = await squares(page).evaluateAll((els) => els.flatMap((e) => {
    const label = e.children[1];
    const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
    const split: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const m of (node.textContent ?? '').matchAll(/[^\s­]+(?:­[^\s­]+)*/g)) {
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        if (tops.size > 1) split.push(m[0].replace(/­/g, ''));
      }
    }
    return split;
  }));
  expect(broken).toEqual([]);
  await page.screenshot({ path: info.outputPath('hunt-narrow-words.png') });
});

test('with reduced motion the cheer never pops, not even on the first line', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openHunt(page);
  await setUp(page, ['Ava'], 'Together');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  // Records every scale the cheer is drawn at, from the moment it is added.
  await page.getByTestId('hunt-cheers').evaluate((region) => {
    const seen: string[] = ((window as unknown as { scales: string[] }).scales = []);
    new MutationObserver(() => region.querySelectorAll<HTMLElement>('*').forEach((el) => el.style.transform && seen.push(el.style.transform)))
      .observe(region, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  });
  for (const i of [0, 1, 2]) await squares(page).nth(i).click();
  await expect(page.getByTestId('hunt-cheer')).toHaveText('A line!');
  const scales = await page.evaluate(() => (window as unknown as { scales: string[] }).scales);
  expect(scales.length).toBeGreaterThan(0);
  expect(scales.filter((t) => !t.includes('scale(1)'))).toEqual([]);
});

test('the pictures grow with the squares on a wide card and keep the phone size on a phone', async ({ page }, info) => {
  await openHunt(page);
  await setUp(page, ['Ava'], 'Together');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await expect(squares(page)).toHaveCount(9);
  const size = () => squares(page).first().locator('div[aria-hidden]').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  if (info.project.name === 'desktop') await expect.poll(size).toBeGreaterThanOrEqual(48);
  else await expect.poll(size).toBe(34);
  await page.screenshot({ path: info.outputPath('hunt-card.png') });
});

test('starting, finishing, playing on and a new hunt each move focus to the top of the new screen', async ({ page }) => {
  await openHunt(page);
  const back = page.getByRole('button', { name: 'Back: leave the light hunt' });
  await page.getByLabel('Player 1 first name').fill('Ava');
  await page.getByRole('button', { name: 'Start the hunt' }).press('Enter');
  await expect(page.getByRole('heading', { name: "Ava's card" })).toBeVisible();
  await expect(back).toBeFocused();
  await page.getByRole('button', { name: 'Finish the hunt' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Pick a favorite stop' })).toBeVisible();
  await expect(back).toBeFocused();
  await page.getByRole('button', { name: 'Keep playing' }).press('Enter');
  await expect(page.getByRole('heading', { name: "Ava's card" })).toBeVisible();
  await expect(back).toBeFocused();
  await page.getByRole('button', { name: 'Finish the hunt' }).press('Enter');
  await page.getByRole('button', { name: 'Start a new hunt' }).press('Enter');
  await expect(page.getByLabel('Player 1 first name')).toBeVisible();
  await expect(back).toBeFocused();
});

test('Space marks a square and picks a mode or a favorite, as on any checkbox or radio', async ({ page }) => {
  await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(TRIP));
  await openHunt(page);
  await page.getByLabel('Player 1 first name').fill('Ava');
  const together = page.getByRole('radio', { name: /^Together:/ });
  await together.focus();
  await page.keyboard.press('Space');
  await expect(together).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  const square = squares(page).first();
  await square.focus();
  await page.keyboard.press('Space');
  await expect(square).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Finish the hunt' }).click();
  const favorite = page.getByRole('radio', { name: PIN.title });
  await favorite.focus();
  await page.keyboard.press('Space');
  await expect(favorite).toHaveAttribute('aria-checked', 'true');
});

test('"+ Add a player" puts the typing in the new name box', async ({ page }) => {
  await openHunt(page);
  await expect(page.getByLabel('Player 1 first name')).not.toBeFocused();
  await page.getByRole('button', { name: '+ Add a player' }).click();
  await expect(page.getByLabel('Player 2 first name')).toBeFocused();
  await page.keyboard.type('Ben');
  await expect(page.getByLabel('Player 2 first name')).toHaveValue('Ben');
});

test('arrow keys move through the modes and the favorites, as in any radio group, with one Tab stop each', async ({ page }) => {
  await page.addInitScript((t) => window.localStorage.setItem('drive-trip', t), JSON.stringify(TRIP));
  await openHunt(page);
  await page.getByLabel('Player 1 first name').fill('Ava');
  const race = page.getByRole('radio', { name: /^Race:/ });
  await expect(race).toHaveAttribute('tabindex', '0');
  await expect(page.getByRole('radio', { name: /^Together:/ })).toHaveAttribute('tabindex', '-1');
  await race.focus();
  await page.keyboard.press('ArrowDown');
  const car = page.getByRole('radio', { name: /^Race another car:/ });
  await expect(car).toHaveAttribute('aria-checked', 'true');
  await expect(car).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: /^Together:/ })).toBeFocused();
  await page.getByRole('button', { name: 'Start the hunt' }).click();
  await page.getByRole('button', { name: 'Finish the hunt' }).click();
  const favorites = page.getByRole('radiogroup', { name: "Ava's favorite" }).getByRole('radio');
  await expect(favorites.first()).toHaveAttribute('tabindex', '0');
  await favorites.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(favorites.nth(1)).toHaveAttribute('aria-checked', 'true');
  await expect(favorites.nth(1)).toBeFocused();
  await expect(favorites.first()).toHaveAttribute('tabindex', '-1');
});
