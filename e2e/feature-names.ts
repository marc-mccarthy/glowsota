import { expect, type Page } from '@playwright/test';

import { drawnNames, readmeFeatures, unlisted } from '../scripts/feature-list.mjs';

// MapLibre draws its own credit links; every other control on a page is the app's and must be in the README.
const MAP_CREDITS = ['OpenFreeMap', '© OpenMapTiles', 'OpenStreetMap'];

const features = readmeFeatures();

/** Fails when the page shows a button, link or input whose name no Controls line in the README's Features section has. */
export async function expectNamesListed(page: Page, data: string[] = []) {
  const names = drawnNames(await page.locator('body').ariaSnapshot());
  expect(unlisted(names, features, [...MAP_CREDITS, ...data]), 'controls on the page that the README Features section does not list').toEqual([]);
}
