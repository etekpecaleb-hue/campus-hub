/**
 * Launch campus: Rivers State University, Port Harcourt. Places and hostels are placeholders until we map the real campus. Coordinates live in the illustrated map's 360×300 space.
 * The main road runs horizontally at y = ROAD_Y; every place connects to it with a lane.
 */

export const ROAD_Y = 165;

export type PlaceKind = 'food' | 'hostel' | 'academic' | 'landmark';

export type Place = {
  id: string;
  name: string;
  emoji: string;
  kind: PlaceKind;
  x: number;
  y: number;
};

export const campus = {
  name: 'Rivers State University',
  short: 'RSU',
  city: 'Port Harcourt',
  /** Fallback when the user's location can't be looked up. Nigeria has no daylight saving. */
  timeZone: 'Africa/Lagos',
  utcOffsetMin: 60,
};

export const places: Place[] = [
  { id: 'science', name: 'Faculty of Science', emoji: '🔬', kind: 'academic', x: 55, y: 98 },
  { id: 'food-court', name: 'Food Court', emoji: '🍽️', kind: 'food', x: 145, y: 98 },
  { id: 'library', name: 'Library', emoji: '📚', kind: 'academic', x: 235, y: 98 },
  { id: 'bello', name: 'Bello Hall', emoji: '🏠', kind: 'hostel', x: 315, y: 98 },
  { id: 'amina', name: 'Amina Hall', emoji: '🏠', kind: 'hostel', x: 55, y: 232 },
  { id: 'kuti', name: 'Kuti Hall', emoji: '🏠', kind: 'hostel', x: 145, y: 232 },
  { id: 'sports', name: 'Sports Complex', emoji: '🏟️', kind: 'landmark', x: 235, y: 232 },
  { id: 'gate', name: 'Main Gate', emoji: '🚧', kind: 'landmark', x: 315, y: 232 },
];

export const placeById = (id: string) => places.find((p) => p.id === id) ?? places[0];

/** Where a building's lane meets it (the "door"), above or below the road. */
function door(p: Place) {
  return { x: p.x, y: p.y < ROAD_Y ? p.y + 20 : p.y - 20 };
}

/** Route from one place to another: out the door, along the main road, in the other door. */
export function routeBetween(fromId: string, toId: string) {
  const a = placeById(fromId);
  const b = placeById(toId);
  const da = door(a);
  const db = door(b);
  return [da, { x: da.x, y: ROAD_Y }, { x: db.x, y: ROAD_Y }, db];
}

export type DropSpot = { id: string; placeId: string; label: string; detail: string };

export const dropSpots: DropSpot[] = [
  { id: 'amina-c', placeId: 'amina', label: 'Amina Hall', detail: 'Block C gate' },
  { id: 'kuti-a', placeId: 'kuti', label: 'Kuti Hall', detail: 'Porter’s lodge' },
  { id: 'bello-main', placeId: 'bello', label: 'Bello Hall', detail: 'Main entrance' },
  { id: 'library', placeId: 'library', label: 'Library', detail: 'Ground floor lobby' },
  { id: 'science', placeId: 'science', label: 'Faculty of Science', detail: 'LT 2 entrance' },
];

/** Where lecturers and staff take deliveries: offices and staff rooms (placeholders until RSU's real buildings are mapped). */
export const officeSpots: DropSpot[] = [
  { id: 'office-cs', placeId: 'science', label: 'Room 214 · your office', detail: 'Faculty of Science · Room 214, Computer Science' },
  { id: 'staff-room-sci', placeId: 'science', label: 'Staff room', detail: 'Faculty of Science · ground floor' },
  { id: 'library-staff', placeId: 'library', label: 'Library staff office', detail: 'Library · first floor' },
  { id: 'senate', placeId: 'gate', label: 'Senate building', detail: 'Reception, by the main gate' },
];

/** Any drop spot, student or staff. */
export const spotById = (id?: string) => [...dropSpots, ...officeSpots].find((d) => d.id === id);
