// The source `google_sheets` against the made-up Google Sheets of fakes/google-sheets.ts: every case of
// the kit (KIMP20 to KIMP22), then its own rules against sheets this file changes between two pages.
import { readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getIntakeSource,
  type ReadState,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { googleError, json, signedIn } from './fakes/google.ts';
import { googleSheetsFake, MASKS } from './fakes/google-sheets.ts';
import {
  type Fault,
  faults,
  prepareKit,
  type StartedSource,
  sourceCases,
  startSource,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const found = getIntakeSource('google_sheets');
if (found === undefined) throw new Error('the source google_sheets is not registered');
const source = found;

// A case reads thousands of rows through the gate, several seconds of work beside the other files.
vi.setConfig({ testTimeout: 60_000 });

sourceCases(source, googleSheetsFake);

// ---------- sheets that a test may change ----------

type Value = string | number | { e: string } | { n: number; type: string } | null;
interface Tab {
  id: number;
  title: string;
  type: string;
  columnCount: number;
  rowCount: number;
  rows: Value[][];
}
interface Sheet {
  title: string;
  timeZone: string;
  tabs: Tab[];
  /** A status for every request, instead of the sheet. */
  status?: number;
}

const ID = 'erpTestSheet-000000000001';
const OTHER = 'erpTestSheet-000000000002';
const MISSING = 'erpTestSheet-000000000404';
const PRIVATE = 'erpTestSheet-000000000403';
const EXCEL = 'erpTestSheet-000000000400';

const sheets = new Map<string, Sheet>();

const tab = (id: number, title: string, rows: Value[][], over: Partial<Tab> = {}): Tab => ({
  id,
  title,
  type: 'GRID',
  columnCount: Math.max(3, ...rows.map((row) => row.length)),
  rowCount: rows.length,
  rows,
  ...over,
});
const put = (id: string, ...tabs: Tab[]): Sheet => {
  const sheet = { title: `Sheet ${id.slice(-3)}`, timeZone: 'Europe/Stockholm', tabs };
  sheets.set(id, sheet);
  return sheet;
};

const letters = (word: string): number =>
  [...word].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0);
const cell = (value: Value | undefined, heads: boolean): JsonObject => {
  if (value === undefined || value === null) return {};
  if (typeof value === 'object' && 'e' in value) {
    return { effectiveValue: { errorValue: { type: value.e } } };
  }
  if (typeof value === 'object') {
    return {
      effectiveValue: { numberValue: value.n },
      effectiveFormat: { numberFormat: { type: value.type, pattern: '0' } },
    };
  }
  const shown = String(value);
  if (heads) return { formattedValue: shown };
  const effectiveValue: JsonObject =
    typeof value === 'number' ? { numberValue: value } : { stringValue: value };
  return { effectiveValue, formattedValue: shown };
};
const trimmed = (list: JsonObject[]): JsonObject[] => {
  let end = list.length;
  while (end > 0 && Object.keys(list[end - 1] as JsonObject).length === 0) end -= 1;
  return list.slice(0, end);
};

/** The ranges of a request, as tab title, columns and rows. */
const rangesOf = (url: string) =>
  new URL(url, 'https://test.invalid').searchParams.getAll('ranges').map((range) => {
    const [, title = '', from = '', last = '', to = ''] =
      /^'(.*)'!A(\d+):([A-Z]+)(\d+)$/s.exec(range) ?? [];
    return {
      title: title.replaceAll("''", "'"),
      from: Number(from),
      to: Number(to),
      columns: letters(last),
    };
  });
const maskOf = (url: string) => {
  const fields = new URL(url, 'https://test.invalid').searchParams.get('fields');
  return Object.entries(MASKS).find(([, mask]) => mask === fields)?.[0];
};

function answer(req: RecordedRequest): TestReply {
  const id = req.path.split('/').at(-1) ?? '';
  if (id === EXCEL) return googleError(400, 'FAILED_PRECONDITION', 'Not for this file.');
  if (id === PRIVATE) return googleError(403, 'PERMISSION_DENIED', 'No.');
  const sheet = sheets.get(id);
  if (sheet === undefined) return googleError(404, 'NOT_FOUND', 'Not found.');
  if (sheet.status !== undefined) return googleError(sheet.status, 'UNKNOWN', 'No.');
  const mask = maskOf(req.url);
  const grid = (one: Tab) => ({ rowCount: one.rowCount, columnCount: one.columnCount });
  if (mask === 'spreadsheet') {
    return json({
      spreadsheetId: id,
      properties: { title: sheet.title, timeZone: sheet.timeZone },
      sheets: sheet.tabs.map((one) => ({
        properties: {
          sheetId: one.id,
          title: one.title,
          sheetType: one.type,
          gridProperties: grid(one),
        },
      })),
    });
  }
  const blocks = new Map<Tab, JsonObject[]>();
  for (const range of rangesOf(req.url)) {
    const one = sheet.tabs.find((t) => t.title === range.title);
    if (one === undefined || range.to > one.rowCount || range.columns > one.columnCount) {
      return googleError(400, 'INVALID_ARGUMENT', 'Unable to parse range.');
    }
    const rowData = trimmed(
      Array.from({ length: range.to - range.from + 1 }, (_, i): JsonObject => {
        const row = one.rows[range.from - 1 + i] ?? [];
        const values = trimmed(
          row.slice(0, range.columns).map((value) => cell(value, mask === 'heads')),
        );
        return values.length === 0 ? {} : { values };
      }),
    );
    const list = blocks.get(one) ?? [];
    list.push({ startRow: range.from - 1, ...(rowData.length > 0 && { rowData }) });
    blocks.set(one, list);
  }
  return json({
    sheets: [...blocks].map(([one, data]) => ({
      properties: { sheetId: one.id, gridProperties: grid(one) },
      data,
    })),
  });
}

const params = { spreadsheets: [ID] };
const fake = {
  ...googleSheetsFake,
  params,
  objects: [],
  world: () => ({
    ...googleSheetsFake.world(),
    answer: (req: RecordedRequest, tokens: ReadonlySet<string>) =>
      signedIn(req, tokens) ?? answer(req),
  }),
};

let s: StartedSource;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  sheets.clear();
  params.spreadsheets = [ID];
  s = await startSource(source, fake);
});
afterEach(() => s.close());

// ---------- small ways to ask ----------

const KEY = `${ID}:1`;
const ask = async (what: 'objects' | 'fields', cursor: string | null = null, object = KEY) =>
  askSource(await s.open(), what, { cursor, params, object } as never) as Promise<
    | { ok: true; value: { items: never[]; cursor: string | null; notices?: SourceNotice[] } }
    | { ok: false; code: string }
  >;
/** Every page of the objects. */
async function listed() {
  const items: { key: string; label: string }[] = [];
  const notices: SourceNotice[] = [];
  const cursors: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: Awaited<ReturnType<typeof ask>> = await ask('objects', cursor);
    if (!page.ok) return { code: page.code, items, notices, cursors, pages };
    pages += 1;
    items.push(...page.value.items);
    notices.push(...(page.value.notices ?? []));
    cursor = page.value.cursor;
    if (cursor !== null) cursors.push(cursor);
  } while (cursor !== null);
  return { code: null, items, notices, cursors, pages };
}
const page = async (fields: SourceField[], cursor: string | null = null, size = 1_000) =>
  s.page(await s.open(), { object: KEY, fields, cursor, size, params });
async function good(fields: SourceField[], cursor: string | null = null, size = 1_000) {
  const result = await page(fields, cursor, size);
  if (!result.ok) throw new Error(`the page answers ${result.code}`);
  return result.value.page;
}
const codeOf = async (fields: SourceField[], cursor: string | null = null, size = 1_000) => {
  const result = await page(fields, cursor, size);
  return result.ok ? 'ok' : result.code;
};
/** Every page from `cursor` on. */
async function rest(fields: SourceField[], cursor: string | null = null, size = 1_000) {
  const ids: string[] = [];
  const rows: (string | null)[][] = [];
  const notices: SourceNotice[] = [];
  const cursors: string[] = [];
  let at = cursor;
  for (let n = 0; n < 200; n += 1) {
    const one = await good(fields, at, size);
    ids.push(...one.ids);
    rows.push(...one.table.rows);
    notices.push(...(one.notices ?? []));
    at = one.cursor;
    if (at === null) return { ids, rows, notices, cursors, pages: n + 1 };
    cursors.push(at);
  }
  throw new Error('the read does not end');
}
const sum = (notices: SourceNotice[], code: string) =>
  notices.filter((n) => n.code === code).reduce((n, one) => n + one.count, 0);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

/** A header and `n` rows below it. */
const people = (n: number): Value[][] => [
  ['Name', 'Town', 'Count'],
  ...Array.from({ length: n }, (_, i) => [`Person ${i + 2}`, 'Lund', i + 2]),
];
const sized = (size: number): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
});

/** Too large while a request asks for more than `rows` rows in its last range. */
const tooLargeOver =
  (rows: number, asked: number[] = []): Fault =>
  async (req, real) => {
    const reply = await real();
    const last = rangesOf(req.url).at(-1);
    if (maskOf(req.url) !== 'cells' || last === undefined || 'hang' in reply) return reply;
    asked.push(last.to - last.from + 1);
    if (last.to - last.from + 1 <= rows) return reply;
    return { ...reply, body: `${reply.body}${' '.repeat(4_194_304)}` };
  };

// ---------- its own rules ----------

describe('registered', () => {
  it('with a parameter whose label exists in the catalog', () => {
    expect(source.feature).toBe('intake.google_sheets');
    const [param] = source.params;
    expect(param).toMatchObject({ name: 'spreadsheets', required: true, max: 20 });
    const en = JSON.parse(
      readFileSync(new URL('../../../../i18n/locales/en.json', import.meta.url), 'utf8'),
    );
    const [namespace = '', path = ''] = param?.labelKey.split(':') ?? [];
    const label = path.split('.').reduce((at, part) => at?.[part], en[namespace]);
    expect(label).toEqual(expect.any(String));
  });
});

describe('objects', () => {
  const one = () => put(ID, tab(1, 'People', people(2)));

  it('one bad link among good ones does not end the list, and each notice names its link', async () => {
    one();
    put(OTHER, tab(0, 'Orders', people(1)));
    params.spreadsheets = [ID, 'not a link', MISSING, PRIVATE, EXCEL, OTHER, ID];
    const list = await listed();
    expect(list.code).toBeNull();
    expect(list.items.map((o) => o.key)).toEqual([`${ID}:1`, `${OTHER}:0`]);
    expect(list.items[0]?.label).toBe('Sheet 001 – People');
    expect(list.notices.map((n) => [n.code, n.object])).toEqual([
      ['link_not_valid', 'link_2'],
      ['sheet_not_found', MISSING],
      ['sheet_not_allowed', PRIVATE],
      ['not_a_google_sheet', EXCEL],
    ]);
  });

  it('none good is the last failure, and too many links is refused without a request', async () => {
    const cases: [string[], string][] = [
      [['nonsense'], 'refused'],
      [[MISSING], 'not_found'],
      [[PRIVATE], 'not_allowed'],
      [[EXCEL], 'refused'],
      [[MISSING, 'nonsense'], 'refused'],
      [['nonsense', MISSING], 'not_found'],
      [[], 'refused'],
    ];
    for (const [links, code] of cases) {
      params.spreadsheets = links;
      expect((await listed()).code, links.join()).toBe(code);
    }
    const from = s.handed.length;
    params.spreadsheets = Array.from({ length: 21 }, (_, i) => `erpTestSheet-${1000000 + i}`);
    expect((await listed()).code).toBe('refused');
    expect(s.handed.length).toBe(from);
    one();
    params.spreadsheets = Array.from({ length: 30 }, () => ID);
    expect((await listed()).items).toHaveLength(1);
  });

  it('45 tabs come in pages of 20, and hidden or empty ones are told apart', async () => {
    const tabs = Array.from({ length: 45 }, (_, i) => tab(i, `T${i}`, people(1)));
    tabs[3] = tab(3, 'Chart', [], { type: 'OBJECT' });
    tabs[4] = tab(4, 'Empty', [], { rowCount: 100 });
    put(ID, ...tabs);
    const list = await listed();
    expect(list.pages).toBe(3);
    expect(list.items).toHaveLength(43);
    expect(list.notices).toEqual([
      { code: 'tab_not_a_table', object: `${ID}:3`, count: 1 },
      { code: 'tab_without_header', object: `${ID}:4`, count: 1 },
    ]);
  });

  it('long names make smaller pages, each with ranges of at most 6,000 characters', async () => {
    put(ID, ...Array.from({ length: 12 }, (_, i) => tab(i, `${i} ${'å'.repeat(95)}`, people(1))));
    const list = await listed();
    expect(list.items).toHaveLength(12);
    expect(list.pages).toBeGreaterThan(1);
    const heads = s.handed.filter((h) => maskOf(h.url) === 'heads');
    for (const { url } of heads) {
      const ranges = new URLSearchParams();
      for (const r of new URL(url).searchParams.getAll('ranges')) ranges.append('ranges', r);
      expect(ranges.toString().length).toBeLessThanOrEqual(6_000);
    }
  });

  it('heads that are too large give all tabs with a notice, and a 400 of them is refused', async () => {
    put(ID, tab(1, 'People', people(2)), tab(2, 'Empty', [], { rowCount: 5 }));
    s.fault = async (req, real) => {
      const reply = await real();
      if (maskOf(req.url) !== 'heads' || 'hang' in reply) return reply;
      return { ...reply, body: `${reply.body}${' '.repeat(4_194_304)}` };
    };
    const list = await listed();
    expect(list.items).toHaveLength(2);
    expect(list.notices).toEqual([{ code: 'tabs_not_checked', object: ID, count: 2 }]);
    s.fault = (req, real) => (maskOf(req.url) === 'heads' ? faults.status(400)(req, real) : real());
    expect((await listed()).code).toBe('refused');
  });

  it('tabs moved, added or removed between two pages of a spreadsheet are cursor_expired', async () => {
    const tabs = () => Array.from({ length: 25 }, (_, i) => tab(i, `T${i}`, people(1)));
    const moved = tabs();
    moved.unshift(...moved.splice(22, 1));
    for (const now of [moved, [tab(99, 'New', people(1)), ...tabs()], tabs().slice(1)]) {
      put(ID, ...tabs());
      const first = await ask('objects');
      if (!first.ok) throw new Error(first.code);
      const { cursor } = first.value;
      put(ID, ...now);
      expect(await ask('objects', cursor)).toEqual({ ok: false, code: 'cursor_expired' });
      // The same tabs under other names are the same place in the list.
      put(ID, ...tabs().map((one) => ({ ...one, title: `${one.title} new` })));
      const next = await ask('objects', cursor);
      expect(next.ok && next.value.items).toHaveLength(5);
      const without = JSON.stringify({ i: 0, t: 20, good: 1, last: null });
      expect(await ask('objects', without)).toEqual({ ok: false, code: 'cursor_expired' });
    }
  });

  it('a tab whose name cannot be asked for is said, and the others are given', async () => {
    put(ID, tab(1, 'People', people(2)), tab(2, 'Two\nlines', people(2)), tab(3, '', people(2)));
    const list = await listed();
    expect(list.items.map((o) => o.key)).toEqual([`${ID}:1`]);
    expect(list.notices).toEqual([
      { code: 'tab_name_not_read', object: `${ID}:2`, count: 1 },
      { code: 'tab_name_not_read', object: `${ID}:3`, count: 1 },
    ]);
  });

  it('gives a failure that may pass as it is, and the same cursor can be asked again', async () => {
    one();
    put(OTHER, tab(0, 'Orders', people(1)));
    params.spreadsheets = [ID, OTHER];
    const first = await ask('objects');
    if (!first.ok) throw new Error(first.code);
    (sheets.get(OTHER) as Sheet).status = 429;
    expect(await ask('objects', first.value.cursor)).toEqual({ ok: false, code: 'rate_limited' });
    delete (sheets.get(OTHER) as Sheet).status;
    expect((await ask('objects', first.value.cursor)).ok).toBe(true);
  });
});

/** Two titles in one cell each, the header in row 15 and 30 rows below it. */
const late = (): Value[][] => {
  const rows: Value[][] = Array.from({ length: 14 }, () => []);
  rows[0] = ['A title'];
  rows[2] = ['A second line'];
  return [...rows, ...people(30)];
};

describe('header search', () => {
  for (const size of [1_000, 250, 50, 5, 1]) {
    it(`finds the header in row 15 at size ${size}, and counts the filled rows above`, async () => {
      put(ID, tab(1, 'People', late()));
      const fields = await s.fields(KEY);
      expect(fields.map((f) => f.column)).toEqual(['Name', 'Town', 'Count', 'row_number']);
      const all = await rest(fields, null, size);
      expect(all.ids).toEqual(range(16, 45));
      expect(sum(all.notices, 'rows_above_header')).toBe(2);
    });
  }

  for (const size of [1_000, 5, 1]) {
    it(`takes the first filled row of one column after row 20, at size ${size}`, async () => {
      const names = Array.from({ length: 37 }, (_, i) => [`n${i}`]);
      put(ID, tab(1, 'People', [[], [], ['Name'], ...names]));
      const fields = await s.fields(KEY);
      expect(fields.map((f) => f.column)).toEqual(['Name', 'row_number']);
      const d = await s.drive(KEY, { fields, state: sized(size), maxPages: 100 });
      expect(d.end.state).toBe('done');
      expect([...d.rows.keys()]).toEqual(range(4, 40));
      expect(d.notices).toEqual([]);
    });
  }

  it('asks a kept row again when a smaller chunk no longer holds it', async () => {
    const rows: Value[][] = [['Name'], ...Array.from({ length: 24 }, (_, i) => [`n${i}`])];
    put(ID, tab(1, 'People', rows));
    s.fault = tooLargeOver(5);
    const cursors: string[] = [];
    let cursor: string | null = null;
    let columns: string[] = [];
    for (let n = 0; n < 20; n += 1) {
      const step: Awaited<ReturnType<typeof ask>> = await ask('fields', cursor);
      if (!step.ok) throw new Error(step.code);
      cursor = step.value.cursor;
      columns = (step.value.items as SourceField[]).map((f) => f.column);
      if (cursor === null) break;
      cursors.push(cursor);
    }
    expect(columns).toEqual(['Name', 'row_number']);
    expect(cursors.map((c) => JSON.parse(c))).toContainEqual({ v: 1, a: 1, k: 5, o: 1, r: 25 });
  });

  it('is not_found without a filled cell in rows 1 to 20, and for a tab that is gone', async () => {
    put(ID, tab(1, 'People', [...Array.from({ length: 20 }, () => []), ...people(3)]));
    expect(await ask('fields')).toEqual({ ok: false, code: 'not_found' });
    expect(await codeOf([])).toBe('not_found');
    // Also on the last page of a search in small pieces: `cursor_expired` would start it anew.
    const end = JSON.stringify({ v: 1, a: 20, k: 1, o: null });
    expect(await codeOf([], end, 1)).toBe('not_found');
    expect(await ask('fields', end)).toEqual({ ok: false, code: 'not_found' });
    expect(await ask('fields', null, `${ID}:9`)).toEqual({ ok: false, code: 'not_found' });
    const from = s.handed.length;
    expect(await ask('fields', null, `${OTHER}:1`)).toEqual({ ok: false, code: 'not_found' });
    expect(s.handed.length).toBe(from);
  });
});

describe('changed meanwhile', () => {
  it('a row kept as the header that is empty when it is asked again is cursor_expired', async () => {
    put(ID, tab(1, 'People', [[], ...Array.from({ length: 24 }, (_, i) => [`n${i}`])]));
    const kept = JSON.stringify({ v: 1, a: 1, k: 5, o: 1 });
    expect(await ask('fields', kept)).toEqual({ ok: false, code: 'cursor_expired' });
    expect(await codeOf([], kept)).toBe('cursor_expired');
  });

  it('a tab longer than any sheet is bad_answer, never a cursor nobody takes', async () => {
    put(ID, tab(1, 'People', people(30), { rowCount: 10_000_001 }));
    expect(await codeOf([])).toBe('bad_answer');
  });

  /** A read of 60 rows that has given the rows 2 to 11. */
  async function begun() {
    const sheet = put(ID, tab(1, 'People', people(60), { columnCount: 5 }));
    const one = sheet.tabs[0] as Tab;
    const fields = await s.fields(KEY);
    const head = await good(fields, null, 10);
    const second = await good(fields, head.cursor, 10);
    expect(second.ids).toEqual(range(2, 11));
    return { sheet, one, fields, cursor: second.cursor };
  }
  const changes: [string, (one: Tab, sheet: Sheet) => void][] = [
    [
      'a row inserted',
      (one) => {
        one.rows.splice(3, 0, ['New', 'Umea', 1]);
        one.rowCount += 1;
      },
    ],
    [
      'a row deleted',
      (one) => {
        one.rows.splice(3, 1);
        one.rowCount -= 1;
      },
    ],
    ['the rows sorted', (one) => one.rows.splice(1, 60, ...one.rows.slice(1).reverse())],
    ['the last row handed on edited', (one) => one.rows.splice(10, 1, ['Edited', 'Lund', 11])],
    ['the header renamed', (one) => one.rows.splice(0, 1, ['Name', 'City', 'Count'])],
    ['the tab renamed', (one) => (one.title = 'Persons')],
    ['the tab shrunk', (one) => (one.rowCount = 30)],
    ['columns removed', (one) => (one.columnCount = 2)],
    ['the tab gone', (_one, sheet) => sheet.tabs.splice(0, 1)],
    [
      'its name taken',
      (one, sheet) => {
        sheet.tabs.push(tab(2, one.title, people(60)));
        one.title = 'Old';
      },
    ],
    ['the time zone changed', (_one, sheet) => (sheet.timeZone = 'Europe/London')],
  ];
  for (const [what, change] of changes) {
    it(`${what} is cursor_expired`, async () => {
      const { sheet, one, fields, cursor } = await begun();
      change(one, sheet);
      expect(await codeOf(fields, cursor, 10)).toBe('cursor_expired');
    });
  }

  it('a 400 or 404 on a later page is cursor_expired', async () => {
    const { sheet, fields, cursor } = await begun();
    for (const status of [400, 404]) {
      sheet.status = status;
      expect(await codeOf(fields, cursor, 10)).toBe('cursor_expired');
    }
  });

  it('a row added at the end is said, and a row not yet handed on may change', async () => {
    const { one, fields, cursor } = await begun();
    one.rows.push(['Late', 'Lund', 62]);
    one.rowCount += 1;
    one.rows[40] = ['Changed', 'Lund', 41];
    const all = await rest(fields, cursor, 10);
    expect(all.ids).toEqual(range(12, 61));
    expect(all.notices).toEqual([{ code: 'rows_added', count: 1 }]);
  });

  it('the last row handed on that only shows as another type is cursor_expired', async () => {
    const { one, fields, cursor } = await begun();
    one.rows[10] = ['Person 11', 'Lund', { n: 11, type: 'DATE' }];
    expect(await codeOf(fields, cursor, 10)).toBe('cursor_expired');
  });

  it('a tab shrunk, or its name taken, between the two calls of a page is said too', async () => {
    const { fields, cursor } = await begun();
    const over =
      (properties: JsonObject): Fault =>
      async (req, real) => {
        const reply = await real();
        if (maskOf(req.url) !== 'cells' || 'hang' in reply) return reply;
        const body = JSON.parse(reply.body as string) as { sheets: { properties: JsonObject }[] };
        Object.assign(body.sheets[0]?.properties as JsonObject, properties);
        return { ...reply, body: JSON.stringify(body) };
      };
    s.fault = over({ gridProperties: { rowCount: 60, columnCount: 5 } });
    expect(await codeOf(fields, cursor, 10)).toBe('cursor_expired');
    s.fault = over({ sheetId: 2 });
    expect(await codeOf(fields, cursor, 10)).toBe('cursor_expired');
    expect(await codeOf(fields)).toBe('bad_answer');
    expect(await ask('fields')).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('two alike rows at the edge of a page both come', async () => {
    const rows = people(30);
    rows[11] = [...(rows[10] as Value[])];
    put(ID, tab(1, 'People', rows));
    const all = await rest(await s.fields(KEY), null, 10);
    expect(all.ids).toEqual(range(2, 31));
  });

  it('a first page compares the saved columns, and a new header to their right is said', async () => {
    const { one, fields } = await begun();
    one.rows[0] = ['Name', 'Town', 'Count', 'Extra'];
    one.rows[1] = ['Person 2', 'Lund', 2, 'x'];
    const first = await good(fields);
    expect(first.notices).toEqual([
      { code: 'columns_added', count: 1 },
      { code: 'cells_without_column', count: 1 },
    ]);
    expect(first.table.columns).toEqual(['Name', 'Town', 'Count', 'row_number']);
    one.rows[0] = ['Name', 'City', 'Count'];
    expect(await codeOf(fields)).toBe('cursor_expired');
  });

  it('another number of blocks, another first row or too many rows is bad_answer', async () => {
    const { fields, cursor } = await begun();
    type Body = { sheets: { data: { startRow: number; rowData?: Json[] }[] }[] };
    const edited =
      (edit: (data: Body['sheets'][number]['data']) => void): Fault =>
      async (req, real) => {
        const reply = await real();
        if (maskOf(req.url) !== 'cells' || 'hang' in reply) return reply;
        const body = JSON.parse(reply.body as string) as Body;
        edit(body.sheets[0]?.data ?? []);
        return { ...reply, body: JSON.stringify(body) };
      };
    for (const fault of [
      edited((data) => data.pop()),
      edited((data) => Object.assign(data[2] as object, { startRow: 40 })),
      edited((data) => data[2]?.rowData?.push({})),
    ]) {
      s.fault = fault;
      expect(await codeOf(fields, cursor, 10)).toBe('bad_answer');
    }
  });
});

describe('too large', () => {
  it('fields try 220, 50, 20, 5 and 1 rows, and only at 1 give up', async () => {
    put(ID, tab(1, 'People', people(400)));
    const asked: number[] = [];
    s.fault = tooLargeOver(0, asked);
    let cursor: string | null = null;
    let last: Awaited<ReturnType<typeof ask>>;
    do {
      last = await ask('fields', cursor);
      cursor = last.ok ? last.value.cursor : null;
    } while (cursor !== null);
    expect(last).toEqual({ ok: false, code: 'too_large' });
    expect(asked).toEqual([220, 50, 20, 5, 1]);
    s.fault = tooLargeOver(1);
    expect((await s.fields(KEY)).map((f) => f.column)).toEqual([
      'Name',
      'Town',
      'Count',
      'row_number',
    ]);
  });

  it('a first page halves down to one row, and then the read stops', async () => {
    put(ID, tab(1, 'People', people(30)));
    const fields = await s.fields(KEY);
    const asked: number[] = [];
    s.fault = tooLargeOver(1, asked);
    const d = await s.drive(KEY, { fields, maxPages: 100 });
    expect(d.end.state).toBe('done');
    expect([...d.rows.keys()]).toEqual(range(2, 31));
    expect(asked.slice(0, 5)).toEqual([20, 10, 5, 2, 1]);
    s.fault = tooLargeOver(0);
    const never = await s.drive(KEY, { fields });
    expect(never.end).toMatchObject({ state: 'stopped', code: 'too_large' });
  });
});

describe('end of a tab', () => {
  it('data to the last grid row ends there, and no range beyond it is asked', async () => {
    put(ID, tab(1, 'People', people(30)));
    const fields = await s.fields(KEY);
    for (const size of [1_000, 30, 10, 1]) {
      const all = await rest(fields, null, size);
      expect(all.ids, `size ${size}`).toEqual(range(2, 31));
      expect(all.notices).toEqual([]);
    }
  });

  it('leaves blank rows out, also at the edge of a page, and fills short rows', async () => {
    const rows = people(30);
    for (const at of [10, 11, 12, 20]) rows[at] = [];
    rows[21] = ['Short'];
    rows[22] = [null, { e: 'N_A' }];
    put(ID, tab(1, 'People', rows, { rowCount: 100 }));
    const fields = await s.fields(KEY);
    const all = await rest(fields, null, 10);
    expect(all.ids).toEqual(range(2, 31).filter((id) => !['11', '12', '13', '21'].includes(id)));
    expect(all.rows[all.ids.indexOf('22')]).toEqual(['Short', null, null, '22']);
    expect(all.rows[all.ids.indexOf('23')]).toEqual([null, null, null, '23']);
    expect(all.notices).toEqual([{ code: 'error_cells', column: 'Town', count: 1 }]);
  });

  it('says that a currency in a column that is not money was not read', async () => {
    put(ID, tab(1, 'People', people(3)));
    const fields = await s.fields(KEY);
    s.fault = faults.edit(
      {
        ...fake,
        edit: (_req, body) =>
          JSON.parse(
            JSON.stringify(body).replace(
              /"effectiveValue":\{"numberValue":2\}/,
              '"effectiveValue":{"numberValue":2},"effectiveFormat":{"numberFormat":{"type":"CURRENCY","pattern":"[$EUR] 0"}}',
            ),
          ),
      },
      {},
    );
    const first = await good(fields);
    expect(first.notices).toEqual([{ code: 'currency_not_read', column: 'Count', count: 1 }]);
  });
});

describe('wide', () => {
  it('looks at 500 columns of more, and reads them in pages of at most 20,000 cells', async () => {
    const head = Array.from({ length: 600 }, (_, i) => `h${i + 1}`);
    const rows: Value[][] = [
      head,
      ...Array.from({ length: 90 }, () => head.map((_, i) => (i < 500 ? 'v' : null))),
    ];
    put(ID, tab(1, 'People', rows));
    const step = await ask('fields');
    if (!step.ok) throw new Error(step.code);
    expect(step.value.items).toHaveLength(500);
    expect(step.value.notices).toEqual([
      { code: 'too_many_columns', count: 1 },
      { code: 'columns_not_looked_at', count: 100 },
    ]);
    const fields = await s.fields(KEY);
    const from = s.handed.length;
    const all = await rest(fields);
    expect(all.ids).toEqual(range(2, 91));
    // Column 500 has no field of its own, since one place is the row number's.
    expect(sum(all.notices, 'cells_without_column')).toBe(90);
    for (const { url } of s.handed.slice(from)) {
      for (const [i, r] of rangesOf(url).entries()) {
        expect(r.columns).toBe(500);
        if (i === 2) expect(r.to - r.from + 1).toBeLessThanOrEqual(40);
      }
    }
  });
});

describe('many notices', () => {
  it('more than a page may have are one for each code, and the rows still come', async () => {
    const wide = <T>(value: T): T[] => Array.from({ length: 499 }, () => value);
    const rows: Value[][] = [
      Array.from({ length: 499 }, (_, i) => `h${i}`),
      wide({ e: 'N_A' }),
      wide({ e: 'LOADING' }),
      wide({ n: 1.5, type: 'DATE' }),
    ];
    put(ID, tab(1, 'People', rows));
    const first = await good(await s.fields(KEY));
    expect(first.ids).toEqual(range(2, 4));
    expect(first.notices).toEqual([
      { code: 'error_cells', count: 499 },
      { code: 'loading_cells', count: 499 },
      { code: 'time_cut', count: 499 },
    ]);
  });
});

describe('hostile cursor', () => {
  const hash = 'a'.repeat(32);
  const rowsAt = { v: 1, t: hash, h: 1, n: 5, l: 4, w: hash, k: hash, r: 9, c: 3 };
  const searchAt = { v: 1, a: 2, k: 1, o: null };

  it('is cursor_expired without a request', async () => {
    put(ID, tab(1, 'People', people(8)));
    const fields = await s.fields(KEY);
    const bad = [
      'nonsense',
      '{}',
      '[]',
      'null',
      ...[
        { ...rowsAt, h: 5 },
        { ...rowsAt, h: 21 },
        { ...rowsAt, l: 5 },
        { ...rowsAt, n: 10 },
        { ...rowsAt, r: 20_000_000 },
        { ...rowsAt, c: 501 },
        { ...rowsAt, t: 'People' },
        { ...rowsAt, more: 1 },
        { ...searchAt, a: 21 },
        { ...searchAt, k: 221 },
        { ...searchAt, o: 3 },
      ].map((one) => JSON.stringify(one)),
    ];
    const from = s.handed.length;
    for (const cursor of bad) {
      expect(await codeOf(fields, cursor), cursor).toBe('cursor_expired');
      expect(await ask('fields', cursor)).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(await ask('objects', '{"i":0}')).toEqual({ ok: false, code: 'cursor_expired' });
    expect(s.handed.length).toBe(from);
  });

  it('no cursor of any read, search or list holds a title, header or cell', async () => {
    await s.close();
    s = await startSource(source, googleSheetsFake);
    const own = googleSheetsFake.params;
    const texts = new Set<string>(['Kunder', 'Gammal kund', 'Orders', 'Kundregister', 'Shop']);
    const cursors: string[] = [];
    for (const what of ['objects', 'fields'] as const) {
      for (const { key } of what === 'objects' ? [{ key: '' }] : googleSheetsFake.objects) {
        for (const answer of await s.all(what, key === '' ? undefined : key)) {
          if (answer.cursor !== null) cursors.push(answer.cursor);
        }
      }
    }
    for (const { key } of googleSheetsFake.objects) {
      const fields = await s.fields(key);
      for (const f of fields) if (f.column !== 'row_number') texts.add(f.label);
      for (const size of [1_000, 5]) {
        let cursor: string | null = null;
        for (let n = 0; n < 4; n += 1) {
          const q = { object: key, fields, cursor, size, params: own };
          const one = await s.page(await s.open(), q);
          if (!one.ok) throw new Error(one.code);
          for (const row of one.value.page.table.rows) {
            for (const text of row) if (text !== null) texts.add(text);
          }
          cursor = one.value.page.cursor;
          if (cursor === null) break;
          cursors.push(cursor);
        }
      }
    }
    // Shorter texts, and numbers, are what a row number or a hash may well hold.
    const words = [...texts].filter((text) => text.length >= 4 && !/^[\d.a-f]+$/.test(text));
    expect(words.length).toBeGreaterThan(20);
    expect(cursors.length).toBeGreaterThan(8);
    for (const cursor of cursors) {
      expect(
        words.filter((word) => cursor.includes(word)),
        cursor,
      ).toEqual([]);
    }
  });
});

describe('empty answers', () => {
  for (const status of [204, 304]) {
    it(`${status}: a table without rows on a first page, else bad_answer`, async () => {
      put(ID, tab(1, 'People', people(30)));
      const fields = await s.fields(KEY);
      const head = await good(fields, null, 10);
      const search = JSON.stringify({ v: 1, a: 2, k: 1, o: null });
      for (const mask of ['spreadsheet', 'cells']) {
        s.fault = (req, real) =>
          maskOf(req.url) === mask ? faults.empty(status)(req, real) : real();
        const first = await good(fields);
        expect([first.ids, first.cursor]).toEqual([[], null]);
        expect(await codeOf(fields, head.cursor, 10)).toBe('bad_answer');
        expect(await codeOf(fields, search)).toBe('bad_answer');
        expect(await ask('fields')).toEqual({ ok: false, code: 'bad_answer' });
        expect(await ask('fields', search)).toEqual({ ok: false, code: 'bad_answer' });
      }
      for (const mask of ['spreadsheet', 'heads']) {
        s.fault = (req, real) =>
          maskOf(req.url) === mask ? faults.empty(status)(req, real) : real();
        expect(await ask('objects')).toEqual({ ok: false, code: 'bad_answer' });
      }
    });
  }
});
