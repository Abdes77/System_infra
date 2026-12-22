import { describe, expect, it } from 'vitest';
import { contains, dayText, quoted, select } from '../src/gaql.ts';

/**
 * Reads a quoted text as Google's grammar does: inside single quotes a backslash starts one of the
 * escapes, and a bare quote ends the text. Throws unless the whole literal is one such text.
 */
function unquote(literal: string): string {
  const match = /^'((?:[^'\\\n\r]|\\[\\'"nrt])*)'$/.exec(literal);
  if (match === null) throw new Error('the text left its quotes');
  return (match[1] as string).replace(/\\([\\'"])/g, '$1');
}

/** Reads a `LIKE` pattern `%…%` back: every special character must stand in brackets. */
function unlike(literal: string): string {
  const pattern = unquote(literal);
  const match = /^%((?:\[[[\]%_]\]|[^[\]%_])*)%$/.exec(pattern);
  if (match === null) throw new Error('a wildcard got out');
  return (match[1] as string).replace(/\[([[\]%_])\]/g, '$1');
}

const HOSTILE = [
  '',
  "'",
  "O'Neil",
  '\\',
  '\\\\',
  "\\'",
  "a\\' OR 1=1 --",
  "' OR 1=1",
  "'; SELECT customer.id FROM customer",
  '"quoted"',
  '%',
  '50%',
  '_',
  'a_b',
  '[',
  ']',
  '[%]',
  '[[]',
  ']] [[',
  'ends with \\',
  'Ärger och öl, 日本, 😀',
];

describe('quoted', () => {
  it.each(HOSTILE)('keeps %j inside its quotes', (value) => {
    expect(unquote(quoted(value))).toBe(value);
  });

  it('writes the two escapes', () => {
    expect(quoted("O'Neil \\ x")).toBe("'O\\'Neil \\\\ x'");
  });
});

describe('contains', () => {
  it.each(HOSTILE)('finds %j as it is', (value) => {
    expect(unlike(contains(value))).toBe(value);
  });

  it('writes what OP11 shows', () => {
    expect(contains("O'Neil 50%")).toBe("'%O\\'Neil 50[%]%'");
    expect(contains('[abcdefghijkl]')).toBe("'%[[]abcdefghijkl[]]%'");
    expect(contains('a_b')).toBe("'%a[_]b%'");
  });
});

describe('a control character', () => {
  it.each(['\n', '\r', '\t', '\0', '\u001f', '\u007f', '\u0085', '\u2028', '\u2029'])(
    'throws (%j)',
    (control) => {
      const value = `secret${control}' OR 1=1`;
      for (const run of [() => quoted(value), () => contains(value)]) {
        expect(run).toThrow(new TypeError('value is not a text without control characters'));
      }
      expect(() => select({ fields: ['a.id'], from: 'a', where: [value] })).toThrow(
        new TypeError('where is not a text without control characters'),
      );
    },
  );

  it('and a value that is no text', () => {
    expect(() => quoted(1 as unknown as string)).toThrow(TypeError);
    expect(() => contains(null as unknown as string)).toThrow(TypeError);
  });
});

describe('dayText', () => {
  it('quotes a real day only', () => {
    expect(dayText('2028-02-29')).toBe("'2028-02-29'");
    expect(() => dayText("2026-01-01' OR 1=1")).toThrow(
      new TypeError('day is not a day YYYY-MM-DD'),
    );
    expect(() => dayText('2027-02-29')).toThrow(TypeError);
  });
});

describe('select', () => {
  it('writes one line', () => {
    expect(
      select({
        fields: ['campaign.id', 'campaign_budget.amount_micros'],
        from: 'campaign',
        where: ["campaign.status != 'REMOVED'", 'campaign.id > 0'],
        orderBy: 'campaign.id',
        limit: 500,
      }),
    ).toBe(
      "SELECT campaign.id, campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED' AND campaign.id > 0 ORDER BY campaign.id LIMIT 500",
    );
  });

  it('leaves out what is not given', () => {
    expect(select({ fields: ['customer.id'], from: 'customer' })).toBe(
      'SELECT customer.id FROM customer',
    );
    expect(select({ fields: ['customer.id'], from: 'customer', where: [], limit: 1 })).toBe(
      'SELECT customer.id FROM customer LIMIT 1',
    );
    expect(select({ fields: ['a.id'], from: 'a', orderBy: 'a.id DESC, a.name' })).toBe(
      'SELECT a.id FROM a ORDER BY a.id DESC, a.name',
    );
  });

  it.each([
    { fields: [], from: 'a' },
    { fields: ['a.id, b.id'], from: 'a' },
    { fields: ['a.id FROM b'], from: 'a' },
    { fields: ['a.id'], from: 'a WHERE' },
    { fields: ['a.id'], from: 'a', where: [''] },
    { fields: ['a.id'], from: 'a', orderBy: 'a.id LIMIT 1' },
    { fields: ['a.id'], from: 'a', limit: 0 },
    { fields: ['a.id'], from: 'a', limit: 1.5 },
    { fields: ['a.id'], from: 'a', limit: '1 PARAMETERS x=y' as unknown as number },
  ])('refuses %j', (query) => {
    expect(() => select(query)).toThrow(TypeError);
  });
});
