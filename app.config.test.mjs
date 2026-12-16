import assert from 'node:assert/strict';
import { test } from 'node:test';
import { variantConfig } from './app.config.ts';
import { DEV_REF, PROD_REF } from './scripts/projects.mjs';

const BASE = { name: 'Lit & Found', slug: 'lit-and-found', ios: { icon: 'i' }, android: { predictiveBackGestureEnabled: false } };
const DEV = `https://${DEV_REF}.supabase.co`;
const PROD = `https://${PROD_REF}.supabase.co`;
const ROOT = 'mccorlabs.com';

test('each variant gets its own name, ids and scheme, so all three install side by side', () => {
  const configs = [
    variantConfig(BASE, 'development', DEV, ROOT),
    variantConfig(BASE, 'preview', DEV, ROOT),
    variantConfig(BASE, 'production', PROD, ROOT),
  ];
  assert.deepEqual(
    configs.map((c) => [c.name, c.ios.bundleIdentifier, c.android.package, c.scheme]),
    [
      ['Lit & Found Dev', 'com.litandfound.app.dev', 'com.litandfound.app.dev', 'litandfound-dev'],
      ['Lit & Found Test', 'com.litandfound.app.preview', 'com.litandfound.app.preview', 'litandfound-preview'],
      ['Lit & Found', 'com.litandfound.app', 'com.litandfound.app', 'litandfound'],
    ],
  );
});

test('keeps the rest of app.json', () => {
  const config = variantConfig(BASE, 'development', DEV, ROOT);
  assert.equal(config.slug, 'lit-and-found');
  assert.equal(config.ios.icon, 'i');
  assert.equal(config.android.predictiveBackGestureEnabled, false);
});

test('an unset variant is production and skips the project check (the web build)', () => {
  const config = variantConfig(BASE, undefined, DEV);
  assert.equal(config.android.package, 'com.litandfound.app');
});

test('refuses an app build without the root domain its shared links need, and lets the web build go without it', () => {
  assert.throws(() => variantConfig(BASE, 'preview', DEV, ''), /EXPO_PUBLIC_ROOT_DOMAIN/);
  assert.equal(variantConfig(BASE, undefined, DEV, undefined).name, 'Lit & Found');
});

test('refuses an unknown variant', () => {
  assert.throws(() => variantConfig(BASE, 'staging', DEV), /APP_VARIANT must be/);
});

test('only the production app may use the PROD project', () => {
  assert.throws(() => variantConfig(BASE, 'production', DEV), /must use the PROD/);
  assert.throws(() => variantConfig(BASE, 'preview', PROD), /must not use the PROD/);
  assert.throws(() => variantConfig(BASE, 'development', PROD), /must not use the PROD/);
  assert.doesNotThrow(() => variantConfig(BASE, 'production', undefined, ROOT));
});

test("Android pans the window for the keyboard, which no longer resizes it edge to edge, so a typed field stays in view", async () => {
  const { default: app } = await import('./app.json', { with: { type: 'json' } });
  assert.equal(app.expo.android.softwareKeyboardLayoutMode, 'pan');
});
