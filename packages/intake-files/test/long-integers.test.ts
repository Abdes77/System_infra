// @vitest-environment node
// Integers of JSON that a double cannot hold: what they give is held against a parse with a reviver,
// which is what the reader did before it marked them, and too slow for a large file.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { numberText } from '../src/cells.ts';
import { type Cell, readSource } from '../src/index.ts';
import { IntegerMark } from '../src/long-integers.ts';
import { utf8 } from './make/bytes.ts';
import { random } from './random.ts';

const { rawJSON, isRawJSON } = JSON as unknown as {
  rawJSON(source: string): unknown;
  isRawJSON(value: unknown): value is { rawJSON: string };
};

/** The value with each integer a double cannot hold as `JSON.rawJSON`. */
const revived = (text: string): unknown =>
  JSON.parse(text, ((_key: string, value: unknown, { source }: { source?: string }) =>
    typeof value === 'number' && !Number.isSafeInteger(value) && /^-?\d+$/.test(source ?? '')
      ? rawJSON(source ?? '')
      : value) as (key: string, value: unknown) => unknown);

function textOf(value: unknown): Cell {
  if (value === null || value === '') return null;
  if (typeof value === 'number') return numberText(value);
  if (isRawJSON(value)) return value.rawJSON;
  if (typeof value !== 'object') return String(value);
  const text = JSON.stringify(value);
  return text === '{}' ? null : text;
}

/** The cells that hold something of each row that has one, by the names of their columns. */
function wanted(text: string): Record<string, Cell>[] {
  const rows = (revived(text) as object[]).map((row) =>
    Object.entries(row).flatMap(([key, value]): [string, Cell][] => {
      const isObject = typeof value === 'object' && value && !Array.isArray(value);
      const inner = isObject && !isRawJSON(value) ? Object.entries(value) : [];
      return inner.length
        ? inner.map(([name, item]) => [`${key}.${name}`, textOf(item)])
        : [[key, textOf(value)]];
    }),
  );
  return rows
    .map((row) => Object.fromEntries(row.filter(([, cell]) => cell !== null)))
    .filter((row) => Object.keys(row).length);
}

async function given(text: string): Promise<unknown> {
  const result = await readSource({ bytes: utf8(text), fileName: 't.json' });
  if (!result.ok) return result.code;
  const { columns, rows } = result.bundle.tables[0] ?? { columns: [], rows: [] };
  return rows.map((row) =>
    Object.fromEntries(
      columns.map((name, i) => [name, row[i]]).filter(([, cell]) => cell !== null),
    ),
  );
}

/** The first marks a read tries are these, which the files below hold; then come ones they do not. */
const TRIED = ['12345678', 'abcdef01', '9f9f9f9f'];
function tryFirst(marks: readonly string[]): () => number {
  let tried = 0;
  const real = crypto.randomUUID.bind(crypto);
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    const [first, ...rest] = real().split('-');
    return [marks[tried++] ?? first, ...rest].join('-') as ReturnType<typeof real>;
  });
  return () => tried;
}
afterEach(() => vi.restoreAllMocks());

const LONG = [
  '1234567890123456789',
  '-9223372036854775807',
  '9007199254740993',
  '9007199254740992',
];
const NUMBERS = [
  ...LONG,
  ...['1000000000000000', '-1000000000000000', '999999999999999', '0', '-0', '-1', '9'.repeat(400)],
  ...['12345678901234567890e2', '1234567890123456789.5', '-0.0', '1E400', '5e-324', '1e21'],
];
const TEXTS = [
  ...LONG.map((id) => `"${id}"`),
  // Marked as an integer would be, plainly and escaped.
  ...TRIED.flatMap((mark) => [
    `"${mark}1234567890123456789"`,
    `"${mark}"`,
    `"\\"${mark}-1234567890123456789\\""`,
    `"${Array.from(mark, (c) => `\\u00${c.charCodeAt(0).toString(16)}`).join('')}12"`,
  ]),
  ...['""', '"\\\\"', '"\\"1234567890123456789\\""', '"[1234567890123456789,"', '"\\u4e00é"'],
];

describe('an integer of more digits than a double holds', () => {
  it.each([21, 22])('gives what a reviver gives, wherever it stands (seed %i)', async (seed) => {
    const { pick, upTo } = random(seed);
    const keys = ['"a"', '"b"', '"__proto__"', '"7"', `"${LONG[0]}"`, `"${TRIED[0]}12"`];
    const list = (item: () => string) =>
      Array.from({ length: upTo(3) }, item).join(pick([',', ' , ']));
    const members = (depth: number): string => list(() => `${pick(keys)}:${value(depth)}`);
    const value = (depth: number): string => {
      const kind = upTo(depth > 3 ? 5 : 9);
      if (kind < 4) return pick(NUMBERS);
      if (kind < 6) return pick([...TEXTS, 'null', 'true', 'false']);
      return kind < 8 ? `[${list(() => value(depth + 1))}]` : `{${members(depth + 1)}}`;
    };
    let long = 0;
    for (let i = 0; i < 1_000; i++) {
      // The last row keeps the names of the columns and the marks to try in every file.
      const text = `[{${members(1)}},{${members(1)}},{"z":${pick(LONG)},"y":[${TEXTS}]}]`;
      const tried = tryFirst(TRIED);
      expect(await given(text), text).toEqual(wanted(text));
      if (tried() > TRIED.length) long++;
      vi.restoreAllMocks();
    }
    // Each mark the file holds was tried and left.
    expect(long).toBe(1_000);
  });

  it('is found out when a mark is taken that the file holds', () => {
    const marks = (text: string) => {
      const list = [...TRIED, 'fedcba98'];
      const mark = new IntegerMark(text, () => list.shift() ?? '');
      return mark.put('1234567890123456', [0]);
    };
    expect(marks('')).toBe('"123456781234567890123456"');
    expect(marks('["12345678"]')).toBe('"abcdef011234567890123456"');
    expect(marks('["12\\u003345678","\\u0061bcdef0\\u0031"]')).toBe('"9f9f9f9f1234567890123456"');
    expect(marks(`["${TRIED.join()}"]`)).toBe('"fedcba981234567890123456"');
  });

  it('is no JSON when it begins with a zero or ends in something else', async () => {
    for (const number of ['01234567890123456789', '-0123456789012345678', '1234567890123456789x'])
      expect(await given(`[{"a":1234567890123456789,"b":${number}}]`), number).toBe('corrupt');
  });

  it('may have millions of digits, of which a cell keeps as many as of any text', async () => {
    const digits = '9'.repeat(5_000_000);
    const [row] = (await given(`[{"a":${digits},"b":[${digits}]}]`)) as Record<string, string>[];
    expect(row?.a === digits.slice(0, 100_000)).toBe(true);
    expect(row?.b === `[${digits.slice(1, 100_000)}`).toBe(true);
  });

  it('is an id in each of 125,000 rows', async () => {
    const first = 1_234_567_890_123_456_789n;
    const rows = Array.from({ length: 125_000 }, (_, i) => {
      const plain = Array.from({ length: 9 }, (_, k) => `"k${k}":${i + k}`);
      return `{"id":${first + BigInt(i)},${plain}}`;
    });
    const result = await readSource({ bytes: utf8(`[${rows}]`) });
    const table = result.ok ? result.bundle.tables[0] : undefined;
    expect(table?.rows).toHaveLength(125_000);
    expect(table?.rows[98_765]).toEqual([
      '1234567890123555554',
      ...['98765', '98766', '98767', '98768', '98769', '98770', '98771', '98772', '98773'],
    ]);
  }, 30_000);
});
