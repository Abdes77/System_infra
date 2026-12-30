// The pure helpers from a vendor's values to cells, with fixed cases. The expected values are
// written out by hand; nothing here is computed by the code under test.
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  cellOf,
  choiceCell,
  cleanText,
  isoTime,
  joinFields,
  type SourceField,
  uniqueColumns,
} from '../../../src/intake/sources/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const HIGH = '\uD83D';
const LOW = '\uDE00';
/** Values no caller should pass, for "never throws, whatever it is given". */
const ODD: unknown[] = [
  undefined,
  null,
  0,
  7n,
  Symbol('x'),
  () => 1,
  {},
  [null],
  [[]],
  [undefined, { items: 3 }],
  Object.create(null),
  new Map(),
];

describe('cleanText', () => {
  it('V3: removes U+0000 and repairs broken surrogate halves', () => {
    expect(cleanText('a\u0000b\u0000')).toBe('ab');
    expect(cleanText(`a${HIGH}b`)).toBe('a\uFFFDb');
    expect(cleanText(`a${LOW}b`)).toBe('a\uFFFDb');
    expect(cleanText(`${LOW}${HIGH}`)).toBe('\uFFFD\uFFFD');
  });

  it('keeps everything else, a whole pair included', () => {
    expect(cleanText(` å\t\n${HIGH}${LOW} `)).toBe(` å\t\n${HIGH}${LOW} `);
    expect(cleanText('')).toBe('');
  });

  it('gives empty text for what is not text', () => {
    for (const odd of ODD) expect(cleanText(odd as string)).toBe('');
  });
});

describe('cellOf', () => {
  it('gives text cleaned and not trimmed', () => {
    expect(cellOf('  Åsa | AB ')).toBe('  Åsa | AB ');
    expect(cellOf('=1+1')).toBe('=1+1');
    expect(cellOf(`a\u0000${HIGH}`)).toBe('a\uFFFD');
    expect(cellOf(' ')).toBe(' ');
  });

  it.each([
    [0, '0'],
    [-0, '0'],
    [42, '42'],
    [-1.5, '-1.5'],
    [0.1, '0.1'],
    [0.30000000000000004, '0.30000000000000004'],
    [1234567.891, '1234567.891'],
    [9007199254740991, '9007199254740991'],
    [123456789012345680000, '123456789012345680000'],
    [1e21, '1000000000000000000000'],
    [-1.5e21, '-1500000000000000000000'],
    [1.2345678901234566e25, '12345678901234566000000000'],
    [0.000001, '0.000001'],
    [1e-7, '0.0000001'],
    [-1.25e-7, '-0.000000125'],
    [5e-324, `0.${'0'.repeat(323)}5`],
  ])('gives the number %d as %s', (value, text) => {
    expect(cellOf(value)).toBe(text);
    expect(Number(text) === value).toBe(true);
  });

  it('gives null for NaN, the infinities, nothing and empty text', () => {
    for (const value of [Number.NaN, Infinity, -Infinity, null, undefined, '', '\u0000']) {
      expect(cellOf(value)).toBeNull();
    }
  });

  it('gives booleans as true and false', () => {
    expect([cellOf(true), cellOf(false)]).toEqual(['true', 'false']);
  });

  it('gives an object or array as JSON text, cleaned in keys and values', () => {
    expect(cellOf({ a: [1, null, 'x"y'] })).toBe('{"a":[1,null,"x\\"y"]}');
    expect(cellOf([])).toBe('[]');
    expect(cellOf({ 'k\u0000': `a\u0000b${HIGH}` })).toBe('{"k":"ab\uFFFD"}');
    expect(cellOf([`${HIGH}${LOW}`, '\n'])).toBe(`["${HIGH}${LOW}","\\n"]`);
  });

  it('keeps text that only looks like an escape', () => {
    expect(cellOf(['\\u0000', '\\ud83d'])).toBe('["\\\\u0000","\\\\ud83d"]');
  });

  it('gives null for what cannot be written as JSON, and never throws', () => {
    const circle: unknown[] = [];
    circle.push(circle);
    let deep: unknown[] = [];
    for (let i = 0; i < 200_000; i += 1) deep = [deep];
    const failing = {
      toJSON() {
        throw new Error('no');
      },
    };
    for (const value of [circle, deep, { n: 1n }, failing, { toJSON: () => undefined }]) {
      expect(cellOf(value)).toBeNull();
    }
    for (const odd of ODD) expect(() => cellOf(odd)).not.toThrow();
    expect(cellOf(Symbol('x'))).toBeNull();
    expect(cellOf(() => 1)).toBeNull();
  });
});

describe('uniqueColumns', () => {
  it.each([
    [[], []],
    [
      ['a', 'b'],
      ['a', 'b'],
    ],
    [
      ['a', 'a', 'a'],
      ['a', 'a_2', 'a_3'],
    ],
    [
      ['', 'a', ''],
      ['column_1', 'a', 'column_3'],
    ],
    // A made name meets a given one: before it, after it, and one made of a made one.
    [
      ['a_2', 'a', 'a'],
      ['a_2', 'a', 'a_3'],
    ],
    [
      ['a', 'a', 'a_2'],
      ['a', 'a_3', 'a_2'],
    ],
    [
      ['a', 'a', 'a_2', 'a_2'],
      ['a', 'a_3', 'a_2', 'a_2_2'],
    ],
    [
      ['column_2', ''],
      ['column_2', 'column_2_2'],
    ],
    [
      ['', 'column_1', 'column_1'],
      ['column_1_2', 'column_1', 'column_1_3'],
    ],
    // Case and spaces count; names are compared as they will be stored.
    [
      ['A', 'a', ' a'],
      ['A', 'a', ' a'],
    ],
    [
      ['a\u0000', 'a', '\u0000'],
      ['a', 'a_2', 'column_3'],
    ],
    [
      ['__proto__', 'constructor', '__proto__'],
      ['__proto__', 'constructor', '__proto___2'],
    ],
  ])('names %j', (names, expected) => {
    const unique = uniqueColumns(names);
    expect(unique).toEqual(expected);
    expect(uniqueColumns(unique)).toEqual(expected);
  });

  it('stays fast for one name repeated 100,000 times', () => {
    const unique = uniqueColumns(new Array(100_000).fill('a'));
    expect(new Set(unique).size).toBe(100_000);
    expect(unique.at(-1)).toBe('a_100000');
  });

  it('never throws', () => {
    for (const odd of ODD) expect(() => uniqueColumns(odd as string[])).not.toThrow();
    expect(uniqueColumns([null, 3] as never)).toEqual(['column_1', 'column_2']);
  });
});

const field = (key: string, column = key): SourceField => ({
  key,
  column,
  label: column,
  custom: false,
  type: 'text',
});
const many = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => field(`f${from + i}`));

describe('joinFields', () => {
  it('joins the pages, unique over all of them, and changes nothing else', () => {
    const first = { ...field('name'), options: [{ value: '1', label: 'x' }] };
    const pages = [
      { items: [first, field('k1', 'Region')], cursor: 'c' },
      { items: [field('k2', 'Region'), field('k3', 'name'), field('k4', '')], cursor: null },
    ];
    const { fields, notices } = joinFields(pages);
    expect(fields.map((f) => f.column)).toEqual([
      'name',
      'Region',
      'Region_2',
      'name_2',
      'column_5',
    ]);
    expect(fields[0]).toEqual(first);
    expect(fields[2]).toEqual({ ...field('k2', 'Region'), column: 'Region_2' });
    expect(notices).toEqual([]);
    expect(pages[1]?.items[0]?.column).toBe('Region');
  });

  it('V11: keeps 500 fields without a notice', () => {
    const { fields, notices } = joinFields([
      { items: many(0, 300), cursor: 'c' },
      { items: many(300, 500), cursor: null },
    ]);
    expect(fields).toHaveLength(500);
    expect(notices).toEqual([]);
  });

  it('V8, V11: leaves out the rest with one notice, after the notices of the pages', () => {
    const { fields, notices } = joinFields([
      { items: many(0, 400), cursor: 'c', notices: [{ code: 'hidden', column: 'f1', count: 1 }] },
      { items: many(400, 800), cursor: 'd' },
      { items: many(800, 807), cursor: null, notices: [{ code: 'hidden', count: 3 }] },
    ]);
    expect(fields).toHaveLength(500);
    expect(fields.at(-1)?.key).toBe('f499');
    expect(notices).toEqual([
      { code: 'hidden', column: 'f1', count: 1 },
      { code: 'hidden', count: 3 },
      { code: 'too_many_fields', count: 307 },
    ]);
  });

  it('gives an empty list for no pages, and never throws', () => {
    expect(joinFields([])).toEqual({ fields: [], notices: [] });
    for (const odd of ODD) expect(() => joinFields(odd as never)).not.toThrow();
    expect(joinFields([{ items: [null, field('a')], cursor: null }] as never).fields).toEqual([
      field('a'),
    ]);
  });
});

describe('choiceCell', () => {
  const options = [
    { value: '1', label: 'New' },
    { value: '2', label: 'Hot | cold' },
    { value: '3', label: '' },
    { value: 'true', label: 'Yes' },
  ];

  it('gives the label of one choice, whether its id is text or a number', () => {
    expect(choiceCell('1', options)).toBe('New');
    expect(choiceCell(1, options)).toBe('New');
    expect(choiceCell(true, options)).toBe('Yes');
  });

  it('joins several labels by | and writes a | inside a label as /', () => {
    expect(choiceCell([1, '2'], options)).toBe('New|Hot / cold');
    expect(choiceCell('2', options)).toBe('Hot / cold');
  });

  it('gives the id itself when there is no option or no label, so that nothing is lost', () => {
    expect(choiceCell(99, options)).toBe('99');
    expect(choiceCell([1, 99, '3'], options)).toBe('New|99|3');
    expect(choiceCell('1', undefined)).toBe('1');
    expect(choiceCell(['x|y', 1], options)).toBe('x/y|New');
  });

  it('gives null for no choice, and never throws', () => {
    for (const value of [null, undefined, '', [], [null, '']]) {
      expect(choiceCell(value, options)).toBeNull();
    }
    for (const odd of ODD) {
      expect(() => choiceCell(odd, options)).not.toThrow();
      expect(() => choiceCell('1', odd as never)).not.toThrow();
    }
  });
});

describe('isoTime', () => {
  it.each([
    ['2026-12-22 10:11:12', '2026-12-22T10:11:12.000Z'],
    ['2026-12-22T10:11:12Z', '2026-12-22T10:11:12.000Z'],
    ['2026-12-22t10:11:12z', '2026-12-22T10:11:12.000Z'],
    ['2026-12-22T10:11:12.5Z', '2026-12-22T10:11:12.500Z'],
    ['2026-12-22T10:11:12.123456Z', '2026-12-22T10:11:12.123Z'],
    ['2026-12-22T10:11:12+02:00', '2026-12-22T08:11:12.000Z'],
    ['2026-12-22T22:11:12-05:30', '2026-12-23T03:41:12.000Z'],
    ['2026-01-01T00:30:00.250+01:00', '2025-12-31T23:30:00.250Z'],
    ['2026-12-22 10:11:12+00:00', '2026-12-22T10:11:12.000Z'],
    ['2024-02-29 23:59:59', '2024-02-29T23:59:59.000Z'],
    // The hour that a summer time zone skips exists in UTC.
    ['2026-03-29 02:30:00', '2026-03-29T02:30:00.000Z'],
    ['0050-01-01 00:00:00', '0050-01-01T00:00:00.000Z'],
    ['2026-12-22', '2026-12-22'],
    ['2024-02-29', '2024-02-29'],
  ])('reads %s', (value, expected) => {
    expect(isoTime(value)).toBe(expected);
  });

  it.each([
    '',
    'yesterday',
    ' 2026-12-22',
    '2026-12-22\n',
    '2026-02-30',
    '2025-02-29',
    '2026-13-01',
    '0000-00-00',
    '0000-00-00 00:00:00',
    '2026-02-30 10:00:00',
    '2026-12-22 24:00:00',
    '2026-12-22 10:60:00',
    '2016-12-31T23:59:60Z',
    '2026-12-22 10:11',
    '2026-12-22T10:11:12',
    '2026-12-22 10:11:12.5',
    '2026-12-22T10:11:12+0200',
    '2026-12-22T10:11:12+24:00',
    '2026-12-22T10:11:12+02:60',
    '22/12/2026',
    '1766398272',
    '0000-01-01T00:00:00+01:00',
    '9999-12-31T23:59:59-01:00',
  ])('gives null for %j', (value) => {
    expect(isoTime(value)).toBeNull();
  });

  it('gives null for what is not text, and never throws', () => {
    for (const odd of [...ODD, 1766398272, new Date(0)]) expect(isoTime(odd)).toBeNull();
  });

  it('does not read the time zone of the machine', () => {
    const before = process.env.TZ;
    try {
      for (const zone of ['America/St_Johns', 'Pacific/Kiritimati']) {
        process.env.TZ = zone;
        // The zone is really in force: midnight UTC is another wall time here.
        expect(new Date('2026-07-01T00:00:00Z').getTimezoneOffset()).not.toBe(0);
        expect(isoTime('2026-07-01 00:00:00')).toBe('2026-07-01T00:00:00.000Z');
        expect(isoTime('2026-07-01')).toBe('2026-07-01');
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});
