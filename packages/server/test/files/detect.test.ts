// The attachment types and the check of an upload's first bytes (step T03S15; design part 3,
// section 4.4): every allowed type is found by its bytes, a renamed program never passes, the ZIP
// containers are told apart when their first bytes name the format, text is UTF-8 without NUL,
// and file names lose path parts and control characters.
import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_TYPES,
  attachmentType,
  cleanFileName,
  detectType,
  MAX_ATTACHMENT_BYTES,
  MAX_FILE_NAME,
  nameFitsType,
} from '../../src/files/detect.ts';

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const cat = (...parts: (Uint8Array | number[])[]): Uint8Array => {
  const out: number[] = [];
  for (const p of parts) out.push(...p);
  return new Uint8Array(out);
};
const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];

/** A ZIP archive of stored (uncompressed) entries: local headers and data, nothing else. */
function zipOf(entries: [string, string][]): Uint8Array {
  return cat(
    ...entries.map(([name, text]) => {
      const nameBytes = enc(name);
      const data = enc(text);
      return cat(
        [0x50, 0x4b, 0x03, 0x04],
        u16(20),
        u16(0),
        u16(0), // stored
        u16(0),
        u16(0),
        u32(0), // the CRC is not read by the check
        u32(data.length),
        u32(data.length),
        u16(nameBytes.length),
        u16(0),
        nameBytes,
        data,
      );
    }),
  );
}

const contentTypes = (part: string, type: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="${part}" ContentType="${type}"/></Types>`;

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const ODT_TYPE = 'application/vnd.oasis.opendocument.text';
const ODS_TYPE = 'application/vnd.oasis.opendocument.spreadsheet';

const DOCX = zipOf([
  [
    '[Content_Types].xml',
    contentTypes(
      '/word/document.xml',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    ),
  ],
  ['word/document.xml', '<w:document/>'],
]);
const XLSX = zipOf([
  [
    '[Content_Types].xml',
    contentTypes(
      '/xl/workbook.xml',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    ),
  ],
  ['xl/workbook.xml', '<workbook/>'],
]);
const PPTX = zipOf([
  [
    '[Content_Types].xml',
    contentTypes(
      '/ppt/presentation.xml',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    ),
  ],
  ['ppt/presentation.xml', '<p:presentation/>'],
]);
const ODT = zipOf([
  ['mimetype', ODT_TYPE],
  ['content.xml', '<office:document-content/>'],
]);
const ODS = zipOf([
  ['mimetype', ODS_TYPE],
  ['content.xml', '<office:document-content/>'],
]);
const ZIP = zipOf([['notes/readme.txt', 'hello']]);

const SAMPLES: Record<string, Uint8Array> = {
  'application/pdf': enc(
    '%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n',
  ),
  'image/png': cat(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    [0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52],
    [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89],
  ),
  'image/jpeg': cat(
    [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10],
    enc('JFIF'),
    [0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00],
  ),
  'image/gif': cat(enc('GIF89a'), [1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff]),
  'image/webp': cat(enc('RIFF'), u32(26), enc('WEBPVP8L'), u32(13), [0x2f, 0, 0, 0, 0, 0, 0]),
  'text/plain': enc('Grüße aus Köln, ½ € \u2014 plain text\n'),
  'text/csv': enc('name,amount\n"Müller, A.",12.50\n'),
  [DOCX_TYPE]: DOCX,
  [XLSX_TYPE]: XLSX,
  [PPTX_TYPE]: PPTX,
  [ODT_TYPE]: ODT,
  [ODS_TYPE]: ODS,
  'application/zip': ZIP,
};

/** A Windows program (`MZ`, the DOS header) and a Linux one (ELF). */
const EXE = cat(
  [0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00, 0x00],
  [0xb8, 0, 0, 0, 0, 0, 0, 0, 0x40, 0, 0, 0, 0, 0, 0, 0],
  new Array(28).fill(0),
  u32(0x80),
  new Array(64).fill(0),
  enc('PE'),
  [0, 0, 0x4c, 0x01],
);
const ELF = cat([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0], new Array(56).fill(0));

describe('ATTACHMENT_TYPES', () => {
  it('holds the thirteen types of the design with their extensions', () => {
    expect(ATTACHMENT_TYPES.map((t) => t.contentType)).toEqual(Object.keys(SAMPLES));
    expect(attachmentType('IMAGE/JPEG; q=1')?.extensions).toEqual(['jpg', 'jpeg']);
    expect(attachmentType('application/x-msdownload')).toBeUndefined();
    expect(nameFitsType('Scan.JPG', 'image/jpeg')).toBe(true);
    expect(nameFitsType('scan.png', 'image/jpeg')).toBe(false);
    expect(nameFitsType('README', 'text/plain')).toBe(false);
    expect(MAX_ATTACHMENT_BYTES).toBe(26_214_400);
  });
});

describe('detectType', () => {
  for (const [type, bytes] of Object.entries(SAMPLES)) {
    it(`finds ${type} in its first bytes`, async () => {
      expect(await detectType(bytes, type, { whole: true })).toBe(type);
    });
  }

  it('never passes a renamed program, whatever type it claims', async () => {
    for (const program of [EXE, ELF]) {
      for (const type of Object.keys(SAMPLES)) {
        expect(await detectType(program, type), type).toBeNull();
      }
    }
  });

  it('refuses the bytes of one allowed type claimed as another', async () => {
    expect(await detectType(SAMPLES['image/png'] as Uint8Array, 'application/pdf')).toBeNull();
    expect(await detectType(SAMPLES['image/png'] as Uint8Array, 'image/jpeg')).toBeNull();
    expect(await detectType(SAMPLES['application/pdf'] as Uint8Array, 'image/png')).toBeNull();
    expect(await detectType(SAMPLES['image/gif'] as Uint8Array, 'image/webp')).toBeNull();
    expect(await detectType(DOCX, XLSX_TYPE)).toBeNull();
    expect(await detectType(XLSX, PPTX_TYPE)).toBeNull();
    expect(await detectType(ODT, ODS_TYPE)).toBeNull();
    expect(await detectType(ODS, DOCX_TYPE)).toBeNull();
    expect(
      await detectType(SAMPLES['application/pdf'] as Uint8Array, 'application/zip'),
    ).toBeNull();
    expect(await detectType(ZIP, 'image/png')).toBeNull();
  });

  it('lets the claimed container stand when the first bytes show only a ZIP', async () => {
    expect(await detectType(ZIP, DOCX_TYPE)).toBe(DOCX_TYPE);
    expect(await detectType(ZIP, ODS_TYPE)).toBe(ODS_TYPE);
    // Any ZIP is a ZIP.
    expect(await detectType(DOCX, 'application/zip')).toBe('application/zip');
  });

  it('takes as text only valid UTF-8 without a NUL byte', async () => {
    expect(await detectType(enc('a\u0000b'), 'text/plain')).toBeNull();
    expect(
      await detectType(new Uint8Array([0x61, 0xc3, 0x28]), 'text/csv', { whole: true }),
    ).toBeNull();
    expect(await detectType(new Uint8Array([0xff, 0xfe, 0x61, 0x00]), 'text/plain')).toBeNull();
    expect(await detectType(new Uint8Array(0), 'text/plain', { whole: true })).toBeNull();
    // A character cut by the end of the first bytes is no fault; at the end of the file it is.
    const cut = enc('Grüße').slice(0, 3);
    expect(await detectType(cut, 'text/plain')).toBe('text/plain');
    expect(await detectType(cut, 'text/plain', { whole: true })).toBeNull();
  });

  it('judges only the first 4,096 bytes', async () => {
    const text = cat(enc('x'.repeat(4096)), [0]);
    expect(await detectType(text, 'text/plain')).toBe('text/plain');
  });

  it('answers null for a claimed type that is no attachment type', async () => {
    expect(await detectType(EXE, 'application/x-msdownload')).toBeNull();
    expect(await detectType(enc('<html></html>'), 'text/html')).toBeNull();
  });
});

describe('cleanFileName', () => {
  it('keeps the last part of a path only', () => {
    expect(cleanFileName('C:\\Users\\me\\report.pdf')).toBe('report.pdf');
    expect(cleanFileName('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(cleanFileName('a/b/')).toBe('');
    expect(cleanFileName('..')).toBe('');
  });

  it('drops control characters and marks that reorder text', () => {
    expect(cleanFileName('in\u0000voice\n\r\t.pdf')).toBe('invoice.pdf');
    expect(cleanFileName('evil\u202Efdp.exe')).toBe('evilfdp.exe');
    expect(cleanFileName('a\u0085b\u007f.txt')).toBe('ab.txt');
  });

  it('trims spaces and dots at the ends and keeps the rest of the name', () => {
    expect(cleanFileName('  .hidden notes.txt. ')).toBe('hidden notes.txt');
    expect(cleanFileName('Résumé \u2013 2026.docx')).toBe('Résumé \u2013 2026.docx');
  });

  it('keeps at most 255 characters and the extension of a long name', () => {
    const long = `${'é'.repeat(300)}.xlsx`;
    const clean = cleanFileName(long);
    expect(Array.from(clean)).toHaveLength(MAX_FILE_NAME);
    expect(clean.endsWith('.xlsx')).toBe(true);
    const emoji = cleanFileName(`${'😀'.repeat(300)}.txt`);
    expect(Array.from(emoji)).toHaveLength(MAX_FILE_NAME);
    expect(emoji.endsWith('😀.txt')).toBe(true);
    // An extension whose lower case is longer than itself is kept as written.
    const dotted = cleanFileName(`${'a'.repeat(300)}.İ`);
    expect(Array.from(dotted)).toHaveLength(MAX_FILE_NAME);
    expect(dotted.endsWith('a.İ')).toBe(true);
  });
});
