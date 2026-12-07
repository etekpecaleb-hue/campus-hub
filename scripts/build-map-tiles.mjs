#!/usr/bin/env node
/**
 * Builds the offline map files for the campus map (`npm run map:tiles`):
 *
 *   public/map/campus.pmtiles            vector tiles of RSU and its surroundings (zoom 12–15)
 *   public/map/fonts/<font id>/<range>.pbf  label glyphs (Latin ranges only)
 *   src/data/map-tiles.ts                what was built: extent, zooms, fonts, data date
 *   src/components/map/map-assets.native.ts  the same files as Metro assets, for phones
 *
 * The tiles are an extract of Protomaps' daily OpenStreetMap basemap build (build.protomaps.com):
 * only the tiles that cover the campus box plus a margin, read with HTTP range requests through the
 * `pmtiles` library, then written into a small PMTiles v3 archive of our own. The fonts are Noto Sans
 * from Protomaps' basemaps-assets (SIL Open Font Licence).
 *
 *   node scripts/build-map-tiles.mjs --dry-run      read the archive index only; print tiles and size
 *   node scripts/build-map-tiles.mjs                download and write everything
 *   add --build 20261206                            use that daily build instead of the newest
 *
 * The walking graph comes from scripts/build-campus-map.mjs (OpenStreetMap, inside the boundary).
 * Map data © OpenStreetMap contributors (ODbL 1.0); basemap schema © Protomaps.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

import { bytesToHeader, Compression, findTile, zxyToTileId } from 'pmtiles';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public/map');
const MAP_FILE = 'campus.pmtiles';
const OUT_TILES = join(OUT_DIR, MAP_FILE);
const OUT_META = join(ROOT, 'src/data/map-tiles.ts');
const OUT_ASSETS = join(ROOT, 'src/components/map/map-assets.native.ts');

const BUILDS = 'https://build-metadata.protomaps.dev/builds.json';
const BUILD_URL = (key) => `https://build.protomaps.com/${key}`;
const FONT_URL = (font, range) => `https://raw.githubusercontent.com/protomaps/basemaps-assets/main/fonts/${encodeURIComponent(font)}/${range}.pbf`;
/** Generic on purpose: nothing about this machine or its user leaves it. */
const USER_AGENT = 'campus-map-tiles/1.0';

/**
 * How far past the campus box each zoom reaches, in metres. The extract was agreed as RSU plus about
 * 1.2 km at zoom 12–15; a low-zoom tile is kilometres wide, so the overview still shows the city around.
 */
const ZOOMS = [
  { z: 12, margin: 1200 },
  { z: 13, margin: 1200 },
  { z: 14, margin: 1200 },
  { z: 15, margin: 1200 },
];
/** Noto Sans, saved under ids without spaces; styles ask for these ids as their `text-font`. */
const FONTS = [
  { id: 'noto-sans-regular', name: 'Noto Sans Regular' },
  { id: 'noto-sans-medium', name: 'Noto Sans Medium' },
];
/** Basic Latin and Latin-1, Latin Extended-A, combining marks, Latin Extended Additional (ọ ụ ẹ), punctuation and ₦. */
const RANGES = ['0-255', '256-511', '768-1023', '7680-7935', '8192-8447'];

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const buildArg = args.includes('--build') ? args[args.indexOf('--build') + 1] : undefined;

// ── The campus box, from the generated campus data ───────────────────────────

function readGeo() {
  const src = readFileSync(join(ROOT, 'src/data/campus-geo.ts'), 'utf8');
  const num = (re) => {
    const m = re.exec(src);
    if (!m) throw new Error(`campus-geo.ts: can't find ${re}`);
    return Number(m[1]);
  };
  return {
    width: num(/width:\s*([\d.]+)/),
    height: num(/height:\s*([\d.]+)/),
    lat: num(/origin:\s*\{\s*lat:\s*([\d.-]+)/),
    lon: num(/origin:\s*\{\s*lat:\s*[\d.-]+,\s*lon:\s*([\d.-]+)/),
    mLat: num(/metresPerDegree:\s*\{\s*lat:\s*([\d.]+)/),
    mLon: num(/metresPerDegree:\s*\{\s*lat:\s*[\d.]+,\s*lon:\s*([\d.]+)/),
  };
}

const GEO = readGeo();
const toLngLat = (x, y) => [GEO.lon + x / GEO.mLon, GEO.lat - y / GEO.mLat];

/** [west, south, east, north] of the campus box grown by `margin` metres. */
function boxFor(margin) {
  const [w, n] = toLngLat(-margin, -margin);
  const [e, s] = toLngLat(GEO.width + margin, GEO.height + margin);
  return [w, s, e, n];
}

function tileXY(lon, lat, z) {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
}

function wantedTiles() {
  const out = [];
  for (const { z, margin } of ZOOMS) {
    const [w, s, e, n] = boxFor(margin);
    const [x0, y0] = tileXY(w, n, z);
    const [x1, y1] = tileXY(e, s, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y, id: zxyToTileId(z, x, y) });
  }
  return out.sort((a, b) => a.id - b.id);
}

// ── Reading the remote archive (index first, tiles only when not a dry run) ──

async function get(url, range) {
  const headers = { 'User-Agent': USER_AGENT };
  if (range) headers.Range = `bytes=${range[0]}-${range[0] + range[1] - 1}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (range && res.status !== 206) throw new Error(`${url}: expected a partial response, got ${res.status}`);
      if (!range && !res.ok) throw new Error(`${url}: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      if (attempt >= 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

function decompress(bytes, compression) {
  if (compression === Compression.None) return bytes;
  if (compression === Compression.Gzip) return new Uint8Array(gunzipSync(bytes));
  throw new Error(`unsupported internal compression ${compression}`);
}

/** A PMTiles v3 directory: varint count, then delta tile ids, run lengths, lengths and offsets. */
function readDirectory(bytes) {
  let pos = 0;
  const varint = () => {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = bytes[pos++];
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
      shift += 7;
    }
  };
  const n = varint();
  const entries = Array.from({ length: n }, () => ({ tileId: 0, offset: 0, length: 0, runLength: 0 }));
  let last = 0;
  for (const e of entries) {
    last += varint();
    e.tileId = last;
  }
  for (const e of entries) e.runLength = varint();
  for (const e of entries) e.length = varint();
  entries.forEach((e, i) => {
    const v = varint();
    e.offset = v === 0 && i > 0 ? entries[i - 1].offset + entries[i - 1].length : v - 1;
  });
  return entries;
}

async function openArchive(url) {
  const head = await get(url, [0, 16384]);
  const header = bytesToHeader(head.buffer.slice(head.byteOffset, head.byteOffset + head.byteLength), undefined);
  if (header.specVersion !== 3) throw new Error(`expected a PMTiles v3 archive, got v${header.specVersion}`);
  const dirs = new Map();
  const dirAt = async (offset, length) => {
    const key = `${offset}:${length}`;
    if (!dirs.has(key)) {
      const raw = offset + length <= head.byteLength ? head.slice(offset, offset + length) : await get(url, [offset, length]);
      dirs.set(key, readDirectory(decompress(raw, header.internalCompression)));
    }
    return dirs.get(key);
  };
  /** Where a tile's bytes are, or undefined when the archive has no such tile. */
  const locate = async (tileId) => {
    let dir = await dirAt(header.rootDirectoryOffset, header.rootDirectoryLength);
    for (let depth = 0; depth < 4; depth++) {
      const entry = findTile(dir, tileId);
      if (!entry) return undefined;
      if (entry.runLength > 0) return { offset: header.tileDataOffset + entry.offset, length: entry.length };
      dir = await dirAt(header.leafDirectoryOffset + entry.offset, entry.length);
    }
    throw new Error('directory too deep');
  };
  const metadata = JSON.parse(new TextDecoder().decode(decompress(await get(url, [header.jsonMetadataOffset, header.jsonMetadataLength]), header.internalCompression)));
  return { header, locate, metadata };
}

// ── Writing our archive ──────────────────────────────────────────────────────

function varintBytes(n, out) {
  while (n >= 0x80) {
    out.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  out.push(n);
}

function writeDirectory(entries) {
  const out = [];
  varintBytes(entries.length, out);
  let last = 0;
  for (const e of entries) {
    varintBytes(e.tileId - last, out);
    last = e.tileId;
  }
  for (const e of entries) varintBytes(e.runLength, out);
  for (const e of entries) varintBytes(e.length, out);
  entries.forEach((e, i) => {
    const contiguous = i > 0 && e.offset === entries[i - 1].offset + entries[i - 1].length;
    varintBytes(contiguous ? 0 : e.offset + 1, out);
  });
  return Uint8Array.from(out);
}

function writeArchive(tiles, source, metadata) {
  const entries = [];
  const chunks = [];
  const seen = new Map(); // identical tiles (open water, empty land) are stored once
  let offset = 0;
  for (const t of tiles) {
    const key = Buffer.from(t.data).toString('base64');
    let at = seen.get(key);
    if (at === undefined) {
      at = offset;
      seen.set(key, at);
      chunks.push(t.data);
      offset += t.data.length;
    }
    entries.push({ tileId: t.id, offset: at, length: t.data.length, runLength: 1 });
  }
  const root = gzipSync(writeDirectory(entries));
  const meta = gzipSync(Buffer.from(JSON.stringify(metadata)));
  if (127 + root.length > 16384) throw new Error('root directory too big for one level; add leaf directories');

  const [w, s, e, n] = boxFor(ZOOMS[0].margin);
  const header = Buffer.alloc(127);
  header.write('PMTiles', 0, 'ascii');
  header.writeUInt8(3, 7);
  const u64 = (pos, v) => header.writeBigUInt64LE(BigInt(v), pos);
  u64(8, 127);
  u64(16, root.length);
  u64(24, 127 + root.length);
  u64(32, meta.length);
  u64(40, 127 + root.length + meta.length);
  u64(48, 0);
  u64(56, 127 + root.length + meta.length);
  u64(64, offset);
  u64(72, entries.length);
  u64(80, entries.length);
  u64(88, chunks.length);
  header.writeUInt8(1, 96); // clustered: tile data in tile id order
  header.writeUInt8(Compression.Gzip, 97); // directories and metadata
  header.writeUInt8(source.tileCompression, 98);
  header.writeUInt8(source.tileType, 99);
  header.writeUInt8(ZOOMS[0].z, 100);
  header.writeUInt8(ZOOMS[ZOOMS.length - 1].z, 101);
  const e7 = (pos, v) => header.writeInt32LE(Math.round(v * 1e7), pos);
  e7(102, w);
  e7(106, s);
  e7(110, e);
  e7(114, n);
  header.writeUInt8(15, 118);
  const [cx, cy] = toLngLat(GEO.width / 2, GEO.height / 2);
  e7(119, cx);
  e7(123, cy);
  return Buffer.concat([header, root, meta, ...chunks.map((c) => Buffer.from(c))]);
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function newestBuild() {
  if (buildArg) return /\.pmtiles$/.test(buildArg) ? buildArg : `${buildArg}.pmtiles`;
  const res = await fetch(BUILDS, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${BUILDS}: ${res.status} (pass --build YYYYMMDD instead)`);
  const builds = await res.json();
  const keys = builds.map((b) => b.key).filter((k) => /^\d{8}\.pmtiles$/.test(k)).sort();
  if (!keys.length) throw new Error('no daily builds listed');
  return keys[keys.length - 1];
}

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} MB`;

async function main() {
  const key = await newestBuild();
  const url = BUILD_URL(key);
  console.log(`Protomaps build ${key}`);
  const archive = await openArchive(url);
  const wanted = wantedTiles();
  const found = [];
  for (const t of wanted) {
    const at = await archive.locate(t.id);
    if (at) found.push({ ...t, ...at });
  }
  const bytes = found.reduce((n, t) => n + t.length, 0);
  for (const { z } of ZOOMS) {
    const tiles = found.filter((t) => t.z === z);
    console.log(`  z${z}: ${tiles.length} tiles, ${kb(tiles.reduce((n, t) => n + t.length, 0))}`);
  }
  console.log(`  total: ${found.length} tiles, ${mb(bytes)} (of ${wanted.length} wanted)`);
  if (dryRun) return;

  // Tile bytes: neighbouring tiles are often next to each other in the archive, so fetch runs.
  const sorted = [...found].sort((a, b) => a.offset - b.offset);
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].offset === sorted[j].offset + sorted[j].length && sorted[j + 1].offset + sorted[j + 1].length - sorted[i].offset < 4 * 1024 * 1024) j++;
    const start = sorted[i].offset;
    const run = await get(url, [start, sorted[j].offset + sorted[j].length - start]);
    for (let k = i; k <= j; k++) sorted[k].data = run.slice(sorted[k].offset - start, sorted[k].offset - start + sorted[k].length);
    i = j + 1;
  }

  const metadata = {
    ...archive.metadata,
    name: 'Campus Hub · RSU and surroundings',
    description: `Extract of the Protomaps OpenStreetMap basemap (${key}) for Rivers State University, Port Harcourt.`,
    attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
  };
  const file = writeArchive(found, archive.header, metadata);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT_TILES, file);
  console.log(`Wrote ${OUT_TILES} (${mb(file.length)})`);

  let fontBytes = 0;
  for (const font of FONTS) {
    mkdirSync(join(OUT_DIR, 'fonts', font.id), { recursive: true });
    for (const range of RANGES) {
      const data = await get(FONT_URL(font.name, range));
      writeFileSync(join(OUT_DIR, 'fonts', font.id, `${range}.pbf`), data);
      fontBytes += data.length;
    }
  }
  console.log(`Wrote ${FONTS.length * RANGES.length} glyph files (${kb(fontBytes)})`);

  const build = key.replace('.pmtiles', '');
  const round = (v) => Math.round(v * 1e6) / 1e6;
  const meta = [
    '// Generated by scripts/build-map-tiles.mjs — do not edit by hand. Rebuild with `npm run map:tiles`.',
    '// Map data © OpenStreetMap contributors (ODbL 1.0); basemap tiles from Protomaps.',
    '',
    '/** The offline map files in public/map: what they cover and what they hold. */',
    'export const MAP_TILES = {',
    `  file: 'campus.pmtiles',`,
    `  /** The Protomaps daily build the extract came from (YYYYMMDD). */`,
    `  build: '${build}',`,
    `  minZoom: ${ZOOMS[0].z},`,
    `  maxZoom: ${ZOOMS[ZOOMS.length - 1].z},`,
    `  /** [west, south, east, north]: everything the tiles cover. */`,
    `  bounds: [${boxFor(ZOOMS[0].margin).map(round).join(', ')}] as [number, number, number, number],`,
    `  tiles: ${found.length},`,
    `  bytes: ${file.length},`,
    '  /** Glyph folders in public/map/fonts, by the names styles use in `text-font`. */',
    `  fonts: { regular: '${FONTS[0].id}', medium: '${FONTS[1].id}' },`,
    `  ranges: [${RANGES.map((r) => `'${r}'`).join(', ')}],`,
    `  attribution: '© OpenStreetMap contributors · Protomaps',`,
    '};',
    '',
  ];
  writeFileSync(OUT_META, meta.join('\n'));

  const files = [MAP_FILE, ...FONTS.flatMap((font) => RANGES.map((r) => `fonts/${font.id}/${r}.pbf`))];
  const assets = [
    '// Generated by scripts/build-map-tiles.mjs — do not edit by hand.',
    '// Phones: every offline map file as a Metro asset, by its path under public/map, so the map can',
    '// copy them out of the app bundle into a folder MapLibre reads (the web serves public/map itself).',
    '',
    '/* eslint-disable @typescript-eslint/no-require-imports */',
    'export const MAP_ASSETS: Record<string, number> = {',
    ...files.map((f) => `  '${f}': require('../../../public/map/${f}'),`),
    '};',
    '',
  ];
  writeFileSync(OUT_ASSETS, assets.join('\n'));
  console.log(`Wrote ${OUT_META} and ${OUT_ASSETS}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
