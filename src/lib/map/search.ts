/**
 * Offline campus search: places (faculties, hostels, services, landmarks), buildings OpenStreetMap
 * names, stores and drop spots, ranked by how well the words match — whole words, then the start of
 * words, initials ("fos" → Faculty of Science), then near misses ("hostle"). No network, no index
 * to build ahead: a few hundred items score in well under a millisecond. Relative imports only.
 */
import { confirmNote, dropSpots, placeById, places, type Place, type PlaceKind, type Point } from '../../data/campus';
import { namedBuildings } from './overlay';

export type SearchKind = 'place' | 'building' | 'store' | 'drop';

export type SearchItem = {
  key: string;
  kind: SearchKind;
  title: string;
  /** What it is and where: "Hostel", "Food Court · Store", "Drop spot · Main entrance". */
  detail: string;
  emoji: string;
  point: Point;
  /** The curated place it belongs to, for details and directions. */
  placeId?: string;
  /** The OSM building, for one without a curated place. */
  buildingId?: string;
  vendorId?: string;
  /** "Name to confirm" and friends: shown wherever the result is. */
  unconfirmed?: string;
  /** Other words people use for it (never invented facts: generic words for its kind). */
  words: string[];
};

/** What students call each kind of place, beside its name. */
const KIND_WORDS: Record<PlaceKind, string[]> = {
  academic: ['faculty', 'school', 'department', 'lecture', 'class', 'academic'],
  hostel: ['hostel', 'hall', 'room', 'accommodation', 'residence'],
  food: ['food', 'eat', 'canteen', 'restaurant', 'cafeteria', 'chop'],
  landmark: ['landmark'],
  sports: ['sport', 'sports', 'pitch', 'field', 'gym'],
  office: ['office', 'admin', 'administration'],
  health: ['clinic', 'doctor', 'hospital', 'medical', 'sick', 'first aid'],
  bank: ['bank', 'atm', 'cash', 'money', 'transfer'],
  worship: ['worship', 'church', 'mosque', 'pray', 'prayer'],
  gate: ['gate', 'entrance', 'exit', 'way in'],
};

export const KIND_LABEL: Record<PlaceKind, string> = {
  academic: 'Faculty & teaching',
  hostel: 'Hostel',
  food: 'Food',
  landmark: 'Landmark',
  sports: 'Sport',
  office: 'Office',
  health: 'Health',
  bank: 'Bank',
  worship: 'Worship',
  gate: 'Way in',
};

/** A store as the search needs it (Vendor has all of these). */
export type SearchStore = { id: string; name: string; emoji: string; placeId: string; location: string; category: string; tagline?: string };

const placeItem = (p: Place): SearchItem => ({
  key: `place:${p.id}`,
  kind: 'place',
  title: p.name,
  detail: KIND_LABEL[p.kind],
  emoji: p.emoji,
  point: { x: p.x, y: p.y },
  placeId: p.id,
  unconfirmed: confirmNote(p),
  words: [...KIND_WORDS[p.kind], p.id.replace(/-/g, ' ')],
});

/** Everything the map can find; stores come from the catalogue (sample or live). */
export function campusSearchItems(stores: SearchStore[] = []): SearchItem[] {
  const items: SearchItem[] = places.map(placeItem);
  for (const b of namedBuildings()) {
    items.push({ key: `building:${b.key}`, kind: 'building', title: b.name, detail: 'Building · name from OpenStreetMap', emoji: '🏢', point: { x: b.x, y: b.y }, buildingId: b.key, words: ['building'] });
  }
  for (const s of stores) {
    const place = placeById(s.placeId);
    items.push({
      key: `store:${s.id}`,
      kind: 'store',
      title: s.name,
      detail: `${s.location || place.name} · Store`,
      emoji: s.emoji,
      point: { x: place.x, y: place.y },
      placeId: place.id,
      vendorId: s.id,
      unconfirmed: confirmNote(place),
      words: ['store', 'shop', s.category, ...(s.tagline ? [s.tagline] : [])],
    });
  }
  for (const d of dropSpots) {
    const place = placeById(d.placeId);
    items.push({
      key: `drop:${d.id}`,
      kind: 'drop',
      title: `${d.label} · ${d.detail}`,
      detail: 'Drop spot for deliveries',
      emoji: '📦',
      point: place.door,
      placeId: place.id,
      unconfirmed: confirmNote(place),
      words: ['drop', 'delivery', 'pickup', 'drop spot'],
    });
  }
  return items;
}

/** Lower case, no accents, letters and digits only. */
export const normalise = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Edit distance with swaps (Damerau–Levenshtein, optimal string alignment), stopping early past `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i < rows; i++) {
    let rowMin = Infinity;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** How many typos a word of this length may carry and still match. */
const allowance = (n: number) => (n >= 7 ? 2 : n >= 4 ? 1 : 0);

/** How well one typed word matches a list of words (0: not at all). */
function wordScore(q: string, words: string[], strong: boolean): number {
  let best = 0;
  for (const w of words) {
    if (w === q) best = Math.max(best, strong ? 100 : 60);
    else if (w.startsWith(q)) best = Math.max(best, (strong ? 80 : 45) - Math.min(10, w.length - q.length));
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, strong ? 35 : 20);
    else {
      const max = allowance(q.length);
      if (!max) continue;
      // A typo in a whole word, or in the start of a longer one being typed.
      const whole = editDistance(q, w, max);
      const start = w.length > q.length ? editDistance(q, w.slice(0, q.length), max) : max + 1;
      const dist = Math.min(whole, start);
      if (dist <= max) best = Math.max(best, (strong ? 40 : 22) - dist * 8);
    }
  }
  return best;
}

const KIND_BOOST: Record<SearchKind, number> = { place: 6, drop: 3, store: 4, building: 1 };

/** The best matches first; every typed word has to match something. */
export function searchCampus(items: SearchItem[], query: string, limit = 8): SearchItem[] {
  const q = normalise(query);
  if (!q) return [];
  const qWords = q.split(' ');
  const scored: { item: SearchItem; score: number }[] = [];
  for (const item of items) {
    const title = normalise(item.title);
    const titleWords = title.split(' ');
    const extra = normalise([item.detail, ...item.words].join(' ')).split(' ');
    const initials = titleWords.map((w) => w[0]).join('');
    let score = 0;
    let all = true;
    for (const w of qWords) {
      const s = Math.max(wordScore(w, titleWords, true), wordScore(w, extra, false), w.length >= 2 && initials.startsWith(w) && qWords.length === 1 ? 70 : 0);
      if (!s) {
        all = false;
        break;
      }
      score += s;
    }
    if (!all) continue;
    if (title === q) score += 120;
    else if (title.startsWith(q)) score += 60;
    score += KIND_BOOST[item.kind];
    scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length || a.item.title.localeCompare(b.item.title));
  return scored.slice(0, limit).map((s) => s.item);
}
