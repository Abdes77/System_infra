import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cp437Decode, cp437Encode, type SieExport, writeSie4 } from '../../src/index.ts';
import { DIMS, DIMS_TEXT, SMALL, SMALL_TEXT } from './fixtures.ts';

const golden = join(dirname(fileURLToPath(import.meta.url)), 'golden');
const read = (name: string): number[] => Array.from(readFileSync(join(golden, name)));
const encode = (lines: string[]): number[] =>
  Array.from(cp437Encode(lines.map((l) => `${l}\r\n`).join('')));

/** `SMALL` with `change` applied to a deep copy. */
function small(change: (x: SieExport) => void): SieExport {
  const copy = structuredClone(SMALL);
  change(copy);
  return copy;
}

/** The text lines `writeSie4` gives for `input`. */
function lines(input: SieExport): string[] {
  const text = cp437Decode(writeSie4(input));
  expect(text.endsWith('\r\n')).toBe(true);
  return text.slice(0, -2).split('\r\n');
}

describe('golden files', () => {
  it('holds the two files and nothing else', () => {
    expect(readdirSync(golden).sort()).toEqual(['dims.se', 'small.se']);
  });

  it.each([
    ['small.se', SMALL, SMALL_TEXT],
    ['dims.se', DIMS, DIMS_TEXT],
  ] as const)('%s is the hand-written text and what writeSie4 gives', (file, input, text) => {
    const bytes = read(file);
    expect(encode(text)).toEqual(bytes);
    const got = writeSie4(input);
    expect(got).toBeInstanceOf(Uint8Array);
    expect(lines(input)).toEqual(text);
    expect(Array.from(got)).toEqual(bytes);
  });

  it('SMALL_TEXT has the 41 lines of the brief', () => {
    expect(SMALL_TEXT.length).toBe(41);
  });

  it('ends every line by CR LF and has no other CR or LF', () => {
    const text = cp437Decode(writeSie4(DIMS));
    expect(text.split('\r\n').length).toBe(DIMS_TEXT.length + 1);
    expect(text.replaceAll('\r\n', '').match(/[\r\n]/)).toBeNull();
  });

  it('writes the Swedish letters as code page 437 bytes', () => {
    const bytes = Array.from(writeSie4(SMALL));
    const at = (s: string) => {
      const needle = Array.from(cp437Encode(s));
      return bytes.findIndex((_, i) => needle.every((b, k) => bytes[i + k] === b));
    };
    const f = at('"F');
    expect(f).toBeGreaterThan(0);
    expect(bytes[f + 2]).toBe(0x94); // ö of Företagskonto
    const u = at('"Utg');
    expect(u).toBeGreaterThan(0);
    expect(bytes[u + 4]).toBe(0x86); // å of Utgående
    expect(bytes).toContain(0x94);
    expect(bytes).toContain(0x86);
  });
});

describe('writeSie4 fields', () => {
  it('leaves out #ORGNR and #KPTYP when null', () => {
    const got = lines(
      small((x) => {
        x.entity.orgNumber = null;
        x.chartType = null;
      }),
    );
    expect(got.some((l) => l.startsWith('#ORGNR') || l.startsWith('#KPTYP'))).toBe(false);
  });

  it('quotes a bare field that is not plain and escapes texts', () => {
    const got = lines(
      small((x) => {
        x.entity.orgNumber = '55 66';
        x.chartType = 'BAS 2014';
        x.currency = '';
        x.program = { name: 'a\\b"c', version: '1\u0000\u007f2' };
        x.accounts = [{ number: '19 10', name: 'x\ny', type: 'T', sru: 'S"1' }];
        x.opening = [];
        x.closing = [];
        x.results = [];
        x.vouchers = [];
      }),
    );
    expect(got).toContain('#PROGRAM "a\\\\b\\"c" "1  2"');
    expect(got).toContain('#ORGNR "55 66"');
    expect(got).toContain('#KPTYP "BAS 2014"');
    expect(got).toContain('#VALUTA ""');
    expect(got).toContain('#KONTO "19 10" "x y"');
    expect(got).toContain('#KTYP "19 10" T');
    expect(got).toContain('#SRU "19 10" "S\\"1"');
  });

  it('quotes texts that would be plain', () => {
    const got = lines(
      small((x) => {
        x.vouchers = [
          { series: 'A_1.x-y', number: '12', date: '2026-02-28', text: 'Hyra', lines: [] },
        ];
      }),
    );
    expect(got.slice(-3)).toEqual(['#VER A_1.x-y 12 20260228 "Hyra"', '{', '}']);
  });

  it.each([
    [0, 5, '5'],
    [0, -5, '-5'],
    [0, 0, '0'],
    [1, -5, '-0.5'],
    [2, -5, '-0.05'],
    [2, 125000, '1250.00'],
    [2, 0, '0.00'],
    [3, 1234567, '1234.567'],
    [4, -1, '-0.0001'],
    [4, 123450000, '12345.0000'],
    [2, Number.MAX_SAFE_INTEGER, '90071992547409.91'],
    [2, -Number.MAX_SAFE_INTEGER, '-90071992547409.91'],
  ])('digits %i writes %i as %s', (digits, amount, text) => {
    const got = lines(
      small((x) => {
        x.digits = digits;
        x.opening = [{ year: 0, account: '1930', amount }];
      }),
    );
    expect(got).toContain(`#IB 0 1930 ${text}`);
  });

  it('writes the objects of a line in the order cost centre, project', () => {
    const got = lines(
      small((x) => {
        x.vouchers = [
          {
            series: 'A',
            number: '1',
            date: '2026-03-01',
            text: '',
            lines: [
              { account: '1', amount: 1, costCenter: '', project: 'p"q', text: '' },
              { account: '2', amount: -1, costCenter: 'k', project: null, text: 'a\tb' },
            ],
          },
        ];
      }),
    );
    expect(got.slice(-5)).toEqual([
      '#VER A 1 20260301 ""',
      '{',
      '#TRANS 1 {1 "" 6 "p\\"q"} 0.01 "" ""',
      '#TRANS 2 {1 "k"} -0.01 "" "a b"',
      '}',
    ]);
  });

  it('writes #DIM and #OBJEKT after #SRU and before #IB', () => {
    const got = lines(DIMS);
    const first = (label: string) => got.findIndex((l) => l.startsWith(`${label} `));
    const last = (label: string) => got.findLastIndex((l) => l.startsWith(`${label} `));
    expect(last('#SRU')).toBeLessThan(first('#DIM'));
    expect(last('#DIM')).toBeLessThan(first('#OBJEKT'));
    expect(last('#OBJEKT')).toBeLessThan(first('#IB'));
  });

  it('writes no #KSUMMA, #PSALDO or #ADRESS', () => {
    for (const input of [SMALL, DIMS]) {
      expect(lines(input).some((l) => /^#(KSUMMA|PSALDO|ADRESS)\b/.test(l))).toBe(false);
    }
  });

  it('accepts 29 February of a leap year', () => {
    expect(lines(small((x) => (x.generatedOn = '2028-02-29')))).toContain('#GEN 20280229');
    expect(lines(small((x) => (x.generatedOn = '2000-02-29')))).toContain('#GEN 20000229');
  });
});

describe('writeSie4 throws RangeError', () => {
  it.each<[string, (x: SieExport) => void]>([
    ['a generation date that does not exist', (x) => (x.generatedOn = '2027-02-29')],
    ['a year end that does not exist', (x) => ((x.years[0] as { end: string }).end = '2026-12-32')],
    ['a year start in month 13', (x) => ((x.years[1] as { start: string }).start = '2025-13-01')],
    ['a day 0', (x) => (x.generatedOn = '2027-01-00')],
    ['29 February of 1900', (x) => (x.generatedOn = '1900-02-29')],
    ['a date in another form', (x) => (x.generatedOn = '20270115')],
    ['a date with time', (x) => (x.generatedOn = '2027-01-15T00:00:00Z')],
    [
      'a voucher date that does not exist',
      (x) => ((x.vouchers[0] as { date: string }).date = '2026-04-31'),
    ],
    ['a fractional amount', (x) => ((x.opening[0] as { amount: number }).amount = 1.5)],
    [
      'an amount beyond the safe integers',
      (x) => ((x.closing[0] as { amount: number }).amount = 2 ** 53),
    ],
    ['an amount that is NaN', (x) => ((x.results[0] as { amount: number }).amount = Number.NaN)],
    [
      'an infinite line amount',
      (x) =>
        ((
          (x.vouchers[0] as { lines: { amount: number }[] }).lines[0] as { amount: number }
        ).amount = Number.POSITIVE_INFINITY),
    ],
    ['digits 5', (x) => (x.digits = 5)],
    ['digits -1', (x) => (x.digits = -1)],
    ['digits 1.5', (x) => (x.digits = 1.5)],
  ])('%s', (_name, change) => {
    expect(() => writeSie4(small(change))).toThrow(RangeError);
  });
});
