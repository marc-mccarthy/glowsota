import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DISALLOWED_TOOLS, claudeArgs, describeEvent, isComplete, nextStalls, sessionEnv } from './build-loop.mjs';

test('isComplete needs the mark on its own line', () => {
  assert.equal(isComplete('- PART 1 COMPLETE\nALL PARTS COMPLETE\n'), true);
  assert.equal(isComplete('- not yet: ALL PARTS COMPLETE later'), false);
});

test('nextStalls counts unchanged sessions and resets on change', () => {
  assert.equal(nextStalls(1, 'a', 'a'), 2);
  assert.equal(nextStalls(2, 'a', 'b'), 0);
});

test('claudeArgs runs headless without prompts, with project settings and the deny list last', () => {
  const args = claudeArgs('BRIEF');
  assert.equal(args[0], '-p');
  assert.match(args[1], /^BRIEF\n\nThis is an unattended session/);
  assert.deepEqual(args.slice(args.indexOf('--permission-mode'), args.indexOf('--permission-mode') + 2), ['--permission-mode', 'bypassPermissions']);
  assert.deepEqual(args.slice(args.indexOf('--setting-sources'), args.indexOf('--setting-sources') + 2), ['--setting-sources', 'project,local']);
  assert.deepEqual(args.slice(args.indexOf('--disallowedTools') + 1), DISALLOWED_TOOLS);
  assert.ok(!args.includes('--allowedTools'));
  for (const tool of ['Bash(git push:*)', 'Bash(git reset:*)', 'Bash(op:*)', 'Bash(supabase:*)', 'Bash(npx eas-cli:*)', 'Bash(wrangler:*)', 'Bash(npx wrangler:*)', 'Bash(npm run deploy*)', 'Bash(npm run build:dev*)', 'Bash(npm run build:prod*)', 'Bash(pnpm deploy*)', 'Bash(pnpm run deploy*)', 'Bash(pnpm build:dev*)', 'Bash(pnpm build:prod*)', 'Bash(pnpm exec wrangler*)', 'Bash(pnpx wrangler*)', 'Bash(pnpm dlx wrangler*)', 'Bash(pnpx supabase*)', 'Bash(pnpm dlx eas-cli*)', 'Bash(pnpx eas-cli*)', 'Bash(pnpm eas:env*)', 'Bash(pnpm run eas:env*)', 'Bash(node scripts/eas-env*)']) {
    assert.ok(DISALLOWED_TOOLS.includes(tool), tool);
  }
  assert.equal(JSON.parse(args[args.indexOf('--agents') + 1]).verifier.model, 'sonnet');
});

test('claudeArgs loads each plugin dir', () => {
  const args = claudeArgs('BRIEF', ['/p/mj-baton']);
  assert.deepEqual(args.slice(args.indexOf('--plugin-dir'), args.indexOf('--plugin-dir') + 2), ['--plugin-dir', '/p/mj-baton']);
  assert.ok(!claudeArgs('BRIEF', []).includes('--plugin-dir'));
});

test('sessionEnv drops the API key and keeps the rest', () => {
  assert.deepEqual(sessionEnv({ ANTHROPIC_API_KEY: 'x', PATH: '/bin' }), { PATH: '/bin' });
});

test('describeEvent shows tool calls, indents subagent calls and skips other events', () => {
  const call = { type: 'tool_use', name: 'Bash', input: { command: 'npm run lint' } };
  assert.equal(describeEvent(JSON.stringify({ type: 'assistant', message: { content: [call] } })), '→ Bash npm run lint');
  assert.equal(
    describeEvent(JSON.stringify({ type: 'assistant', parent_tool_use_id: 'p', message: { content: [call] } })),
    '    → Bash npm run lint',
  );
  assert.equal(describeEvent(JSON.stringify({ type: 'system' })), null);
  assert.equal(describeEvent('not json'), 'not json');
});
