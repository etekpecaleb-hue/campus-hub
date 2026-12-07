/**
 * Copies maplibre-gl's web worker next to the map tiles (public/map), where the web map loads it
 * with setWorkerUrl: Metro bundles maplibre-gl itself but can't serve the worker module beside it.
 * Run after updating maplibre-gl (`npm run map:worker`); a unit test fails while the copy is stale.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const from = join(dirname(require.resolve('maplibre-gl/package.json')), 'dist', 'maplibre-gl-worker.mjs');
const to = join(root, 'public', 'map', 'maplibre-gl-worker.mjs');
mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
console.log(`map worker: ${from} → ${to}`);
