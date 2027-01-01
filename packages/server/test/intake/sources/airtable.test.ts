// The source `airtable` against the made-up Airtable of fakes/airtable.ts: every case of the kit
// (KIMP20 to KIMP22) for the sign-in and for the pasted token, then what the source decides itself:
// which tables there are, what a lost base or table is, the offsets, the limits and its own cursors.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeConnection } from '../../../src/connectors/index.ts';
import { sha256Hex } from '../../../src/hash.ts';
import {
  getIntakeSource,
  type ReadState,
  SOURCE_LIMITS,
  type SourceField,
} from '../../../src/intake/sources/index.ts';
import { askSource, openSource, type SourceQuestions } from '../../../src/intake/sources/run.ts';
import { SOURCE_CASES } from './cases.ts';
import { EXTRA_CASES } from './cases-extra.ts';
import {
  AIRTABLE,
  type AirtableOptions,
  airtableFake,
  airtableWorld,
  boat,
  clockOfWaits,
  FIELD,
} from './fakes/airtable.ts';
import {
  type Fault,
  Figures,
  faults,
  prepareKit,
  runCase,
  type SourceFake,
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

const found = getIntakeSource('airtable');
if (found === undefined) throw new Error('the source airtable is not registered');
const airtable = found;

sourceCases(airtable, airtableFake);

// ---------- small ways to ask ----------

const { BOAT_YARD, PRIVATE, CLUBHOUSE, BOATS, VISITS, ODDITIES, MEMBERS } = AIRTABLE;
const key = (base: string, table: string): string => `${base}:${table}`;
const BOATS_KEY = key(BOAT_YARD, BOATS);
const VISITS_KEY = key(BOAT_YARD, VISITS);
const ODDITIES_KEY = key(BOAT_YARD, ODDITIES);
const MEMBERS_KEY = key(CLUBHOUSE, MEMBERS);
const ALL_KEYS = [BOATS_KEY, VISITS_KEY, ODDITIES_KEY, MEMBERS_KEY];

let s: StartedSource;
let open: StartedSource | null = null;
beforeAll(prepareKit, 60_000);
afterEach(async () => {
  await open?.close();
  open = null;
});

/** A started source on a world with these options; the one before it is closed. */
async function start(
  options: AirtableOptions = {},
  from: SourceFake = airtableFake,
): Promise<StartedSource> {
  await open?.close();
  open = null;
  s = await startSource(airtable, { ...from, world: () => airtableWorld(options) });
  open = s;
  return s;
}

async function ask<K extends 'account' | 'objects' | 'fields' | 'files'>(
  what: K,
  cursor: string | null = null,
  object?: string,
) {
  const q = { cursor, params: {}, ...(object !== undefined && { object }) };
  return askSource(await s.open(), what, q as SourceQuestions[K]['query']);
}

/** The answer of the list of objects, refusals included. */
const objectsAsked = async (cursor: string) =>
  askSource(await s.open(), 'objects', { cursor, params: {} });

async function objectsPage(cursor: string | null = null) {
  const page = await ask('objects', cursor);
  if (!page.ok) throw new Error(`objects answers ${page.code}`);
  return page.value;
}

/** Every page of the list of objects, from `cursor` on. */
async function allObjects(cursor: string | null = null) {
  const pages = [await objectsPage(cursor)];
  for (let next = pages[0]?.cursor ?? null; next !== null; next = pages.at(-1)?.cursor ?? null) {
    expect(pages.length).toBeLessThan(30);
    pages.push(await objectsPage(next));
  }
  return {
    pages,
    keys: pages.flatMap((page) => page.items.map((item) => item.key)),
    notices: pages.flatMap((page) => page.notices ?? []),
  };
}

async function page(
  object: string,
  q: { cursor?: string | null; size?: number; fields?: SourceField[] } = {},
) {
  const fields = q.fields ?? (await s.fields(object));
  return s.page(await s.open(), { object, ...q, fields });
}

const json = (status: number, body: Json): TestReply => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
/** A 404 as the page of errors of Airtable allows it for what was deleted. */
const NOT_FOUND = json(404, { error: 'NOT_FOUND' });
const NOT_ITERABLE = { error: { type: 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE' } };

const tablesPath = (base: string): string => `/v0/meta/bases/${base}/tables`;
const recordsPath = (base: string, table: string): string => `/v0/${base}/${table}`;
const BASES_PATH = '/v0/meta/bases';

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
const basesAnswer = (bases: JsonObject[], offset?: string): TestReply =>
  json(200, { bases, ...(offset !== undefined && { offset }) });
const aBase = (id: string, name = 'B'): JsonObject => ({ id, name, permissionLevel: 'read' });

const paths = (from = 0): string[] => s.requests.slice(from).map((r) => r.path);

/** A state from which a read goes on with this size. */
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

const fakeObject = (object: string) => {
  const one = airtableFake.objects.find((o) => o.key === object);
  if (one === undefined) throw new Error(`the fake has no ${object}`);
  return one;
};

/** A whole read of an object: every row once. */
async function readsWhole(object: string, options: Parameters<StartedSource['drive']>[1] = {}) {
  const d = await s.drive(object, options);
  expect(d.end.state).toBe('done');
  const ids = d.log.map((row) => row.id);
  expect([...ids].sort()).toEqual(
    fakeObject(object)
      .rows.map((row) => row.id)
      .sort(),
  );
  return d;
}

// ---------- the source ----------

describe('registered', () => {
  it('with both entries, behind its feature, without params, pipelines, users or bytes', () => {
    expect(airtable).toMatchObject({
      key: 'airtable',
      feature: 'intake.airtable',
      connectors: ['airtable_signin', 'airtable'],
      kind: 'sheet',
      operations: ['import_account', 'import_bases', 'import_tables', 'import_page'],
      params: [],
      pace: { minIntervalMs: 500, pageSize: 100, maxCalls: 2, timeoutMs: 6_000 },
    });
    for (const member of ['pipelines', 'users', 'file'] as const) {
      expect(airtable[member]).toBeUndefined();
    }
  });

  it('names the account by its id and nothing else', async () => {
    await start();
    expect(await ask('account')).toEqual({
      ok: true,
      value: { id: airtableFake.account.id, label: null },
    });
  });
});

describe('objects', () => {
  it('gives one base a page with two calls, and counts the base it may not read', async () => {
    await start();
    const { pages } = await allObjects();
    const item = (base: string, table: string, label: string) => ({
      key: key(base, table),
      label,
      idField: 'id',
      count: null,
      changes: 'full',
    });
    expect(pages.map((one) => one.items)).toEqual([
      [
        item(BOAT_YARD, BOATS, 'Boat yard: Boats'),
        item(BOAT_YARD, VISITS, 'Boat yard: Visits'),
        item(BOAT_YARD, ODDITIES, 'Boat yard: Oddities'),
      ],
      [item(CLUBHOUSE, MEMBERS, 'Club "house" 🏠: Members')],
    ]);
    expect(pages[0]?.notices).toEqual([{ code: 'base_not_readable', count: 1 }]);
    expect(pages[1]?.notices).toBeUndefined();
    expect(paths()).toEqual([BASES_PATH, tablesPath(BOAT_YARD), BASES_PATH, tablesPath(CLUBHOUSE)]);
  });

  it('asks the same page of bases again for the rest of it, and holds no name in a cursor', async () => {
    await start({ basesPerPage: 3 });
    const { pages, keys } = await allObjects();
    expect(keys).toEqual(ALL_KEYS);
    expect(JSON.parse(pages[0]?.cursor ?? '')).toEqual({ n: 1, at: null, left: [CLUBHOUSE] });
    for (const perPage of [1, 2, 3]) {
      await start({ basesPerPage: perPage });
      const all = await allObjects();
      expect(all.keys).toEqual(ALL_KEYS);
      expect(all.notices).toEqual([{ code: 'base_not_readable', count: 1 }]);
      for (const { cursor } of all.pages) {
        // Names, not ids: an offset of the vendor ends in the id of a base.
        expect(cursor ?? '').not.toMatch(/Boat yard|🏠|Boats|Visits|Oddities|Members|"Private"/);
      }
    }
  });

  it('leaves out a base whose tables are 403 or 404, counts it and goes on', async () => {
    await start({ hiddenBase: BOAT_YARD });
    const hidden = await allObjects();
    expect(hidden.keys).toEqual([MEMBERS_KEY]);
    expect(hidden.notices).toEqual([{ code: 'base_not_readable', count: 2 }]);
    await start();
    s.fault = at(tablesPath(BOAT_YARD), () => NOT_FOUND);
    const gone = await allObjects();
    expect(gone.keys).toEqual([MEMBERS_KEY]);
    expect(gone.notices).toEqual([{ code: 'base_not_readable', count: 2 }]);
  });

  it('leaves out a base whose schema is over the answer limit, and counts it', async () => {
    await start();
    s.fault = async (req, real) => {
      const reply = await real();
      if (req.path !== tablesPath(BOAT_YARD) || 'hang' in reply) return reply;
      return { ...reply, body: `${reply.body}${' '.repeat(SOURCE_LIMITS.answerBytes)}` };
    };
    const all = await allObjects();
    expect(all.keys).toEqual([MEMBERS_KEY]);
    expect(all.notices).toContainEqual({ code: 'base_too_large', count: 1 });
  });

  it('counts a base of the page that is listed no longer, or may be read no longer', async () => {
    await start({ basesPerPage: 3 });
    const first = await objectsPage();
    s.fault = body(BASES_PATH, (answer) => ({
      ...answer,
      bases: (answer.bases as JsonObject[]).filter((base) => base.id !== CLUBHOUSE),
    }));
    expect(await objectsPage(first.cursor)).toEqual({
      items: [],
      cursor: null,
      notices: [{ code: 'base_gone', count: 1 }],
    });
    s.fault = body(BASES_PATH, (answer) => ({
      ...answer,
      bases: (answer.bases as JsonObject[]).map((base) => ({ ...base, permissionLevel: 'none' })),
    }));
    expect((await objectsPage(first.cursor)).notices).toEqual([
      { code: 'base_not_readable', count: 1 },
    ]);
  });

  it('says so when no base is listed at all', async () => {
    await start({ noBases: true });
    const none = { items: [], cursor: null, notices: [{ code: 'no_bases', count: 1 }] };
    expect(await objectsPage()).toEqual(none);
    s.fault = faults.empty(204);
    expect(await objectsPage()).toEqual(none);
  });

  it('ends with the code of any refusal of the bases', async () => {
    await start();
    // 401 last: after it the sign-in is not used any more.
    for (const [status, code] of [
      [403, 'not_allowed'],
      [404, 'not_found'],
      [429, 'rate_limited'],
      [401, 'signed_out'],
    ] as const) {
      s.fault = at(BASES_PATH, () => json(status, {}));
      expect(await ask('objects')).toEqual({ ok: false, code });
    }
  });

  const odd: [string, () => TestReply, string][] = [
    ['422', () => json(422, {}), 'base_not_readable'],
    ['no body', () => ({ status: 204, body: '' }), 'base_not_readable'],
    ['a table id of another form', () => json(200, { tables: [{ id: 'x' }] }), 'base_not_readable'],
    ['500', () => json(500, {}), 'base_unavailable'],
  ];
  it.each(odd)('a base answering %s is left out and counted, the next one comes', async (...of) => {
    const [, reply, code] = of;
    await start();
    s.fault = at(tablesPath(BOAT_YARD), reply);
    const all = await allObjects();
    expect(all.keys).toEqual([MEMBERS_KEY]);
    // The base that may not be read at all is counted beside it.
    expect(all.notices).toContainEqual({ code, count: code === 'base_not_readable' ? 2 : 1 });
  });

  it('a base whose schema never comes is left out and counted, the next one comes', async () => {
    await start();
    s.timeoutMs = 2_000;
    s.fault = at(tablesPath(BOAT_YARD), () => ({ hang: true }));
    const all = await allObjects();
    expect(all.keys).toEqual([MEMBERS_KEY]);
    expect(all.notices).toContainEqual({ code: 'base_unavailable', count: 1 });
  });

  it('a base with more tables than a page may hold is counted, the next one comes', async () => {
    await start();
    const tables = Array.from({ length: SOURCE_LIMITS.pageRows + 1 }, (_, i) => ({
      id: `tbl${i}`,
      name: 'T',
    }));
    s.fault = at(tablesPath(BOAT_YARD), () => json(200, { tables }));
    const all = await allObjects();
    expect(all.keys).toEqual([MEMBERS_KEY]);
    expect(all.notices).toContainEqual({ code: 'base_too_large', count: 1 });
  });

  it('ends with a code that is about the whole connection', async () => {
    await start();
    // 401 last: after it the sign-in is not used any more.
    for (const [status, code] of [
      [429, 'rate_limited'],
      [401, 'signed_out'],
    ] as const) {
      s.fault = at(tablesPath(BOAT_YARD), () => json(status, {}));
      expect(await ask('objects')).toEqual({ ok: false, code });
    }
    await start();
    s.fault = async (req, real) => {
      if (req.path === BASES_PATH) await removeConnection(s.db, s.actor, s.connectionId);
      return real();
    };
    expect(await ask('objects')).toEqual({ ok: false, code: 'connection_off' });
  });

  it('is cursor_expired when a base left a page of bases that has a next one', async () => {
    // Without the first base of a page, the first one of the next page moves up into it.
    await start();
    const two = [aBase(BOAT_YARD), aBase(CLUBHOUSE)];
    s.fault = at(BASES_PATH, () => basesAnswer(two, 'itrNext'));
    const page = await objectsPage();
    expect(JSON.parse(page.cursor ?? '')).toEqual({
      n: 1,
      at: null,
      left: [CLUBHOUSE],
      // Of its two bases, in whatever order.
      page: sha256Hex([BOAT_YARD, CLUBHOUSE].sort().join()),
    });
    s.fault = at(BASES_PATH, () => basesAnswer([aBase(CLUBHOUSE), aBase(PRIVATE)], 'itrNext2'));
    expect(await ask('objects', page.cursor)).toEqual({ ok: false, code: 'cursor_expired' });
    s.fault = at(BASES_PATH, () => basesAnswer(two, 'itrNext'));
    expect(JSON.parse((await objectsPage(page.cursor)).cursor ?? '')).toEqual({
      n: 2,
      at: 'itrNext',
      left: null,
    });
  });

  it('is cursor_expired also when a base leaves after several pages of the same bases', async () => {
    await start();
    const third = 'appThird000000009';
    const three = [aBase(BOAT_YARD), aBase(CLUBHOUSE), aBase(third)];
    s.fault = at(BASES_PATH, () => basesAnswer(three, 'itrNext'));
    const second = await objectsPage((await objectsPage()).cursor);
    expect(second.items.map((item) => item.key)).toEqual([MEMBERS_KEY]);
    expect(JSON.parse(second.cursor ?? '')).toEqual({
      n: 2,
      at: null,
      left: [third],
      page: sha256Hex([BOAT_YARD, CLUBHOUSE, third].sort().join()),
    });
    const moved = [...three.slice(1), aBase(PRIVATE)];
    s.fault = at(BASES_PATH, () => basesAnswer(moved, 'itrNext2'));
    expect(await ask('objects', second.cursor)).toEqual({ ok: false, code: 'cursor_expired' });
  });

  it.each(['signed_out', 'connection_off', 'rate_limited', 'quota_spent'] as const)(
    'ends with %s of the tables of a base, however the call says it',
    async (code) => {
      // Asked of the source itself, as each code can come of a status or of the vendor's word.
      const ctx: Parameters<typeof airtable.objects>[0] = {
        connector: 'airtable_signin',
        now: new Date(),
        call: async (operation) =>
          operation === 'import_bases'
            ? { ok: true, value: { rows: [aBase(BOAT_YARD), aBase(CLUBHOUSE)] } }
            : { ok: false, code },
      };
      expect(await airtable.objects(ctx, { cursor: null, params: {} })).toEqual({
        ok: false,
        code,
      });
    },
  );

  it('does not end a list quietly on an answer without a body after its first page', async () => {
    await start();
    const first = await objectsPage();
    s.fault = faults.empty(204);
    expect(await ask('objects', first.cursor)).toEqual({ ok: false, code: 'bad_answer' });
  });
});

describe('fields', () => {
  it('asks once and gives the columns, what they refer to and what was left out', async () => {
    await start();
    const answer = await ask('fields', null, VISITS_KEY);
    if (!answer.ok) throw new Error(answer.code);
    const { items, cursor, notices } = answer.value;
    expect(cursor).toBeNull();
    expect(items.map((field) => field.column)).toEqual(fakeObject(VISITS_KEY).columns);
    expect(items.find((field) => field.key === FIELD.boat)?.refersTo).toBe(BOATS_KEY);
    expect(notices).toContainEqual({ code: 'field_left_out', count: 2 });
    expect(notices).toContainEqual({ code: 'field_broken', count: 1 });
    expect(notices).toContainEqual({ code: 'field_unknown', column: 'Mood', count: 1 });
    expect(paths()).toEqual([tablesPath(BOAT_YARD)]);
  });

  it('answers not_found for a table that its base does not have', async () => {
    await start();
    expect(await ask('fields', null, key(CLUBHOUSE, BOATS))).toEqual({
      ok: false,
      code: 'not_found',
    });
  });

  it('asks nothing for a key of another form, and neither does read', async () => {
    await start();
    const keys = [
      BOAT_YARD,
      `${BOAT_YARD}:`,
      `${BOATS_KEY}:x`,
      `${BOATS}:${BOAT_YARD}`,
      `${BOAT_YARD}/x:${BOATS}`,
      `app:${BOATS}`,
      `app${'a'.repeat(61)}:${BOATS}`,
    ];
    for (const object of keys) {
      expect(await ask('fields', null, object)).toEqual({ ok: false, code: 'not_found' });
      expect(await page(object, { fields: [] })).toEqual({ ok: false, code: 'not_found' });
    }
    expect(s.requests).toHaveLength(0);
  });

  it('has one page only, and no answer without a body is a table that is gone', async () => {
    await start();
    expect(await ask('fields', 'x', BOATS_KEY)).toEqual({ ok: false, code: 'cursor_expired' });
    s.fault = faults.empty(204);
    expect(await ask('fields', null, BOATS_KEY)).toEqual({ ok: false, code: 'bad_answer' });
  });
});

describe('rows', () => {
  const boats = recordsPath(BOAT_YARD, BOATS);

  it('asks for 100 records by field id and goes on with the offset as it came', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    const first = await page(BOATS_KEY, { fields, size: 1_000 });
    if (!first.ok) throw new Error(first.code);
    const { cursor } = first.value.page;
    expect(cursor).toMatch(/^itr\w+\/rec\w+$/);
    await page(BOATS_KEY, { fields, cursor, size: 7 });
    const [one, two] = s.requests.filter((r) => r.path === boats).map((r) => r.query);
    expect(one).toEqual({ pageSize: '100', returnFieldsByFieldId: 'true' });
    expect(two).toEqual({ pageSize: '7', returnFieldsByFieldId: 'true', offset: cursor });
  });

  it('keeps its columns when a field goes or comes during the read, and tells no time', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    s.world.addField(BOATS_KEY);
    s.fault = body(boats, (answer) => ({
      ...answer,
      records: (answer.records as JsonObject[]).map((record) => {
        const { [FIELD.boatName]: _gone, ...left } = record.fields as JsonObject;
        return { ...record, fields: left };
      }),
    }));
    const d = await readsWhole(BOATS_KEY, { fields, since: { at: '2026-03-02T12:00:00.000Z' } });
    expect(d.notices).toEqual([]);
    for (const row of d.rows.values()) {
      expect(row.cells.get('Name')).toBeNull();
      expect(row.changedAt).toBeNull();
    }
    expect(d.raw[0]?.table.columns).toEqual(fakeObject(BOATS_KEY).columns);
    for (const r of s.requests) {
      expect(Object.keys(r.query)).not.toContain('filterByFormula');
    }
  });

  it('keeps the cells of the first page when their field is gone on the second', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    s.fault = async (req, real) => {
      const reply = await real();
      if (req.path !== boats || req.query.offset === undefined || 'hang' in reply) return reply;
      const answer = JSON.parse(reply.body as string) as { records: { fields: JsonObject }[] };
      for (const record of answer.records) delete record.fields[FIELD.boatName];
      return { ...reply, body: JSON.stringify(answer) };
    };
    const d = await readsWhole(BOATS_KEY, { fields });
    expect(d.pages).toBeGreaterThan(1);
    expect(d.notices).toEqual([]);
    const names = d.raw.map(({ ids, table }) => {
      const column = table.columns.indexOf('Name');
      // The boat that never had anything in it.
      return table.rows.flatMap((row, i) => (ids[i] === boat(131) ? [] : [row[column]]));
    });
    expect(names[0]?.every((name) => typeof name === 'string' && name !== '')).toBe(true);
    expect(
      names
        .slice(1)
        .flat()
        .every((name) => name === null),
    ).toBe(true);
    for (const { table } of d.raw) {
      expect(table.columns).toEqual(fields.map((field) => field.column));
    }
  });

  it('costs with names of 8,000 characters and notices in every cell about what short ones do', async () => {
    // By the token: with a sign-in the call cleans every text of the answer by itself, which takes
    // seconds of its own whatever the names are, and would hide what is measured here.
    await start({}, { ...airtableFake, entries: [...airtableFake.entries].reverse() });
    const cost = async (chars: number): Promise<number> => {
      const fields: SourceField[] = Array.from({ length: 498 }, (_, i) => {
        const name = `${i} `.padEnd(chars, 'n');
        return { key: `fld${i}`, column: name, label: name, custom: true, type: 'number' };
      });
      const value: Json = [{ error: '#ERROR!' }, { state: 'loading' }, 'x'];
      const cells = Object.fromEntries(fields.map((field) => [field.key, value]));
      const records = Array.from({ length: 100 }, (_, i) => ({ id: boat(i + 1), fields: cells }));
      const reply = json(200, { records });
      s.fault = at(boats, () => reply);
      const before = process.cpuUsage();
      const read = await page(BOATS_KEY, { fields });
      const { user, system } = process.cpuUsage(before);
      if (!read.ok) throw new Error(read.code);
      const notices = read.value.page.notices ?? [];
      expect(notices.reduce((sum, notice) => sum + notice.count, 0)).toBe(498 * 100 * 3);
      return (user + system) / 1_000;
    };
    // The first one also pays for what is made once.
    await cost(8);
    // A busy machine adds to one reading: the least of three short ones, and of up to three long ones while
    // they are over the limit.
    const short = Math.min(await cost(8), await cost(8), await cost(8));
    let long = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 3 && long - short >= 1_000; round += 1) {
      long = Math.min(long, await cost(8_000));
    }
    expect(long - short).toBeLessThan(1_000);
  });

  it('adds the notices of a page up, and keeps them within what a page may have', async () => {
    await start();
    const fields: SourceField[] = Array.from({ length: 500 }, (_, i) => ({
      key: `fld${i}`,
      column: `c${i}`,
      label: `c${i}`,
      custom: true,
      type: 'number',
    }));
    const values: Json[] = [{ error: '#ERROR!' }, { state: 'loading' }, 'text'];
    s.fault = at(boats, () =>
      json(200, {
        records: values.map((value, n) => ({
          id: boat(n + 1),
          createdTime: '2026-03-02T08:00:00.000Z',
          fields: Object.fromEntries(fields.map((field) => [field.key, value])),
        })),
      }),
    );
    const read = await page(BOATS_KEY, { fields });
    if (!read.ok) throw new Error(read.code);
    const notices = read.value.page.notices ?? [];
    expect(notices.length).toBeLessThanOrEqual(SOURCE_LIMITS.pageRows);
    for (const code of ['error_cells', 'ai_not_ready', 'odd_cells']) {
      const counted = notices.filter((notice) => notice.code === code);
      expect(counted.reduce((sum, notice) => sum + notice.count, 0)).toBe(500);
    }
  });

  it('is bad_answer for a record it cannot read, and for more records than asked', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    const record = { id: boat(1), createdTime: '2026-03-02T08:00:00.000Z', fields: {} };
    const answers: Json[] = [
      { records: [{ id: boat(1) }] },
      { records: [{ fields: {} }] },
      { records: Array.from({ length: 11 }, () => record) },
      { records: 'none' },
      {},
    ];
    for (const answer of answers) {
      s.fault = at(boats, () => json(200, answer));
      expect(await page(BOATS_KEY, { fields, size: 10 })).toEqual({
        ok: false,
        code: 'bad_answer',
      });
    }
  });

  it('takes no body for no rows on the first request only', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    const first = await page(BOATS_KEY, { fields });
    if (!first.ok) throw new Error(first.code);
    s.fault = faults.empty(204);
    const none = await page(BOATS_KEY, { fields });
    expect(none).toMatchObject({ ok: true, value: { page: { ids: [], cursor: null } } });
    expect(await page(BOATS_KEY, { fields, cursor: first.value.page.cursor })).toEqual({
      ok: false,
      code: 'bad_answer',
    });
  });

  it('goes on after a page that has an offset and no records', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    s.fault = at(boats, () => json(200, { records: [], offset: 'itrEmpty/rec1' }));
    expect(await page(BOATS_KEY, { fields })).toMatchObject({
      ok: true,
      value: { page: { ids: [], cursor: 'itrEmpty/rec1' } },
    });
  });
});

describe('a cursor of another question', () => {
  it('is cursor_expired for read, and nothing is asked', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    const asked = s.requests.length;
    const cursor = JSON.stringify({ n: 1, at: null, left: [CLUBHOUSE] });
    expect(await page(BOATS_KEY, { fields, cursor })).toEqual({
      ok: false,
      code: 'cursor_expired',
    });
    expect(s.requests).toHaveLength(asked);
  });
});

describe('order', () => {
  it('is whole, each record once, when the order changes and the read stops after every page', async () => {
    await start({ order: 'changing' });
    // The fake does change it: two first pages differ.
    const fields = await s.fields(BOATS_KEY);
    const [one, two] = [await page(BOATS_KEY, { fields }), await page(BOATS_KEY, { fields })];
    if (!one.ok || !two.ok) throw new Error('no page');
    expect(one.value.page.ids).not.toEqual(two.value.page.ids);
    for (const object of ALL_KEYS) {
      const d = await readsWhole(object, { cut: true });
      expect(d.stops).toBe(d.pages);
    }
  });
});

describe('offsets', () => {
  it('of read: 422 and 400 are cursor_expired with a cursor and refused without', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    for (const status of [422, 400]) {
      s.fault = at(recordsPath(BOAT_YARD, BOATS), () => json(status, NOT_ITERABLE));
      expect(await page(BOATS_KEY, { fields, cursor: 'itrOld/rec1' })).toEqual({
        ok: false,
        code: 'cursor_expired',
      });
      expect(await page(BOATS_KEY, { fields })).toEqual({ ok: false, code: 'refused' });
    }
  });

  it('of objects: 422 and 400 are cursor_expired with an offset and refused without', async () => {
    await start();
    const first = await objectsPage();
    expect(JSON.parse(first.cursor ?? '').at).toEqual(expect.any(String));
    const without = JSON.stringify({ n: 1, at: null, left: [CLUBHOUSE] });
    for (const status of [422, 400]) {
      s.fault = at(BASES_PATH, () => json(status, NOT_ITERABLE));
      expect(await ask('objects', first.cursor)).toEqual({ ok: false, code: 'cursor_expired' });
      expect(await ask('objects', without)).toEqual({ ok: false, code: 'refused' });
      expect(await ask('objects')).toEqual({ ok: false, code: 'refused' });
    }
  });

  it('of no question without one: the word for a dead offset is refused, asked once', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    // A caller starts again after `cursor_expired`, and here would never stop.
    for (const status of [422, 400]) {
      s.fault = () => json(status, NOT_ITERABLE);
      for (const asking of [
        () => ask('account'),
        () => ask('objects'),
        () => ask('files'),
        () => ask('fields', null, BOATS_KEY),
        () => page(BOATS_KEY, { fields }),
      ]) {
        const before = s.requests.length;
        expect(await asking()).toEqual({ ok: false, code: 'refused' });
        expect(s.requests).toHaveLength(before + 1);
      }
      const d = await s.drive(BOATS_KEY, { fields });
      expect(d).toMatchObject({ end: { state: 'stopped', code: 'refused' }, pages: 0 });
    }
  });

  it('of objects: one the vendor has forgotten is cursor_expired', async () => {
    await start();
    const first = await objectsPage();
    s.world.expireCursors();
    expect(await ask('objects', first.cursor)).toEqual({ ok: false, code: 'cursor_expired' });
  });

  it('that died between two slices ends the read, and nothing of our own is made up', async () => {
    await start({ offsetDies: 60, clock: clockOfWaits(() => s) });
    let moved = false;
    const d = await s.drive(BOATS_KEY, {
      afterPage: () => {
        if (moved) return;
        moved = true;
        // The world counts by the clock of the waits; this is one of 61 s before the next page.
        s.clock.advance(61_000);
      },
    });
    expect(d.end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
    expect(d.pages).toBe(1);
  });

  it('that takes one size only: only a read that keeps the lowered size ends whole', async () => {
    await start({ offsetPerSize: true });
    const fields = await s.fields(BOATS_KEY);
    // A page after the first is too large with more than 50 records.
    s.fault = async (req, real) => {
      const reply = await real();
      const { offset, pageSize } = req.query;
      if (offset === undefined || Number(pageSize) <= 50 || 'hang' in reply) return reply;
      return { ...reply, body: `${reply.body}${' '.repeat(SOURCE_LIMITS.answerBytes)}` };
    };
    for (let time = 0; time < 2; time += 1) {
      const d = await s.drive(BOATS_KEY, { fields });
      expect(d.end).toMatchObject({ state: 'stopped', code: 'cursor_expired' });
      expect(d.end.read.size).toBe(50);
    }
    await readsWhole(BOATS_KEY, { fields, state: sized(50) });
  });
});

describe('gone', () => {
  const lost = [
    { status: 403, code: 'not_allowed' },
    { status: 404, code: 'not_found' },
  ] as const;
  const reply = (status: number): TestReply =>
    status === 404
      ? NOT_FOUND
      : json(403, { error: { type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND' } });

  it.each(lost)('objects: a base that goes with $status is counted', async ({ status }) => {
    await start({ basesPerPage: 3 });
    const first = await objectsPage();
    s.fault = at(tablesPath(CLUBHOUSE), () => reply(status));
    expect(await objectsPage(first.cursor)).toEqual({
      items: [],
      cursor: null,
      notices: [{ code: 'base_not_readable', count: 1 }],
    });
    s.fault = at(tablesPath(BOAT_YARD), () => reply(status));
    expect((await allObjects()).keys).toEqual([MEMBERS_KEY]);
  });

  it('objects: a table that goes is not listed, the others are', async () => {
    await start({ lostTable: { table: VISITS, from: 1 } });
    expect((await allObjects()).keys).toEqual([BOATS_KEY, ODDITIES_KEY, MEMBERS_KEY]);
  });

  it.each(lost)('fields: a base that goes with $status is $code', async ({ status, code }) => {
    await start();
    s.fault = at(tablesPath(BOAT_YARD), () => reply(status));
    expect(await ask('fields', null, BOATS_KEY)).toEqual({ ok: false, code });
    expect((await ask('fields', null, MEMBERS_KEY)).ok).toBe(true);
  });

  it('fields: a table that went since the list is not_found', async () => {
    await start({ lostTable: { table: VISITS, from: 1 } });
    expect(await ask('fields', null, VISITS_KEY)).toEqual({ ok: false, code: 'not_found' });
    expect((await ask('fields', null, BOATS_KEY)).ok).toBe(true);
  });

  it.each(lost)(
    'read: a table that goes with $status is $code, at the first page and later',
    async ({ status, code }) => {
      for (const pages of [0, 1, 2]) {
        await start();
        const fields = await s.fields(BOATS_KEY);
        const gone = at(recordsPath(BOAT_YARD, BOATS), () => reply(status));
        if (pages === 0) s.fault = gone;
        const d = await s.drive(BOATS_KEY, {
          fields,
          afterPage: (now) => {
            if (now.pages === pages) s.fault = gone;
          },
        });
        expect(d.end).toMatchObject({ state: 'stopped', code });
        expect(d.pages).toBe(pages);
        for (const other of [VISITS_KEY, MEMBERS_KEY]) await readsWhole(other);
      }
    },
  );

  it('read: what the fake takes away after a page is not_allowed, and the others go on', async () => {
    // Request 1 lists the fields, 2 is the first page.
    await start({ lostTable: { table: BOATS, from: 3 } });
    const d = await s.drive(BOATS_KEY);
    expect(d.end).toMatchObject({ state: 'stopped', code: 'not_allowed' });
    expect(d.pages).toBe(1);
    await readsWhole(VISITS_KEY);
  });
});

describe('limits', () => {
  /** Of haste; `spent` is the month. */
  const forms = ['error', 'errors'] as const;

  it.each(forms)('a 429 of the form %s waits 30 s and more, then goes on whole', async (form) => {
    // Request 1 lists the fields, 3 is the second page.
    await start({ tooFast: { form, count: 1, after: 2 } });
    const d = await readsWhole(BOATS_KEY);
    expect(d.refusals).toEqual([{ code: 'rate_limited', afterSeconds: expect.any(Number) }]);
    expect(d.refusals[0]?.afterSeconds).toBeGreaterThanOrEqual(30);
  });

  it.each(forms)('a 429 of the form %s for good is quota_spent after the hour', async (form) => {
    await start({ tooFast: { form, count: Number.POSITIVE_INFINITY, after: 1 } });
    const d = await s.drive(BOATS_KEY);
    expect(d.end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    expect(d.refusals[0]).toMatchObject({ code: 'rate_limited' });
    expect(d.refusals[0]?.afterSeconds).toBeGreaterThanOrEqual(30);
    const hour = d.refusals.findIndex((refusal) => refusal.code === 'quota_spent');
    const before = d.refusals.slice(0, hour).reduce((sum, r) => sum + r.afterSeconds, 0);
    expect(before).toBeGreaterThanOrEqual(3_590);
  });

  it.each([...forms, 'spent'] as const)(
    'a 429 of the form %s of a list says which',
    async (form) => {
      await start({ tooFast: { form, count: Number.POSITIVE_INFINITY } });
      const code = form === 'spent' ? 'quota_spent' : 'rate_limited';
      for (const what of ['account', 'objects', 'files'] as const) {
        expect(await ask(what), what).toEqual({ ok: false, code });
      }
      expect(await ask('fields', null, BOATS_KEY)).toEqual({ ok: false, code });
      // One request each: nothing is asked again by itself.
      expect(s.requests).toHaveLength(4);
    },
  );

  it('a month that is spent stops a read at once; later it goes on whole from its place', async () => {
    // Request 1 lists the fields, 3 is the second page.
    await start({ tooFast: { form: 'spent', count: 1, after: 2 } });
    const fields = await s.fields(BOATS_KEY);
    const first = await s.drive(BOATS_KEY, { fields });
    expect(first.end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
    // No wait and no second try, which would only cost calls.
    expect(first.refusals).toEqual([]);
    expect(s.requests).toHaveLength(3);
    expect(first.pages).toBe(1);
    const place = first.raw[0]?.cursor;
    expect(place).toEqual(expect.any(String));
    expect(first.end.read).toMatchObject({ cursor: place, done: false, rows: 100, size: 100 });

    // A month later.
    s.clock.advance(31 * 86_400_000);
    const rest = await s.drive(BOATS_KEY, { fields, state: first.end.read });
    expect(rest.end.state).toBe('done');
    expect(rest.refusals).toEqual([]);
    expect(s.requests[3]?.query.offset).toBe(place);
    const ids = [...first.log, ...rest.log].map((row) => row.id);
    expect(ids.sort()).toEqual(
      fakeObject(BOATS_KEY)
        .rows.map((row) => row.id)
        .sort(),
    );
    expect(rest.end.read.rows).toBe(ids.length);
  });

  it('a month that stays spent stops every start with one request, and marks nothing', async () => {
    await start();
    const fields = await s.fields(BOATS_KEY);
    const spent = { error: 'PUBLIC_API_BILLING_LIMIT_EXCEEDED' };
    s.fault = at(recordsPath(BOAT_YARD, BOATS), () => json(429, { errors: [spent] }));
    let state: ReadState | null = null;
    for (let turn = 1; turn <= 3; turn += 1) {
      const before = s.requests.length;
      const d = await s.drive(BOATS_KEY, { fields, state });
      expect(d.end).toMatchObject({ state: 'stopped', code: 'quota_spent' });
      expect(d.refusals).toEqual([]);
      expect(s.requests).toHaveLength(before + 1);
      state = d.end.read;
      expect(state).toMatchObject({ cursor: null, done: false, refusals: null, rows: 0 });
    }
    s.fault = null;
    await readsWhole(BOATS_KEY, { fields, state });
  });

  it.each([
    [503, 'unavailable'],
    [429, 'rate_limited'],
  ] as const)('a %i that names a time is waited for so long, then goes on whole', async (...of) => {
    const [status, code] = of;
    await start();
    const fields = await s.fields(BOATS_KEY);
    let asked = 0;
    s.fault = (_req, real) => {
      asked += 1;
      if (asked !== 2) return real();
      const refusal = json(status, {}) as Extract<TestReply, { status: number }>;
      return { ...refusal, headers: { ...refusal.headers, 'retry-after': '600' } };
    };
    const d = await readsWhole(BOATS_KEY, { fields });
    expect(d.refusals).toEqual([{ code, afterSeconds: 600 }]);
  });

  it('keeps the calls of a read 500 ms apart, so that 5 a second is never passed', async () => {
    const clock = clockOfWaits(() => s);
    await start({ perSecond: 5, clock });
    const times: number[] = [];
    const note: Fault = (_req: RecordedRequest, real) => {
      times.push(clock.now().getTime());
      return real();
    };
    for (const object of ALL_KEYS) {
      // Between two objects the caller waits: the runner paces the pages of one read only.
      clock.advance(1_000);
      const fields = await s.fields(object);
      times.length = 0;
      s.fault = note;
      const d = await readsWhole(object, { fields });
      s.fault = null;
      expect(d.refusals).toEqual([]);
      expect(times).toHaveLength(d.pages);
      for (const [i, time] of times.slice(1).entries()) {
        expect(time - (times[i] as number)).toBeGreaterThanOrEqual(500);
      }
    }
  });

  it('is measured by a fake that does refuse a read at its pace when one a second is allowed', async () => {
    await start({ perSecond: 1, clock: clockOfWaits(() => s) });
    const d = await s.drive(BOATS_KEY);
    expect(d.refusals[0]?.code).toBe('rate_limited');
  });
});

describe('cursors', () => {
  it('counts its pages, and ends a list over 20,000 of them with bad_answer', async () => {
    await start({ basesPerPage: 3 });
    const given = (n: number) => JSON.stringify({ n, at: null, left: [BOAT_YARD, CLUBHOUSE] });
    expect(JSON.parse((await objectsPage(given(19_999))).cursor ?? '').n).toBe(20_000);
    expect(await ask('objects', given(20_000))).toEqual({ ok: false, code: 'bad_answer' });
    // The last page of a list needs no cursor, so it is given.
    const last = JSON.stringify({ n: 20_000, at: null, left: [CLUBHOUSE] });
    expect((await objectsPage(last)).cursor).toBeNull();
  });

  it('ends a list whose two offsets take turns', async () => {
    await start();
    s.fault = (req, real) => {
      if (req.path !== BASES_PATH) return real();
      return basesAnswer([], req.query.offset === 'itrA' ? 'itrB' : 'itrA');
    };
    let cursor: string | null = JSON.stringify({ n: 19_990, at: 'itrA', left: null });
    let pages = 0;
    for (; cursor !== null && pages < 30; pages += 1) {
      const answer: Awaited<ReturnType<typeof objectsAsked>> = await objectsAsked(cursor);
      if (!answer.ok) {
        expect(answer.code).toBe('bad_answer');
        break;
      }
      cursor = answer.value.cursor;
    }
    expect(pages).toBe(10);
  });

  it('refuses the offset just used', async () => {
    await start();
    s.fault = at(BASES_PATH, () => basesAnswer([], 'itrA'));
    const first = await objectsPage();
    expect(await ask('objects', first.cursor)).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('measures the text as it is written: 65,536 characters and no more', async () => {
    await start();
    const first = aBase(BOAT_YARD);
    /** Ids of 63 characters and one that makes the cursor exactly `length` long. */
    const bases = (length: number): string[] => {
      const id = (i: number, chars: number) => `app${String(i).padStart(chars - 3, '0')}`;
      const written = (left: string[]) => JSON.stringify({ n: 1, at: null, left }).length;
      const left: string[] = [];
      while (written(left) + 2 * 66 < length) left.push(id(left.length, 63));
      // What is left is one or two ids, each with its quotes and comma.
      const rest = length - written(left) - 6;
      left.push(id(left.length, Math.floor(rest / 2)), id(left.length + 1, Math.ceil(rest / 2)));
      expect(written(left)).toBe(length);
      return left;
    };
    for (const length of [65_535, 65_536, 65_537]) {
      const left = bases(length);
      s.fault = at(BASES_PATH, () => basesAnswer([first, ...left.map((id) => aBase(id))]));
      const answer = await ask('objects');
      if (length > SOURCE_LIMITS.cursorChars) {
        expect(answer).toEqual({ ok: false, code: 'bad_answer' });
      } else {
        expect(answer.ok && answer.value.cursor?.length).toBe(length);
      }
    }
  });

  it('refuses such a cursor itself, before the runner does', async () => {
    const left = Array.from({ length: 1_100 }, (_, i) => `app${String(i).padStart(60, '0')}`);
    const bases = left.map((id) => aBase(id));
    const ctx = {
      connector: 'airtable_signin',
      now: new Date(),
      call: async (operation: string) => ({
        ok: true as const,
        value: { rows: operation === 'import_bases' ? bases : [] },
      }),
    };
    const answer = await airtable.objects(ctx, { cursor: null, params: {} });
    expect(answer).toEqual({ ok: false, code: 'bad_answer' });
  });

  it('takes no cursor of objects it did not write', async () => {
    await start();
    const cursors = [
      'x',
      '{}',
      JSON.stringify({ n: 0, at: null, left: null }),
      JSON.stringify({ n: 1, at: null, left: [] }),
      JSON.stringify({ n: 1, at: null, left: ['../x'] }),
      JSON.stringify({ n: 1, at: '{{secret:token}}', left: null }),
      JSON.stringify({ n: 1, at: null, left: null, more: 1 }),
    ];
    for (const cursor of cursors) {
      expect(await ask('objects', cursor)).toEqual({ ok: false, code: 'cursor_expired' });
    }
    expect(s.requests).toHaveLength(0);
  });
});

describe('token entry', () => {
  /** The same fake, the pasted token first: the kit runs most cases for the first entry. */
  const byToken: SourceFake = { ...airtableFake, entries: [...airtableFake.entries].reverse() };
  // Its own, so that the file of figures of the run above is not written over.
  const figures = new Figures();
  beforeAll(prepareKit, 60_000);

  for (const { id, expects } of [...SOURCE_CASES, ...EXTRA_CASES]) {
    it(`[${id}] ${expects}`, async () => {
      expect(byToken.entries[0]?.connector).toBe('airtable');
      await runCase(id, airtable, byToken, figures);
    });
  }

  afterAll(() => {
    console.log(`figures of the token entry ${JSON.stringify(figures.counts)}`);
  });

  it('leaves nothing missing, repeated or found, and only reads', () => {
    const { missing, repeated, badRequests, badBuilds, found, pages, stops, rows, planted } =
      figures.counts;
    expect({ missing, repeated, badRequests, badBuilds, found }).toEqual({
      missing: 0,
      repeated: 0,
      badRequests: 0,
      badBuilds: 0,
      found: 0,
    });
    expect(stops).toBeGreaterThanOrEqual(pages ?? Number.POSITIVE_INFINITY);
    expect(rows).toBeGreaterThan(0);
    expect(planted).toBeGreaterThan(0);
  });

  it('is connection_off without intake.airtable_token', async () => {
    await start({}, byToken);
    expect(s.entry.connector).toBe('airtable');
    const features = s.features.filter((feature) => feature !== 'intake.airtable_token');
    const { connectionId } = s;
    const opened = await openSource(s.db, s.actor, { connectionId, source: airtable, features });
    expect(opened).toEqual({ ok: false, code: 'connection_off' });
    expect((await s.tryOpen()).ok).toBe(true);
    expect(s.requests).toHaveLength(0);
  });
});
