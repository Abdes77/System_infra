// @vitest-environment node
// Attacks of the independent review (TIMPRS08) that every format and the archive around it must stand.
import chardet from 'chardet';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { openArchive } from '../../src/archive.ts';
import { type ReadResult, readSource } from '../../src/index.ts';
import { Budget, effectiveLimits } from '../../src/limits.ts';
import { Notices } from '../../src/notices.ts';
import { readZip } from '../../src/zip.ts';
import { groupNames, groupOf } from '../cases/index.ts';
import { shapeFault } from '../damage/shape.ts';
import { archive, repeatedly, zipped } from '../make/archive.ts';
import { utf8, utf16 } from '../make/bytes.ts';
import { parts, rows, t, text, texts } from '../make/workbook.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

/** Names a plain object, a promise or `JSON.stringify` would take for something else. */
const NAMES = ['__proto__', 'constructor', 'toJSON', 'then', 'valueOf', 'length'];
const members = () =>
  Reflect.ownKeys(Object.prototype).map(
    (key) => [key, Object.getOwnPropertyDescriptor(Object.prototype, key)] as const,
  );

describe('names that mean something to JavaScript', () => {
  const header = NAMES.join();
  const workbook = zipped(
    parts({
      sheets: NAMES.map((name) => ({ name, rows: rows(texts(...NAMES), texts(...NAMES)) })),
      shared: NAMES.map(t),
      formats: NAMES,
    }),
  );
  const row = `{${NAMES.map((name) => `"${name}":"${name}"`).join()}}`;
  const json = `{${NAMES.map((name) => `"${name}":[${row}]`).join()}}`;
  const nested = `[{${NAMES.map((name) => `"${name}":{"${name}":"${name}"}`).join()}}]`;
  const tables = NAMES.map((name) => ({ name, columns: NAMES, rows: [NAMES] }));

  it.each<[what: string, bytes: () => Uint8Array, tables: unknown]>([
    ['the columns of CSV', () => utf8(`${header}\n${header}\n`), [{ columns: NAMES }]],
    ['the sheets and cells of a workbook', () => workbook, tables],
    ['the keys of JSON', () => utf8(json), tables],
    [
      'keys below keys',
      () => utf8(nested),
      [{ columns: NAMES.map((name) => `${name}.${name}`), rows: [NAMES] }],
    ],
    [
      'the entries of a zip',
      () => archive(NAMES.map((name) => ({ name, data: utf8(`${header}\n${header}\n`) }))),
      tables,
    ],
  ])('are only text as %s', async (_what, bytes, want) => {
    const before = members();
    // A value with a `then` of its own would be awaited.
    const result = await readSource({ bytes: bytes(), fileName: '__proto__.csv' });
    expect(result).toMatchObject({ ok: true, bundle: { tables: want } });
    expect(shapeFault(result, effectiveLimits())).toBeNull();
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(members()).toStrictEqual(before);
  });

  it('are only labels in the path of an entry', async () => {
    const names = [
      '../../etc/passwd.csv',
      '/a.csv',
      'C:\\b.csv',
      '\u202Evsc.exe',
      'a\0b.csv',
      'then',
    ];
    const zip = archive(
      names.map((name) => ({ name: utf8(name), flags: 0x800, data: utf8('a\n1\n') })),
    );
    const result = await readSource({ bytes: zip });
    expect(result.ok && result.bundle.tables.map(({ name }) => name)).toEqual([
      ...['../../etc/passwd', '/a', 'C:/b', '\u202Evsc', 'a\0b', 'then'],
    ]);
  });
});

describe('reads at the same time', () => {
  const inputs = groupNames
    .flatMap((group) => {
      const { fixed, hostile, reader } = groupOf(group);
      return reader ? [] : [...fixed, ...hostile];
    })
    .flatMap((c) => ('bytes' in c ? [{ ...c, bytes: c.bytes() }] : []))
    .filter(({ bytes }) => bytes.length < 200_000);

  it('give what each gives alone, and leave the bytes of the file as they are', async () => {
    expect(inputs.length).toBeGreaterThan(100);
    const copies = inputs.map(({ bytes }) => new Uint8Array(bytes));
    const alone: ReadResult[] = [];
    for (const input of inputs) alone.push(await readSource(input));
    expect(await Promise.all(inputs.map(readSource))).toEqual(alone);
    expect(inputs.every(({ bytes }, i) => Buffer.compare(bytes, copies[i] ?? bytes) === 0)).toBe(
      true,
    );
  });
});

describe('the directory of an archive', () => {
  // Three workbooks of 1,900 entries with 64 kB of extra fields each, 0.5 MB of zip, took 8 s.
  it('is read up to 50,000,000 bytes over the whole read', async () => {
    const zip = zipped([['a.csv', 'a\n']]);
    const size = 46 + 'a.csv'.length;
    const open = (taken: number) => {
      const budget = new Budget(effectiveLimits());
      budget.takeEntry(taken);
      return openArchive(zip, budget);
    };
    expect((await open(50_000_000 - size)).entries).toHaveLength(1);
    await expect(open(50_000_000 - size + 1)).rejects.toMatchObject({
      code: 'too_many_entries',
      detail: 'entries',
    });
  });

  it('counts extra fields and comments too', async () => {
    const zip = Buffer.from(zipped([['a.csv', 'a\n']]));
    const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
    const record = zip.lastIndexOf('PK\x01\x02', undefined, 'latin1');
    const more = Buffer.alloc(300);
    // One extra field of 96 bytes without a meaning, and 200 bytes of comment.
    more.writeUInt16LE(0x9999, 0);
    more.writeUInt16LE(96, 2);
    const longer = Buffer.concat([zip.subarray(0, end), more, zip.subarray(end)]);
    longer.writeUInt16LE(100, record + 30);
    longer.writeUInt16LE(200, record + 32);
    longer.writeUInt32LE(end - record + 300, end + 300 + 12);
    const budget = new Budget(effectiveLimits());
    expect((await openArchive(longer, budget)).entries).toHaveLength(1);
    expect(budget.left.directory).toBe(50_000_000 - 46 - 5 - 300);
  });
});

describe('what a workbook could start', () => {
  it('is text: formulas are not evaluated and links not followed', async () => {
    const formulas = ['1+1', "cmd|' /C calc'!A0", '[1]S!A1', 'WEBSERVICE("http://a")'];
    const cells = formulas
      .map((f, i) => `<c r="A${i + 2}" t="str"><f>${f.replace(/&/g, '&amp;')}</f><v>=${i}</v></c>`)
      .map((cell, i) => `<row r="${i + 2}">${cell}</row>`);
    const files = parts({ sheets: [{ name: 'S', rows: rows([text('a')]) + cells.join('') }] });
    const link = '<externalLink><ddeLink ddeService="cmd" ddeTopic="/C calc"/></externalLink>';
    const result = await readSource({
      bytes: zipped([...files, ['xl/externalLinks/externalLink1.xml', link]]),
    });
    expect(result.ok && result.bundle.tables[0]?.rows).toEqual(formulas.map((_, i) => [`=${i}`]));
  });
});

describe('a cell of which nothing is left', () => {
  it.each([
    ['CSV', 'a,b\n\u{1F600},\n\u{1F600},1\n'],
    ['JSON', '[{"a":"\u{1F600}"},{"a":"\u{1F600}","b":1}]'],
    [
      'vCard',
      'BEGIN:VCARD\nFN:\u{1F600}\nEND:VCARD\nBEGIN:VCARD\nFN:\u{1F600}\nUID:1\nEND:VCARD\n',
    ],
  ])(
    'is empty in %s, not the empty text, and a row of such cells is left out',
    async (_what, content) => {
      const result = await readSource({ bytes: utf8(content), limits: { maxCellChars: 1 } });
      const rows = result.ok ? result.bundle.tables[0]?.rows : undefined;
      expect(rows?.map((row) => [row[0], row.at(-1)])).toEqual([[null, '1']]);
      const cut = result.ok && result.notices.find(({ code }) => code === 'cell_cut');
      // Nothing is lost in silence; the name of the table may be among the cut ones.
      expect(cut ? cut.count : 0).toBeGreaterThanOrEqual(2);
    },
  );
});

describe('an archive in a zip', () => {
  // 1,990 of them with 64 kB of odd bytes for the part that says the kind, 4 MB, took 43 s.
  it('is told from a workbook without guessing an encoding', async () => {
    const guess = vi.spyOn(chardet, 'detect');
    const odd = Uint8Array.from({ length: 1_000 }, (_, i) => 0x80 + ((i * 37) % 128));
    const inner = archive([{ name: '[Content_Types].xml', data: odd }]);
    const result = await readSource({
      bytes: archive([
        { name: 'a.docx', data: inner },
        { name: 'b.csv', data: utf8('a\n1\n') },
      ]),
    });
    const guesses = guess.mock.calls.length;
    guess.mockRestore();
    expect(result.ok && result.notices.map(({ code }) => code)).toContain('nested_archive_skipped');
    expect(guesses).toBe(0);
  });

  it.each(['utf8', 'utf16le'] as const)(
    'is a workbook when that part says so in %s',
    async (order) => {
      const files = parts({ sheets: [{ name: 'S', rows: rows(texts('a')) }] });
      const book = files.map(([name, content]): [string, Uint8Array] => [
        name,
        name === '[Content_Types].xml'
          ? new Uint8Array(Buffer.from(`\uFEFF${content}`, order))
          : utf8(String(content)),
      ]);
      for (const bytes of [zipped(book), zipped([['b.xlsx', zipped(book)]])])
        expect(await readSource({ bytes })).toMatchObject({ ok: true });
    },
  );
});

describe('text files in a zip', () => {
  // 0.6 MB of zip with one CSV cell of 500 MB took 9.6 s and raised the peak by 3.8 GB; and 200 MB of
  // short quoted fields or of vCard in 0.7 MB took 14 to 19 s. Now no more than the largest plain file.
  const zipOf = (megabytes: number, head = 'a\n') =>
    archive([
      { name: 'a.csv', data: utf8('a\n1\n') },
      { name: 'b.txt', packed: repeatedly(head, 'x'.repeat(1_000_000), megabytes) },
    ]);
  const endOf = async (bytes: Uint8Array) => {
    const result = await readSource({ bytes });
    return result.ok ? result.notices.map(({ code }) => code).join() : `${result.detail}`;
  };

  it('are read up to 52,428,800 bytes in all', async () => {
    const zip = zipOf(1);
    const readAfter = async (taken: number) => {
      const budget = new Budget(effectiveLimits());
      budget.takeText(taken);
      await readZip(await openArchive(zip, budget), budget, new Notices());
      return budget.left.text;
    };
    const size = 4 + 2 + 1_000_000;
    expect(await readAfter(52_428_800 - size)).toBe(0);
    await expect(readAfter(52_428_800 - size + 1)).rejects.toMatchObject({
      code: 'unpacked_too_large',
      detail: 'text',
    });
  });

  it('are read up to a lower maxBytes too, whatever the zip itself has', async () => {
    const zip = zipOf(1);
    const size = 4 + 2 + 1_000_000;
    expect(zip.length).toBeLessThan(10_000);
    expect(await readSource({ bytes: zip, limits: { maxBytes: size } })).toMatchObject({
      ok: true,
    });
    expect(await readSource({ bytes: zip, limits: { maxBytes: size - 1 } })).toEqual({
      ok: false,
      code: 'unpacked_too_large',
      detail: 'text',
    });
  });

  it('are counted once, also when their beginning was looked at', async () => {
    const data = utf16('a,b\n1,2\n'.repeat(5_000), 'le');
    expect(data.length).toBeGreaterThan(65_536);
    const bytes = archive([{ name: 'a.csv', data }]);
    const limits = { maxBytes: data.length };
    // The zip itself is a little larger than its one stored file.
    const budget = new Budget(effectiveLimits(limits));
    await readZip(await openArchive(bytes, budget), budget, new Notices());
    expect(budget.left.text).toBe(0);
  });

  it('are refused before more than their beginning is unpacked', async () => {
    const budget = new Budget(effectiveLimits());
    const archived = await openArchive(zipOf(53), budget);
    await expect(readZip(archived, budget, new Notices())).rejects.toMatchObject({
      code: 'unpacked_too_large',
      detail: 'text',
    });
    // A look takes 65,536 bytes and what comes with them in one piece; the whole is 53 MB.
    expect(budget.limits.maxUnpackedBytes - budget.left.bytes).toBeLessThan(200_000);
  });

  it('are refused by the size they declare, and skipped when they are a document', async () => {
    expect(await endOf(zipOf(53))).toBe('text');
    expect(await endOf(zipOf(53, '%PDF-1.7\n'))).toBe('encoding_guessed,entry_skipped');
  });
});
