// @vitest-environment node
// The kind of a document (design 10.1, "Kind") on kind.ts itself, and what `readDocument` answers
// before and besides reading.
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeText, kindOf } from '../src/kind.ts';
import { readDocument } from '../src/read.ts';
import { documentBytes, madeUpDocuments } from '../src/testing/index.ts';
import type { DocResume, ReaderRunner } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

const utf8 = (text: string) => new TextEncoder().encode(text);
/** Each character is one byte. */
const latin1 = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));
const utf16 = (text: string, little: boolean) => {
  const bytes = new DataView(new ArrayBuffer(2 * text.length + 2));
  bytes.setUint16(0, 0xfeff, little);
  for (let i = 0; i < text.length; i++) bytes.setUint16(2 * i + 2, text.charCodeAt(i), little);
  return new Uint8Array(bytes.buffer);
};
/** An ISO media file: its first box names the brand. */
const brand = (name: string) => latin1(`\0\0\0\x18ftyp${name}\0\0\0\0${name}${name}\0\0\0\x08free`);
const office = (type: string, part: string) =>
  zipSync({
    '[Content_Types].xml': utf8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}.main+xml"/></Types>`,
    ),
    [part]: utf8('<x/>'),
  });
const madeUp = (ending: string) => {
  const document = madeUpDocuments().find(({ file }) => file.endsWith(ending));
  if (!document) throw new Error(`no document ${ending}`);
  return documentBytes(document);
};

const format = (name: string) => ({ format: name });
const UNKNOWN = { code: 'unknown_format' };

describe('the kind of a document', () => {
  it.each<[string, Uint8Array, object]>([
    ['PDF', madeUp('.pdf'), format('pdf')],
    [
      'PDF after a byte order mark',
      Uint8Array.of(0xef, 0xbb, 0xbf, ...madeUp('.pdf')),
      format('pdf'),
    ],
    ['Word', madeUp('.docx'), format('docx')],
    ['a small Word file', office('wordprocessingml.document', 'word/document.xml'), format('docx')],
    ['JPEG', madeUp('.jpg'), format('image')],
    ['PNG', madeUp('.png'), format('image')],
    ['WebP', madeUp('.webp'), format('image')],
    ['GIF', latin1('GIF89a\x01\0\x01\0\0\0\0;'), format('image')],
    ['HEIC', brand('heic'), { code: 'heic' }],
    ['HEIF', brand('mif1'), { code: 'heic' }],
    ['AVIF', brand('avif'), UNKNOWN],
    ['TIFF', latin1('II*\0\x08\0\0\0\0\0\0\0'), UNKNOWN],
    ['a spreadsheet', office('spreadsheetml.sheet', 'xl/workbook.xml'), UNKNOWN],
    ['a zip', zipSync({ 'a.txt': utf8('a') }), UNKNOWN],
    ['an old .doc', latin1(`\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1${'\0'.repeat(600)}`), UNKNOWN],
    ['RTF, which is letters only', utf8('{\\rtf1\\ansi Hello}'), UNKNOWN],
    ['bytes without a name', latin1('\x01\x9f\x02\x88\x03\x04\xfe\x05'), UNKNOWN],
  ])('%s', async (_name, bytes, kind) => {
    expect(await kindOf(bytes)).toEqual(kind);
    // The bytes win over what the caller believes.
    expect(await kindOf(bytes, 'text')).toEqual(kind);
  });

  it.each([
    ['<!DOCTYPE html>\n<html><body>a</body></html>', 'html'],
    ['\n  <TABLE border=1><tr><td>a</td></tr></TABLE>', 'html'],
    ['<!-- saved from a page --><p>a</p>', 'html'],
    ['<p>a</p>', 'html'],
    ['<?xml version="1.0" encoding="utf-8"?>\n<html lang="en"></html>', 'html'],
    ['<?xml version="1.0"?>\n<prices></prices>', 'text'],
    ['<kim@example.com> wrote', 'text'],
    ['\ufeff%PDF is a kind of file', 'text'],
    ['<name> goes here', 'text'],
    ['2 < 3 <p>', 'text'],
    ['From: Kim <kim@example.com>\r\nSubject: Hose\r\n\r\nHello', 'eml'],
    ['received: from a\n\tby b; Mon\nX-Mark: 1\n\nHello', 'eml'],
    ['Subject: Hose\rMIME-Version: 1.0\r\rHello', 'eml'],
    [`ARC-Seal: ${'a'.repeat(200)}\n`.repeat(100).concat('From: a@example.com\n\nHello'), 'eml'],
    [`From: a@example.com\nTo: ${'b@example.com, '.repeat(6_000)}\n\nHello`, 'eml'],
    ['Subject: Hose\n\nFrom: a line of the text', 'text'],
    ['From: Monday we are open again.\nSee you then', 'text'],
    ['Name: Kim\nCity: Lund', 'text'],
    ['Price list', 'text'],
    // `file-type` alone calls these a picture, a picture, a model and a sound.
    ['BMW parts\nBrake 20', 'text'],
    ['GIFT CARDS\n10 or 20', 'text'],
    ['solid oak table', 'text'],
    ['ID3 is the name of a model', 'text'],
  ])('of the text %j without a hint', async (text, kind) => {
    expect(await kindOf(utf8(text))).toEqual(format(kind));
    for (const hint of ['text', 'html', 'eml'] as const) {
      expect(await kindOf(utf8(text), hint)).toEqual(format(hint));
    }
  });

  it('of a text with NUL bytes hangs on its mark', async () => {
    for (const little of [true, false]) {
      expect(await kindOf(utf16('<p>å</p>', little))).toEqual(format('html'));
      expect(await kindOf(utf16('a\0b', little), 'text')).toEqual(UNKNOWN);
      expect(await kindOf(utf16('Price', little).subarray(2), 'text')).toEqual(UNKNOWN);
    }
    expect(await kindOf(utf8('\ufeffFrom: a@example.com\n\nHello'))).toEqual(format('eml'));
    expect(await kindOf(utf8('a\0b'), 'eml')).toEqual(UNKNOWN);
    expect(await kindOf(utf8(`${'a'.repeat(100_000)}\0`))).toEqual(UNKNOWN);
  });

  it('is found for every made-up document', async () => {
    for (const document of madeUpDocuments()) {
      const kind = await kindOf(documentBytes(document), document.hint);
      expect(kind, document.id).toEqual(format(document.format));
    }
  });
});

describe('the encoding of a text', () => {
  it('is the one of its mark, else UTF-8, else windows-1252, which is a guess', () => {
    const text = 'Smörgås 5 €';
    expect(decodeText(utf8(text))).toEqual({ text });
    expect(decodeText(utf8(`\ufeff${text}`))).toEqual({ text });
    expect(decodeText(utf16(text, true))).toEqual({ text });
    expect(decodeText(utf16(text, false))).toEqual({ text });
    expect(decodeText(latin1('Sm\xf6rg\xe5s 5 \x80'))).toEqual({ text, guessed: 'windows-1252' });
  });

  it('is a guess too when the text is not whole in the encoding of its mark', () => {
    expect(decodeText(latin1('\xef\xbb\xbfa\xe5b'))).toEqual({
      text: 'a\ufffdb',
      guessed: 'utf-8',
    });
    const half = utf16('ab', true).subarray(0, 5);
    expect(decodeText(half)).toEqual({ text: 'a\ufffd', guessed: 'utf-16le' });
  });
});

describe('readDocument', () => {
  /** Fails the test when a process is asked for. */
  const none: ReaderRunner = {
    start() {
      throw new Error('a process was started');
    },
  };
  const bytes = utf8('Price list\n\nHose 5');
  const resume = { v: 1, page: 2, pages: 3, ended: 0, cells: 0 } satisfies DocResume;

  it('answers without a process for an aborted signal, no bytes and too many', async () => {
    const signal = AbortSignal.abort();
    const empty = new Uint8Array();
    const limits = { maxBytes: bytes.length - 1 };
    const answers = [
      await readDocument({ bytes: empty, signal }, none),
      await readDocument({ bytes: empty, limits }, none),
      await readDocument({ bytes, limits }, none),
      await readDocument({ bytes, resume: { v: 1, page: 'two' } }, none),
      await readDocument({ bytes, resume: { ...resume, rest: 'a'.repeat(16_400) } }, none),
    ];
    expect(answers).toEqual(
      ['time', 'empty', 'too_large', 'corrupt', 'corrupt'].map((code) => ({ ok: false, code })),
    );
  });

  it('keeps a default for a limit that is given as undefined', async () => {
    const read = readDocument({ bytes, limits: { maxBytes: undefined } }, none);
    await expect(read).rejects.toThrow('a process was started');
    const large = new Uint8Array(26_214_401);
    const answer = await readDocument({ bytes: large, limits: { maxBytes: undefined } }, none);
    expect(answer).toEqual({ ok: false, code: 'too_large' });
  });

  it('reads a text; a text has no calls to go on from', { timeout: SPAWN_TIMEOUT }, async () => {
    const [text, again] = await Promise.all([
      readDocument({ bytes, limits: { maxBytes: bytes.length } }, nodeRunner()),
      readDocument({ bytes, resume }, nodeRunner()),
    ]);
    expect(text).toEqual({
      ok: true,
      document: {
        format: 'text',
        pages: [{ page: 1, kind: 'text', width: 0, height: 0 }],
        lines: [
          { line: 1, page: 1, text: 'Price list', role: 'text' },
          { line: 2, page: 1, text: 'Hose 5', role: 'text' },
        ],
        tables: [],
        attachments: [],
        notices: [],
      },
      resume: null,
    });
    expect(again).toEqual({ ok: false, code: 'corrupt' });
  });
});
