// The connector `google_sheets` through the real gate, against the made-up Google Sheets of
// fakes/google-sheets.ts: the exact address each operation asks for and what it gives back, every
// input it refuses, the runner's code of every refusal, that no token comes out of it and that it
// does nothing but read. The source that uses it is tested on its own.
import { FEATURES, type Json, type JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { authorizeUrl, callConnector, newState } from '../../../src/connectors/index.ts';
import { ConnectorInputError, getConnector } from '../../../src/connectors/registry.ts';
import {
  columnLetters,
  GOOGLE_SHEETS_HOST,
  googleSheets,
} from '../../../src/connectors/types/google.ts';
import type { CallOutcome, IntakeSource } from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import {
  EXCEL_ID,
  googleSheetsFake as fake,
  MASKS,
  PRIVATE_ID,
  QUOTED_TITLE,
  SMALL_ID,
  SPREADSHEET_A,
  SPREADSHEET_B,
} from './fakes/google-sheets.ts';
import {
  badRequest,
  type Fault,
  faults,
  prepareKit,
  recordsOf,
  type StartedSource,
  startSource,
  textOf,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const API = 'https://sheets.googleapis.com/v4/spreadsheets';
const IMPORTS = ['import_spreadsheet', 'import_heads', 'import_page'];

/** What the `errors` ask through the runner; no other case asks this source anything. */
let asking: { operation: string; input: JsonObject } | null = null;
const none = async () => ({ ok: false as const, code: 'not_found' as const });
const nobody: IntakeSource = {
  key: 'google_sheets',
  feature: 'intake.google_sheets',
  connectors: ['google_sheets'],
  kind: 'sheet',
  operations: IMPORTS,
  params: [],
  pace: { minIntervalMs: 0, pageSize: 1000, maxCalls: 2, timeoutMs: 6_000 },
  async account(ctx) {
    if (asking === null) return none();
    const outcome = await ctx.call(asking.operation, asking.input);
    return outcome.ok ? { ok: true, value: { id: null, label: null } } : outcome;
  },
  objects: none,
  fields: none,
  read: none,
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  asking = null;
  s = await startSource(nobody, fake);
});
afterEach(() => s.close());

const call = (operation: string, input: JsonObject = {}, features = s.features) =>
  callConnector(s.db, s.actor, {
    connectionId: s.connectionId,
    operation,
    input,
    // The test of a connection is open to `test` alone, every other operation to the import.
    source: operation.startsWith('import_') ? 'import' : 'test',
    features,
  });

/** The output of a call that must work. */
async function output(operation: string, input: JsonObject = {}): Promise<Record<string, Json>> {
  const answer = await call(operation, input);
  if (!answer.ok) throw new Error(`${operation} answers ${answer.code}`);
  return answer.output;
}

/** What the runner tells a source of a call. */
async function told(operation: string, input: JsonObject): Promise<CallOutcome | undefined> {
  asking = { operation, input };
  await askSource(await s.open(), 'account', {});
  return s.outcomes.at(-1);
}

/** The whole address of the last request, as the vendor got it. */
function asked(): string {
  const got = s.requests.at(-1);
  if (got === undefined) throw new Error('nothing was asked');
  return `https://${got.headers.host}${got.url}`;
}
const rangesAsked = (): string[] => new URL(asked()).searchParams.getAll('ranges');

/** The vendor answers this and nothing else. */
const says =
  (body: Json, status = 200): Fault =>
  () => ({
    status,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const operationOf = (key: string) => {
  const found = googleSheets.operations.find((o) => o.key === key);
  if (found === undefined) throw new Error(`no operation ${key}`);
  return found;
};
const view = { host: GOOGLE_SHEETS_HOST, settings: {} };

const SHEET = { spreadsheet: SPREADSHEET_A };
const HEADS = { ...SHEET, tabs: [{ tab: 'Kunder', columns: 26, to: 20 }] };
const PAGE = { ...SHEET, tab: 'Kunder', columns: 26, rows: [{ from: 2, to: 20 }] };
/** One good input of every operation. */
const ALL: readonly [string, JsonObject][] = [
  ['import_spreadsheet', SHEET],
  ['import_heads', HEADS],
  ['import_page', PAGE],
  ['check_access', {}],
];

// Typed by hand, as the masks of the fake are.
const SPREADSHEET_QUERY =
  'fields=spreadsheetId%2Cproperties%28title%2Clocale%2CtimeZone%29%2Csheets%28properties%28sheetId%2Ctitle%2Cindex%2CsheetType%2Chidden%2CgridProperties%28rowCount%2CcolumnCount%29%29%29&prettyPrint=false';
const HEADS_FIELDS =
  'fields=sheets%28properties%28sheetId%29%2Cdata%28rowData%28values%28formattedValue%29%29%29%29';
const CELLS_FIELDS =
  'fields=sheets%28properties%28sheetId%2CgridProperties%28rowCount%2CcolumnCount%29%29%2Cdata%28startRow%2CstartColumn%2CrowData%28values%28effectiveValue%2CformattedValue%2CeffectiveFormat%28numberFormat%28type%2Cpattern%29%29%29%29%29%29';

describe('registered', () => {
  it('with three fixed hosts, no settings or secrets, and the four operations that read', () => {
    expect(getConnector('google_sheets')).toBe(googleSheets);
    expect(googleSheets.hosts).toEqual({
      fixed: ['sheets.googleapis.com', 'accounts.google.com', 'oauth2.googleapis.com'],
    });
    expect(googleSheets.settings).toEqual([]);
    expect(googleSheets.secrets).toEqual([]);
    expect(googleSheets.operations.map((o) => o.key)).toEqual([...IMPORTS, 'check_access']);
    for (const operation of googleSheets.operations) {
      expect(operation.output).toEqual([]);
      for (const unset of ['rows', 'raw', 'readError']) expect(operation).not.toHaveProperty(unset);
      // Until TIMPVH none named its callers; now the import reads, and the test of a connection asks.
      expect(operation.sources).toEqual([operation.key === 'check_access' ? 'test' : 'import']);
    }
    expect(googleSheets.test).toMatchObject({ operation: 'check_access', input: {} });
    const statuses = [199, 200, 204, 301, 400, 401, 403, 404, 429, 500];
    expect(statuses.filter((status) => googleSheets.test?.ok?.(status))).toEqual([200, 204, 404]);
  });

  it('signs in with Google for the one scope that reads sheets', () => {
    expect(googleSheets.oauth).toEqual({
      flow: 'code',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
      clientAuth: 'body',
      extraParams: { access_type: 'offline', prompt: 'consent' },
      clientIdEnv: 'OAUTH_GOOGLE_CLIENT_ID',
      clientSecretEnv: 'OAUTH_GOOGLE_CLIENT_SECRET',
    });
    const url = new URL(
      authorizeUrl(googleSheets, {
        clientId: 'made-up',
        redirectUri: 'https://app.example.com/api/connections/oauth/callback',
        state: newState(),
        challenge: 'c'.repeat(43),
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
      access_type: 'offline',
      prompt: 'consent',
      code_challenge_method: 'S256',
    });
  });

  it('both features of the track are off: known, granted to nobody', () => {
    for (const key of ['intake.google_sheets', 'intake.google_contacts']) {
      const [feature, ...more] = FEATURES.filter((f) => f.key === key);
      expect(more).toEqual([]);
      expect(feature?.description).toMatch(/off unless granted$/);
    }
    expect(googleSheets.feature).toBe('intake.google_sheets');
  });

  it.each(['intake.google_sheets', 'connectors.oauth'])(
    'without %s nothing is called',
    async (off) => {
      const without = s.features.filter((key) => key !== off);
      expect(without).toHaveLength(s.features.length - 1);
      for (const [operation, input] of ALL) {
        expect(await call(operation, input, without)).toMatchObject({
          ok: false,
          code: 'connector_off',
        });
      }
      expect(s.handed).toEqual([]);
    },
  );
});

describe('import_spreadsheet', () => {
  it('asks for the name, the zone and the tabs, and gives them in order', async () => {
    const got = await output('import_spreadsheet', SHEET);
    expect(s.requests).toHaveLength(1);
    expect(asked()).toBe(`${API}/${SPREADSHEET_A}?${SPREADSHEET_QUERY}`);
    expect(s.requests[0]).toMatchObject({ method: 'GET', body: '' });
    expect(s.requests[0]?.headers.authorization).toBe(`Bearer ${s.planted.oauthAccessToken}`);
    const tab = { type: 'GRID', hidden: false };
    expect(got).toEqual({
      title: 'Kundregister (påhittat)',
      locale: 'sv_SE',
      timeZone: 'Europe/Stockholm',
      tabs: [
        { ...tab, id: 0, title: 'Kunder', rows: 3400, columns: 26 },
        { ...tab, id: 4711, title: 'Kund\'s "2025"!A1', rows: 26, columns: 5 },
        { ...tab, id: 12, title: 'Tom', rows: 1000, columns: 26 },
        { id: 13, title: 'Diagram', type: 'OBJECT', hidden: false, rows: 0, columns: 0 },
        { id: 14, title: 'Dold', type: 'GRID', hidden: true, rows: 25, columns: 1 },
      ],
    });
    expect(await output('import_spreadsheet', { spreadsheet: SPREADSHEET_B })).toMatchObject({
      locale: 'en_US',
      timeZone: 'GMT-07:00',
    });
  });

  it('what is left out is 0, false or empty; anything of another kind is bad_answer', async () => {
    const empty = { title: '', locale: '', timeZone: '' };
    const blank = { id: 0, title: '', type: 'GRID', hidden: false, rows: 0, columns: 0 };
    s.fault = says({});
    expect(await output('import_spreadsheet', SHEET)).toEqual({ ...empty, tabs: [] });
    s.fault = says({ sheets: [{}, { properties: { gridProperties: {} } }] });
    expect(await output('import_spreadsheet', SHEET)).toEqual({ ...empty, tabs: [blank, blank] });
    const odd: Json[] = [
      { properties: null },
      { properties: [] },
      { properties: { title: 7 } },
      { properties: { timeZone: null } },
      { sheets: {} },
      { sheets: null },
      { sheets: 'x' },
      { sheets: [null] },
      { sheets: [[]] },
      { sheets: [{ properties: 'x' }] },
      ...[-1, 1.5, '0', null, 1e300].flatMap((bad) => [
        { sheets: [{ properties: { sheetId: bad } }] },
        { sheets: [{ properties: { gridProperties: { rowCount: bad } } }] },
        { sheets: [{ properties: { gridProperties: { columnCount: bad } } }] },
      ]),
      { sheets: [{ properties: { hidden: 'false' } }] },
      { sheets: [{ properties: { sheetType: 1 } }] },
      { sheets: [{ properties: { gridProperties: [] } }] },
    ];
    for (const body of odd) {
      s.fault = says(body);
      const got = await output('import_spreadsheet', SHEET);
      expect(got, JSON.stringify(body)).toEqual({ error: 'bad_answer' });
    }
  });
});

describe('import_heads', () => {
  it('asks for the first rows of several tabs, and says which have text', async () => {
    const tabs = [
      { tab: 'Kunder', columns: 26, to: 20 },
      { tab: QUOTED_TITLE, columns: 5, to: 3 },
      { tab: 'Tom', columns: 26, to: 20 },
    ];
    const got = await output('import_heads', { ...SHEET, tabs });
    expect(asked()).toBe(
      `${API}/${SPREADSHEET_A}?${HEADS_FIELDS}` +
        '&ranges=%27Kunder%27%21A1%3AZ20' +
        '&ranges=%27Kund%27%27s+%222025%22%21A1%27%21A1%3AE3' +
        '&ranges=%27Tom%27%21A1%3AZ20&prettyPrint=false',
    );
    expect(got).toEqual({
      heads: [
        { id: 0, filled: true },
        { id: 4711, filled: true },
        { id: 12, filled: false },
      ],
    });
  });

  it('one text anywhere is enough; an empty text is none; other shapes are bad_answer', async () => {
    const sheet = (...values: Json[]): JsonObject => ({
      properties: { sheetId: 5 },
      data: [{}, { rowData: [{}, { values }] }],
    });
    s.fault = says({
      sheets: [
        sheet({}, { formattedValue: '' }),
        sheet({}, { formattedValue: 'x' }),
        { properties: { sheetId: 6 } },
        {},
      ],
    });
    expect(await output('import_heads', HEADS)).toEqual({
      heads: [
        { id: 5, filled: false },
        { id: 5, filled: true },
        { id: 6, filled: false },
        { id: 0, filled: false },
      ],
    });
    const odd: Json[] = [
      { sheets: 1 },
      { sheets: [{ properties: { sheetId: '5' } }] },
      { sheets: [{ data: {} }] },
      { sheets: [{ data: [{ rowData: {} }] }] },
      { sheets: [{ data: [{ rowData: [{ values: 'x' }] }] }] },
      { sheets: [sheet(null)] },
      { sheets: [sheet({ formattedValue: 'x' }, { formattedValue: 5 })] },
    ];
    for (const body of odd) {
      s.fault = says(body);
      const got = await output('import_heads', HEADS);
      expect(got, JSON.stringify(body)).toEqual({ error: 'bad_answer' });
    }
  });
});

describe('import_page', () => {
  it('asks for up to three blocks in order, and gives each with the row it starts at', async () => {
    const got = await output('import_page', {
      ...SHEET,
      tab: 'Kunder',
      columns: 15,
      rows: [
        { from: 2, to: 2 },
        { from: 4, to: 4 },
        { from: 6, to: 8 },
      ],
    });
    expect(asked()).toBe(
      `${API}/${SPREADSHEET_A}?${CELLS_FIELDS}` +
        '&ranges=%27Kunder%27%21A2%3AO2' +
        '&ranges=%27Kunder%27%21A4%3AO4' +
        '&ranges=%27Kunder%27%21A6%3AO8&prettyPrint=false',
    );
    expect(got).toMatchObject({ id: 0, rows: 3400, columns: 26 });
    const blocks = got.blocks as unknown as { from: number; rows: Json[][] }[];
    expect(blocks.map(({ from, rows }) => [from, rows.map((row) => row.length)])).toEqual([
      [2, [15]],
      // Cells and rows without anything at the end are left out; a blank row between two is a row.
      [4, [2]],
      [6, [15, 0, 15]],
    ]);
    // A header without a text is a cell without a value.
    expect(blocks[0]?.rows[0]?.slice(2, 5)).toEqual([
      { v: 'Telefon', f: 'Telefon' },
      null,
      { v: 'Postnr', f: 'Postnr' },
    ]);
  });

  it('gives the value, the shown text and the format of a cell, and the kind of an error', async () => {
    const got = await output('import_page', { ...PAGE, rows: [{ from: 14, to: 15 }] });
    const [block] = got.blocks as unknown as { from: number; rows: Json[][] }[];
    expect(block?.from).toBe(14);
    expect(block?.rows[0]).toEqual([
      { v: 'Kund 14', f: 'Kund 14' },
      { v: 'kund14@example.com', f: 'kund14@example.com' },
      { v: '08-465 004 14', f: '08-465 004 14' },
      null,
      { v: 11014, f: '110 14', t: 'NUMBER', p: '000 00' },
      { v: 'Kontakt 14', f: 'Kontakt 14' },
      { v: 45014, f: '2023-03-29', t: 'DATE', p: 'yyyy-mm-dd' },
      { v: 45672.5, f: '2025-01-15 12:00', t: 'DATE_TIME', p: 'yyyy-mm-dd hh:mm' },
      { v: 1250.5, f: '1 250,50 kr', t: 'CURRENCY', p: '#,##0.00 [$kr-41D]' },
      { v: 0.25, f: '25 %', t: 'PERCENT', p: '0%' },
      { v: true, f: 'SANT' },
      { v: 0.375, f: '09:00', t: 'TIME', p: 'hh:mm' },
      { v: 'Vilande', f: 'Vilande' },
      { v: 'Rad 14', f: 'Rad 14' },
      { v: '070-174 06 14', f: '070-174 06 14' },
    ]);
    // Row 15: 0 and false are values, and an error is not its text.
    expect(block?.rows[1]?.[9]).toEqual({ v: 0, f: '0 %', t: 'PERCENT', p: '0%' });
    expect(block?.rows[1]?.[10]).toEqual({ v: false, f: 'FALSKT' });
    expect(block?.rows[1]?.[12]).toEqual({ e: 'N_A' });
  });

  it('a range without anything is a block without rows', async () => {
    const small = { spreadsheet: SMALL_ID, tab: 'Bara rubrik', columns: 26 };
    expect(await output('import_page', { ...small, rows: [{ from: 2, to: 10 }] })).toEqual({
      id: 8,
      rows: 10,
      columns: 26,
      blocks: [{ from: 2, rows: [] }],
    });
  });

  it.each([
    ['Data', '%27Data%27'],
    ['A1', '%27A1%27'],
    ['Q1!B2', '%27Q1%21B2%27'],
    ["it's", '%27it%27%27s%27'],
    ["'", '%27%27%27%27'],
    ["x'!A1:B2", '%27x%27%27%21A1%3AB2%27'],
    ['två ord å', '%27tv%C3%A5+ord+%C3%A5%27'],
    ['🎉 fest', '%27%F0%9F%8E%89+fest%27'],
    ['a+b&fields=*#c%20', '%27a%2Bb%26fields%3D*%23c%2520%27'],
    ['{{secret:x}}', '%27%7B%7Bsecret%3Ax%7D%7D%27'],
    ['{{secret:oauthAccessToken}}', '%27%7B%7Bsecret%3AoauthAccessToken%7D%7D%27'],
    ['🎉'.repeat(1000), `%27${'%F0%9F%8E%89'.repeat(1000)}%27`],
  ])('the tab %j stays one name', async (tab, encoded) => {
    // The fake has no such tab, which is its 400: only the address is looked at.
    const refused = { ok: false, code: 'http_400' };
    const rows = [{ from: 1, to: 3 }];
    expect(await call('import_page', { ...SHEET, tab, columns: 2, rows })).toMatchObject(refused);
    expect(asked()).toBe(
      `${API}/${SPREADSHEET_A}?${CELLS_FIELDS}&ranges=${encoded}%21A1%3AB3&prettyPrint=false`,
    );
    expect(rangesAsked()).toEqual([`'${tab.replaceAll("'", "''")}'!A1:B3`]);
    const tabs = [{ tab, columns: 2, to: 3 }];
    expect(await call('import_heads', { ...SHEET, tabs })).toMatchObject(refused);
    expect(asked()).toBe(
      `${API}/${SPREADSHEET_A}?${HEADS_FIELDS}&ranges=${encoded}%21A1%3AB3&prettyPrint=false`,
    );
  });

  it('a tab with quotes in its name is found by it', async () => {
    const rows = [{ from: 1, to: 2 }];
    const got = await output('import_page', { ...SHEET, tab: QUOTED_TITLE, columns: 3, rows });
    expect(got).toMatchObject({ id: 4711, rows: 26, columns: 5 });
    expect(rangesAsked()).toEqual([`'Kund''s "2025"!A1'!A1:C2`]);
  });

  it.each([
    [1, 'A'],
    [2, 'B'],
    [26, 'Z'],
    [27, 'AA'],
    [52, 'AZ'],
    [53, 'BA'],
    [500, 'SF'],
  ])('column %i is %s', (columns, letters) => {
    expect(columnLetters(columns)).toBe(letters);
    const { url } = operationOf('import_page').build(view, { ...PAGE, columns });
    expect(new URL(url).searchParams.getAll('ranges')).toEqual([`'Kunder'!A2:${letters}20`]);
  });

  it('every column has a name of its own, counted without a zero', () => {
    const names = Array.from({ length: 500 }, (_, i) => columnLetters(i + 1));
    expect(new Set(names).size).toBe(500);
    const number = (name: string) =>
      [...name].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
    expect(names.map(number)).toEqual(names.map((_, i) => i + 1));
  });

  /** An answer with one tab, and these cells in its one row. */
  const cells = (...values: Json[]): JsonObject => ({
    sheets: [{ data: [{ rowData: [{ values }] }] }],
  });

  it('what is left out is 0; each kind of error is known or `ERROR`', async () => {
    const errors = [
      'ERROR',
      'NULL_VALUE',
      'DIVIDE_BY_ZERO',
      'VALUE',
      'REF',
      'NAME',
      'NUM',
      'N_A',
      'LOADING',
    ];
    s.fault = says(
      cells(
        {},
        { effectiveValue: {}, formattedValue: 'shown without a value' },
        { effectiveValue: { stringValue: '' }, formattedValue: '' },
        { effectiveValue: { numberValue: 0 } },
        { effectiveValue: { numberValue: 1 }, effectiveFormat: {} },
        { effectiveValue: { numberValue: 1 }, effectiveFormat: { numberFormat: { type: 'DATE' } } },
        ...[...errors, 'constructor', '', 5, null].map((type) => ({
          effectiveValue: { errorValue: { type, message: 'not handed on' } },
          formattedValue: '#N/A',
        })),
        { effectiveValue: { errorValue: {} } },
      ),
    );
    expect(await output('import_page', PAGE)).toEqual({
      id: 0,
      rows: 0,
      columns: 0,
      blocks: [
        {
          from: 1,
          rows: [
            [
              null,
              null,
              { v: '', f: '' },
              { v: 0 },
              { v: 1 },
              { v: 1, t: 'DATE' },
              ...errors.map((e) => ({ e })),
              ...Array.from({ length: 5 }, () => ({ e: 'ERROR' })),
            ],
          ],
        },
      ],
    });
  });

  it('anything of another kind is bad_answer, never a guess', async () => {
    const block = (over: JsonObject): JsonObject => ({ sheets: [{ data: [over] }] });
    const odd: Json[] = [
      // Not exactly one tab.
      {},
      { sheets: [] },
      { sheets: [{}, {}] },
      { sheets: {} },
      { sheets: null },
      { sheets: [{ properties: { sheetId: null } }] },
      { sheets: [{ properties: { gridProperties: { rowCount: '3400' } } }] },
      { sheets: [{ data: {} }] },
      { sheets: [{ data: [null] }] },
      ...[-1, 0.5, '1', null].flatMap((bad) => [
        block({ startRow: bad }),
        block({ startColumn: bad }),
      ]),
      block({ startColumn: 1 }),
      block({ rowData: {} }),
      block({ rowData: [null] }),
      block({ rowData: [{ values: {} }] }),
      cells(null),
      cells('x'),
      cells({ effectiveValue: 'x' }),
      cells({ effectiveValue: { stringValue: 5 } }),
      cells({ effectiveValue: { stringValue: null } }),
      cells({ effectiveValue: { numberValue: '5' } }),
      cells({ effectiveValue: { boolValue: 'true' } }),
      cells({ effectiveValue: { errorValue: 'N_A' } }),
      cells({ effectiveValue: { somethingNew: 1 } }),
      cells({ effectiveValue: { numberValue: 5 }, formattedValue: 5 }),
      cells({ effectiveValue: { numberValue: 5 }, effectiveFormat: { numberFormat: 'DATE' } }),
      cells({
        effectiveValue: { numberValue: 5 },
        effectiveFormat: { numberFormat: { type: 5 } },
      }),
    ];
    for (const body of odd) {
      s.fault = says(body);
      const got = await output('import_page', PAGE);
      expect(got, JSON.stringify(body)).toEqual({ error: 'bad_answer' });
    }
    // A number too large to be one.
    s.fault = () => ({
      status: 200,
      body: '{"sheets":[{"data":[{"rowData":[{"values":[{"effectiveValue":{"numberValue":1e999}}]}]}]}]}',
    });
    expect(await output('import_page', PAGE)).toEqual({ error: 'bad_answer' });
  });
});

describe('check_access', () => {
  it('asks for a spreadsheet that does not exist, and its 404 is a test that worked', async () => {
    const answer = await call('check_access');
    expect(asked()).toBe(
      `${API}/erp-connection-test-no-such-sheet-0000000000?fields=spreadsheetId&prettyPrint=false`,
    );
    expect(answer).toMatchObject({ ok: false, status: 404 });
    expect(googleSheets.test?.ok?.(404)).toBe(true);
    s.fault = says({ spreadsheetId: 'x' });
    expect(await output('check_access')).toEqual({});
  });
});

describe('answers that cannot be read (V2)', () => {
  it.each(ALL)('%s never throws: bad_answer', async (operation, input) => {
    const broken: Record<string, Fault> = {
      'no JSON': faults.notJson(),
      'nothing in a 200': faults.empty(200),
      'null in a 200': says(null),
      'a list': says([]),
      'a text': says('x'),
      '10,000 levels': () => ({
        status: 200,
        body: `{"sheets":${'['.repeat(10_000)}${']'.repeat(10_000)}}`,
      }),
      'broken UTF-8': () => ({
        status: 200,
        body: Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]),
      }),
    };
    for (const [what, fault] of Object.entries(broken)) {
      s.fault = fault;
      expect(await output(operation, input), what).toEqual({ error: 'bad_answer' });
    }
  });

  it.each(ALL)(
    '%s: an empty 204 or 304 says so, and is no empty list',
    async (operation, input) => {
      for (const status of [204, 304]) {
        s.fault = faults.empty(status);
        expect(await output(operation, input)).toEqual({ empty: true });
      }
    },
  );
});

describe('refuses', () => {
  const BLOCK = { from: 2, to: 20 };
  const HEAD = { tab: 'Kunder', columns: 26, to: 20 };

  const BAD: [string, JsonObject, string, string][] = [
    // The id, of every operation that takes one.
    ...[
      undefined,
      null,
      '',
      'short',
      'a'.repeat(19),
      'a'.repeat(129),
      `${SPREADSHEET_A}/values/A1`,
      `../${SPREADSHEET_A}`,
      `${SPREADSHEET_A}?x=1`,
      `${SPREADSHEET_A}#`,
      `${SPREADSHEET_A}:batchUpdate`,
      `${SPREADSHEET_A}\n`,
      ` ${SPREADSHEET_A}`,
      `${SPREADSHEET_A}%2F`,
      `${SPREADSHEET_A}å`,
      `https://docs.google.com/spreadsheets/d/${SPREADSHEET_A}/edit`,
      '//foreign.example.com/aaaaaaaaaaaaaaaa',
      '{{secret:oauthAccessToken}}',
      7,
      true,
      [SPREADSHEET_A],
      { spreadsheet: SPREADSHEET_A },
    ].flatMap((bad): [string, JsonObject, string, string][] =>
      ALL.filter(([key]) => key !== 'check_access').map(([key, input]) => [
        key,
        { ...input, spreadsheet: bad as Json },
        'spreadsheet',
        'invalid_spreadsheet',
      ]),
    ),
    // The name of a tab.
    ...[
      undefined,
      null,
      '',
      'a'.repeat(1001),
      'a\nb',
      'a\r',
      'a\u0000',
      'a\tb',
      'a\u007f',
      'a\u0085',
      'a\ud83c',
      5,
      true,
      ['Kunder'],
      { tab: 'Kunder' },
    ].flatMap((bad): [string, JsonObject, string, string][] => [
      ['import_page', { ...PAGE, tab: bad as Json }, 'tab', 'invalid_tab'],
      ['import_heads', { ...SHEET, tabs: [{ ...HEAD, tab: bad as Json }] }, 'tabs', 'invalid_tabs'],
    ]),
    // The number of columns.
    ...[undefined, null, 0, -1, 501, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '26', [26]].flatMap(
      (bad): [string, JsonObject, string, string][] => [
        ['import_page', { ...PAGE, columns: bad as Json }, 'columns', 'invalid_number'],
        [
          'import_heads',
          { ...SHEET, tabs: [HEAD, { ...HEAD, columns: bad as Json }] },
          'tabs',
          'invalid_tabs',
        ],
      ],
    ),
    // The rows of a page: 1 to 3 blocks of at most 1,000.
    ...[
      undefined,
      null,
      [],
      {},
      BLOCK,
      '2:20',
      5,
      [null],
      ['2:20'],
      [[2, 20]],
      [BLOCK, BLOCK, BLOCK, BLOCK],
      [{}],
      [{ from: 2 }],
      [{ to: 2 }],
      [{ from: 2, to: undefined }],
      [{ ...BLOCK, columns: 3 }],
      [{ from: 2, end: 20 }],
      [{ from: 0, to: 20 }],
      [{ from: -5, to: 20 }],
      [{ from: 21, to: 20 }],
      [{ from: 1.5, to: 20 }],
      [{ from: 2, to: 20.5 }],
      [{ from: '2', to: '20' }],
      [{ from: 2, to: Number.NaN }],
      [{ from: 1, to: 64_001 }],
      [{ from: 9_999_999, to: 10_000_001 }],
      [BLOCK, { from: 1, to: 64_001 }],
    ].map((bad): [string, JsonObject, string, string] => [
      'import_page',
      { ...PAGE, rows: bad as Json },
      'rows',
      'invalid_rows',
    ]),
    // The tabs of the first look: 1 to 20, and their first 1 to 20 rows.
    ...[
      undefined,
      null,
      [],
      HEAD,
      'Kunder',
      [null],
      ['Kunder'],
      [[HEAD]],
      Array.from({ length: 21 }, () => HEAD),
      [{ tab: 'Kunder', columns: 26 }],
      [{ ...HEAD, from: 2 }],
      [{ ...HEAD, extra: null }],
      [{ ...HEAD, to: 0 }],
      [{ ...HEAD, to: 21 }],
      [{ ...HEAD, to: 1.5 }],
      [{ ...HEAD, to: '20' }],
      [{ ...HEAD, to: null }],
    ].map((bad): [string, JsonObject, string, string] => [
      'import_heads',
      { ...SHEET, tabs: bad as Json },
      'tabs',
      'invalid_tabs',
    ]),
    // No operation takes a place to go to, a mask, a range, a method, a header or a body.
    ...ALL.flatMap(([operation, input]) =>
      ['path', 'url', 'host', 'method', 'headers', 'body', 'query', 'fields', 'ranges', 'id'].map(
        (name): [string, JsonObject, string, string] => [
          operation,
          { ...input, [name]: 'x' },
          name,
          'unknown_input',
        ],
      ),
    ),
    ['import_spreadsheet', { ...SHEET, tab: 'Kunder' }, 'tab', 'unknown_input'],
    ['import_heads', { ...HEADS, rows: [BLOCK] }, 'rows', 'unknown_input'],
    ['import_page', { ...PAGE, tabs: [HEAD] }, 'tabs', 'unknown_input'],
    ['check_access', SHEET, 'spreadsheet', 'unknown_input'],
  ];

  it('every bad input with ConnectorInputError, naming the input and not its value', () => {
    expect(BAD.length).toBeGreaterThan(180);
    for (const [operation, input, path, code] of BAD) {
      const what = `${operation} ${JSON.stringify(input)}`;
      let error: unknown;
      try {
        operationOf(operation).build(view, input);
      } catch (thrown) {
        error = thrown;
      }
      expect(error, what).toBeInstanceOf(ConnectorInputError);
      expect([(error as ConnectorInputError).path, (error as ConnectorInputError).code]).toEqual([
        path,
        code,
      ]);
    }
  });

  it('each of them before anything is sent: invalid_input, no request, no call record', async () => {
    for (const [operation, input] of BAD) {
      const answer = await call(operation, input);
      expect(answer, `${operation} ${JSON.stringify(input)}`).toMatchObject({
        ok: false,
        code: 'invalid_input',
      });
    }
    expect(s.handed).toEqual([]);
    expect(s.requests).toEqual([]);
    expect((await recordsOf(s)).calls).toEqual([]);
  }, 60_000);

  it('not what is good: null as left out, and every edge of a limit', () => {
    const good: [string, JsonObject][] = [
      ...ALL,
      ['import_spreadsheet', { spreadsheet: 'a'.repeat(20), tab: null }],
      ['import_spreadsheet', { spreadsheet: '_-'.repeat(64) }],
      ['import_page', { ...PAGE, tab: 'a'.repeat(1000), columns: 1 }],
      ['import_page', { ...PAGE, columns: 500, rows: [{ from: 1, to: 64_000 }] }],
      ['import_page', { ...PAGE, rows: [{ from: 10_000_000, to: 10_000_000 }, BLOCK, BLOCK] }],
      ['import_heads', { ...SHEET, tabs: Array.from({ length: 20 }, () => ({ ...HEAD, to: 1 })) }],
    ];
    for (const [operation, input] of good) {
      expect(() => operationOf(operation).build(view, input), operation).not.toThrow();
    }
  });
});

describe('errors', () => {
  it.each([
    [400, 'refused'],
    [401, 'signed_out'],
    [403, 'not_allowed'],
    [404, 'not_found'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ])('%i is %s to a source, with its status', async (status, code) => {
    s.fault = faults.status(status);
    for (const operation of IMPORTS) {
      const input = ALL.find(([key]) => key === operation)?.[1] ?? {};
      expect(await told(operation, input), operation).toEqual({ ok: false, code, status });
    }
    // The test of a connection is no question of a source.
    expect(await call('check_access')).toMatchObject({ ok: false, code: `http_${status}`, status });
  });

  it('an unknown id, no right, an Excel file and an unknown tab, as the vendor says them', async () => {
    const answers: [string, JsonObject, CallOutcome][] = [
      [
        'import_spreadsheet',
        { spreadsheet: 'a'.repeat(44) },
        { ok: false, code: 'not_found', status: 404 },
      ],
      [
        'import_spreadsheet',
        { spreadsheet: PRIVATE_ID },
        { ok: false, code: 'not_allowed', status: 403 },
      ],
      [
        'import_spreadsheet',
        { spreadsheet: EXCEL_ID },
        { ok: false, code: 'refused', status: 400 },
      ],
      ['import_page', { ...PAGE, tab: 'Borta' }, { ok: false, code: 'refused', status: 400 }],
    ];
    for (const [operation, input, want] of answers) {
      expect(await told(operation, input)).toEqual(want);
    }
  });

  it('no answer in time is unavailable, more than 4 MiB too_large, no JSON bad_answer', async () => {
    s.fault = faults.hang();
    s.timeoutMs = 300;
    expect(await told('import_page', PAGE)).toEqual({ ok: false, code: 'unavailable' });
    s.timeoutMs = null;
    s.fault = () => ({ status: 200, body: `{}${' '.repeat(4_194_304)}` });
    expect(await told('import_page', PAGE)).toEqual({ ok: false, code: 'too_large' });
    s.fault = faults.notJson();
    expect(await told('import_page', PAGE)).toEqual({
      ok: false,
      code: 'bad_answer',
      status: 200,
    });
    s.fault = null;
    expect(await told('import_page', PAGE)).toMatchObject({ ok: true, value: { id: 0 } });
  });
});

describe('secrets', () => {
  it('no token is in an output, code, call record or audit row, also when Google echoes it', async () => {
    const planted = Object.values(s.planted);
    expect(planted).toHaveLength(2);
    const seen: unknown[] = [];
    const run = async (fault: Fault | null) => {
      s.fault = fault;
      for (const [operation, input] of ALL) seen.push(await call(operation, input));
    };
    await run(null);
    await run(faults.echo(fake, planted));
    expect(textOf(seen)).toContain('[secret]');
    for (const token of planted) {
      await run(says({ error: { code: 400, message: `bad token ${token}` } }, 400));
      await run(says({ properties: { title: token }, sheets: [{ properties: {} }] }));
      const input = { ...PAGE, spreadsheet: `${token}?` };
      seen.push(await call('import_page', input));
    }
    const records = await recordsOf(s);
    expect(records.calls).toHaveLength(ALL.length * 6);
    expect(records.audit?.length).toBeGreaterThan(0);
    for (const [name, token] of Object.entries(s.planted)) {
      expect(foundIn(textOf(seen), formsOf(name, token))).toEqual([]);
      expect(foundIn(textOf(records), formsOf(name, token))).toEqual([]);
    }
  });

  it('what is handed to the gate holds the placeholder, in one header and nowhere else', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.handed).toHaveLength(ALL.length);
    for (const request of s.handed) {
      expect(request.headers).toEqual({ authorization: 'Bearer {{secret:oauthAccessToken}}' });
      expect(`${request.url}${request.body}`).not.toMatch(/secret/);
      for (const [name, token] of Object.entries(s.planted)) {
        expect(foundIn(textOf(request), formsOf(name, token))).toEqual([]);
      }
    }
    for (const request of s.requests) {
      expect(request.url).not.toContain(s.planted.oauthAccessToken);
      expect(textOf(request)).not.toContain(s.planted.oauthRefreshToken);
    }
  });

  it('a name that looks like a placeholder is never filled in', async () => {
    const tab = '{{secret:oauthAccessToken}}';
    await call('import_page', { ...PAGE, tab });
    expect(rangesAsked()).toEqual([`'${tab}'!A2:Z20`]);
  });
});

describe('no request but GET', () => {
  it('every operation, from every sample input: a GET to one path, within the limits', () => {
    const inputs: Record<string, readonly JsonObject[]> = { ...fake.inputs, check_access: [{}] };
    expect(Object.keys(inputs).sort()).toEqual(googleSheets.operations.map((o) => o.key).sort());
    const masks = new Set<string | null>();
    for (const { key, build } of googleSheets.operations) {
      for (const input of [
        ...(inputs[key] ?? []),
        ...ALL.filter(([k]) => k === key).map(([, i]) => i),
      ]) {
        const request = build(view, input);
        expect(
          badRequest(fake, { ...request, body: '', headers: { ...request.headers } }),
        ).toBeNull();
        expect(Object.keys(request).sort()).toEqual(['headers', 'method', 'policy', 'url']);
        expect(request.method).toBe('GET');
        expect(request.policy).toEqual({ timeoutMs: 6_000, maxResponseBytes: 4_194_304 });
        const url = new URL(request.url);
        expect(url.origin).toBe('https://sheets.googleapis.com');
        expect(url.searchParams.getAll('prettyPrint')).toEqual(['false']);
        expect(url.searchParams.getAll('fields')).toHaveLength(1);
        masks.add(url.searchParams.get('fields'));
      }
    }
    expect([...masks].sort()).toEqual(Object.values(MASKS).sort());
  });

  it('Google receives nothing else', async () => {
    for (const [operation, input] of ALL) await call(operation, input);
    expect(s.requests).toHaveLength(ALL.length);
    expect(new Set(s.requests.map((r) => r.method))).toEqual(new Set(['GET']));
    expect(new Set(s.requests.map((r) => r.headers.host))).toEqual(
      new Set(['sheets.googleapis.com']),
    );
    expect(s.badRequests()).toEqual([]);
  });
});
