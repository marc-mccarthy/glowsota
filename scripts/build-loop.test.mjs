import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ALLOWED_TOOLS, claudeArgs, describeEvent, isComplete, nextStalls, sessionEnv } from './build-loop.mjs';

test('isComplete needs the mark on its own line', () => {
  assert.equal(isComplete('- PART 1 COMPLETE\nALL PARTS COMPLETE\n'), true);
  assert.equal(isComplete('- not yet: ALL PARTS COMPLETE later'), false);
});

test('nextStalls counts unchanged sessions and resets on change', () => {
  assert.equal(nextStalls(1, 'a', 'a'), 2);
  assert.equal(nextStalls(2, 'a', 'b'), 0);
});

test('claudeArgs runs headless with only the allowed tools and project settings', () => {
  const args = claudeArgs('BRIEF');
  assert.equal(args[0], '-p');
  assert.match(args[1], /^BRIEF\n\nThis is an unattended session/);
  assert.deepEqual(args.slice(args.indexOf('--setting-sources'), args.indexOf('--setting-sources') + 2), ['--setting-sources', 'project,local']);
  assert.deepEqual(args.slice(args.indexOf('--allowedTools') + 1), ALLOWED_TOOLS);
  assert.ok(!ALLOWED_TOOLS.some((tool) => /eas|supabase|push|op /.test(tool)));
  assert.equal(JSON.parse(args[args.indexOf('--agents') + 1]).verifier.model, 'sonnet');
});

test('claudeArgs loads each plugin dir and allows the team tools', () => {
  const args = claudeArgs('BRIEF', ['/p/mj-baton']);
  assert.deepEqual(args.slice(args.indexOf('--plugin-dir'), args.indexOf('--plugin-dir') + 2), ['--plugin-dir', '/p/mj-baton']);
  assert.ok(!claudeArgs('BRIEF', []).includes('--plugin-dir'));
  for (const tool of ['Skill', 'Bash(baton:*)', 'Bash(playwright-cli:*)', 'Bash(node scripts/seed-demo.mjs:*)']) {
    assert.ok(ALLOWED_TOOLS.includes(tool), tool);
  }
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
