// vCard: `test/make/vcard.ts` writes the files; the letters name lines of TIMPR-DETAILS.md.
import type { Cell, ReadNotice } from '../../src/index.ts';
import * as make from '../make/vcard.ts';
import { type Case, committed, cut, type Expected, guessed, ragged, small, table } from './case.ts';

/** The fixed columns of design 14.2, in its order. */
const COLUMNS = [
  'full_name',
  'first_name',
  'last_name',
  'organisation',
  'title',
  'email_1',
  'email_2',
  'email_3',
  'phone_1',
  'phone_2',
  'phone_3',
  'phone_1_type',
  'phone_2_type',
  'phone_3_type',
  'street',
  'city',
  'region',
  'postal_code',
  'country',
  'url',
  'birthday',
  'note',
  'uid',
] as const;
type Card = Partial<Record<(typeof COLUMNS)[number], string>>;

/** The table `cards`; a column a card does not name is an empty cell. */
const cards = (rows: Card[], ...notices: ReadNotice[]): Expected => ({
  bundle: {
    kind: 'vcard',
    tables: [
      table(
        'cards',
        [...COLUMNS],
        rows.map((row) => COLUMNS.map((column): Cell => row[column] ?? null)),
      ),
    ],
  },
  notices,
});

const file = committed('vcard');
const BEYOND = 'email or phone beyond the third';
const jane = { full_name: 'Jane Doe', first_name: 'Jane', last_name: 'Doe' };

export const fixed: Case[] = [
  {
    id: 'version-21',
    fileName: 'jane.vcf',
    bytes: file('version-21'),
    expect: cards([
      {
        ...jane,
        organisation: 'Acme Ltd, Sales',
        title: 'Buyer',
        email_1: 'jane@example.com',
        phone_1: '+44 20 1234',
        phone_1_type: 'work,voice',
        phone_2: '+44 20 5678',
        phone_2_type: 'home,fax',
        street: '12 High Street',
        city: 'London',
        postal_code: 'SW1A 1AA',
        country: 'United Kingdom',
        url: 'https://example.com/jane',
        birthday: '1996-04-15',
        note: 'Met in May',
        uid: 'card-21',
      },
    ]),
  },
  {
    // E1: box, extension and street are joined; a phone without a type has none.
    id: 'version-30',
    fileName: 'juergen.vcf',
    bytes: file('version-30'),
    expect: cards([
      {
        full_name: 'Dr. Jürgen Müller',
        first_name: 'Jürgen',
        last_name: 'Müller',
        organisation: 'Müller GmbH',
        title: 'Geschäftsführer',
        email_1: 'j@example.com',
        email_2: 'privat@example.com',
        phone_1: '+49 30 1',
        phone_1_type: 'work,voice',
        phone_2: '+49 170 2',
        phone_2_type: 'cell',
        phone_3: '+49 30 3',
        street: 'PO Box 7, Suite 2, 1 Main St',
        city: 'Springfield',
        region: 'IL',
        postal_code: '62701',
        country: 'USA',
        url: 'https://example.com',
        birthday: '1996-04-15',
        note: 'VIP',
        uid: 'card-30',
      },
    ]),
  },
  {
    id: 'version-40',
    fileName: 'ana.vcf',
    bytes: file('version-40'),
    expect: cards([
      {
        full_name: 'Ana García',
        first_name: 'Ana',
        last_name: 'García',
        organisation: 'Ejemplo S.L., Ventas, Madrid',
        title: 'Directora',
        email_1: 'ana@example.com',
        phone_1: '+34 91 1',
        phone_1_type: 'voice,home',
        phone_2: '+34 600 2',
        phone_2_type: 'cell',
        street: 'Calle Mayor 1',
        city: 'Madrid',
        region: 'Madrid',
        postal_code: '28013',
        country: 'España',
        url: 'https://example.com/ana',
        birthday: '1996-04-15',
        note: 'uno, dos',
        uid: 'urn:uuid:4fbe8971-0bc3-424c-9c26-36c3e1eff6b1',
      },
    ]),
  },
  {
    // One file, three versions, a blank line between two cards.
    id: 'several-cards',
    fileName: 'book.vcf',
    bytes: file('several-cards'),
    expect: cards([
      {
        full_name: 'Card One',
        first_name: 'Card',
        last_name: 'One',
        phone_1: '1',
        phone_1_type: 'cell',
      },
      {
        full_name: 'Card Two',
        first_name: 'Card',
        last_name: 'Two',
        phone_1: '2',
        phone_1_type: 'home',
      },
      { full_name: 'Card Three', phone_1: '3', phone_1_type: 'work' },
    ]),
  },
  {
    // A fold is the row end and one space or tab, also inside a word, a parameter and a number.
    id: 'folded',
    fileName: 'folded.vcf',
    bytes: file('folded'),
    expect: cards([
      {
        ...jane,
        phone_1: '+1 555 0100',
        phone_1_type: 'work,voice',
        note: 'This is a long note with a tab fold',
      },
    ]),
  },
  {
    // The charset of a property is its own; every byte of the file is ASCII, so nothing is guessed.
    // A soft break may fall inside one character, and the encoding is no phone type.
    id: 'quoted-printable',
    fileName: 'nokia.vcf',
    bytes: file('quoted-printable'),
    expect: cards([
      {
        full_name: 'Jürgen Müller',
        first_name: 'Jürgen',
        last_name: 'Müller',
        title: 'Geschäftsführer',
        phone_1: '+49 170 1',
        phone_1_type: 'cell',
        note: 'Zeile eins\nZeile zwei: 1 = 1, café',
      },
    ]),
  },
  {
    // C1: a 2.1 card in Windows-1252 that names no charset.
    id: 'windows-1252',
    fileName: 'outlook.vcf',
    bytes: file('windows-1252'),
    expect: cards(
      [
        {
          full_name: 'François Lefèvre',
          first_name: 'François',
          last_name: 'Lefèvre',
          note: 'Le client a été rappelé à Besançon après la fête, déjà prévenu',
        },
      ],
      guessed('cards', 'windows-1252'),
    ),
  },
  {
    // C1: the file is ASCII, the bytes behind the quoted-printable are not UTF-8.
    id: 'quoted-printable-no-charset',
    fileName: 'phone.vcf',
    bytes: file('quoted-printable-no-charset'),
    expect: cards(
      [
        {
          full_name: 'Paul Lefevre',
          first_name: 'Paul',
          last_name: 'Lefevre',
          note: 'Le client a été rappelé après la fête, déjà prévenu',
        },
      ],
      guessed('cards', 'windows-1252'),
    ),
  },
  {
    // `item1.` is no part of a name; `pref` is no type, so the first phone has none.
    id: 'groups',
    fileName: 'icloud.vcf',
    bytes: file('groups'),
    expect: cards([
      {
        full_name: 'Marie Curie',
        first_name: 'Marie',
        last_name: 'Curie',
        email_1: 'marie@example.com',
        phone_1: '+33 1 1',
        phone_2: '+33 6 2',
        phone_2_type: 'iphone,cell,voice',
        street: '5 Rue de Rivoli',
        city: 'Paris',
        postal_code: '75001',
        country: 'France',
      },
    ]),
  },
  {
    // E2: split first, then unescape in one pass: `\\n` is a backslash and an n.
    id: 'escaped',
    fileName: 'smith.vcf',
    bytes: file('escaped'),
    expect: cards([
      {
        full_name: 'Al Smith; Jones',
        first_name: 'Al',
        last_name: 'Smith; Jones',
        organisation: 'Smith; Sons, R, D',
        street: 'Unit 5; rear',
        city: 'Leeds',
        postal_code: 'LS1',
        country: 'UK',
        note: 'line one\nline two, with ; and C:\\new',
      },
    ]),
  },
  {
    id: 'quoted-types',
    fileName: 'quoted.vcf',
    bytes: file('quoted-types'),
    expect: cards([
      {
        full_name: 'Q',
        phone_1: '1',
        phone_1_type: 'home,voice',
        phone_2: '2',
        phone_2_type: 'work,fax',
        street: '1 Main Road',
        city: 'London',
        postal_code: 'W1',
        country: 'UK',
      },
    ]),
  },
  {
    // E1: one phone and two emails are dropped.
    id: 'four-phones',
    fileName: 'many.vcf',
    bytes: file('four-phones'),
    expect: cards(
      [
        {
          full_name: 'Many',
          email_1: 'a@example.com',
          email_2: 'b@example.com',
          email_3: 'c@example.com',
          phone_1: '1',
          phone_1_type: 'work',
          phone_2: '2',
          phone_3: '3',
          phone_3_type: 'cell',
        },
        { full_name: 'Few', phone_1: '5' },
      ],
      ragged('cards', 3, BEYOND),
    ),
  },
  {
    id: 'lf-rows',
    fileName: 'unix.vcf',
    bytes: file('lf-rows'),
    expect: cards([
      { ...jane, phone_1: '+44 20 1', phone_1_type: 'work', uid: 'u-1' },
      { ...jane, phone_1: '+44 20 1', phone_1_type: 'work', uid: 'u-2' },
    ]),
  },
  {
    // E1: `full_name` from the parts there are.
    id: 'no-full-name',
    fileName: 'names.vcf',
    bytes: file('no-full-name'),
    expect: cards([
      jane,
      { full_name: 'Only', last_name: 'Only' },
      { full_name: 'Just A Name' },
      { full_name: 'Cher', first_name: 'Cher' },
    ]),
  },
  {
    // E2: read as 3.0.
    id: 'unknown-version',
    fileName: 'future.vcf',
    bytes: file('unknown-version'),
    expect: cards([{ ...jane, phone_1: '1', phone_1_type: 'work,voice', note: 'a, b' }]),
  },
  {
    id: 'birthdays',
    fileName: 'birthdays.vcf',
    bytes: file('birthdays'),
    expect: cards([
      { full_name: 'A', birthday: '1996-04-15' },
      { full_name: 'B', birthday: '1996-04-15' },
      { full_name: 'C', birthday: '--0415' },
      { full_name: 'D', birthday: '--04-15' },
    ]),
  },
  {
    id: 'lower-case',
    fileName: 'lower.vcf',
    bytes: file('lower-case'),
    expect: cards([{ ...jane, phone_1: '1', phone_1_type: 'work' }]),
  },
  {
    // E1: the first address, URL and note.
    id: 'first-of-many',
    fileName: 'homes.vcf',
    bytes: file('first-of-many'),
    expect: cards([
      {
        full_name: 'Two Homes',
        street: 'First 1',
        city: 'Rome',
        postal_code: '001',
        country: 'Italy',
        url: 'https://one.example.com',
        note: 'first note',
      },
    ]),
  },
  {
    // C1: a mark decides, without a notice.
    id: 'utf16le-mark',
    fileName: 'zoe.vcf',
    bytes: file('utf16le-mark'),
    expect: cards([
      { full_name: 'Zoë Çelik', first_name: 'Zoë', last_name: 'Çelik', note: '日本' },
    ]),
  },
];

export const hostile: Case[] = [
  {
    // E2: the whole cards are kept.
    id: 'cut-off',
    fileName: 'cut.vcf',
    bytes: make.hostile['cut-off'],
    ...small,
    expect: cards(
      [
        { full_name: 'A', phone_1: '1' },
        { full_name: 'B', phone_1: '2' },
      ],
      ragged('cards', 1, 'last card cut off'),
    ),
  },
  {
    id: 'cut-off-only',
    fileName: 'cut.vcf',
    bytes: make.hostile['cut-off-only'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    // 500,000 soft breaks: joining them one by one takes quadratic time.
    id: 'soft-breaks-2mb',
    fileName: 'soft.vcf',
    bytes: make.hostile['soft-breaks-2mb'],
    maxMs: 2_000,
    expect: cards(
      [{ full_name: 'Soft', phone_1: '1', phone_1_type: 'work', note: 'a'.repeat(100_000) }],
      cut('cards', 1),
    ),
  },
  {
    id: 'folds-2mb',
    fileName: 'folds.vcf',
    bytes: make.hostile['folds-2mb'],
    maxMs: 2_000,
    expect: cards(
      [
        {
          full_name: 'Folds',
          phone_1: '1',
          phone_1_type: 'work',
          note: `x${'a'.repeat(99_999)}`,
        },
      ],
      cut('cards', 1),
    ),
  },
  {
    // A3: names of properties, parameters, types and groups.
    id: 'proto-property',
    fileName: 'proto.vcf',
    bytes: make.hostile['proto-property'],
    ...small,
    expect: cards([
      {
        full_name: 'Safe',
        email_1: 'a@example.com',
        phone_1: '1',
        phone_1_type: 'home',
        phone_2: '2',
        phone_2_type: 'constructor',
      },
    ]),
  },
  {
    // E2: 20,000 beginnings and no whole card.
    id: 'begin-without-end',
    fileName: 'begin.vcf',
    bytes: make.hostile['begin-without-end'],
    ...small,
    expect: { code: 'corrupt' },
  },
  {
    id: 'phones-100000',
    fileName: 'phones.vcf',
    bytes: make.hostile['phones-100000'],
    maxMs: 2_000,
    expect: cards(
      [{ full_name: 'Phones', phone_1: '1', phone_2: '1', phone_3: '1' }],
      ragged('cards', 99_997, BEYOND),
    ),
  },
  {
    id: 'rows-over',
    fileName: 'rows.vcf',
    bytes: make.hostile['rows-over'],
    limits: { maxRows: 1_000 },
    ...small,
    expect: { code: 'too_many_rows' },
  },
  {
    // G2: 100 cards of 23 columns, most of them empty.
    id: 'cells-over',
    fileName: 'cells.vcf',
    bytes: make.hostile['cells-over'],
    limits: { maxCells: 2_000 },
    ...small,
    expect: { code: 'too_many_cells' },
  },
];
