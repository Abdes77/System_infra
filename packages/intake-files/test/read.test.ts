// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_READ_LIMITS, readSource } from '../src/index.ts';

const text = (s: string) => new TextEncoder().encode(s);

describe('readSource', () => {
  it('reads a CSV file', async () => {
    expect(await readSource({ bytes: text('a,b\n1,\n'), fileName: 'clients.csv' })).toEqual({
      ok: true,
      bundle: {
        kind: 'csv',
        tables: [{ name: 'clients', columns: ['a', 'b'], rows: [['1', null]] }],
      },
      notices: [{ table: 'clients', code: 'encoding_guessed', detail: 'utf-8' }],
    });
  });

  it.each<[string, Uint8Array, string]>([
    ['no bytes', new Uint8Array(), 'empty'],
    [
      'binary bytes',
      Uint8Array.from({ length: 4096 }, (_, i) => (i * 167) % 256),
      'unknown_format',
    ],
    ['the start of a zip', Uint8Array.of(0x50, 0x4b, 3, 4), 'corrupt'],
    // Known, but without a reader before TIMPRS05.
    ['a JSON file', text('[{"a":1}]'), 'unknown_format'],
    ['a vCard', text('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:A\r\nEND:VCARD\r\n'), 'unknown_format'],
  ])('refuses %s, whatever the name', async (_what, bytes, code) => {
    for (const fileName of [undefined, 'a.csv', 'a.xlsx'])
      expect(await readSource({ bytes, fileName })).toEqual({ ok: false, code });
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
