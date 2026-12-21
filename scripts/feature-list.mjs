const FIELDS = ['Where', 'Who', 'Controls', 'Does', 'Expect', 'Database', 'Not in a browser'];
const KEPT = { Where: 'where', Controls: 'controls', Database: 'database' };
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
    if (!/[\p{L}\p{N}]/u.test(control.replace(PART, ''))) throw new Error(`${feature.name}: control ${control} has no fixed words`);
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
      feature = { group, name, where: [], controls: [], database: [] };
      features.push(feature);
      seen = [];
      kept = null;
    } else if (feature && field) {
      const [, label, text] = field;
      if (!FIELDS.includes(label)) throw new Error(`${feature.name}: unknown field ${label}`);
      const last = seen.at(-1);
      if (last && FIELDS.indexOf(label) <= FIELDS.indexOf(last)) throw new Error(`${feature.name}: ${label} comes before ${last}`);
      seen.push(label);
      kept = KEPT[label] ?? null;
      if (kept) feature[kept].push(...names(text));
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
