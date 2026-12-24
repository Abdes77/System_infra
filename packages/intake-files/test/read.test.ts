// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_READ_LIMITS, readSource } from '../src/index.ts';
import { shapeFault } from './damage/shape.ts';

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

describe('arguments of a wrong type', () => {
  const bytes = text('a,b\n1,2\n');
  type Input = Parameters<typeof readSource>[0];
  const read = (input: unknown) => readSource(input as Input);
  const throwing = (member: string) =>
    Object.defineProperty({}, member, {
      get: () => {
        throw new Error('read');
      },
    });

  it.each<[string, unknown]>([
    ['null', null],
    ['a text', 'maxRows'],
    ['a number', 0],
    ['a list', [1]],
    ...[null, '1', 1n, Symbol('1'), {}, [1], () => 1].map((value): [string, unknown] => [
      `members that are ${Array.isArray(value) ? 'a list' : typeof value}`,
      Object.fromEntries(Object.keys(DEFAULT_READ_LIMITS).map((member) => [member, value])),
    ]),
  ])('takes limits that are %s as none', async (_what, limits) => {
    expect(await read({ bytes, fileName: 'x.csv', limits })).toMatchObject({
      ok: true,
      bundle: { tables: [{ name: 'x', rows: [['1', '2']] }] },
    });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['a number', 7],
    ['an object', {}],
    ['a list', ['x.csv']],
    ['a symbol', Symbol('x')],
  ])('takes a file name that is %s as none', async (_what, fileName) => {
    for (const file of [bytes, text('[{"a":1}]'), text('BEGIN:VCARD\nFN:A\nEND:VCARD')]) {
      const result = await read({ bytes: file, fileName });
      expect(result.ok).toBe(true);
      expect(result).toEqual(await read({ bytes: file }));
    }
  });

  it.each<[string, unknown]>([
    ['nothing', undefined],
    ['null', null],
    ['an object', {}],
    ['a text for the bytes', { bytes: 'a,b' }],
    ['a list for the bytes', { bytes: [80, 75, 3, 4, 1] }],
    ['a buffer for the bytes', { bytes: new ArrayBuffer(8) }],
    ['bytes that throw', throwing('bytes')],
    ['limits that throw', Object.assign(throwing('limits'), { bytes })],
    ['a limit that throws', { bytes, limits: throwing('maxCells') }],
    ['a name that throws', Object.assign(throwing('fileName'), { bytes })],
  ])('answers %s with a code', async (_what, input) => {
    const result = await read(input);
    expect(result.ok).toBe(false);
    expect(shapeFault(result, DEFAULT_READ_LIMITS)).toBeNull();
  });
});
