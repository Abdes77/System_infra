// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { scanJson } from '../src/json-scan.ts';
import { Budget, effectiveLimits, ReadStop } from '../src/limits.ts';
import type { ReadLimits } from '../src/result.ts';
import { random } from './random.ts';

const scan = (text: string, limits: Partial<ReadLimits> = {}) => {
  try {
    const found = scanJson(text, new Budget(effectiveLimits(limits)));
    return typeof found === 'string' ? found : found.longIntegers.length ? 'long' : 'ok';
  } catch (error) {
    if (error instanceof ReadStop) return `${error.code} (${error.detail})`;
    throw error;
  }
};
const parses = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

describe('scanJson', () => {
  it('does not take what is inside a string for structure', () => {
    const limits = { maxRows: 1, maxCells: 1, maxTables: 1 };
    for (const value of ['],[', '},{', '\\"],[\\"', '\\\\', '\\\\\\"[', '\\u0022,', '1,2,3'])
      for (const text of [`[{"a":"${value}"}]`, `[{"${value}":1}]`]) {
        expect(parses(text), text).toBe(true);
        expect(scan(text, limits), text).toBe('ok');
      }
    // The escaped quote does not end the string.
    expect(scan('["a\\"]')).toBe('invalid');
    expect(scan('["a\\')).toBe('invalid');
  });

  it.each([
    ['arrays', '[', ']', ''],
    ['objects', '{"a":', '}', '1'],
  ])('allows 1,000 levels of %s and no more', (_what, open, close, inner) => {
    const nested = (n: number) => open.repeat(n) + inner + close.repeat(n);
    expect(scan(nested(1_000))).toBe('ok');
    expect(scan(nested(1_001))).toBe('deep');
    // Known before the end is seen, and closed levels do not count.
    expect(scan(open.repeat(1_001))).toBe('deep');
    expect(scan(`[${Array(2_000).fill(nested(5)).join(',')}]`)).toBe('ok');
  });

  it.each<[string, string, Partial<ReadLimits>, string]>([
    ['elements of the top array', '[1,{},[]]', { maxRows: 3 }, 'too_many_rows (maxRows)'],
    ['elements under a key', '{"a":[1,2,3]}', { maxRows: 3 }, 'too_many_rows (maxRows)'],
    ['each list alone', '{"a":[1,2],"b":[3,4]}', { maxRows: 2 }, 'too_many_rows (maxRows)'],
    ['values in a row', '[{"a":1,"b":{"c":2}}]', { maxCells: 3 }, 'too_many_cells (maxCells)'],
    ['values in a list', '[{"a":[1,[],{}]}]', { maxCells: 4 }, 'too_many_cells (maxCells)'],
    ['empty rows', '[{},{}]', { maxCells: 2 }, 'too_many_cells (maxCells)'],
    ['empty rows under a key', '{"a":[{},{}]}', { maxCells: 2 }, 'too_many_cells (maxCells)'],
    ['empty lists as rows', '{"a":[[],[]],"b":[[]]}', { maxCells: 3 }, 'too_many_cells (maxCells)'],
    ['scalars as rows', '{"a":[1,"x"],"b":[null]}', { maxCells: 3 }, 'too_many_cells (maxCells)'],
    ['all lists', '{"a":[{"x":1}],"b":[{"x":1}]}', { maxCells: 2 }, 'too_many_cells (maxCells)'],
    ['no table', '{"a":{"x":[1,2]}}', { maxCells: 3 }, 'too_many_cells (maxCells)'],
  ])('counts %s', (_what, text, limits, refusal) => {
    expect(scan(text, limits)).toBe('ok');
    const lower = Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, v - 1]));
    expect(scan(text, lower)).toBe(refusal);
  });

  it('allows 50 top-level keys for each table', () => {
    const keys = (n: number) => `{${Array.from({ length: n }, (_, i) => `"${i}":{"a":1}`)}}`;
    expect(scan(keys(100), { maxTables: 2 })).toBe('ok');
    expect(scan(keys(101), { maxTables: 2 })).toBe('too_many_tables (maxTables)');
  });

  it('counts each different key once, however it is written', () => {
    const budget = new Budget(effectiveLimits());
    const keysOf = (text: string) => {
      const before = budget.left.keys;
      scanJson(text, budget);
      return before - budget.left.keys;
    };
    expect(keysOf('[{"a":1,"b":{"a":2,"c":[{"d":3}]}},{"a":4}]')).toBe(4);
    // The next text of the same read, with one new key.
    expect(keysOf('[{"\\u0061":1,"\\"":1,"b":1}]')).toBe(1);
    expect(keysOf('{"":1,"__proto__":2,"constructor":3}')).toBe(3);
  });

  it('refuses a key with an escape that is none', () => {
    expect(scan('[{"\\x":1}]')).toBe('invalid');
    expect(scan('[{"\\u12":1}]')).toBe('invalid');
  });

  it('stops at the limit, not at the end', () => {
    expect(scan('[1,2,3,and no JSON', { maxRows: 2 })).toBe('too_many_rows (maxRows)');
  });

  it.each([
    ['999999999999999', 'ok'],
    ['1000000000000000', 'long'],
    ['-9007199254740993', 'long'],
    ['1234567890.1234567890', 'ok'],
    ['12345678901234567890e2', 'ok'],
    ['"1234567890123456789"', 'ok'],
  ])('says whether an integer has more than 15 digits: %s', (value, answer) => {
    expect(scan(`[{"a":${value}}]`)).toBe(answer);
    expect(scan(value)).toBe(answer);
  });

  it('says where each long integer begins', () => {
    const text = ' [ {"a" : -1234567890123456,"12345678901234567":[1,12345678901234567 ]}]';
    const found = scanJson(text, new Budget(effectiveLimits()));
    expect(found).toEqual({ longIntegers: [text.indexOf('-'), text.lastIndexOf('1234567890')] });
  });

  it('notes no more long integers than the values it may count', () => {
    const list = (n: number) => `[{"a":[${Array(n).fill('1234567890123456').join()}]}]`;
    expect(scan(list(9), { maxCells: 10 })).toBe('long');
    expect(scan(list(10), { maxCells: 10 })).toBe('too_many_cells (maxCells)');
  });

  it('leaves an integer that begins with a zero to JSON.parse, which refuses it', () => {
    for (const text of ['01234567890123456789', '-01234567890123456789']) {
      expect(parses(text)).toBe(false);
      expect(scan(text)).toBe('ok');
    }
  });

  it.each([
    '',
    ' ',
    '[',
    '[1',
    '[1,]',
    '[,1]',
    '[1 2]',
    '[1]]',
    '[1],[2]',
    '[}',
    '{"a"}',
    '{"a":}',
    '{"a":1,}',
    '{a:1}',
    '{"a":1 "b":2}',
    '[nul]',
    '[Name];City',
    '["a\nb"]',
  ])('refuses %j', (text) => {
    expect(parses(text)).toBe(false);
    expect(scan(text)).toBe('invalid');
  });

  it('accepts whatever JSON.parse accepts', () => {
    const { pick, upTo } = random(5);
    const tokens = [
      '[',
      ']',
      '{',
      '}',
      ',',
      ':',
      '"a"',
      '"\\""',
      '1',
      '-2.5e+3',
      'null',
      ' ',
      '\n',
    ];
    let valid = 0;
    for (let i = 0; i < 40_000; i++) {
      const text = Array.from({ length: 1 + upTo(7) }, () => pick(tokens)).join('');
      if (!parses(text)) continue;
      valid++;
      expect(scan(text), text).toBe('ok');
    }
    expect(valid).toBeGreaterThan(1_000);
  });
});
