import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deploySteps } from './deploy.mjs';

test('deploySteps builds, checks and deploys PROD to the default Worker', () => {
  assert.deepEqual(deploySteps('prod'), [
    ['npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund']],
    ['npm', ['run', 'build:web', '--', '--clear']],
    ['node', ['scripts/check-bundle.mjs', 'dist']],
    ['npx', ['wrangler', 'deploy']],
  ]);
});

test('deploySteps deploys DEV to the dev Worker', () => {
  assert.deepEqual(deploySteps('dev').at(-1), ['npx', ['wrangler', 'deploy', '--env', 'dev']]);
});

test('deploySteps refuses any other target', () => {
  assert.throws(() => deploySteps('staging'), /dev or prod/);
});
