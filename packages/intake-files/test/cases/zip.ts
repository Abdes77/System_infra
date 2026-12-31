// Archives: `test/make/zip.ts` writes the files; the letters name lines of TIMPR-DETAILS.md.
import type { ReadErrorCode, ReadNotice, SourceTable } from '../../src/index.ts';
import * as make from '../make/zip.ts';
import { type Case, committed, type Expected, guessed, skipped, small, table } from './case.ts';
import { fixed as vcards } from './vcard.ts';

const zip = (tables: SourceTable[], ...notices: ReadNotice[]): Expected => ({
  bundle: { kind: 'zip', tables },
  notices,
});
const file = (id: keyof typeof make.fixed, expect: Expected): Case => ({
  id,
  fileName: 'export.zip',
  bytes: committed('zip')(id),
  expect,
});

const clients = (name: string) =>
  table(
    name,
    ['Name', 'City'],
    [
      ['Ada', 'London'],
      ['Bob', 'Paris'],
    ],
  );
const orders = (name: string) =>
  table(
    name,
    ['No', 'Sum'],
    [
      ['1', '10'],
      ['2', '20'],
    ],
  );
/** What a vCard case gives, as an entry: the table has the path of the entry, not `cards`. */
function cards(id: string, name: string): { table: SourceTable; notices: ReadNotice[] } {
  const found = vcards.find((c) => c.id === id)?.expect;
  if (!found || !('bundle' in found)) throw new Error(`no bundle of vcard ${id}`);
  const [first] = found.bundle.tables;
  if (!first) throw new Error(`no table of vcard ${id}`);
  return {
    table: { ...first, name },
    notices: found.notices.map((n) => (n.table === undefined ? n : { ...n, table: name })),
  };
}
const contacts = cards('version-30', 'data/contacts');
const ana = cards('version-40', 'cards');
const nested = (detail: string): ReadNotice => ({ code: 'nested_archive_skipped', detail });

export const fixed: Case[] = [
  // F1 and F2: folders are part of the name and give no notice of their own.
  file(
    'export-folders',
    zip(
      [clients('export/2024/clients'), orders('export/orders')],
      guessed('export/2024/clients'),
      guessed('export/orders'),
    ),
  ),
  // Design 14.2: `<entry path>/<sheet>` for a workbook. Notices name the final table.
  file(
    'mixed-kinds',
    zip(
      [
        clients('clients'),
        table('data/book/People', ['Name', 'City'], [['Ada', 'London']]),
        table('data/book/Sums', ['Id', 'Sum'], [['1', null]]),
        contacts.table,
        table('data/rows', ['id'], [['1'], ['2']]),
      ],
      guessed('clients'),
      { table: 'data/book/Empty', code: 'empty_table_dropped' },
      { table: 'data/book/Sums', code: 'formula_without_value', count: 1 },
      ...contacts.notices,
    ),
  ),
  // F2.
  file(
    'other-extensions',
    zip(
      [
        clients('clients'),
        orders('export'),
        table('book/One', ['x'], [['1']]),
        ana.table,
        table('rows', ['id'], [['1']]),
      ],
      guessed('clients'),
      guessed('export'),
      ...ana.notices,
    ),
  ),
  // F2: by the content, so also behind `.csv`.
  file(
    'nested-archives',
    zip([clients('clients')], nested('old/inner.zip'), nested('more.csv'), guessed('clients')),
  ),
  // A6. A new name of a table gives no notice: `header_renamed` is for columns.
  file(
    'same-names',
    zip(
      [clients('clients'), table('clients_2', ['id'], [['1']]), orders('clients_3')],
      guessed('clients'),
      guessed('clients_3'),
    ),
  ),
  file(
    'names-taken',
    zip(
      [
        table('a', ['n'], [['1']]),
        table('a_3', ['n'], [['2']]),
        table('a_2', ['n'], [['3']]),
        table('b/One', ['n'], [['4']]),
        table('b/One_2', ['n'], [['5']]),
      ],
      guessed('a'),
      guessed('a_3'),
      guessed('a_2'),
      guessed('b/One_2'),
    ),
  ),
  // B3: PDF and HTML are text, but no table.
  file(
    'pictures-between',
    zip(
      [clients('clients'), orders('orders')],
      skipped('images/logo.png'),
      skipped('terms.pdf'),
      skipped('index.html'),
      guessed('clients'),
      guessed('orders'),
    ),
  ),
  file(
    'json-keys',
    zip([
      table('backup/all/clients', ['id'], [['1']]),
      table('backup/all/orders', ['no'], [['A-1'], ['A-2']]),
    ]),
  ),
  file(
    'utf8-names',
    zip([clients('Büro/Käufer'), orders('顧客')], guessed('Büro/Käufer'), guessed('顧客')),
  ),
  // F1: as the archive says; without the flag for UTF-8 that is code page 437.
  file('cp437-names', zip([clients('Köln')], guessed('Köln'))),
  // F1: the last extension of the entry, never a dot of a folder.
  file(
    'dots-in-names',
    zip(
      [clients('v1.2/clients'), orders('export.2024')],
      guessed('v1.2/clients'),
      guessed('export.2024'),
    ),
  ),
  file(
    'encodings',
    zip(
      [
        table(
          'windows',
          ['Name', 'Stadt'],
          [
            ['Jürgen Müller', 'Köln'],
            ['Zoë Çelik', 'Zürich'],
            ['François Lefèvre', 'Besançon'],
          ],
        ),
        table('utf16', ['Name', 'Ort'], [['Jürgen', 'Köln']]),
      ],
      guessed('windows', 'windows-1252'),
    ),
  ),
  file(
    'streamed',
    zip([clients('clients'), orders('orders')], guessed('clients'), guessed('orders')),
  ),
  file(
    'stored',
    zip([clients('clients'), orders('orders')], guessed('clients'), guessed('orders')),
  ),
  // A5.
  file(
    'header-only',
    zip(
      [clients('clients'), table('none', ['Name', 'City'], [])],
      guessed('clients'),
      guessed('none'),
    ),
  ),
  // F3.
  file(
    'unreadable',
    zip(
      [clients('clients')],
      skipped('nothing.csv: empty'),
      skipped('broken.json: corrupt'),
      skipped('none.json: empty'),
      skipped('cut.vcf: corrupt'),
      guessed('clients'),
    ),
  ),
];

const bad = (
  id: keyof typeof make.hostile,
  expect: ReadErrorCode | Expected,
  limits?: Case['limits'],
): Case => ({
  id,
  fileName: 'export.zip',
  bytes: make.hostile[id],
  ...(limits && { limits }),
  ...small,
  expect: typeof expect === 'string' ? { code: expect } : expect,
});
const good = table('good', ['a', 'b'], [['1', '2']]);
/** The good table, and one entry that is named with its reason. */
const beside = (detail: string) => zip([good], skipped(detail), guessed('good'));
const lowBytes = { maxUnpackedBytes: 2_000_000 };

export const hostile: Case[] = [
  // G4: honest sizes over the limit refuse the file, even beside a good table.
  bad('bomb-one', 'unpacked_too_large', lowBytes),
  bad('bomb-many', 'unpacked_too_large', lowBytes),
  // G4 and F3: an entry that says 10 bytes and holds 3 MB is a broken entry.
  bad('declares-10', 'corrupt', lowBytes),
  bad(
    'declares-10-beside',
    zip(
      [good, { ...good, name: 'last' }],
      skipped('bomb.csv: corrupt'),
      guessed('good'),
      guessed('last'),
    ),
    lowBytes,
  ),
  // G4: declared sizes alone, over hardly any data.
  bad('declared-over', 'unpacked_too_large', lowBytes),
  bad('declared-sum-over', 'unpacked_too_large', lowBytes),
  bad('entries-5000', 'too_many_entries'),
  // F1 and A3: a name is a label.
  bad(
    'names-outside',
    zip(
      ['../x', '/etc/x', 'C:/x', '__proto__', 'constructor', 'dir/y'].map((name, i) =>
        table(name, ['n'], [[String(i + 1)]]),
      ),
      ...['../x', '/etc/x', 'C:/x', '__proto__', 'constructor', 'dir/y'].map((n) => guessed(n)),
    ),
  ),
  bad(
    'name-twice',
    zip(
      ['x', 'x_2', 'x_3'].map((name, i) => table(name, ['n'], [[String(i + 1)]])),
      ...['x', 'x_2', 'x_3'].map((n) => guessed(n)),
    ),
  ),
  // G4: the whole file, though `good.csv` shares nothing.
  bad('overlap-same', 'corrupt'),
  bad('overlap-inside', 'corrupt'),
  // F3.
  bad('crc-wrong', 'corrupt'),
  bad('crc-wrong-beside', beside('changed.csv: corrupt')),
  bad('ends-early-beside', beside('short.csv: corrupt')),
  bad('method-unknown-beside', beside('packed.csv: corrupt')),
  bad('encrypted-entry', 'encrypted'),
  bad('encrypted-entry-beside', beside('secret.csv: encrypted')),
  bad('encrypted-and-corrupt', 'encrypted'),
  bad('corrupt-and-empty', 'corrupt'),
  bad('encrypted-workbook-beside', beside('secret.xlsx: encrypted')),
  bad('doctype-workbook-beside', beside('book.xlsx: corrupt')),
  bad('cut-off', 'corrupt'),
  // G1 and F3: a limit broken inside a workbook refuses the whole file; a lie only the workbook.
  bad('bomb-in-workbook', 'unpacked_too_large', lowBytes),
  // G1: the workbooks share one budget of unpacked bytes; each alone would be read.
  bad('bytes-of-workbooks', 'unpacked_too_large', lowBytes),
  bad('lying-workbook-beside', beside('book.xlsx: corrupt')),
  // An archive inside is not opened, so it cannot break a limit.
  bad('bomb-in-nested-archive', zip([good], nested('inner.zip'), guessed('good')), lowBytes),
  bad('tables-with-workbook', 'too_many_tables', { maxTables: 3 }),
  bad('cells-with-workbook', 'too_many_cells', { maxCells: 3 }),
  bad('characters-of-workbooks', 'unpacked_too_large', lowBytes),
  bad('rows-over-in-second', 'too_many_rows', { maxRows: 1_000 }),
  // A6.
  bad(
    'skipped-300',
    zip(
      [good],
      ...Array.from({ length: 100 }, (_, i) => skipped(`images/${i + 1}.png`)),
      { code: 'entry_skipped', detail: 'more', count: 200 },
      guessed('good'),
    ),
  ),
  // F3: nothing was encrypted and nothing was broken.
  bad('only-pictures', 'empty'),
  bad('only-folders', 'empty'),
];
