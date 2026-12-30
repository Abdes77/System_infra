// The list of files of the source `airtable`: every attachment of every table, and what is left out
// counted, never dropped without a word. The kit (airtable.test.ts) holds the whole list of the
// made-up Airtable; here are the pages, the sizes, the offsets, what gets lost and the cursors.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeConnection } from '../../../src/connectors/index.ts';
import {
  getIntakeSource,
  SOURCE_LIMITS,
  type SourceErrorCode,
  type SourceFile,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import {
  AIRTABLE,
  type AirtableOptions,
  airtableFake,
  airtableWorld,
  boat,
  clockOfWaits,
  FIELD,
} from './fakes/airtable.ts';
import { type Fault, prepareKit, type StartedSource, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const found = getIntakeSource('airtable');
if (found === undefined) throw new Error('the source airtable is not registered');
const airtable = found;

const { BOAT_YARD, PRIVATE, CLUBHOUSE, BOATS, VISITS, MEMBERS } = AIRTABLE;
const BOATS_KEY = `${BOAT_YARD}:${BOATS}`;
const VISITS_KEY = `${BOAT_YARD}:${VISITS}`;
const MEMBERS_KEY = `${CLUBHOUSE}:${MEMBERS}`;
const BASES_PATH = '/v0/meta/bases';
const BOATS_PATH = `/v0/${BOAT_YARD}/${BOATS}`;
const VISITS_PATH = `/v0/${BOAT_YARD}/${VISITS}`;
const tablesPath = (base: string): string => `/v0/meta/bases/${base}/tables`;

const idsOf = (files: readonly SourceFile[]): string[] => files.map((file) => file.id).sort();
const ALL = airtableFake.files as readonly SourceFile[];
const BOAT_FILES = idsOf(ALL.filter((file) => file.object === BOATS_KEY));
const VISIT_FILES = idsOf(ALL.filter((file) => file.object === VISITS_KEY));
const CLUB_FILE = `${MEMBERS_KEY}:recMember00000001:attClub`;
/** The base of the fake nobody may read is counted in every whole list. */
const PRIVATE_BASE: SourceNotice = { code: 'base_not_readable', count: 1 };

let s: StartedSource;
let open: StartedSource | null = null;
beforeAll(prepareKit, 60_000);
afterEach(async () => {
  await open?.close();
  open = null;
});

async function start(options: AirtableOptions = {}): Promise<StartedSource> {
  await open?.close();
  open = null;
  s = await startSource(airtable, { ...airtableFake, world: () => airtableWorld(options) });
  open = s;
  return s;
}

/** One page, asked as a new run would. */
const ask = async (cursor: string | null) =>
  askSource(await s.open(), 'files', { cursor, params: {} });

async function goodPage(cursor: string | null) {
  const page = await ask(cursor);
  if (!page.ok) throw new Error(`files answers ${page.code}`);
  return page.value;
}

interface Listed {
  files: SourceFile[];
  ids: string[];
  notices: SourceNotice[];
  cursors: string[];
  /** The code that ended the list, if it did not end by itself. */
  code: SourceErrorCode | null;
}

/** The list from `cursor` on; after every page the source is opened anew. */
async function list(
  cursor: string | null = null,
  options: { most?: number; before?: () => void } = {},
): Promise<Listed> {
  const files: SourceFile[] = [];
  const notices: SourceNotice[] = [];
  const cursors: string[] = [];
  let next = cursor;
  let code: SourceErrorCode | null = null;
  do {
    expect(cursors.length).toBeLessThan(options.most ?? 80);
    options.before?.();
    const asked = s.requests.length;
    const page = await ask(next);
    if (!page.ok) {
      code = page.code;
      break;
    }
    expect(s.requests.length - asked).toBeLessThanOrEqual(2);
    expect(page.value.items.length).toBeLessThanOrEqual(SOURCE_LIMITS.pageRows);
    files.push(...page.value.items);
    notices.push(...(page.value.notices ?? []));
    next = page.value.cursor;
    if (next !== null) cursors.push(next);
  } while (next !== null);
  return { files, ids: [...new Set(idsOf(files))], notices, cursors, code };
}

const json = (status: number, body: Json): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const noContent = (): TestReply => ({ status: 204, body: '' });
const at =
  (path: string, reply: () => TestReply): Fault =>
  (req, real) =>
    req.path === path ? reply() : real();
/** Changes the body of the answers to `path`. */
const body =
  (path: string, change: (body: JsonObject) => JsonObject): Fault =>
  async (req, real) => {
    const reply = await real();
    if (req.path !== path || 'hang' in reply || reply.status !== 200) return reply;
    return { ...reply, body: JSON.stringify(change(JSON.parse(reply.body as string))) };
  };
const both =
  (outer: Fault, inner: Fault): Fault =>
  (req, real) =>
    outer(req, async () => inner(req, real));
/** More than the answer limit for the requests `when` picks. */
const heavy =
  (when: (path: string, size: number, offset: string | undefined) => boolean): Fault =>
  async (req, real) => {
    const reply = await real();
    const { pageSize, offset } = req.query;
    // A refusal stays as short as it is.
    if ('hang' in reply || reply.status !== 200) return reply;
    if (!when(req.path, Number(pageSize), offset)) return reply;
    return { ...reply, body: `${reply.body}${' '.repeat(SOURCE_LIMITS.answerBytes)}` };
  };

const attachment = (id: string): JsonObject => ({ id, filename: `${id}.txt`, size: 1 });
const attachments = (of: string, count: number): JsonObject[] =>
  Array.from({ length: count }, (_, i) => attachment(`att${of}x${i}`));
const aRecord = (n: number, fields: JsonObject): JsonObject => ({
  id: boat(n),
  createdTime: '2026-03-02T08:00:00.000Z',
  fields,
});
/** The table of boats holding just these records, paged as asked. */
const boatsAre =
  (records: readonly JsonObject[]): Fault =>
  (req, real) => {
    if (req.path !== BOATS_PATH) return real();
    const start = Number(req.query.offset?.split('/')[1] ?? 0);
    const end = start + Number(req.query.pageSize);
    return json(200, {
      records: records.slice(start, end),
      ...(end < records.length && { offset: `itrMine/${end}` }),
    });
  };

/** Gives the clubhouse a file too, so that a lost boat yard has a base after it with one. */
const clubFile: Fault = both(
  body(tablesPath(CLUBHOUSE), (answer) => ({
    ...answer,
    tables: (answer.tables as JsonObject[]).map((table) => ({
      ...table,
      fields: [
        ...(table.fields as JsonObject[]),
        { id: 'fldClubPapers', name: 'Papers', type: 'multipleAttachments' },
      ],
    })),
  })),
  body(`/v0/${CLUBHOUSE}/${MEMBERS}`, (answer) => ({
    ...answer,
    records: (answer.records as JsonObject[]).map((record) =>
      record.id === 'recMember00000001'
        ? {
            ...record,
            fields: { ...(record.fields as JsonObject), fldClubPapers: [attachment('attClub')] },
          }
        : record,
    ),
  })),
);

/** The requests for records, from the request with the index `from` on: path, size, offset. */
const reads = (path: string, from = 0) =>
  s.requests
    .slice(from)
    .filter((req) => req.path === path)
    .map((req) => ({ size: Number(req.query.pageSize), offset: req.query.offset ?? null }));

describe('files', () => {
  it('gives all of them, stopped after every page and in a changing order', async () => {
    await start({ order: 'changing' });
    const listed = await list();
    expect(listed.code).toBeNull();
    expect(listed.files).toHaveLength(ALL.length);
    expect([...listed.files].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(
      [...ALL].sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    // Four pages of boats and two of visits; a table without attachment fields is not read.
    expect(reads(BOATS_PATH)).toHaveLength(4);
    expect(reads(VISITS_PATH)).toHaveLength(2);
    expect(reads(`/v0/${CLUBHOUSE}/${MEMBERS}`)).toHaveLength(0);
    expect(reads(BOATS_PATH)[0]).toEqual({ size: 100, offset: null });
  });

  it('halves a page with more than 1,000 files until they fit, and loses none', async () => {
    await start();
    s.fault = body(BOATS_PATH, (answer) => ({
      ...answer,
      records: (answer.records as JsonObject[]).map((record) => ({
        ...record,
        fields: { [FIELD.photos]: attachments(record.id as string, 20) },
      })),
    }));
    const listed = await list();
    expect(listed.files).toHaveLength(340 * 20 + VISIT_FILES.length);
    expect(listed.ids).toHaveLength(listed.files.length);
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    expect(reads(BOATS_PATH).slice(0, 2)).toEqual([
      { size: 100, offset: null },
      { size: 50, offset: null },
    ]);
    // A page of exactly 1,000 is given.
    expect(reads(BOATS_PATH).map((read) => read.size)).not.toContain(25);
  }, 60_000);

  it('gives 1,000 of one record that has more, and counts the rest', async () => {
    await start();
    // The only page of its table, so also the last one.
    s.fault = boatsAre([aRecord(1, { [FIELD.photos]: attachments('Big', 1_500) })]);
    const listed = await list();
    expect(listed.code).toBeNull();
    expect(listed.ids).toHaveLength(1_000 + VISIT_FILES.length);
    expect(listed.notices).toEqual([
      PRIVATE_BASE,
      { code: 'files_left_out', object: BOATS_KEY, count: 500 },
    ]);
    expect(reads(BOATS_PATH)).toHaveLength(1);
  });

  it('halves to one record before it leaves files of a record out, and goes on after it', async () => {
    await start();
    s.fault = boatsAre([
      aRecord(1, { [FIELD.photos]: attachments('Big', 1_001) }),
      aRecord(2, { [FIELD.photos]: attachments('Small', 2) }),
    ]);
    const listed = await list();
    expect(listed.ids).toHaveLength(1_000 + 2 + VISIT_FILES.length);
    expect(listed.notices).toEqual([
      PRIVATE_BASE,
      { code: 'files_left_out', object: BOATS_KEY, count: 1 },
    ]);
    expect(reads(BOATS_PATH).map((read) => read.size)).toEqual([100, 50, 25, 12, 6, 3, 1, 1]);
  });

  it('counts an attachment without an id, one too long and a value that is no list', async () => {
    await start();
    s.fault = boatsAre([
      aRecord(1, {
        [FIELD.photos]: [{ filename: 'no id' }, attachment('attGood'), attachment('a'.repeat(500))],
      }),
      aRecord(2, { [FIELD.photos]: 'front.jpg' }),
    ]);
    const listed = await list();
    expect(listed.ids).toEqual([`${BOATS_KEY}:${boat(1)}:attGood`, ...VISIT_FILES]);
    expect(listed.notices).toContainEqual({ code: 'file_broken', object: BOATS_KEY, count: 3 });
  });

  it('counts an attachment field whose id it cannot keep, and takes one of any other form', async () => {
    await start();
    const extra = (id: string) => ({ id, name: 'More', type: 'multipleAttachments' });
    s.fault = both(
      body(tablesPath(BOAT_YARD), (answer) => ({
        ...answer,
        tables: (answer.tables as JsonObject[]).map((table) =>
          table.id === BOATS
            ? {
                ...table,
                fields: [extra('a:b'), extra('f'.repeat(201)), extra('any Other-form')],
              }
            : table,
        ),
      })),
      boatsAre([aRecord(1, { 'any Other-form': [attachment('attOdd')] })]),
    );
    const listed = await list();
    expect(listed.ids).toEqual([`${BOATS_KEY}:${boat(1)}:attOdd`, ...VISIT_FILES]);
    expect(listed.notices).toContainEqual({ code: 'field_broken', count: 2 });
  });

  it('says so when no base is listed at all', async () => {
    await start({ noBases: true });
    expect(await goodPage(null)).toEqual({
      items: [],
      cursor: null,
      notices: [{ code: 'no_bases', count: 1 }],
    });
  });
});

describe('sizes', () => {
  it('asks a page over the answer limit again with half the records, and gets all', async () => {
    await start();
    s.fault = heavy((path, size, offset) => path === BOATS_PATH && !!offset && size > 25);
    const listed = await list();
    expect(listed.ids).toEqual(idsOf(ALL));
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    const asked = reads(BOATS_PATH);
    expect(asked.map((read) => read.size).slice(0, 4)).toEqual([100, 100, 50, 25]);
    // The same place.
    expect(new Set(asked.slice(1, 4).map((read) => read.offset)).size).toBe(1);
    // The next table is asked at the full size.
    expect(reads(VISITS_PATH)[0]?.size).toBe(100);
  });

  it('halves a page that does not come in time', async () => {
    await start();
    s.timeoutMs = 2_000;
    s.fault = (req, real) =>
      req.path === BOATS_PATH && req.query.offset && Number(req.query.pageSize) > 50
        ? { hang: true }
        : real();
    const listed = await list();
    expect(listed.ids).toEqual(idsOf(ALL));
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    expect(reads(BOATS_PATH).map((read) => read.size)).toContain(50);
  }, 30_000);

  const never: [string, Fault, string, number | null][] = [
    ['too large', heavy((path) => path === BOATS_PATH), 'table_too_large', null],
    ['never there', at(BOATS_PATH, () => ({ hang: true })), 'table_unavailable', 1_000],
  ];
  it.each(never)(
    'counts a table that is %s at one record, the next comes',
    async (...of) => {
      const [, fault, code, timeoutMs] = of;
      await start();
      s.timeoutMs = timeoutMs;
      s.fault = fault;
      const listed = await list();
      expect(listed.code).toBeNull();
      expect(listed.ids).toEqual(VISIT_FILES);
      expect(listed.notices).toEqual([PRIVATE_BASE, { code, object: BOATS_KEY, count: 1 }]);
      expect(reads(BOATS_PATH).map((read) => read.size)).toEqual([100, 50, 25, 12, 6, 3, 1]);
    },
    30_000,
  );

  it('does not halve a page the vendor answers with a 5xx', async () => {
    await start();
    s.fault = at(BOATS_PATH, () => json(503, {}));
    const listed = await list();
    expect(listed.ids).toEqual(VISIT_FILES);
    expect(listed.notices).toContainEqual({
      code: 'table_unavailable',
      object: BOATS_KEY,
      count: 1,
    });
    expect(reads(BOATS_PATH)).toHaveLength(1);
  });

  it('reads a table whole again when the offset does not take the smaller size', async () => {
    await start({ offsetPerSize: true });
    s.fault = heavy((path, size, offset) => path === BOATS_PATH && !!offset && size > 50);
    const listed = await list();
    expect(listed.ids).toEqual(idsOf(ALL));
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    const asked = reads(BOATS_PATH);
    // 100, the offset at 100 too large, at 50 refused, then from the first page at 50.
    expect(asked.map((read) => read.size).slice(0, 4)).toEqual([100, 100, 50, 50]);
    expect(asked[3]?.offset).toBeNull();
  });

  it('counts the starts of a table anew for each size, so that no smaller size is left untried', async () => {
    await start({ offsetPerSize: true });
    s.fault = heavy((path, size, offset) => path === BOATS_PATH && !!offset && size > 12);
    const listed = await list();
    expect(listed.ids).toEqual(idsOf(ALL));
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    // Four starts in all, one more than a table may have at the same size.
    const starts = reads(BOATS_PATH).filter((read) => read.offset === null);
    expect(starts.map((read) => read.size)).toEqual([100, 50, 25, 12]);
  });
});

describe('offsets', () => {
  const notIterable = () => json(422, { error: { type: 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE' } });

  it('of the bases: 422 and 400 with one are cursor_expired', async () => {
    await start();
    // The boat yard is taken: its tables, and the offset of the page of bases after it.
    let cursor = (await goodPage(null)).cursor;
    expect(JSON.parse(cursor ?? '').at).toEqual(expect.any(String));
    while (JSON.parse(cursor ?? '').base !== null) {
      cursor = (await goodPage(cursor)).cursor;
    }
    for (const status of [422, 400]) {
      s.fault = at(BASES_PATH, () => json(status, {}));
      const asked = s.requests.length;
      expect(await ask(cursor)).toEqual({ ok: false, code: 'cursor_expired' });
      expect(s.requests.length).toBe(asked + 1);
      expect(await ask(null)).toEqual({ ok: false, code: 'refused' });
    }
  });

  it.each([422, 400])('of a table: %i starts it again from its first page', async (status) => {
    await start();
    let refused = false;
    s.fault = (req, real) => {
      if (refused || req.path !== BOATS_PATH || !req.query.offset) return real();
      refused = true;
      return json(status, {});
    };
    const listed = await list();
    expect(listed.ids).toEqual(idsOf(ALL));
    expect(listed.notices).toEqual([PRIVATE_BASE]);
    expect(reads(BOATS_PATH)[2]).toEqual({ size: 100, offset: null });
  });

  it.each([422, 400])('%i without one, on a first page, leaves the table out', async (status) => {
    await start();
    s.fault = at(BOATS_PATH, () => json(status, {}));
    const listed = await list();
    expect(listed.ids).toEqual(VISIT_FILES);
    expect(listed.notices).toContainEqual({
      code: 'table_not_readable',
      object: BOATS_KEY,
      count: 1,
    });
    expect(reads(BOATS_PATH)).toHaveLength(1);
  });

  it('that always dies: the table is started three times and counted, the next comes', async () => {
    await start();
    s.fault = (req, real) => (req.path === BOATS_PATH && req.query.offset ? notIterable() : real());
    const listed = await list();
    expect(listed.code).toBeNull();
    // What the first pages of the boats gave stays.
    const boats = listed.ids.filter((id) => BOAT_FILES.includes(id));
    expect(listed.ids).toEqual([...boats, ...VISIT_FILES]);
    expect(listed.notices).toEqual([
      PRIVATE_BASE,
      { code: 'table_not_readable', object: BOATS_KEY, count: 1 },
    ]);
    expect(reads(BOATS_PATH).map((read) => read.offset === null)).toEqual([
      true,
      false,
      true,
      false,
      true,
      false,
    ]);
    // The two of the visits.
    expect(reads(VISITS_PATH)).toHaveLength(2);
  });
});

describe('gone', () => {
  const baseLost: [string, () => TestReply, string][] = [
    ['403', () => json(403, {}), 'base_not_readable'],
    ['404', () => json(404, { error: 'NOT_FOUND' }), 'base_not_readable'],
    ['odd', () => json(200, { tables: 'none' }), 'base_not_readable'],
    ['without a body', noContent, 'base_not_readable'],
    ['500', () => json(500, {}), 'base_unavailable'],
    [
      'too large',
      () => ({ ...json(200, {}), body: ' '.repeat(SOURCE_LIMITS.answerBytes + 1) }),
      'base_too_large',
    ],
  ];
  it.each(baseLost)('a base whose tables are %s is counted, the next comes', async (...of) => {
    const [, reply, code] = of;
    await start();
    s.fault = both(at(tablesPath(BOAT_YARD), reply), clubFile);
    const listed = await list();
    expect(listed.ids).toEqual([CLUB_FILE]);
    const count = code === 'base_not_readable' ? 2 : 1;
    expect(listed.notices).toContainEqual({ code, count });
  });

  it('a base of the page that is listed no longer is counted', async () => {
    await start({ basesPerPage: 3 });
    s.fault = clubFile;
    let cursor = (await goodPage(null)).cursor;
    while (JSON.parse(cursor ?? '').base !== null) cursor = (await goodPage(cursor)).cursor;
    s.fault = body(BASES_PATH, (answer) => ({
      ...answer,
      bases: (answer.bases as JsonObject[]).filter((base) => base.id !== CLUBHOUSE),
    }));
    expect((await list(cursor)).notices).toEqual([{ code: 'base_gone', count: 1 }]);
  });

  it('a base that leaves a page of bases with a next one is cursor_expired', async () => {
    await start();
    const aBase = (id: string) => ({ id, name: 'B', permissionLevel: 'read' });
    const bases = (...ids: string[]) =>
      at(BASES_PATH, () => json(200, { bases: ids.map(aBase), offset: 'itrNext' }));
    s.fault = bases(BOAT_YARD, CLUBHOUSE);
    let cursor = (await goodPage(null)).cursor;
    while (JSON.parse(cursor ?? '').base !== null) cursor = (await goodPage(cursor)).cursor;
    s.fault = bases(CLUBHOUSE, PRIVATE);
    expect(await ask(cursor)).toEqual({ ok: false, code: 'cursor_expired' });
  });

  it('a list of bases without a body after the first page is bad_answer', async () => {
    await start();
    let cursor = (await goodPage(null)).cursor;
    while (JSON.parse(cursor ?? '').base !== null) cursor = (await goodPage(cursor)).cursor;
    s.fault = at(BASES_PATH, noContent);
    expect(await ask(cursor)).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('a table that goes between two stages is counted, the next comes', async () => {
    // Requests 1 and 2 are the bases and the tables: the boats are gone when they are asked again.
    await start({ lostTable: { table: BOATS, from: 3 } });
    const listed = await list();
    expect(listed.ids).toEqual(VISIT_FILES);
    expect(listed.notices).toEqual([
      PRIVATE_BASE,
      { code: 'table_not_readable', object: BOATS_KEY, count: 1 },
    ]);
    expect(reads(BOATS_PATH)).toHaveLength(0);
  });

  /** What a second look at the tables of a base may answer. */
  const schemaLost: [string, () => TestReply, string][] = [
    ['403', () => json(403, {}), 'table_not_readable'],
    ['404', () => json(404, { error: 'NOT_FOUND' }), 'table_not_readable'],
    ['without a body', noContent, 'table_not_readable'],
    ['odd', () => json(200, { tables: 'none' }), 'table_not_readable'],
    ['without the fields', () => json(200, { tables: [{ id: BOATS }] }), 'table_not_readable'],
    ['500', () => json(500, {}), 'table_unavailable'],
    [
      'too large',
      () => ({ ...json(200, {}), body: ' '.repeat(SOURCE_LIMITS.answerBytes + 1) }),
      'table_too_large',
    ],
  ];
  it.each(schemaLost)('the tables asked again being %s leaves each table out', async (...of) => {
    const [, reply, code] = of;
    await start();
    const first = await goodPage(null);
    s.fault = both(at(tablesPath(BOAT_YARD), reply), clubFile);
    const listed = await list(first.cursor);
    expect(listed.ids).toEqual([CLUB_FILE]);
    expect(listed.notices).toEqual([
      { code, object: BOATS_KEY, count: 1 },
      { code, object: VISITS_KEY, count: 1 },
    ]);
  });

  it('a base, or the tables asked again, that never comes in time is counted, the next comes', async () => {
    const slow = both(
      at(tablesPath(BOAT_YARD), () => ({ hang: true })),
      clubFile,
    );
    await start();
    s.timeoutMs = 1_000;
    s.fault = slow;
    const base = await list();
    expect(base.ids).toEqual([CLUB_FILE]);
    expect(base.notices).toContainEqual({ code: 'base_unavailable', count: 1 });

    await start();
    const first = await goodPage(null);
    s.timeoutMs = 1_000;
    s.fault = slow;
    const tables = await list(first.cursor);
    expect(tables.ids).toEqual([CLUB_FILE]);
    expect(tables.notices).toEqual([
      { code: 'table_unavailable', object: BOATS_KEY, count: 1 },
      { code: 'table_unavailable', object: VISITS_KEY, count: 1 },
    ]);
  }, 30_000);

  it('a table whose fields are no list is counted while its base is listed, the next comes', async () => {
    await start();
    s.fault = body(tablesPath(BOAT_YARD), (answer) => ({
      ...answer,
      tables: (answer.tables as JsonObject[]).map((table) =>
        table.id === BOATS ? { ...table, fields: 'none' } : table,
      ),
    }));
    const listed = await list();
    expect(listed.ids).toEqual(VISIT_FILES);
    expect(listed.notices).toEqual([PRIVATE_BASE, { code: 'table_not_readable', count: 1 }]);
    expect(reads(BOATS_PATH)).toHaveLength(0);
  });

  const pageLost: [string, () => TestReply, string][] = [
    ['403', () => json(403, {}), 'table_not_readable'],
    ['404', () => json(404, { error: 'NOT_FOUND' }), 'table_not_readable'],
    ['500', () => json(500, {}), 'table_unavailable'],
    ['without a body', noContent, 'table_not_readable'],
    ['no list', () => json(200, { records: 'none' }), 'table_not_readable'],
    [
      'a record without an id',
      () => json(200, { records: [{ fields: {} }] }),
      'table_not_readable',
    ],
    [
      'a record without fields',
      () => json(200, { records: [{ id: boat(1) }] }),
      'table_not_readable',
    ],
    [
      'more records than asked',
      () => json(200, { records: Array.from({ length: 101 }, (_, n) => aRecord(n + 1, {})) }),
      'table_not_readable',
    ],
  ];
  it.each(pageLost)('a page that is %s leaves the table out, first or later', async (...of) => {
    const [, reply, code] = of;
    for (const later of [false, true]) {
      await start();
      s.fault = (req, real) =>
        req.path === BOATS_PATH && (!later || req.query.offset) ? reply() : real();
      const listed = await list();
      expect(listed.code).toBeNull();
      expect(listed.ids).toEqual(expect.arrayContaining(VISIT_FILES));
      if (!later) expect(listed.ids).toEqual(VISIT_FILES);
      expect(listed.notices).toEqual([PRIVATE_BASE, { code, object: BOATS_KEY, count: 1 }]);
      expect(reads(BOATS_PATH)).toHaveLength(later ? 2 : 1);
    }
  });

  it('a page whose offset is the one just used leaves the table out', async () => {
    await start();
    s.fault = at(BOATS_PATH, () => json(200, { records: [], offset: 'itrSame' }));
    const listed = await list();
    expect(listed.ids).toEqual(VISIT_FILES);
    expect(listed.notices).toContainEqual({
      code: 'table_not_readable',
      object: BOATS_KEY,
      count: 1,
    });
    expect(reads(BOATS_PATH)).toHaveLength(2);
  });

  it('what is about the whole connection ends the question at every stage', async () => {
    await start();
    // The boat yard taken; the boats begun; then the next base.
    const afterBase = (await goodPage(null)).cursor;
    const inTable = (await goodPage(afterBase)).cursor;
    let nextBase = inTable;
    while (JSON.parse(nextBase ?? '').base !== null) nextBase = (await goodPage(nextBase)).cursor;
    const stages = [
      [null, BASES_PATH],
      [null, tablesPath(BOAT_YARD)],
      [afterBase, tablesPath(BOAT_YARD)],
      [afterBase, BOATS_PATH],
      [inTable, BOATS_PATH],
      [nextBase, BASES_PATH],
    ] as const;
    // 401 last: after it the sign-in is not used any more.
    for (const [status, code] of [
      [429, 'rate_limited'],
      [401, 'signed_out'],
    ] as const) {
      for (const [cursor, path] of status === 401 ? stages.slice(0, 1) : stages) {
        s.fault = at(path, () => json(status, {}));
        expect(await ask(cursor)).toEqual({ ok: false, code });
      }
    }
    await start();
    const cursor = (await goodPage(null)).cursor;
    s.fault = async (req, real) => {
      if (req.path === tablesPath(BOAT_YARD)) {
        await removeConnection(s.db, s.actor, s.connectionId);
      }
      return real();
    };
    expect(await ask(cursor)).toEqual({ ok: false, code: 'connection_off' });
  });

  it('a refusal of the list of bases ends the question with its code', async () => {
    await start();
    for (const [status, code] of [
      [403, 'not_allowed'],
      [404, 'not_found'],
    ] as const) {
      s.fault = at(BASES_PATH, () => json(status, {}));
      expect(await ask(null)).toEqual({ ok: false, code });
    }
  });
});

describe('cursors', () => {
  const place = {
    at: null,
    left: [],
    base: BOAT_YARD as string,
    tables: [] as string[],
    table: BOATS as string,
    fields: [FIELD.photos],
    row: null as string | null,
    size: 100,
    tries: 0,
  };
  const written = (more: Partial<typeof place> & { n?: number } = {}) =>
    JSON.stringify({ n: 1, ...place, ...more });

  it('counts its pages, and ends a list over 200,000 of them with bad_answer', async () => {
    await start();
    expect(JSON.parse((await goodPage(written({ n: 199_999 }))).cursor ?? '').n).toBe(200_000);
    expect(await ask(written({ n: 200_000 }))).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('ends a table whose two offsets take turns', async () => {
    await start();
    s.fault = (req, real) =>
      req.path === BOATS_PATH
        ? json(200, { records: [], offset: req.query.offset === 'itrA' ? 'itrB' : 'itrA' })
        : real();
    const listed = await list(written({ n: 199_990, row: 'itrA' }));
    expect(listed.code).toBe('bad_answer');
    expect(listed.cursors).toHaveLength(10);
  });

  it('holds ids and offsets only, no name of the customer', async () => {
    for (const perPage of [1, 3]) {
      await start({ basesPerPage: perPage });
      const listed = await list();
      expect(listed.ids).toEqual(idsOf(ALL));
      expect(listed.cursors.length).toBeGreaterThan(5);
      for (const cursor of listed.cursors) {
        // Names that no id of the made-up Airtable has in it.
        expect(cursor).not.toMatch(/Boat yard|🏠|Club |Maja|Last washed|\.jpg|\.pdf|"Private"/);
      }
    }
  });

  it('measures the text as it is written: 65,536 characters and no more', async () => {
    await start();
    const aBase = (id: string) => ({ id, name: 'B', permissionLevel: 'read' });
    /** Ids of other bases that make the cursor of files exactly `length` long. */
    const others = (length: number): string[] => {
      const id = (i: number, chars: number) => `app${String(i).padStart(chars - 3, '0')}`;
      const size = (left: string[]) =>
        written({ left, tables: [VISITS], fields: null } as never).length;
      const left: string[] = [];
      while (size(left) + 2 * 66 < length) left.push(id(left.length, 63));
      // What is left is one or two ids, each with its quotes and comma.
      const rest = length - size(left) - 6;
      left.push(id(left.length, Math.floor(rest / 2)), id(left.length + 1, Math.ceil(rest / 2)));
      expect(size(left)).toBe(length);
      return left;
    };
    for (const length of [65_535, 65_536, 65_537]) {
      const bases = [BOAT_YARD, ...others(length)].map(aBase);
      s.fault = at(BASES_PATH, () => json(200, { bases }));
      const answer = await ask(null);
      if (length > SOURCE_LIMITS.cursorChars) {
        expect(answer).toEqual({ ok: false, code: 'bad_answer' });
        // The source refuses it itself, before the runner would.
        const own = await airtable.files?.(
          {
            connector: 'airtable_signin',
            now: new Date(),
            call: async (operation) => ({
              ok: true,
              value: {
                rows:
                  operation === 'import_bases'
                    ? bases
                    : [
                        { id: BOATS, fields: [{ id: FIELD.photos, type: 'multipleAttachments' }] },
                        { id: VISITS, fields: [{ id: FIELD.papers, type: 'multipleAttachments' }] },
                      ],
              },
            }),
          },
          { cursor: null, params: {} },
        );
        expect(own).toEqual({ ok: false, code: 'bad_answer' });
      } else {
        expect(answer.ok && answer.value.cursor?.length).toBe(length);
      }
    }
  });

  it('takes no cursor it did not write, and asks nothing for one', async () => {
    await start();
    const cursors = [
      'x',
      '{}',
      // One of the list of objects.
      JSON.stringify({ n: 1, at: null, left: [CLUBHOUSE] }),
      written({ n: 0 }),
      written({ base: '../x' }),
      written({ table: `${BOATS}/x` }),
      written({ fields: [] }),
      written({ fields: ['a:b'] }),
      written({ row: '{{secret:token}}' }),
      written({ size: 0 }),
      written({ size: 101 }),
      written({ tries: 3 }),
      written({ base: null as never }),
      written({ table: null as never }),
      written({ fields: null as never, row: 'itrA' }),
      written({ base: null, table: null, fields: null, tables: [], left: [] } as never),
      written({ base: null, table: null, fields: null, tables: [BOATS], left: null } as never),
      JSON.stringify({ n: 1, ...place, name: 'x' }),
    ];
    for (const cursor of cursors) {
      expect(await ask(cursor)).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(s.requests).toHaveLength(0);
  });
});

describe('pace', () => {
  // `askSource` neither waits nor says that one should (run.ts, closed to this step), so the pages of
  // `files` may follow at once. TIMPVW must wait `maxCalls` times `minIntervalMs` (1 s) before the
  // next page. When the runner paces lists itself, this turns round: with `perSecond: 5` the loop
  // without a wait of its own is then not refused.
  it('known gap: files without a wait passes five a second (turn round when repaired)', async () => {
    await start({ perSecond: 5, clock: clockOfWaits(() => s) });
    expect((await list()).code).toBe('rate_limited');

    await start({ perSecond: 5, clock: clockOfWaits(() => s) });
    const { maxCalls, minIntervalMs } = airtable.pace;
    const paced = await list(null, { before: () => s.clock.advance(maxCalls * minIntervalMs) });
    expect(paced.code).toBeNull();
    expect(paced.ids).toEqual(idsOf(ALL));
  });
});
