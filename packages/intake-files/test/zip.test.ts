// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type ReadLimits, readSource } from '../src/index.ts';
import { describeCases } from './cases/describe.ts';
import { archive, type Entry, zipped } from './make/archive.ts';
import { picture } from './make/binary.ts';
import { joined, lines, utf8 } from './make/bytes.ts';
import { parts, rows, texts, withPart, worksheet } from './make/workbook.ts';

describeCases('zip');

const read = (bytes: Uint8Array, limits: Partial<ReadLimits> = {}) =>
  readSource({ bytes, fileName: 'export.zip', limits });
const CSV = utf8(lines('a,b', '1,2'));
const GOOD: Entry = { name: 'good.csv', data: CSV };
const sheet = (name: string) => ({ name, rows: rows(texts('x'), texts('1')) });
const book = (...names: string[]) => zipped(parts({ sheets: names.map(sheet) }));

/** The names of the tables, or the code. */
async function namesOf(bytes: Uint8Array, limits: Partial<ReadLimits> = {}) {
  const result = await read(bytes, limits);
  return result.ok ? result.bundle.tables.map((table) => table.name) : result.code;
}
const noticesOf = async (bytes: Uint8Array) => {
  const result = await read(bytes);
  return result.ok ? result.notices.filter(({ code }) => code !== 'encoding_guessed') : result.code;
};

describe('a zip', () => {
  it('is refused whole when the second entry breaks a limit', async () => {
    const two = zipped([
      ['a.csv', lines('n', '1')],
      ['b.csv', lines('n', '1', '2', '3')],
      ['c.csv', lines('n', '1')],
    ]);
    expect(await read(two, { maxRows: 2 })).toEqual({
      ok: false,
      code: 'too_many_rows',
      detail: 'maxRows',
    });
    expect(await namesOf(two, { maxTables: 1 })).toBe('too_many_tables');
    expect(await namesOf(two, { maxRows: 3 })).toEqual(['a', 'b', 'c']);
  });

  it('shares its budget with a workbook inside', async () => {
    const both = zipped([
      ['good.csv', CSV],
      ['book.xlsx', book('One')],
    ]);
    expect(await namesOf(both, { maxTables: 2 })).toEqual(['good', 'book/One']);
    expect(await namesOf(both, { maxTables: 1 })).toBe('too_many_tables');
    // 2 cells of the CSV file and 1 of the sheet.
    expect(await namesOf(both, { maxCells: 3 })).toEqual(['good', 'book/One']);
    expect(await namesOf(both, { maxCells: 2 })).toBe('too_many_cells');
    // The entries of the workbook are counted apart, and against the same number.
    expect(await namesOf(both, { maxEntries: 2 })).toBe('too_many_entries');
  });

  it('gives a notice for one damaged entry among good ones', async () => {
    const bytes = archive([
      GOOD,
      { name: 'bad.csv', data: CSV, crc: 1 },
      { ...GOOD, name: 'last.csv' },
    ]);
    expect(await namesOf(bytes)).toEqual(['good', 'last']);
    expect(await noticesOf(bytes)).toEqual([{ code: 'entry_skipped', detail: 'bad.csv: corrupt' }]);
  });

  it('is refused for an overlap among good entries', async () => {
    const bytes = archive([
      GOOD,
      { ...GOOD, name: 'a.csv' },
      { ...GOOD, name: 'b.csv', at: ([, a = 0]) => a },
      { ...GOOD, name: 'last.csv' },
    ]);
    expect(await read(bytes)).toEqual({ ok: false, code: 'corrupt', detail: 'overlap' });
  });

  it('keeps no notice of a workbook that fails after its first sheet', async () => {
    const damaged = zipped(
      withPart(
        parts({ sheets: [{ name: 'Empty', rows: '' }, sheet('Bad')] }),
        'xl/worksheets/sheet2.xml',
        worksheet(rows(texts('x')), '', '<!DOCTYPE worksheet>'),
      ),
    );
    expect(
      await noticesOf(
        zipped([
          ['book.xlsx', damaged],
          ['good.csv', CSV],
        ]),
      ),
    ).toEqual([{ code: 'entry_skipped', detail: 'book.xlsx: corrupt' }]);
  });

  it('opens no document and no archive inside, whatever they declare', async () => {
    const document = zipped([
      ['[Content_Types].xml', '<Types/>'],
      ['big.xml', 'x'.repeat(100_000)],
    ]);
    const bytes = zipped([
      ['letter.docx', document],
      ['good.csv', CSV],
    ]);
    expect(await read(bytes, { maxUnpackedBytes: 50_000 })).toMatchObject({
      ok: true,
      notices: [{ code: 'nested_archive_skipped', detail: 'letter.docx' }, {}],
    });
  });

  it('reads a text longer than the look at its beginning, and skips a long picture', async () => {
    const long = lines('n', ...Array.from({ length: 30_000 }, (_, i) => String(i)));
    const large = joined(picture(), new Uint8Array(200_000));
    const bytes = zipped([
      ['long.csv', long],
      ['large.png', large],
    ]);
    const result = await read(bytes);
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.bundle.tables[0]?.rows).toHaveLength(30_000);
    expect(await noticesOf(bytes)).toEqual([{ code: 'entry_skipped', detail: 'large.png' }]);
  });

  it('names the tables of long paths within the limit of a cell', async () => {
    const bytes = zipped([
      ['abcdefgh.csv', CSV],
      ['abcdefgh.xlsx', book('One')],
      ['abcdefgh.json', '{"key":[{"n":1}]}'],
      ['abcdefgh.vcf', lines('BEGIN:VCARD', 'FN:Ada', 'END:VCARD')],
    ]);
    const result = await read(bytes, { maxCellChars: 5 });
    if (!result.ok) throw new Error(result.code);
    expect(result.bundle.tables.map((table) => table.name)).toEqual([
      'abcde',
      'abcde_2',
      'abcde_3',
      'abcde_4',
    ]);
    expect(result.notices.filter(({ code }) => code === 'cell_cut')).toHaveLength(4);
  });

  it('bounds the notices of 2,000 entries that are skipped', async () => {
    const bytes = zipped(
      Array.from({ length: 2_000 }, (_, i) =>
        i ? ([`${i}.png`, picture()] as const) : (['good.csv', CSV] as const),
      ).map(([name, data]): [string, Uint8Array] => [name, data]),
      0,
    );
    const notices = await noticesOf(bytes);
    expect(notices).toHaveLength(101);
    expect(notices).toContainEqual({ code: 'entry_skipped', detail: 'more', count: 1_899 });
  });
});
