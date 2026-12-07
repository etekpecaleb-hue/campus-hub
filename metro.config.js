// https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// The offline campus map ships its vector tiles and label glyphs with the app (public/map, built by
// `npm run map:tiles`); phones bundle them as assets (components/map/map-assets.native.ts).
config.resolver.assetExts.push('pmtiles', 'pbf');

module.exports = config;
