import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function deploySteps(target) {
  if (target !== 'dev' && target !== 'prod') throw new Error(`target must be dev or prod, not ${target}`);
  return [
    ['npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund']],
    ['npm', ['run', 'build:web', '--', '--clear']],
    ['node', ['scripts/check-bundle.mjs', 'dist']],
    ['npx', ['wrangler', 'deploy', ...(target === 'dev' ? ['--env', 'dev'] : [])]],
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
