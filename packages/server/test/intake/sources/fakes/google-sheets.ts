// A made-up Google Sheets for the kit (kit.ts): `spreadsheets.get` as the section "Google Sheets
// facts" of the report of TIMPVGS01 says Google answers it. Stricter than Google: the query is
// exactly `fields`, `prettyPrint=false` and, for cells, `ranges`; `fields` is one of four masks; a
// range that leaves the grid is refused. What a complete read must give is written out by hand
// below. Every name, address and number is invented.
import type { Json, JsonObject } from '@erp/config';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import type { AnswerChange, FakeObject, FakeRow, FakeWorld, SourceFake } from '../kit.ts';
import { GOOGLE_SIGN_IN_HOSTS, googleError, json, readQuery, signedIn } from './google.ts';

const HOST = 'sheets.googleapis.com';

export const SPREADSHEET_A = 'erpFakeSheetA-kundregister-000001';
export const SPREADSHEET_B = 'erpFakeSheetB-orders-us-shop-00002';
/** Not in `params`: small tabs for tests of one rule. */
export const SMALL_ID = 'erpFakeSheetC-small-tabs-00000003';
/** An Excel file that only lies in Drive. */
export const EXCEL_ID = 'erpFakeExcelFileInDrive-00000004';
/** A spreadsheet the person has no right to. */
export const PRIVATE_ID = 'erpFakePrivateSheet-0000000000005';

export const MASKS = {
  spreadsheet:
    'spreadsheetId,properties(title,locale,timeZone),sheets(properties(sheetId,title,index,sheetType,hidden,gridProperties(rowCount,columnCount)))',
  heads: 'sheets(properties(sheetId),data(rowData(values(formattedValue))))',
  cells:
    'sheets(properties(sheetId,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type,pattern))))))',
  access: 'spreadsheetId',
} as const;

// ---------- the data ----------

interface GridCell {
  value: JsonObject;
  shown: string;
  format?: { type: string; pattern: string };
}

type Row = (GridCell | undefined)[];

interface Tab {
  id: number;
  title: string;
  type: 'GRID' | 'OBJECT';
  hidden: boolean;
  columnCount: number;
  /** One per grid row, so its length is `rowCount`. */
  rows: Row[];
  /** The header's row number; 0 for a tab without one. */
  header: number;
  /** The columns `fields` finds. */
  found: number;
}

interface Spreadsheet {
  title: string;
  locale: string;
  timeZone: string;
  tabs: Tab[];
}

const two = (n: number): string => String(n).padStart(2, '0');
/** The day of a serial number, as a sheet shows it. */
const day = (serial: number): string =>
  new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);

const text = (s: string): GridCell => ({ value: { stringValue: s }, shown: s });
const number = (n: number, shown = String(n), type?: string, pattern = ''): GridCell => ({
  value: { numberValue: n },
  shown,
  ...(type !== undefined && { format: { type, pattern } }),
});
const bool = (b: boolean): GridCell => ({ value: { boolValue: b }, shown: b ? 'SANT' : 'FALSKT' });
const failed = (type: string, shown: string): GridCell => ({
  value: { errorValue: { type, message: 'Made up.' } },
  shown,
});

const date = (serial: number, shown = day(serial)): GridCell =>
  number(serial, shown, 'DATE', 'yyyy-mm-dd');
const dateTime = (serial: number, clock: string): GridCell =>
  number(serial, `${day(serial)} ${clock}`, 'DATE_TIME', 'yyyy-mm-dd hh:mm');
const SEK = '#,##0.00 [$kr-41D]';
const money = (n: number, shown: string, pattern = SEK): GridCell =>
  number(n, shown, 'CURRENCY', pattern);
const kronor = (n: number): string => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')},00 kr`;
const percent = (n: number, shown: string): GridCell => number(n, shown, 'PERCENT', '0%');
const clock = (n: number, shown: string): GridCell => number(n, shown, 'TIME', 'hh:mm');

/** A grid of `rowCount` rows; `row` fills those from `first` to `last`. */
function grid(
  rowCount: number,
  head: string[],
  first: number,
  last: number,
  row: (n: number) => Row,
): Row[] {
  const rows: Row[] = Array.from({ length: rowCount }, () => []);
  if (head.length > 0) rows[first - 2] = head.map((h) => (h === '' ? undefined : text(h)));
  for (let n = first; n <= last; n += 1) rows[n - 1] = row(n);
  return rows;
}

const HEADERS = [
  'Namn',
  'E-post',
  'Telefon',
  '',
  'Postnr',
  'Namn',
  'Kund sedan',
  'Senast kontakt',
  'Belopp',
  'Rabatt',
  'Aktiv',
  'Ring kl',
  'Status',
  'Anteckning',
  'Mobil',
];
/** Places in a row of `Kunder`, from 0. */
const AT = {
  extra: 3,
  phone: 2,
  post: 4,
  since: 6,
  last: 7,
  amount: 8,
  discount: 9,
  active: 10,
  call: 11,
  status: 12,
  note: 13,
  mobile: 14,
  binder: 15,
  beyond: 17,
} as const;
const BLANK = [7, 789, 790, 1500, 1501, 1502];
const LAST_ROW = 3250;

/** The row the formula makes; rows 2001 and 2002 are alike in every cell. */
function customer(n: number): Row {
  const k = n === 2002 ? 2001 : n;
  const discount = k % 5;
  const hour = 9 + (k % 8);
  const row: Row = [
    text(`Kund ${k}`),
    text(`kund${k}@example.com`),
    text(`08-465 004 ${two(k % 100)}`),
    undefined,
    number(
      11_000 + (k % 1000),
      `11${String(k % 1000).padStart(3, '0')}`.replace(/(..)$/, ' $1'),
      'NUMBER',
      '000 00',
    ),
    text(`Kontakt ${k}`),
    date(45_000 + (k % 900)),
    dateTime(45_658 + (k % 300) + 0.5, '12:00'),
    money(1000 + k, kronor(1000 + k)),
    percent([0, 0.05, 0.1, 0.15, 0.2][discount] as number, `${discount * 5} %`),
    bool(k % 2 === 0),
    clock(hour / 24, `${two(hour)}:00`),
    text(['Ny', 'Kund', 'Vilande'][k % 3] as string),
    text(`Rad ${k}`),
    text(`070-174 06 ${two(k % 100)}`),
  ];
  if (n >= 100 && n % 100 === 0) row[AT.binder] = text(`Pärm ${n / 100}`);
  return row;
}

/** The rows of `Kunder` written by hand. */
const BY_HAND: Record<number, Partial<Record<keyof typeof AT, GridCell>>> = {
  5: { extra: text('Kontor') },
  9: { phone: number(701_234_567, '0701234567', 'NUMBER', '0000000000') },
  10: { phone: number(701_234_567) },
  11: { post: number(45_134, '451 34', 'NUMBER', '000 00') },
  12: { since: date(46_083), last: dateTime(46_083.5625, '13:30') },
  13: { last: dateTime(46_204.5, '12:00') },
  14: {
    amount: money(1250.5, '1 250,50 kr'),
    discount: percent(0.25, '25 %'),
    call: clock(0.375, '09:00'),
    active: bool(true),
  },
  15: { status: failed('N_A', '#N/A') },
  16: { note: text('a'.repeat(40_000)) },
  17: { note: text('Rad ett\nrad "två" och \'tre\'\r\n=1+1 🎉 a|b') },
  18: { since: date(-30, '1899-11-30') },
  19: { since: text('2 mars 2026') },
  20: { mobile: number(701_740_605, '070-174 06 05', 'NUMBER', '000-000 00 00') },
  21: { post: number(1234, '012 34', 'NUMBER', '000 00') },
  22: { mobile: number(46_701_740_606, '+46 70 174 06 06', 'NUMBER', '+## ## ### ## ##') },
  23: { amount: money(1023, '1 023,00 kr', '#,##0.00 "kr"') },
  24: { status: failed('LOADING', 'Loading...') },
  25: { since: date(46_083.25, '2026-03-02') },
  900: { beyond: text('Utanför') },
};

function customerRow(n: number): Row {
  if (BLANK.includes(n)) return [];
  // Ragged: two cells only.
  if (n === 4) return customer(n).slice(0, 2);
  const row = customer(n);
  for (const [name, cell] of Object.entries(BY_HAND[n] ?? {})) {
    row[AT[name as keyof typeof AT]] = cell;
  }
  return row;
}

const tab = (
  id: number,
  title: string,
  columnCount: number,
  rows: Row[],
  header: number,
  found: number,
): Tab => ({ id, title, type: 'GRID', hidden: false, columnCount, rows, header, found });

const TOWNS = ['Lund', 'Umeå', 'Örebro'];
export const QUOTED_TITLE = 'Kund\'s "2025"!A1';

function spreadsheets(): Map<string, Spreadsheet> {
  const customers = grid(3400, HEADERS, 3, LAST_ROW, customerRow);
  customers[0] = [text('Kundregister för det påhittade företaget')];
  const members = grid(26, ['Namn', 'Ort', 'Antal'], 2, 26, (n) => [
    text(`Medlem ${n}`),
    text(TOWNS[n % 3] as string),
    number(n),
  ]);
  const old = grid(25, ['Gammal kund'], 2, 25, (n) => [text(`Arkiv ${n}`)]);
  const orders = grid(100, ['Order', 'Customer', 'Created'], 2, 31, (n) => [
    text(`SO-${1000 + n}`),
    text(`Buyer ${n}`),
    n === 2
      ? dateTime(46_083.5625, '13:30')
      : n === 3
        ? dateTime(46_204.5, '12:00')
        : dateTime(46_000 + n + 0.25, '06:00'),
  ]);
  const small = grid(4, ['Namn', 'Ort'], 2, 4, (n) => [
    text(`Rad ${n}`),
    text(TOWNS[n - 2] as string),
  ]);
  return new Map<string, Spreadsheet>([
    [
      SPREADSHEET_A,
      {
        title: 'Kundregister (påhittat)',
        locale: 'sv_SE',
        timeZone: 'Europe/Stockholm',
        tabs: [
          tab(0, 'Kunder', 26, customers, 2, 16),
          tab(4711, QUOTED_TITLE, 5, members, 1, 3),
          tab(
            12,
            'Tom',
            26,
            grid(1000, [], 1, 0, () => []),
            0,
            0,
          ),
          { ...tab(13, 'Diagram', 0, [], 0, 0), type: 'OBJECT' },
          { ...tab(14, 'Dold', 1, old, 1, 1), hidden: true },
        ],
      },
    ],
    [
      SPREADSHEET_B,
      {
        title: 'Shop orders (made up)',
        locale: 'en_US',
        timeZone: 'GMT-07:00',
        tabs: [tab(99, 'Orders', 26, orders, 1, 3)],
      },
    ],
    [
      SMALL_ID,
      {
        title: 'Små flikar',
        locale: 'sv_SE',
        timeZone: 'Europe/Stockholm',
        tabs: [
          tab(7, 'Liten', 26, small, 1, 2),
          tab(
            8,
            'Bara rubrik',
            26,
            grid(10, ['Namn', 'Ort'], 2, 1, () => []),
            1,
            2,
          ),
        ],
      },
    ],
  ]);
}

// ---------- the answers ----------

interface Range {
  title: string;
  from: number;
  to: number;
  first: number;
  last: number;
}

const columnNumber = (letters: string): number =>
  [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);

/** `'<title, ' doubled>'!A1:Z20`, else `null`. */
function rangeOf(written: string): Range | null {
  const match = /^'((?:[^']|'')+)'!([A-Z]{1,3})([1-9]\d{0,7}):([A-Z]{1,3})([1-9]\d{0,7})$/.exec(
    written,
  );
  if (match === null) return null;
  const [, title = '', first = '', from = '', last = '', to = ''] = match;
  return {
    title: title.replaceAll("''", "'"),
    from: Number(from),
    to: Number(to),
    first: columnNumber(first),
    last: columnNumber(last),
  };
}

type Mask = keyof typeof MASKS;

interface Asked {
  id: string;
  mask: Mask;
  ranges: Range[];
}

/** What a request asks for, or the answer that refuses it. */
function askedOf(req: RecordedRequest): Asked | TestReply {
  const id = /^\/v4\/spreadsheets\/([A-Za-z0-9_-]+)$/.exec(req.path)?.[1];
  if (req.method !== 'GET' || id === undefined) {
    return googleError(404, 'NOT_FOUND', 'Requested entity was not found.');
  }
  const query = readQuery(req.url, { fields: 'once', prettyPrint: 'once', ranges: 'repeated' });
  if (query.refused !== undefined) return query.refused;
  const bad = (why: string) => googleError(400, 'INVALID_ARGUMENT', why);
  const fields = query.values.get('fields')?.[0];
  const mask = (Object.keys(MASKS) as Mask[]).find((name) => MASKS[name] === fields);
  if (mask === undefined) return bad('Request contains an unknown field mask.');
  if (query.values.get('prettyPrint')?.[0] !== 'false') return bad('prettyPrint must be false.');
  const written = query.values.get('ranges') ?? [];
  const cells = mask === 'heads' || mask === 'cells';
  if (cells !== written.length > 0) return bad('Ranges are asked for cells, and only for them.');
  const ranges: Range[] = [];
  for (const one of written) {
    const range = rangeOf(one);
    if (range === null) return bad(`Unable to parse range: ${one}`);
    ranges.push(range);
  }
  return { id, mask, ranges };
}

/** As Google writes it: a number that is 0 is left out. */
const unlessZero = (name: string, n: number): JsonObject => (n === 0 ? {} : { [name]: n });

function cellJson(cell: GridCell | undefined, mask: 'heads' | 'cells'): JsonObject {
  if (cell === undefined) return {};
  if (mask === 'heads') return { formattedValue: cell.shown };
  return {
    effectiveValue: { ...cell.value },
    formattedValue: cell.shown,
    ...(cell.format !== undefined && { effectiveFormat: { numberFormat: { ...cell.format } } }),
  };
}

/** Without the empty objects at the end. */
function trimmed(list: JsonObject[]): JsonObject[] {
  let end = list.length;
  while (end > 0 && Object.keys(list[end - 1] as JsonObject).length === 0) end -= 1;
  return list.slice(0, end);
}

/** `only`: the rows that are written; the others count as empty. */
function blockOf(
  found: Tab,
  range: Range,
  mask: 'heads' | 'cells',
  only?: (row: number) => boolean,
): JsonObject {
  const rowData = trimmed(
    found.rows.slice(range.from - 1, range.to).map((row, i): JsonObject => {
      if (only !== undefined && !only(range.from + i)) return {};
      const values: JsonObject[] = [];
      for (let c = range.first; c <= range.last; c += 1) values.push(cellJson(row[c - 1], mask));
      const kept = trimmed(values);
      return kept.length === 0 ? {} : { values: kept };
    }),
  );
  return {
    ...(mask === 'cells' && unlessZero('startRow', range.from - 1)),
    ...(mask === 'cells' && unlessZero('startColumn', range.first - 1)),
    ...(rowData.length > 0 && { rowData }),
  };
}

const gridOf = (found: Tab): JsonObject => ({
  rowCount: found.rows.length,
  columnCount: found.columnCount,
});

/**
 * `headerOnly`: every row but the header counts as empty, and so do the rows below the grid: after
 * `next` has moved its end, the kit asks for rows there and wants an empty page, not a 400.
 */
function answerOf(
  data: ReadonlyMap<string, Spreadsheet>,
  asked: Asked,
  headerOnly = false,
): TestReply {
  const { id, mask, ranges } = asked;
  if (id === EXCEL_ID) {
    return googleError(
      400,
      'FAILED_PRECONDITION',
      'This operation is not supported for this file.',
    );
  }
  if (id === PRIVATE_ID) {
    return googleError(403, 'PERMISSION_DENIED', 'The caller does not have permission.');
  }
  const spreadsheet = data.get(id);
  if (spreadsheet === undefined) {
    return googleError(404, 'NOT_FOUND', 'Requested entity was not found.');
  }
  if (mask === 'access') return json({ spreadsheetId: id });
  if (mask === 'spreadsheet') {
    const { title, locale, timeZone, tabs } = spreadsheet;
    return json({
      spreadsheetId: id,
      properties: { title, locale, timeZone },
      sheets: tabs.map((one, index) => ({
        properties: {
          ...unlessZero('sheetId', one.id),
          title: one.title,
          ...unlessZero('index', index),
          sheetType: one.type,
          ...(one.hidden && { hidden: true }),
          ...(one.type === 'GRID' && { gridProperties: gridOf(one) }),
        },
      })),
    });
  }
  const blocks = new Map<Tab, JsonObject[]>();
  for (const range of ranges) {
    const found = spreadsheet.tabs.find((one) => one.title === range.title);
    if (
      found === undefined ||
      range.from > range.to ||
      range.first > range.last ||
      (range.to > found.rows.length && !headerOnly) ||
      range.last > found.columnCount
    ) {
      return googleError(400, 'INVALID_ARGUMENT', `Unable to parse range: ${range.title}`);
    }
    const only = headerOnly ? (row: number) => row === found.header : undefined;
    const list = blocks.get(found) ?? [];
    list.push(blockOf(found, range, mask, only));
    blocks.set(found, list);
  }
  const sheets = spreadsheet.tabs
    .filter((one) => blocks.has(one))
    .map((one) => {
      const properties: JsonObject = {
        ...unlessZero('sheetId', one.id),
        ...(mask === 'cells' && { gridProperties: gridOf(one) }),
      };
      return {
        ...(Object.keys(properties).length > 0 && { properties }),
        data: blocks.get(one) as JsonObject[],
      };
    });
  return json({ sheets });
}

// ---------- the world ----------

function world(): FakeWorld {
  const data = spreadsheets();
  const tabOf = (object: string): Tab => {
    const [id = '', sheet] = object.split(':');
    const found = data.get(id)?.tabs.find((one) => String(one.id) === sheet);
    if (found === undefined) throw new Error(`the fake has no tab ${object}`);
    return found;
  };
  return {
    answer(req, tokens) {
      const refused = signedIn(req, tokens);
      if (refused !== null) return refused;
      const asked = askedOf(req);
      return 'mask' in asked ? answerOf(data, asked) : asked;
    },
    addField(object) {
      const found = tabOf(object);
      const at = found.found;
      found.rows.forEach((row, i) => {
        if (i + 1 === found.header) row[at] = text('Nytt fält');
        else if (i + 1 > found.header && row.some((cell) => cell !== undefined)) {
          row[at] = text(`Nytt ${i + 1}`);
        }
      });
      found.found += 1;
      found.columnCount = Math.max(found.columnCount, found.found);
    },
    deleteRow(object, id) {
      const found = tabOf(object);
      const row = Number(id);
      if (!Number.isInteger(row) || row < 1 || row > found.rows.length) {
        throw new Error(`the fake has no row ${id} in ${object}`);
      }
      found.rows.splice(row - 1, 1);
      if (row < found.header) found.header -= 1;
    },
    change() {},
    expireMarks() {},
    expireCursors() {},
  };
}

// ---------- what the kit writes into an answer ----------

/** The answers as the fake first gives them; only read. */
let pristine: Map<string, Spreadsheet> | undefined;
const first = (): Map<string, Spreadsheet> => {
  pristine ??= spreadsheets();
  return pristine;
};

/** The parts of an answer that `edit` writes into. */
interface Sheet {
  properties?: { gridProperties?: JsonObject };
  data?: { startRow?: Json; rowData?: { values?: JsonObject[] }[] }[];
}

const stringOf = (cell: JsonObject): string | undefined => {
  const value = (cell.effectiveValue as JsonObject | undefined)?.stringValue;
  return typeof value === 'string' ? value : undefined;
};

/**
 * Data rows are those of a page: with several ranges the rows of the last one (the others are the
 * header and the last row handed on), with one range the rows below the header.
 */
function editRows(asked: Asked, sheets: Sheet[], change: (row: JsonObject) => JsonObject): void {
  const range = asked.ranges.at(-1);
  const block = sheets[0]?.data?.[asked.ranges.length - 1];
  if (range === undefined || block === undefined) return;
  const header =
    asked.ranges.length > 1
      ? 0
      : (first()
          .get(asked.id)
          ?.tabs.find((one) => one.title === range.title)?.header ?? 0);
  // The numbers come from the block as it was given, not as an earlier row may have left it.
  const start = typeof block.startRow === 'number' ? block.startRow : 0;
  (block.rowData ?? []).forEach((row, i) => {
    const rowNumber = start + i + 1;
    const values = row.values;
    if (rowNumber <= header || values === undefined) return;
    const cell = values.find((one) => stringOf(one) !== undefined);
    const before = cell === undefined ? '' : (stringOf(cell) as string);
    const after = change({ rowNumber, text: before });
    if (after.text !== before) {
      const target = cell ?? (values[0] as JsonObject);
      target.effectiveValue = { stringValue: after.text as Json };
      target.formattedValue = after.text as Json;
    }
    // A number that is gone is written as `null`: left out, the block would start at row 1.
    if (after.rowNumber !== rowNumber) block.startRow = (after.rowNumber ?? null) as Json;
  });
}

function edit(req: RecordedRequest, body: JsonObject, change: AnswerChange): JsonObject {
  const asked = askedOf(req);
  let out = structuredClone(body);
  if (change.noRows === true && 'mask' in asked) {
    const reply = answerOf(first(), asked, true);
    if (!('hang' in reply)) out = JSON.parse(reply.body as string) as JsonObject;
  }
  const sheets = (out.sheets ?? []) as Sheet[];
  if (change.row !== undefined && 'mask' in asked && asked.mask === 'cells') {
    editRows(asked, sheets, change.row);
  }
  if (change.next !== undefined) {
    const end = /^\d+$/.test(change.next) ? 5_000_000 : change.next;
    for (const sheet of sheets) {
      if (sheet.properties?.gridProperties) sheet.properties.gridProperties.rowCount = end;
    }
  }
  return out;
}

// ---------- what a complete read gives, written by hand ----------

const EXPECTED_CUSTOMERS: Record<number, FakeRow['cells']> = {
  3: {
    Namn: 'Kund 3',
    'E-post': 'kund3@example.com',
    Telefon: '08-465 004 03',
    column_4: null,
    Postnr: '11003',
    Namn_2: 'Kontakt 3',
    'Kund sedan': '2023-03-18',
    'Senast kontakt': '2025-01-04T11:00:00.000Z',
    Belopp: '1003',
    Belopp_currency: 'SEK',
    Rabatt: '0.15',
    Aktiv: 'false',
    'Ring kl': '12:00:00',
    Status: 'Ny',
    Anteckning: 'Rad 3',
    Mobil: '070-174 06 03',
    column_16: null,
    row_number: '3',
  },
  4: {
    Namn: 'Kund 4',
    'E-post': 'kund4@example.com',
    Telefon: null,
    Belopp: null,
    Belopp_currency: null,
    Status: null,
    Mobil: null,
    row_number: '4',
  },
  5: { column_4: 'Kontor' },
  9: { Telefon: '0701234567' },
  10: { Telefon: '701234567' },
  11: { Postnr: '45134' },
  12: { 'Kund sedan': '2026-03-02', 'Senast kontakt': '2026-03-02T12:30:00.000Z' },
  13: { 'Senast kontakt': '2026-07-01T10:00:00.000Z' },
  14: {
    Belopp: '1250.5',
    Belopp_currency: 'SEK',
    Rabatt: '0.25',
    'Ring kl': '09:00:00',
    Aktiv: 'true',
  },
  15: { Status: null },
  16: { Anteckning: 'a'.repeat(40_000) },
  17: { Anteckning: 'Rad ett\nrad "två" och \'tre\'\r\n=1+1 🎉 a|b' },
  18: { 'Kund sedan': '1899-11-30' },
  19: { 'Kund sedan': '2 mars 2026' },
  20: { Mobil: '070-174 06 05' },
  21: { Postnr: '012 34' },
  22: { Mobil: '+46 70 174 06 06' },
  23: { Belopp: '1023', Belopp_currency: null },
  24: { Status: null },
  25: { 'Kund sedan': '2026-03-02' },
  100: { column_16: 'Pärm 1' },
  900: { Namn: 'Kund 900', row_number: '900' },
  2001: { Namn: 'Kund 2001', 'E-post': 'kund2001@example.com', row_number: '2001' },
  2002: { Namn: 'Kund 2001', 'E-post': 'kund2001@example.com', row_number: '2002' },
  3250: { Namn: 'Kund 3250', row_number: '3250' },
};

/** The rows from `from` to `to` without `blank`, with the cells written by hand. */
function expected(
  from: number,
  to: number,
  cells: Record<number, FakeRow['cells']>,
  blank: readonly number[] = [],
): FakeRow[] {
  const rows: FakeRow[] = [];
  for (let n = from; n <= to; n += 1) {
    if (blank.includes(n)) continue;
    const known = cells[n];
    rows.push({ id: String(n), changedAt: null, ...(known !== undefined && { cells: known }) });
  }
  return rows;
}

const object = (key: string, columns: string[], rows: FakeRow[]): FakeObject => ({
  key,
  idField: 'row_number',
  changes: 'full',
  paging: 'offset',
  columns: [...columns, 'row_number'],
  rows,
  raw: { id: 'rowNumber', text: 'text', textColumn: columns[0] as string },
});

const objects: readonly FakeObject[] = [
  object(
    `${SPREADSHEET_A}:0`,
    [
      'Namn',
      'E-post',
      'Telefon',
      'column_4',
      'Postnr',
      'Namn_2',
      'Kund sedan',
      'Senast kontakt',
      'Belopp',
      'Belopp_currency',
      'Rabatt',
      'Aktiv',
      'Ring kl',
      'Status',
      'Anteckning',
      'Mobil',
      'column_16',
    ],
    expected(3, LAST_ROW, EXPECTED_CUSTOMERS, BLANK),
  ),
  object(
    `${SPREADSHEET_A}:4711`,
    ['Namn', 'Ort', 'Antal'],
    expected(2, 26, {
      2: { Namn: 'Medlem 2', Ort: 'Örebro', Antal: '2', row_number: '2' },
      26: { Namn: 'Medlem 26', Ort: 'Örebro', Antal: '26', row_number: '26' },
    }),
  ),
  object(
    `${SPREADSHEET_A}:14`,
    ['Gammal kund'],
    expected(2, 25, {
      2: { 'Gammal kund': 'Arkiv 2', row_number: '2' },
      25: { 'Gammal kund': 'Arkiv 25', row_number: '25' },
    }),
  ),
  object(
    `${SPREADSHEET_B}:99`,
    ['Order', 'Customer', 'Created'],
    expected(2, 31, {
      2: {
        Order: 'SO-1002',
        Customer: 'Buyer 2',
        Created: '2026-03-02T20:30:00.000Z',
        row_number: '2',
      },
      3: { Created: '2026-07-01T19:00:00.000Z' },
      31: { Order: 'SO-1031', Customer: 'Buyer 31', row_number: '31' },
    }),
  ),
];

export const googleSheetsFake: SourceFake = {
  hosts: [HOST, ...GOOGLE_SIGN_IN_HOSTS],
  entries: [{ connector: 'google_sheets', settings: {}, secrets: {} }],
  world,
  account: { id: null, label: null },
  objects,
  notices: [
    { code: 'rows_above_header', count: 1 },
    // Row 5 of `Kunder` fills the column without a name.
    { code: 'header_not_sure', count: 1 },
    // Of the rows 3 to 3250 of `Kunder`: 2,598 are above 0 %, less the blank 7, 789, 1501 and 1502 and
    // row 4, which has two cells.
    { code: 'percent_as_fraction', column: 'Rabatt', count: 2593 },
    { code: 'cells_without_column', count: 1 },
    { code: 'error_cells', column: 'Status', count: 1 },
    { code: 'loading_cells', column: 'Status', count: 1 },
    { code: 'time_cut', column: 'Kund sedan', count: 1 },
    { code: 'currency_not_read', column: 'Belopp', count: 1 },
  ],
  params: {
    spreadsheets: [
      `https://docs.google.com/spreadsheets/d/${SPREADSHEET_A}/edit#gid=0`,
      SPREADSHEET_B,
    ],
  },
  inputs: {
    import_spreadsheet: [{ spreadsheet: SPREADSHEET_A }],
    import_heads: [{ spreadsheet: SPREADSHEET_A, tabs: [{ tab: 'Kunder', columns: 26, to: 20 }] }],
    import_page: [
      { spreadsheet: SPREADSHEET_A, tab: 'Kunder', columns: 26, rows: [{ from: 1, to: 220 }] },
      {
        spreadsheet: SPREADSHEET_A,
        tab: 'Kunder',
        columns: 26,
        rows: [
          { from: 2, to: 2 },
          { from: 21, to: 21 },
          { from: 22, to: 790 },
        ],
      },
    ],
  },
  paths: [/^\/v4\/spreadsheets\/[A-Za-z0-9_-]+$/],
  posts: [],
  freeText: ['stringValue', 'formattedValue'],
  ids: ['title', 'startRow'],
  asked(req) {
    const asked = askedOf(req);
    if (!('mask' in asked) || asked.mask !== 'cells' || asked.ranges.length < 2) return null;
    const range = asked.ranges.at(-1) as Range;
    return range.to - range.from + 1;
  },
  edit,
};
