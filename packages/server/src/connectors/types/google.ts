// The `google_sheets` connector (docs/design/part-40-sources.md section 4; autobuild/SPEC.md Q40.246
// and Q40.250): the sheets a person links, read for the import after a sign-in with Google. It reads
// and does nothing else: every operation is a GET to `spreadsheets.get`, on the one host given here,
// with one of four constant field masks. Nothing an input holds may reach the host or the name of a
// parameter: the id goes into the path only checked, and the name of a tab only quoted, inside a
// range written here and through `URLSearchParams`, which also breaks a `{{secret:...}}` it may hold.
//
// Where the facts come from: the notes of part 40 (docs/design/part-40-vendors/google-sheets.md), the
// types of the npm package `@googleapis/sheets` (nothing copied) and, for the rest, memory. The table
// fact by fact is in the report of TIMPVGS01. NOTHING here was checked against Google itself: no app
// is registered and no live answer was seen.
//
// The sign-in asks for one scope, `spreadsheets.readonly`, which Google calls sensitive (from memory:
// its app needs a verification, no security assessment). One Google app serves every connector here.
//
// Not confirmed, for the live check:
// - That revoking the token of one connection ends the person's whole grant to our app (from memory it
//   does). Removing one Google connection then also ends the person's others, in this workspace and in
//   any other: they answer `signed_out` and are connected again.
// - That the revoke address takes our form (the token, its hint, the client's id and secret). If not,
//   the connection is removed all the same.
// - 404 for the made-up id of `check_access`: see `test` below.
// - That the blocks of `data` come in the order of the ranges, one for each, also for two equal ones.
//   They are handed on as they come, with the row each says it starts at; the source compares.
// - That 0, false and an empty text are left out of an answer, and so are empty cells and rows at the
//   end. A missing one is read as that. The value of a cell is taken to be written also when it is 0
//   or false; were it left out, the cell would be read as empty.
// - What a range that ends outside the grid does. The source never asks for one.
// - 400 for a tab that is gone and for an Excel file that only lies in Drive, 403 and 404 as their names
//   say. Another status gives a less exact code.
// - 60 reads a minute for a person and 300 for our app, and 429 beyond them. No header is known that
//   says what is left, so no operation gives a `waitMs`.

import type { Json, JsonObject } from '@erp/config';
import type { EgressPolicy, EgressResponse } from '@erp/egress';
import { readAnswer } from '../../intake/sources/answer.ts';
import {
  type ConnectorField,
  ConnectorInputError,
  type ConnectorOAuth,
  type ConnectorOperation,
  defineConnector,
} from '../registry.ts';

// ---------- what every Google connector shares ----------

const SIGN_IN_HOSTS = ['accounts.google.com', 'oauth2.googleapis.com'] as const;

/** The sign-in of the platform's one Google app, for the one scope a connector needs. */
const signInFor = (scope: string): ConnectorOAuth => ({
  flow: 'code',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  scopes: [scope],
  clientAuth: 'body',
  // Without `offline` there is no refresh token, without `consent` none at a second sign-in.
  extraParams: { access_type: 'offline', prompt: 'consent' },
  clientIdEnv: 'OAUTH_GOOGLE_CLIENT_ID',
  clientSecretEnv: 'OAUTH_GOOGLE_CLIENT_SECRET',
});

const refuse = (code: string, name: string): never => {
  throw new ConnectorInputError(code, name);
};

/** The value of an input; `null` is an input that is not given. */
const given = (input: JsonObject, name: string): Json | undefined =>
  Object.hasOwn(input, name) ? (input[name] ?? undefined) : undefined;

/** Refuses an input that is not one of `names`: ignored, it would look as if it had been used. */
function only(input: JsonObject, names: readonly string[]): void {
  for (const name of Object.keys(input)) {
    if (!names.includes(name) && given(input, name) !== undefined) refuse('unknown_input', name);
  }
}

const isWhole = (value: Json | undefined, least: number, most: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;

const isObject = (value: Json | undefined): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** An answer of another shape: `readAnswer` makes it `bad_answer`, so nothing of it is said here. */
const odd = (): never => {
  throw new TypeError('odd answer');
};

interface Target {
  path: string;
  /** In the order they are sent; a name may come again. */
  query: readonly (readonly [string, string])[];
}

/** The only place a request is made: a GET to `host`, whatever the input. */
const readsOf =
  (at: { connector: string; host: string; policy: Partial<EgressPolicy> }) =>
  (
    key: string,
    input: ConnectorField[],
    target: (input: JsonObject) => Target,
    read: (res: EgressResponse) => Record<string, Json>,
  ): ConnectorOperation => ({
    key,
    labelKey: `connectors:${at.connector}.operations.${key}.label`,
    input,
    output: [],
    build(_conn, values) {
      only(
        values,
        input.map((field) => field.name),
      );
      const { path, query } = target(values);
      const params = new URLSearchParams();
      for (const [name, value] of query) params.append(name, value);
      params.append('prettyPrint', 'false');
      return {
        method: 'GET',
        url: `https://${at.host}${path}?${params}`,
        headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
        policy: { ...at.policy },
      };
    },
    read,
  });

// ---------- Google Sheets: the inputs ----------

export const GOOGLE_SHEETS_HOST = 'sheets.googleapis.com';

const MASKS = {
  spreadsheet:
    'spreadsheetId,properties(title,locale,timeZone),sheets(properties(sheetId,title,index,sheetType,hidden,gridProperties(rowCount,columnCount)))',
  heads: 'sheets(properties(sheetId),data(rowData(values(formattedValue))))',
  // The value and what is shown of it; the text of a formula is never asked for.
  cells:
    'sheets(properties(sheetId,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type,pattern))))))',
  access: 'spreadsheetId',
} as const;

const SPREADSHEET = /^[A-Za-z0-9_-]{20,128}$/;
/** Whole characters, none of them a control character. */
const TAB = /^[^\p{Cc}\p{Cs}]{1,1000}$/u;
const MAX_TAB = 1000;
const MAX_COLUMNS = 500;
const MAX_ROW = 10_000_000;
const MAX_BLOCKS = 3;
const MAX_BLOCK_ROWS = 1000;
const MAX_HEADS = 20;
const MAX_HEAD_ROWS = 20;
/** No spreadsheet has this id. */
const NO_SUCH_SHEET = 'erp-connection-test-no-such-sheet-0000000000';

/** The name of a column by its number: 1 is A, 26 is Z, 27 is AA. */
export function columnLetters(n: number): string {
  let letters = '';
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return letters;
}

/** The only place a range is written. The name is always quoted, so `A1` and `Q1!B2` stay names. */
const rangeOf = (tab: string, columns: number, from: number, to: number) =>
  ['ranges', `'${tab.replaceAll("'", "''")}'!A${from}:${columnLetters(columns)}${to}`] as const;

/** The items of a list of 1 to `most` objects that have exactly the members `names`. */
function itemsOf(
  input: JsonObject,
  name: string,
  most: number,
  names: readonly string[],
): JsonObject[] {
  const value = given(input, name);
  const code = `invalid_${name}`;
  if (!Array.isArray(value) || value.length === 0 || value.length > most) return refuse(code, name);
  return value.map((item) => {
    const good =
      isObject(item) &&
      Object.keys(item).length === names.length &&
      names.every((member) => Object.hasOwn(item, member));
    return good ? item : refuse(code, name);
  });
}

function pathOf(input: JsonObject): string {
  const id = given(input, 'spreadsheet');
  if (typeof id !== 'string' || !SPREADSHEET.test(id)) {
    return refuse('invalid_spreadsheet', 'spreadsheet');
  }
  return `/v4/spreadsheets/${id}`;
}

const isTab = (value: Json | undefined): value is string =>
  typeof value === 'string' && TAB.test(value);

function headRangesOf(input: JsonObject) {
  return itemsOf(input, 'tabs', MAX_HEADS, ['tab', 'columns', 'to']).map(({ tab, columns, to }) =>
    isTab(tab) && isWhole(columns, 1, MAX_COLUMNS) && isWhole(to, 1, MAX_HEAD_ROWS)
      ? rangeOf(tab, columns, 1, to)
      : refuse('invalid_tabs', 'tabs'),
  );
}

function pageRangesOf(input: JsonObject) {
  const tab = given(input, 'tab');
  if (!isTab(tab)) return refuse('invalid_tab', 'tab');
  const columns = given(input, 'columns');
  if (!isWhole(columns, 1, MAX_COLUMNS)) return refuse('invalid_number', 'columns');
  return itemsOf(input, 'rows', MAX_BLOCKS, ['from', 'to']).map(({ from, to }) =>
    isWhole(from, 1, MAX_ROW) && isWhole(to, from, MAX_ROW) && to - from < MAX_BLOCK_ROWS
      ? rangeOf(tab, columns, from, to)
      : refuse('invalid_rows', 'rows'),
  );
}

// ---------- Google Sheets: the answers ----------

const ERROR_TYPES = [
  'ERROR',
  'NULL_VALUE',
  'DIVIDE_BY_ZERO',
  'VALUE',
  'REF',
  'NAME',
  'NUM',
  'N_A',
  'LOADING',
] as const;

/** A cell that has a value; one without is `null`. A formula's text is in neither. */
export type SheetCell =
  | {
      /** The value: of a formula what it gives, of a date its serial number. */
      v: string | number | boolean;
      /** The text the sheet shows. */
      f?: string;
      /** The type of its number format (`DATE`, `CURRENCY`...) and the pattern. */
      t?: string;
      p?: string;
    }
  /** The error a formula gives. */
  | { e: (typeof ERROR_TYPES)[number] };

// Only a member that is not there is taken for its default; `null` or another type is odd.

/** An object of an answer. */
const objectOf = (value: Json | undefined): JsonObject => {
  if (value === undefined) return {};
  return isObject(value) ? value : odd();
};

/** The objects of a list of an answer. */
function listOf(value: Json | undefined): JsonObject[] {
  if (value === undefined) return [];
  return Array.isArray(value) && value.every(isObject) ? (value as JsonObject[]) : odd();
}

function countOf(value: Json | undefined): number {
  if (value === undefined) return 0;
  return isWhole(value, 0, Number.MAX_SAFE_INTEGER) ? value : odd();
}

function textOf(value: Json | undefined): string | undefined {
  return value === undefined || typeof value === 'string' ? value : odd();
}

function flagOf(value: Json | undefined): boolean {
  return value === undefined || typeof value === 'boolean' ? value === true : odd();
}

function gridOf(properties: JsonObject): { rows: number; columns: number } {
  const grid = objectOf(properties.gridProperties);
  return { rows: countOf(grid.rowCount), columns: countOf(grid.columnCount) };
}

/** The value of a cell, or `undefined` for none. */
function plainOf(value: JsonObject): string | number | boolean | undefined {
  const { stringValue, numberValue, boolValue } = value;
  if (stringValue !== undefined) return textOf(stringValue);
  if (numberValue !== undefined)
    return Number.isFinite(numberValue) ? (numberValue as number) : odd();
  if (boolValue !== undefined) return flagOf(boolValue);
  // A value of a kind that is not known is no empty cell.
  return Object.keys(value).length === 0 ? undefined : odd();
}

function cellOf(cell: JsonObject): SheetCell | null {
  const value = objectOf(cell.effectiveValue);
  if (value.errorValue !== undefined) {
    const { type } = objectOf(value.errorValue);
    return { e: ERROR_TYPES.find((known) => known === type) ?? 'ERROR' };
  }
  const v = plainOf(value);
  if (v === undefined) return null;
  const f = textOf(cell.formattedValue);
  const format = objectOf(objectOf(cell.effectiveFormat).numberFormat);
  const t = textOf(format.type);
  const p = textOf(format.pattern);
  return {
    v,
    ...(f !== undefined && { f }),
    ...(t !== undefined && { t }),
    ...(p !== undefined && { p }),
  };
}

function spreadsheetOf(answer: JsonObject): Record<string, Json> {
  const { title, locale, timeZone } = objectOf(answer.properties);
  return {
    title: textOf(title) ?? '',
    locale: textOf(locale) ?? '',
    timeZone: textOf(timeZone) ?? '',
    tabs: listOf(answer.sheets).map((sheet) => {
      const properties = objectOf(sheet.properties);
      return {
        id: countOf(properties.sheetId),
        title: textOf(properties.title) ?? '',
        type: textOf(properties.sheetType) ?? 'GRID',
        hidden: flagOf(properties.hidden),
        ...gridOf(properties),
      };
    }),
  };
}

function headsOf(answer: JsonObject): Record<string, Json> {
  return {
    heads: listOf(answer.sheets).map((sheet) => {
      const shown = listOf(sheet.data)
        .flatMap((block) => listOf(block.rowData))
        .flatMap((row) => listOf(row.values))
        .map((cell) => textOf(cell.formattedValue) ?? '');
      return {
        id: countOf(objectOf(sheet.properties).sheetId),
        filled: shown.some((text) => text !== ''),
      };
    }),
  };
}

function pageOf(answer: JsonObject): Record<string, Json> {
  const [sheet, ...more] = listOf(answer.sheets);
  if (sheet === undefined || more.length > 0) return odd();
  const properties = objectOf(sheet.properties);
  return {
    id: countOf(properties.sheetId),
    ...gridOf(properties),
    blocks: listOf(sheet.data).map((block) => {
      if (countOf(block.startColumn) !== 0) return odd();
      const rows = listOf(block.rowData).map((row) => listOf(row.values).map(cellOf));
      return { from: countOf(block.startRow) + 1, rows: rows as Json };
    }),
  };
}

/** An empty 204 or 304 says that it is empty: as a list without rows it would end a read early. */
const reading =
  (pick: (answer: JsonObject) => Record<string, Json>) =>
  (res: EgressResponse): Record<string, Json> =>
    readAnswer(res, (value) => {
      if (value === null && res.body.length === 0) return { empty: true };
      return isObject(value) ? pick(value) : odd();
    });

// ---------- Google Sheets: the connector ----------

const S = (key: string) => `connectors:google_sheets.${key}`;
const field = (
  name: string,
  type: ConnectorField['type'],
  rest: Partial<ConnectorField> = {},
): ConnectorField => ({
  name,
  type,
  labelKey: S(`operations.fields.${name}`),
  required: true,
  ...rest,
});
const SPREADSHEET_FIELD = field('spreadsheet', 'text', { max: 128, pattern: SPREADSHEET.source });

const sheetsRead = readsOf({
  connector: 'google_sheets',
  host: GOOGLE_SHEETS_HOST,
  policy: { timeoutMs: 6_000, maxResponseBytes: 4_194_304 },
});

export const googleSheets = defineConnector({
  key: 'google_sheets',
  feature: 'intake.google_sheets',
  nameKey: S('name'),
  hosts: { fixed: [GOOGLE_SHEETS_HOST, ...SIGN_IN_HOSTS] },
  settings: [],
  secrets: [],
  oauth: signInFor('https://www.googleapis.com/auth/spreadsheets.readonly'),
  operations: [
    sheetsRead(
      'import_spreadsheet',
      [SPREADSHEET_FIELD],
      (input) => ({ path: pathOf(input), query: [['fields', MASKS.spreadsheet]] }),
      reading(spreadsheetOf),
    ),
    sheetsRead(
      'import_heads',
      [SPREADSHEET_FIELD, field('tabs', 'json')],
      (input) => ({
        path: pathOf(input),
        query: [['fields', MASKS.heads], ...headRangesOf(input)],
      }),
      reading(headsOf),
    ),
    sheetsRead(
      'import_page',
      [
        SPREADSHEET_FIELD,
        field('tab', 'text', { max: MAX_TAB }),
        field('columns', 'number', { max: MAX_COLUMNS }),
        field('rows', 'json'),
      ],
      (input) => ({
        path: pathOf(input),
        query: [['fields', MASKS.cells], ...pageRangesOf(input)],
      }),
      reading(pageOf),
    ),
    sheetsRead(
      'check_access',
      [],
      () => ({ path: `/v4/spreadsheets/${NO_SUCH_SHEET}`, query: [['fields', MASKS.access]] }),
      reading(() => ({})),
    ),
  ],
  // With this scope Google has no call that names the account. So the test asks for a spreadsheet
  // that does not exist: 404 means that the sign-in, the scope and the API work. NOT CONFIRMED; if
  // Google answers 400 or 403 instead, the test fails on a connection that works.
  test: {
    operation: 'check_access',
    input: {},
    ok: (status) => status === 404 || (status >= 200 && status < 300),
  },
});
