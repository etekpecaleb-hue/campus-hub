/**
 * Text from a library file, for AI study help. Runs once per document: study-ai caches the result
 * (library_doc_text), so the file is downloaded and read only the first time anyone asks.
 *
 *   PDF          page by page through pdf.js (unpdf, passed in as `openPdf`), stopping once there is
 *                enough text, so a 600-page book costs no more CPU than the pages it needs;
 *   DOCX, PPTX   the document's XML out of the zip (a small reader below, inflated with the
 *                platform's DecompressionStream), slides in order;
 *   .txt / .md   as they are;
 *   anything else (old .doc/.ppt, photos, scans with no text layer) → method 'none'. Reading
 *                scans would need OCR (a decision for later; see supabase/README.md).
 *
 * `coverage` says how much of the document the text holds (1 = all of it); the app shows it.
 * No Deno or Node APIs here, so the Node tests run it as-is.
 */

export type Method = 'pdf' | 'docx' | 'pptx' | 'text' | 'none';
export type Extracted = { method: Method; pages: number | null; body: string; coverage: number };

/** The parts of pdf.js's document proxy this reads (unpdf's getDocumentProxy returns one). */
export type PdfDoc = {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }>; cleanup?(): unknown }>;
  destroy?(): Promise<unknown>;
};
export type OpenPdf = (data: Uint8Array) => Promise<PdfDoc>;

export type ExtractOptions = {
  openPdf: OpenPdf;
  /** Stop once the text is this long (the model never sees more). */
  maxChars: number;
  /** Never read past this page of a PDF. */
  maxPages?: number;
};

const NONE = (pages: number | null = null): Extracted => ({ method: 'none', pages, body: '', coverage: 0 });
/** Biggest XML part inflated from a DOCX or PPTX (a guard against zip bombs). */
const MAX_PART_BYTES = 40 * 1024 * 1024;

export async function extractText(bytes: Uint8Array, fileName: string, opts: ExtractOptions): Promise<Extracted> {
  try {
    if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return await fromPdf(bytes, opts); // %PDF-
    if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return await fromOffice(bytes, opts); // PK♥♦ (a zip)
    if (/\.(txt|md|markdown|csv)$/i.test(fileName)) {
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return capped('text', null, tidy(raw), opts.maxChars);
    }
    return NONE();
  } catch {
    // A damaged, password-protected or unusual file: nothing to read. (The caller caches this.)
    return NONE();
  }
}

// ── PDF ─────────────────────────────────────────────────────────────────────────────────────

async function fromPdf(bytes: Uint8Array, opts: ExtractOptions): Promise<Extracted> {
  // pdf.js takes ownership of (detaches) the buffer it's given: hand it a copy.
  const pdf = await opts.openPdf(bytes.slice());
  try {
    const total = pdf.numPages;
    const last = Math.min(total, opts.maxPages ?? total);
    const pages: string[] = [];
    let length = 0;
    let read = 0;
    for (let n = 1; n <= last && length < opts.maxChars; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const text = tidy(items.map(itemText).join(''));
      page.cleanup?.();
      read = n;
      if (!text) continue;
      pages.push(text);
      length += text.length + 2;
    }
    const body = pages.join('\n\n');
    const coverage = total > 0 ? read / total : 1;
    return capped('pdf', total, body, opts.maxChars, coverage);
  } finally {
    await pdf.destroy?.();
  }
}

/** pdf.js text items carry `str` and `hasEOL`; marked-content items carry neither. */
function itemText(item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const { str, hasEOL } = item as { str?: unknown; hasEOL?: unknown };
  return typeof str === 'string' ? str + (hasEOL ? '\n' : '') : '';
}

// ── DOCX and PPTX ───────────────────────────────────────────────────────────────────────────

async function fromOffice(bytes: Uint8Array, opts: ExtractOptions): Promise<Extracted> {
  const zip = readZip(bytes);
  const word = zip.get('word/document.xml');
  if (word) {
    const xml = await inflate(bytes, word);
    return capped('docx', null, tidy(xmlText(xml, 'w')), opts.maxChars);
  }
  const slides = [...zip.keys()]
    .map((name) => ({ name, n: Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1]) }))
    .filter((s) => Number.isInteger(s.n))
    .sort((a, b) => a.n - b.n);
  if (!slides.length) return NONE();
  const texts: string[] = [];
  let length = 0;
  let read = 0;
  for (const slide of slides) {
    if (length >= opts.maxChars) break;
    const text = tidy(xmlText(await inflate(bytes, zip.get(slide.name)!), 'a'));
    read++;
    if (!text) continue;
    texts.push(text);
    length += text.length + 2;
  }
  return capped('pptx', slides.length, texts.join('\n\n'), opts.maxChars, read / slides.length);
}

/**
 * The text of a WordprocessingML (`w`) or DrawingML (`a`) part: what sits in <w:t>/<a:t>, a line
 * per paragraph, tabs and breaks kept. Deleted revisions (<w:delText>) and field codes are skipped.
 */
export function xmlText(xml: string, ns: 'w' | 'a'): string {
  const out: string[] = [];
  let inText = false;
  for (const m of xml.matchAll(/<(\/?)([A-Za-z0-9_]+:[A-Za-z0-9_]+|[A-Za-z0-9_]+)\b[^>]*?(\/?)>|([^<]+)/g)) {
    const [, closing, tag, selfClosing, chars] = m;
    if (chars !== undefined) {
      if (inText) out.push(decodeEntities(chars));
      continue;
    }
    if (tag === `${ns}:t`) inText = !closing && !selfClosing;
    else if (closing && tag === `${ns}:p`) out.push('\n');
    else if (!closing && (tag === `${ns}:tab`)) out.push('\t');
    else if (!closing && (tag === `${ns}:br` || tag === 'w:cr')) out.push('\n');
  }
  return out.join('');
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (_, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[e];
  });
}

type ZipEntry = { method: number; offset: number; compressedSize: number; size: number; encrypted: boolean };

/** The entries of a zip file, by name (central directory only; no zip64, which Office files under 25 MB never need). */
export function readZip(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error('bad zip directory');
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      encrypted: (view.getUint16(at + 8, true) & 1) === 1,
      method: view.getUint16(at + 10, true),
      compressedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** One zip entry's contents as text (stored or deflated), refusing anything over MAX_PART_BYTES. */
async function inflate(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  if (entry.encrypted || entry.size > MAX_PART_BYTES) throw new Error('unreadable part');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(entry.offset, true) !== 0x04034b50) throw new Error('bad zip entry');
  const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
  const data = bytes.slice(start, start + entry.compressedSize);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8) throw new Error('unsupported compression');
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PART_BYTES) {
      await reader.cancel();
      throw new Error('part too large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return new TextDecoder().decode(out);
}

// ── Shared ──────────────────────────────────────────────────────────────────────────────────

function startsWith(bytes: Uint8Array, magic: number[]) {
  return bytes.length >= magic.length && magic.every((b, i) => bytes[i] === b);
}

/**
 * Whitespace tidied, lines kept. Also drops what Postgres or JSON can't store: NUL and other
 * control characters, and lone UTF-16 surrogates (broken characters some PDFs produce).
 */
export function tidy(s: string): string {
  return s
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t  -​　]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Cuts text to the limit at a line or word break, scaling the coverage by what was cut. */
function capped(method: Method, pages: number | null, body: string, maxChars: number, coverage = 1): Extracted {
  if (body.length <= maxChars) return { method, pages, body, coverage: round(coverage) };
  let cut = body.lastIndexOf('\n', maxChars);
  if (cut < maxChars - 2000) cut = body.lastIndexOf(' ', maxChars);
  if (cut < maxChars - 2000) cut = maxChars;
  return { method, pages, body: body.slice(0, cut).trimEnd(), coverage: round((coverage * cut) / body.length) };
}

const round = (n: number) => Math.min(1, Math.max(0, Math.round(n * 1000) / 1000));
