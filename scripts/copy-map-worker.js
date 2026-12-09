// Copies MapLibre's worker into public/ so the web app can load it (see src/components/Map.web.tsx).
const fs = require('fs');
const path = require('path');

const from = path.join(__dirname, '..', 'node_modules', 'maplibre-gl', 'dist', 'maplibre-gl-worker.mjs');
const to = path.join(__dirname, '..', 'public', 'maplibre-gl-worker.mjs');
if (fs.existsSync(from)) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}
