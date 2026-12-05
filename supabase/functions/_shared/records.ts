/**
 * The student records contract: what the ICTC sends Campus Hub, one row per student.
 *
 * | field        | required | example                         | notes                                            |
 * | ------------ | -------- | ------------------------------- | ------------------------------------------------ |
 * | matric_no    | yes      | RSU/2023/CSC/0142               | any format; stored upper case without spaces     |
 * | first_name   | yes      | Tobi                            |                                                  |
 * | last_name    | yes      | Adeyemi                         | surname                                          |
 * | other_names  | no       | Oluwaseun                       | middle names, space separated                    |
 * | level        | yes      | 300L · 300 · Masters · PhD      | a bare number becomes "300L"                     |
 * | programme    | yes      | undergraduate · postgraduate    | also UG / PG / Masters / PhD                     |
 * | faculty      | yes      | Faculty of Science              | created on first sight                           |
 * | department   | yes      | Computer Science                | created on first sight, under its faculty        |
 * | status       | no       | active                          | active (default), deferred, suspended, withdrawn, graduated |
 * | email        | no       | tobi.adeyemi@student.rsu.edu.ng | lets school-email sign-ups match                 |
 *
 * CSV: a header row, then one student per line (UTF-8, comma separated, RFC 4180 quoting). Common
 * header spellings work too ("Matric No", "Surname", "Other Names", "Dept", …).
 *
 * Pure TypeScript with no Deno or Node APIs, so the edge function and the Node tests share it.
 */

export type Programme = 'undergraduate' | 'postgraduate';
export type RecordStatus = 'active' | 'deferred' | 'suspended' | 'withdrawn' | 'graduated';

export type StudentRecord = {
  /** The line in the source file (CSV) or the position in the list (JSON), for error reports. */
  row: number;
  matric_no: string;
  first_name: string;
  last_name: string;
  other_names?: string;
  level: string;
  programme: Programme;
  faculty: string;
  department: string;
  status: RecordStatus;
  email?: string;
};

export type RecordError = { row: number; matric_no?: string; error: string };

export const RECORD_FIELDS = ['matric_no', 'first_name', 'last_name', 'other_names', 'level', 'programme', 'faculty', 'department', 'status', 'email'] as const;
type Field = (typeof RECORD_FIELDS)[number];

const HEADER_ALIASES: Record<string, Field> = {
  matricno: 'matric_no',
  matricnumber: 'matric_no',
  matric: 'matric_no',
  regno: 'matric_no',
  registrationnumber: 'matric_no',
  studentid: 'matric_no',
  firstname: 'first_name',
  givenname: 'first_name',
  forename: 'first_name',
  lastname: 'last_name',
  surname: 'last_name',
  familyname: 'last_name',
  othernames: 'other_names',
  othername: 'other_names',
  middlename: 'other_names',
  middlenames: 'other_names',
  level: 'level',
  yearofstudy: 'level',
  programme: 'programme',
  program: 'programme',
  programmetype: 'programme',
  degreetype: 'programme',
  faculty: 'faculty',
  college: 'faculty',
  department: 'department',
  dept: 'department',
  status: 'status',
  studentstatus: 'status',
  email: 'email',
  schoolemail: 'email',
  studentemail: 'email',
  emailaddress: 'email',
};

const PROGRAMMES: Record<string, Programme> = {
  undergraduate: 'undergraduate',
  ug: 'undergraduate',
  u: 'undergraduate',
  degree: 'undergraduate',
  postgraduate: 'postgraduate',
  pg: 'postgraduate',
  p: 'postgraduate',
  masters: 'postgraduate',
  msc: 'postgraduate',
  ma: 'postgraduate',
  mba: 'postgraduate',
  phd: 'postgraduate',
  pgd: 'postgraduate',
  pgdiploma: 'postgraduate',
};

const STATUSES: Record<string, RecordStatus> = {
  '': 'active',
  active: 'active',
  current: 'active',
  registered: 'active',
  enrolled: 'active',
  inprogress: 'active',
  deferred: 'deferred',
  deferment: 'deferred',
  suspended: 'suspended',
  rusticated: 'suspended',
  expelled: 'withdrawn',
  withdrawn: 'withdrawn',
  withdrew: 'withdrawn',
  left: 'withdrawn',
  graduated: 'graduated',
  graduate: 'graduated',
  alumni: 'graduated',
  completed: 'graduated',
};

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : '');

/** Which contract field a header names, or null if it isn't one. */
export function fieldForHeader(header: string): Field | null {
  const k = key(header);
  if ((RECORD_FIELDS as readonly string[]).includes(header.trim())) return header.trim() as Field;
  return HEADER_ALIASES[k] ?? null;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, commas and line breaks inside quotes, CRLF or LF, a BOM. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    out.push(row);
  }
  // Drop blank lines (a trailing newline, spacer rows in a spreadsheet export).
  return out.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Check and tidy one raw row into the contract. */
export function normalizeRecord(raw: Record<string, unknown>, row: number): { ok: true; record: StudentRecord } | { ok: false; error: RecordError } {
  const get = (f: Field) => clean(raw[f]);
  const matric = get('matric_no').replace(/\s+/g, '').toUpperCase();
  const fail = (error: string) => ({ ok: false as const, error: { row, matric_no: matric || undefined, error } });

  if (!matric) return fail('matric_no is required');
  const first = get('first_name');
  const last = get('last_name');
  if (!first || !last) return fail('first_name and last_name are required');

  let level = get('level');
  if (!level) return fail('level is required');
  if (/^\d{3}$/.test(level)) level = `${level}L`;
  if (/^\d{3}\s*l$/i.test(level)) level = `${level.slice(0, 3)}L`;

  const programme = PROGRAMMES[key(get('programme'))];
  if (!programme) return fail(`programme must be undergraduate or postgraduate (got "${get('programme')}")`);

  const faculty = get('faculty');
  const department = get('department');
  if (!faculty || !department) return fail('faculty and department are required');

  const status = STATUSES[key(get('status'))];
  if (!status) return fail(`status must be active, deferred, suspended, withdrawn or graduated (got "${get('status')}")`);

  const email = get('email').toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(`email "${email}" is not an email address`);

  const record: StudentRecord = { row, matric_no: matric, first_name: first, last_name: last, level, programme, faculty, department, status };
  const other = get('other_names');
  if (other) record.other_names = other;
  if (email) record.email = email;
  return { ok: true, record };
}

export type Parsed = { records: StudentRecord[]; errors: RecordError[] };

/** Check a list of rows. Duplicate matric numbers keep the last one and report the earlier lines. */
export function normalizeRecords(raw: Record<string, unknown>[], firstRow = 1): Parsed {
  const errors: RecordError[] = [];
  const byMatric = new Map<string, StudentRecord>();
  raw.forEach((r, i) => {
    const result = normalizeRecord(r, firstRow + i);
    if (!result.ok) {
      errors.push(result.error);
      return;
    }
    const earlier = byMatric.get(result.record.matric_no);
    if (earlier) errors.push({ row: earlier.row, matric_no: earlier.matric_no, error: `duplicate matric number; row ${result.record.row} is used instead` });
    byMatric.set(result.record.matric_no, result.record);
  });
  return { records: [...byMatric.values()], errors };
}

/** A CSV export → records. Line numbers in errors match the file (the header is line 1). */
export function recordsFromCsv(text: string): Parsed {
  const table = parseCsv(text);
  if (table.length === 0) return { records: [], errors: [{ row: 1, error: 'the file is empty' }] };
  const fields = table[0].map(fieldForHeader);
  const missing = (['matric_no', 'first_name', 'last_name', 'level', 'programme', 'faculty', 'department'] as Field[]).filter((f) => !fields.includes(f));
  if (missing.length) return { records: [], errors: [{ row: 1, error: `missing columns: ${missing.join(', ')}` }] };
  const rows = table.slice(1).map((cells) => {
    const o: Record<string, unknown> = {};
    fields.forEach((f, i) => {
      if (f) o[f] = cells[i] ?? '';
    });
    return o;
  });
  return normalizeRecords(rows, 2);
}

/** Split into batches for the database (one call per batch keeps each transaction short). */
export function batches<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
