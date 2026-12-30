// Both Google sources read as an attacker would (TIMPVGS09): by someone with a Google account and with
// links, tab names, cells and contact texts of their own choosing, and by a Google whose answers are
// wrong. The rows H1 to H13 are those of the step's report. What the runner itself holds is shown in
// harden.test.ts, and what an ordinary read must give in the tests beside this file.
//
// Two ways to ask. `quick` puts the connector's own `build` and `read` behind the real runner and the
// real source, with no gate and no database between them, so thousands of wrong answers can be tried.
// `startSource` of the kit sends everything through `callConnector` and the gate, where that matters.
import { readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { EgressRequest, EgressResponse } from '@erp/egress';
import { isValidTimeZone } from '@erp/scheduling';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectorInputError, connectorText } from '../../../src/connectors/index.ts';
import type { ConnectorDef } from '../../../src/connectors/registry.ts';
import {
  googleContacts as contactsConnector,
  isTab,
  type SheetCell,
  googleSheets as sheetsConnector,
} from '../../../src/connectors/types/google.ts';
import {
  currencyOf,
  headerText,
  readLink,
  type SheetRow,
  sheetCell,
  sheetFields,
} from '../../../src/intake/sources/google-sheets-cells.ts';
import {
  type CallOutcome,
  getIntakeSource,
  type IntakeSource,
  joinFields,
  type OpenSource,
  type Outcome,
  openSource,
  type Paged,
  type PageQuery,
  type ReadQuery,
  type ReadState,
  readPage,
  readSlice,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { googleError, json } from './fakes/google.ts';
import { googleContactsFake } from './fakes/google-contacts.ts';
import { googleSheetsFake, MASKS, SPREADSHEET_A, SPREADSHEET_B } from './fakes/google-sheets.ts';
import {
  badRequest,
  type Fault,
  faults,
  kitClock,
  prepareKit,
  type SourceFake,
  type StartedSource,
  startSource,
} from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** The connections of `quick`: their token is never sent, so it is not looked after either. */
const unsigned = vi.hoisted(() => new Set<string>());
vi.mock('../../../src/connectors/oauth/refresh.ts', async (original) => {
  const real = await original<typeof import('../../../src/connectors/oauth/refresh.ts')>();
  const refreshConnection: typeof real.refreshConnection = async (db, actor, id, options) =>
    unsigned.has(id)
      ? { ok: true, refreshed: false }
      : real.refreshConnection(db, actor, id, options);
  return { ...real, refreshConnection };
});

const sourceOf = (key: string): IntakeSource => {
  const found = getIntakeSource(key);
  if (found === undefined) throw new Error(`the source ${key} is not registered`);
  return found;
};
const sheets = sourceOf('google_sheets');
const contacts = sourceOf('google_contacts');

// Some of the answers here are as large as one may be.
vi.setConfig({ testTimeout: 60_000 });

const PEOPLE = 'contacts';
const GROUPS = 'contact_groups';
const ID = 'erpHardenSheet-000000001';
const OTHER = 'erpHardenSheet-000000002';
const KEY = `${ID}:1`;
const SHEET_PARAMS = { spreadsheets: [ID, OTHER] };
const OFFICIAL = `https://docs.google.com/spreadsheets/d/${ID}`;

// ---------- the started sources, one of each for the file ----------

let logged: string[] = [];
let started: { sheets: StartedSource; contacts: StartedSource };
/** The one started last: the gate is one for the process, so a test of the gate starts its own. */
let s: StartedSource | null = null;
beforeAll(prepareKit, 60_000);
beforeAll(async () => {
  started = {
    sheets: await startSource(sheets, googleSheetsFake),
    contacts: await startSource(contacts, googleContactsFake),
  };
  for (const { connectionId } of Object.values(started)) unsigned.add(connectionId);
  return async () => {
    await started.sheets.close();
    await started.contacts.close();
  };
}, 60_000);
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
});
afterEach(async () => {
  await s?.close();
  s = null;
  vi.restoreAllMocks();
});
const start = async (source: IntakeSource, fake: SourceFake): Promise<StartedSource> => {
  s = await startSource(source, fake);
  return s;
};

// ---------- the quick way ----------

/** JSON, or the text and status of an answer. */
type Reply = { text: string; status?: number };
type Answer = (url: URL) => object;
const isReply = (value: object): value is Reply => 'text' in value;
const raw = (text: string, status = 200): Reply => ({ text, status });

/** The codes the runner gives a source for a status (run.ts). */
const CODES: Record<number, SourceErrorCode> = {
  401: 'signed_out',
  403: 'not_allowed',
  404: 'not_found',
  429: 'rate_limited',
  503: 'unavailable',
};

/** A `ctx` that asks nobody: the connector's `build`, `answer`, the connector's `read`. */
function ctxOf(def: ConnectorDef, answer: Answer, sent: string[] = []): SourceContext {
  return {
    connector: def.key,
    now: new Date(0),
    async call(key, input): Promise<CallOutcome> {
      const operation = def.operations.find((one) => one.key === key);
      if (operation === undefined) return { ok: false, code: 'refused' };
      let request: EgressRequest;
      try {
        request = operation.build({ host: '', settings: {} }, input);
      } catch (error) {
        if (error instanceof ConnectorInputError) return { ok: false, code: 'refused' };
        throw error;
      }
      sent.push(request.url);
      const said = answer(new URL(request.url));
      const { text, status = 200 } = isReply(said) ? said : raw(JSON.stringify(said));
      if (text.length > SOURCE_LIMITS.answerBytes) return { ok: false, code: 'too_large' };
      if (status >= 400) return { ok: false, code: CODES[status] ?? 'refused', status };
      const value = operation.read({
        status,
        headers: {},
        body: new TextEncoder().encode(text),
      } as unknown as EgressResponse);
      return Object.hasOwn(value, 'error')
        ? { ok: false, code: value.error as SourceErrorCode, status }
        : { ok: true, value };
    },
  };
}

interface Quick {
  open: OpenSource;
  /** Every address asked for. */
  sent: string[];
  params: ReadQuery['params'];
}

/** The real source behind the real runner, answered by `answer`. */
async function quick(
  source: IntakeSource,
  answer: Answer,
  params: unknown = source === sheets ? SHEET_PARAMS : {},
): Promise<Quick> {
  const sent: string[] = [];
  const def = source === sheets ? sheetsConnector : contactsConnector;
  const ctx = ctxOf(def, answer, sent);
  const { db, actor, connectionId, features } =
    source === sheets ? started.sheets : started.contacts;
  const open = await openSource(db, actor, {
    connectionId,
    features,
    source: {
      ...source,
      account: () => source.account(ctx),
      objects: (_ctx, q) => source.objects(ctx, q),
      fields: (_ctx, q) => source.fields(ctx, q),
      read: (_ctx, q) => source.read(ctx, q),
    },
  });
  if (!open.ok) throw new Error(`openSource answers ${open.code}`);
  return { open: open.value, sent, params: params as ReadQuery['params'] };
}

const objectsOf = (q: Quick, cursor: string | null = null): Promise<Outcome<Paged<SourceObject>>> =>
  askSource(q.open, 'objects', { cursor, params: q.params });
const fieldsAt = (q: Quick, object: string, cursor: string | null = null) =>
  askSource(q.open, 'fields', { cursor, params: q.params, object } as PageQuery & {
    object: string;
  });

/** Every page of the fields as the saved list, or the code that ended it. */
async function allFields(q: Quick, object: string): Promise<SourceField[] | string> {
  const pages: Paged<SourceField>[] = [];
  let cursor: string | null = null;
  for (let n = 0; n < 60; n += 1) {
    const page: Awaited<ReturnType<typeof fieldsAt>> = await fieldsAt(q, object, cursor);
    if (!page.ok) return page.code;
    pages.push(page.value);
    cursor = page.value.cursor;
    if (cursor === null) return joinFields(pages).fields;
  }
  throw new Error('the list of fields does not end');
}
const savedFields = async (q: Quick, object: string): Promise<SourceField[]> => {
  const fields = await allFields(q, object);
  if (typeof fields === 'string') throw new Error(`the fields answer ${fields}`);
  return fields;
};

const pageAt = async (
  q: Quick,
  fields: SourceField[],
  over: Partial<ReadQuery> = {},
): Promise<Outcome<SourcePage>> => {
  const page = await readPage(q.open, {
    object: KEY,
    fields,
    params: q.params,
    since: null,
    cursor: null,
    size: 1_000,
    ...over,
  });
  return page.ok ? { ok: true, value: page.value.page } : page;
};
const goodPage = async (...args: Parameters<typeof pageAt>): Promise<SourcePage> => {
  const page = await pageAt(...args);
  if (!page.ok) throw new Error(`the page answers ${page.code}`);
  return page.value;
};
const codeOf = async (...args: Parameters<typeof pageAt>): Promise<string> => {
  const page = await pageAt(...args);
  return page.ok ? 'ok' : page.code;
};

const FIRST: ReadState = {
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size: 1_000,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
};

/** A whole read as a job makes it: slices until it ends, by a clock that does not wait. */
async function wholeRead(
  q: Quick,
  fields: SourceField[],
  over: { object?: string; size?: number; since?: ReadQuery['since'] } = {},
) {
  const { object = KEY, size = 1_000, since = null } = over;
  const clock = kitClock();
  const pages: SourcePage[] = [];
  let state: ReadState = { ...FIRST, size };
  for (let n = 0; n < 200; n += 1) {
    const end = await readSlice(
      q.open,
      { object, fields, params: q.params, since, state },
      { clock, onPage: async (page) => void pages.push(page) },
    );
    if (end.state !== 'again') {
      const code = end.state === 'done' ? 'done' : end.code;
      return { code, end, pages, ids: pages.flatMap((page) => page.ids) };
    }
    state = JSON.parse(JSON.stringify(end.read));
    clock.advance(end.afterSeconds * 1_000);
  }
  throw new Error('the read does not end');
}

// ---------- a made-up spreadsheet of a test's own ----------

type Value = string | number | JsonObject | null;
interface Tab {
  id: number;
  title: string;
  rows: Value[][];
  rowCount?: number;
  columnCount?: number;
}
type Book = { title?: string; zone?: string; tabs: Tab[] };

const cellJson = (value: Value | undefined): JsonObject => {
  if (value === undefined || value === null) return {};
  if (typeof value === 'object') return value;
  const effectiveValue: JsonObject =
    typeof value === 'number' ? { numberValue: value } : { stringValue: value };
  return { effectiveValue, formattedValue: String(value) };
};
const dated = (serial: number, type: string): JsonObject => ({
  effectiveValue: { numberValue: serial },
  effectiveFormat: { numberFormat: { type, pattern: '0' } },
});
const RANGE = /^'(.*)'!A(\d+):([A-Z]+)(\d+)$/s;
const rangesOf = (url: URL) =>
  url.searchParams.getAll('ranges').map((range) => {
    const [, title = '', from = '', , to = ''] = RANGE.exec(range) ?? [];
    return { title: title.replaceAll("''", "'"), from: Number(from), to: Number(to) };
  });
const maskOf = (url: URL): string | undefined =>
  Object.entries(MASKS).find(([, mask]) => mask === url.searchParams.get('fields'))?.[0];
const gridOf = (tab: Tab): JsonObject => ({
  rowCount: tab.rowCount ?? tab.rows.length,
  columnCount: tab.columnCount ?? Math.max(1, ...tab.rows.map((row) => row.length)),
});

/** What Google answers about these spreadsheets; the book may be changed between two calls. */
const answersOf =
  (books: Record<string, Book>): Answer =>
  (url) => {
    const book = books[url.pathname.split('/').at(-1) ?? ''];
    if (book === undefined) return raw('{}', 404);
    if (maskOf(url) === 'spreadsheet') {
      return {
        properties: { title: book.title ?? 'Book', timeZone: book.zone ?? 'Europe/Stockholm' },
        sheets: book.tabs.map((tab) => ({
          properties: { sheetId: tab.id, title: tab.title, gridProperties: gridOf(tab) },
        })),
      };
    }
    const blocks = new Map<Tab, JsonObject[]>();
    for (const { title, from, to } of rangesOf(url)) {
      const tab = book.tabs.find((one) => one.title === title);
      if (tab === undefined) return raw('{}', 400);
      const rowData = tab.rows
        .slice(from - 1, to)
        .map((row): JsonObject => (row.length === 0 ? {} : { values: row.map(cellJson) }));
      const list = blocks.get(tab) ?? [];
      list.push({ startRow: from - 1, rowData });
      blocks.set(tab, list);
    }
    return {
      sheets: [...blocks].map(([tab, data]) => ({
        properties: { sheetId: tab.id, gridProperties: gridOf(tab) },
        data,
      })),
    };
  };

const people = (n: number): Value[][] => [
  ['Name', 'Town'],
  ...Array.from({ length: n }, (_, i) => [`Person ${i + 2}`, 'Lund']),
];
const bookOf = (rows: Value[][], over: Partial<Tab> = {}): Book => ({
  tabs: [{ id: 1, title: 'People', rows, ...over }],
});
const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => String(from + i));
const quickBook = (book: Book) => quick(sheets, answersOf({ [ID]: book }));

// ---------- made-up contacts ----------

const CONNECTIONS = '/v1/people/me/connections';
const person = (id: string, more: JsonObject = {}, metadata: JsonObject = {}): JsonObject => ({
  resourceName: `people/c${id}`,
  metadata: {
    sources: [{ type: 'CONTACT', id, updateTime: '2025-02-02T02:02:02Z' }],
    ...metadata,
  },
  ...more,
});
/** Pages of people in turn, by a page token that is the number of the page. */
const inPages =
  (...pages: JsonObject[][]): Answer =>
  (url) => {
    if (url.pathname !== CONNECTIONS) return { contactGroups: [] };
    const n = Number(url.searchParams.get('pageToken') ?? 0);
    const more = n + 1 < pages.length;
    return {
      connections: pages[n] ?? [],
      ...(more ? { nextPageToken: String(n + 1) } : { nextSyncToken: 'sync' }),
    };
  };
const AT = '2025-01-01T00:00:00.000Z';

// ---------- small tools ----------

/** Milliseconds of one call: the shortest of some, since a pause of the machine is not slowness. */
const took = (run: () => unknown, runs = 5): number =>
  Math.min(
    ...Array.from({ length: runs }, () => {
      const from = performance.now();
      run();
      return performance.now() - from;
    }),
  );
/** Mulberry32, so that a failure can be made again. */
const randomFrom = (seed: number) => {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};
const codes = (notices: readonly SourceNotice[] | undefined) => (notices ?? []).map((n) => n.code);

// ---------- H1 ----------

describe('H1: links', () => {
  it.each([
    ['a port', `https://docs.google.com:443/spreadsheets/d/${ID}`],
    ['a user name and password', `https://a:b@docs.google.com/spreadsheets/d/${ID}`],
    ['a host that ends with a dot', `https://docs.google.com./spreadsheets/d/${ID}`],
    ['a backslash for a slash', `https://docs.google.com\\spreadsheets\\d\\${ID}`],
    ['no host', `https:///spreadsheets/d/${ID}`],
    ['another host behind two slashes', `//evil.example/spreadsheets/d/${ID}`],
    ['dots in the path', `https://docs.google.com/x/../spreadsheets/d/${ID}`],
    ['dots for the id', 'https://docs.google.com/spreadsheets/d/../../../../v1/people/me'],
    ['an encoded slash', `https://docs.google.com/spreadsheets%2Fd%2F${ID}`],
    ['an encoded slash in the id', `https://docs.google.com/spreadsheets/d/${ID}%2F..%2Fadmin`],
    ['a letter of another script in the host', `https://docs.gооgle.com/spreadsheets/d/${ID}`],
    [
      'letters of another script in the id',
      `https://docs.google.com/spreadsheets/d/${'а'.repeat(24)}`,
    ],
    ['full-width letters', `https://docs.google.com/spreadsheets/d/${'ａ'.repeat(24)}`],
    ['a zero-width space in the id', `https://docs.google.com/spreadsheets/d/${ID}\u200b`],
    ['a line break in the id', `https://docs.google.com/spreadsheets/d/${ID}\nx`],
    ['a parameter in the id', `https://docs.google.com/spreadsheets/d/${ID}&key=1`],
    ['a second link behind it', `${OFFICIAL} ${OFFICIAL}`],
    ['a secret for the id', '{{secret:oauthAccessToken}}'],
    ['100,000 characters', `https://docs.google.com/spreadsheets/d/${'a'.repeat(100_000)}`],
  ])('%s is no link', (_name, link) => {
    expect(readLink(link)).toBeNull();
  });

  it('whatever is changed in a link, an id of the known form comes out, or nothing', () => {
    const random = randomFrom(9_001);
    const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] as string;
    const signs = [...'/.@:%\\?#&= \n\0-_aZ0\u0430\u200b\ud800', '..', '%2f', '//', '{{', '}}', ID];
    let taken = 0;
    for (let n = 0; n < 20_000; n += 1) {
      let link = pick([
        OFFICIAL,
        `${OFFICIAL}/edit#gid=0`,
        ID,
        `docs.google.com/spreadsheets/u/0/d/${ID}`,
      ]);
      for (let i = 0; i < 1 + random() * 3; i += 1) {
        const at = Math.floor(random() * (link.length + 1));
        link = link.slice(0, at) + pick(signs) + link.slice(at + Math.floor(random() * 2));
      }
      const id = readLink(link);
      if (id === null) continue;
      taken += 1;
      expect(id).toMatch(/^[A-Za-z0-9_-]{20,128}$/);
      expect(link.trim(), JSON.stringify(link)).toMatch(
        /^(?:(?:https?:\/\/)?docs\.google\.com\/spreadsheets\/|[A-Za-z0-9_-]+$)/,
      );
    }
    expect(taken).toBeGreaterThan(200);
  });

  it('a list that is no list, or has more than 20 links, asks nothing', async () => {
    const lists: unknown[] = [
      {},
      { spreadsheets: null },
      { spreadsheets: ID },
      { spreadsheets: { 0: ID, length: 1 } },
      { spreadsheets: 7 },
      { spreadsheets: [] },
      { spreadsheets: [null, 7, {}, [ID], ['']] },
      { spreadsheets: Array.from({ length: 21 }, (_, i) => `${ID}${i}`) },
      { spreadsheets: Array.from({ length: 21 }, (_, i) => `no link ${i}`) },
      { spreadsheets: Array.from({ length: 100_000 }, (_, i) => `${ID}${i}`) },
    ];
    for (const params of lists) {
      const q = await quick(sheets, () => raw('{}', 500), params);
      expect(await objectsOf(q)).toEqual({ ok: false, code: 'refused' });
      // Nor can an object be read whose link is not among them.
      expect(await allFields(q, KEY)).toBe('not_found');
      expect(q.sent).toEqual([]);
    }
  });
});

// ---------- H2 ----------

describe('H2: tab names', () => {
  const NAMES = [
    "'",
    "''",
    "'!A1:Z9",
    "x'!A1:Z9&ranges='y",
    'A1',
    'A1:B2',
    'Q1!B2',
    'R1C1',
    '{{secret:oauthAccessToken}}',
    '%27%21A1',
    '../../x?y#z',
    '\u2028\u202eabc',
    '__proto__',
    '🎉'.repeat(1_000),
    'n'.repeat(1_000),
  ];

  it('stay one quoted name in one range, and the rows are those of that tab', async () => {
    const tabs = NAMES.map((title, id) => ({
      id,
      title,
      rows: [['Tab', 'Town'], ...Array.from({ length: 25 }, () => [`row of ${id}`, 'x'])],
    }));
    const q = await quick(sheets, answersOf({ [ID]: { tabs } }), { spreadsheets: [ID] });
    const keys: string[] = [];
    let cursor: string | null = null;
    do {
      const listed: Outcome<Paged<SourceObject>> = await objectsOf(q, cursor);
      if (!listed.ok) throw new Error(listed.code);
      keys.push(...listed.value.items.map((one) => one.key));
      cursor = listed.value.cursor;
    } while (cursor !== null);
    expect(keys).toEqual(tabs.map(({ id }) => `${ID}:${id}`));
    for (const { id } of tabs) {
      const object = `${ID}:${id}`;
      const read = await wholeRead(q, await savedFields(q, object), { object });
      expect([read.code, read.ids]).toEqual(['done', range(2, 26)]);
      const cells = new Set(read.pages.flatMap((page) => page.table.rows.map((row) => row[0])));
      expect([...cells]).toEqual([`row of ${id}`]);
    }
    for (const url of q.sent) {
      expect(badRequest(googleSheetsFake, { method: 'GET', url, body: '' })).toBeNull();
      expect(url).not.toContain('{');
      expect([...new Set(new URL(url).searchParams.keys())].sort()).toEqual(
        url.includes('ranges=') ? ['fields', 'prettyPrint', 'ranges'] : ['fields', 'prettyPrint'],
      );
    }
  });

  it('a line break, a broken character or 1,001 characters: said, and never asked for', async () => {
    const bad = ['a\nb', 'a\rb', 'a\u0000', 'a\u0085', 'a\ud800', '', 'n'.repeat(1_001)];
    const tabs = [...bad, 'Good'].map((title, id) => ({ id, title, rows: people(2) }));
    const q = await quickBook({ tabs });
    const listed = await objectsOf(q);
    if (!listed.ok) throw new Error(listed.code);
    expect(listed.value.items.map((one) => one.key)).toEqual([`${ID}:${bad.length}`]);
    expect(codes(listed.value.notices)).toEqual(bad.map(() => 'tab_name_not_read'));
    // Asked for all the same, by its key: the connector refuses the name.
    q.sent.length = 0;
    expect(await allFields(q, `${ID}:0`)).toBe('refused');
    expect(q.sent.map((url) => maskOf(new URL(url)))).toEqual(['spreadsheet']);
  });

  it('two alike but for case are two tabs, and one that Google mixes up is no rows of the other', async () => {
    const tabs = [
      { id: 1, title: 'People', rows: people(30) },
      {
        id: 2,
        title: 'PEOPLE',
        rows: [
          ['Name', 'Town'],
          ['Other', 'Kiruna'],
        ],
      },
    ];
    const apart = await quickBook({ tabs });
    const fields = await savedFields(apart, `${ID}:2`);
    const page = await goodPage(apart, fields, { object: `${ID}:2` });
    expect(page.table.rows).toEqual([['Other', 'Kiruna', '2']]);
    // A Google that finds the first tab for both names.
    const answers = answersOf({ [ID]: { tabs } });
    const mixed = await quick(sheets, (url) => {
      const ranges = url.searchParams.getAll('ranges');
      url.searchParams.delete('ranges');
      for (const one of ranges) url.searchParams.append('ranges', one.replace('PEOPLE', 'People'));
      return answers(url);
    });
    expect(await objectsOf(mixed)).toEqual({ ok: false, code: 'bad_answer' });
    expect(await codeOf(mixed, fields, { object: `${ID}:2` })).toBe('bad_answer');
    expect(await allFields(mixed, `${ID}:2`)).toBe('bad_answer');
  });

  it('two tabs with one id are bad_answer: the rows of one would stand under the name of both', async () => {
    const tabs = [
      { id: 1, title: 'People', rows: people(30) },
      { id: 1, title: 'Orders', rows: people(3) },
    ];
    const q = await quickBook({ tabs });
    expect(await objectsOf(q)).toEqual({ ok: false, code: 'bad_answer' });
    expect(await allFields(q, KEY)).toBe('bad_answer');
    expect(await codeOf(q, [])).toBe('bad_answer');
  });
});

// ---------- H3 ----------

describe('H3: cursors and marks', () => {
  /** A read of the first tab that has given its first page. */
  async function begun() {
    // A copy: the same titles, headers and rows under another id, and once more in a second tab.
    const tabs = [
      { id: 1, title: 'People', rows: people(60) },
      { id: 2, title: 'People 2', rows: people(60) },
    ];
    const q = await quick(sheets, answersOf({ [ID]: { tabs }, [OTHER]: { tabs } }));
    const fields = await savedFields(q, KEY);
    const { cursor } = await goodPage(q, fields, { size: 1_000 });
    if (cursor === null) throw new Error('no cursor');
    return { q, fields, cursor, place: JSON.parse(cursor) as JsonObject };
  }

  it('of one tab is not taken for another, nor for the same tab of a copy', async () => {
    const { q, fields, cursor } = await begun();
    expect(await codeOf(q, fields, { cursor })).toBe('ok');
    for (const object of [`${ID}:2`, `${OTHER}:1`, `${OTHER}:2`]) {
      expect(await codeOf(q, fields, { object, cursor })).toBe('cursor_expired');
    }
    // Other columns of the same tab: what was compared is no longer the same.
    const fewer = fields.filter((field) => field.key !== 'B');
    expect(await codeOf(q, fewer, { cursor })).toBe('cursor_expired');
  });

  it('changed by hand is expired, or reads rows of the same tab only', async () => {
    const { q, fields, cursor, place } = await begun();
    const all = new Set(range(2, 61));
    const values: Json[] = [0, -1, 1, 2, 20, 21, 22, 61, 62, 501, 1e7, 1e7 + 1, 1.5, 1e308];
    values.push(null, true, '', '2', [], {}, 'a'.repeat(32), '{{secret:oauthAccessToken}}', ID);
    let read = 0;
    for (const name of [...Object.keys(place), 's', 'a', 'o', 'x', '__proto__']) {
      for (const value of values) {
        const changed = JSON.stringify({ ...place, '@@': value }).replace('"@@"', `"${name}"`);
        const page = await pageAt(q, fields, { cursor: changed });
        if (page.ok) {
          read += 1;
          expect(page.value.ids.every((id) => all.has(id))).toBe(true);
          expect(new Set(page.value.ids).size).toBe(page.value.ids.length);
        } else expect(page.code, changed).toBe('cursor_expired');
      }
    }
    // A later `n` skips rows and an earlier `r` ends sooner: only who writes the state can do that.
    expect(read).toBeGreaterThan(0);
    expect(logged).toEqual([]);
    for (const url of q.sent) {
      expect(badRequest(googleSheetsFake, { method: 'GET', url, body: '' })).toBeNull();
    }
    expect(cursor).not.toMatch(/People|Name|Town|Lund/);
  });

  it('valid JSON of another source or of no source is expired, without a request', async () => {
    const { q, fields, cursor } = await begun();
    const ofContacts = '{"v":1,"p":"token","s":200}';
    const c = await quick(contacts, inPages([person('a')]));
    const people = await savedFields(c, PEOPLE);
    const strange = ['{}', '[]', '1', '"x"', 'null', '{"__proto__":{"v":1}}', '['.repeat(60_000)];
    const search = '{"v":1,"a":2,"k":1,"o":null}';
    q.sent.length = 0;
    c.sent.length = 0;
    for (const one of [...strange, ofContacts]) {
      expect(await codeOf(q, fields, { cursor: one })).toBe('cursor_expired');
      expect(await fieldsAt(q, KEY, one)).toEqual({ ok: false, code: 'cursor_expired' });
      expect(await objectsOf(q, one)).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(await objectsOf(q, search)).toEqual({ ok: false, code: 'cursor_expired' });
    for (const one of [...strange, cursor, search]) {
      for (const object of [PEOPLE, GROUPS]) {
        expect(await codeOf(c, people, { object, cursor: one })).toBe('cursor_expired');
      }
      const since = { at: AT, mark: one };
      expect(await codeOf(c, people, { object: PEOPLE, since })).toBe('cursor_expired');
    }
    expect([q.sent, c.sent]).toEqual([[], []]);
    expect(logged).toEqual([]);
  });

  it('of contacts hold Google’s token and a size, whatever the texts of the people are', async () => {
    const secretText = 'Hemlig Text 4711';
    const all = { names: [{ displayName: secretText }], biographies: [{ value: secretText }] };
    const q = await quick(contacts, inPages([person('a', all)], [person('b', all)]));
    const read = await wholeRead(q, await savedFields(q, PEOPLE), { object: PEOPLE, size: 200 });
    expect(read.pages.map((page) => page.cursor)).toEqual(['{"v":1,"p":"1","s":200}', null]);
    expect(read.pages.at(-1)?.mark).toBe('1.200.sync');
  });
});

// ---------- H4 ----------

/** What is written in the place of a member, as JSON text; `undefined`: the member goes. */
const WRONG: readonly (string | undefined)[] = [
  undefined,
  'null',
  '7',
  '-0',
  '-1',
  '1.5',
  '1e308',
  'true',
  '""',
  '"x"',
  '"\\u0000\\ud800"',
  '[]',
  '[null]',
  '{}',
  '{"__proto__":{"x":1}}',
  `${'['.repeat(40)}${']'.repeat(40)}`,
  `${'['.repeat(5_000)}${']'.repeat(5_000)}`,
];

type Path = (string | number)[];
/** Every member of an answer, at any depth. */
function membersOf(value: Json, at: Path = []): Path[] {
  if (value === null || typeof value !== 'object') return [];
  const keys: Path = Array.isArray(value) ? value.map((_, i) => i) : Object.keys(value);
  return keys.flatMap((key) => {
    const path = [...at, key];
    return [path, ...membersOf((value as Record<string, Json>)[key] as Json, path)];
  });
}
/** The answer with `wrong` at `path`. */
function withWrong(answer: Json, path: Path, wrong: string | undefined): Reply {
  const copy = structuredClone(answer) as JsonObject;
  let at = copy as Record<string | number, Json>;
  for (const key of path.slice(0, -1)) at = at[key] as typeof at;
  const last = path.at(-1) as string | number;
  if (wrong === undefined) delete at[last];
  else at[last] = '@@wrong@@';
  return raw(JSON.stringify(copy).replace('"@@wrong@@"', () => wrong ?? ''));
}

const ALLOWED = new Set(['done', 'bad_answer', 'cursor_expired', 'not_found', 'refused']);

describe('H4: answers of the wrong kind', () => {
  /** What holds for every page, whatever was answered. */
  function soundPages(pages: readonly SourcePage[], why: string): void {
    for (const page of pages) {
      const cells = page.table.rows.flat();
      expect(
        cells.every((cell) => cell === null || typeof cell === 'string'),
        why,
      ).toBe(true);
      expect(new Set(page.ids).size, why).toBe(page.ids.length);
      const gone = new Set(page.deleted ?? []);
      expect(
        page.ids.filter((id) => gone.has(id)),
        why,
      ).toEqual([]);
    }
  }

  it('sheets: every member of every answer is read right, or is a code, and nothing throws', async () => {
    const rows: Value[][] = [
      ['Name', 'Since', 'Paid'],
      ...Array.from({ length: 30 }, (_, i): Value[] => [`P${i}`, 'x', i]),
    ];
    rows[1] = ['First', dated(46_083, 'DATE'), { ...dated(5, 'CURRENCY'), formattedValue: '5 €' }];
    rows[2] = ['Second', { effectiveValue: { errorValue: { type: 'N_A' } } }, 0];
    rows[3] = ['Third', { effectiveValue: { boolValue: true } }, 3];
    const answers = answersOf({ [ID]: bookOf(rows) });
    const plain = await quick(sheets, answers, { spreadsheets: [ID] });
    const fields = await savedFields(plain, KEY);
    const good = await wholeRead(plain, fields);
    expect([good.code, good.ids]).toEqual(['done', range(2, 31)]);

    /** Those that say where rows are: a wrong one must not lose any without a word. */
    const PLACES =
      /^sheets\.\d+(\.properties(\.(sheetId|gridProperties(\.rowCount)?))?|\.data(\.\d+(\.start(Row|Column))?)?)?$|^sheets$/;
    let [tried, refused] = [0, 0];
    // Each kind of answer, as the first and as a later page gets it.
    const kinds = new Map<string, URL>();
    for (const url of plain.sent.map((one) => new URL(one))) {
      kinds.set(`${maskOf(url)} ${url.searchParams.getAll('ranges').length}`, url);
    }
    expect([...kinds.keys()].sort()).toEqual(['cells 1', 'cells 3', 'spreadsheet 0']);
    const heads = new URL(plain.sent[0] as string);
    heads.searchParams.set('fields', MASKS.heads);
    heads.searchParams.append('ranges', "'People'!A1:C20");
    kinds.set('heads 1', heads);
    let wrongFor = { kind: '', reply: raw('') };
    const q = await quick(
      sheets,
      (url) => {
        const kind = `${maskOf(url)} ${url.searchParams.getAll('ranges').length}`;
        return kind === wrongFor.kind ? wrongFor.reply : answers(url);
      },
      { spreadsheets: [ID] },
    );
    for (const [kind, sample] of kinds) {
      const answer = answers(sample) as Json;
      for (const path of membersOf(answer)) {
        // The rows after the first three are all alike.
        if (path.some((key) => typeof key === 'number' && key > 3)) continue;
        for (const wrong of WRONG) {
          const why = `${kind}: ${path.join('.')} = ${String(wrong).slice(0, 30)}`;
          const reply = withWrong(answer, path, wrong);
          wrongFor = { kind, reply };
          tried += 1;
          const listed = await objectsOf(q);
          if (!listed.ok) expect(ALLOWED.has(listed.code), `${why}: ${listed.code}`).toBe(true);
          else {
            // Nothing that was left out of the list is left out without a word.
            const { items, notices = [] } = listed.value;
            expect(items.length + notices.length, why).toBeGreaterThan(0);
          }
          const found = await allFields(q, KEY);
          if (typeof found === 'string') expect(ALLOWED.has(found), `${why}: ${found}`).toBe(true);
          const read = await wholeRead(q, fields);
          expect(ALLOWED.has(read.code), `${why}: ${read.code}`).toBe(true);
          soundPages(read.pages, why);
          if (read.code !== 'done') refused += 1;
          else if (PLACES.test(path.join('.'))) {
            expect(new Set([...good.ids, ...read.ids]).size, why).toBe(read.ids.length);
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(1_500);
    expect(refused).toBeGreaterThan(500);
    // The source itself never threw: the runner writes a line for each time it does.
    expect(logged).toEqual([]);
  }, 240_000);

  it('sheets: a number of rows that is missing or below those asked for never ends a read', async () => {
    const answers = answersOf({ [ID]: bookOf(people(60)) });
    const grid = (rowCount: Json | undefined) =>
      quick(sheets, (url) => {
        const answer = answers(url) as { sheets: { properties: JsonObject }[] };
        if (maskOf(url) !== 'cells') return answer;
        const properties = answer.sheets[0]?.properties as JsonObject;
        if (rowCount === undefined) delete properties.gridProperties;
        else properties.gridProperties = { rowCount };
        return answer;
      });
    const fields = await savedFields(await grid(61), KEY);
    expect((await wholeRead(await grid(61), fields)).ids).toEqual(range(2, 61));
    for (const rows of [undefined, 0, 19]) {
      expect(await codeOf(await grid(rows), fields)).toBe('bad_answer');
      expect(await allFields(await grid(rows), KEY)).toBe('bad_answer');
    }
  });

  it('sheets: a spreadsheet without a tab is bad_answer, not a link that gives nothing', async () => {
    for (const answer of [{}, { sheets: [] }, { properties: { title: 'Book' } }]) {
      const q = await quick(sheets, () => answer);
      expect(await objectsOf(q)).toEqual({ ok: false, code: 'bad_answer' });
    }
  });

  const FULL = person(
    'ab',
    {
      names: [{ metadata: { primary: true }, displayName: 'A B', givenName: 'A' }],
      nicknames: [{ value: 'n' }],
      emailAddresses: [{ metadata: { sourcePrimary: true }, type: 'work', value: 'a@b.se' }],
      phoneNumbers: [{ value: '070', canonicalForm: '+4670' }],
      organizations: [{ name: 'Firm', title: 'Chef', current: true }],
      addresses: [{ formattedValue: 'Gatan 1', city: 'Lund' }],
      birthdays: [{ date: { year: 1980, month: 5, day: 17 }, text: 'x' }],
      biographies: [{ value: 'note' }],
      urls: [{ value: 'https://a.se' }],
      events: [{ type: 'e', date: { month: 6, day: 12 } }],
      relations: [{ person: 'C', type: 'spouse' }],
      userDefined: [{ key: 'k', value: 'v' }],
      memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/a' } }],
    },
    { deleted: false },
  );
  const GROUP = {
    resourceName: 'contactGroups/a',
    metadata: { updateTime: '2025-02-02T02:02:02Z' },
    groupType: 'USER_CONTACT_GROUP',
    name: 'Kunder',
    memberCount: 1,
  };

  it('contacts: every member of every answer too', async () => {
    const good: Record<string, Json> = {
      [CONNECTIONS]: { connections: [FULL, person('cd')], nextSyncToken: 'sync', totalItems: 2 },
      '/v1/contactGroups': { contactGroups: [GROUP] },
      '/v1/people/me': { resourceName: 'people/1', names: [{ displayName: 'Me' }] },
    };
    const answers: Answer = (url) => good[url.pathname] as object;
    const plain = await quick(contacts, answers);
    const fields = await savedFields(plain, PEOPLE);
    const groupFields = await savedFields(plain, GROUPS);
    let [tried, refused] = [0, 0];
    let wrongFor = { path: '', reply: raw('') };
    const q = await quick(contacts, (url) =>
      url.pathname === wrongFor.path ? wrongFor.reply : answers(url),
    );
    for (const [path, answer] of Object.entries(good)) {
      for (const member of membersOf(answer)) {
        for (const wrong of WRONG) {
          const why = `${path}: ${member.join('.')} = ${String(wrong).slice(0, 30)}`;
          const reply = withWrong(answer, member, wrong);
          wrongFor = { path, reply };
          tried += 1;
          for (const [object, saved] of [
            [PEOPLE, fields],
            [GROUPS, groupFields],
          ] as const) {
            const read = await wholeRead(q, saved, { object, size: 200 });
            expect(ALLOWED.has(read.code), `${why}: ${read.code}`).toBe(true);
            soundPages(read.pages, why);
            if (read.code !== 'done') refused += 1;
          }
          for (const answered of [
            await askSource(q.open, 'account', {}),
            await objectsOf(q),
            await fieldsAt(q, PEOPLE),
          ]) {
            if (!answered.ok) expect(answered.code, why).toBe('bad_answer');
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(1_500);
    expect(refused).toBeGreaterThan(300);
    expect(logged).toEqual([]);
  }, 240_000);

  it('contacts: a `deleted` that is no yes or no is bad_answer, not a person without anything', async () => {
    const fields = await savedFields(await quick(contacts, inPages([])), PEOPLE);
    for (const deleted of ['true', 1, {}, []] as Json[]) {
      const q = await quick(contacts, inPages([person('a', {}, { deleted })]));
      expect(await codeOf(q, fields, { object: PEOPLE })).toBe('bad_answer');
    }
    const there = await quick(contacts, inPages([person('a', {}, { deleted: null })]));
    expect((await goodPage(there, fields, { object: PEOPLE })).ids).toEqual(['a']);
  });

  it('contacts: a name of a group that is no text is bad_answer, not a label left out', async () => {
    const fields = await savedFields(await quick(contacts, inPages([])), PEOPLE);
    const member = (name: Json) => ({
      memberships: [{ contactGroupMembership: { contactGroupResourceName: name } }],
    });
    for (const name of [7, true, {}, ['contactGroups/a']] as Json[]) {
      const q = await quick(contacts, inPages([person('a', member(name))]));
      expect(await codeOf(q, fields, { object: PEOPLE })).toBe('bad_answer');
      const groups = await quick(contacts, () => ({ contactGroups: [{ ...GROUP, name }] }));
      expect(await allFields(groups, PEOPLE)).toBe('bad_answer');
    }
  });

  it.each([204, 304])(
    'an empty %i in the middle of any list is bad_answer, never its end',
    async (status) => {
      const tabs = Array.from({ length: 25 }, (_, id) => ({
        id,
        title: `T${id}`,
        rows: people(60),
      }));
      const answers = answersOf({ [ID]: { tabs } });
      let empty = false;
      const q = await quick(sheets, (url) => (empty ? raw('', status) : answers(url)));
      const fields = await savedFields(q, KEY);
      const listed = await objectsOf(q);
      const { cursor } = await goodPage(q, fields);
      empty = true;
      expect(listed.ok && listed.value.cursor).toEqual(expect.any(String));
      expect(await objectsOf(q, listed.ok ? listed.value.cursor : null)).toEqual({
        ok: false,
        code: 'bad_answer',
      });
      expect(await fieldsAt(q, KEY, '{"v":1,"a":2,"k":1,"o":null}')).toEqual({
        ok: false,
        code: 'bad_answer',
      });
      expect(await codeOf(q, fields, { cursor })).toBe('bad_answer');

      const c = await quick(contacts, () => raw('', status));
      for (const object of [PEOPLE, GROUPS]) {
        const saved: SourceField[] = [];
        const place = '{"v":1,"p":"p","s":200}';
        expect(await codeOf(c, saved, { object, cursor: place })).toBe('bad_answer');
        const since = { at: AT, mark: '1.200.t' };
        expect(await codeOf(c, saved, { object, cursor: place, since })).toBe('bad_answer');
      }
    },
  );

  it('a million empty rows, cells, tabs or people in 4 MiB are a code or no rows, soon', async () => {
    const many = Array.from({ length: 1_398_000 }, () => '{}').join(',');
    const grid = '"properties":{"sheetId":1,"gridProperties":{"rowCount":60,"columnCount":2}}';
    const answers = answersOf({ [ID]: bookOf(people(59)) });
    const fields = await savedFields(await quick(sheets, answers), KEY);
    const asSheet = async (mask: string, text: string) => {
      const q = await quick(sheets, (url) => (maskOf(url) === mask ? raw(text) : answers(url)), {
        spreadsheets: [ID],
      });
      const from = performance.now();
      const got = [
        (await objectsOf(q)).ok,
        await codeOf(q, fields),
        typeof (await allFields(q, KEY)) === 'string',
      ];
      return { got, ms: performance.now() - from };
    };
    const shapes = {
      rows: await asSheet('cells', `{"sheets":[{${grid},"data":[{"rowData":[${many}]}]}]}`),
      cells: await asSheet(
        'cells',
        `{"sheets":[{${grid},"data":[{"rowData":[{"values":[${many}]}]}]}]}`,
      ),
      blocks: await asSheet('cells', `{"sheets":[{${grid},"data":[${many}]}]}`),
      heads: await asSheet('heads', `{"sheets":[{${grid},"data":[{"rowData":[${many}]}]}]}`),
      tabs: await asSheet('spreadsheet', `{"sheets":[${many}]}`),
    };
    expect(Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k, v.got]))).toEqual({
      rows: [true, 'bad_answer', true],
      cells: [true, 'not_found', true],
      blocks: [true, 'bad_answer', true],
      heads: [true, 'ok', false],
      tabs: [false, 'bad_answer', true],
    });
    const saved = await savedFields(await quick(contacts, inPages([])), PEOPLE);
    const flood = await quick(contacts, () => raw(`{"connections":[${many}]}`));
    const from = performance.now();
    expect(await codeOf(flood, saved, { object: PEOPLE })).toBe('bad_answer');
    const inOne = JSON.stringify(person('a')).slice(0, -1);
    for (const list of ['memberships', 'emailAddresses', 'userDefined']) {
      const q = await quick(contacts, () => raw(`{"connections":[${inOne},"${list}":[${many}]}]}`));
      expect((await goodPage(q, saved, { object: PEOPLE })).ids).toEqual(['a']);
    }
    // Three questions of a sheet, four pages of people: far from quadratic, on a busy machine too.
    for (const { ms } of Object.values(shapes)) expect(ms).toBeLessThan(20_000);
    expect(performance.now() - from).toBeLessThan(30_000);
  }, 120_000);

  it('a million empty rows through the gate and its cleaning are a code too', async () => {
    const many = Array.from({ length: 1_390_000 }, () => '{}').join(',');
    const on = await start(sheets, googleSheetsFake);
    const { key } = googleSheetsFake.objects[0] as { key: string };
    const fields = await on.fields(key);
    on.fault = (req, real) =>
      req.url.includes('ranges')
        ? { status: 200, body: `{"sheets":[{"data":[{"rowData":[${many}]}]}]}` }
        : real();
    const from = performance.now();
    expect(await on.page(await on.open(), { object: key, fields })).toEqual({
      ok: false,
      code: 'bad_answer',
    });
    expect(performance.now() - from).toBeLessThan(20_000);
  });
});

// ---------- H5 ----------

describe('H5: a sheet that does not stay', () => {
  it('one that changes at every page ends as cursor_expired', async () => {
    const book = bookOf(people(200));
    const answers = answersOf({ [ID]: book });
    let n = 0;
    const q = await quick(sheets, (url) => {
      if (maskOf(url) === 'cells') book.tabs[0]?.rows.splice(1, 0, [`New ${n++}`, 'Lund']);
      return answers(url);
    });
    const read = await wholeRead(q, await savedFields(q, KEY));
    expect(read.code).toBe('cursor_expired');
    expect(read.pages).toHaveLength(1);
  });

  it('10,000,000 rows without content are read to the end, or end after the pages without rows', async () => {
    const book = bookOf([...people(1)], { rowCount: 10_000_000 });
    const q = await quickBook(book);
    const fields = await savedFields(q, KEY);
    // Since a blank stretch is asked for in longer pieces (H14), such a tab has an end.
    const read = await wholeRead(q, fields);
    expect([read.code, read.ids]).toEqual(['done', ['2']]);
    expect(read.pages.length).toBeLessThan(170);
    // A size of one row makes the pieces short: more pages without rows than a read may have.
    const slow = await wholeRead(q, fields, { size: 1 });
    expect([slow.code, slow.ids]).toEqual(['bad_answer', ['2']]);
    expect(slow.pages.length).toBeGreaterThan(6_000);
    expect(slow.pages.length).toBeLessThanOrEqual(6_022);
  });

  it('a number of rows that grows for ever ends at the rows of the first page', async () => {
    const book = bookOf(people(300), { rowCount: 301 });
    const answers = answersOf({ [ID]: book });
    const q = await quick(sheets, (url) => {
      const [tab] = book.tabs;
      if (tab !== undefined) tab.rowCount = (tab.rowCount ?? 0) + 1_000;
      return answers(url);
    });
    const fields = await savedFields(q, KEY);
    const read = await wholeRead(q, fields, { size: 100 });
    expect(read.code).toBe('done');
    expect(read.ids).toEqual(range(2, 301));
    expect(codes(read.pages.at(-1)?.notices)).toEqual(['rows_added']);
  });

  it('429 in the middle of the objects or fields: the same cursor works later', async () => {
    const on = await start(sheets, googleSheetsFake);
    const { key } = googleSheetsFake.objects[0] as { key: string };
    const { params } = googleSheetsFake;
    const first = await askSource(await on.open(), 'objects', { cursor: null, params });
    const objects = first.ok ? first.value.cursor : null;
    const q = (cursor: string | null) => ({ cursor, params, object: key });
    // Too large at 220 rows, so that the list of fields has a cursor.
    on.fault = async (req, real) => {
      const reply = await real();
      const big = req.url.includes('Z220');
      return big && !('hang' in reply)
        ? { ...reply, body: `${reply.body}${' '.repeat(SOURCE_LIMITS.answerBytes)}` }
        : reply;
    };
    const step = await askSource(await on.open(), 'fields', q(null));
    const fields = step.ok ? step.value.cursor : null;
    expect([objects, fields]).toEqual([expect.any(String), expect.any(String)]);
    on.fault = faults.status(429);
    const limited = { ok: false, code: 'rate_limited' };
    expect(await askSource(await on.open(), 'objects', q(objects))).toEqual(limited);
    expect(await askSource(await on.open(), 'fields', q(fields))).toEqual(limited);
    on.fault = null;
    const listed = await askSource(await on.open(), 'objects', q(objects));
    expect(listed.ok && listed.value.items.map((o) => o.key)).toEqual([`${SPREADSHEET_B}:99`]);
    const found = await askSource(await on.open(), 'fields', q(fields));
    expect(found.ok && found.value.items.length).toBeGreaterThan(10);
  });

  it('a header that moves up among the rows a search has passed is cursor_expired, not another row', async () => {
    // Six wide rows, of which Google gives only five at once: the search needs two pages.
    const rows: Value[][] = [[], [], [], [], [], ['Name', 'Town'], ['Person 7', 'Lund']];
    const book = bookOf([...rows, ...people(20).slice(1)]);
    const answers = answersOf({ [ID]: book });
    const q = await quick(sheets, (url) => {
      const last = rangesOf(url).at(-1);
      return last !== undefined && last.to - last.from >= 5
        ? raw(' '.repeat(4_194_305))
        : answers(url);
    });
    const names = async (change: () => void): Promise<string> => {
      let cursor: string | null = null;
      for (let n = 0; n < 10; n += 1) {
        const page: Awaited<ReturnType<typeof fieldsAt>> = await fieldsAt(q, KEY, cursor);
        if (!page.ok) return page.code;
        if (page.value.cursor === null) return page.value.items.map((f) => f.label).join();
        cursor = page.value.cursor;
        if (JSON.parse(cursor).a > 1) change();
      }
      return 'no end';
    };
    expect(await names(() => {})).toBe('Name,Town,row_number');
    // Rows that are only added cannot bring the header up.
    expect(await names(() => book.tabs[0]?.rows.push(['Late', 'Lund']))).toBe(
      'Name,Town,row_number',
    );
    const before = book.tabs[0]?.rows.length;
    // Before the repair the first person was read as the header: `Person 7,Lund`.
    expect(await names(() => book.tabs[0]?.rows.splice(0, 1))).toBe('cursor_expired');
    expect(book.tabs[0]?.rows.length).toBe((before ?? 0) - 1);
  });
});

// ---------- H6 ----------

describe('H6: slow patterns', () => {
  const N = 100_000;
  /** Texts that make a careless expression go back and forth. */
  const LONG = [
    ...[
      'a',
      ' ',
      '0',
      '"',
      '[$',
      '[$-',
      '[$kr-',
      '-',
      '.',
      '|',
      '\n',
      '\\',
      '@',
      'a@a.',
      'A',
      'kr',
    ],
    ...[
      '€',
      'https://',
      '\ud800',
      '\u0000',
      "'",
      '{{',
      '%',
      '/',
      '+',
      '1.',
      'GMT+',
      'u/1/',
      '\u00a0',
    ],
  ].flatMap((part) => {
    const long = part.repeat(Math.ceil(N / part.length));
    return [long, `${long}x`, `x${long}`, `docs.google.com/spreadsheets/u/${long}`, `[$${long}`];
  });

  it('no expression of the two sources or of the connector takes 50 ms on 100,000 characters', async () => {
    const slow: string[] = [];
    const check = (name: string, text: string, run: () => unknown) => {
      const ms = took(run);
      if (ms >= 50) slow.push(`${name} ${JSON.stringify(text.slice(0, 40))} ${ms} ms`);
    };
    for (const text of LONG) {
      const cell: SheetCell = { v: 5, f: text, t: 'CURRENCY', p: text };
      check('readLink', text, () => readLink(text));
      check('isTab', text, () => isTab(text));
      check('currencyOf', text, () => currencyOf(text, text));
      check('headerText', text, () => headerText({ v: text }));
      check('money', text, () => sheetCell(cell, text));
      check('shown form', text, () => sheetCell({ v: 5, f: text }, text));
      check('zone', text, () => sheetCell({ v: 46_083.5, t: 'DATE_TIME' }, text));
      check('types', text, () => sheetFields([{ v: 'H', f: text }], [[{ v: text }]]));
      for (const { build } of contactsConnector.operations.slice(0, 1)) {
        check('token', text, () => {
          try {
            build({ host: '', settings: {} }, { size: 1, page_token: text });
          } catch {
            // Refused, as it must be.
          }
        });
      }
    }
    expect(slow).toEqual([]);
    // Those that only a page reaches: the mark, the key, a resource name, a time, the lists as JSON.
    const q = await quick(sheets, () => ({}));
    for (const text of LONG.slice(0, 40)) {
      const more = { urls: [{ type: text, value: text }], names: [{ displayName: text }] };
      const gone = { resourceName: text, metadata: { deleted: true } };
      const source = { type: 'CONTACT', id: 'a', updateTime: text };
      const row = { ...more, metadata: { sources: [source] } };
      const ctx = ctxOf(contactsConnector, () => ({ connections: [row, gone] }));
      const since = { at: AT, mark: `1.200.${text}` };
      const fields = [] as SourceField[];
      const from = performance.now();
      await contacts.read(ctx, {
        object: PEOPLE,
        fields,
        params: {},
        since: null,
        cursor: null,
        size: 1,
      });
      await contacts.read(ctx, {
        object: PEOPLE,
        fields,
        params: {},
        since,
        cursor: null,
        size: 1,
      });
      expect(await allFields(q, `${ID}:${text}`)).toBe('not_found');
      // Building and parsing half a million characters is in this, so it has a wider limit.
      expect(performance.now() - from, JSON.stringify(text.slice(0, 20))).toBeLessThan(1_000);
    }
  });

  it('no currency is looked for in over 1,000 characters, and that is said', async () => {
    const long = (n: number) => `${'0'.repeat(n - 4)} EUR`;
    expect(currencyOf(long(1_000), long(1_000))).toBe('EUR');
    expect(currencyOf(long(1_001), 'EUR')).toBeNull();
    expect(currencyOf('EUR', long(1_001))).toBeNull();
    const cell: SheetCell = { v: 5, t: 'CURRENCY', p: long(1_001) };
    expect(sheetCell(cell, 'UTC')).toEqual({
      text: '5',
      currency: null,
      notice: 'currency_not_read',
    });
    // What a person gets of it: the number, no currency, and a notice that counts such cells.
    const paid = (pattern: string, formattedValue: string): JsonObject => ({
      effectiveValue: { numberValue: 5 },
      formattedValue,
      effectiveFormat: { numberFormat: { type: 'CURRENCY', pattern } },
    });
    const q = await quickBook(
      bookOf([
        ['Name', 'Paid'],
        ['short', paid('0 "EUR"', '5 EUR')],
        ['long pattern', paid(long(1_001), '5 EUR')],
        ['long shown form', paid('0 "EUR"', long(1_001))],
      ]),
    );
    const page = await goodPage(q, await savedFields(q, KEY));
    expect(page.table.rows.map((row) => row.slice(1, 3))).toEqual([
      ['5', 'EUR'],
      ['5', null],
      ['5', null],
    ]);
    expect(page.notices).toEqual([{ code: 'currency_not_read', column: 'Paid', count: 2 }]);
  });

  it('the leading zeros of a number are kept, however long its shown form is', () => {
    for (const n of [1_000, 1_001, 100_000]) {
      const shown = `${'0'.repeat(n - 1)}5`;
      expect(sheetCell({ v: 5, f: shown }, 'UTC').text === shown, `${n}`).toBe(true);
    }
  });

  it('1,000 rows of 500 columns take a time that grows with the cells, not with their square', () => {
    const cell: SheetCell = { v: 46_083.5, t: 'DATE_TIME', f: '2026-03-02', p: 'yyyy' };
    const head: SheetRow = Array.from({ length: 500 }, (_, i) => ({ v: `h${i}` }));
    const rows = (n: number): SheetRow[] =>
      Array.from({ length: n }, () => Array.from({ length: 500 }, () => cell));
    const [some, all] = [rows(100), rows(1_000)];
    const [few, many] = [
      took(() => sheetFields(head, some), 2),
      took(() => sheetFields(head, all), 2),
    ];
    // Ten times the rows: linear is 10, quadratic 100.
    expect(many).toBeLessThan(Math.max(few, 5) * 40);
    const cells = some.flat().slice(0, 20_000);
    const zones = ['Europe/Stockholm', 'GMT-07:00', 'Mars/Olympus', 'x'.repeat(100_000)];
    for (const zone of zones) {
      // The most cells of one page, each a date and time.
      const ms = took(() => cells.map((one) => sheetCell(one, zone)), 2);
      expect(ms, zone.slice(0, 20)).toBeLessThan(3_000);
    }
  });
});

// ---------- H7 ----------

describe('H7: row numbers and ids', () => {
  it('sheets: every row number once and in order, at any size, with blank rows between', async () => {
    const rows = people(120);
    for (const at of [3, 4, 19, 20, 21, 50, 99, 100, 119]) rows[at] = [];
    const q = await quickBook(bookOf(rows, { rowCount: 200 }));
    const fields = await savedFields(q, KEY);
    const want = range(2, 121).filter((id) => (rows[Number(id) - 1]?.length ?? 0) > 0);
    for (const size of [1_000, 333, 50, 7, 1]) {
      expect((await wholeRead(q, fields, { size })).ids, `size ${size}`).toEqual(want);
    }
  });

  it('contacts: an id twice on one page is one row, the later one, and the other is counted', async () => {
    const named = (id: string, displayName: string) => person(id, { names: [{ displayName }] });
    const q = await quick(
      contacts,
      inPages([
        named('a', 'first'),
        named('b', 'b'),
        named('a\u0000', 'second'),
        named('a', 'third'),
        person('b', {}, { deleted: true }),
      ]),
    );
    const fields = await savedFields(q, PEOPLE);
    const page = await goodPage(q, fields, { object: PEOPLE });
    const at = fields.findIndex((field) => field.key === 'displayName');
    expect(page.ids).toEqual(['b', 'a']);
    expect(page.table.rows.map((row) => row[at])).toEqual(['b', 'third']);
    expect(page.changedAt).toHaveLength(2);
    expect(page.notices).toEqual([{ code: 'row_repeated', count: 2 }]);
    // Who is gone and there on one page is there.
    expect(page.deleted).toBeUndefined();
    const group = { resourceName: 'contactGroups/a', name: 'x' };
    const g = await quick(contacts, () => ({ contactGroups: [group, { ...group, name: 'y' }] }));
    const groups = await goodPage(g, await savedFields(g, GROUPS), { object: GROUPS });
    expect(groups.table.rows.map((row) => row.slice(0, 2))).toEqual([['contactGroups/a', 'y']]);
    expect(groups.notices).toEqual([{ code: 'row_repeated', count: 1 }]);
  });

  it('contacts: the id of a deleted person by its resource name: small, huge and none', async () => {
    const gone = (resourceName: Json) => ({ resourceName, metadata: { deleted: true } });
    const cases: [Json, string | null][] = [
      ['people/c0', '0'],
      ['people/c10', 'a'],
      ['people/c9007199254740993', '20000000000001'],
      ['people/c18446744073709551615', 'ffffffffffffffff'],
      [`people/c${'9'.repeat(40)}`, BigInt('9'.repeat(40)).toString(16)],
      [`people/c${'9'.repeat(41)}`, null],
      ['people/c', null],
      ['people/c-1', null],
      ['people/c1e3', null],
      ['people/c0x10', null],
      ['people/c１', null],
      ['people/c1\n', null],
      ['PEOPLE/c1', null],
      [7, null],
    ];
    for (const [name, id] of cases) {
      const q = await quick(contacts, inPages([gone(name)]));
      const page = await goodPage(q, [], { object: PEOPLE });
      expect(page.ids).toEqual([]);
      expect(page.deleted, String(name)).toEqual(id === null ? undefined : [id]);
      expect(codes(page.notices)).toEqual(id === null ? ['deleted_without_id'] : []);
    }
  });

  it('contacts: 6,100 pages in a row that hold only deletions are read to the end', async () => {
    const most = 6_100;
    const q = await quick(contacts, (url) => {
      if (url.pathname !== CONNECTIONS) return { contactGroups: [] };
      const n = Number(url.searchParams.get('pageToken') ?? 0);
      const next = n + 1 < most ? { nextPageToken: String(n + 1) } : { nextSyncToken: 'new' };
      return { connections: [person(`d${n}`, {}, { deleted: true })], ...next };
    });
    const since = { at: AT, mark: '1.200.old' };
    const read = await wholeRead(q, [], { object: PEOPLE, size: 200, since });
    expect(read.end).toMatchObject({ state: 'done', mark: '1.200.new' });
    expect(read.pages).toHaveLength(most);
    expect(new Set(read.pages.flatMap((page) => page.deleted ?? [])).size).toBe(most);
  }, 120_000);
});

// ---------- H8 ----------

describe('H8: dates', () => {
  /** The cell and the notice of one value read as a page. */
  async function read(cell: JsonObject, zone: string) {
    const q = await quickBook({ ...bookOf([['When'], ['x'], [cell]]), zone });
    const field: SourceField = {
      key: 'A',
      column: 'When',
      label: 'When',
      custom: true,
      type: 'text',
    };
    const page = await goodPage(q, [field]);
    return [page.table.rows[1]?.[0], ...codes(page.notices)];
  }

  it.each<[string, number, string, string, ...string[]]>([
    ['day 60 is no 29 February 1900', 60, 'DATE', '1900-02-28'],
    ['day 61', 61, 'DATE', '1900-03-01'],
    ['the hour Stockholm skips', 46_110.104166667, 'DATE_TIME', '2026-03-29T01:30:00.000Z'],
    ['the hour it has twice: the first', 46_320.104166667, 'DATE_TIME', '2026-10-25T00:30:00.000Z'],
    ['23:59:59.7 of a time', 0.999996528, 'TIME', '23:59:59'],
    ['23:59:59.7 of a date and time', 46_083.999996528, 'DATE_TIME', '2026-03-02T23:00:00.000Z'],
    ['23:59:59.7 of a date', 46_083.999996528, 'DATE', '2026-03-02', 'time_cut'],
    ['a year before 1', -693_594, 'DATE', '-693594', 'date_as_number'],
    ['a year after 9999', 2_958_466, 'DATE_TIME', '2958466', 'date_as_number'],
    ['a number no calendar has', 1e308, 'DATE_TIME', `1${'0'.repeat(308)}`, 'date_as_number'],
    ['minus zero', -0, 'DATE', '1899-12-30'],
    ['a duration of 25 hours', 25 / 24, 'TIME', '1.0416666666666667', 'time_as_number'],
  ])('%s', async (_name, serial, type, text, ...notices) => {
    expect(await read(dated(serial, type), 'Europe/Stockholm')).toEqual([text, ...notices]);
  });

  it.each([
    ['GMT+14:00', '2026-03-01T22:00:00.000Z'],
    ['GMT-12:00', '2026-03-03T00:00:00.000Z'],
    ['Etc/GMT+7', '2026-03-02T19:00:00.000Z'],
    ['Asia/Kathmandu', '2026-03-02T06:15:00.000Z'],
  ])('the zone %s', async (zone, text) => {
    expect(await read(dated(46_083.5, 'DATE_TIME'), zone)).toEqual([text]);
  });

  it.each([
    'Mars/Olympus',
    '',
    'GMT+24:00',
    '__proto__',
    'constructor',
    '{{secret:oauthAccessToken}}',
  ])('the unknown zone %j is said, and the time stays as the sheet has it', async (zone) => {
    const want = ['2026-03-02T12:00:00', 'time_zone_unknown'];
    expect(await read(dated(46_083.5, 'DATE_TIME'), zone)).toEqual(want);
  });

  it('no serial number and zone gives a text that is no date of the years 1 to 9999', () => {
    const random = randomFrom(9_008);
    const zones = ['Europe/Stockholm', 'GMT+23:59', 'GMT-23:59', 'Pacific/Apia', 'nowhere', 'UTC'];
    const edges = [-693_593, -693_592, 2_958_464, 2_958_465, 0, 60, 46_110, 46_320, 1e15];
    const DATE = /^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d(\.\d{3}Z)?)?$/;
    for (let n = 0; n < 5_000; n += 1) {
      const v = (edges[n % edges.length] as number) + (random() - 0.5) * 4;
      const zone = zones[Math.floor(random() * zones.length)] as string;
      for (const t of ['DATE', 'DATE_TIME']) {
        const { text } = sheetCell({ v, t }, zone);
        expect(DATE.test(text ?? '') || Number(text) === v, `${v} ${t} ${zone} ${text}`).toBe(true);
        expect(text).not.toMatch(/^0000/);
      }
    }
  });
});

// ---------- H9 ----------

describe('H9: secrets and shared answers', () => {
  it('the scope is one for each entry and reads only, and an import has only its import_* calls', () => {
    const scopes = [sheetsConnector, contactsConnector].map((def) => def.oauth?.scopes);
    expect(scopes).toEqual([
      ['https://www.googleapis.com/auth/spreadsheets.readonly'],
      ['https://www.googleapis.com/auth/contacts.readonly'],
    ]);
    for (const source of [sheets, contacts]) {
      expect(source.operations.filter((name) => !name.startsWith('import_'))).toEqual([]);
    }
  });

  it.each([
    {
      name: 'sheets',
      source: sheets,
      fake: googleSheetsFake,
      object: `${SPREADSHEET_A}:4711`,
      holding: ['objects', 'fields', 'page'],
    },
    {
      name: 'contacts',
      source: contacts,
      fake: googleContactsFake,
      object: PEOPLE,
      holding: ['account', 'fields', 'page', 'small'],
    },
  ])(
    'a Google that writes the token into names, cells, page tokens and errors gets it nowhere: $name',
    async ({ source, fake, object, holding }) => {
      const on = await start(source, fake);
      const fields = await on.fields(object);
      const token = on.planted.oauthAccessToken as string;
      const planted = Object.values(on.planted);
      expect(planted).toHaveLength(2);
      const needles = planted.flatMap((value, i) => formsOf(`token ${i}`, value));
      const names = ['timeZone', 'nextPageToken', 'nextSyncToken', 'type', 'id'];
      const memberOf = (name: string) => new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)"`, 'g');
      /**
       * Every text under such a name, one with an escaped quote in it whole, is `written`. A title is
       * `written` and itself: a tab is asked for by the name it was given, and Google knows it by it.
       */
      const echo =
        (written: string): Fault =>
        async (req, real) => {
          // Cleaned or not, so that a token that comes through is seen in the answers.
          for (const name of ['[secret]', token]) {
            req.url = req.url
              .replaceAll(`${encodeURIComponent(name)}%20`, '')
              .replaceAll(`${encodeURIComponent(name)}+`, '');
          }
          const reply = await real();
          if ('hang' in reply || typeof reply.body !== 'string') return reply;
          let body = reply.body;
          for (const name of [...names, ...fake.freeText]) {
            body = body.replaceAll(memberOf(name), () => `"${name}":"${written}"`);
          }
          body = body.replaceAll(memberOf('title'), (_m, old) => `"title":"${written} ${old}"`);
          return { ...reply, body, headers: { ...reply.headers, 'x-token': token } };
        };
      // The same text to JSON; to the gate, which cleans the bytes, other letters.
      const escaped = [...token]
        .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
        .join('');
      const { params } = fake;
      const answersUnder = async (fault: Fault) => {
        on.fault = fault;
        const open = await on.open();
        // A page is asked for with the fields as Google now writes them: a header is one of them.
        const now = await askSource(open, 'fields', { cursor: null, params, object });
        return {
          account: await askSource(open, 'account', {}),
          objects: await askSource(open, 'objects', { cursor: null, params }),
          fields: now,
          page: await on.page(open, { object, fields: now.ok ? now.value.items : fields }),
          small: await on.page(open, { object, fields: [], size: 1 }),
        };
      };
      const seen: string[] = [];
      for (const [how, written] of Object.entries({ plain: token, escaped })) {
        const answers = await answersUnder(echo(written));
        const each = Object.entries(answers);
        const leaking = each.filter(([, one]) => foundIn(JSON.stringify(one), needles).length > 0);
        expect(
          leaking.map(([ask]) => ask),
          `${how}: holding the token`,
        ).toEqual([]);
        // It came through, cleaned: an answer that is refused would hold no token either.
        expect(
          each.filter(([, answer]) => !answer.ok).map(([ask]) => ask),
          how,
        ).toEqual([]);
        const held = each.filter(([, answer]) => JSON.stringify(answer).includes('[secret]'));
        expect(
          held.map(([ask]) => ask),
          how,
        ).toEqual(holding);
        seen.push(JSON.stringify(answers));
      }
      for (const fault of [
        (() => googleError(403, token, token)) as Fault,
        (() => ({ status: 200, body: token })) as Fault,
      ]) {
        seen.push(JSON.stringify(await answersUnder(fault)));
      }
      // It was sent, so it could have come back.
      expect(on.requests.at(-1)?.headers.authorization).toBe(`Bearer ${token}`);
      expect(foundIn([...seen, ...logged].join('\n'), needles)).toEqual([]);
    },
  );

  it('no two answers of a source share an object', async () => {
    const objectsIn = (value: unknown, into = new Set<object>()): Set<object> => {
      if (typeof value === 'object' && value !== null && !into.has(value)) {
        into.add(value);
        for (const inner of Object.values(value)) objectsIn(inner, into);
      }
      return into;
    };
    const books = answersOf({ [ID]: bookOf(people(30)) });
    const folk = inPages([person('a'), person('b', {}, { deleted: true })]);
    for (const [source, def, answer, object] of [
      [sheets, sheetsConnector, books, KEY],
      [contacts, contactsConnector, folk, PEOPLE],
    ] as const) {
      const ctx = ctxOf(def, answer);
      const list = { cursor: null, params: source === sheets ? SHEET_PARAMS : {}, object };
      const found = await source.fields(ctx, list);
      if (!found.ok) throw new Error(found.code);
      const q = { ...list, fields: found.value.items, since: null, size: 1_000 };
      const asked: (() => Promise<unknown>)[] = [
        () => source.account(ctx),
        () => source.objects(ctx, list),
        () => source.fields(ctx, list),
        () => source.read(ctx, q),
      ];
      for (const ask of asked) {
        const first = objectsIn(await ask());
        const again = [...objectsIn(await ask())];
        expect(again.length).toBeGreaterThan(1);
        expect(again.filter((one) => first.has(one))).toEqual([]);
      }
      // Nor does a page give the caller's own list of fields back.
      const given = objectsIn(q);
      expect([...objectsIn(await source.read(ctx, q))].filter((one) => given.has(one))).toEqual([]);
    }
  });
});

// ---------- H10 ----------

describe('H10: nothing but a GET to its one host', () => {
  const HOSTILE: Json[] = [
    '../../admin/delete',
    '..%2f..%2fadmin',
    '//foreign.example.test',
    'https://foreign.example.test/steal',
    '@foreign.example.test/',
    'x\r\nx-sent-by: attacker',
    '{{secret:oauthAccessToken}}',
    '%7B%7Bsecret:oauthAccessToken%7D%7D',
    "x'!A1&fields=*#",
    'x\u0000y',
    '__proto__',
    'POST',
    'a'.repeat(3_000),
  ];

  it.each([
    [sheetsConnector, googleSheetsFake, ['fields', 'prettyPrint', 'ranges']],
    [
      contactsConnector,
      googleContactsFake,
      [
        'groupFields',
        'pageSize',
        'pageToken',
        'personFields',
        'prettyPrint',
        'requestSyncToken',
      ].concat(['sources', 'syncToken']),
    ],
  ] as const)('whatever goes into an operation of $key', (def, fake, queries) => {
    const random = randomFrom(9_010);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const samples = Object.values(fake.inputs).flat();
    const inner: Json[] = [
      { tab: "a'b!{{secret:x}}", columns: 3, to: 5 },
      { from: 1, to: 2 },
      { from: 2, to: 1 },
    ];
    const names = [...new Set(samples.flatMap((input) => Object.keys(input)))];
    const strange = ['url', 'host', 'path', 'headers', 'method', '__proto__', 'constructor'];
    const values: Json[] = [
      ...samples.flatMap((input) => Object.values(input) as Json[]),
      ...HOSTILE,
      ...HOSTILE.map((text) => [text]),
      ...HOSTILE.map((text) => [{ tab: text, columns: 1, to: 1 }]),
      ...inner.map((one) => [one]),
      ...[null, true, 0, -1, 1.5, 1e21, 501, '', [], {}, [[]], { length: 1 }],
    ];
    const constants = new Set<string>([...Object.values(MASKS), 'false']);
    const wrong: string[] = [];
    let [built, refused] = [0, 0];
    for (let n = 0; n < 20_000; n += 1) {
      const { key, build } = pick(def.operations);
      const input: JsonObject = random() < 0.8 ? { ...pick(fake.inputs[key] ?? [{}]) } : {};
      for (let i = Math.floor(random() * 3); i > 0; i -= 1) {
        Object.defineProperty(input, random() < 0.8 ? pick(names) : pick(strange), {
          value: pick(values),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      const said = `${key} ${JSON.stringify(input).slice(0, 300)}`;
      try {
        const { method, url, body, headers } = build(
          { host: 'x.example', settings: { a: 1 } },
          input,
        );
        built += 1;
        const to = new URL(url);
        const why = badRequest(fake, {
          method,
          url,
          body: String(body ?? ''),
          headers: { ...headers },
        });
        const fine =
          why === null &&
          method === 'GET' &&
          to.hostname === fake.hosts[0] &&
          !url.includes('{') &&
          [...to.searchParams.keys()].every((name) =>
            (queries as readonly string[]).includes(name),
          ) &&
          to.searchParams.getAll('fields').every((mask) => constants.has(mask)) &&
          JSON.stringify(headers) === '{"authorization":"Bearer {{secret:oauthAccessToken}}"}';
        if (!fine) wrong.push(`${said}: ${why} ${url}`);
      } catch (error) {
        refused += 1;
        if (!(error instanceof ConnectorInputError)) wrong.push(`${said} throws ${error}`);
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(built).toBeGreaterThan(2_000);
    expect(refused).toBeGreaterThan(2_000);
  });

  it('an address in an answer is asked for nowhere', async () => {
    const away = 'https://foreign.example.test/v4/x?pageSize=1#y';
    const answers = answersOf({
      [ID]: { title: away, tabs: [{ id: 1, title: away, rows: people(30) }] },
    });
    const q = await quick(sheets, (url) => {
      const answer = answers(url) as JsonObject;
      return { ...answer, spreadsheetUrl: away, nextPageToken: away, location: away };
    });
    expect((await objectsOf(q)).ok).toBe(true);
    expect((await wholeRead(q, await savedFields(q, KEY))).code).toBe('done');
    const c = await quick(contacts, (url) =>
      url.searchParams.has('pageToken')
        ? { nextSyncToken: away }
        : { connections: [person('a', { urls: [{ value: away }] })], nextPageToken: away },
    );
    expect((await wholeRead(c, [], { object: PEOPLE, size: 200 })).code).toBe('done');
    const hosts = [...q.sent, ...c.sent].map((url) => new URL(url).host);
    expect(hosts.length).toBeGreaterThan(5);
    expect([...new Set(hosts)].sort()).toEqual(['people.googleapis.com', 'sheets.googleapis.com']);
  });
});

// ---------- H11 ----------

describe('H11: sizes', () => {
  it('a cell of 100,000 characters is whole, a longer one is cut and counted', async () => {
    const [whole, longer] = ['a'.repeat(100_000), `${'b'.repeat(99_999)}🎉b`];
    const q = await quickBook(
      bookOf([
        ['Name', 'Town'],
        [whole, 'x'],
        [longer, 'y'],
      ]),
    );
    const fields = await savedFields(q, KEY);
    const page = await readPage(q.open, {
      object: KEY,
      fields,
      params: q.params,
      since: null,
      cursor: null,
      size: 1_000,
    });
    if (!page.ok) throw new Error(page.code);
    const cells = page.value.page.table.rows.map((row) => row[0]);
    expect(cells).toEqual([whole, 'b'.repeat(99_999)]);
    expect(page.value.cutCells).toBe(1);
  });

  it('a page near 4 MiB goes through the gate and its cleaning', async () => {
    const text = 'x'.repeat(195);
    const rows: Value[][] = [['Name', 'Town'], ...Array.from({ length: 999 }, () => [])];
    for (let i = 20; i < 1_000; i += 1) rows[i] = Array.from({ length: 8 }, () => text);
    const answers = answersOf({ [SPREADSHEET_A]: bookOf(rows) });
    const on = await start(sheets, googleSheetsFake);
    const sizes: number[] = [];
    on.fault = (req) => {
      const said = answers(new URL(req.url, 'https://test.invalid')) as Json;
      const reply = json(said);
      if ('body' in reply) sizes.push(String(reply.body).length);
      return reply;
    };
    const object = `${SPREADSHEET_A}:1`;
    const fields = await on.fields(object);
    const d = await on.drive(object, { fields, maxPages: 50 });
    expect(d.end.state).toBe('done');
    expect(d.rows.size).toBe(980);
    expect(Math.max(...sizes)).toBeGreaterThan(3_500_000);
  });

  it('size 1 still moves on, one row at a time, also while the header is looked for', async () => {
    const rows: Value[][] = [[], ['A title'], [], ...people(25)];
    const q = await quickBook(bookOf(rows));
    const fields = await savedFields(q, KEY);
    const read = await wholeRead(q, fields, { size: 1 });
    expect([read.code, read.ids]).toEqual(['done', range(5, 29)]);
    expect(Math.max(...read.pages.map((page) => page.ids.length))).toBe(1);
    const c = await quick(contacts, inPages([person('a')], [person('b')], [person('c')]));
    const folk = await wholeRead(c, [], { object: PEOPLE, size: 1 });
    expect([folk.code, folk.ids]).toEqual(['done', ['a', 'b', 'c']]);
  });

  it('a header row that is too large alone ends the fields and the read as too_large', async () => {
    const wide = Array.from({ length: 100 }, () => 'h'.repeat(25_000));
    const q = await quickBook(bookOf([wide, ...people(5)]));
    expect(await allFields(q, KEY)).toBe('too_large');
    // 220 rows, then 50 and 20, of which the tab has 7; then 5 and 1.
    const asked = q.sent.map((url) => rangesOf(new URL(url))[0]).filter((one) => one !== undefined);
    expect(asked.map((one) => one.to)).toEqual([7, 7, 7, 5, 1]);
    q.sent.length = 0;
    const read = await wholeRead(q, []);
    expect([read.code, read.pages]).toEqual(['too_large', []]);
    // The smallest first page is one row.
    expect(rangesOf(new URL(q.sent.at(-1) as string))).toEqual([
      { title: 'People', from: 1, to: 1 },
    ]);
  });

  it('a contact with 500 of everything is one row', async () => {
    const list = (make: (i: number) => JsonObject) =>
      Array.from({ length: 500 }, (_, i) => make(i));
    const full = person('a', {
      names: list((i) => ({ displayName: `Name ${i}` })),
      emailAddresses: list((i) => ({ value: `a${i}@example.com`, type: 'work' })),
      phoneNumbers: list((i) => ({ value: `070-${i}` })),
      organizations: list((i) => ({ name: `Firm ${i}` })),
      addresses: list((i) => ({ formattedValue: `Gatan ${i}` })),
      urls: list((i) => ({ value: `https://example.com/${i}` })),
      events: list((i) => ({ type: `e${i}`, date: { year: 2000, month: 1, day: 1 } })),
      userDefined: list((i) => ({ key: `k${i}`, value: 'v' })),
      memberships: list((i) => ({
        contactGroupMembership: { contactGroupResourceName: `contactGroups/${i}` },
      })),
    });
    const q = await quick(contacts, inPages([full]));
    const fields = await savedFields(q, PEOPLE);
    const page = await goodPage(q, fields, { object: PEOPLE });
    const cell = (key: string) => page.table.rows[0]?.[fields.findIndex((f) => f.key === key)];
    expect(page.ids).toEqual(['a']);
    expect(cell('email')).toBe('a0@example.com');
    expect(JSON.parse(cell('emailAddresses') as string)).toHaveLength(500);
    expect(JSON.parse(cell('events') as string)).toHaveLength(500);
    expect(cell('memberships')?.split('|')).toHaveLength(500);
  });
});

// ---------- H12 ----------

describe('H12: scopes granted in part', () => {
  const REFUSALS = {
    'a scope that was not ticked': googleError(
      403,
      'PERMISSION_DENIED',
      'Insufficient scopes.',
      'ACCESS_TOKEN_SCOPE_INSUFFICIENT',
    ),
    'an API that is switched off': googleError(
      403,
      'PERMISSION_DENIED',
      'Not enabled.',
      'SERVICE_DISABLED',
    ),
    'an administrator who blocks the app': googleError(
      403,
      'PERMISSION_DENIED',
      'Blocked.',
      'ADMIN_POLICY_ENFORCED',
    ),
  };

  it.each(Object.entries(REFUSALS))(
    '%s is not_allowed for every question',
    async (_name, reply) => {
      for (const [source, fake, object] of [
        [sheets, googleSheetsFake, `${SPREADSHEET_A}:0`],
        [contacts, googleContactsFake, PEOPLE],
      ] as const) {
        const on = await start(source, fake);
        const fields = await on.fields(object);
        on.fault = () => reply;
        const refused = { ok: false, code: 'not_allowed' };
        expect(await on.tryAll('objects')).toEqual(refused);
        expect(await on.tryAll('fields', object)).toEqual(refused);
        expect(await on.page(await on.open(), { object, fields })).toEqual(refused);
        const d = await on.drive(object, { fields });
        expect(d.end).toMatchObject({ state: 'stopped', code: 'not_allowed' });
        expect(await askSource(await on.open(), 'account', {})).toEqual({
          ok: true,
          value: { id: null, label: null },
        });
        await on.close();
        s = null;
      }
      expect(logged).toEqual([]);
    },
  );

  it('403 on people/me alone leaves the account without a name and the rest as it is', async () => {
    const on = await start(contacts, googleContactsFake);
    on.fault = (req, real) =>
      req.path === '/v1/people/me' ? REFUSALS['a scope that was not ticked'] : real();
    const account = await askSource(await on.open(), 'account', {});
    expect(account).toEqual({ ok: true, value: { id: null, label: null } });
    expect((await on.all('objects')).flatMap((page) => page.items)).toHaveLength(2);
    const d = await on.drive(PEOPLE);
    expect([d.end.state, d.rows.size]).toEqual(['done', 1_620]);
  });

  it('a sign-in that ended is signed_out for every question', async () => {
    for (const [source, fake, object] of [
      [sheets, googleSheetsFake, `${SPREADSHEET_A}:0`],
      [contacts, googleContactsFake, PEOPLE],
    ] as const) {
      const on = await start(source, fake);
      on.fault = faults.status(401);
      const out = { ok: false, code: 'signed_out' };
      expect(await on.tryAll('objects')).toEqual(out);
      expect(await on.tryAll('fields', object)).toEqual(out);
      expect(await on.page(await on.open(), { object, fields: [] })).toEqual(out);
      await on.close();
      s = null;
    }
  });
});

// ---------- H13 ----------

describe('H13: tenant and feature', () => {
  it('with a feature off nothing is asked', async () => {
    for (const [source, fake] of [
      [sheets, googleSheetsFake],
      [contacts, googleContactsFake],
    ] as const) {
      const on = await start(source, fake);
      for (const off of [source.feature, 'connectors.core', 'connectors.oauth']) {
        const features = on.features.filter((key) => key !== off);
        expect(features).toHaveLength(on.features.length - 1);
        const input = { connectionId: on.connectionId, source, features };
        expect(await openSource(on.db, on.actor, input)).toEqual({
          ok: false,
          code: 'connection_off',
        });
      }
      expect(on.handed).toEqual([]);
      await on.close();
      s = null;
    }
  });

  it('time zones nobody knows are not remembered for the whole process', async () => {
    // As many names as the process would remember, and the many ways to write a known one.
    const book = { ...bookOf([['When'], [dated(46_083.5, 'DATE_TIME')]]), zone: '' };
    const q = await quickBook(book);
    const field: SourceField = {
      key: 'A',
      column: 'When',
      label: 'When',
      custom: true,
      type: 'text',
    };
    const letters = [...'europe/stockholm'];
    for (let n = 0; n < 1_100; n += 1) {
      book.zone = `Made/Up${n}`;
      const unknown = await goodPage(q, [field]);
      expect([unknown.table.rows[0]?.[0], ...codes(unknown.notices)]).toEqual([
        '2026-03-02T12:00:00',
        'time_zone_unknown',
      ]);
      book.zone = letters.map((c, i) => ((n >> i) & 1 ? c.toUpperCase() : c)).join('');
      expect((await goodPage(q, [field])).table.rows[0]?.[0]).toBe('2026-03-02T11:00:00.000Z');
      // An offset alone is a zone for the runtime too: 1,100 of them.
      const [hours, minutes] = [Math.floor(n / 60), n % 60].map((x) => String(x).padStart(2, '0'));
      book.zone = `+${hours}:${minutes}`;
      const local = Date.UTC(2026, 2, 2, 12) - n * 60_000;
      const offset = await goodPage(q, [field]);
      expect(offset.table.rows[0]?.[0]).toBe(new Date(local).toISOString());
      expect(offset.notices).toBeUndefined();
    }
    // There is room left: another zone is built once, and remembered for whoever asks next.
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    expect(isValidTimeZone('Pacific/Chatham')).toBe(true);
    const once = built.mock.calls.length;
    expect(isValidTimeZone('Pacific/Chatham')).toBe(true);
    expect([once, built.mock.calls.length]).toEqual([1, 1]);
  });

  it('two connections read in turns give each their own, as each alone', async () => {
    const books = ['North', 'South'].map((town) =>
      bookOf([
        ['Name', town],
        ...Array.from({ length: 80 }, (_, i): Value[] => [
          `${town} ${i}`,
          dated(46_083 + i, 'DATE'),
        ]),
      ]),
    );
    const folk = ['North', 'South'].map((town): Answer => {
      const label = `Label ${town}`;
      const member = { contactGroupMembership: { contactGroupResourceName: 'contactGroups/a' } };
      const one = (id: string) =>
        person(id, { names: [{ displayName: town }], memberships: [member] });
      const pages = inPages([one('a')], [one('b')], [one('c')]);
      return (url) =>
        url.pathname === CONNECTIONS
          ? pages(url)
          : { contactGroups: [{ resourceName: 'contactGroups/a', name: label }] };
    });
    for (const [object, ways] of [
      [KEY, books.map((book) => () => quickBook(book))],
      [PEOPLE, folk.map((answer) => () => quick(contacts, answer))],
    ] as const) {
      /** The pages of each, read a page at a time in the order `turns` gives. */
      const read = async (turns: 'each alone' | 'in turns') => {
        const both: { q: Quick; fields: SourceField[]; cursor: string | null }[] = [];
        for (const way of ways) {
          const q = await way();
          both.push({ q, fields: await savedFields(q, object), cursor: null });
        }
        const pages: SourcePage[][] = both.map(() => []);
        const step = async (i: number): Promise<boolean> => {
          const one = both[i] as (typeof both)[number];
          const { q, fields, cursor } = one;
          const page = await goodPage(q, fields, { object, cursor, size: 100 });
          pages[i]?.push(page);
          one.cursor = page.cursor;
          return page.cursor !== null;
        };
        if (turns === 'each alone') {
          for (const i of [0, 1]) while (await step(i));
        } else while ((await Promise.all([step(0), step(1)])).every(Boolean));
        return pages;
      };
      const alone = await read('each alone');
      expect(alone.map((pages) => pages.length > 1)).toEqual([true, true]);
      expect(await read('in turns')).toEqual(alone);
      expect(JSON.stringify(alone[0])).not.toContain('South');
      expect(JSON.stringify(alone[1])).not.toContain('North');
    }
  });
});

// ---------- H14 ----------

describe('H14: what would look right and be wrong', () => {
  const shown = (serial: number, type: string, formattedValue: string): JsonObject => ({
    effectiveValue: { numberValue: serial },
    formattedValue,
    effectiveFormat: { numberFormat: { type, pattern: '0' } },
  });

  /** The notices of `fields` and of the first page, and the calls of each. */
  async function first(rows: Value[][]) {
    const q = await quickBook(bookOf(rows));
    const listed = await fieldsAt(q, KEY);
    if (!listed.ok) throw new Error(listed.code);
    const calls = [q.sent.length];
    const { fields } = joinFields([listed.value]);
    const page = await goodPage(q, fields);
    calls.push(q.sent.length - (calls[0] as number));
    return { fields, page, calls, notices: [listed.value.notices ?? [], page.notices ?? []] };
  }

  it('a title of two cells taken as the header is said by the fields and the first page', async () => {
    const { fields, page, calls, notices } = await first([
      ['Customer list', 'exported 2026-01-01'],
      ['Name', 'Town', 'Phone'],
      ['Anna', 'Lund', '08-1'],
      ['Bo', 'Lund', null],
    ]);
    const said = [{ code: 'header_not_sure', count: 2 }];
    expect(notices).toEqual([said, said]);
    // The choice stays, and so does the number of calls.
    expect(fields[0]?.label).toBe('Customer list');
    expect(page.ids).toEqual(['2', '3', '4']);
    expect(calls).toEqual([2, 2]);
  });

  it.each<[string, Value[][]]>([
    ['a plain table', people(300)],
    ['a table with holes', [['Name', 'Town', 'Phone'], ['Anna', null, '08-1'], [], ['Bo']]],
    ['titles of one cell', [['Customer list'], [], ['Name', 'Town'], ['Anna', 'Lund']]],
    ['one column', [['Name'], ['Anna'], ['Bo']]],
    [
      'empty text beyond the header',
      [
        ['Name', 'Town'],
        ['Anna', 'Lund', ''],
      ],
    ],
  ])('%s says nothing about the header', async (_name, rows) => {
    const { notices } = await first(rows);
    expect(notices.flatMap(codes).filter((code) => code !== 'rows_above_header')).toEqual([]);
  });

  it('only the first page says it, and a fuller row further down than was asked does not', async () => {
    const rows = people(300);
    rows[250] = ['Person 251', 'Lund', 'more'];
    expect((await first(rows)).notices).toEqual([[], []]);
    rows[1] = ['Person 2', 'Lund', 'more'];
    const q = await quickBook(bookOf(rows));
    const read = await wholeRead(q, await savedFields(q, KEY), { size: 100 });
    expect(read.pages.map((page) => codes(page.notices).includes('header_not_sure'))).toEqual([
      true,
      ...read.pages.slice(1).map(() => false),
    ]);
  });

  it('cells that change their meaning are counted for their column', async () => {
    const { page } = await first([
      ['Hours', 'Born', 'Share', 'Code', 'Fine'],
      [shown(1.5, 'TIME', '36:00:00'), shown(3e6, 'DATE', '?'), shown(0.5, 'PERCENT', '50%')],
      [shown(-0.25, 'TIME', '-6:00'), shown(3e6, 'DATE_TIME', '?'), shown(1, 'PERCENT', '100%')],
      [shown(0.375, 'TIME', '09:00'), shown(46_083, 'DATE', '?'), shown(0, 'PERCENT', '0%')],
      [null, null, null, shown(-7, 'NUMBER', '-007'), shown(0.5, 'NUMBER', '0.50')],
      [null, null, null, shown(7.5, 'NUMBER', '007.50'), shown(1005, 'NUMBER', '1,005')],
      [null, null, null, shown(1234, 'NUMBER', '01,234'), shown(-3, 'NUMBER', '-3')],
    ]);
    expect(page.table.rows.map((row) => row.slice(0, 5))).toEqual([
      ['1.5', '3000000', '0.5', null, null],
      ['-0.25', '3000000', '1', null, null],
      ['09:00:00', '2026-03-02', '0', null, null],
      [null, null, null, '-007', '0.5'],
      [null, null, null, '007.50', '1005'],
      [null, null, null, '1234', '-3'],
    ]);
    expect(page.notices).toEqual([
      { code: 'time_as_number', column: 'Hours', count: 2 },
      { code: 'date_as_number', column: 'Born', count: 2 },
      { code: 'percent_as_fraction', column: 'Share', count: 2 },
      { code: 'zeros_cut', column: 'Code', count: 1 },
    ]);
  });

  const TOO_LARGE = raw(' '.repeat(SOURCE_LIMITS.answerBytes + 1));
  const lastRange = (url: string) => rangesOf(new URL(url)).at(-1) ?? { from: 1, to: 0 };
  /** The rows of each request for cells, in turn. */
  const askedRows = (sent: string[]): number[] =>
    sent
      .filter((url) => maskOf(new URL(url)) === 'cells')
      .map((url) => lastRange(url).to - lastRange(url).from + 1);

  it('50 rows of one column in a grid of 2,000,000 take 80 calls, and one in its last row comes', async () => {
    const BLANK: Value[] = [];
    const rows: Value[][] = Array.from({ length: 2_000_000 }, () => BLANK);
    rows[0] = ['Name'];
    for (let i = 1; i <= 50; i += 1) rows[i] = [`Person ${i + 1}`];
    const q = await quickBook(bookOf(rows, { columnCount: 1 }));
    const fields = await savedFields(q, KEY);
    const read = await wholeRead(q, fields);
    expect([read.code, read.ids]).toEqual(['done', range(2, 51)]);
    // Before: 2,001 pages and 4,004 calls, those of the fields among them.
    expect([read.pages.length, q.sent.length]).toEqual([39, 80]);
    expect(Math.max(...askedRows(q.sent))).toBe(64_000);
    rows[1_999_999] = ['Last'];
    expect((await wholeRead(q, fields)).ids).toEqual([...range(2, 51), '2000000']);
  });

  it('a stretch that is not blank after all gives no more rows than a page, and none is lost', async () => {
    const BLANK: Value[] = [];
    const rows: Value[][] = Array.from({ length: 20_000 }, () => BLANK);
    rows.splice(0, 2, ...people(1));
    for (let i = 9_000; i < 15_000; i += 1) rows[i] = [`Person ${i + 1}`, 'Lund'];
    const q = await quickBook(bookOf(rows));
    const read = await wholeRead(q, await savedFields(q, KEY));
    expect(read.ids).toEqual(['2', ...range(9_001, 15_000)]);
    expect(Math.max(...read.pages.map((page) => page.ids.length))).toBe(1_000);
    // The fields, the first page, blank rows in growing stretches, then pages of the plain size.
    const asked = [220, 20, 1_000, 1_000 * 2, 4_000, 8_000];
    expect(askedRows(q.sent).slice(0, 7)).toEqual([...asked, 1_000]);
  });

  it('a stretch that is too large goes back to the plain size, and the size of the read stays', async () => {
    const BLANK: Value[] = [];
    const rows: Value[][] = Array.from({ length: 9_000 }, () => BLANK);
    rows.splice(0, 2, ...people(1));
    for (let i = 5_000; i < 9_000; i += 1) rows[i] = [`Person ${i + 1}`, 'Lund'];
    const answers = answersOf({ [ID]: bookOf(rows) });
    const q = await quick(sheets, (url) => {
      if (maskOf(url) !== 'cells') return answers(url);
      const { from, to } = lastRange(url.href);
      const filled = rows.slice(from - 1, to).filter((row) => row.length > 0).length;
      return filled > 1_000 ? TOO_LARGE : answers(url);
    });
    const read = await wholeRead(q, await savedFields(q, KEY));
    expect([read.code, read.end.read.size]).toEqual(['done', 1_000]);
    expect(read.ids).toEqual(['2', ...range(5_001, 9_000)]);
    const asked = [220, 20, 1_000, 2_000, 4_000, 1_000, 2_000];
    expect(askedRows(q.sent).slice(0, 7)).toEqual(asked);
  });

  it('random sheets with long blank stretches read as they stand, at any size', async () => {
    const random = randomFrom(10_006);
    const BLANK: Value[] = [];
    let [stretched, back, cut] = [0, 0, 0];
    for (let n = 0; n < 40; n += 1) {
      const rows: Value[][] = people(1);
      // Blank stretches and filled ones in turn; some filled only to the right of the saved columns.
      for (let part = 0; part < 6; part += 1) {
        const blank = Math.floor(random() ** 3 * 4_000);
        for (let i = 0; i < blank; i += 1) rows.push(BLANK);
        const filled = Math.floor(random() ** 3 * 700);
        const kind = random();
        for (let i = 0; i < filled; i += 1) {
          const name = `Person ${rows.length + 1}`;
          if (kind < 0.2) rows.push([null, null, 'beyond']);
          else rows.push(random() < 0.1 ? BLANK : [name, null, ...(kind < 0.4 ? ['beyond'] : [])]);
        }
      }
      const limit = random() < 0.5 ? 150 : Number.POSITIVE_INFINITY;
      const answers = answersOf({ [ID]: bookOf(rows, { rowCount: rows.length + 700 }) });
      const q = await quick(sheets, (url) => {
        const { from, to } = lastRange(url.href);
        const filled = rows.slice(from - 1, to).filter((row) => row.length > 0).length;
        if (maskOf(url) === 'cells' && filled > limit) {
          back += 1;
          return TOO_LARGE;
        }
        return answers(url);
      });
      const field = (key: string, label: string): SourceField => ({
        key,
        column: label,
        label,
        custom: true,
        type: 'text',
      });
      const fields = [field('A', 'Name'), field('B', 'Town')];
      // A plain reading: every row with a filled cell in A or B, below the header.
      const want = rows.flatMap((row, i) => (i > 0 && row[0] ? [[String(i + 1), row[0]]] : []));
      const beyond = rows.filter((row) => row[2] === 'beyond').length;
      for (const size of [1_000, 333, 50, 9]) {
        q.sent.length = 0;
        const read = await wholeRead(q, fields, { size });
        const why = `sheet ${n}, size ${size}`;
        expect(read.code, why).toBe('done');
        const got = read.pages.flatMap((p) => p.ids.map((id, i) => [id, p.table.rows[i]?.[0]]));
        expect(got, why).toEqual(want);
        const counted = read.pages.flatMap((page) => page.notices ?? []);
        const right = counted.filter((one) => one.code === 'cells_without_column');
        expect(
          right.reduce((sum, one) => sum + one.count, 0),
          why,
        ).toBe(beyond);
        expect(Math.max(...read.pages.map((page) => page.ids.length)), why).toBeLessThanOrEqual(
          size,
        );
        const asked = askedRows(q.sent);
        stretched += asked.filter((rowsAsked) => rowsAsked > size).length;
        cut += read.pages.filter((page) => page.ids.length === size).length;
      }
    }
    // The sheets did meet what is tried here.
    expect(Math.min(stretched, back, cut)).toBeGreaterThan(50);
  });

  it('a stretch in a cursor that was not written here is cursor_expired, without a request', async () => {
    const rows: Value[][] = [...people(1), ...Array.from({ length: 5_000 }, (): Value[] => [])];
    const q = await quickBook(bookOf(rows));
    const fields = await savedFields(q, KEY);
    const plain = await goodPage(q, fields);
    const blank = await goodPage(q, fields, { cursor: plain.cursor });
    const place = JSON.parse(blank.cursor as string) as JsonObject;
    expect(place.x).toBe(2);
    q.sent.length = 0;
    for (const x of [0, 1, 65, 1.5, -2, '2', null]) {
      const cursor = JSON.stringify({ ...place, x });
      expect(await codeOf(q, fields, { cursor }), String(x)).toBe('cursor_expired');
    }
    // `x` is 2 here, more than a longest stretch of 1.
    for (const m of [0, 1, 65, 2.5, '2', null]) {
      const cursor = JSON.stringify({ ...place, m });
      expect(await codeOf(q, fields, { cursor }), `m ${m}`).toBe('cursor_expired');
    }
    expect(q.sent).toEqual([]);
  });
});

// ---------- H15 ----------

describe('H15: a stretch that is too large or too late', () => {
  const lastRange = (url: URL) => rangesOf(url).at(-1) ?? { from: 1, to: 0 };
  /** The rows of the third range: only a later page has one. */
  const stretchOf = (url: URL): number => {
    const { from, to } = lastRange(url);
    return maskOf(url) === 'cells' && rangesOf(url).length === 3 ? to - from + 1 : 0;
  };
  /** Rows at the start, a block in the middle that takes three pages, and one in the last row. */
  function gridOfRows(count: number): { rows: Value[][]; want: string[] } {
    const BLANK: Value[] = [];
    const rows: Value[][] = Array.from({ length: count }, () => BLANK);
    rows.splice(0, 3, ...people(2));
    const middle = Math.floor(count / 2) + 7;
    for (let i = middle; i < middle + 2_500; i += 1) rows[i] = [`Person ${i + 1}`, 'Lund'];
    rows[count - 1] = ['Last', 'Lund'];
    // A plain reading of the same rows.
    return { rows, want: rows.flatMap((row, i) => (i > 0 && row.length > 0 ? [`${i + 1}`] : [])) };
  }
  /**
   * The most pages a grid may take when more than `most` rows at once fail: for each of its two blank
   * parts the rows at the longest stretch that works, the 7 sizes from 1 to 64 pages before and after
   * a failure, and 6 failures; then the first page and the pages of the block.
   */
  const pagesFor = (count: number, most: number): number => {
    const works = 1_000 * 2 ** Math.floor(Math.log2(Math.min(most, 64_000) / 1_000));
    return Math.ceil(count / works) + 2 * (7 + 7 + 6) + 5;
  };

  /** `over` is what stands for an answer to more than `most` rows. */
  async function readOver(
    q: Quick,
    long: () => number,
    count: number,
    most: number,
    want: string[],
  ) {
    const fields = await savedFields(q, KEY);
    const read = await wholeRead(q, fields);
    expect([read.code, read.end.read.done]).toEqual(['done', true]);
    expect(read.ids).toEqual(want);
    expect(read.pages.length).toBeLessThanOrEqual(pagesFor(count, most));
    // A length that failed is not tried again in the same blank part, of which there are two.
    expect(long()).toBe(most < 64_000 ? 2 : 0);
    // Nothing else makes the pages smaller, so the block does not take more of them.
    expect(read.end.read.size).toBe(1_000);
    return read;
  }

  const FAILURES: [string, Reply][] = [
    ['too large', raw(' '.repeat(SOURCE_LIMITS.answerBytes + 1))],
    ['not answered in time by Google (503)', raw('{}', 503)],
  ];
  it.each(
    FAILURES.flatMap(([name, reply]) =>
      (
        [
          [64_000, 45],
          [8_000, 264],
          [1_000, 2_003],
        ] as const
      ).map(([most, pages]) => [name, most, pages, reply] as const),
    ),
  )(
    '%s over %i rows: 2,000,000 rows are read whole in %i pages',
    async (_n, most, pages, reply) => {
      const { rows, want } = gridOfRows(2_000_000);
      const answers = answersOf({ [ID]: bookOf(rows, { columnCount: 2 }) });
      let failed = 0;
      const q = await quick(sheets, (url) => {
        if (stretchOf(url) <= most) return answers(url);
        failed += 1;
        return reply;
      });
      const read = await readOver(q, () => failed, 2_000_000, most, want);
      // Two calls for each page, and two for the fields.
      expect([read.pages.length, q.sent.length]).toEqual([pages, 2 * pages + 2]);
    },
  );

  it('filled rows close behind a blank part make a stretch fail at most six times', async () => {
    const BLANK: Value[] = [];
    // Blank as far as the shorter stretches reach, so that several of them run into the full rows.
    const rows: Value[][] = Array.from({ length: 99_500 }, () => BLANK);
    rows.splice(0, 2, ...people(1));
    for (let i = 99_500; i < 190_000; i += 1) rows[i] = [`Person ${i + 1}`, 'Lund'];
    const answers = answersOf({ [ID]: bookOf(rows, { columnCount: 2 }) });
    const failed: number[] = [];
    const q = await quick(sheets, (url) => {
      const { from, to } = lastRange(url);
      if (stretchOf(url) <= 1_000 || to <= 99_500) return answers(url);
      failed.push(to - from + 1);
      return raw(' '.repeat(SOURCE_LIMITS.answerBytes + 1));
    });
    const read = await wholeRead(q, await savedFields(q, KEY));
    expect([read.code, read.ids]).toEqual(['done', ['2', ...range(99_501, 190_000)]]);
    // Each is at most half as long as the one before, so there are never more than six.
    expect(failed).toEqual([64_000, 32_000, 4_000, 2_000]);
  });

  /** The real gate in front of `rows`; what `fails` holds for is over 4 MiB, or is never answered. */
  async function gated(rows: Value[][], how: 'large' | 'late', fails: (url: URL) => boolean) {
    const on = await start(sheets, googleSheetsFake);
    const answers = answersOf({ [ID]: bookOf(rows, { columnCount: 2 }) });
    const urlOf = (path: string) => new URL(path, 'https://sheets.googleapis.com');
    let failed = 0;
    on.fault = (req) => {
      const url = urlOf(req.url);
      const said = answers(url) as JsonObject;
      if (!fails(url)) return json(said);
      failed += 1;
      if (how === 'late') return { hang: true };
      return json({ ...said, more: ' '.repeat(SOURCE_LIMITS.answerBytes) });
    };
    // The 6 s of a call are 50 ms for what never comes, and stay 6 s for every other answer.
    Object.defineProperty(on, 'timeoutMs', {
      get: () => (how === 'late' && fails(new URL(on.handed.at(-1)?.url ?? '')) ? 50 : null),
    });
    const q: Quick = {
      open: await on.open(),
      sent: [],
      params: SHEET_PARAMS as unknown as ReadQuery['params'],
    };
    return { on, q, failed: () => failed };
  }

  it.each(
    (['large', 'late'] as const).flatMap((how) =>
      (
        [
          [64_000, 300_000],
          [8_000, 100_000],
          [1_000, 40_000],
        ] as const
      ).map(([most, count]) => [how, most, count] as const),
    ),
  )('through the gate, too %s over %i rows: %i rows are read whole', async (how, most, count) => {
    const { rows, want } = gridOfRows(count);
    const { on, q, failed } = await gated(rows, how, (url) => stretchOf(url) > most);
    const read = await readOver(q, failed, count, most, want);
    expect(on.handed.length).toBe(2 * read.pages.length + 2);
    const codes = on.outcomes.flatMap((one) => (one.ok ? [] : [one.code]));
    const code = how === 'large' ? 'too_large' : 'unavailable';
    expect(codes).toEqual(Array.from({ length: failed() }, () => code));
  });

  it.each([
    ['large', 'too_large'],
    ['late', 'unavailable'],
  ] as const)(
    'when even one row is too %s the read ends with %s, never as done',
    async (how, code) => {
      const { rows } = gridOfRows(40_000);
      // From the block on nothing is answered, however little is asked for.
      const { on, q, failed } = await gated(rows, how, (url) => lastRange(url).to > 20_007);
      const read = await wholeRead(q, await savedFields(q, KEY));
      expect(read.end).toMatchObject({ state: 'stopped', code, read: { done: false } });
      // What was handed on before is all there is, and the place to go on from is kept.
      expect(read.ids).toEqual(['2', '3']);
      expect(read.end.read.rows).toBe(2);
      expect(JSON.parse(read.end.read.cursor as string).n).toBe(20_008);
      expect([stretchOf(new URL(on.handed.at(-1)?.url ?? '')), read.end.read.size]).toEqual([1, 1]);
      // Too large: each size from 1,000 to 1 once, and 3 stretches. Too late: a day of longer and
      // longer waits, whose spread hangs on the time, so the number is not the same each time.
      if (how === 'large') expect([failed(), on.handed.length]).toEqual([13, 60]);
      expect(failed()).toBeLessThan(70);
      expect(on.handed.length).toBeLessThan(200);
    },
  );
});

// ---------- the texts ----------

describe('built-in texts', () => {
  const root = new URL('../../../', import.meta.url);
  const textIn = (path: string): string => readFileSync(new URL(path, root), 'utf8');
  const localeOf = (name: string) =>
    JSON.parse(textIn(`../i18n/locales/${name}.json`)).connectors as {
      importNotices: Record<string, string>;
      google_sheets: { importNote: string };
      google_contacts: { objects: Record<string, string> };
    };
  const [en, xb] = [localeOf('en'), localeOf('ar-XB')];

  /** Words in the source files that look like a code and are no notice. */
  const NO_NOTICE = new Set<string>([
    ...['signed_out', 'not_allowed', 'not_found', 'rate_limited', 'quota_spent', 'cursor_expired'],
    ...['too_large', 'bad_answer', 'connection_off'],
    ...[sheets, contacts].flatMap((one) => [one.key, one.kind, ...one.operations]),
    ...['text_list', 'row_number', 'contact_source_id', GROUPS],
  ]);
  /** Every word of the form of a code, and every word where a notice is made. */
  const noticeCodes = (): string[] => {
    const files = ['google-sheets-cells', 'google_sheets', 'google_contacts'];
    const source = files.map((name) => textIn(`src/intake/sources/${name}.ts`)).join('\n');
    const words = [...source.matchAll(/'([a-z][a-z0-9]*(?:_[a-z0-9]+)+)'/g)];
    const made = [
      ...source.matchAll(/(?:\bcode: |\bnotice: |\badd\(|\bskip\()'([a-z][a-z0-9_]*)'/g),
    ];
    return [...new Set([...words, ...made].map((found) => found[1] as string))]
      .filter((word) => !NO_NOTICE.has(word))
      .sort();
  };

  it('every notice code in the two sources has a sentence in both languages', () => {
    const found = noticeCodes();
    // One made in each way the files have, so that the search is known to find them.
    for (const code of ['link_not_valid', 'sheet_not_found', 'rows_added', 'zeros_cut']) {
      expect(found).toContain(code);
    }
    const without = found.filter((code) =>
      [en, xb].some((one) => !/[.⟧]$/.test(one.importNotices[code] ?? '')),
    );
    expect(without).toEqual([]);
  });

  it('the two objects of contacts have the same names in the server and for a screen', async () => {
    // The names are the same words as before, so only the file shows where they come from.
    expect(textIn('src/intake/sources/google_contacts.ts')).not.toMatch(/label: ['"`]/);
    const listed = await objectsOf(await quick(contacts, () => ({ totalItems: 1 })));
    const items = listed.ok ? listed.value.items : [];
    expect(items.map((one) => one.key)).toEqual([PEOPLE, GROUPS]);
    for (const { key, label } of items) {
      expect(label).toBe(connectorText(`google_contacts.objects.${key}`));
      expect(label).toBe(en.google_contacts.objects[key]);
      expect(xb.google_contacts.objects[key]).toEqual(expect.any(String));
    }
  });

  it('what an import of a sheet cannot see is told beforehand', () => {
    expect(en.google_sheets.importNote).toBe(
      'If someone moves or deletes rows in the sheet while it is being imported, a row can be missing without a message. Do not edit the sheet during an import, or run the import again afterwards.',
    );
    expect(xb.google_sheets.importNote).toEqual(expect.any(String));
  });
});
