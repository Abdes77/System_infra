// The fixture tables themselves: their number, their shape, and that every expectation holds on
// the cells by the condition of design part 40, 14.3. No implementation is measured here.
import { describe, expect, it } from 'vitest';
import { assertTable, type ColumnKind } from '../src/index.ts';
import { FIXTURES, type FixtureColumn, HELD_OUT, toTable } from './fixtures/index.ts';
import { TARGETS } from './fixtures/targets.ts';

interface Case {
  where: string;
  expected: FixtureColumn;
  cells: string[]; // the filled ones, trimmed
}
const CASES: Case[] = FIXTURES.flatMap((fixture) => {
  const { columns, rows } = toTable(fixture);
  return columns.map((name, c) => ({
    where: `${fixture.id} "${name}"`,
    expected: fixture.expect[c] as FixtureColumn,
    cells: rows.flatMap((row) => row[c]?.trim() || []),
  }));
});
const english = FIXTURES.filter((fixture) => fixture.group === 'english');

// ---- the conditions on the cells

const distinct = (cells: string[]) => new Set(cells).size;
/** At least 95 % of the filled cells. */
const mostly = (cells: string[], reads: (cell: string) => boolean) =>
  cells.length > 0 && cells.filter(reads).length >= cells.length * 0.95;
const matching = (re: RegExp) => (cell: string) => re.test(cell);

/** Groups of three or none. A leading zero makes a code, `+` and a long row of digits a telephone. */
const NUMBER = String.raw`(?:[-−]|\+(?!\d{8}))?(?!0\d)(?:\d{1,3}(?:[ .,\u00a0]\d{3})+|\d+)(?:[.,]\d+)?`;
const MARK = String.raw`(?:\p{Sc}|[A-Z]{3}(?!-)|[Kk]r\.?|:-)`;
const isNumber = matching(new RegExp(`^${NUMBER}$`, 'u'));
const isMoney = matching(new RegExp(`^(?:${MARK}\\s?${NUMBER}|${NUMBER}\\s?${MARK})$`, 'u'));
const isDay = matching(
  /^(?:\d{1,2}([./-])\d{1,2}\1(?:\d{4}|\d{2})|\d{4}([./-])\d{1,2}\2\d{1,2}|\d{1,2}[ -]\p{L}+\.?[ -]\d{4}|\p{L}+\.? \d{1,2}, \d{4})$/u,
);
const isMoment = (cell: string) => {
  const parts = /^(.+?)[ T]\d{1,2}:\d{2}(?::\d{2})?(?: [AP]M)?$/i.exec(cell);
  return parts !== null && isDay(parts[1] as string);
};
const isEmail = matching(/^[^\s@]+@[^\s@]+\.[a-z]+$/i);
const isUrl = matching(/^(?:https?:\/\/|www\.)[^\s@]+$/i);
const isPhone = (cell: string) =>
  /^(?:\+|\(?0|\(\d{3}\) |\d{3}-\d{3}-)[\d ()/-]+$/.test(cell) &&
  /^\d{7,15}$/.test(cell.replace(/\D/g, '')) &&
  !isDay(cell);
const PAIRS = [
  ['yes', 'no'],
  ['y', 'n'],
  ['true', 'false'],
  ['ja', 'nej'],
  ['j', 'n'],
  ['sant', 'falskt'],
];
const isBoolean = (cells: string[]) =>
  PAIRS.some((pair) => mostly(cells, (cell) => pair.includes(cell.toLowerCase())));
const fewValues = (values: string[], filled: number) =>
  filled > 0 &&
  distinct(values) <= 20 &&
  distinct(values) <= filled / 5 &&
  values.every((value) => value.length <= 60);
const split = (cells: string[], separator: string) =>
  cells.flatMap((cell) => cell.split(separator).map((part) => part.trim()));
const isMulti = (cells: string[], separator: string) =>
  cells.some((cell) => cell.includes(separator)) &&
  !fewValues(cells, cells.length) &&
  fewValues(split(cells, separator), cells.length);
/** A number, or a code: no space, at least one digit. */
const isIdentifier = (cells: string[]) =>
  cells.length > 0 &&
  distinct(cells) === cells.length &&
  cells.every((cell) => /^[\p{L}\d][\p{L}\d_/-]*$/u.test(cell) && /\d/.test(cell));

const READS: Record<Exclude<ColumnKind, 'text'>, (cells: string[]) => boolean> = {
  empty: (cells) => cells.length === 0,
  longText: (cells) => cells.some((cell) => cell.length > 255 || cell.includes('\n')),
  number: (cells) => mostly(cells, isNumber),
  money: (cells) => mostly(cells, isMoney),
  date: (cells) => mostly(cells, isDay),
  dateTime: (cells) => mostly(cells, isMoment),
  boolean: isBoolean,
  email: (cells) => mostly(cells, isEmail),
  phone: (cells) => mostly(cells, isPhone),
  url: (cells) => mostly(cells, isUrl),
  choice: (cells) => fewValues(cells, cells.length),
  multiChoice: (cells) => [';', '|', ','].some((separator) => isMulti(cells, separator)),
  identifier: isIdentifier,
};
const readings = (cells: string[]) =>
  (Object.keys(READS) as (keyof typeof READS)[]).filter((kind) => READS[kind](cells));

// ---- the notation of the formats

/** Day, month and year as a pattern reads them from a cell, or null. */
function readDate(cell: string, pattern: string): { day: number; month: number | null } | null {
  const parts: Record<string, string> = {
    yyyy: String.raw`\d{4}`,
    yy: String.raw`\d{2}`,
    MMM: String.raw`(?<name>\p{L}+)\.?`,
    MM: String.raw`(?<month>\d{1,2})`,
    dd: String.raw`(?<day>\d{1,2})`,
    d: String.raw`(?<day>\d{1,2})`,
    HH: String.raw`(?:[01]\d|2[0-3])`,
    mm: String.raw`[0-5]\d`,
    ss: String.raw`[0-5]\d`,
    h: '(?:1[0-2]|[1-9])',
    a: '[AP]M',
    "'T'": 'T',
    '.': String.raw`\.`,
  };
  const source = pattern.replace(
    /'T'|yyyy|yy|MMM|MM|dd|d|HH|mm|ss|h|a|\./g,
    (part) => parts[part] as string,
  );
  const groups = new RegExp(`^${source}$`, 'iu').exec(cell)?.groups;
  if (groups === undefined) return null;
  const day = Number(groups.day);
  const month = groups.month === undefined ? null : Number(groups.month);
  return day >= 1 && day <= 31 && (month === null || (month >= 1 && month <= 12))
    ? { day, month }
    : null;
}

function checkDate({ where, expected, cells }: Case): void {
  const { date, dateAlternatives, ...rest } = expected.format ?? {};
  expect(rest, where).toEqual({});
  expect(date, where).toBeDefined();
  const pattern = date as string;
  const read = cells.flatMap((cell) => readDate(cell, pattern) ?? []);
  expect(read.length, where).toBeGreaterThanOrEqual(cells.length * 0.95);
  const orderCanBeTold =
    /MMM|^yyyy/.test(pattern) || read.some(({ day, month }) => day > 12 || (month ?? 0) > 12);
  if (orderCanBeTold) {
    expect(dateAlternatives, where).toBeUndefined();
  } else {
    expect(dateAlternatives, where).toHaveLength(2);
    expect(dateAlternatives?.[0], where).toBe(pattern);
    expect(pattern, where).toMatch(/^dd.MM/);
    expect(dateAlternatives?.[1], where).toBe(
      pattern.replace(/^dd(.)MM/, (_, sign: string) => `MM${sign}dd`),
    );
  }
}

/** The members `decimal` and `thousands` against the cells without their currency marks. */
function checkNumber({ where, expected }: Case, numbers: string[]): void {
  const { decimal, thousands } = expected.format ?? {};
  const bare = numbers.map((number) => number.replace(/^[-+−]/, ''));
  if (decimal === undefined) {
    // Every grouped cell could be a decimal number too, and at least one is grouped.
    expect(thousands, where).toBeUndefined();
    expect(bare.some(matching(/^\d{1,3}[.,]\d{3}$/)), where).toBe(true);
    expect(mostly(bare, matching(/^\d{1,3}(?:[.,]\d{3})?$|^\d+$/)), where).toBe(true);
    return;
  }
  const fraction = `(?:\\${decimal}\\d+)?`;
  if (thousands === undefined) {
    expect(mostly(bare, matching(new RegExp(`^\\d+${fraction}$`))), where).toBe(true);
    const whole = bare.every(matching(/^\d+$/));
    if (whole) expect(decimal, where).toBe('.');
    else expect(bare.some(matching(new RegExp(`\\${decimal}(?!\\d{3}$)\\d+$`))), where).toBe(true);
    return;
  }
  const sign = thousands === ' ' ? '[ \\u00a0]' : `\\${thousands}`;
  const grouped = new RegExp(`^\\d{1,3}(?:${sign}\\d{3})*${fraction}$`);
  expect(mostly(bare, matching(grouped)), where).toBe(true);
  // Something settles which sign is which.
  const settled = new RegExp(`${sign}\\d{3}(?:${sign}|\\${decimal})\\d`);
  expect(thousands === ' ' || bare.some(matching(settled)), where).toBe(true);
}

const only = (kind: ColumnKind) => {
  const cases = CASES.filter(({ expected }) => expected.kind === kind);
  expect(cases.length, `columns of kind ${kind}`).toBeGreaterThan(0);
  for (const { where, cells } of cases) {
    if (kind !== 'text') expect(readings(cells), where).toContain(kind);
  }
  return cases;
};
const noFormat = (cases: Case[]) => {
  for (const { where, expected } of cases) expect(expected.format, where).toBeUndefined();
};
/** The kinds that say more than "few values" or "all different" go before those two. */
const readsOnly = (cases: Case[], ...allowed: ColumnKind[]) => {
  for (const { where, cells } of cases) {
    expect(
      readings(cells).filter((kind) => !allowed.includes(kind)),
      where,
    ).toEqual([]);
  }
};

describe('the fixture tables', () => {
  it('count: at least 21 English tables, 7 of them held out', () => {
    const heldOut = HELD_OUT.filter((fixture) => fixture.group === 'english');
    expect(heldOut.length).toBeGreaterThanOrEqual(7);
    expect(english.length - heldOut.length).toBeGreaterThanOrEqual(14);
    expect(HELD_OUT.every((fixture) => FIXTURES.includes(fixture))).toBe(true);
    for (const key of ['id', 'name'] as const) {
      expect(new Set(FIXTURES.map((fixture) => fixture[key])).size).toBe(FIXTURES.length);
    }
  });

  it('count: at least 160 English columns, 85 of them with a field', () => {
    const columns = english.flatMap((fixture) => fixture.expect);
    expect(columns.length).toBeGreaterThanOrEqual(160);
    expect(columns.filter(({ field }) => field !== null).length).toBeGreaterThanOrEqual(85);
    for (const { id, columns } of english) {
      expect(columns.length, id).toBeGreaterThanOrEqual(5);
      expect(columns.length, id).toBeLessThanOrEqual(16);
    }
  });

  it('count: three English lists of people with a full name under Name, two without a type', () => {
    const lists = english.filter(
      ({ type, columns }) => type === 'person' && columns.includes('Name'),
    );
    expect(lists).toHaveLength(3);
    expect(lists.filter((fixture) => HELD_OUT.includes(fixture))).toHaveLength(1);
    expect(lists.filter(({ columns }) => columns.includes('Company'))).toHaveLength(1);
    for (const { id, columns, expect: expected } of lists) {
      expect(expected[columns.indexOf('Name')]?.field, id).toBeNull();
    }
    expect(english.filter(({ type }) => type === null).length).toBeGreaterThanOrEqual(2);
  });

  it('rows: every table has the shape a reader gives', () => {
    for (const fixture of FIXTURES) expect(() => assertTable(toTable(fixture))).not.toThrow();
  });

  it('rows: every column has an expectation, every table enough rows', () => {
    for (const fixture of FIXTURES) {
      expect(fixture.expect.length, fixture.id).toBe(fixture.columns.length);
      expect(toTable(fixture).rows.length, fixture.id).toBeGreaterThanOrEqual(10);
    }
  });

  it('rows: an empty piece is null, spaces stay, a mark is a line break', () => {
    const fixture = { ...(FIXTURES[0] as (typeof FIXTURES)[number]), rows: 'a ¦¦b⏎c\n¦ ¦' };
    expect(toTable(fixture).rows).toEqual([
      ['a ', null, 'b\nc'],
      [null, ' ', null],
    ]);
  });

  it('field: exists, is writable, is no reference and is used once a table', () => {
    for (const fixture of FIXTURES) {
      const target = TARGETS.find(({ key }) => key === fixture.type);
      const fields = fixture.expect.flatMap(({ field }) => field ?? []);
      expect(new Set(fields).size, fixture.id).toBe(fields.length);
      if (fixture.type === null) expect(fields, fixture.id).toEqual([]);
      else expect(target, fixture.id).toBeDefined();
      fixture.expect.forEach(({ field, kind }, c) => {
        if (field === null) return;
        const where = `${fixture.id} "${fixture.columns[c]}"`;
        const found = target?.fields.find(({ key }) => key === field);
        expect(found?.writable, where).toBe(true);
        expect(found?.type, where).not.toBe('reference');
        if (found?.type === 'user') expect(kind, where).toBe('email');
      });
    }
  });
});

describe('the expectations hold on the cells', () => {
  it('expect: empty has no filled cell', () => {
    noFormat(only('empty'));
  });

  it('expect: text reads as no other kind', () => {
    const cases = only('text');
    noFormat(cases);
    readsOnly(cases);
  });

  it('expect: longText has a cell over 255 characters or with a line break', () => {
    noFormat(only('longText'));
  });

  it('expect: number reads as numbers, not as different whole ones', () => {
    const cases = only('number');
    // Whole numbers that all differ are an identifier; `isIdentifier` takes no comma and no dot.
    readsOnly(cases, 'number', 'choice');
    for (const one of cases) {
      const { decimal: _, thousands: __, ...rest } = one.expected.format ?? {};
      expect(rest, one.where).toEqual({});
      checkNumber(one, one.cells.filter(isNumber));
    }
  });

  it('expect: money has a currency mark beside the amount', () => {
    const cases = only('money');
    readsOnly(cases, 'money', 'choice');
    for (const one of cases) {
      const { decimal: _, thousands: __, currency, ...rest } = one.expected.format ?? {};
      expect(rest, one.where).toEqual({});
      const amounts = one.cells.filter(isMoney);
      const marks = new Set(
        amounts.map((cell) => cell.replace(new RegExp(NUMBER, 'u'), '').trim()),
      );
      if (currency === undefined) expect(marks.size, one.where).toBeGreaterThan(1);
      else if (/^[A-Z]{3}$/.test(currency)) {
        const meant: Record<string, string> = { '€': 'EUR', '£': 'GBP' };
        for (const mark of marks) expect(meant[mark] ?? mark, one.where).toBe(currency);
      } else expect([...marks], one.where).toEqual([currency]);
      checkNumber(
        one,
        amounts.map((cell) => (new RegExp(NUMBER, 'u').exec(cell) as RegExpExecArray)[0]),
      );
    }
  });

  it('expect: date reads by its pattern, with both orders when no value tells them apart', () => {
    const cases = only('date');
    readsOnly(cases, 'date', 'choice', 'identifier');
    for (const one of cases) checkDate(one);
  });

  it('expect: dateTime reads by its pattern', () => {
    const cases = only('dateTime');
    readsOnly(cases, 'dateTime', 'choice');
    for (const one of cases) checkDate(one);
  });

  it('expect: boolean holds the two words of one pair', () => {
    const cases = only('boolean');
    readsOnly(cases, 'boolean', 'choice');
    for (const { where, expected, cells } of cases) {
      const { trueValues = [], falseValues = [], ...rest } = expected.format ?? {};
      expect(rest, where).toEqual({});
      const words = [...trueValues, ...falseValues].sort();
      expect([...new Set(cells.map((cell) => cell.toLowerCase()))].sort(), where).toEqual(words);
      expect(PAIRS, where).toContainEqual([...trueValues, ...falseValues]);
    }
  });

  it('expect: email reads as e-mail addresses', () => {
    const cases = only('email');
    noFormat(cases);
    readsOnly(cases, 'email', 'choice');
  });

  it('expect: phone reads as telephone numbers', () => {
    const cases = only('phone');
    noFormat(cases);
    readsOnly(cases, 'phone', 'identifier', 'choice');
  });

  it('expect: url reads as web addresses', () => {
    const cases = only('url');
    noFormat(cases);
    readsOnly(cases, 'url', 'choice');
  });

  it('expect: choice has at most 20 values and a fifth of the filled cells', () => {
    const cases = only('choice');
    noFormat(cases);
    readsOnly(cases, 'choice');
  });

  it('expect: multiChoice is a choice after splitting, not before', () => {
    const cases = only('multiChoice');
    readsOnly(cases, 'multiChoice');
    for (const { where, expected, cells } of cases) {
      const { separator, ...rest } = expected.format ?? {};
      expect(rest, where).toEqual({});
      expect(isMulti(cells, separator as string), where).toBe(true);
    }
  });

  it('expect: identifier is a different number or code in every cell', () => {
    const cases = only('identifier');
    readsOnly(cases, 'identifier', 'number');
    for (const { where, expected, cells } of cases) {
      // Whole numbers say so; a leading zero makes a code.
      const whole = cells.every((cell) => /^[1-9]\d*$/.test(cell));
      expect(expected.format, where).toEqual(whole ? { decimal: '.' } : undefined);
    }
  });
});
