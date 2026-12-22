// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_READ_LIMITS, readSource } from '../src/index.ts';
import { kindOf } from '../src/kind.ts';

const text = (s: string) => new TextEncoder().encode(s);
const inputs: [string, Uint8Array, string?][] = [
  ['no bytes', new Uint8Array()],
  ['binary bytes', Uint8Array.from({ length: 4096 }, (_, i) => (i * 167) % 256), 'x.bin'],
  ['a CSV', text('a,b\n1,2\n'), 'clients.csv'],
  ['a JSON file', text('[{"a":1}]'), 'clients.json'],
  ['a vCard', text('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:A\r\nEND:VCARD\r\n'), 'a.vcf'],
  ['the start of a zip', Uint8Array.of(0x50, 0x4b, 3, 4), 'a.xlsx'],
];

describe('readSource before the first reader', () => {
  it.each(inputs)('answers unknown_format to %s', async (_name, bytes, fileName) => {
    const answer = { ok: false, code: 'unknown_format' };
    expect(await readSource({ bytes })).toEqual(answer);
    expect(await readSource({ bytes, fileName, limits: { maxRows: 1 } })).toEqual(answer);
    expect(await kindOf(bytes, fileName)).toBe('unknown_format');
  });
});

describe('DEFAULT_READ_LIMITS', () => {
  it('holds the limits of design part 40, 14.2', () => {
    expect(DEFAULT_READ_LIMITS).toEqual({
      maxBytes: 52428800,
      maxUnpackedBytes: 524288000,
      maxEntries: 2000,
      maxTables: 200,
      maxRows: 250000,
      maxColumns: 500,
      maxCells: 5000000,
      maxCellChars: 100000,
    });
  });

  it('cannot be changed', () => {
    expect(Object.isFrozen(DEFAULT_READ_LIMITS)).toBe(true);
  });
});
