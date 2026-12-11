import { defineConfig, devices } from '@playwright/test';

import { APP_PORT as PORT, MOCK_GEOCODER, MOCK_SUPABASE, MOCK_TILES } from './e2e/mock';

// The tests read times as a Minnesota phone does; CI machines run on UTC.
process.env.TZ = 'America/Chicago';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Each browser draws the map in software WebGL; more than two at once starves the CPU.
  workers: 2,
  expect: { timeout: 15_000 },
  // Review screenshots run only when their file is named: `pnpm exec playwright test e2e/screens.spec.ts`.
  grepInvert: process.argv.some((a: string) => a.includes('screens.spec')) ? undefined : /@screens/,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    timezoneId: 'America/Chicago',
    trace: 'retain-on-failure',
    // page.route cannot see requests a service worker answers, so only the offline tests let it run.
    serviceWorkers: 'block',
    // MapLibre needs WebGL; headless Chromium provides it through SwiftShader.
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: false, hasTouch: true } },
  ],
  webServer: {
    // The test build points Supabase and the map style at fake hosts that every test mocks.
    command: `pnpm build:web --clear --output-dir dist-e2e && node e2e/serve.mjs dist-e2e ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    timeout: 300_000,
    // Never reuse a running server: it could be a real build that talks to the live project.
    reuseExistingServer: false,
    env: {
      EXPO_PUBLIC_SUPABASE_URL: MOCK_SUPABASE,
      EXPO_PUBLIC_SUPABASE_KEY: 'e2e-anon-key',
      EXPO_PUBLIC_MAP_STYLE: `${MOCK_TILES}/style.json`,
      EXPO_PUBLIC_GEOCODER_URL: MOCK_GEOCODER,
    },
  },
});
