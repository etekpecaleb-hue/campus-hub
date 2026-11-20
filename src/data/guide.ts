/**
 * The Campus Guide: what's where at Rivers State University, for visitors and freshers.
 *
 * It's built on the places in data/campus.ts (each pinned to an OpenStreetMap building) plus the
 * offices people ask for that the map doesn't have yet. Accuracy matters — freshers will rely on it —
 * so nothing here passes for an RSU fact until someone who knows the campus has confirmed it:
 *
 * - an office the map doesn't have says "location to confirm";
 * - office names are the usual names for such offices, flagged until RSU's own are confirmed;
 * - opening hours are left out until confirmed (the app says so instead of guessing);
 * - tips are either general advice (`general`) or flagged "to confirm";
 * - the first-week checklist is the usual order of things, flagged as such.
 */

import { AREA_PLACES } from './campus-area';
import { confirmNote, placeById, places, type Place, type PlaceKind, type Point, type Unconfirmed } from './campus';

export type GuideSection = 'teaching' | 'offices' | 'hostels' | 'food' | 'health' | 'sport' | 'services' | 'worship' | 'getting-here' | 'landmarks';

/** A tip is general advice that holds anywhere, or something about RSU that's still to confirm. */
export type GuideTip = { text: string; general?: boolean };

export type GuideEntry = {
  id: string;
  title: string;
  emoji: string;
  section: GuideSection;
  /** What you go there for. */
  about: string;
  /** Its place on the campus map, when the map has it. */
  placeId?: string;
  /** Off campus: a spot on the map without a building of ours (from OpenStreetMap). */
  point?: Point;
  /** Where it is, in a few words, when that's known. */
  where?: string;
  /** Still to be checked: the name, where it is, or both. */
  confirm?: Unconfirmed;
  /** Opening hours as people say them — only once confirmed. */
  hours?: string;
  tips: GuideTip[];
  /** Words people search with ("fees", "school fees", "pay"…). */
  keywords: string[];
};

export const SECTIONS: { key: GuideSection; title: string; emoji: string }[] = [
  { key: 'teaching', title: 'Faculties and lecture theatres', emoji: '🎓' },
  { key: 'offices', title: 'Offices', emoji: '🗂️' },
  { key: 'hostels', title: 'Hostels', emoji: '🏠' },
  { key: 'food', title: 'Food and drinks', emoji: '🍽️' },
  { key: 'health', title: 'Health and safety', emoji: '🏥' },
  { key: 'sport', title: 'Sport', emoji: '⚽' },
  { key: 'services', title: 'Banks, printing and services', emoji: '🏧' },
  { key: 'worship', title: 'Places of worship', emoji: '🙏' },
  { key: 'getting-here', title: 'Gates, parking and getting here', emoji: '🚧' },
  { key: 'landmarks', title: 'Landmarks', emoji: '🏟️' },
];

const SECTION_OF: Record<PlaceKind, GuideSection> = {
  academic: 'teaching',
  hostel: 'hostels',
  food: 'food',
  health: 'health',
  sports: 'sport',
  bank: 'services',
  worship: 'worship',
  office: 'offices',
  gate: 'getting-here',
  landmark: 'landmarks',
};

/** Words people use for each kind of place. */
const KIND_WORDS: Record<PlaceKind, string[]> = {
  academic: ['faculty', 'lecture', 'class', 'department', 'lt'],
  hostel: ['hostel', 'hall', 'room', 'accommodation', 'lodge'],
  food: ['food', 'eat', 'canteen', 'cafeteria', 'restaurant', 'lunch', 'drinks'],
  health: ['clinic', 'medical', 'doctor', 'sick', 'hospital', 'health', 'first aid'],
  sports: ['sport', 'football', 'pitch', 'field', 'basketball', 'gym', 'exercise'],
  bank: ['bank', 'atm', 'cash', 'money', 'withdraw', 'transfer'],
  worship: ['church', 'mosque', 'pray', 'prayer', 'chapel', 'worship', 'service'],
  office: ['admin', 'administration', 'office', 'senate', 'vc', 'reception'],
  gate: ['gate', 'entrance', 'way in', 'main gate', 'arrive'],
  landmark: [],
};

/** Extra words and tips for particular places. */
const PLACE_EXTRA: Record<string, { keywords?: string[]; tips?: GuideTip[] }> = {
  library: { keywords: ['library', 'books', 'read', 'study', 'e-library'], tips: [{ text: 'Register as a library user in your first weeks.' }] },
  'car-park': { keywords: ['parking', 'park', 'car', 'drive'], tips: [{ text: 'Whether visitors may park here is still to confirm.' }] },
  gate: { tips: [{ text: 'Most visitors come in here from RSU Road.' }] },
  'lecture-theatre': { keywords: ['lt', 'lecture theatre', 'exam hall'] },
  convocation: { keywords: ['convocation', 'matriculation', 'graduation', 'arena', 'events', 'auditorium'] },
  'filling-station': { keywords: ['fuel', 'petrol', 'filling station', 'gas'] },
  health: { tips: [{ text: 'In an emergency, ask anyone nearby to help you get there fast.', general: true }] },
};

function placeEntry(p: Place): GuideEntry {
  const extra = PLACE_EXTRA[p.id];
  return {
    id: p.id,
    title: p.name,
    emoji: p.emoji,
    section: SECTION_OF[p.kind],
    about: p.about ?? '',
    placeId: p.id,
    confirm: p.confirm,
    hours: p.hours,
    tips: [...(p.tips ?? []).map((text) => ({ text })), ...(extra?.tips ?? [])],
    keywords: [...KIND_WORDS[p.kind], ...(extra?.keywords ?? [])],
  };
}

/**
 * Offices and services the map doesn't have yet. Each says what it's for (what such an office does
 * at Nigerian universities) and is flagged until RSU's own name and building are confirmed.
 */
const OFF_MAP: GuideEntry[] = [
  {
    id: 'registry',
    title: 'Registry (admissions and records)',
    emoji: '🗂️',
    section: 'offices',
    about: 'Admission letters, clearance and your student record.',
    confirm: 'both',
    tips: [{ text: 'Bring your admission letter and copies of your credentials.' }, { text: 'Keep copies of everything you hand in.', general: true }],
    keywords: ['registry', 'registrar', 'admission', 'admissions', 'clearance', 'documents', 'credentials', 'records'],
  },
  {
    id: 'bursary',
    title: 'Bursary (school fees)',
    emoji: '💳',
    section: 'offices',
    about: 'School fees, payment receipts and fee clearance.',
    confirm: 'both',
    tips: [{ text: 'Keep every payment receipt — print one and save one on your phone.', general: true }],
    keywords: ['bursary', 'bursar', 'fees', 'school fees', 'payment', 'pay', 'receipt', 'accounts', 'money'],
  },
  {
    id: 'ict',
    title: 'ICT centre (portal, email and ID card)',
    emoji: '💻',
    section: 'offices',
    about: 'Your student portal, school email and ID card.',
    confirm: 'both',
    tips: [{ text: 'Write down your portal login the first time you sign in.', general: true }, { text: 'Which office prints student ID cards is still to confirm.' }],
    keywords: ['ict', 'portal', 'email', 'password', 'login', 'id card', 'id', 'internet', 'wifi', 'computer'],
  },
  {
    id: 'student-affairs',
    title: 'Student affairs (hostel allocation)',
    emoji: '🛏️',
    section: 'offices',
    about: 'Hostel allocation and student welfare.',
    confirm: 'both',
    tips: [],
    keywords: ['student affairs', 'dean of students', 'hostel', 'allocation', 'accommodation', 'welfare', 'room'],
  },
  {
    id: 'exams-records',
    title: 'Exams and records',
    emoji: '📝',
    section: 'offices',
    about: 'Exam timetables, results and transcripts.',
    confirm: 'both',
    tips: [],
    keywords: ['exam', 'exams', 'results', 'result', 'transcript', 'timetable', 'records'],
  },
  {
    id: 'faculty',
    title: 'Your faculty office',
    emoji: '🏫',
    section: 'offices',
    about: 'Course registration, timetables and your level adviser — in your own faculty building.',
    tips: [{ text: 'Each faculty runs its own registration; ask your department which room.' }],
    keywords: ['faculty office', 'course registration', 'courses', 'timetable', 'level adviser', 'department'],
  },
  {
    id: 'security',
    title: 'Campus security',
    emoji: '🛡️',
    section: 'health',
    about: 'Help with your safety on campus.',
    confirm: 'both',
    tips: [{ text: 'Save the campus security number in your phone once it’s confirmed here.' }],
    keywords: ['security', 'emergency', 'police', 'safety', 'help', 'lost', 'stolen', 'theft'],
  },
  {
    id: 'printing',
    title: 'Printing and photocopies',
    emoji: '🖨️',
    section: 'services',
    about: 'Printing, photocopies and binding.',
    confirm: 'both',
    tips: [{ text: 'Printing shops on Campus Hub show up in the Market.', general: true }],
    keywords: ['print', 'printing', 'photocopy', 'photocopies', 'binding', 'scan'],
  },
  {
    id: 'laundry',
    title: 'Laundry',
    emoji: '🧺',
    section: 'services',
    about: 'Washing and ironing.',
    confirm: 'both',
    tips: [],
    keywords: ['laundry', 'wash', 'washing', 'clothes', 'iron', 'dry cleaning'],
  },
];

/** The motor park just outside the RSU Road gate — named in OpenStreetMap, off campus. */
const motorPark = AREA_PLACES.find((p) => p.kind === 'bus' && /university motor park/i.test(p.name));
const OFF_CAMPUS: GuideEntry[] = motorPark
  ? [
      {
        id: 'motor-park',
        title: 'University motor park',
        emoji: '🚌',
        section: 'getting-here',
        about: 'Buses and taxis, just outside the RSU Road gate (as OpenStreetMap shows it).',
        point: { x: motorPark.x, y: motorPark.y },
        where: 'Outside the RSU Road gate',
        tips: [],
        keywords: ['motor park', 'bus', 'taxi', 'keke', 'transport', 'cab', 'park'],
      },
    ]
  : [];

export const GUIDE: GuideEntry[] = [...places.map(placeEntry), ...OFF_MAP, ...OFF_CAMPUS];

export const guideEntry = (id?: string) => GUIDE.find((e) => e.id === id);

/** Where an entry is on the map: its place, its point, or nowhere yet. */
export function entryPlace(e: GuideEntry): Place | undefined {
  return e.placeId ? placeById(e.placeId) : undefined;
}

/** "Location to confirm", "Name to confirm"… — what still needs checking about an entry. */
export function entryNote(e: GuideEntry) {
  const place = entryPlace(e);
  if (place) return confirmNote(place);
  if (e.point) return undefined;
  if (e.confirm === 'both') return 'Name and location to confirm';
  return 'Location to confirm';
}

// ── Collections ─────────────────────────────────────────────────────────────

/** New here? The offices freshers need in their first weeks. */
export const START_HERE = ['registry', 'bursary', 'ict', 'health', 'student-affairs', 'library', 'faculty', 'exams-records'];

/** Visiting RSU: getting in, finding reception, eating, cash, prayer and help. */
export const VISITING = ['gate', 'motor-park', 'car-park', 'senate', 'food-court', 'bank', 'chapel', 'mosque', 'health', 'security'];

/** The usual first week at a Nigerian university — RSU's own steps and order are still to confirm. */
export const FIRST_WEEK: { id: string; text: string; entry: string }[] = [
  { id: 'clearance', text: 'Collect your admission letter and do your clearance', entry: 'registry' },
  { id: 'fees', text: 'Pay your school fees and keep the receipts', entry: 'bursary' },
  { id: 'portal', text: 'Activate your student portal and school email', entry: 'ict' },
  { id: 'id-card', text: 'Get your student ID card', entry: 'ict' },
  { id: 'medical', text: 'Register at the health centre', entry: 'health' },
  { id: 'hostel', text: 'Sort out your hostel allocation', entry: 'student-affairs' },
  { id: 'library', text: 'Register at the library', entry: 'library' },
  { id: 'faculty', text: 'Find your faculty office and timetable', entry: 'faculty' },
];

// ── Search ──────────────────────────────────────────────────────────────────

const STOP = new Set(['where', 'is', 'the', 'a', 'an', 'to', 'i', 'can', 'do', 'how', 'find', 'get', 'go', 'my', 'in', 'at', 'of', 'for', 'on', 'rsu', 'which', 'what', 'there', 'please', 'near', 'nearest', 'campus']);

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’'"]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/** "where is the bursary?" → the entries that match, best first. */
export function searchGuide(query: string): GuideEntry[] {
  const terms = words(query).filter((w) => !STOP.has(w));
  if (!terms.length) return [];
  const scored = GUIDE.map((e) => {
    const title = words(e.title);
    const keys = e.keywords.flatMap(words);
    const about = words(e.about);
    let score = 0;
    for (const term of terms) {
      if (title.some((w) => w.startsWith(term))) score += 3;
      else if (keys.some((w) => w.startsWith(term))) score += 2;
      else if (about.some((w) => w.startsWith(term))) score += 1;
    }
    return { e, score };
  }).filter((r) => r.score > 0);
  return scored.sort((a, b) => b.score - a.score || a.e.title.localeCompare(b.e.title)).map((r) => r.e);
}

/** The faculty a student belongs to, if it's on the map (their faculty office is in it). */
export const facultyPlace = (faculty?: string) => places.find((p) => p.kind === 'academic' && !!faculty && p.name.toLowerCase() === faculty.toLowerCase());
