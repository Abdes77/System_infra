// The archives. What each one must give is in `test/cases/zip.ts`.
import { Zip, ZipDeflate } from 'fflate';
import { archive, type Entry, type File, local, repeatedly, zipped } from './archive.ts';
import { picture } from './binary.ts';
import { cp1252, joined, lines, type Maker, utf8, utf16 } from './bytes.ts';
import { encryptedWorkbook, noise } from './compound.ts';
import { fixed as vcards } from './vcard.ts';
import { type Book, formula, num, parts, rows, texts, withPart, worksheet } from './workbook.ts';

const CLIENTS = lines('Name,City', 'Ada,London', 'Bob,Paris');
const ORDERS = lines('No;Sum', '1;10', '2;20');
/** A table that must survive whatever lies beside it. */
const GOOD: Entry = { name: 'good.csv', data: utf8(lines('a,b', '1,2')) };
const good: File = ['good.csv', lines('a,b', '1,2')];

const BOOK: Book = {
  sheets: [
    { name: 'People', rows: rows(texts('Name', 'City'), texts('Ada', 'London')) },
    { name: 'Empty', rows: '' },
    { name: 'Sums', rows: rows(texts('Id', 'Sum'), [num(1), formula('<f>1+1</f>')]) },
  ],
};
const book = (b = BOOK) => zipped(parts(b));

export const fixed = {
  'export-folders': () =>
    zipped([
      ['export/', ''],
      ['export/2024/', ''],
      ['export/2024/clients.csv', CLIENTS],
      ['export/orders.csv', ORDERS],
      ['export/none/', ''],
    ]),
  'mixed-kinds': () =>
    zipped([
      ['clients.csv', CLIENTS],
      ['data/book.xlsx', book()],
      ['data/contacts.vcf', vcards['version-30']()],
      ['data/rows.json', '[{"id":1},{"id":2}]'],
    ]),
  // The content says what an entry is, never the end of its name.
  'other-extensions': () =>
    zipped([
      ['clients.dat', CLIENTS],
      ['export', ORDERS],
      ['book.csv', book({ sheets: [{ name: 'One', rows: rows(texts('x'), texts('1')) }] })],
      ['cards.txt', vcards['version-40']()],
      ['rows.xlsx', '[{"id":1}]'],
    ]),
  'nested-archives': () =>
    zipped([
      ['old/inner.zip', zipped([['clients.csv', CLIENTS]])],
      ['clients.csv', CLIENTS],
      ['more.csv', zipped([['orders.csv', ORDERS]])],
    ]),
  'same-names': () =>
    zipped([
      ['clients.csv', CLIENTS],
      ['clients.json', '[{"id":1}]'],
      ['clients.txt', ORDERS],
    ]),
  // The free suffix of the second `a` is `_3`, since `a_2` is there; a sheet and a file may meet too.
  'names-taken': () =>
    zipped([
      ['a.csv', lines('n', '1')],
      ['a.txt', lines('n', '2')],
      ['a_2.csv', lines('n', '3')],
      ['b.xlsx', book({ sheets: [{ name: 'One', rows: rows(texts('n'), texts('4')) }] })],
      ['b/One.csv', lines('n', '5')],
    ]),
  'pictures-between': () =>
    zipped([
      ['images/logo.png', picture()],
      ['clients.csv', CLIENTS],
      ['terms.pdf', '%PDF-1.7\n%%EOF\n'],
      ['orders.csv', ORDERS],
      ['index.html', '<html><p>Name,City</p></html>'],
    ]),
  'json-keys': () =>
    zipped([['backup/all.json', '{"clients":[{"id":1}],"orders":[{"no":"A-1"},{"no":"A-2"}]}']]),
  'utf8-names': () =>
    zipped([
      ['Büro/Käufer.csv', CLIENTS],
      ['顧客.csv', ORDERS],
    ]),
  // Without the flag for UTF-8 a name is in code page 437: 0x94 is an o with two dots.
  'cp437-names': () =>
    archive([
      { name: Uint8Array.of(0x4b, 0x94, 0x6c, 0x6e, 0x2e, 0x63, 0x73, 0x76), data: utf8(CLIENTS) },
    ]),
  'dots-in-names': () =>
    zipped([
      ['v1.2/clients', CLIENTS],
      ['export.2024.csv', ORDERS],
    ]),
  encodings: () =>
    zipped([
      [
        'windows.csv',
        cp1252(
          lines(
            'Name;Stadt',
            'Jürgen Müller;Köln',
            'Zoë Çelik;Zürich',
            'François Lefèvre;Besançon',
          ),
        ),
      ],
      ['utf16.csv', utf16(`\uFEFF${lines('Name;Ort', 'Jürgen;Köln')}`, 'le')],
    ]),
  // Written as a stream: sizes and CRC-32 follow the content and the local headers hold none.
  streamed: () => {
    const out: Uint8Array[] = [];
    const zip = new Zip((error, piece) => {
      if (error) throw error;
      out.push(piece);
    });
    for (const [name, text] of [
      ['clients.csv', CLIENTS],
      ['orders.csv', ORDERS],
    ] as const) {
      const entry = new ZipDeflate(name, { level: 6 });
      entry.mtime = new Date(1980, 0, 1);
      zip.add(entry);
      entry.push(utf8(text), true);
    }
    zip.end();
    return joined(...out);
  },
  stored: () =>
    zipped(
      [
        ['clients.csv', CLIENTS],
        ['orders.csv', ORDERS],
      ],
      0,
    ),
  'header-only': () =>
    zipped([
      ['clients.csv', CLIENTS],
      ['none.csv', 'Name,City\r\n'],
    ]),
  // F3: honest entries with nothing in them that can be read.
  unreadable: () =>
    zipped([
      ['nothing.csv', ''],
      ['broken.json', '[{"id":1},{"id":'],
      ['clients.csv', CLIENTS],
      ['none.json', '[]'],
      ['cut.vcf', 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada\r\n'],
    ]),
} satisfies Record<string, Maker>;

/** One line of 100 bytes. */
const LINE = `${'x'.repeat(98)}\r\n`;
const numbered = (count: number, file: (i: number) => File): File[] =>
  Array.from({ length: count }, (_, i) => file(i + 1));
/** 3 MB of CSV that declare `declared` bytes. */
const bomb = (declared?: number): Entry => ({
  name: 'bomb.csv',
  packed: repeatedly('Name\r\n', LINE.repeat(1_000), 30),
  ...(declared !== undefined && { declared }),
});
/** Honest, with a sheet of `count` rows of 101 bytes, each a cell with the value 1: 3 MB. */
const largeBook = (count = 30_000) =>
  book({
    sheets: [
      {
        name: 'Large',
        rows: `<row><c><v>${'1'.padStart(76, '0')}</v></c></row>`.repeat(count),
      },
    ],
  });
/**
 * Bit 0 of the flags, and 12 bytes more than the entry declares, as the old zip encryption has. No
 * real cipher text, since nothing may try to read it.
 */
const secret: Entry = { name: 'secret.csv', data: noise(64), declared: 52, flags: 1 };
const crcWrong: Entry = { name: 'changed.csv', data: utf8(ORDERS), crc: 0x12345678 };

export const hostile = {
  'bomb-one': () => zipped([good, ['bomb.csv', LINE.repeat(30_000)]]),
  // 30 entries of 100 kB: none passes 2 MB, their sum does.
  'bomb-many': () => zipped(numbered(30, (i) => [`part-${i}.csv`, LINE.repeat(1_000)])),
  'declares-10': () => archive([bomb(10)]),
  'declares-10-beside': () => archive([GOOD, bomb(10), { ...GOOD, name: 'last.csv' }]),
  'declared-over': () =>
    archive([GOOD, { ...GOOD, name: 'big.csv', method: 8, declared: 3_000_000 }]),
  'declared-sum-over': () =>
    archive(
      ['a', 'b', 'c'].map((n) => ({ ...GOOD, name: `${n}.csv`, method: 8, declared: 900_000 })),
    ),
  'entries-5000': () =>
    zipped(
      numbered(5_000, (i) => [`${i}.csv`, 'a\n1\n']),
      0,
    ),
  'names-outside': () =>
    archive(
      ['../x.csv', '/etc/x.csv', 'C:\\x.csv', '__proto__', 'constructor.csv', 'dir\\y.csv'].map(
        (name, i) => ({ name, data: utf8(lines('n', String(i + 1))) }),
      ),
    ),
  'name-twice': () =>
    archive(['1', '2', '3'].map((n) => ({ name: 'x.csv', data: utf8(lines('n', n)) }))),
  // The directory names the bytes of `a.csv` a second time.
  'overlap-same': () =>
    archive([
      GOOD,
      { name: 'a.csv', data: utf8(ORDERS) },
      { name: 'b.csv', data: utf8(ORDERS), at: ([, a = 0]) => a },
    ]),
  // `b.csv`, with its own header, lies inside the content of `a.csv`.
  'overlap-inside': () => {
    const inner: Entry = { name: 'b.csv', data: utf8(ORDERS) };
    const before = utf8(CLIENTS);
    return archive([
      GOOD,
      { name: 'a.csv', data: joined(before, local(inner)) },
      { ...inner, at: ([, a = 0]) => a + 30 + 'a.csv'.length + before.length },
    ]);
  },
  'crc-wrong': () => archive([crcWrong]),
  'crc-wrong-beside': () => archive([GOOD, crcWrong]),
  // Declares 1,000 bytes and ends after a few.
  'ends-early-beside': () =>
    archive([{ ...GOOD, name: 'short.csv', method: 8, declared: 1_000 }, GOOD]),
  // Method 12 is bzip2.
  'method-unknown-beside': () => archive([{ ...GOOD, name: 'packed.csv', method: 12 }, GOOD]),
  'encrypted-entry': () => archive([secret]),
  'encrypted-entry-beside': () => archive([GOOD, secret]),
  'encrypted-and-corrupt': () =>
    archive([crcWrong, secret, { name: 'nothing.csv' }, { name: 'logo.png', data: picture() }]),
  'corrupt-and-empty': () =>
    archive([{ name: 'nothing.csv' }, crcWrong, { name: 'logo.png', data: picture() }]),
  'encrypted-workbook-beside': () => zipped([['secret.xlsx', encryptedWorkbook()], good]),
  'doctype-workbook-beside': () =>
    zipped([
      [
        'book.xlsx',
        zipped(
          withPart(
            parts({ sheets: [{ name: 'One', rows: '' }] }),
            'xl/worksheets/sheet1.xml',
            worksheet(rows(texts('x'), texts('1')), '', '<!DOCTYPE worksheet>'),
          ),
        ),
      ],
      good,
    ]),
  'cut-off': () => {
    const whole = fixed['mixed-kinds']();
    return whole.slice(0, Math.floor(whole.length / 2));
  },
  'bomb-in-workbook': () => zipped([good, ['book.xlsx', largeBook()]]),
  // Each workbook unpacks to 1.2 MB: neither passes 2 MB, their sum does.
  'bytes-of-workbooks': () =>
    zipped([
      ['a.xlsx', largeBook(12_000)],
      ['b.xlsx', largeBook(12_000)],
    ]),
  // The sheet of the workbook declares 10 bytes.
  'lying-workbook-beside': () => {
    const list = parts({ sheets: [{ name: 'One', rows: rows(texts('x'), texts('1')) }] });
    const lying = archive(
      list.map(([name, content]) => ({
        name,
        data: utf8(String(content)),
        method: 8,
        ...(name.startsWith('xl/worksheets/') && { declared: 10 }),
      })),
    );
    return zipped([['book.xlsx', lying], good]);
  },
  'bomb-in-nested-archive': () =>
    zipped([['inner.zip', zipped([['bomb.csv', LINE.repeat(30_000)]])], good]),
  'tables-with-workbook': () =>
    zipped([
      good,
      [
        'book.xlsx',
        book({
          sheets: ['a', 'b', 'c'].map((name) => ({ name, rows: rows(texts('x'), texts('1')) })),
        }),
      ],
    ]),
  'cells-with-workbook': () =>
    zipped([
      good,
      [
        'book.xlsx',
        book({ sheets: [{ name: 'a', rows: rows(texts('x', 'y'), texts('1', '2')) }] }),
      ],
    ]),
  // G7: each workbook gives out 1,200,000 characters.
  'characters-of-workbooks': () =>
    zipped(
      ['a', 'b'].map(
        (name): File => [
          `${name}.xlsx`,
          book({
            shared: [`<t>${'x'.repeat(100_000)}</t>`],
            sheets: [
              {
                name: 'Long',
                rows: `<row r="1"><c r="A1"><v>1</v></c></row>${'<row><c t="s"><v>0</v></c></row>'.repeat(12)}`,
              },
            ],
          }),
        ],
      ),
    ),
  'rows-over-in-second': () => zipped([good, ['long.csv', `n\n${'1\n'.repeat(1_001)}`]]),
  'skipped-300': () => zipped([good, ...numbered(300, (i) => [`images/${i}.png`, picture()])], 0),
  'only-pictures': () =>
    zipped([
      ['a.png', picture()],
      ['b.png', picture()],
    ]),
  'only-folders': () =>
    zipped([
      ['a/', ''],
      ['a/b/', ''],
    ]),
} satisfies Record<string, Maker>;
