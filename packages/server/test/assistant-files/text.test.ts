// The reading of plain text for the assistant (TAS9 design D13): encodings, line ends, the end of
// a file that is missing.
import { describe, expect, it } from 'vitest';
import { readText, TEXT_READ_BYTES } from '../../src/assistant/files/text.ts';

const read = (bytes: Uint8Array, complete = true) => {
  const content = readText(bytes, complete);
  if (content.kind !== 'text') throw new Error(content.kind);
  return { ...content, texts: content.lines.map((line) => line.text) };
};

const bytes = (...parts: (string | number[])[]): Buffer =>
  Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p) : Buffer.from(p))));

describe('encodings', () => {
  const text = 'Räksmörgås € \u{1F600}';

  it('reads UTF-8 and UTF-16 by the byte order mark, and UTF-8 without one', () => {
    const le = Buffer.from(`\uFEFF${text}`, 'utf16le');
    const be = Buffer.from(le).swap16();
    for (const file of [bytes(text), bytes([0xef, 0xbb, 0xbf], text), le, be]) {
      expect(read(file).texts).toEqual([text]);
    }
  });

  it('reads what is no UTF-8 as Windows-1252', () => {
    expect(read(bytes([0x93, 0x52, 0xe4, 0x6b, 0x94, 0x20, 0x80])).texts).toEqual(['“Räk” €']);
  });

  it('refuses a NUL character', () => {
    for (const file of [bytes('a\0b'), Buffer.from('\uFEFFa\0', 'utf16le')]) {
      expect(readText(file, true)).toEqual({ kind: 'other', code: 'damaged' });
    }
  });
});

describe('lines', () => {
  it('end at CR LF, LF or CR, numbered from 1 on page 1', () => {
    const content = read(bytes('a\r\nb\nc\rd\n\ne\n'));
    expect(content.texts).toEqual(['a', 'b', 'c', 'd', '', 'e']);
    expect(content.lines.map((line) => line.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(content.lines.every((line) => line.page === 1)).toBe(true);
    expect(content.pages).toBe(1);
    expect(content.notices).toEqual([]);
    expect(read(bytes('')).texts).toEqual([]);
  });
});

describe('a file whose end is missing', () => {
  it('keeps the unfinished last line, without a character cut in two', () => {
    for (const cut of [bytes('a\nbc', [0xe2, 0x82]), bytes('a\nbc')]) {
      const content = read(cut, false);
      expect(content.texts).toEqual(['a', 'bc']);
      expect(content.notices).toEqual(['text_cut']);
    }
    const wide = Buffer.from('\uFEFFab\u{1F600}', 'utf16le');
    for (const end of [1, 2, 3]) {
      expect(read(wide.subarray(0, wide.length - end), false).texts).toEqual(['ab']);
    }
  });

  it('never decodes more than the first bytes', () => {
    // Lines of 64 bytes, so there are fewer of them than a content may hold.
    const exact = Buffer.alloc(TEXT_READ_BYTES, `${'x'.repeat(60)}abc\n`);
    expect(read(exact).notices).toEqual([]);
    // What lies beyond is not looked at: neither a NUL nor a byte that is no UTF-8 matters.
    const over = Buffer.concat([exact.subarray(0, -2), bytes('å', [0, 0xff])]);
    const content = read(over);
    expect(content.notices).toEqual(['text_cut']);
    expect(content.texts.at(-1)).toBe(`${'x'.repeat(60)}abå`);
    const inside = Buffer.concat([exact.subarray(0, -1), bytes('å')]);
    expect(read(inside).texts.at(-1)).toBe(`${'x'.repeat(60)}abc`);
    expect(read(inside).notices).toEqual(['text_cut']);
  });
});
