import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

const FIELDS = ['Where', 'Who', 'Controls', 'Does', 'Expect', 'Database', 'Not in a browser'];
const KEPT = { Where: 'where', Controls: 'controls', Does: 'shown', Expect: 'shown', Database: 'database' };
const NUMBER = '\\d+(?:[.,]\\d+)*';
const PART = /<[a-z][^<>]*>/gi;

const names = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

function featureLines(markdown) {
  const lines = markdown.split('\n');
  const start = lines.indexOf('## Features');
  if (start < 0) throw new Error('no Features section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return end < 0 ? rest : rest.slice(0, end);
}

function finish(feature, seen) {
  for (const field of ['Controls', 'Expect']) {
    if (!seen.includes(field)) throw new Error(`${feature.name}: no ${field} line`);
  }
  for (const control of feature.controls) {
    if (!/\S/.test(control.replace(PART, ''))) throw new Error(`${feature.name}: control ${control} has no fixed words`);
  }
}

export function parseFeatures(markdown) {
  const features = [];
  let group = null;
  let feature = null;
  let seen;
  let kept = null;
  const close = () => feature && finish(feature, seen);
  for (const line of featureLines(markdown)) {
    const field = /^- \*\*([^*]+):\*\*(.*)/.exec(line);
    if (line.startsWith('### ')) {
      close();
      feature = null;
      group = line.slice(4).trim();
    } else if (line.startsWith('#### ')) {
      close();
      const name = line.slice(5).trim();
      if (group === null) throw new Error(`${name}: not under a group`);
      feature = { group, name, where: [], controls: [], shown: [], database: [] };
      features.push(feature);
      seen = [];
      kept = null;
    } else if (feature && field) {
      const [, label, text] = field;
      if (!FIELDS.includes(label)) throw new Error(`${feature.name}: unknown field ${label}`);
      const last = seen.at(-1);
      if (last && FIELDS.indexOf(label) <= FIELDS.indexOf(last)) throw new Error(`${feature.name}: ${label} ${seen.includes(label) ? 'is there twice' : `comes before ${last}`}`);
      seen.push(label);
      kept = KEPT[label] ?? null;
      if (kept) feature[kept].push(...names(text));
    } else if (!line.trim()) {
      kept = null;
    } else if (feature && kept) {
      feature[kept].push(...names(line));
    }
  }
  close();
  if (!features.length) throw new Error('no features under Features');
  return features;
}

const plain = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function nameMatches(drawn, entry) {
  const pattern = plain(entry).replace(/(<[a-z][^<>]*>)|(\d+(?:[.,]\d+)*)|([^<\d]+|<)/g, (_, part, number, text) => (part ? '.+' : number ? NUMBER : escaped(text)));
  return new RegExp(`^${pattern}$`).test(plain(drawn));
}

const CLOSERS = { '{': '}', '(': ')', '[': ']' };

function literalAt(code, start) {
  const quote = code[start];
  let text = '';
  let i = start + 1;
  while (i < code.length && code[i] !== quote) {
    if (code[i] === '\\') {
      text += code[i + 1];
      i += 2;
    } else if (quote === '`' && code.startsWith('${', i)) {
      text += '<x>';
      i = scan(code, i + 2, '}').end + 1;
    } else {
      text += code[i];
      i += 1;
    }
  }
  return { text, end: i };
}

function scan(code, start, closer) {
  const found = [];
  let i = start;
  while (i < code.length && code[i] !== closer) {
    const ch = code[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const literal = literalAt(code, i);
      const compared = /[=!]==\s*$/.test(code.slice(start, i)) || /^\s*[=!]==/.test(code.slice(literal.end + 1));
      if (!compared) found.push(literal.text);
      i = literal.end + 1;
    } else if (CLOSERS[ch]) {
      const inner = scan(code, i + 1, CLOSERS[ch]);
      const lookup = /[\w\])]$/.test(code.slice(start, i));
      if (!lookup) found.push(...inner.found);
      i = inner.end + 1;
    } else {
      i += 1;
    }
  }
  return { found, end: i };
}

function tagEnd(code, start) {
  let i = start;
  while (i < code.length && code[i] !== '>') {
    if (code[i] === '{') i = scan(code, i + 1, '}').end + 1;
    else if (code[i] === '"') i = literalAt(code, i).end + 1;
    else i += 1;
  }
  return i;
}

function blocks(code, tag) {
  const found = [];
  let open = null;
  let depth = 0;
  for (const m of code.matchAll(new RegExp(`(?<!\\w)<${tag}(?![\\w.])|</${tag}>`, 'g'))) {
    if (m[0] === `</${tag}>`) {
      if (depth) depth -= 1;
      if (open && !depth) {
        found.push({ ...open, content: code.slice(open.from, m.index) });
        open = null;
      }
    } else {
      const end = tagEnd(code, m.index);
      if (code[end - 1] === '/') continue;
      if (!depth) open = { at: m.index, from: end + 1 };
      depth += 1;
    }
  }
  if (open) found.push({ ...open, content: code.slice(open.from) });
  return found;
}

// Text inside a label is part of its words; any other element that holds content makes the label unreadable here.
const INLINE = /^<\/?Text(?![\w.])/;

function childNames(content) {
  const text = content.trim();
  const whole = scan(text, 1, '}');
  if (text.startsWith('{') && whole.end === text.length - 1) return whole.found;
  let words = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '<') {
      const end = tagEnd(text, i);
      if (text[end - 1] !== '/' && !INLINE.test(text.slice(i))) return [];
      i = end;
    } else if (text[i] === '{') {
      words += '<x>';
      i = scan(text, i + 1, '}').end;
    } else {
      words += text[i];
    }
  }
  return [words.replaceAll('&apos;', "'").replaceAll('&amp;', '&').replace(/\s+/g, ' ').trim()];
}

function controlNames(code) {
  const found = [];
  for (const link of blocks(code, 'Link')) found.push(...childNames(link.content).map((name) => ({ at: link.at, name })));
  for (const pressable of blocks(code, 'Pressable')) {
    for (const text of blocks(pressable.content, 'Text')) found.push(...childNames(text.content).map((name) => ({ at: pressable.from + text.at, name })));
  }
  for (const m of code.matchAll(/(?<![\w-])(?:title|label|accessibilityLabel|placeholder|a11y)=(["{])/g)) {
    const at = m.index + m[0].length - 1;
    found.push(...(m[1] === '"' ? [literalAt(code, at).text] : scan(code, at + 1, '}').found).map((name) => ({ at, name })));
  }
  for (const m of code.matchAll(/\b(?:label|title):\s*(?=['"`])/g)) {
    const at = m.index + m[0].length;
    found.push({ at, name: literalAt(code, at).text });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.name.replace(/(?:<x>)+/g, '<x>')).filter((name) => /\p{L}/u.test(name.replaceAll('<x>', '')));
}

function files(root, dir, pattern) {
  if (!existsSync(join(root, dir))) return [];
  return readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

const NOT_SCREENS = ['_layout', '+html', '+native-intent'];

function route(file) {
  const path = file.slice('src/app/'.length, -'.tsx'.length);
  return path.startsWith('+') ? path : `/${path}`.replace(/\/index$/, '') || '/';
}

// A job has a name only when a schedule and a command follow it; with two arguments the first is the schedule.
const JOB = /\bcron\.(?:unschedule\(\s*(?:job_name\s*:=\s*)?'([^']+)'|schedule\(\s*(?:job_name\s*:=\s*)?'([^']+)'\s*,\s*(?:schedule\s*:=\s*)?'[^']*'\s*,)/g;

export function sourceItems(root) {
  const items = [];
  const add = (kind, name, file) => items.some((i) => i.kind === kind && i.name === name) || items.push({ kind, name, file });
  const read = (file) => readFileSync(join(root, file), 'utf8');
  const all = (file, pattern) => [...read(file).matchAll(pattern)].map((m) => m[1]);
  const code = files(root, 'src', /(?<!\.test)\.tsx?$/);
  for (const file of code) {
    if (file.startsWith('src/app/') && file.endsWith('.tsx') && !NOT_SCREENS.includes(basename(file, '.tsx'))) add('screen', route(file), file);
  }
  const migrations = files(root, 'supabase/migrations', /\.sql$/);
  const defined = new Set(migrations.flatMap((file) => all(file, /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_0-9]+)/gi)));
  for (const file of code) {
    for (const name of [...all(file, /\brpc\(\s*['"]([a-z_0-9]+)['"]/g), ...all(file, /['"]([a-z_0-9]+)['"]/g).filter((word) => defined.has(word))]) add('function', name, file);
  }
  for (const file of code) for (const name of all(file, /\bfrom\(\s*['"]([a-z_0-9]+)['"]/g)) add('table', name, file);
  const jobs = new Map();
  for (const file of migrations) {
    for (const [, gone, name] of read(file).matchAll(JOB)) {
      if (gone) jobs.delete(gone);
      else jobs.set(name, file);
    }
  }
  for (const [name, file] of jobs) add('job', name, file);
  const worker = 'worker/index.mjs';
  for (const path of ['/sitemap.xml', '/robots.txt']) {
    if (existsSync(join(root, worker)) && read(worker).includes(`'${path}'`)) add('path', path, worker);
  }
  for (const file of code) for (const name of controlNames(read(file))) add('control', name, file);
  return items;
}

const filled = (name) => name.replace(PART, 'x');

const LINES = { screen: ['where'], function: ['database'], table: ['database'], job: ['database'], path: ['where', 'database'], control: ['where', 'controls', 'shown'] };
const WANT = { screen: 'not on a Where line', function: 'not on a Database line', table: 'not on a Database line', job: 'not on a Database line', path: 'not on a Where or Database line', control: 'not in any feature' };

export function problems(features, items) {
  const found = [];
  for (const item of items) {
    const listed = features.flatMap((feature) => LINES[item.kind].flatMap((line) => feature[line]));
    const same = (entry) => (item.kind === 'control' ? nameMatches(filled(item.name), entry) || nameMatches(filled(entry), item.name) : entry === item.name);
    const shown = item.kind === 'control' ? `"${item.name}"` : item.name;
    if (!listed.some(same)) found.push(`${item.kind} ${shown} (${item.file}): ${WANT[item.kind]}`);
  }
  const calls = items.filter((item) => LINES[item.kind].includes('database')).map((item) => item.name);
  for (const feature of features) {
    for (const name of feature.database) {
      if (!calls.includes(name)) found.push(`${feature.name} lists ${name} on its Database line, which the code does not have`);
    }
  }
  return found.sort();
}

const ROLES = 'button|link|textbox|searchbox|combobox|switch|checkbox|radio|option|menuitem|menuitemcheckbox|menuitemradio|tab|slider|spinbutton';

export function drawnNames(snapshot) {
  const found = new Set();
  for (const [, quoted, name] of snapshot.matchAll(new RegExp(`^\\s*- (')?(?:${ROLES}) "((?:[^"\\\\]|\\\\.)*)"`, 'gm'))) {
    const read = JSON.parse(`"${name}"`);
    found.add(quoted ? read.replaceAll("''", "'") : read);
  }
  return [...found];
}

export function unlisted(names, features, data = []) {
  const listed = features.flatMap((feature) => feature.controls);
  return names.filter((name) => !data.includes(name) && !listed.some((entry) => nameMatches(name, entry)));
}

export function readmeFeatures(root = process.cwd()) {
  return parseFeatures(readFileSync(join(root, 'README.md'), 'utf8'));
}

// Not import.meta.main: Playwright loads this file as CommonJS, where import.meta is a syntax error.
if (basename(process.argv[1] ?? '') === 'feature-list.mjs') {
  let found;
  try {
    found = problems(readmeFeatures(), sourceItems(process.cwd()));
  } catch (error) {
    found = [error.message];
  }
  if (found.length) {
    console.error(found.join('\n'));
    process.exitCode = 1;
  }
}
