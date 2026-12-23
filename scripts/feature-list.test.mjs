import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { drawnNames, nameMatches, parseFeatures, problems, readmeFeatures, sourceItems, unlisted } from './feature-list.mjs';

const entry = (name, lines) => [`#### ${name}`, '', ...lines, ''].join('\n');

const FULL = [
  '- **Where:** `/`, tap a pin',
  '- **Who:** anyone',
  '- **Controls:** `Star, <n> stars`, `Save`',
  '- **Does:** stars the display,',
  '  once per person, with `get_star`',
  '- **Expect:** the count goes up',
  '- **Database:** `toggle_like`, `likes`',
  '- **Not in a browser:** the robot check',
];

const doc = (...parts) => ['# App', '', 'Intro `not a name`.', '', '## Features', '', 'How to read `this`.', '', ...parts, '## Set up', '', '#### Not a feature', '- **Controls:** `Nope`', ''].join('\n');

test('parseFeatures reads groups, features and the names on each line', () => {
  const features = parseFeatures(doc('### Map', '', entry('Stars', FULL), '### Tours', '', entry('Save a tour', ['- **Controls:** none', '- **Expect:** a saved tour'])));
  assert.deepEqual(features, [
    { group: 'Map', name: 'Stars', where: ['/'], controls: ['Star, <n> stars', 'Save'], shown: ['get_star'], database: ['toggle_like', 'likes'] },
    { group: 'Tours', name: 'Save a tour', where: [], controls: [], shown: [], database: [] },
  ]);
});

test('parseFeatures keeps a name listed under two features in both', () => {
  const two = ['- **Controls:** `Lit tonight`', '- **Expect:** it is on'];
  const features = parseFeatures(doc('### Map', '', entry('Filter', two), entry('Check in', two)));
  assert.deepEqual(features.map((f) => f.controls), [['Lit tonight'], ['Lit tonight']]);
});

test('parseFeatures stops at the next section', () => {
  const features = parseFeatures(doc('### Map', '', entry('Stars', FULL)));
  assert.deepEqual(features.map((f) => f.name), ['Stars']);
});

test('parseFeatures reads a section that ends the file', () => {
  const features = parseFeatures(['## Features', '### Map', '#### Stars', '- **Controls:** `Save`', '- **Expect:** saved'].join('\n'));
  assert.deepEqual(features.map((f) => f.controls), [['Save']]);
});

test('parseFeatures refuses a file with no Features section', () => {
  assert.throws(() => parseFeatures('# App\n\n## Featured\n\n### Map\n'), { message: 'no Features section' });
});

test('parseFeatures refuses a Features section with no feature', () => {
  assert.throws(() => parseFeatures('## Features\n\n### Map\n\n## Set up\n'), { message: 'no features under Features' });
});

test('parseFeatures refuses a feature outside a group', () => {
  assert.throws(() => parseFeatures(`## Features\n\n${entry('Stars', FULL)}`), { message: 'Stars: not under a group' });
});

test('parseFeatures refuses an entry with no Controls line', () => {
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', ['- **Expect:** ok']))), { message: 'Stars: no Controls line' });
});

test('parseFeatures refuses an entry with no Expect line', () => {
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', ['- **Controls:** `Save`']))), { message: 'Stars: no Expect line' });
});

test('parseFeatures names the last entry when it lacks a line', () => {
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', FULL), entry('Share', ['- **Controls:** `Share`']))), { message: 'Share: no Expect line' });
});

test('parseFeatures refuses fields out of order', () => {
  const lines = ['- **Expect:** ok', '- **Controls:** `Save`'];
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: 'Stars: Controls comes before Expect' });
});

test('parseFeatures refuses a field twice', () => {
  const lines = ['- **Controls:** `Save`', '- **Controls:** `Share`', '- **Expect:** ok'];
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: 'Stars: Controls is there twice' });
  const apart = ['- **Controls:** `Save`', '- **Expect:** ok', '- **Controls:** `Share`'];
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', apart))), { message: 'Stars: Controls is there twice' });
});

test('parseFeatures reads no names from text after an empty line', () => {
  const note = ['- **Controls:** `Save`', '- **Expect:** `Saved`', '- **Database:** `saves`', '', 'Run `pnpm test:node` after.'];
  const spaces = ['- **Controls:** `Save`', '- **Expect:** `Saved`', '   ', 'See `Other` too.'];
  const features = parseFeatures(doc('### Map', '', entry('Stars', note), entry('Tours', spaces)));
  assert.deepEqual(features.map((f) => [f.shown, f.database]), [[['Saved'], ['saves']], [['Saved'], []]]);
});

test('parseFeatures reads a field that follows an empty line', () => {
  const [feature] = parseFeatures(doc('### Map', '', entry('Stars', ['- **Controls:** `Save`', '', '- **Expect:** `Saved`', '  and `Kept`'])));
  assert.deepEqual([feature.controls, feature.shown], [['Save'], ['Saved', 'Kept']]);
});

test('parseFeatures refuses a field it does not know', () => {
  const lines = ['- **Controls:** `Save`', '- **Expects:** ok'];
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: 'Stars: unknown field Expects' });
});

test('parseFeatures refuses a control that is only a changing part', () => {
  for (const name of ['<handle>', '<display> <n>', ' <a>  <b> ']) {
    const lines = [`- **Controls:** \`Save\`, \`${name}\``, '- **Expect:** ok'];
    assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: `Stars: control ${name} has no fixed words` });
  }
});

test('parseFeatures takes a control whose only fixed part is a mark', () => {
  const lines = ['- **Controls:** `<result>, <detail>`, `<display> · ★ <n>`', '- **Expect:** ok'];
  assert.deepEqual(parseFeatures(doc('### Map', '', entry('Stars', lines)))[0].controls, ['<result>, <detail>', '<display> · ★ <n>']);
});

test('nameMatches lets a changing part stand for any text', () => {
  assert.equal(nameMatches('Star, 128 stars', 'Star, <n> stars'), true);
  assert.equal(nameMatches('Candy Cane Lane, 2.5 mi · ★ 0', '<display>, <distance> · ★ <n>'), true);
  assert.equal(nameMatches('More lights in St. Paul', 'More lights in <city>'), true);
  assert.equal(nameMatches('More lights in ', 'More lights in <city>'), false);
});

test('nameMatches treats any number as any other', () => {
  assert.equal(nameMatches('Star, 0 stars', 'Star, 5 stars'), true);
  assert.equal(nameMatches('Within 2.5 miles', 'Within 10 miles'), true);
  assert.equal(nameMatches('1,204 displays', '65 displays'), true);
  assert.equal(nameMatches('Within miles', 'Within 10 miles'), false);
  assert.equal(nameMatches('Within x miles', 'Within 10 miles'), false);
});

test('nameMatches ignores case and extra spaces', () => {
  assert.equal(nameMatches('within  5 MILES ', 'Within 5 miles'), true);
  assert.equal(nameMatches('Lit\ntonight', ' Lit tonight'), true);
});

test('nameMatches matches marks and symbols as written', () => {
  assert.equal(nameMatches('‹ Back to the map', '‹ Back to the map'), true);
  assert.equal(nameMatches('Christmas ▾', 'Christmas ▾'), true);
  assert.equal(nameMatches('+ Add lights', '+ Add lights'), true);
  assert.equal(nameMatches('Add lights', '+ Add lights'), false);
  assert.equal(nameMatches('Is this yours? (Claim it)', 'Is this yours? (Claim it)'), true);
  assert.equal(nameMatches('Is this yoursx (Claim it)', 'Is this yours? (Claim it)'), false);
});

test('nameMatches needs the whole name', () => {
  assert.equal(nameMatches('Starred', 'Star'), false);
  assert.equal(nameMatches('Save', 'Saved'), false);
  assert.equal(nameMatches('Unsave', 'Save'), false);
});

test('nameMatches reads a lone < as itself', () => {
  assert.equal(nameMatches('a < b', 'a <x> c'), false);
  assert.equal(nameMatches('a < b', 'a < b'), true);
  assert.equal(nameMatches('a anything b', 'a < b'), false);
});

test('parseFeatures reads nothing past a section that follows at once', () => {
  assert.throws(() => parseFeatures('## Features\n## Set up\n### Map\n#### Stars\n- **Controls:** `Save`\n- **Expect:** ok\n'), { message: 'no features under Features' });
});

test('parseFeatures trims group and feature names', () => {
  const features = parseFeatures('## Features\n### Map  \n#### Stars \n- **Controls:** `Save`\n- **Expect:** ok\n');
  assert.deepEqual([features[0].group, features[0].name], ['Map', 'Stars']);
});

test('parseFeatures checks an entry when the next feature starts', () => {
  const next = entry('Share', ['- **Controls:** `Share`', '- **Expect:** ok']);
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', ['- **Controls:** `Save`']), next)), { message: 'Stars: no Expect line' });
});

test('parseFeatures checks an entry when the next group starts', () => {
  const next = entry('Share', ['- **Controls:** `Share`', '- **Expect:** ok']);
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', ['- **Controls:** `Save`']), '### Tours', '', next)), { message: 'Stars: no Expect line' });
});

test('parseFeatures reads names on the lines that continue a field', () => {
  const lines = ['- **Where:** `/`,', '  or `/d/[slug]`', '- **Who:** `anyone`', '- **Controls:** `Save`,', '  `Share`', '- **Does:** saves', '  - **Controls:** `Ghost`', '- **Expect:** `Saved`', '  and `Kept`', '- **Database:** `saves`,', '  `toggle_save`', '- **Not in a browser:** `nothing`'];
  const [feature] = parseFeatures(doc('### Map', '', entry('Stars', lines)));
  assert.deepEqual(feature, { group: 'Map', name: 'Stars', where: ['/', '/d/[slug]'], controls: ['Save', 'Share'], shown: ['Ghost', 'Saved', 'Kept'], database: ['saves', 'toggle_save'] });
});

test('parseFeatures ignores names in the text between a group heading and its first feature', () => {
  const features = parseFeatures(doc('### Map', '', entry('Stars', FULL), '### Tours', '', 'About `tours`.', '', entry('Save a tour', ['- **Controls:** none', '- **Expect:** ok'])));
  assert.deepEqual(features.map((f) => f.database), [['toggle_like', 'likes'], []]);
});

test('nameMatches keeps the spaces between words', () => {
  assert.equal(nameMatches('Littonight', 'Lit tonight'), false);
});

test('nameMatches reads a decimal in the list as one number', () => {
  assert.equal(nameMatches('Within 7 miles', 'Within 2.55 miles'), true);
  assert.equal(nameMatches('Within 7 miles', 'Within 1,204 miles'), true);
});

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'feature-list.mjs');

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'feature-list-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const SOURCE = {
  'src/app/_layout.tsx': "export const screens = [{ name: 'index', title: 'Lit & Found' }];\n",
  'src/app/index.tsx': '<Button title="Plan a lights route" />\n',
  'src/app/+not-found.tsx': '<Text>gone</Text>\n',
  'src/app/d/[slug].tsx': "const d = await supabase.rpc('display_detail', { slug });\nconst m = await supabase\n  .rpc(\n    \"my_home\");\n",
  'src/app/notes.md': 'title="Not a screen"\n',
  'src/components/DisplayView.tsx': [
    "<Button title={d.saved ? 'Saved' : 'Save'} label={`Star, ${d.stars} stars`} busy={busy === 'save'} />",
    "<Button label={kind === 'photo' ? `Report photo ${i + 1}` : 'Report'} a11y={`Clear ${count} ${count === 1 ? 'filter' : `${count} filters`}`} />",
    "<TextInput placeholder=\"Your comment\" accessibilityLabel={label ?? (busy ? title : undefined)} />",
    "<Pressable accessibilityLabel={name('photo', d)} subtitle=\"Not a name\" data-title=\"Nor this\" />",
    "<Chip label={`${a}${b}`} title={'It\\'s dark'} />",
    "<Chip label={[x, 'Listed'][0]} title={{ a: 'In an object' }.a} />",
    "<Chip label={`Is ${stop(check, 'x')} lit?`} title=\"\" />",
    '',
  ].join('\n'),
  'src/components/DisplayView.test.tsx': '<Button title="Only in a test" />\nsupabase.rpc(\'test_only\');\nsupabase.from(\'test_table\');\n',
  'src/lib/social.ts': "export const REASONS = [{ key: 'spam', label: 'Spam' }, { key: 'x', title: `Ban ${who}` }];\nawait supabase.from('likes').select();\nawait supabase.storage.from(\"photos\").remove(paths);\n",
  'src/lib/notes.txt': "supabase.rpc('not_code');\n",
  'supabase/migrations/0001_init.sql': "select cron.schedule('refresh-scores', '* * * * *', 'select 1');\nselect cron.schedule( 'old-job', '* * * * *', 'select 1');\n",
  'supabase/migrations/0002_more.sql': "select cron.unschedule('old-job');\nselect cron.schedule( 'send-pushes', '* * * * *', 'select 1');\n",
  'supabase/migrations/readme.txt': "cron.schedule('not-sql'\n",
  'worker/index.mjs': "if (url.pathname === '/sitemap.xml') return sitemap();\nif (url.pathname === '/robots.txt') return robots();\n",
};

const LIST = `## Features

### Map

#### Plan a route
- **Where:** \`/\`, titled \`Lit & Found\`
- **Controls:** \`Plan a lights route\`
- **Expect:** a route

#### Display
- **Where:** \`/d/[slug]\`
- **Controls:** \`Save\`, \`Saved\`, \`Star, <n> stars\`, \`Report photo <n>\`, \`Report\`, \`Clear <n> filter\`, \`Clear <n> <n> filters\`, \`Your comment\`, \`It's dark\`, \`Listed\`, \`In an object\`, \`Is <display> lit?\`
- **Does:** reports as \`Spam\`; a moderator sees \`Ban <name>\`
- **Expect:** saved
- **Database:** \`display_detail\`, \`my_home\`, \`likes\`, \`photos\`, \`refresh-scores\`, \`send-pushes\`

#### Not found
- **Where:** \`+not-found\`, \`/sitemap.xml\`
- **Controls:** none
- **Expect:** a message
- **Database:** \`/robots.txt\`
`;

test('sourceItems finds every screen, call, job, path and control name with its file', () => {
  const found = sourceItems(repo(SOURCE)).map((i) => `${i.kind} ${i.name} ${i.file}`);
  assert.deepEqual(found, [
    'screen +not-found src/app/+not-found.tsx',
    'screen /d/[slug] src/app/d/[slug].tsx',
    'screen / src/app/index.tsx',
    'function display_detail src/app/d/[slug].tsx',
    'function my_home src/app/d/[slug].tsx',
    'table likes src/lib/social.ts',
    'table photos src/lib/social.ts',
    'job refresh-scores supabase/migrations/0001_init.sql',
    'job send-pushes supabase/migrations/0002_more.sql',
    'path /sitemap.xml worker/index.mjs',
    'path /robots.txt worker/index.mjs',
    'control Lit & Found src/app/_layout.tsx',
    'control Plan a lights route src/app/index.tsx',
    'control Saved src/components/DisplayView.tsx',
    'control Save src/components/DisplayView.tsx',
    'control Star, <x> stars src/components/DisplayView.tsx',
    'control Report photo <x> src/components/DisplayView.tsx',
    'control Report src/components/DisplayView.tsx',
    'control Clear <x> <x> src/components/DisplayView.tsx',
    'control Your comment src/components/DisplayView.tsx',
    "control It's dark src/components/DisplayView.tsx",
    'control Listed src/components/DisplayView.tsx',
    'control In an object src/components/DisplayView.tsx',
    'control Is <x> lit? src/components/DisplayView.tsx',
    'control Spam src/lib/social.ts',
    'control Ban <x> src/lib/social.ts',
  ]);
});

test('sourceItems reads a repo with no worker, migrations or source', () => {
  assert.deepEqual(sourceItems(repo({ 'README.md': 'x' })), []);
});

test('sourceItems names a folder\'s index screen by the folder, and leaves out files that are not screens', () => {
  const found = sourceItems(repo({
    'src/app/index.tsx': '', 'src/app/tour/index.tsx': '', 'src/app/tour/[id]/index.tsx': '', 'src/app/indexes.tsx': '', 'src/app/a/reindex.tsx': '',
    'src/app/+html.tsx': '', 'src/app/+native-intent.tsx': '', 'src/app/+not-found.tsx': '', 'src/app/tour/_layout.tsx': '', 'src/app/my+html.tsx': '', 'src/app/my_layout.tsx': '',
  }));
  assert.deepEqual(found.map((i) => `${i.name} ${i.file}`), [
    '+not-found src/app/+not-found.tsx',
    '/a/reindex src/app/a/reindex.tsx',
    '/ src/app/index.tsx',
    '/indexes src/app/indexes.tsx',
    '/my+html src/app/my+html.tsx',
    '/my_layout src/app/my_layout.tsx',
    '/tour/[id] src/app/tour/[id]/index.tsx',
    '/tour src/app/tour/index.tsx',
  ]);
});

test('sourceItems lists a path only when the worker answers it', () => {
  const found = sourceItems(repo({ 'worker/index.mjs': "'/robots.txt'" }));
  assert.deepEqual(found, [{ kind: 'path', name: '/robots.txt', file: 'worker/index.mjs' }]);
});

test('sourceItems reads any job name, however the call is spaced, split or named', () => {
  const sql = [
    "select cron.schedule('nightly job', '0 3 * * *', 'select 1');",
    "select cron.schedule('a.b','0 3 * * *',$$select 1$$);",
    "select cron.schedule( job_name := 'named-arg' , schedule := '0 3 * * *' , command := 'select 1');",
    "select cron.schedule(job_name:='tight',schedule:='@daily',command:='select 1');",
    "perform cron.schedule(\n  'with-comment', -- every minute\n  '* * * * *',\n  'select 1');",
    "select cron.schedule('var-sched', v_schedule, 'select 1');",
    "select cron.schedule('dollar-sched', $$* * * * *$$, 'select 1');",
    "select cron.schedule('7 nights', '0 3 * * *', 'select 1');",
    "select cron.schedule('run @daily', '0 3 * * *', 'select 1');",
    "select cron.schedule('30 seconds later', '0 3 * * *', 'select 1');",
    "select cron.schedule('after 30 seconds', '0 3 * * *', 'select 1');",
    "select cron.schedule('0 3 * * * *', '0 3 * * *', 'select 1');",
    "select cron.schedule('a 3 * * *', '0 3 * * *', 'select 1');",
    "select cron.schedule('gone job', '* * * * *', 'select 1');",
    "select cron.unschedule('gone job');",
    "select cron.schedule('named gone', '* * * * *', 'select 1');",
    "select cron.unschedule( job_name := 'named gone');",
    "select cron.schedule('tight gone', '* * * * *', 'select 1');",
    "select cron.unschedule(job_name:='tight gone');",
    "select cron.unschedule('back');",
    "select cron.schedule('back', '* * * * *', 'select 1');",
  ].join('\n');
  assert.deepEqual(sourceItems(repo({ 'supabase/migrations/0001_jobs.sql': sql })).map((i) => i.name), [
    'nightly job', 'a.b', 'named-arg', 'tight', 'with-comment', 'var-sched', 'dollar-sched', '7 nights', 'run @daily', '30 seconds later', 'after 30 seconds', '0 3 * * * *', 'a 3 * * *', 'back',
  ]);
});

test('sourceItems reads no job name from a call that starts with its schedule', () => {
  const sql = ['*/5 * * * *', '17 4 * * *', '0 3 * * 1-5', '0,30 9-17 * JAN MON', '* * * * *', '@daily', '30 seconds', '1 second'].map((schedule) => `select cron.schedule('${schedule}', 'select 1');`).join('\n');
  assert.deepEqual(sourceItems(repo({ 'supabase/migrations/0001_jobs.sql': sql })), []);
});

test('sourceItems reads a job name with digits, underscores or capitals, and drops one that is unscheduled', () => {
  const found = sourceItems(repo({
    'supabase/migrations/0001_jobs.sql': "select cron.schedule('refresh-top10', '0 * * * *', 'select 1');\nselect cron.schedule('send_pushes_v2', '* * * * *', 'select 1');\nselect cron.schedule('Old_job1', '* * * * *', 'select 1');\n",
    'supabase/migrations/0002_jobs.sql': "select cron.unschedule('Old_job1');\nselect cron.schedule('*/5 * * * *', 'select 1');\n",
  }));
  assert.deepEqual(found, [
    { kind: 'job', name: 'refresh-top10', file: 'supabase/migrations/0001_jobs.sql' },
    { kind: 'job', name: 'send_pushes_v2', file: 'supabase/migrations/0001_jobs.sql' },
  ]);
});

test('sourceItems lists a name once, from the first file that has it', () => {
  const found = sourceItems(repo({ 'src/components/A.tsx': '<Button title="Save" />\n<Button title="Save" />', 'src/components/B.tsx': '<Button title="Save" />', 'src/lib/a.ts': "rpc('x'); rpc('x'); from('x')" }));
  assert.deepEqual(found, [{ kind: 'function', name: 'x', file: 'src/lib/a.ts' }, { kind: 'table', name: 'x', file: 'src/lib/a.ts' }, { kind: 'control', name: 'Save', file: 'src/components/A.tsx' }]);
});

test('problems is empty for a complete list', () => {
  assert.deepEqual(problems(parseFeatures(LIST), sourceItems(repo(SOURCE))), []);
});

test('problems names each thing the list lacks, in order', () => {
  const short = LIST.replace('`/d/[slug]`', 'the display page').replace('`my_home`, ', '').replace('`likes`, ', '').replace(', `send-pushes`', '').replace(', `/sitemap.xml`', '').replace('`Your comment`, ', '').replace('`Star, <n> stars`, ', '').replace('`Spam`', 'spam').replace('`Lit & Found`', 'the app');
  assert.deepEqual(problems(parseFeatures(short), sourceItems(repo(SOURCE))), [
    'control "Lit & Found" (src/app/_layout.tsx): not in any feature',
    'control "Spam" (src/lib/social.ts): not in any feature',
    'control "Star, <x> stars" (src/components/DisplayView.tsx): not in any feature',
    'control "Your comment" (src/components/DisplayView.tsx): not in any feature',
    'function my_home (src/app/d/[slug].tsx): not on a Database line',
    'job send-pushes (supabase/migrations/0002_more.sql): not on a Database line',
    'path /sitemap.xml (worker/index.mjs): not on a Where or Database line',
    'screen /d/[slug] (src/app/d/[slug].tsx): not on a Where line',
    'table likes (src/lib/social.ts): not on a Database line',
  ]);
});

test('problems wants each name on its own kind of line', () => {
  const moved = LIST.replace('`display_detail`, ', '').replace('`Plan a lights route`', '`Plan a lights route`, `display_detail`, `/d/[slug]`').replace('- **Where:** `/d/[slug]`', '- **Where:** the display page').replace('`Report`, ', '').replace('- **Database:** `/robots.txt`', '- **Database:** `/robots.txt`, `Report`, `+not-found`').replace('`+not-found`, ', '');
  assert.deepEqual(problems(parseFeatures(moved), sourceItems(repo(SOURCE))), [
    'Not found lists +not-found on its Database line, which the code does not have',
    'Not found lists Report on its Database line, which the code does not have',
    'control "Report" (src/components/DisplayView.tsx): not in any feature',
    'function display_detail (src/app/d/[slug].tsx): not on a Database line',
    'screen +not-found (src/app/+not-found.tsx): not on a Where line',
    'screen /d/[slug] (src/app/d/[slug].tsx): not on a Where line',
  ]);
});

test('problems names a listed call the code no longer has', () => {
  const stale = LIST.replace('`display_detail`,', '`display_detail`, `old_function`,');
  assert.deepEqual(problems(parseFeatures(stale), sourceItems(repo(SOURCE))), ['Display lists old_function on its Database line, which the code does not have']);
});

test('problems matches a built name against the list both ways', () => {
  const items = [{ kind: 'control', name: 'Star <x>', file: 'a.tsx' }, { kind: 'control', name: 'Photo <x> of <x>', file: 'a.tsx' }, { kind: 'control', name: 'Within 5 miles', file: 'a.tsx' }, { kind: 'control', name: 'Unlisted <x>', file: 'a.tsx' }];
  const features = [{ name: 'A', where: ['Within <n> miles'], controls: ['Star the favorite'], shown: ['Photo <n> of <count>'], database: [] }];
  assert.deepEqual(problems(features, items), ['control "Unlisted <x>" (a.tsx): not in any feature']);
});

test('the command prints what is missing and exits 1, or nothing and exits 0', () => {
  const root = repo({ ...SOURCE, 'README.md': LIST.replace('`my_home`, ', '') });
  const bad = spawnSync('node', [SCRIPT], { cwd: root, encoding: 'utf8' });
  assert.deepEqual([bad.status, bad.stdout, bad.stderr], [1, '', 'function my_home (src/app/d/[slug].tsx): not on a Database line\n']);
  writeFileSync(join(root, 'README.md'), LIST);
  const good = spawnSync('node', [SCRIPT], { cwd: root, encoding: 'utf8' });
  assert.deepEqual([good.status, good.stdout, good.stderr], [0, '', '']);
});

test('the command says when the README has no Features section', () => {
  const run = spawnSync('node', [SCRIPT], { cwd: repo({ 'README.md': '# App\n' }), encoding: 'utf8' });
  assert.deepEqual([run.status, run.stdout, run.stderr], [1, '', 'no Features section\n']);
});

test('importing the module runs no command', () => {
  const run = spawnSync('node', ['--input-type=module', '-e', `await import(${JSON.stringify(SCRIPT)})`], { cwd: repo({ 'README.md': '# App\n' }), encoding: 'utf8' });
  assert.deepEqual([run.status, run.stderr], [0, '']);
});

test('sourceItems finds a database function whose name is passed along before the call', () => {
  const found = sourceItems(repo({
    'src/app/admin.tsx': "const act = (fn) => supabase.rpc(fn);\nact('admin_ban');\nact(\"admin_hide\");\nconst kind = 'not_a_function';\nrpc<Row>('search_displays');\n",
    'src/app/admin.test.tsx': "act('admin_secret');\n",
    'supabase/migrations/0001_init.sql': "create function public.admin_ban(p uuid) returns void;\ncreate or replace function admin_hide() returns void;\nCREATE OR REPLACE FUNCTION public.search_displays() returns void;\ncreate function public.admin_secret() returns void;\ncreate function public.unused() returns void;\n",
  }));
  assert.deepEqual(found.filter((i) => i.kind === 'function'), [
    { kind: 'function', name: 'admin_ban', file: 'src/app/admin.tsx' },
    { kind: 'function', name: 'admin_hide', file: 'src/app/admin.tsx' },
    { kind: 'function', name: 'search_displays', file: 'src/app/admin.tsx' },
  ]);
});

const controls = (code) => sourceItems(repo({ 'src/components/A.tsx': code })).map((i) => i.name);

test('sourceItems stops reading a name where its brackets close', () => {
  assert.deepEqual(controls('<Chip label={[x, \'Listed\'][0]} testID="Not a control" />\n<Chip title={{ a: \'In an object\' }.a} testID="Nor this" />\n'), ['Listed', 'In an object']);
  assert.deepEqual(controls("<Chip title={{ a: 'In an object' }.a ?? 'After the object'} />"), ['In an object', 'After the object']);
});

test('sourceItems reads a name the file cuts short', () => {
  assert.deepEqual(controls('<Button title="Unfinished'), ['Unfinished']);
  assert.deepEqual(controls("<Button label={on ? 'Open' : 'Shut"), ['Open', 'Shut']);
  assert.deepEqual(controls('<Button label={`Star ${n'), ['Star <x>']);
});

test('sourceItems reads ${ in a plain string as text', () => {
  assert.deepEqual(controls('<Button title="Pay ${now}" label={\'Owe ${later}\'} />'), ['Pay ${now}', 'Owe ${later}']);
});

test('sourceItems reads both kinds of quote in an expression', () => {
  assert.deepEqual(controls('<Button label={on ? "Double" : \'Single\'} />'), ['Double', 'Single']);
});

test('sourceItems leaves out a string the code compares with', () => {
  const code = [
    "<Button label={'left' === side ? 'Left side' : 'Right side'} />",
    "<Button label={'tight'===side ? 'Tight side' : null} />",
    "<Button label={side==='after' ? 'After side' : null} />",
    "<Button label={side !== 'not' ? 'Not side' : null} />",
    "<Button label={'first' !== side ? 'First side' : null} />",
    "<Button label={pick = 'Assigned'} />",
  ].join('\n');
  assert.deepEqual(controls(code), ['Left side', 'Right side', 'Tight side', 'After side', 'Not side', 'First side', 'Assigned']);
});

test('sourceItems leaves out a string handed to a function or used as a key', () => {
  const code = [
    "<Button label={NAMES['key'] ?? 'Fallback'} />",
    "<Button label={name('arg') || pick()('again') || list[0]['deep'] || 'Last'} />",
    "<Button label={x ?? (busy ? 'Busy name' : 'Idle name')} />",
    "<Button label={(busy ? 'Grouped' : null)} />",
  ].join('\n');
  assert.deepEqual(controls(code), ['Fallback', 'Last', 'Busy name', 'Idle name', 'Grouped']);
});

test('sourceItems reads a name in a table with no space after the colon', () => {
  assert.deepEqual(controls("const A = [{ label:'Tight' }, { title:\n  \"Loose\" }, { sublabel: 'No' }, { label: count }];"), ['Tight', 'Loose']);
});

test('sourceItems lists the names of a file in the order they are written', () => {
  assert.deepEqual(controls("const A = { label: 'First' };\n<Button title=\"Second\" label=\"Third\" />\nconst B = { title: 'Fourth' };\n<Button a11y=\"Fifth\" />"), ['First', 'Second', 'Third', 'Fourth', 'Fifth']);
});

test('sourceItems reads only code under src and migrations under supabase/migrations', () => {
  const found = sourceItems(repo({
    'e2e/thing.tsx': '<Button title="Outside src" />\nrpc(\'outside\');',
    'src/lib/old.tsx.bak': '<Button title="A backup" />',
    'src/lib/old.tsx/notes.md': '<Button title="In a folder named like code" />',
    'src/app/helpers.ts': 'export const x = 1;',
    'src/app/deep/_layout.tsx': 'export const y = 1;',
    'src/app/my_layout.tsx': 'export const z = 1;',
    'supabase/tests/jobs.sql': "select cron.schedule('test-job', '', '');",
    'supabase/migrations/0003.sql.bak': "select cron.schedule('backup-job', '', '');",
    'supabase/migrations/0004.sql': "select cron.schedule(\n  'real-job', '', '');",
  }));
  assert.deepEqual(found, [{ kind: 'screen', name: '/my_layout', file: 'src/app/my_layout.tsx' }, { kind: 'job', name: 'real-job', file: 'supabase/migrations/0004.sql' }]);
});

test('sourceItems reads a function definition and a table call spread over lines', () => {
  const found = sourceItems(repo({
    'src/lib/a.ts': "act('one'); act('two'); act('three');\nawait supabase\n  .from(\n    'likes')",
    'supabase/migrations/0001.sql': 'create\n  or\n  replace\n  function\n  one() returns void;\ncreate  function  public.two() returns void;\nrecreate function three() returns void;\n',
  }));
  assert.deepEqual(found.map((i) => `${i.kind} ${i.name}`), ['function one', 'function two', 'table likes']);
});

test('problems compares screens and calls letter for letter', () => {
  const items = [{ kind: 'function', name: 'tour_1', file: 'a.ts' }, { kind: 'screen', name: '/d/[slug]', file: 'b.tsx' }];
  const features = [{ name: 'A', where: ['/D/[slug]'], controls: [], shown: [], database: ['tour_2'] }];
  assert.deepEqual(problems(features, items), ['A lists tour_2 on its Database line, which the code does not have', 'function tour_1 (a.ts): not on a Database line', 'screen /d/[slug] (b.tsx): not on a Where line']);
});

test('the command prints one problem to a line', () => {
  const run = spawnSync('node', [SCRIPT], { cwd: repo({ ...SOURCE, 'README.md': LIST.replace('`my_home`, ', '').replace('`likes`, ', '') }), encoding: 'utf8' });
  assert.equal(run.stderr, 'function my_home (src/app/d/[slug].tsx): not on a Database line\ntable likes (src/lib/social.ts): not on a Database line\n');
});

test('sourceItems reads the words inside a pressable', () => {
  const code = [
    '<Pressable accessibilityRole="button" onPress={() => save(a > b)} style={{ minHeight: 44 }}>',
    '  <Icon name="pin" />',
    '  <Text style={s.btnGhostText}>Use the map center</Text>',
    '  <Text numberOfLines={1}>Only you see it</Text>',
    '</Pressable>',
    '<Text>Loose words</Text>',
    '<Pressable onPress={go} />',
    '<Text>More loose words</Text>',
    '<PressableRow><Text>Not a pressable</Text></PressableRow>',
    '<Pressable><Text>Look within {wider} miles</Text><TextInput>Typed</TextInput></Pressable>',
  ].join('\n');
  assert.deepEqual(controls(code), ['Use the map center', 'Only you see it', 'Look within <x> miles']);
});

test('sourceItems reads each choice when a pressable picks its words', () => {
  const code = "<Pressable><Text>{planning ? '‹ Back to the route' : '‹ Back to the map'}</Text><Text>{row.title}</Text><Text>{a}{'Second part'}</Text></Pressable>";
  assert.deepEqual(controls(code), ['‹ Back to the route', '‹ Back to the map']);
});

test('sourceItems reads the words of a link', () => {
  const code = [
    '<Link href="/about" style={[s.dim, { padding: 8 }]}>Rules</Link>',
    "<Link href={'/hunt' as Href} style={s.btn}>Kids&apos; light   hunt</Link>",
    '<Link href="/add">',
    '  + Add lights &amp; photos',
    '</Link>',
    '<Link href="/me" asChild><Pressable accessibilityLabel="Profile"><Icon /></Pressable></Link>',
    '<Link href="/x" />',
    '<Linked>Not a link</Linked>',
    '<Link href={to}>More lights in {city}</Link>',
    '<Link href={to}>{name}</Link>',
  ].join('\n');
  assert.deepEqual(controls(code), ['Rules', "Kids' light hunt", '+ Add lights & photos', 'Profile', 'More lights in <x>']);
});

test('sourceItems reads a pressable or link the file cuts short', () => {
  assert.deepEqual(controls('<Pressable><Text>Cut'), ['Cut']);
  assert.deepEqual(controls('<Link href="/a">Cut link'), ['Cut link']);
  assert.deepEqual(controls('<Link href="/a"'), []);
  assert.deepEqual(controls('<Pressable><Text>One</Text></Pressable><Pressable><Text>Two</Text>'), ['One', 'Two']);
});

test('sourceItems reads the words around an element inside a label', () => {
  assert.deepEqual(controls('<Pressable><Text><Icon name="star" /> Star this place</Text></Pressable>'), ['Star this place']);
  assert.deepEqual(controls('<Link href="/a"><Icon name={a > b ? "pin" : "dot"} />See the map</Link>'), ['See the map']);
  assert.deepEqual(controls('<Link href="/a">Lights <Icon /></Link>'), ['Lights']);
  assert.deepEqual(controls('<Link href="/a">Go<Icon render={() => <B>x</B>} />now</Link>'), ['Gonow']);
  assert.deepEqual(controls('<Link href="/a"><Text style={s.b}>Rules</Text> page</Link>'), ['Rules page']);
});

test('sourceItems reads no name from a link or label that wraps other elements', () => {
  assert.deepEqual(controls('<Link href="/a"><View><Text>Title</Text><Text>Sub line</Text></View></Link>'), []);
  assert.deepEqual(controls('<Link href="/a">Open <B>the</B> map</Link>'), []);
  assert.deepEqual(controls('<Pressable><Text>Open <Badge>3</Badge></Text></Pressable>'), []);
  assert.deepEqual(controls('<Link href="/a">Open <TextInput>typed</TextInput></Link>'), []);
  assert.deepEqual(controls('<Link href="/a">Open <Text.Small>fine</Text.Small></Link>'), []);
  assert.deepEqual(controls('<Link href="/a">Open <B>the</B> <Text>map</Text></Link>'), []);
});

test('sourceItems does not take a type argument or a dotted tag for a link, pressable or text', () => {
  assert.deepEqual(controls('type P = Ref<Link>;\nconst a = 1;\n<Link href="/a">Real</Link>\n<Link href="/b">Second</Link>'), ['Real', 'Second']);
  assert.deepEqual(controls('<Pressable>{() => { const r = useRef<Text>(null); return <Text>Go</Text>; }}</Pressable>'), ['Go']);
  assert.deepEqual(controls('const p = useRef<Pressable>(null);\n<Pressable><Text>Tap</Text></Pressable>'), ['Tap']);
  assert.deepEqual(controls('<Link.Trigger>Trig</Link.Trigger><Link href="/a">After</Link>'), ['After']);
});

test('sourceItems reads a label that holds the same kind of tag as one name', () => {
  assert.deepEqual(controls('<Pressable><Text>Open <Text style={b}>{name}</Text> now</Text></Pressable>'), ['Open <x> now']);
  assert.deepEqual(controls('<Pressable><Text>Before<Text /> after</Text><Text>Next</Text></Pressable>'), ['Before after', 'Next']);
  assert.deepEqual(controls('<Pressable><Text>Open <Text>deep'), ['Open deep']);
});

test('sourceItems reads every label of a pressable that holds another pressable', () => {
  const code = '<Pressable><Text>Outer</Text><Pressable><Text>Inner</Text></Pressable><Text>Last</Text></Pressable><Pressable><Text>After</Text></Pressable>';
  assert.deepEqual(controls(code), ['Outer', 'Inner', 'Last', 'After']);
});

test('sourceItems skips a closing tag that nothing opened', () => {
  assert.deepEqual(controls('</Link><Link href="/a">Words</Link>'), ['Words']);
});

test('sourceItems reads a link the file cuts short from where the link starts', () => {
  assert.deepEqual(controls('Loose words <Link href="/a">Cut link'), ['Cut link']);
});

test('sourceItems reads each choice of a label written on its own line', () => {
  assert.deepEqual(controls("<Link href=\"/a\">\n  {busy ? 'Saving' : 'Save'}\n</Link>"), ['Saving', 'Save']);
});

test('sourceItems keeps the words of a pressable in their place among other names', () => {
  const code = '<Button title="First" />\n<Pressable><Text>Second</Text></Pressable>\n<Link href="/a">Third</Link>\n<Button title="Fourth" />';
  assert.deepEqual(controls(code), ['First', 'Second', 'Third', 'Fourth']);
  assert.deepEqual(controls('<Pressable accessibilityLabel="A name"><Text>B name</Text></Pressable>'), ['A name', 'B name']);
});

test('sourceItems finds where a tag ends past the arrows, quotes and braces in it', () => {
  assert.deepEqual(controls('<Link href="/a" onPress={() => go()}>Go there</Link>'), ['Go there']);
  assert.deepEqual(controls('<Link href={"/a"}>Quoted</Link><Link href="/b">Next</Link>'), ['Quoted', 'Next']);
  assert.deepEqual(controls('<Link href="/a" testID="a>b">Words</Link>'), ['Words']);
});

test('sourceItems reads words that start with a changing part or end with a stray brace', () => {
  assert.deepEqual(controls('<Pressable><Text>{count} photos</Text></Pressable>'), ['<x> photos']);
  assert.deepEqual(controls('<Link href="/a">Fee due}</Link>'), ['Fee due}']);
});

test('sourceItems reads changing parts that touch as one', () => {
  assert.deepEqual(controls("<Button label={`Stop ${n}: ${name}${detail ? `, ${detail}` : ''}. Open`} />\n<Pressable><Text>{a}{b} photos</Text></Pressable>"), ['Stop <x>: <x>. Open', '<x> photos']);
});

test('the README lists every screen, database call, scheduled job, Worker path and control name in the app', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  assert.deepEqual(problems(readmeFeatures(root), sourceItems(root)), []);
});

const SNAPSHOT = String.raw`- region "Map"
- combobox "Search the map"
- generic "Filters":
  - 'button "Season: Christmas" [expanded]':
    - generic: Christmas ▾
  - button "Lit tonight" [pressed]
  - button "Lit tonight"
- link "Rules":
  - /url: /about
- 'link "Kids'' light hunt"':
- button "Say \"hi\" \\ there"
- button
- text: button "Not a control"
- heading "button \"Nope\"" [level=1]
- textbox "Your comment": typed button "x"
- checkbox "A" [checked]
- radio "B's"
- option "C, detail"
- switch "D"
- searchbox "E"
- img "Photo of x"
- status: link "no"
- buttons "F"
- xbutton "G"
`;

test('drawnNames reads the name of every control in a page snapshot, once each', () => {
  assert.deepEqual(drawnNames(SNAPSHOT), ['Search the map', 'Season: Christmas', 'Lit tonight', 'Rules', "Kids' light hunt", 'Say "hi" \\ there', 'Your comment', 'A', "B's", 'C, detail', 'D', 'E']);
});

test('drawnNames reads menu items, tabs, sliders and number boxes too, and no role that only starts like one', () => {
  const snapshot = ['- menuitem "Share"', '- menuitemcheckbox "Mute"', '- menuitemradio "Newest"', '- tab "Photos" [selected]', '- slider "Distance"', '- spinbutton "Stops"', '- table "Scores"', '- tablist "Views"', '- tabpanel "Photos panel"', '- menu "More"'].join('\n');
  assert.deepEqual(drawnNames(snapshot), ['Share', 'Mute', 'Newest', 'Photos', 'Distance', 'Stops']);
});

test('drawnNames reads an empty snapshot', () => {
  assert.deepEqual(drawnNames(''), []);
});

test('unlisted keeps the drawn names no Controls line has', () => {
  const features = [
    { name: 'A', where: ['Rules'], controls: ['Lit tonight'], shown: ['Save'], database: ['Share'] },
    { name: 'B', where: [], controls: ['Star, <n> stars'], shown: [], database: [] },
  ];
  assert.deepEqual(unlisted(['lit tonight', 'Star, 3 stars', 'Save', 'Rules', 'Share', 'Candy Cane', 'Candy'], features, ['Candy Cane']), ['Save', 'Rules', 'Share', 'Candy']);
  assert.deepEqual(unlisted(['Candy Cane'], features), ['Candy Cane']);
  assert.deepEqual(unlisted([], features), []);
  assert.deepEqual(unlisted(['Stryker was here'], features), ['Stryker was here']);
});

test('readmeFeatures reads the Features section of the README in a folder', () => {
  assert.deepEqual(readmeFeatures(repo({ 'README.md': LIST })).map((f) => f.name), ['Plan a route', 'Display', 'Not found']);
  assert.throws(() => readmeFeatures(repo({ 'README.md': '# App\n' })), { message: 'no Features section' });
});
