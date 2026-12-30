// @vitest-environment node
// Attacks of the independent review (TIMPRS08) with CSV, JSON and vCard files. The time in a comment
// is what the file took before its repair.
import { parse } from 'csv-parse/sync';
import iconv from 'iconv-lite';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { piecesOf, readCsv, rowsOf } from '../../src/csv.ts';
import { type ReadLimits, readSource } from '../../src/index.ts';
import { Budget, effectiveLimits } from '../../src/limits.ts';
import { Notices } from '../../src/notices.ts';
import { decodeText } from '../../src/text.ts';
import { readVcard } from '../../src/vcard.ts';
import { lines, utf8 } from '../make/bytes.ts';
import { random } from '../random.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

async function read(bytes: Uint8Array | string, limits: Partial<ReadLimits> = {}) {
  const result = await readSource({
    bytes: typeof bytes === 'string' ? utf8(bytes) : bytes,
    limits,
  });
  if (!result.ok) return result.detail ? `${result.code} (${result.detail})` : result.code;
  return result.bundle.tables.map(({ columns, rows }) => [columns, ...rows]);
}
const full = () => new Budget(effectiveLimits());

describe('lines without a value', () => {
  const LINES = 10_000_000;
  const decoded = (text: string) => ({ text, encoding: 'utf-8', guessed: false });
  const csv = (text: string, budget: Budget) => readCsv(decoded(text), 't', budget, new Notices());
  const vcard = (text: string, budget: Budget) =>
    readVcard(utf8(text), decoded(text), budget, new Notices());

  // 600 kB of zip gave 500 million such lines; vCard took 31 s and 3 GB for them, CSV 12 s.
  it.each<[string, (text: string, budget: Budget) => Promise<unknown>, string, number]>([
    ['CSV', csv, 'a\n1\n\n\r\n,\r"x\ny"\n', 6],
    ['vCard', vcard, 'BEGIN:VCARD\nFN:a\n b\n\n\r\nEND:VCARD\n\n', 7],
  ])('are read up to 10,000,000 in all, of %s', async (_what, reader, text, count) => {
    const budget = full();
    await reader(text, budget);
    expect(budget.left.lines).toBe(LINES - count);
    for (let taken = count; taken < LINES - count; taken++) budget.takeLine();
    await reader(text, budget);
    expect(budget.left.lines).toBe(0);
    await expect(reader(text, budget)).rejects.toThrow(
      expect.objectContaining({ code: 'too_many_rows', detail: 'lines' }),
    );
  });

  it('are refused in a file of 11 MB', async () => {
    expect(await read(`a\n1\n${'\n'.repeat(10_000_000)}`)).toBe('too_many_rows (lines)');
  });
});

describe('a separator the file names', () => {
  // The parser took half a surrogate pair for `\uFFFD`: 20 MB of them were one row of 10 million fields.
  it('is no half of a character', async () => {
    const text = `\uFEFFsep=\uD800\na\uFFFDb\n${'\uFFFD'.repeat(500)}\n`;
    const utf16 = new Uint8Array(Buffer.from(text, 'utf16le'));
    expect(await read(utf16)).toBe('too_many_columns (maxColumns)');
  });
});

describe('a long field of CSV', () => {
  const pieces = (text: string) => [...piecesOf(text, ',', 500, 10)].map((piece) => piece.text);

  // 500 MB of one cell in 0.6 MB of zip raised the peak by 3.8 GB.
  it.each([
    ['without quotes', 'x'.repeat(1_000_000)],
    ['in quotes', `"${'x\n'.repeat(500_000)}"`],
    ['of quotes', `"${'""'.repeat(500_000)}"`],
    ['behind a closing quote', `"a"${'x"'.repeat(500_000)}`],
    ['without an end', `"${'x""'.repeat(300_000)}`],
  ])('%s is cut before it is parsed', (_what, field) => {
    expect(Math.max(...pieces(`a,b\n1,${field}`).map(({ length }) => length))).toBeLessThan(100);
  });

  // A thousand texts in four parts: together they are 1.3 s of work alone, which a busy machine
  // stretched over the 5 s of one case.
  it.each([8, 9, 10, 11])(
    'gives the same rows as the parser alone, cut, for 250 texts (seed %i)',
    (seed) => {
      const { pick, upTo } = random(seed);
      const options = {
        ...{ record_delimiter: ['\r\n', '\n', '\r'], relax_quotes: true },
        relax_column_count: true,
      };
      const parsed = (text: string): string[][] => {
        try {
          return parse(text, options);
        } catch {
          // An open quote is closed.
          return parse(`${text}"`, options);
        }
      };
      const field = (): string => {
        const long = ['""', 'ab"', 'x', 'a""', '\n', 'é😀'][upTo(5)]?.repeat(upTo(900)) ?? '';
        return pick(['"', '', '"a"']) + long + pick(['"', '', 'b"', '""']);
      };
      let cuts = 0;
      for (let i = 0; i < 250; i++) {
        const longest = upTo(40);
        const text = Array.from({ length: 1 + upTo(6) }, () => field() + pick([',', '\n', '\r\n']));
        const cut = (rows: Iterable<string[]>) =>
          [...rows]
            .filter((row) => row.some(Boolean))
            .map((row) => row.map((v) => (v.length > longest ? `${v.slice(0, longest)} cut` : v)));
        const got = cut(rowsOf(text.join(''), ',', Number.POSITIVE_INFINITY, longest));
        expect(got, `text ${i}`).toEqual(cut(parsed(text.join(''))));
        cuts += got.flat().filter((value) => value.endsWith(' cut')).length;
      }
      expect(cuts).toBeGreaterThan(125);
    },
  );
});

describe('long keys of JSON', () => {
  const keyed = (count: number, length: number) =>
    `[{"a":[{${Array.from({ length: count }, (_, i) => `"${`${i}`.padStart(length, 'k')}":1`)}}]}]`;

  // The parser compares each with all others of its length: 12,000 in 200 MB took over 100 s.
  it('are read up to 50 of more than 10,000 characters', async () => {
    expect(await read(keyed(50, 10_001))).toHaveLength(1);
    expect(await read(keyed(51, 10_001))).toBe('too_many_cells (keys)');
    expect(await read(keyed(200, 10_000))).toHaveLength(1);
  });

  // 60 tables of such a row in 6 MB took 65 s and raised the peak by 4.9 GB.
  it('are not copied for each key of the object below them', async () => {
    const inner = Array.from({ length: 499 }, (_, i) => `"${i}x":1`).join();
    const table = (i: number) => `"t${i}":[{"${'k'.repeat(1_000_000)}":{${inner}}}]`;
    const json = `{${Array.from({ length: 10 }, (_, i) => table(i))}}`;
    expect(await read(json)).toBe('unpacked_too_large (names)');
  });

  it('are cut like any name', async () => {
    const json = `[{"${'k'.repeat(9)}":{"a":1,"b":2}}]`;
    const name = 'k'.repeat(8);
    expect(await read(json, { maxCellChars: 8 })).toEqual([
      [
        [name, `${name}_2`],
        ['1', '2'],
      ],
    ]);
  });
});

describe('short numbers of JSON', () => {
  // 40 MB of `1e300` gave 1.2 billion characters.
  it('count with all the characters they give', async () => {
    const json = '[{"a":1e300},{"a":1e-300}]';
    // 301 digits, and `0.` with 300 more.
    expect(await read(json, { maxUnpackedBytes: 603 })).toHaveLength(1);
    expect(await read(json, { maxUnpackedBytes: 602 })).toBe(
      'unpacked_too_large (maxUnpackedBytes)',
    );
  });
});

describe('the encoding of a text', () => {
  // 51 MB took 12.7 s: `encodingExists` makes an error of some 5 us for each name that is none.
  it('is looked up without an error for a name that is none', async () => {
    const asked = vi.spyOn(iconv, 'encodingExists');
    const phones = 'TEL;CHARSET=zz;B:=\n'.repeat(1_000);
    const card = `BEGIN:VCARD\nFN:a\n${phones}TEL;CHARSET=constructor;B:YQ==\nEND:VCARD\n`;
    const [table] = (await read(card)) as (string | null)[][][];
    const names = asked.mock.calls.map(([name]) => name);
    asked.mockRestore();
    expect(table?.[1]?.slice(0, 9)).toEqual(['a', ...Array(7).fill(null), 'a']);
    expect(names).toEqual([]);
  });

  // 25 million phones that are empty once decoded, 1.4 MB of zip, took over 90 s.
  it('is applied to 4,000,000 values', async () => {
    const text = 'BEGIN:VCARD\nFN:\u00e9\nTEL;B:=\nTEL;B:=\nTEL:\nEND:VCARD\n';
    const budget = full();
    const decoded = { text, encoding: 'utf-8', guessed: false };
    const readOnce = () => readVcard(utf8(text), decoded, budget, new Notices());
    await readOnce();
    expect(budget.left.decoded).toBe(3_999_997);
    while (budget.left.decoded > 3) budget.takeDecoded();
    await readOnce();
    await expect(readOnce()).rejects.toThrow(
      expect.objectContaining({ code: 'too_many_cells', detail: 'values' }),
    );
  });

  // 1,990 files of a zip that give no table took 32 ms for each guess, 13 to 16 s with 250 whole ones.
  it('is guessed from less of a file the more bytes were looked at', () => {
    const budget = full();
    const sizes = Array.from({ length: 1_990 }, () => budget.takeGuess(100_000));
    expect([24, 25, 224, 225].map((i) => sizes[i])).toEqual([65_536, 4_096, 4_096, 1_024]);
    // Some 2.2 s of `chardet` at 0.5 us for each byte.
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThan(4_500_000);
    // Short files take little of it.
    const small = full();
    for (let i = 0; i < 1_990; i++) expect(small.takeGuess(800)).toBe(65_536);

    const russian = new Uint8Array(20_000).fill(0x20);
    // `Привет, как дела? ` in Windows-1251.
    const words = 'cff0e8e2e5f22c20eae0ea20e4e5ebe03f20';
    russian.set(Buffer.from(words.repeat(200), 'hex'), 9_000);
    const some = full();
    for (let i = 0; i < 50; i++) some.takeGuess(100_000);
    for (const each of [full(), some, budget])
      expect(decodeText(russian, each)?.encoding).toBe('windows-1251');
  });

  it('is not guessed for a page or a document', async () => {
    for (const start of ['<html>', ' \r\n\t<?xml?>', '<!-- -->', '%PDF-1', '%!PS', '{\\rtf']) {
      const bytes = new Uint8Array(Buffer.from(`${start}\xe9`, 'latin1'));
      expect(await read(bytes)).toBe('unknown_format');
    }
  });
});

describe('a text in rows', () => {
  it('keeps what a spreadsheet would run', async () => {
    const run = ['=1+1', '+1', '-1', '@SUM(A1)', "=cmd|' /C calc'!A0", '=HYPERLINK("http://a")'];
    const want = [[['a'], ...run.map((value) => [value])]];
    const quoted = run.map((value) => `"${value.replaceAll('"', '""')}"`);
    expect(await read(lines('a', ...quoted))).toEqual(want);
    expect(await read(JSON.stringify(run.map((a) => ({ a }))))).toEqual(want);
  });
});
