import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cp437Encode, parseSie, type SieExport, type SieFile, writeSie4 } from '../../src/index.ts';
import { DIMS, SMALL } from './fixtures.ts';
import { PARSE_CASES, type ParseCase } from './parse-cases.ts';

const golden = join(dirname(fileURLToPath(import.meta.url)), 'golden');

function parse(c: ParseCase) {
  return parseSie(cp437Encode(c.text), c.digits === undefined ? undefined : { digits: c.digits });
}

/** The file of the `ok` case named `name`. */
function fileOf(name: string): SieFile {
  const c = PARSE_CASES.find((x) => x.name === name);
  if (c === undefined) throw new Error(`no parse case ${name}`);
  const r = parse(c);
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.issues)}`);
  return r.file;
}

/** `file` without the members `SieExport` does not have. */
function data(file: SieFile) {
  const { flag, format, sieType, warnings, ...rest } = file;
  return rest;
}

/** `input` without `digits`. */
function withoutDigits(input: SieExport) {
  const { digits, ...rest } = input;
  return rest;
}

describe('PARSE_CASES', () => {
  it('has at least 15 cases with every issue and warning code', () => {
    expect(PARSE_CASES.length).toBeGreaterThanOrEqual(15);
    const issues = new Set(PARSE_CASES.flatMap((c) => (c.issues ?? []).map((i) => i.code)));
    const warnings = new Set(PARSE_CASES.flatMap((c) => (c.warnings ?? []).map((i) => i.code)));
    expect([...issues].sort()).toEqual([
      'bad_amount',
      'bad_date',
      'bad_value',
      'brace',
      'flag_missing',
      'format',
      'missing_field',
      'sie_type',
      'syntax',
    ]);
    expect([...warnings].sort()).toEqual(['unknown_dimension', 'unknown_label']);
    expect(PARSE_CASES.some((c) => c.text.includes('\r\n'))).toBe(true);
    expect(PARSE_CASES.some((c) => c.text.includes('\n') && !c.text.includes('\r'))).toBe(true);
    expect(PARSE_CASES.some((c) => c.text.includes('\t'))).toBe(true);
    expect(PARSE_CASES.some((c) => c.digits === 0)).toBe(true);
  });

  it.each(PARSE_CASES.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const r = parse(c);
    if (c.issues !== undefined) expect(r).toEqual({ ok: false, issues: c.issues });
    else expect(r.ok ? r.file.warnings : r).toEqual(c.warnings ?? []);
  });
});

describe('parseSie data', () => {
  it('reads golden/small.se back to SMALL', () => {
    const r = parseSie(readFileSync(join(golden, 'small.se')));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(data(r.file)).toEqual(withoutDigits(SMALL));
    expect([r.file.flag, r.file.format, r.file.sieType, r.file.warnings]).toEqual([
      0,
      'PC8',
      4,
      [],
    ]);
  });

  it('reads golden/dims.se back to DIMS with the ? and space the writer put in', () => {
    const r = parseSie(readFileSync(join(golden, 'dims.se')), { digits: 2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const want = structuredClone(withoutDigits(DIMS));
    (want.accounts[0] as { name: string }).name = 'Bank konto';
    (want.accounts[2] as { name: string }).name = 'Försäljning ?';
    expect(data(r.file)).toEqual(want);
    expect(r.file.entity).toEqual({ name: 'Dims "Test" AB', orgNumber: null });
    expect(r.file.vouchers[0]?.series).toBe('B 2');
    expect(r.file.vouchers[0]?.text).toBe('Faktura "12" \\ kund');
  });

  it('round-trips SMALL with 0, 2 and 4 digits', () => {
    for (const digits of [0, 2, 4]) {
      const x = { ...structuredClone(SMALL), digits };
      const r = parseSie(writeSie4(x), { digits });
      expect(r.ok && data(r.file)).toEqual(withoutDigits(x));
    }
  });

  it('reads LF files, tabs, indentation, bare names and -0.00 as 0', () => {
    const f = fileOf('tabs, indentation and bare names');
    expect(f.accounts).toEqual([
      { number: '1910', name: 'Kassa', type: null, sru: null },
      { number: '2611', name: 'Utgående moms', type: null, sru: null },
    ]);
    expect(f.opening).toEqual([{ year: 0, account: '1910', amount: 0 }]);
    expect(Object.is(f.opening[0]?.amount, -0)).toBe(false);
    expect(f.vouchers).toEqual([
      {
        series: 'A',
        number: '1',
        date: '2026-01-01',
        text: 'x',
        lines: [
          { account: '1910', amount: 150, costCenter: null, project: null, text: null },
          { account: '3001', amount: -150, costCenter: null, project: null, text: 't' },
        ],
      },
    ]);
    expect([f.program, f.generatedOn, f.entity, f.chartType, f.currency]).toEqual([
      null,
      null,
      { name: null, orgNumber: null },
      null,
      null,
    ]);
    expect([f.flag, f.format, f.sieType]).toEqual([0, null, null]);
  });

  it('reads #TRANS dates, texts, empty texts, quantities and object lists', () => {
    const v = fileOf('#TRANS with a date, a text, an empty text, a quantity and objects')
      .vouchers[0];
    expect(v).toEqual({
      series: 'B 2',
      number: '7',
      date: '2026-08-03',
      text: 'Faktura "12" \\ kund',
      lines: [
        { account: '1930', amount: 500, costCenter: null, project: null, text: 'Rad ett' },
        { account: '3010', amount: -250, costCenter: '100', project: 'P 1', text: '' },
        { account: '3010', amount: -250, costCenter: '10', project: 'a}b', text: null },
      ],
    });
  });

  it('reads amounts with 0 and 4 digits exactly', () => {
    expect(fileOf('digits 0').closing).toEqual([{ year: 0, account: '1930', amount: -5 }]);
    expect(fileOf('digits 0').results).toEqual([{ year: 0, account: '3001', amount: 1250 }]);
    expect(Object.is(fileOf('digits 0').opening[0]?.amount, -0)).toBe(false);
    expect(fileOf('digits 4 and amounts at the edge of the safe integers').closing).toEqual([
      { year: 0, account: '1930', amount: -1 },
      { year: 0, account: '1931', amount: Number.MAX_SAFE_INTEGER },
      { year: 0, account: '1932', amount: 70000 },
    ]);
  });

  it("reads another program's file and skips what it does not know", () => {
    const f = fileOf('a file of another program: #ADRESS, #KSUMMA, #PSALDO, #RTRANS, indentation');
    expect(f.program).toEqual({ name: 'Annat program', version: '3.0' });
    expect(f.generatedOn).toBe('2026-01-15');
    expect(f.entity).toEqual({ name: 'Exempel AB', orgNumber: '556677-8899' });
    expect(f.chartType).toBe('EUBAS97');
    expect(f.currency).toBeNull();
    expect(f.accounts).toEqual([
      { number: '1910', name: 'Kassa', type: null, sru: '7281' },
      { number: '3001', name: 'Försäljning 25 %', type: null, sru: null },
    ]);
    expect([f.opening, f.closing, f.results]).toEqual([
      [{ year: 0, account: '1910', amount: 100000 }],
      [{ year: 0, account: '1910', amount: 112500 }],
      [{ year: 0, account: '3001', amount: -10000 }],
    ]);
    expect(f.vouchers).toHaveLength(1);
    expect(f.vouchers[0]?.text).toBe('Kontant');
    expect(f.vouchers[0]?.lines.map((l) => [l.account, l.amount, l.text])).toEqual([
      ['1910', 12500, ''],
      ['3001', -10000, null],
      ['2611', -2500, null],
    ]);
  });

  it('keeps accounts in order of first mention; #KTYP and #SRU alone add one named ""', () => {
    const r = parseSie(
      cp437Encode(
        '#FLAGGA 0\n#SRU 2000 1\n#KONTO 1910 A\n#KTYP 3000 I\n#KONTO 2000 B\n#KONTO 1910 C\n',
      ),
    );
    expect(r.ok && r.file.accounts).toEqual([
      { number: '2000', name: 'B', type: null, sru: '1' },
      { number: '1910', name: 'C', type: null, sru: null },
      { number: '3000', name: '', type: 'I', sru: null },
    ]);
  });

  it('keeps #DIM and #OBJEKT of other dimensions and reads the program version as ""', () => {
    const f = fileOf('a dimension other than 1 and 6 in an object list');
    expect(f.dimensions).toEqual([{ dim: 2, name: 'Kostnadsbärare' }]);
    expect(f.objects).toEqual([{ dim: 2, code: 'K1', name: 'Bärare ett' }]);
    expect(f.vouchers[0]?.lines.map((l) => [l.costCenter, l.project])).toEqual([
      [null, null],
      ['10', null],
    ]);
    const r = parseSie(cp437Encode('#FLAGGA 0\n#PROGRAM Prog\n'));
    expect(r.ok && r.file.program).toEqual({ name: 'Prog', version: '' });
  });

  it('refuses digits outside 0 to 4', () => {
    expect(() => parseSie(cp437Encode('#FLAGGA 0\n'), { digits: 5 })).toThrow(RangeError);
    expect(() => parseSie(cp437Encode('#FLAGGA 0\n'), { digits: 1.5 })).toThrow(RangeError);
  });
});
