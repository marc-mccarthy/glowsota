// Writes public/map-style.json: the upstream daytime style recolored for night.
// Usage: node scripts/build-map-style.mjs [style URL]   (default: OpenFreeMap liberty)
// To change tile host, run it with the new host's style URL and deploy the web site.
import { writeFileSync } from 'node:fs';

import { c } from '../src/lib/colors.ts';
import { nightStyle } from '../src/lib/nightStyle.ts';

const source = process.argv[2] ?? 'https://tiles.openfreemap.org/styles/liberty';
const response = await fetch(source);
if (!response.ok) {
  console.error(`${source} answered ${response.status}`);
  process.exit(1);
}
const out = new URL('../public/map-style.json', import.meta.url);
writeFileSync(out, `${JSON.stringify(nightStyle(await response.json(), c))}\n`);
console.log(`Wrote ${out.pathname} from ${source}`);
