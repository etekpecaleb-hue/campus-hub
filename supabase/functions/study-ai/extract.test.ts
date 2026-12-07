import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { getDocumentProxy } from 'unpdf';

import { extractText, readZip, tidy, xmlText, type OpenPdf } from './extract.ts';

const realPdf: OpenPdf = (data) => getDocumentProxy(data, { verbosity: 0 });
const enc = new TextEncoder();

/** A real (tiny) PDF with one line of Helvetica text per page, xref offsets and all. */
function makePdf(pages: string[]): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  pages.forEach((text, i) => {
    const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc.encode(out);
}

/** A fake pdf.js document that counts the pages it was asked for. */
function countingPdf(pages: string[]) {
  const asked: number[] = [];
  const open: OpenPdf = async () => ({
    numPages: pages.length,
    getPage: async (n) => {
      asked.push(n);
      return { getTextContent: async () => ({ items: [{ str: pages[n - 1], hasEOL: true }, { type: 'beginMarkedContent' }] }) };
    },
  });
  return { open, asked };
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const deflateRaw = async (data: Uint8Array) =>
  new Uint8Array(await new Response(new Blob([data.slice()]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

/** A zip file the way Office writes one: deflated (or stored) entries and a central directory. */
async function makeZip(files: Record<string, string>, opts: { store?: boolean; claimSize?: Record<string, number> } = {}) {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const data = opts.store ? raw : await deflateRaw(raw);
    const nameBytes = enc.encode(name);
    const method = opts.store ? 0 : 8;
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc32(raw), true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc32(raw), true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, opts.claimSize?.[name] ?? raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, centrals.reduce((n, c) => n + c.length, 0), true);
  ev.setUint32(16, offset, true);
  return concat([...locals, ...centrals, end]);
}

const DOCX_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
  '<w:p><w:r><w:t>Stacks &amp; queues</w:t></w:r></w:p>' +
  '<w:p><w:r><w:t xml:space="preserve">A stack is </w:t></w:r><w:r><w:t>LIFO.</w:t><w:tab/><w:t>Push</w:t><w:br/><w:t>Pop</w:t></w:r></w:p>' +
  '<w:p><w:del><w:r><w:delText>words someone deleted</w:delText></w:r></w:del><w:r><w:t>Caf&#233; &#x2014; done</w:t></w:r></w:p>' +
  '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
  '</w:body></w:document>';

const slide = (text: string) =>
  `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p><a:p><a:r><a:t>more</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;

const OPTS = { openPdf: realPdf, maxChars: 240_000 };

describe('study-ai text extraction: PDF', () => {
  test('reads every page of a real PDF through pdf.js', async () => {
    const got = await extractText(makePdf(['Define a stack and give two uses.', 'A queue is first in, first out.']), 'rsu/u/notes.pdf', OPTS);
    assert.equal(got.method, 'pdf');
    assert.equal(got.pages, 2);
    assert.equal(got.coverage, 1);
    assert.match(got.body, /Define a stack and give two uses\./);
    assert.match(got.body, /A queue is first in, first out\./);
    assert.ok(got.body.indexOf('Define') < got.body.indexOf('queue'), 'pages stay in order');
  });

  test('the file it was given is left intact (pdf.js gets a copy)', async () => {
    const bytes = makePdf(['Page one text.']);
    const before = bytes.byteLength;
    await extractText(bytes, 'a.pdf', OPTS);
    assert.equal(bytes.byteLength, before);
    assert.equal((await extractText(bytes, 'a.pdf', OPTS)).method, 'pdf');
  });

  test('a long PDF stops being read once there is enough text, and says how much it covers', async () => {
    const pages = Array.from({ length: 100 }, (_, i) => `Page ${i + 1}. ${'Operating systems schedule processes. '.repeat(26)}`);
    const pdf = countingPdf(pages);
    const got = await extractText(enc.encode('%PDF-1.7 …'), 'book.pdf', { openPdf: pdf.open, maxChars: 5000 });
    assert.ok(pdf.asked.length <= 6, `read ${pdf.asked.length} pages`);
    assert.ok(got.body.length <= 5000);
    assert.equal(got.pages, 100);
    assert.ok(got.coverage > 0 && got.coverage <= 0.06, String(got.coverage));
    assert.match(got.body, /^Page 1\./);
  });

  test('never past the page limit', async () => {
    const pdf = countingPdf(Array.from({ length: 50 }, (_, i) => `Page ${i + 1} text.`));
    const got = await extractText(enc.encode('%PDF-1.7'), 'a.pdf', { openPdf: pdf.open, maxChars: 240_000, maxPages: 10 });
    assert.deepEqual(pdf.asked, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(got.coverage, 0.2);
  });

  test('a damaged PDF has no text (and doesn’t throw)', async () => {
    const got = await extractText(enc.encode('%PDF-1.4\nthis is not really a pdf'), 'broken.pdf', OPTS);
    assert.deepEqual(got, { method: 'none', pages: null, body: '', coverage: 0 });
  });
});

describe('study-ai text extraction: Word and PowerPoint', () => {
  test('a DOCX gives its paragraphs, tabs and line breaks, without deleted revisions', async () => {
    for (const store of [false, true]) {
      const zip = await makeZip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': DOCX_XML }, { store });
      const got = await extractText(zip, 'rsu/u/notes.docx', OPTS);
      assert.equal(got.method, 'docx');
      assert.equal(got.body, 'Stacks & queues\nA stack is LIFO. Push\nPop\nCafé — done\nCell');
      assert.equal(got.coverage, 1);
    }
  });

  test('a PPTX gives its slides in order (slide 2 before slide 10)', async () => {
    const zip = await makeZip({
      'ppt/presentation.xml': '<p:presentation/>',
      'ppt/slides/slide10.xml': slide('Ten'),
      'ppt/slides/slide1.xml': slide('One'),
      'ppt/slides/slide2.xml': slide('Two'),
      'ppt/slides/_rels/slide1.xml.rels': '<Relationships/>',
    });
    const got = await extractText(zip, 'deck.pptx', OPTS);
    assert.equal(got.method, 'pptx');
    assert.equal(got.pages, 3);
    assert.equal(got.body, 'One\nmore\n\nTwo\nmore\n\nTen\nmore');
  });

  test('a zip part claiming to be huge is not inflated', async () => {
    const zip = await makeZip({ 'word/document.xml': DOCX_XML }, { claimSize: { 'word/document.xml': 50 * 1024 * 1024 } });
    assert.equal((await extractText(zip, 'bomb.docx', OPTS)).method, 'none');
  });

  test('the zip directory is read without trusting the file name', async () => {
    const zip = await makeZip({ 'a.txt': 'x', 'word/document.xml': DOCX_XML });
    assert.deepEqual([...readZip(zip).keys()], ['a.txt', 'word/document.xml']);
    assert.equal((await extractText(zip, 'renamed.pdf', OPTS)).method, 'docx');
  });

  test('xml text keeps only what is inside text runs', () => {
    assert.equal(xmlText('<a:p><a:r><a:rPr lang="en"/><a:t>x &lt; y</a:t></a:r></a:p><a:p><a:fld><a:t>2</a:t></a:fld></a:p>', 'a'), 'x < y\n2\n');
  });
});

describe('study-ai text extraction: everything else', () => {
  test('old Office files, photos and unknown files have no text', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const doc = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    for (const [bytes, name] of [[png, 'scan.png'], [doc, 'old.doc'], [enc.encode('PK not a zip'), 'x.docx']] as const) {
      assert.equal((await extractText(bytes, name, OPTS)).method, 'none', name);
    }
  });

  test('plain text files are read as they are, and long text is cut at a line break', async () => {
    const got = await extractText(enc.encode('Line one.\r\nLine two.\n\n\n\nLine three.'), 'notes.txt', OPTS);
    assert.deepEqual(got, { method: 'text', pages: null, body: 'Line one.\nLine two.\n\nLine three.', coverage: 1 });
    const long = Array.from({ length: 4000 }, (_, i) => `Line ${i} of the notes.`).join('\n');
    const cut = await extractText(enc.encode(long), 'notes.txt', { ...OPTS, maxChars: 20_000 });
    assert.ok(cut.body.length <= 20_000 && cut.body.endsWith('of the notes.'));
    assert.ok(cut.coverage > 0.2 && cut.coverage < 0.3, String(cut.coverage));
  });

  test('characters Postgres and JSON can’t store are dropped', () => {
    assert.equal(tidy('a\u0000b\u0007c \uD800 d\uDC00 e 😀\t f'), 'abc d e 😀 f');
  });
});
