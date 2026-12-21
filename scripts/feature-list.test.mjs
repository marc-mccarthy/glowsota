import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nameMatches, parseFeatures } from './feature-list.mjs';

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
    { group: 'Map', name: 'Stars', where: ['/'], controls: ['Star, <n> stars', 'Save'], database: ['toggle_like', 'likes'] },
    { group: 'Tours', name: 'Save a tour', where: [], controls: [], database: [] },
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
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: 'Stars: Controls comes before Controls' });
});

test('parseFeatures refuses a field it does not know', () => {
  const lines = ['- **Controls:** `Save`', '- **Expects:** ok'];
  assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: 'Stars: unknown field Expects' });
});

test('parseFeatures refuses a control that is only a changing part', () => {
  for (const name of ['<handle>', '<display> <n>', ' <a>, <b> ']) {
    const lines = [`- **Controls:** \`Save\`, \`${name}\``, '- **Expect:** ok'];
    assert.throws(() => parseFeatures(doc('### Map', '', entry('Stars', lines))), { message: `Stars: control ${name} has no fixed words` });
  }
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
  const lines = ['- **Where:** `/`,', '  or `/d/[slug]`', '- **Controls:** `Save`,', '  `Share`', '- **Does:** saves', '  - **Controls:** `Ghost`', '- **Expect:** ok', '- **Database:** `saves`,', '  `toggle_save`'];
  const [feature] = parseFeatures(doc('### Map', '', entry('Stars', lines)));
  assert.deepEqual(feature, { group: 'Map', name: 'Stars', where: ['/', '/d/[slug]'], controls: ['Save', 'Share'], database: ['saves', 'toggle_save'] });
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
