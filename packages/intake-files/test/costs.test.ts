// @vitest-environment node
// Files that hold nearly nothing and yet kept a read busy for seconds: the fixed numbers of
// TIMPR-DETAILS.md G8, G9, G11 and G12, each exactly at the number and one above it.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openArchive } from '../src/archive.ts';
import { type ReadLimits, readSource } from '../src/index.ts';
import { Budget, effectiveLimits } from '../src/limits.ts';
import { Notices } from '../src/notices.ts';
import { readZip } from '../src/zip.ts';
import { archive, type Entry, repeatedly, zipped } from './make/archive.ts';
import { utf8 } from './make/bytes.ts';
import { parts, row, rows, text, texts } from './make/workbook.ts';

/** `ok`, or the code and the word that ended the read. */
async function endOf(bytes: Uint8Array, limits: Partial<ReadLimits> = {}): Promise<string> {
  const result = await readSource({ bytes, limits });
  return result.ok ? 'ok' : `${result.code} (${result.detail})`;
}

/** A read of 5,000,000 elements takes 1.5 s alone, too near to 5 s beside a full verify. */
const SPAWN_TIMEOUT = 60_000;

describe('elements of a workbook without a value', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'timpr-costs-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** A workbook with a header of one cell and then `block` `times` times and `rest`. */
  const workbook = (block: string, times: number, rest: string): Uint8Array =>
    archive(
      parts({ sheets: [{ name: 'S', rows: '<row r="0"/>' }] }).map(([name, content]): Entry => {
        const [before = '', after] = String(content).split('<row r="0"/>');
        const head = before + row(1, text('Name'));
        return after === undefined
          ? { name, data: utf8(before), method: 8 }
          : { name, packed: repeatedly(head, block, times, rest + after) };
      }),
    );
  const cellsIn = (count: number) => `<row>${'<c s="1"/>'.repeat(count)}</row>`;
  const rowsIn = (count: number) => '<row/>'.repeat(count);

  // 49 million such cells in 1 MB took 12.4 s, now 1.5 s; 80 million such rows in 0.7 MB 8.6 s, now 0.7 s.
  it.each<[string, (count: number) => string, string]>([
    ['5,000,000 cells', cellsIn, 'too_many_cells'],
    ['5,000,000 rows', rowsIn, 'too_many_rows'],
  ])(
    'are read up to %s in all workbooks of a zip together',
    (_what, elements, code) => {
      const ends = [998, 999].map((rest) => {
        // Each workbook has a cell and a row more, its header.
        const books = [2_499, 2_500].map((times, i): Entry => {
          const data = workbook(elements(1_000), times, i ? elements(rest) : '');
          return { name: `${i}.xlsx`, data };
        });
        const path = join(dir, `${rest}`);
        writeFileSync(path, archive(books));
        const script = fileURLToPath(new URL('./read-peak.ts', import.meta.url));
        // No limit of the caller counts them.
        const limits = JSON.stringify({ maxRows: 0, maxCells: 0 });
        const run = spawnSync(process.execPath, [script, path, limits], { encoding: 'utf8' });
        expect(run.stderr).toBe('');
        return (JSON.parse(run.stdout) as { end: string }).end;
      });
      expect(ends).toEqual(['0 x 1,0 x 1', code]);
    },
    SPAWN_TIMEOUT,
  );
});

describe('elements of a workbook of any name', () => {
  // 120 million `<x/>` in 0.5 MB of file took 7.0 s. A budget that has already given most of them
  // stands for that file here: reading 40 million twice would take 6 s.
  it('are read up to 40,000,000 in every part of all workbooks of a zip together', async () => {
    const files = parts({
      sheets: [{ name: 'S', rows: rows(texts('a')), after: '<x:y/><z><x/></z>' }],
      shared: ['<t>a</t>'],
      formats: [14],
    });
    const isRead = (name: string) => /^(?:_rels|xl)\//.test(name);
    const count = files
      .filter(([name]) => isRead(name))
      .flatMap(([, content]) => String(content).match(/<[a-z]/gi) ?? []).length;
    expect(count).toBeGreaterThan(30);
    const zip = zipped(['a.xlsx', 'b.xlsx'].map((name) => [name, zipped(files)]));

    const readAfter = async (taken: number) => {
      const budget = new Budget(effectiveLimits({ maxCells: 0 }));
      budget.takeElements(taken);
      await readZip(await openArchive(zip, budget), budget, new Notices());
      return budget.left.elements;
    };
    expect(await readAfter(40_000_000 - 2 * count)).toBe(0);
    await expect(readAfter(40_000_000 - 2 * count + 1)).rejects.toMatchObject({
      code: 'too_many_cells',
      detail: 'elements',
    });
  });
});

describe('different keys of JSON', () => {
  const keys = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => `"k${from + i}":1`).join();
  const nested = (from: number, to: number) => `[{"a":{"b":{${keys(from, to)}}}}]`;

  // 3.9 million of them in 51 MB took 5.9 s and raised the peak by 727 MB, now 0.2 s and 18 MB.
  it('are read up to 200,000 in a file, and none is counted twice', async () => {
    // With `a` and `b`; the second row has only keys the first has.
    const twice = (to: number) => utf8(`${nested(0, to).slice(0, -1)},${nested(0, 9).slice(1)}`);
    expect(await endOf(twice(199_998))).toBe('ok');
    expect(await endOf(twice(199_999))).toBe('too_many_cells (keys)');
  });

  it('are counted over all entries of a zip, also those that give no table', async () => {
    const zip = (to: number) =>
      zipped([
        ['a.json', nested(0, 100_000)],
        // No table: the value is no list.
        ['b.json', `{"a":{"b":{${keys(100_000, to)}}}}`],
        ['c.csv', 'a\n1\n'],
      ]);
    expect(await endOf(zip(199_998))).toBe('ok');
    expect(await endOf(zip(199_999))).toBe('too_many_cells (keys)');
  });
});

describe('a zip over all it holds', () => {
  /** 6 parts of a workbook with one row, and more that are never read. */
  const book = (count: number) => {
    const list = parts({ sheets: [{ name: 'S', rows: rows(texts('x'), texts('1')) }] });
    const others = Array.from({ length: count - list.length }, (_, i) => `docProps/${i}`);
    return zipped([...list, ...others.map((name): [string, string] => [name, ''])], 0);
  };

  // 1,999 workbooks of 2,000 parts each took 19.1 s, now 0.2 s.
  it('is read up to 20,000 entries, those of its workbooks included', async () => {
    const data = book(1_999);
    const zip = (folders: number) =>
      archive([
        ...Array.from({ length: 10 }, (_, i) => ({ name: `${i}.xlsx`, data })),
        ...Array.from({ length: folders }, (_, i) => ({ name: `${i}/` })),
      ]);
    expect(await endOf(zip(0))).toBe('ok');
    expect(await endOf(zip(1))).toBe('too_many_entries (entries)');
    // `maxEntries` is still for each archive alone.
    expect(await endOf(zip(0), { maxEntries: 1_998 })).toBe('too_many_entries (maxEntries)');
  });

  // 34 CSV files with 8.5 million rows of `,"a"b` in 0.3 MB took 9 to 11 s, now 5 to 6 s.
  it('is read up to 5,000,000 rows of its text files, those of which nothing is kept included', async () => {
    const zip = zipped([
      ['a.csv', 'sep=,\na\n1\n,x\n'],
      ['b.json', '[{"a":1},{"a":2}]'],
      ['c.vcf', 'BEGIN:VCARD\nFN:A\nEND:VCARD\nBEGIN:VCARD\nEND:VCARD\n'],
    ]);
    const readAfter = async (taken: number) => {
      const budget = new Budget(effectiveLimits());
      budget.takeTextRow(taken);
      await readZip(await openArchive(zip, budget), budget, new Notices());
      return budget.left.textRows;
    };
    expect(await readAfter(5_000_000 - 6)).toBe(0);
    await expect(readAfter(5_000_000 - 5)).rejects.toMatchObject({
      code: 'too_many_rows',
      detail: 'rows',
    });
  });

  it('is ended by maxCells and not by that number when its rows are kept', async () => {
    const zip = zipped([['a.csv', 'a\n1\n2\n']]);
    const budget = new Budget(effectiveLimits({ maxCells: 1 }));
    budget.takeTextRow(5_000_000 - 1);
    await expect(
      readZip(await openArchive(zip, budget), budget, new Notices()),
    ).rejects.toMatchObject({ code: 'too_many_cells', detail: 'maxCells' });
  });

  // 50 entries of 4.9 million values in 0.5 MB took 10.6 s and raised the peak by 370 MB, now 0.4 s.
  it('is read up to maxCells values of JSON, those that become no cell included', async () => {
    const zip = zipped([
      ['a.csv', 'a\n1\n'],
      ['b.json', '{"a":[[1,2,3]]}'],
      ['c.json', '[{"a":[1]}]'],
      ['d.json', '{"a":[[4,[5]]]}'],
    ]);
    // 3 values, a list with its one, and a number, a list and its number.
    expect(await endOf(zip, { maxCells: 8 })).toBe('ok');
    expect(await endOf(zip, { maxCells: 7 })).toBe('too_many_cells (maxCells)');
  });
});
