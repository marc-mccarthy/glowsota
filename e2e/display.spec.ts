import { expect, test } from '@playwright/test';

import { DETAIL, mockBackend, type PathMock, signIn } from './mock';

let unmocked: string[] = [];
test.afterEach(() => expect(unmocked, 'requests without a mock').toEqual([]));

const PHOTOS = [
  { id: 'p1', full: 'demo/a.webp', thumb: 'demo/a_t.webp', pending: false },
  { id: 'p2', full: 'demo/b.webp', thumb: 'demo/b_t.webp', pending: false },
];
const photoFiles = Object.fromEntries(
  PHOTOS.flatMap((p) => [p.full, p.thumb]).map((f): [string, PathMock] => [`/storage/v1/object/public/photos/${f}`, () => ({ status: 200 })]),
);
const FULL = {
  ...DETAIL,
  photos: PHOTOS,
  hours: '5 to 10 pm nightly',
  owner_listed: true,
  last_lit_at: new Date(Date.now() - 25 * 60_000).toISOString(),
};

test('the panel shows when to go, what to tune to and how to visit', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: FULL }, () => [], photoFiles);
  await page.goto('/d/maple-street-lights');
  await expect(page.getByRole('heading', { name: 'Maple Street Lights' }).last()).toBeVisible();
  await expect(page.getByText('Lit tonight · seen 25 min ago')).toBeVisible();
  await expect(page.getByText('Listed by the owner')).toBeVisible();
  await expect(page.getByText('5 to 10 pm nightly')).toBeVisible();
  await expect(page.getByText('Tune to 99.1 FM')).toBeVisible();
  await expect(page.getByText('Visiting? Stay on the street, keep driveways clear, and treat lights-off as closed.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Directions' })).toBeVisible();
});

test('a photo opens full screen, steps through with buttons and arrow keys, and Escape closes it', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: FULL }, () => [], photoFiles);
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Open photo 1 of 2 full screen' }).click();
  const viewer = page.getByRole('dialog', { name: 'Photos of Maple Street Lights' });
  await expect(viewer.getByText('1 of 2')).toBeVisible();
  await viewer.getByRole('button', { name: 'Next photo' }).click();
  await expect(viewer.getByText('2 of 2')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('1 of 2')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(viewer.getByText('2 of 2')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  await page.getByRole('button', { name: 'Open photo 2 of 2 full screen' }).click();
  await expect(viewer.getByText('2 of 2')).toBeVisible();
  // The images inside swap as the full photo loads, so the swipe area gives the box.
  const photo = viewer.getByTestId('photo-swipe');
  const box = (await photo.boundingBox())!;
  const swipe = async (from: number, to: number) => {
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + from, y);
    await page.mouse.down();
    await page.mouse.move(box.x + (from + to) / 2, y, { steps: 4 });
    await page.mouse.move(box.x + to, y, { steps: 4 });
    await page.mouse.up();
  };
  await swipe(box.width * 0.8, box.width * 0.2);
  await expect(viewer.getByText('1 of 2')).toBeVisible();
  await swipe(box.width * 0.2, box.width * 0.8);
  await expect(viewer.getByText('2 of 2')).toBeVisible();
  await viewer.getByRole('button', { name: 'Close photos' }).click();
  await expect(viewer).toBeHidden();
});

test('a signed-in person saves a display and can unsave it', async ({ page }) => {
  await signIn(page);
  let saved = false;
  const writes: string[] = [];
  unmocked = await mockBackend(page, { display_detail: () => ({ ...DETAIL, saved }) }, () => [], {
    '/rest/v1/saves': (method) => {
      writes.push(method);
      saved = method === 'POST';
      return { status: method === 'POST' ? 201 : 204 };
    },
  });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const savedButton = page.getByRole('button', { name: 'Saved' });
  await expect(savedButton).toHaveAttribute('aria-pressed', 'true');
  await savedButton.click();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(writes).toEqual(['POST', 'DELETE']);
});

test('saving asks a signed-out visitor to sign in and returns to the display', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: DETAIL });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=%2Fd%2Fmaple-street-lights$/);
});

test('share copies the display link where the browser has no share sheet', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as unknown as { copied: string }).copied = t) } });
  });
  unmocked = await mockBackend(page, { display_detail: DETAIL });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByText('Link copied. Paste it anywhere to share these lights.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/d\/maple-street-lights$/);
});

test('the phone share sheet gets the display title and link', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: async (d: object) => void ((window as unknown as { shared: object }).shared = d) });
  });
  unmocked = await mockBackend(page, { display_detail: DETAIL });
  await page.goto('/d/maple-street-lights');
  await page.getByRole('button', { name: 'Share' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: { title: string } }).shared?.title)).toBe('Maple Street Lights');
});

test('Directions, the website and the guide open in a new tab, so the app stays open', async ({ page }) => {
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, website: 'https://lights.example.com/', source: 'givemethemike-2026' } });
  await page.context().route(/^https:\/\/(www\.google\.com|lights\.example\.com|givemethemike\.com)\//, (route) => route.fulfill({ status: 200, body: 'outside' }));
  await page.goto('/d/maple-street-lights');
  const links: [ReturnType<typeof page.getByRole>, string][] = [
    [page.getByRole('button', { name: 'Directions' }), 'www.google.com'],
    [page.getByRole('link', { name: 'Website' }), 'lights.example.com'],
    [page.getByRole('link', { name: 'Visit the guide' }), 'givemethemike.com'],
  ];
  for (const [link, host] of links) {
    const popup = page.waitForEvent('popup');
    await link.click();
    const tab = await popup;
    await tab.waitForURL(`https://${host}/**`);
    await tab.close();
  }
  await expect(page).toHaveURL(/\/d\/maple-street-lights$/);
  await expect(page.getByText('123 Maple St, Minneapolis')).toBeVisible();
});

test('a poster sees no "Report this listing" on their own display while it waits for review', async ({ page }) => {
  await signIn(page);
  unmocked = await mockBackend(page, { display_detail: { ...DETAIL, mine: true, status: 'pending' } });
  await page.goto('/d/maple-street-lights');
  await expect(page.getByText('123 Maple St', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Report this listing' })).toHaveCount(0);
});
