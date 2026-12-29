// @vitest-environment node
// Every npm package the track takes, tried on one small file made here (TIMPU1S01). No file of a
// vendor or a person is used.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createCanvas, Image } from '@napi-rs/canvas';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { fileTypeFromBuffer } from 'file-type';
import { Parser } from 'htmlparser2';
import { imageDimensionsFromData } from 'image-dimensions';
import { parseOffice } from 'officeparser';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import PostalMime from 'postal-mime';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { PDF_ASSETS } from '../src/assets.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

// ---------- the files ----------

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const OOXML = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

function paragraph(text: string, style?: string): string {
  const props = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${props}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

/** A Word file: a heading, a paragraph with tracked changes and a table of 2 by 2. */
function wordFile(): Uint8Array {
  const row = (a: string, b: string) =>
    `<w:tr><w:tc>${paragraph(a)}</w:tc><w:tc>${paragraph(b)}</w:tc></w:tr>`;
  const body =
    paragraph('Price list', 'Heading1') +
    '<w:p><w:r><w:t xml:space="preserve">Valid from May. </w:t></w:r>' +
    '<w:del w:id="1" w:author="a"><w:r><w:delText>Removed words</w:delText></w:r></w:del>' +
    '<w:ins w:id="2" w:author="a"><w:r><w:t>Added words</w:t></w:r></w:ins></w:p>' +
    `<w:tbl><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>${row('Item', 'Price')}${row('Hose', '12.50')}</w:tbl>`;
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return zipSync({
    '[Content_Types].xml': strToU8(
      `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/word/document.xml" ContentType="${OOXML}.document.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="${OOXML}.styles+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/styles.xml': strToU8(
      `${XML}<w:styles ${w}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`,
    ),
    'word/document.xml': strToU8(`${XML}<w:document ${w}><w:body>${body}</w:body></w:document>`),
  });
}

/** 320 characters in 8 lines, in Helvetica, which the file does not embed. */
const PDF_LINES = Array.from(
  { length: 8 },
  (_, i) => `Line ${i + 1}: forty characters of plain text..`,
);
const PDF_CODED = 'Coded';

/** A PDF of one page, written by hand. Its second font needs a character map of pdf.js. */
function pdfFile(): Uint8Array {
  const hex = [...PDF_CODED].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  const content =
    PDF_LINES.map((l, i) => `BT /F1 12 Tf 40 ${360 - i * 20} Td (${l}) Tj ET`).join('\n') +
    `\nBT /F2 12 Tf 40 180 Td <${hex}> Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H ' +
      '/DescendantFonts [7 0 R] >>',
    '<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 ' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> ' +
      '/FontDescriptor 8 0 R >>',
    '<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 4 /FontBBox [0 -200 1000 900] ' +
      '/ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>',
  ];
  let out = '%PDF-1.7\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return strToU8(out);
}

const TABLE_HTML =
  '<html><body><p>Hello &amp; welcome</p><table><tr><td>Item</td><td>Qty</td></tr>' +
  '<tr><td>Hose</td><td>3</td></tr></table></body></html>';

function emailFile(): string {
  return [
    'From: Sender <sender@example.com>',
    'To: reader@example.com',
    'Subject: =?UTF-8?Q?Order_f=C3=B6r_May?=',
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="outer"',
    '',
    '--outer',
    'Content-Type: multipart/alternative; boundary="inner"',
    '',
    '--inner',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Plain body',
    '--inner',
    'Content-Type: text/html; charset=utf-8',
    '',
    TABLE_HTML,
    '--inner--',
    '--outer',
    'Content-Type: text/plain; name="note.txt"',
    'Content-Disposition: attachment; filename="note.txt"',
    'Content-Transfer-Encoding: base64',
    '',
    'QXR0YWNoZWQ=',
    '--outer--',
    '',
  ].join('\r\n');
}

/** Each cell of each table row, and all text, of markup read by htmlparser2. */
function readMarkup(markup: string, xmlMode: boolean) {
  const rows: string[][] = [];
  let text = '';
  let cell: string | null = null;
  const parser = new Parser(
    {
      onopentag(name) {
        if (name === 'tr' || name === 'w:tr') rows.push([]);
        if (name === 'td' || name === 'w:tc') cell = '';
      },
      ontext(t) {
        text += t;
        if (cell !== null) cell += t;
      },
      onclosetag(name) {
        if (name === 'td' || name === 'w:tc') {
          rows.at(-1)?.push(cell ?? '');
          cell = null;
        }
      },
    },
    { xmlMode },
  );
  parser.end(markup);
  return { rows, text };
}

// ---------- each package does its job ----------

describe('officeparser', () => {
  it('reads a Word file, with text recognition off and tesseract.js not installed', async () => {
    const ast = await parseOffice(Buffer.from(wordFile()), { fileType: 'docx', ocr: false });
    expect(ast.content.map((n) => n.type)).toEqual(['heading', 'paragraph', 'table']);
    const [heading, para, table] = ast.content;
    expect(heading?.text).toBe('Price list');
    expect(para?.text).toBe('Valid from May. Added words');
    const cells = table?.children?.map((row) => row.children?.map((cell) => cell.text));
    expect(cells).toEqual([
      ['Item', 'Price'],
      ['Hose', '12.50'],
    ]);
    const lock = readFileSync(new URL('../../../pnpm-lock.yaml', import.meta.url), 'utf8');
    expect(lock).not.toMatch(/^ +tesseract\.js(-core)?@/m);
    const store = readdirSync(new URL('../../../node_modules/.pnpm/', import.meta.url));
    expect(store.filter((name) => name.startsWith('tesseract.js'))).toEqual([]);
  });
});

describe('pdfjs-dist with @napi-rs/canvas', () => {
  afterEach(() => vi.restoreAllMocks());

  it('has its data folders, as paths ending in a slash', () => {
    for (const folder of [
      PDF_ASSETS.standardFontDataUrl,
      PDF_ASSETS.cMapUrl,
      PDF_ASSETS.wasmUrl,
      PDF_ASSETS.iccUrl,
    ]) {
      expect(folder.endsWith('/')).toBe(true);
      expect(existsSync(folder) && readdirSync(folder).length > 0, folder).toBe(true);
    }
  });

  it('reads the text of a PDF and draws its page with those folders', async () => {
    // pdf.js warns through console.warn when a font or a character map cannot be loaded.
    const warn = vi.spyOn(console, 'warn');
    const task = getDocument({ data: pdfFile(), ...PDF_ASSETS, disableFontFace: true });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const items = content.items.flatMap((item) => ('str' in item && item.str ? [item] : []));
    expect(items.map((item) => item.str)).toEqual([...PDF_LINES, PDF_CODED]);
    expect(items[0]?.transform.slice(4)).toEqual([40, 360]);

    const viewport = page.getViewport({ scale: 1 });
    const canvas = createCanvas(viewport.width, viewport.height);
    const context = canvas.getContext('2d');
    await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
    const dark = (y: number, height: number) => {
      const { data } = context.getImageData(0, y, canvas.width, height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 128) count++;
      return count;
    };
    expect([canvas.width, canvas.height]).toEqual([300, 400]);
    expect(dark(25, 180)).toBeGreaterThan(500); // the 8 lines, in the font of standard_fonts/
    expect(dark(300, 90)).toBe(0); // nothing below the text
    await task.destroy();
    expect(warn.mock.calls).toEqual([]);
  });
});

describe('pictures: @napi-rs/canvas and image-dimensions', () => {
  it.each(['png', 'jpeg', 'webp', 'gif', 'avif'] as const)(
    'makes a picture in %s, decodes it at once and reads its size from the header',
    async (format) => {
      const source = createCanvas(64, 40);
      const paint = source.getContext('2d');
      paint.fillStyle = '#ffffff';
      paint.fillRect(0, 0, 64, 40);
      paint.fillStyle = '#000000';
      paint.fillRect(0, 0, 32, 40);
      const encode = {
        png: () => source.encode('png'),
        jpeg: () => source.encode('jpeg', 90),
        webp: () => source.encode('webp', 90),
        gif: () => source.encode('gif'),
        avif: () => source.encode('avif'),
      };
      const bytes = await encode[format]();

      expect((await fileTypeFromBuffer(bytes))?.ext).toBe(format === 'jpeg' ? 'jpg' : format);
      expect(imageDimensionsFromData(bytes)).toMatchObject({ width: 64, height: 40 });

      const image = new Image();
      image.src = bytes;
      expect([image.width, image.height]).toEqual([64, 40]); // no wait: decoded already
      const target = createCanvas(64, 40);
      const drawn = target.getContext('2d');
      drawn.drawImage(image, 0, 0);
      expect(drawn.getImageData(10, 20, 1, 1).data[0]).toBeLessThan(64);
      expect(drawn.getImageData(50, 20, 1, 1).data[0]).toBeGreaterThan(192);
    },
  );
});

describe('file-type, fflate, htmlparser2 and postal-mime', () => {
  it('tells the kind of a Word file and of a PDF from their bytes', async () => {
    expect((await fileTypeFromBuffer(wordFile()))?.ext).toBe('docx');
    expect((await fileTypeFromBuffer(pdfFile()))?.ext).toBe('pdf');
  });

  it('opens a zip and reads its XML in XML mode', () => {
    const entries = unzipSync(wordFile());
    expect(Object.keys(entries)).toContain('word/document.xml');
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(readMarkup(xml, true).rows).toEqual([
      ['Item', 'Price'],
      ['Hose', '12.50'],
    ]);
  });

  it('reads an e-mail: subject, both bodies, the attachment and the HTML table', async () => {
    const email = await PostalMime.parse(emailFile());
    expect(email.subject).toBe('Order för May');
    expect(email.text?.trim()).toBe('Plain body');
    const attachment = email.attachments[0];
    expect(attachment).toMatchObject({ filename: 'note.txt', mimeType: 'text/plain' });
    expect(new TextDecoder().decode(attachment?.content as ArrayBuffer)).toBe('Attached');
    const html = readMarkup(email.html ?? '', false);
    expect(html.text).toContain('Hello & welcome');
    expect(html.rows).toEqual([
      ['Item', 'Qty'],
      ['Hose', '3'],
    ]);
  });
});
