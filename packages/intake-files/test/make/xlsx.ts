// The Excel files. What each one must give is in `test/cases/xlsx.ts`.
import { archive, type File, zipped } from './archive.ts';
import { type Maker, utf8, utf16 } from './bytes.ts';
import { encryptedWorkbook, oldWorkbook } from './compound.ts';
import {
  type Book,
  blank,
  type CellXml,
  formula,
  merged,
  num,
  parts,
  row,
  rows,
  type Sheet,
  shared,
  t,
  text,
  texts,
  typed,
  withPart,
  worksheet,
} from './workbook.ts';

const book = (b: Book) => zipped(parts(b));
const sheet = (name: string, rowsXml: string, after?: string): Sheet => ({
  name,
  rows: rowsXml,
  ...(after && { after }),
});
/** A workbook of one sheet `Clients`. */
const clients = (rowsXml: string, after?: string) =>
  book({ sheets: [sheet('Clients', rowsXml, after)] });

/** Shared texts of 12 and of 10 characters. */
const LONG = [t('abcdefghijkl'), t('0123456789')];

/** A sheet of two columns, each row a label and a value in one format. */
const formatted = (name: string, formats: (number | string)[], values: [string, string][][]) => ({
  formats,
  sheets: [
    sheet(
      name,
      rows(
        texts('What', 'Value'),
        ...values.flatMap((list, i) =>
          list.map(([what, value]): CellXml[] => [text(what), num(value, i + 1)]),
        ),
      ),
    ),
  ],
});

/** The same part with a prefix `x:` on every element. */
const prefixed = (content: File[1]) =>
  String(content)
    .replace(/<(\/?)([a-zA-Z])/g, '<$1x:$2')
    .replace('xmlns=', 'xmlns:x=');

export const fixed = {
  'three-sheets': () =>
    book({
      shared: [t('Name'), t('City'), t('Ada'), t('London')],
      sheets: [
        sheet(
          'Clients',
          rows([shared(0), shared(1)], [shared(2), shared(3)], [text('Bob'), text('Paris')]),
        ),
        sheet('Orders 2024', rows([text('No'), num(2024)], [num(1), num('12.50')])),
        sheet('Notes & more', rows(texts('Note'), texts('x'), texts('y'))),
      ],
    }),
  'dates-1900': () =>
    book(
      formatted(
        'Dates',
        [14, 'yyyy\\-mm\\-dd', 22, 'dd/mm/yyyy hh:mm', 21, 20, 45, '[$-407]d\\. mmmm\\ yyyy;@'],
        [
          [
            ['day', '45292'],
            ['one', '1'],
            ['before the gap', '59'],
            ['no day', '60'],
            ['after the gap', '61'],
            ['negative', '-1'],
            ['last', '2958465'],
            ['zero in days', '0'],
          ],
          [['leap day', '45351']],
          [
            ['afternoon', '45292.5625'],
            ['nearly midnight', '45292.999999'],
          ],
          [['rounded', '45292.563194444447']],
          [
            ['time', '0.75'],
            ['zero', '0'],
          ],
          [['hours', '0.5']],
          [['minutes', '0.010416666666666666']],
          [['named month', '45292']],
        ],
      ),
    ),
  'dates-1904': () =>
    book({
      ...formatted(
        'Dates',
        [14, 22, 21],
        [
          [
            ['day', '43830'],
            ['one', '1'],
            ['leap day', '59'],
            ['sixty', '60'],
            ['sixty-one', '61'],
            ['negative', '-1'],
          ],
          [['afternoon', '43830.5625']],
          [
            ['time', '0.75'],
            ['zero', '0'],
          ],
        ],
      ),
      date1904: true,
    }),
  durations: () =>
    book(
      formatted(
        'Hours',
        ['[h]:mm', 46, '[mm]:ss', '[s]'],
        [
          [
            ['long', '1.1458333333333333'],
            ['five days', '5'],
            ['negative', '-1.5'],
            ['zero', '0'],
          ],
          [
            ['short', '0.25'],
            ['hundred', '4.1875'],
          ],
          [['minutes', '0.0625']],
          [['seconds', '0.00052083333333333333']],
        ],
      ),
    ),
  // Letters of a date that are quoted, escaped, a colour or a currency make no date.
  'number-formats': () =>
    book(
      formatted(
        'Formats',
        [
          '0.00" days"',
          '[Red]0.00',
          '0\\h',
          '#,##0.00 [$MDH-1]',
          '0%',
          '0.00E+00',
          '_-* #,##0.00\\ "€"_-;-* #,##0.00\\ "€"_-',
          49,
        ],
        [
          [['quoted', '45292']],
          [['colour', '1.5']],
          [['escaped', '8']],
          [['currency', '1234.5']],
          [['percent', '0.25']],
          [['exponent', '1500000']],
          [['euro', '-3.10']],
          [['text', '7']],
        ],
      ),
    ),
  numbers: () =>
    clients(
      rows(
        texts('Value'),
        ...[
          '0.1',
          '1E+21',
          '1E-7',
          '-0',
          '12.50',
          '0.30000000000000004',
          '1234567890123456789',
          '-42',
          '100',
        ].map((n) => [num(n)]),
      ),
    ),
  booleans: () =>
    clients(
      rows(
        texts('Name', 'Active'),
        [text('Ada'), typed('b', '1')],
        [text('Bob'), typed('b', '0')],
        texts('Eve', 'TRUE'),
      ),
    ),
  texts: () =>
    book({
      shared: [
        t(' Ada '),
        '<t>R&amp;D &lt;b&gt; &quot;x&quot;</t>',
        '<t/>',
        '<t>&lt;!DOCTYPE html&gt; 😀</t>',
      ],
      sheets: [
        sheet(
          'Texts',
          rows(
            texts(' Name ', 'Text'),
            [shared(0), text('=1+1')],
            [shared(1), text('007')],
            [shared(3), text('first\nsecond')],
            [text('+49 30'), shared(2)],
            [text(' '), shared(0)],
            [shared(2), shared(2)],
            texts('@x', '-1'),
          ),
        ),
      ],
    }),
  // XML may write any character as its number, one beyond U+FFFF too.
  'character-references': () =>
    book({
      shared: ['<t>J&#252;rgen &#x1F600;</t>', '<t>&#128512;</t>'],
      sheets: [sheet('Clients', rows(texts('Name', 'Sign'), [shared(0), shared(1)]))],
    }),
  'rich-text': () =>
    book({
      shared: [
        '<r><t>Na</t></r><r><rPr><b/></rPr><t>me</t></r>',
        '<r><rPr><i/></rPr><t xml:space="preserve">Ada </t></r><r><t>Lovelace</t></r>',
        '<r><t>東</t></r><r><t>京</t></r><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="0"/>',
        '<t>大阪</t><rPh sb="0" eb="2"><t>オオサカ</t></rPh>',
      ],
      sheets: [
        sheet(
          'Rich',
          rows(
            [shared(0), text('City')],
            [shared(1), shared(2)],
            [
              (ref) => `<c r="${ref}" t="inlineStr"><is><r><t>B</t></r><r><t>ob</t></r></is></c>`,
              shared(3),
            ],
          ),
        ),
      ],
    }),
  formulas: () =>
    book({
      formats: [14],
      sheets: [
        sheet(
          'Sums',
          rows(
            texts('Item', 'Price', 'Total'),
            [text('number'), num(2), formula('<f t="shared" ref="C2:C6" si="0">B2*2</f>', '4')],
            [text('text'), num(3), formula('<f>A3&amp;"!"</f>', 'text!', 'str')],
            [text('yes'), num(4), formula('<f>B4&gt;1</f>', '1', 'b')],
            [text('day'), num(5), formula('<f>DATE(2024,1,2)</f>', '45293', '', 1)],
            [text('shared'), num(6), formula('<f t="shared" si="0"/>', '12')],
            [text('error'), num(7), formula('<f>B7/0</f>', '#DIV/0!', 'e')],
            [text('none'), num(8), formula('<f>B8*2</f>')],
            [text('none either'), formula('<f>1+1</f>'), formula('<f>A9</f>', undefined, 'str')],
          ),
        ),
        sheet('More', rows(texts('Id', 'Sum'), [num(1), formula('<f>SUM(A2:A2)</f>')])),
      ],
    }),
  errors: () =>
    clients(
      rows(
        texts('Name', 'Value'),
        [text('Ada'), typed('e', '#N/A')],
        [text('Bob'), typed('e', '#REF!')],
        [text('Eve'), text('#N/A')],
      ),
    ),
  'merged-header-middle': () =>
    clients(
      rows(
        [text('Name'), text('Address'), blank(0), blank(0), text('Phone')],
        texts('Ada', '1 High Street', 'London', 'UK', '123'),
        [text('Bob'), null, text('Paris'), null, text('456')],
      ),
      merged('B1:D1'),
    ),
  // The merge covers B to D, but D holds nothing in any row.
  'merged-header-end': () =>
    clients(
      rows(
        [text('Name'), text('Contact'), blank(0), blank(0)],
        texts('Ada', 'ada@example.com', '123'),
        texts('Bob', 'bob@example.com'),
      ),
      merged('B1:D1'),
    ),
  'merged-data': () =>
    clients(
      rows(
        texts('City', 'Name', 'Note'),
        texts('London', 'Ada', 'x'),
        [blank(0), text('Bob'), text('y')],
        [text('Paris'), text('both'), blank(0)],
      ),
      merged('A2:A3', 'B4:C4'),
    ),
  'beyond-header': () =>
    clients(
      rows(texts('Name', 'City'), [text('Ada'), text('London'), null, text('vip')], texts('Bob'), [
        text('Eve'),
        text('Rome'),
        null,
        null,
        null,
        blank(0),
      ]),
    ),
  'hidden-and-empty': () =>
    book({
      formats: [14],
      sheets: [
        sheet('Clients', rows(texts('Name'), texts('Ada'))),
        { ...sheet('Hidden', rows(texts('Secret'), texts('a'))), state: 'hidden' },
        sheet('Empty', ''),
        { ...sheet('Very hidden', rows(texts('Id'), [num(1)])), state: 'veryHidden' },
        sheet('Blank', rows([blank(), blank()], [text('')])),
      ],
    }),
  'sheet-order': () =>
    book({
      backwards: true,
      sheets: ['Zulu', 'Alpha', 'Mike'].map((n) => sheet(n, rows(texts('From'), texts(n)))),
    }),
  gaps: () =>
    clients(
      row(2, blank(0), text('')) +
        row(4, null, ...texts('Name', 'City')) +
        row(6, null, ...texts('Ada', 'London')) +
        row(7) +
        row(9, null, null, text('Paris')),
    ),
  'header-values': () =>
    book({
      formats: [14],
      sheets: [
        sheet(
          'Header',
          rows(
            [
              text('Name'),
              text('Name'),
              null,
              num(2024),
              num(45292, 1),
              typed('b', '1'),
              text('Name_2'),
              blank(),
            ],
            [1, 2, 3, 4, 5, 6, 7].map((n) => num(n)),
          ),
        ),
      ],
    }),
  // References may be left out: a cell then follows the one before it.
  'no-references': () =>
    clients(rows(texts('Name', 'Age'), [text('Ada'), num(36)]).replace(/ r="[A-Z]*\d+"/g, '')),
  'prefixed-tags': () =>
    zipped(
      parts({
        shared: [t('Name'), t(' Ada ')],
        sheets: [sheet('Clients', rows([shared(0), text('Age')], [shared(1), num(36)]))],
      }).map(
        ([name, content]): File => [
          name,
          /^xl\/(worksheets|sharedStrings)/.test(name) ? prefixed(content) : content,
        ],
      ),
    ),
  'long-texts': () =>
    book({
      shared: LONG,
      sheets: [
        sheet(
          'Customers 2024',
          rows([shared(0), text('Note')], [shared(1), shared(0)], [text('x'), shared(0)]),
        ),
      ],
    }),
  'header-only': () => clients(rows(texts('Name', 'City'))),
} satisfies Record<string, Maker>;

const names = rows(texts('Name', 'City'), texts('Ada', 'London'));
const SHEET = 'xl/worksheets/sheet1.xml';
/** The parts of a small workbook, with one replaced or left out. */
const spoiled = (name: string, content: File[1] | null, b: Partial<Book> = {}) =>
  zipped(withPart(parts({ sheets: [sheet('Clients', names)], ...b }), name, content));
/** The same parts written byte by byte, one of them described by false headers. */
const lying = (list: File[], name: string, lie: { declared?: number; crc?: number }) =>
  archive(
    list.map(([n, content]) => ({
      name: n,
      data: typeof content === 'string' ? utf8(content) : content,
      method: 8,
      ...(n === name && lie),
    })),
  );
/** 30,000 rows, each 101 characters of XML: 3 MB. */
const LARGE = `<row><c><v>${'1'.padStart(76, '0')}</v></c></row>`.repeat(30_000);
/** `count` rows of one cell below a header. */
const oneColumn = (count: number) =>
  row(1, text('Id')) + '<row><c><v>1</v></c></row>'.repeat(count);

const laughs = Array.from(
  { length: 9 },
  (_, i) => `<!ENTITY l${i + 1} "${`&l${i};`.repeat(10)}">`,
).join('');

export const hostile = {
  encrypted: () => encryptedWorkbook(),
  xls: () => oldWorkbook(),
  'cut-off': () => {
    const whole = fixed['three-sheets']();
    return whole.slice(0, Math.floor(whole.length / 2));
  },
  'rows-over': () => clients(oneColumn(1_001)),
  // 101 rows of 100 columns, one cell in each data row.
  'padding-over': () =>
    clients(
      row(1, ...Array.from({ length: 100 }, (_, i) => num(i))) +
        '<row><c><v>1</v></c></row>'.repeat(101),
    ),
  'tables-over': () =>
    book({ sheets: ['a', 'b', 'c'].map((n) => sheet(n, rows(texts('x'), texts('1')))) }),
  'row-3000000': () =>
    clients(row(1, ...texts('a', 'b', 'c')) + row(3_000_000, ...texts('1', '2', '3'))),
  // The same numbers, hidden from a scan that reads tags and attributes as they stand.
  'row-3000000-disguised': () =>
    spoiled(
      SHEET,
      prefixed(
        worksheet(row(1, ...texts('a', 'b', 'c')) + row(3_000_000, ...texts('1', '2', '3'))),
      ).replaceAll('3000000"', '300000&#48;"'),
    ),
  'cell-zzzzz1': () =>
    clients(row(1, text('Name')).replace('</row>', `${text('far')?.('ZZZZZ1')}</row>`)),
  'cell-xfd2': () =>
    clients(
      row(1, text('Name')) +
        row(2, text('Ada')).replace('</row>', `${text('far')?.('XFD2')}</row>`),
    ),
  // A format without a value in the last cell of a sheet, and an empty last row.
  'styled-to-the-end': () =>
    book({
      formats: [14],
      sheets: [
        sheet(
          'Clients',
          `${names}<row r="1048575"/><row r="1048576">${blank()?.('XFD1048576')}</row>`,
        ),
      ],
    }),
  'doctype-laughs': () =>
    spoiled(
      'xl/sharedStrings.xml',
      `<?xml version="1.0"?><!DOCTYPE sst [<!ENTITY l0 "ha">${laughs}]><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>&l9;</t></si></sst>`,
      {
        shared: [t('x')],
        sheets: [sheet('Clients', rows(texts('Name'), [shared(0)]))],
      },
    ),
  'doctype-outside': () =>
    spoiled(
      SHEET,
      worksheet(
        '<row r="1"><c r="A1" t="inlineStr"><is><t>&x;</t></is></c></row>',
        '',
        '<!DOCTYPE worksheet [<!ENTITY x SYSTEM "file:///etc/passwd">]>',
      ),
    ),
  // Without an entity, in a part that holds no cell.
  'doctype-styles': () => {
    const list = parts({ sheets: [sheet('Clients', names)], formats: [14] });
    const styles = String(list.find(([n]) => n === 'xl/styles.xml')?.[1]);
    return zipped(
      withPart(
        list,
        'xl/styles.xml',
        styles.replace('<styleSheet', '<!DOCTYPE styleSheet><styleSheet'),
      ),
    );
  },
  'doctype-utf16': () =>
    spoiled(
      SHEET,
      utf16(
        `\uFEFF${worksheet(names, '', '<!DOCTYPE worksheet>').replace('UTF-8', 'UTF-16')}`,
        'le',
      ),
    ),
  'sheet-declares-10': () =>
    lying(parts({ sheets: [sheet('Clients', names)] }), SHEET, { declared: 10 }),
  'shared-crc': () =>
    lying(
      parts({
        sheets: [sheet('Clients', rows([shared(0)], [shared(1)]))],
        shared: [t('Name'), t('Ada')],
      }),
      'xl/sharedStrings.xml',
      { crc: 0x12345678 },
    ),
  'unpacked-over': () => clients(LARGE),
  // 30 cells of one text of 100,000 characters.
  'long-shared-text': () =>
    book({
      shared: [`<t>${'x'.repeat(100_000)}</t>`],
      sheets: [
        sheet(
          'Clients',
          rows(
            texts('a', 'b', 'c'),
            ...Array.from({ length: 10 }, () => [shared(0), shared(0), shared(0)]),
          ),
        ),
      ],
    }),
  'proto-sheets': () =>
    book({
      sheets: ['__proto__', 'constructor', 'toString'].map((n) =>
        sheet(n, rows(texts('__proto__', 'hasOwnProperty'), texts('1', '2'))),
      ),
    }),
  'sheet-names-twice': () =>
    book({
      sheets: ['Clients', 'Clients', 'Clients_2', 'clients'].map((n, i) =>
        sheet(n, rows(texts('No'), [num(i + 1)])),
      ),
    }),
  'no-workbook-part': () => spoiled('xl/workbook.xml', null),
  'no-sheet-part': () => spoiled(SHEET, null),
  'sheet-cut-off': () => spoiled(SHEET, worksheet(names).slice(0, -60)),
  'bad-values': () =>
    book({
      shared: [t('Bob')],
      sheets: [
        sheet(
          'Clients',
          rows(
            texts('Name', 'Age'),
            [text('Ada'), num('abc')],
            [shared(99), num(41)],
            [shared(0), num(42)],
          ),
        ),
      ],
    }),
  'no-values': () =>
    book({ sheets: [sheet('One', ''), sheet('Two', rows([text('')], [blank(0)]))] }),
} satisfies Record<string, Maker>;
