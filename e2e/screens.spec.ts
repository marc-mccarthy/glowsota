import { test } from '@playwright/test';

import { DETAIL, mockBackend, PIN } from './mock';

// Screenshots for design review, not checks; the config leaves them out of normal runs.
// `npx playwright test e2e/screens.spec.ts` writes them to test-results/screens/.

const PINS = [PIN, { ...PIN, id: '10000000-0000-4000-8000-000000000002', slug: 'elm-glow', lng: PIN.lng + 0.01, lat: PIN.lat + 0.005, lit_state: null }];
const DETAIL_WITH_COMMENT = {
  ...DETAIL,
  comments: [{ id: 'c1', user_id: '00000000-0000-4000-8000-000000000002', handle: 'snowfan', body: 'Kids loved the music show!', created_at: '2026-12-01T00:00:00Z' }],
};
const SCREENS = {
  map: '/',
  display: '/?at=44.97000,-93.20000,13.00&d=maple-street-lights',
};

for (const [name, url] of Object.entries(SCREENS)) {
  test(`${name} @screens`, async ({ page }, info) => {
    await mockBackend(page, { displays_in_bbox: PINS, display_detail: DETAIL_WITH_COMMENT });
    await page.goto(url);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: `test-results/screens/${info.project.name}-${name}.png` });
  });
}
