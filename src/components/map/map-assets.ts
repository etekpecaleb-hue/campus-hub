// The web serves the offline map files straight from public/map, so it bundles none of them.
// Phones get the generated list in map-assets.native.ts (scripts/build-map-tiles.mjs).

/** Every offline map file as a Metro asset, by its path under public/map (phones only). */
export const MAP_ASSETS: Record<string, number> = {};
