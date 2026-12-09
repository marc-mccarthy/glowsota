import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function deploySteps(target) {
  if (target !== 'dev' && target !== 'prod') throw new Error(`target must be dev or prod, not ${target}`);
  return [
    ['npm', ['run', 'build:web', '--', '--clear']],
    ['node', ['scripts/check-bundle.mjs', 'dist']],
    ['npx', ['wrangler', 'deploy', ...(target === 'dev' ? ['--env', 'dev'] : [])]],
  ];
}

// Other sessions edit the working tree, so a deploy builds only what is committed.
function cleanCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'glowsota-deploy-'));
  execFileSync('sh', ['-c', `git -C "${ROOT}" archive HEAD | tar -x -C "${dir}"`], { stdio: 'inherit' });
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
  return dir;
}

if (import.meta.main) {
  const steps = deploySteps(process.argv[2]);
  const dir = cleanCopy();
  try {
    console.log(`deploy: ${process.argv[2]} from ${execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD']).toString().trim()}`);
    for (const [command, args] of steps) execFileSync(command, args, { cwd: dir, stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
