import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { siteHost } from './projects.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// The Worker reads display, city and tour rows for page heads with the app's own public settings, and files every page,
// the sitemap and robots.txt under the site's own host on the root domain.
function workerVars(target, env) {
  const vars = { SUPABASE_URL: env.EXPO_PUBLIC_SUPABASE_URL, SUPABASE_KEY: env.EXPO_PUBLIC_SUPABASE_KEY, ROOT_DOMAIN: env.EXPO_PUBLIC_ROOT_DOMAIN };
  const missing = Object.entries(vars).filter(([, value]) => !value).map(([key]) => key);
  if (missing.length) throw new Error(`deploy needs EXPO_PUBLIC_${missing.join(' and EXPO_PUBLIC_')}`);
  const { ROOT_DOMAIN: root, ...db } = vars;
  return [...Object.entries(db).flatMap(([key, value]) => ['--var', `${key}:${value}`]), '--var', `SITE_ORIGIN:https://${siteHost(target, root)}`];
}

export function deploySteps(target, env = process.env) {
  if (target !== 'dev' && target !== 'prod') throw new Error(`target must be dev or prod, not ${target}`);
  return [
    ['pnpm', ['install', '--frozen-lockfile', '--prefer-offline']],
    ['pnpm', ['build:web', '--clear']],
    ['node', ['scripts/check-bundle.mjs', 'dist']],
    ['pnpm', ['exec', 'wrangler', 'deploy', ...(target === 'dev' ? ['--env', 'dev'] : []), ...workerVars(target, env)]],
  ];
}

const SECRETS = ['OP_SERVICE_ACCOUNT_TOKEN', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_URL'];
const CLOUDFLARE = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'];

// Install scripts and the build run third-party code, so only wrangler gets the Cloudflare token.
export function stepEnv(env, isDeploy) {
  const drop = isDeploy ? SECRETS : [...SECRETS, ...CLOUDFLARE];
  return Object.fromEntries(Object.entries(env).filter(([key]) => !drop.includes(key)));
}

// Other sessions edit the working tree, so a deploy builds only what is committed.
function cleanCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'glowsota-deploy-'));
  execFileSync('sh', ['-c', `git -C "${ROOT}" archive HEAD | tar -x -C "${dir}"`], { stdio: 'inherit' });
  return dir;
}

if (import.meta.main) {
  const steps = deploySteps(process.argv[2]);
  const dir = cleanCopy();
  try {
    console.log(`deploy: ${process.argv[2]} from ${execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD']).toString().trim()}`);
    steps.forEach(([command, args], i) =>
      execFileSync(command, args, { cwd: dir, stdio: 'inherit', env: stepEnv(process.env, i === steps.length - 1) }),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
