import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deploySteps, stepEnv } from './deploy.mjs';

const PUBLIC = { EXPO_PUBLIC_SUPABASE_URL: 'https://db.example', EXPO_PUBLIC_SUPABASE_KEY: 'pk', EXPO_PUBLIC_ROOT_DOMAIN: 'example.org' };
const VARS = ['--var', 'SUPABASE_URL:https://db.example', '--var', 'SUPABASE_KEY:pk'];

test('deploySteps builds, checks and deploys PROD to the default Worker with its public settings', () => {
  assert.deepEqual(deploySteps('prod', PUBLIC), [
    ['pnpm', ['install', '--frozen-lockfile', '--prefer-offline']],
    ['pnpm', ['build:web', '--clear']],
    ['node', ['scripts/check-bundle.mjs', 'dist']],
    ['pnpm', ['exec', 'wrangler', 'deploy', ...VARS, '--var', 'SITE_ORIGIN:https://lit-and-found.example.org']],
  ]);
});

test('deploySteps deploys DEV to the dev Worker', () => {
  assert.deepEqual(deploySteps('dev', PUBLIC).at(-1), ['pnpm', ['exec', 'wrangler', 'deploy', '--env', 'dev', ...VARS, '--var', 'SITE_ORIGIN:https://dev.lit-and-found.example.org']]);
});

test('deploySteps refuses to deploy without the public database settings', () => {
  assert.throws(() => deploySteps('prod', { EXPO_PUBLIC_SUPABASE_URL: 'u' }), /EXPO_PUBLIC_SUPABASE_KEY/);
});

test('deploySteps refuses to deploy without the root domain the site lives on', () => {
  const { EXPO_PUBLIC_ROOT_DOMAIN: _, ...rest } = PUBLIC;
  assert.throws(() => deploySteps('prod', rest), /EXPO_PUBLIC_ROOT_DOMAIN/);
});

test('deploySteps refuses any other target', () => {
  assert.throws(() => deploySteps('staging', PUBLIC), /dev or prod/);
});

test('stepEnv keeps every secret away from install, build and check, and gives wrangler only Cloudflare', () => {
  const env = {
    PATH: '/bin',
    EXPO_PUBLIC_SUPABASE_URL: 'u',
    OP_SERVICE_ACCOUNT_TOKEN: 'op',
    CLOUDFLARE_API_TOKEN: 'cf',
    CLOUDFLARE_ACCOUNT_ID: 'acct',
    SUPABASE_ACCESS_TOKEN: 'sb',
    SUPABASE_DB_URL: 'db',
  };
  assert.deepEqual(stepEnv(env, false), { PATH: '/bin', EXPO_PUBLIC_SUPABASE_URL: 'u' });
  assert.deepEqual(stepEnv(env, true), { PATH: '/bin', EXPO_PUBLIC_SUPABASE_URL: 'u', CLOUDFLARE_API_TOKEN: 'cf', CLOUDFLARE_ACCOUNT_ID: 'acct' });
});
