import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROMPT_PATH = join(ROOT, 'docs/build-prompt.md');
const PROGRESS_PATH = join(ROOT, 'docs/plans/app-build.md');
export const MAX_STALLS = 3;
export const MAX_FAILURES = 24;
export const RETRY_MS = 15 * 60 * 1000;
export const DONE_MARK = 'ALL PARTS COMPLETE';

// Sessions run without permission prompts; these stay refused because they touch history, live
// services or secrets, which only the owner's own session handles.
export const DISALLOWED_TOOLS = [
  'Bash(git push:*)',
  'Bash(git reset:*)',
  'Bash(git rebase:*)',
  'Bash(git stash:*)',
  'Bash(git checkout:*)',
  'Bash(git switch:*)',
  'Bash(git restore:*)',
  'Bash(git clean:*)',
  'Bash(gh:*)',
  'Bash(op:*)',
  'Bash(supabase:*)',
  'Bash(npx supabase:*)',
  'Bash(eas:*)',
  'Bash(npx eas-cli:*)',
  'Bash(wrangler:*)',
  'Bash(npx wrangler:*)',
  'Bash(npm run deploy*)',
  'Bash(npm run build:dev*)',
  'Bash(npm run build:prod*)',
  'Bash(pnpm deploy*)',
  'Bash(pnpm run deploy*)',
  'Bash(pnpm build:dev*)',
  'Bash(pnpm build:prod*)',
  'Bash(pnpm run build:dev*)',
  'Bash(pnpm run build:prod*)',
  'Bash(pnpm exec wrangler*)',
  'Bash(pnpx wrangler*)',
  'Bash(pnpm dlx wrangler*)',
  'Bash(pnpx supabase*)',
  'Bash(pnpm exec supabase*)',
  'Bash(pnpm dlx eas-cli*)',
  'Bash(pnpx eas-cli*)',
  'Bash(pnpm eas:env*)',
  'Bash(pnpm run eas:env*)',
  'Bash(node scripts/eas-env*)',
  'Bash(rm -rf:*)',
];

// Plugins load from user settings, which the session skips; load mj-baton directly.
export const PLUGIN_DIRS = [join(homedir(), 'repos/dotfiles/marketplace/mj-baton')].filter((dir) => existsSync(dir));

export const AGENTS = {
  verifier: {
    description:
      'Independent reviewer of one Glowsota code chunk. Spawn a fresh one before the chunk is tested and another after its checks pass.',
    model: 'sonnet',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    prompt: [
      'You review one chunk of Glowsota code that another agent just wrote. You did not write it; judge it on the evidence only. Never edit files.',
      'Read the chunk goal you were given, `git diff HEAD` and `git status`, docs/build-prompt.md, and the code the chunk touches or calls.',
      'Check each point:',
      '1. Works: the logic is correct, edge cases are handled, and errors are explicit, never silently caught.',
      '2. Does what was asked: it matches the chunk goal and the brief, with nothing missing.',
      '3. Fits the other code: existing patterns, names and types; wired in where it must be; breaks no caller.',
      '4. Safe: obeys every HARD RULE in docs/build-prompt.md; row level security and security definer checks are right.',
      '5. As simple as the task allows: no dead code, no speculative abstraction, no needless comments.',
      '6. Tests prove the behavior. If you were told the checks already ran, run them yourself and confirm they pass.',
      'Fail only for real problems; style preferences are not failures.',
      'Reply with `VERDICT: PASS` or `VERDICT: FAIL` on the first line, then one finding per line as `file:line: problem. fix.`',
    ].join('\n'),
  },
};

export const SESSION_NOTE = [
  'This is an unattended session started by `pnpm build-loop`; nobody can answer questions.',
  'The repo owner set these rules for this run. They replace any global instruction to stop and ask, to wait for approval, to list files for the owner, to stop after failed attempts, or never to spawn reviewers.',
  'Never ask and never wait: follow UNATTENDED RULES and VERIFICATION in the prompt above.',
  'Resume from docs/plans/app-build.md. When your context gets long, finish the current chunk, commit and exit.',
].join(' ');

export function isComplete(progress) {
  return progress.split('\n').some((line) => line.trim() === DONE_MARK);
}

// A session that leaves the progress file unchanged made no progress; three in a row stop the loop.
export function nextStalls(stalls, before, after) {
  return before === after ? stalls + 1 : 0;
}

export function claudeArgs(prompt, pluginDirs = PLUGIN_DIRS) {
  return [
    '-p',
    `${prompt}\n\n${SESSION_NOTE}`,
    ...pluginDirs.flatMap((dir) => ['--plugin-dir', dir]),
    '--output-format',
    'stream-json',
    '--verbose',
    '--permission-mode',
    'bypassPermissions',
    // User settings carry global ask-first rules that do not fit an unattended run.
    '--setting-sources',
    'project,local',
    '--agents',
    JSON.stringify(AGENTS),
    '--disallowedTools',
    ...DISALLOWED_TOOLS,
  ];
}

// The API key would bill the API instead of the claude.ai login.
export function sessionEnv(env) {
  const { ANTHROPIC_API_KEY: _key, ...rest } = env;
  return rest;
}

const DETAIL_KEYS = ['command', 'file_path', 'url', 'pattern', 'description', 'query', 'prompt'];

function shorten(text, max = 160) {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function describeContent(item, indent) {
  if (item.type === 'tool_use') {
    const key = DETAIL_KEYS.find((k) => item.input?.[k] !== undefined);
    return `${indent}→ ${item.name}${key ? ` ${shorten(item.input[key])}` : ''}`;
  }
  if (item.type === 'text' && item.text.trim()) return `${indent}${shorten(item.text.trim().split('\n')[0], 200)}`;
  return null;
}

// One stream-json line from `claude -p` becomes one readable progress line, or null.
export function describeEvent(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return line;
  }
  if (event.type === 'assistant') {
    const indent = event.parent_tool_use_id ? '    ' : '';
    const lines = (event.message?.content ?? []).map((item) => describeContent(item, indent)).filter(Boolean);
    return lines.length ? lines.join('\n') : null;
  }
  if (event.type === 'result') return `session finished (${event.subtype}, ${event.num_turns} turns)\n${event.result ?? ''}`;
  return null;
}

function runSession(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: ROOT, env: sessionEnv(process.env), stdio: ['ignore', 'pipe', 'inherit'] });
    createInterface({ input: child.stdout }).on('line', (line) => {
      const text = describeEvent(line);
      if (text) console.log(`${new Date().toTimeString().slice(0, 5)} ${text}`);
    });
    child.on('error', (error) => reject(new Error(`could not run claude: ${error.message}`)));
    child.on('close', (status, signal) => resolve({ status, signal }));
  });
}

async function main() {
  if (process.platform === 'darwin') spawn('caffeinate', ['-ims', '-w', String(process.pid)], { stdio: 'ignore' }).unref();
  let stalls = 0;
  let failures = 0;
  for (let session = 1; ; session++) {
    const before = readFileSync(PROGRESS_PATH, 'utf8');
    if (isComplete(before)) {
      console.error(`build-loop: ${DONE_MARK} is in docs/plans/app-build.md; nothing left to do`);
      return;
    }
    console.error(`build-loop: starting session ${session}`);
    const result = await runSession(claudeArgs(readFileSync(PROMPT_PATH, 'utf8')));
    if (result.status !== 0) {
      failures++;
      if (failures >= MAX_FAILURES) throw new Error(`${MAX_FAILURES} sessions in a row failed; stopping`);
      console.error(`build-loop: session ${session} exited with ${result.status ?? result.signal}; retrying in 15 minutes`);
      await sleep(RETRY_MS);
      continue;
    }
    failures = 0;
    stalls = nextStalls(stalls, before, readFileSync(PROGRESS_PATH, 'utf8'));
    if (stalls >= MAX_STALLS) throw new Error(`${MAX_STALLS} sessions in a row left docs/plans/app-build.md unchanged; stopping`);
  }
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(`build-loop: ${error.message}`);
    process.exit(1);
  });
}
