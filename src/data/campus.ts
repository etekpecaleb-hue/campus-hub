/**
 * Launch campus: Rivers State University, Port Harcourt.
 *
 * The map itself — the boundary, every building footprint, the roads and footpaths — comes from
 * OpenStreetMap (data/campus-geo.ts, rebuilt by `node scripts/build-campus-map.mjs --fetch`). This
 * file is the curated layer on top: the places students actually use, each pinned to an OSM building
 * or area by its id. Coordinates are metres in map space (x east, y south).
 *
 * OpenStreetMap names only a handful of RSU buildings. A place whose name or building nobody has
 * checked carries `confirm`, and the app shows it as "to confirm". Swap in real names and the right
 * building ids as people who know the campus confirm them — never a real-sounding name that hasn't
 * been checked.
 */

import { AREAS, BUILDINGS, GATES, GEO } from './campus-geo';

export type PlaceKind = 'food' | 'hostel' | 'academic' | 'landmark' | 'sports' | 'office' | 'health' | 'bank' | 'worship' | 'gate';

/** What still needs checking by someone who knows the campus. */
export type Unconfirmed = 'name' | 'spot' | 'both';

export type Point = { x: number; y: number };

/** A way into a building, and the point on the paths it's chosen to join (maybe across open ground). */
export type Door = Point & { path: Point };

export type Place = {
  id: string;
  name: string;
  emoji: string;
  kind: PlaceKind;
  /** The OpenStreetMap building or area it's in (`w…` a way, `r…` a relation), or a way in (`gate-…`). */
  osm: string;
  /** Set until the name, the building on the map, or both are confirmed. */
  confirm?: Unconfirmed;
  /** What it's for, in a line (what any such place is for — never an RSU-specific claim nobody checked). */
  about?: string;
  /** Opening hours as people say them. Left out until someone confirms them. */
  hours?: string;
  /** Things worth knowing before you go. Left out until confirmed. */
  tips?: string[];
  /** Map position in metres: the label point of its building. */
  x: number;
  y: number;
  /** Where walks to and from it start: the side of the building nearest a path. */
  door: Point;
  /** Every way in — `door` first, then other sides near a path; routes use whichever is shortest. */
  doors: Door[];
};

export const campus = {
  name: 'Rivers State University',
  short: 'RSU',
  city: 'Port Harcourt',
  /** Fallback when the user's location can't be looked up. Nigeria has no daylight saving. */
  timeZone: 'Africa/Lagos',
  utcOffsetMin: 60,
  /** Students' school email domain, for sign-up links (campuses.email_domain in the database). To confirm with the ICTC. */
  studentEmailDomain: 'student.rsu.edu.ng',
};

type Curated = Omit<Place, 'x' | 'y' | 'door' | 'doors'>;

const CURATED: Curated[] = [
  // Teaching — names from OpenStreetMap.
  { id: 'science', name: 'Faculty of Science', emoji: '🔬', kind: 'academic', osm: 'w761960970', about: 'Lectures, labs and the faculty office for science students.' },
  { id: 'engineering', name: 'Faculty of Engineering', emoji: '⚙️', kind: 'academic', osm: 'r13044677', about: 'Lectures, workshops and the faculty office for engineering students.' },
  { id: 'law', name: 'Faculty of Law', emoji: '⚖️', kind: 'academic', osm: 'r13044676', about: 'Lectures and the faculty office for law students.' },
  { id: 'environmental', name: 'Faculty of Environmental Sciences', emoji: '🌍', kind: 'academic', osm: 'r13044674', about: 'Lectures and the faculty office for environmental sciences.' },
  { id: 'management', name: 'Faculty of Management Sciences', emoji: '📊', kind: 'academic', osm: 'r13044675', about: 'Lectures and the faculty office for management sciences.' },
  { id: 'social-sciences', name: 'Faculty of Social Sciences', emoji: '🗣️', kind: 'academic', osm: 'w1064001691', about: 'Lectures and the faculty office for social sciences.' },
  { id: 'cce', name: 'Centre for Continuous Education', emoji: '🎓', kind: 'academic', osm: 'w1063994326', about: 'Part-time and continuing-education programmes.' },
  // OSM tags this building as the library but doesn't name it.
  { id: 'library', name: 'Library', emoji: '📚', kind: 'academic', osm: 'w761720586', confirm: 'name', about: 'Reading rooms, borrowing and quiet study.' },
  { id: 'lecture-theatre', name: 'Lecture theatre', emoji: '🎤', kind: 'academic', osm: 'w761961018', confirm: 'both', about: 'Big lectures and tests.' },

  // Hostels. Only the PG hostel is named in OSM; A–C are placeholders on the long blocks beside it.
  { id: 'hostel-a', name: 'Hostel A', emoji: '🏠', kind: 'hostel', osm: 'w761816814', confirm: 'both', about: 'Student rooms (placeholder hall).' },
  { id: 'hostel-b', name: 'Hostel B', emoji: '🏠', kind: 'hostel', osm: 'w761816807', confirm: 'both', about: 'Student rooms (placeholder hall).' },
  { id: 'hostel-c', name: 'Hostel C', emoji: '🏠', kind: 'hostel', osm: 'w761720576', confirm: 'both', about: 'Student rooms (placeholder hall).' },
  { id: 'pg-hostel', name: 'PG Hostel', emoji: '🏠', kind: 'hostel', osm: 'w1064001443', about: 'Rooms for postgraduate students.' },

  // Eating
  { id: 'food-court', name: 'Food Court', emoji: '🍽️', kind: 'food', osm: 'w761816829', confirm: 'both', about: 'Food vendors and somewhere to sit.' },

  // Landmarks — Convocation Arena and EDC are named in OSM (what EDC stands for is to confirm).
  { id: 'convocation', name: 'Convocation Arena', emoji: '🏟️', kind: 'landmark', osm: 'w761720585', about: 'Convocations, matriculation and big events.' },
  { id: 'edc', name: 'EDC', emoji: '💡', kind: 'landmark', osm: 'w761720593', confirm: 'name' },
  { id: 'senate', name: 'Senate building', emoji: '🏛️', kind: 'office', osm: 'w761720592', confirm: 'spot', about: 'The university’s main administration offices.' },
  { id: 'filling-station', name: 'Filling station', emoji: '⛽', kind: 'landmark', osm: 'w761816851', about: 'Fuel.' },
  // OSM maps several car parks; this is the one nearest the RSU Road entrance.
  { id: 'car-park', name: 'Car park', emoji: '🅿️', kind: 'landmark', osm: 'w1064589369', about: 'Parking for cars.' },

  // Sport — OSM maps the pitches (football, basketball) without names.
  { id: 'sports', name: 'Sports field', emoji: '⚽', kind: 'sports', osm: 'w761720587', confirm: 'name', about: 'Football pitches.' },
  { id: 'basketball', name: 'Basketball court', emoji: '🏀', kind: 'sports', osm: 'w761963068', about: 'An outdoor basketball court.' },

  // Services and worship — placeholders until someone confirms where they are.
  { id: 'health', name: 'Health centre', emoji: '🏥', kind: 'health', osm: 'w761720589', confirm: 'both', about: 'First aid and a doctor for students and staff.' },
  { id: 'bank', name: 'Bank and ATMs', emoji: '🏧', kind: 'bank', osm: 'w761766058', confirm: 'both', about: 'Cash, transfers and ATMs.' },
  { id: 'chapel', name: 'Chapel', emoji: '⛪', kind: 'worship', osm: 'w761766057', confirm: 'both', about: 'Christian worship.' },
  { id: 'mosque', name: 'Mosque', emoji: '🕌', kind: 'worship', osm: 'w761720588', confirm: 'both', about: 'Muslim prayer.' },

  // The way in: RSU Road enters through the north-east of the boundary (probably the main gate).
  { id: 'gate', name: 'RSU Road gate', emoji: '🚧', kind: 'gate', osm: 'gate-w204115705', confirm: 'name', about: 'The way in from RSU Road.' },
];

type Feature = { x: number; y: number; doors?: [number, number, number, number][] };

const FEATURES = new Map<string, Feature>();
for (const b of BUILDINGS) FEATURES.set(b.id, b);
for (const a of AREAS) FEATURES.set(a.id, a);
for (const g of GATES) FEATURES.set(g.id, { x: g.x, y: g.y, doors: [[g.x, g.y, g.x, g.y]] });

function pin(p: Curated): Place {
  const f = FEATURES.get(p.osm);
  if (!f && __DEV__) console.warn(`campus: "${p.id}" points at ${p.osm}, which isn't on the map any more`);
  const x = f?.x ?? GEO.width / 2;
  const y = f?.y ?? GEO.height / 2;
  const doors: Door[] = f?.doors?.length ? f.doors.map(([dx, dy, px, py]) => ({ x: dx, y: dy, path: { x: px, y: py } })) : [{ x, y, path: { x, y } }];
  return { ...p, x, y, door: { x: doors[0].x, y: doors[0].y }, doors };
}

export const places: Place[] = CURATED.map(pin);

export const placeById = (id: string) => places.find((p) => p.id === id) ?? places[0];

/** The curated place in an OSM building, if there is one. */
export const placeAt = (osmId: string) => places.find((p) => p.osm === osmId);

/** "Name to confirm" and friends, for places nobody has checked yet. */
export function confirmNote(p: Place) {
  if (p.confirm === 'name') return 'Name to confirm';
  if (p.confirm === 'spot') return 'Spot on the map to confirm';
  if (p.confirm === 'both') return 'Placeholder · name and spot to confirm';
  return undefined;
}

/** Map metres → latitude/longitude (for handing a spot to another maps app). */
export function toLatLng(p: Point) {
  return { lat: GEO.origin.lat - p.y / GEO.metresPerDegree.lat, lng: GEO.origin.lon + p.x / GEO.metresPerDegree.lon };
}

/** Latitude/longitude → map metres (for a phone's location). */
export function fromLatLng(lat: number, lng: number): Point {
  return { x: (lng - GEO.origin.lon) * GEO.metresPerDegree.lon, y: (GEO.origin.lat - lat) * GEO.metresPerDegree.lat };
}

export type DropSpot = { id: string; placeId: string; label: string; detail: string };

export const dropSpots: DropSpot[] = [
  { id: 'hostel-a-gate', placeId: 'hostel-a', label: 'Hostel A', detail: 'Main entrance' },
  { id: 'hostel-b-lodge', placeId: 'hostel-b', label: 'Hostel B', detail: 'Porters’ lodge' },
  { id: 'hostel-c-main', placeId: 'hostel-c', label: 'Hostel C', detail: 'Main entrance' },
  { id: 'pg-hostel', placeId: 'pg-hostel', label: 'PG Hostel', detail: 'Main entrance' },
  { id: 'library', placeId: 'library', label: 'Library', detail: 'Ground floor lobby' },
  { id: 'science', placeId: 'science', label: 'Faculty of Science', detail: 'Main entrance' },
];

/** Where lecturers and staff take deliveries: offices and staff rooms (rooms are examples until staff add their own). */
export const officeSpots: DropSpot[] = [
  { id: 'office-cs', placeId: 'science', label: 'Room 214 · your office', detail: 'Faculty of Science · Room 214, Computer Science' },
  { id: 'staff-room-sci', placeId: 'science', label: 'Staff room', detail: 'Faculty of Science · ground floor' },
  { id: 'library-staff', placeId: 'library', label: 'Library staff office', detail: 'Library · first floor' },
  { id: 'senate', placeId: 'senate', label: 'Senate building', detail: 'Reception' },
];

/** Any drop spot, student or staff. */
export const spotById = (id?: string) => [...dropSpots, ...officeSpots].find((d) => d.id === id);
