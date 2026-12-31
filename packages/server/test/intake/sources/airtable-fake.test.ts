// The made-up Airtable of fakes/airtable.ts, before there is a connector or a source: it answers as the
// vendor's pages say, refuses what they do not name, and what it says a complete read gives is what
// is in it. A fake kinder than the vendor would hide faults of the source.
import type { JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isoTime } from '../../../src/intake/sources/index.ts';
import {
  AIRTABLE,
  AIRTABLE_TOKEN,
  type AirtableOptions,
  type AirtableWorld,
  airtableFake,
  airtableVendor,
  airtableWorld,
  boat,
  clockOfWaits,
  FIELD,
  member,
  oddity,
  visit,
} from './fakes/airtable.ts';
import { sample, sampleFake } from './fakes/sample.ts';
import { badRequest, type FakeWorld, kitClock, prepareKit, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const { BOAT_YARD, PRIVATE, CLUBHOUSE, BOATS, VISITS, ODDITIES, MEMBERS, SALARIES } = AIRTABLE;
const WHOAMI = '/v0/meta/whoami';
const BASES = '/v0/meta/bases';
const tablesOf = (base: string): string => `${BASES}/${base}/tables`;
const recordsOf = (base: string, table: string): string => `/v0/${base}/${table}`;
const BY_ID = 'returnFieldsByFieldId=true';

interface Asked {
  method?: string;
  host?: string;
  /** The whole header; `null`: none. */
  authorization?: string | null;
}
interface Answer {
  status: number;
  // biome-ignore lint/suspicious/noExplicitAny: the JSON of an answer, looked at name by name
  body: any;
  headers: Record<string, string>;
}

/** A request as the test server hands it on. */
function request(url: string, asked: Asked = {}): RecordedRequest {
  const { method = 'GET', host = 'api.airtable.com', authorization } = asked;
  const header = authorization === undefined ? `Bearer ${AIRTABLE_TOKEN}` : authorization;
  const at = new URL(url, 'https://api.airtable.com');
  return {
    method,
    path: url.split('?')[0] ?? '',
    query: Object.fromEntries(at.searchParams),
    url,
    headers: { host, ...(header !== null && { authorization: header }) },
    body: '',
  };
}

const TOKENS: ReadonlySet<string> = new Set([AIRTABLE_TOKEN, 'signed-in-token']);

async function ask(world: FakeWorld, url: string, asked: Asked = {}): Promise<Answer> {
  const reply = await world.answer(request(url, asked), TOKENS);
  if ('hang' in reply) throw new Error('the fake hangs');
  return {
    status: reply.status,
    body: JSON.parse(String(reply.body)),
    headers: reply.headers ?? {},
  };
}

/** The address of a page of records. */
function page(base: string, table: string, size?: number, offset?: string): string {
  const query = new URLSearchParams({
    ...(size !== undefined && { pageSize: String(size) }),
    returnFieldsByFieldId: 'true',
    ...(offset !== undefined && { offset }),
  });
  return `${recordsOf(base, table)}?${query}`;
}
const boats = (size?: number, offset?: string): string => page(BOAT_YARD, BOATS, size, offset);
const visits = (size?: number, offset?: string): string => page(BOAT_YARD, VISITS, size, offset);
const idsIn = (answer: Answer): string[] => answer.body.records.map((r: JsonObject) => r.id);

/** All records of a table, `sizes` asked for in turn, and how many came on each page. */
async function whole(world: FakeWorld, base: string, table: string, sizes: number[] = [100]) {
  const records: JsonObject[] = [];
  const pages: number[] = [];
  let offset: string | undefined;
  do {
    const size = sizes[pages.length % sizes.length];
    const { status, body } = await ask(world, page(base, table, size, offset));
    expect(status).toBe(200);
    records.push(...body.records);
    pages.push(body.records.length);
    offset = body.offset;
  } while (offset !== undefined);
  return { records, pages, ids: records.map((r) => r.id as string) };
}

const MISSING = {
  error: {
    type: 'INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND',
    message: expect.stringContaining('was not found'),
  },
};
const NO_ITERATOR = { error: { type: 'LIST_RECORDS_ITERATOR_NOT_AVAILABLE' } };
const WRONG = {
  error: { type: 'INVALID_REQUEST_UNKNOWN', message: expect.stringContaining('Invalid request') },
};
const RATE = { error: { type: 'RATE_LIMIT_REACHED', message: expect.any(String) } };

/** The four tables that can be read, and their objects in the fake. */
const TABLES = [
  [BOAT_YARD, BOATS],
  [BOAT_YARD, VISITS],
  [BOAT_YARD, ODDITIES],
  [CLUBHOUSE, MEMBERS],
] as const;
const objectOf = (base: string, table: string) => {
  const one = airtableFake.objects.find((o) => o.key === `${base}:${table}`);
  if (one === undefined) throw new Error(`the fake has no ${table}`);
  return one;
};
/** The fields of a table, as the vendor lists them. */
async function schemaOf(world: FakeWorld, base: string, table: string): Promise<JsonObject[]> {
  const { body } = await ask(world, tablesOf(base));
  return body.tables.find((t: JsonObject) => t.id === table).fields;
}

describe('answers', () => {
  it('only to a token that is taken now', async () => {
    const world = airtableWorld();
    for (const path of [WHOAMI, BASES, tablesOf(BOAT_YARD), boats()]) {
      expect((await ask(world, path)).status).toBe(200);
      expect((await ask(world, path, { authorization: 'Bearer signed-in-token' })).status).toBe(
        200,
      );
      expect(await ask(world, path, { authorization: null })).toMatchObject({
        status: 401,
        body: { error: { type: 'AUTHENTICATION_REQUIRED' } },
      });
      // A personal token without its secret is answered as if there were none, says the page.
      const id = AIRTABLE_TOKEN.split('.')[0];
      expect(await ask(world, path, { authorization: `Bearer ${id}` })).toMatchObject({
        status: 401,
        body: { error: { type: 'AUTHENTICATION_REQUIRED' } },
      });
      for (const token of ['wrong', `${id}.wrong`, `${AIRTABLE_TOKEN} `]) {
        const wrong = await ask(world, path, { authorization: `Bearer ${token}` });
        expect(wrong).toMatchObject({ status: 401, body: { error: { type: 'UNAUTHORIZED' } } });
      }
      for (const authorization of [AIRTABLE_TOKEN, `Basic ${AIRTABLE_TOKEN}`]) {
        expect((await ask(world, path, { authorization })).status).toBe(401);
      }
    }
  });

  it('only to GET, on the API host and on the four paths', async () => {
    const world = airtableWorld();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']) {
      expect((await ask(world, boats(), { method })).status).toBe(404);
    }
    expect((await ask(world, WHOAMI, { host: 'airtable.com' })).status).toBe(404);
    for (const path of [
      '/',
      '/v0',
      '/v0/meta',
      '/v0/meta/bases/',
      `/v0/meta/bases/${BOAT_YARD}`,
      `/v0/meta/bases/${BOAT_YARD}/tables/`,
      `/v0/${BOAT_YARD}`,
      `/v0/${BOAT_YARD}/Boats`,
      `/v0/${BOAT_YARD}/${BOATS}/${boat(1)}`,
      `/v0/${BOAT_YARD}/${BOATS}/listRecords`,
      `/v0/meta/${BOATS}`,
      `/v1/${BOAT_YARD}/${BOATS}`,
      `/v0/${BOAT_YARD}/../meta/whoami`,
    ]) {
      expect([path, await ask(world, path)]).toMatchObject([
        path,
        { status: 404, body: { error: 'NOT_FOUND' } },
      ]);
    }
  });

  it('with the id of the person, and the scopes only of a sign-in', async () => {
    const world = airtableWorld();
    expect((await ask(world, WHOAMI)).body).toEqual({ id: airtableFake.account.id });
    const signedIn = await ask(world, WHOAMI, { authorization: 'Bearer signed-in-token' });
    expect(signedIn.body).toEqual({
      id: airtableFake.account.id,
      scopes: ['data.records:read', 'schema.bases:read'],
    });
    expect(airtableFake.account.id).toMatch(/^usr[A-Za-z0-9]{14}$/);
  });

  it('422 to a query name it does not know, twice the same, or an empty one', async () => {
    const world = airtableWorld();
    const wrong = [
      `${WHOAMI}?x=1`,
      `${BASES}?pageSize=2`,
      `${BASES}?offset=a&offset=b`,
      `${BASES}?=x`,
      `${tablesOf(BOAT_YARD)}?include=visibleFieldIds`,
      `${tablesOf(BOAT_YARD)}?offset=a`,
      ...[
        'view=Grid',
        'maxRecords=5',
        'filterByFormula=1',
        'fields%5B%5D=Name',
        'sort%5B0%5D%5Bfield%5D=Name',
        'cellFormat=json',
        'pageSize=5&pageSize=5',
        '=x',
        'PageSize=5',
      ].map((query) => `${recordsOf(BOAT_YARD, BOATS)}?${BY_ID}&${query}`),
    ];
    for (const url of wrong) {
      expect([url, await ask(world, url)]).toMatchObject([url, { status: 422, body: WRONG }]);
    }
  });

  it('422 to a page of records without ids as keys, or of a wrong size', async () => {
    const world = airtableWorld();
    const path = recordsOf(BOAT_YARD, BOATS);
    for (const query of ['', '?', '?returnFieldsByFieldId=false', '?returnFieldsByFieldId=1']) {
      expect([query, (await ask(world, `${path}${query}`)).status]).toEqual([query, 422]);
    }
    for (const size of ['0', '101', '-1', '1.5', '1e1', '01', '', 'x', '1000']) {
      const answer = await ask(world, `${path}?${BY_ID}&pageSize=${size}`);
      expect([size, answer]).toMatchObject([size, { status: 422, body: WRONG }]);
    }
    expect(idsIn(await ask(world, boats(1)))).toHaveLength(1);
    expect(idsIn(await ask(world, boats(100)))).toHaveLength(100);
    expect(idsIn(await ask(world, boats()))).toHaveLength(100);
  });

  it('403, never 404, to a base, a table or a right that is missing, always in the same words', async () => {
    const world = airtableWorld();
    const urls = [
      tablesOf('appNobodyHasThis1'),
      tablesOf('app1'),
      tablesOf(PRIVATE),
      page(PRIVATE, SALARIES),
      page('appNobodyHasThis1', BOATS),
      page(BOAT_YARD, 'tblNobodyHasThis1'),
      page(BOAT_YARD, MEMBERS),
      page(CLUBHOUSE, BOATS),
    ];
    const bodies = new Set<string>();
    for (const url of urls) {
      const answer = await ask(world, url);
      expect([url, answer]).toMatchObject([url, { status: 403, body: MISSING }]);
      bodies.add(JSON.stringify(answer.body));
    }
    expect(bodies.size).toBe(1);
  });

  it('413 to an address of 16,000 characters', async () => {
    const world = airtableWorld();
    const base = `https://api.airtable.com${boats(100, 'x')}`.length - 1;
    expect((await ask(world, boats(100, 'x'.repeat(16_000 - base)))).status).toBe(413);
    expect((await ask(world, boats(100, 'x'.repeat(15_999 - base)))).status).toBe(422);
  });

  it('with no header that tells what is left or how long to wait', async () => {
    const world = airtableWorld({ tooFast: { form: 'error', count: 1 } });
    for (const status of [429, 200]) {
      const answer = await ask(world, BASES);
      expect(answer.status).toBe(status);
      expect(Object.keys(answer.headers)).toEqual(['content-type']);
    }
  });
});

describe('bases', () => {
  it('come two on a page, with the levels, and the rest by the offset', async () => {
    const world = airtableWorld();
    const first = await ask(world, BASES);
    expect(first.body).toEqual({
      bases: [
        { id: BOAT_YARD, name: 'Boat yard', permissionLevel: 'create' },
        { id: PRIVATE, name: 'Private', permissionLevel: 'none' },
      ],
      offset: expect.stringMatching(new RegExp(`^itr[A-Za-z0-9]{14}/${PRIVATE}$`)),
    });
    const second = await ask(world, `${BASES}?offset=${encodeURIComponent(first.body.offset)}`);
    expect(second.body).toEqual({
      bases: [{ id: CLUBHOUSE, name: 'Club "house" 🏠', permissionLevel: 'read' }],
    });
  });

  it('come on as many pages as basesPerPage makes, and not at all with noBases', async () => {
    const count = async (options: AirtableOptions) => {
      const world = airtableWorld(options);
      const pages: number[] = [];
      let offset: string | undefined;
      do {
        const query = offset === undefined ? '' : `?offset=${encodeURIComponent(offset)}`;
        const { status, body } = await ask(world, `${BASES}${query}`);
        expect(status).toBe(200);
        pages.push(body.bases.length);
        offset = body.offset;
      } while (offset !== undefined);
      return pages;
    };
    expect(await count({ basesPerPage: 1 })).toEqual([1, 1, 1]);
    expect(await count({ basesPerPage: 1_000 })).toEqual([3]);
    expect(await count({ noBases: true })).toEqual([0]);
    const none = airtableWorld({ noBases: true });
    expect((await ask(none, BASES)).body).toEqual({ bases: [] });
    expect((await ask(none, tablesOf(BOAT_YARD))).status).toBe(403);
  });

  it('refuse an offset of records, one of nobody, and one made up from a good one', async () => {
    const world = airtableWorld();
    const good = (await ask(world, BASES)).body.offset as string;
    const ofRecords = (await ask(world, boats())).body.offset as string;
    const [iterator] = good.split('/');
    for (const offset of [
      ofRecords,
      '',
      '2',
      'x',
      iterator,
      `${iterator}/${BOAT_YARD}`,
      `${good}/`,
    ]) {
      const answer = await ask(world, `${BASES}?offset=${encodeURIComponent(offset ?? '')}`);
      expect([offset, answer]).toMatchObject([offset, { status: 422, body: NO_ITERATOR }]);
    }
  });

  it('give all their tables at once, each with its fields', async () => {
    const world = airtableWorld();
    const yard = (await ask(world, tablesOf(BOAT_YARD))).body;
    expect(Object.keys(yard)).toEqual(['tables']);
    expect(yard.tables.map((t: JsonObject) => [t.id, t.name])).toEqual([
      [BOATS, 'Boats'],
      [VISITS, 'Visits'],
      [ODDITIES, 'Oddities'],
    ]);
    const club = (await ask(world, tablesOf(CLUBHOUSE))).body;
    expect(club.tables.map((t: JsonObject) => t.id)).toEqual([MEMBERS]);
    for (const table of [...yard.tables, ...club.tables]) {
      expect(table.primaryFieldId).toBe(table.fields[0].id);
      expect(table.views).toEqual([
        { id: expect.stringMatching(/^viw[A-Za-z0-9]{14}$/), name: 'Grid view', type: 'grid' },
      ]);
      const ids = table.fields.map((f: JsonObject) => f.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^fld[A-Za-z0-9]{14}$/);
    }
  });

  it('hide the tables of hiddenBase, though the base is listed as readable', async () => {
    const world = airtableWorld({ hiddenBase: BOAT_YARD });
    const listed = (await ask(world, BASES)).body.bases[0];
    expect(listed).toMatchObject({ id: BOAT_YARD, permissionLevel: 'create' });
    expect(await ask(world, tablesOf(BOAT_YARD))).toMatchObject({ status: 403, body: MISSING });
    expect((await ask(world, boats())).status).toBe(403);
    expect((await ask(world, tablesOf(CLUBHOUSE))).status).toBe(200);
  });
});

describe('records', () => {
  it('come on three full pages and one of 40, on two, and on one', async () => {
    const pages = async (base: string, table: string) =>
      (await whole(airtableWorld(), base, table)).pages;
    expect(await pages(BOAT_YARD, BOATS)).toEqual([100, 100, 100, 40]);
    expect(await pages(BOAT_YARD, VISITS)).toEqual([100, 30]);
    expect(await pages(BOAT_YARD, ODDITIES)).toEqual([12]);
    expect(await pages(CLUBHOUSE, MEMBERS)).toEqual([3]);
  });

  it('are an id, a time and the cells by the id of their field, without an empty one', async () => {
    const world = airtableWorld();
    for (const [base, table] of TABLES) {
      const known = (await schemaOf(world, base, table)).map((f) => f.id);
      for (const record of (await whole(world, base, table)).records) {
        expect(Object.keys(record)).toEqual(['id', 'createdTime', 'fields']);
        expect(record.id).toMatch(/^rec[A-Za-z0-9]{14}$/);
        expect(record.createdTime).toBe(isoTime(record.createdTime));
        for (const [id, value] of Object.entries(record.fields as JsonObject)) {
          expect(known).toContain(id);
          expect(['', false, null]).not.toContain(value);
          expect(value).not.toEqual([]);
        }
      }
    }
  });

  it('have an order that stays, and is neither that of their making nor of their ids', async () => {
    const one = await whole(airtableWorld(), BOAT_YARD, BOATS);
    const two = await whole(airtableWorld(), BOAT_YARD, BOATS);
    expect(two.ids).toEqual(one.ids);
    const times = one.records.map((r) => r.createdTime as string);
    expect(times).not.toEqual([...times].sort());
    expect(times).not.toEqual([...times].sort().reverse());
    expect(one.ids).not.toEqual([...one.ids].sort());
    // On every page there are some of the first hundred that were made.
    const early = new Set(Array.from({ length: 100 }, (_, i) => boat(i + 1)));
    for (const at of [0, 100, 200, 300]) {
      expect(one.ids.slice(at, at + 100).some((id) => early.has(id))).toBe(true);
    }
  });

  it('show every type of field at least once full and once missing', async () => {
    const world = airtableWorld();
    const full = new Set<string>();
    const missing = new Set<string>();
    for (const [base, table] of TABLES) {
      const fields = await schemaOf(world, base, table);
      for (const { fields: cells } of (await whole(world, base, table)).records) {
        for (const { id, type } of fields) {
          (Object.hasOwn(cells as object, id as string) ? full : missing).add(type as string);
        }
      }
    }
    const types = [
      ...['singleLineText', 'multilineText', 'richText', 'email', 'url', 'phoneNumber'],
      ...['number', 'percent', 'rating', 'duration', 'count', 'autoNumber', 'currency'],
      ...['checkbox', 'date', 'dateTime', 'createdTime', 'lastModifiedTime'],
      ...['singleSelect', 'externalSyncSource', 'multipleSelects'],
      ...['singleCollaborator', 'createdBy', 'lastModifiedBy', 'multipleCollaborators'],
      ...['multipleRecordLinks', 'multipleAttachments', 'barcode', 'aiText'],
      ...['formula', 'rollup', 'multipleLookupValues', 'button', 'manualSort'],
      // A type no page knows.
      'moodRing',
    ].sort();
    expect([...full].sort()).toEqual(types);
    expect([...missing].sort()).toEqual(types);
  });

  it('hold what a source stumbles over', async () => {
    const world = airtableWorld();
    const cellsOf = async (base: string, table: string) => {
      const { records } = await whole(world, base, table);
      return new Map(records.map((r) => [r.id as string, r.fields as JsonObject]));
    };
    const ofBoats = await cellsOf(BOAT_YARD, BOATS);
    const ofVisits = await cellsOf(BOAT_YARD, VISITS);
    const odd = await cellsOf(BOAT_YARD, ODDITIES);

    expect(ofBoats.get(boat(1))?.[FIELD.log]).toHaveLength(20_000);
    const text = JSON.stringify([...ofBoats.values()]);
    for (const part of ['|', '\\"', '\\n', '\\r\\n', '\\t', '🚤', 'قارب']) {
      expect(text).toContain(part);
    }
    // Two choices that differ only in case, each chosen, and one that is no longer there.
    const kind = (await schemaOf(world, BOAT_YARD, BOATS)).find((f) => f.id === FIELD.kind);
    const { choices } = (kind?.options ?? {}) as { choices: { id: string; name: string }[] };
    const names = choices.map((c) => c.name);
    expect(names).toEqual(['Sail', 'sail', 'Motor | electric']);
    for (const { id } of choices) expect(id).toMatch(/^sel[A-Za-z0-9]{14}$/);
    const chosen = [1, 2, 3].map((n) => ofBoats.get(boat(n))?.[FIELD.kind]);
    expect(chosen).toEqual(['sail', 'Rowing | old', 'Sail']);
    expect(ofBoats.get(boat(131))).toEqual({});

    // Links to the other table and to the own one: to records that are there.
    for (const [id, cells] of ofVisits) {
      for (const link of (cells[FIELD.boat] ?? []) as string[]) {
        expect(ofBoats.get(link)?.[FIELD.visits]).toContain(id);
      }
      for (const link of (cells[FIELD.follows] ?? []) as string[]) {
        expect(ofVisits.has(link)).toBe(true);
      }
    }
    expect(ofVisits.get(visit(1))?.[FIELD.follows]).toEqual([visit(2), visit(3)]);
    for (const cells of ofBoats.values()) {
      const links = (cells[FIELD.visits] ?? []) as string[];
      expect(cells[FIELD.visitCount] ?? 0).toBe(links.length);
      for (const link of links) expect(ofVisits.has(link)).toBe(true);
    }

    const crew = ofVisits.get(visit(1))?.[FIELD.crew] as JsonObject[];
    expect(crew.map((one) => Object.keys(one).sort())).toEqual([
      ['email', 'id', 'name'],
      ['id', 'name'],
      ['email', 'id'],
    ]);
    const cellsOfOdd = [...odd.values()];
    const forms = new Set(
      cellsOfOdd.flatMap((cells) =>
        [cells[FIELD.score], cells[FIELD.ratio]]
          .filter((value) => typeof value === 'object')
          .map((value) => Object.keys(value as JsonObject).join()),
      ),
    );
    expect([...forms].sort()).toEqual(['error', 'specialValue']);
    expect(odd.get(oddity(4))?.[FIELD.found]).toEqual([{ error: '#ERROR!' }]);
    const drafts = cellsOfOdd.flatMap((cells) => (cells[FIELD.draft] ?? []) as JsonObject[]);
    expect(drafts.map((draft) => draft.state).sort()).toEqual([
      'empty',
      'error',
      'generated',
      'loading',
    ]);
    const columns = (await schemaOf(world, BOAT_YARD, ODDITIES)).map((f) => f.name);
    expect(columns.filter((name) => name === 'Name')).toHaveLength(2);
    expect(columns).toEqual(expect.arrayContaining(['__proto__', '', 'id']));
  });

  it('are many with one time of making', async () => {
    const { records } = await whole(airtableWorld(), BOAT_YARD, BOATS);
    const times = records.map((r) => r.createdTime);
    const same = times.filter((time) => time === '2026-03-02T09:41:00.000Z');
    expect(same).toHaveLength(60);
    const odd = await whole(airtableWorld(), BOAT_YARD, ODDITIES);
    expect(new Set(odd.records.map((r) => r.createdTime)).size).toBe(1);
  });

  it('are none in emptyTable, which is still listed', async () => {
    const world = airtableWorld({ emptyTable: VISITS });
    expect((await ask(world, visits())).body).toEqual({ records: [] });
    expect(await schemaOf(world, BOAT_YARD, VISITS)).not.toHaveLength(0);
    expect(idsIn(await ask(world, boats()))).toHaveLength(100);
  });
});

describe('offsets', () => {
  const first = async (world: FakeWorld, size = 100) =>
    (await ask(world, boats(size))).body.offset as string;

  it('name an iterator and the last record of the page, and are missing on the last page', async () => {
    const answer = await ask(airtableWorld(), boats());
    const [iterator, last, ...more] = answer.body.offset.split('/');
    expect(iterator).toMatch(/^itr[A-Za-z0-9]{14}$/);
    expect(last).toBe(idsIn(answer).at(-1));
    expect(more).toEqual([]);
    const all = await ask(airtableWorld(), page(BOAT_YARD, ODDITIES, 12));
    expect(Object.keys(all.body)).toEqual(['records']);
  });

  it('give every record once with any mixture of sizes', async () => {
    const want = (await whole(airtableWorld(), BOAT_YARD, BOATS)).ids;
    for (const sizes of [[1], [100, 50, 7], [3, 100], [99], [85]]) {
      const { ids } = await whole(airtableWorld(), BOAT_YARD, BOATS, sizes);
      expect(ids).toEqual(want);
    }
    expect(new Set(want).size).toBe(340);
  });

  it('give the same page twice, also after later pages were read', async () => {
    const world = airtableWorld();
    const offset = await first(world);
    const second = await ask(world, boats(100, offset));
    await ask(world, boats(100, second.body.offset));
    const again = await ask(world, boats(100, offset));
    expect(idsIn(again)).toEqual(idsIn(second));
    expect(idsIn(await ask(world, boats(50, offset)))).toEqual(idsIn(second).slice(0, 50));
  });

  it('are refused when this world did not give them for this table', async () => {
    const world = airtableWorld();
    const good = await first(world);
    const [iterator = '', last = ''] = good.split('/');
    const other = airtableWorld();
    await whole(other, BOAT_YARD, BOATS);
    const ofThird = (await ask(other, boats())).body.offset;
    const ofVisits = (await ask(world, visits())).body.offset;
    const wrong = [
      ...['', '0', '100', 'x', '../../meta/whoami', 'https://foreign.example.test/v0'],
      ...[
        iterator,
        `${iterator}/`,
        `/${last}`,
        `${iterator}/${boat(131)}`,
        `${good}/x`,
        `${good} `,
      ],
      ...[good.toLowerCase(), ofThird, ofVisits],
    ];
    for (const offset of wrong) {
      const answer = await ask(world, boats(100, offset));
      expect([offset, answer]).toMatchObject([offset, { status: 422, body: NO_ITERATOR }]);
      expect(answer.body).toEqual(NO_ITERATOR);
    }
    expect((await ask(world, visits(100, good))).status).toBe(422);
    expect((await ask(world, boats(100, good))).status).toBe(200);
  });

  it('hold the records of the first page: one deleted is left out, a new one does not come', async () => {
    const world = airtableWorld();
    const object = objectOf(BOAT_YARD, BOATS).key;
    const before = await whole(airtableWorld(), BOAT_YARD, BOATS);
    const offset = await first(world);
    // One of the first page, the very one the offset names, the next one and the last of all.
    const gone = [0, 99, 100, 339].map((i) => before.ids[i] as string);
    for (const id of gone) world.deleteRow(object, id);
    const added = world.addRow(object);
    const rest: string[] = [];
    let next: string | undefined = offset;
    while (next !== undefined) {
      const answer = await ask(world, boats(100, next));
      rest.push(...idsIn(answer));
      next = answer.body.offset;
    }
    expect(rest).toEqual(before.ids.slice(101, 339));
    const anew = await whole(world, BOAT_YARD, BOATS);
    expect(anew.ids).toHaveLength(337);
    expect(anew.ids).toContain(added);
    // The others stand as they stood.
    expect(anew.ids.filter((id) => id !== added)).toEqual(
      before.ids.filter((id) => !gone.includes(id)),
    );
  });

  it('with order: changing begin another order each time, and keep it to the end', async () => {
    const world = airtableWorld({ order: 'changing' });
    const reads = [];
    for (let n = 0; n < 3; n += 1) reads.push(await whole(world, BOAT_YARD, BOATS));
    const known = (await whole(airtableWorld(), BOAT_YARD, BOATS)).ids;
    for (const { ids } of reads) expect([...ids].sort()).toEqual([...known].sort());
    const [one, two, three] = reads.map(({ ids }) => ids);
    expect(one).not.toEqual(two);
    expect(two).not.toEqual(three);
    // Not the same circle begun at another place, or a source could go on by the last record.
    const after = (ids: string[] = [], id = '') => ids[(ids.indexOf(id) + 1) % ids.length];
    const kept = known.filter((id) => after(one, id) === after(two, id));
    expect(kept.length).toBeLessThan(20);
    // Two reads side by side do not disturb each other.
    const a = await ask(world, boats());
    const b = await ask(world, boats());
    const next = await ask(world, boats(100, a.body.offset));
    expect(new Set([...idsIn(a), ...idsIn(next)]).size).toBe(200);
    expect(idsIn(b)).not.toEqual(idsIn(a));
  });

  it('with offsetPerSize are taken only with the size they were given for', async () => {
    const world = airtableWorld({ offsetPerSize: true });
    const offset = await first(world);
    for (const size of [50, 99, 1]) {
      expect(await ask(world, boats(size, offset))).toMatchObject({
        status: 422,
        body: NO_ITERATOR,
      });
    }
    expect((await ask(world, boats(100, offset))).status).toBe(200);
    // Without a size it is 100.
    expect((await ask(world, boats(undefined, offset))).status).toBe(200);
    expect((await whole(world, BOAT_YARD, BOATS, [50])).ids).toHaveLength(340);
    expect((await ask(airtableWorld(), boats())).status).toBe(200);
  });

  it('with offsetDies are gone after so long without a request, and not before', async () => {
    const clock = kitClock();
    const world = airtableWorld({ offsetDies: 60, clock });
    const offset = await first(world);
    clock.advance(59_900);
    const second = await ask(world, boats(100, offset));
    expect(second.status).toBe(200);
    // Counted from the last request, not from the first.
    clock.advance(59_900);
    expect((await ask(world, boats(100, second.body.offset))).status).toBe(200);
    clock.advance(60_001);
    expect(await ask(world, boats(100, offset))).toMatchObject({ status: 422, body: NO_ITERATOR });
    expect((await whole(world, BOAT_YARD, BOATS)).ids).toHaveLength(340);
    expect(() => airtableWorld({ offsetDies: 60 })).toThrow(/need a clock/);
  });

  it('are all gone after expireCursors, those of the bases too; new ones are taken', async () => {
    const world = airtableWorld();
    const offset = await first(world);
    const ofBases = (await ask(world, BASES)).body.offset;
    world.expireCursors();
    expect((await ask(world, boats(100, offset))).body).toEqual(NO_ITERATOR);
    expect((await ask(world, `${BASES}?offset=${encodeURIComponent(ofBases)}`)).status).toBe(422);
    expect((await ask(world, boats(100, await first(world)))).status).toBe(200);
  });
});

describe('limits', () => {
  const statuses = async (world: FakeWorld, urls: string[]) => {
    const out: number[] = [];
    for (const url of urls) out.push((await ask(world, url)).status);
    return out;
  };
  const times = (n: number, url: string) => Array.from({ length: n }, () => url);

  it('perSecond refuses the sixth request to a base within a second, then for 30 seconds', async () => {
    const clock = kitClock(1_000_000);
    const world = airtableWorld({ perSecond: 5, clock });
    expect(await statuses(world, times(6, visits(1)))).toEqual([200, 200, 200, 200, 200, 429]);
    // Six answers of 50 ms each.
    expect(clock.now().getTime()).toBe(1_000_300);
    // The other base is not held.
    expect(await statuses(world, [tablesOf(CLUBHOUSE), BASES, WHOAMI])).toEqual([200, 200, 200]);
    // 30 seconds from the refusal, which came at 250 ms; asking meanwhile does not make it longer.
    clock.advance(1_000_000 + 30_250 - 50 - clock.now().getTime());
    expect(await ask(world, visits(1))).toMatchObject({ status: 429, body: RATE });
    expect(await statuses(world, times(6, visits(1)))).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('perSecond counts the tables with the records, over any second and not by the clock hand', async () => {
    const clock = kitClock(0);
    const world = airtableWorld({ perSecond: 5, clock });
    const mixed = [tablesOf(BOAT_YARD), visits(1), boats(1), tablesOf(BOAT_YARD), visits(1)];
    clock.advance(900);
    // At 900, 950, 1000, 1050 and 1100 ms.
    expect(await statuses(world, mixed)).toEqual([200, 200, 200, 200, 200]);
    clock.advance(1_899 - clock.now().getTime());
    expect((await ask(world, visits(1))).status).toBe(429);
    // A full second after the first of them it is taken.
    const again = kitClock(0);
    const other = airtableWorld({ perSecond: 5, clock: again });
    await statuses(other, mixed);
    again.advance(1_000 - again.now().getTime());
    expect((await ask(other, visits(1))).status).toBe(200);
  });

  it('perSecond never refuses two requests a second, and needs a clock', async () => {
    const clock = kitClock();
    const world = airtableWorld({ perSecond: 5, clock });
    for (let n = 0; n < 40; n += 1) {
      expect((await ask(world, visits(1))).status).toBe(200);
      clock.advance(450);
    }
    expect(() => airtableWorld({ perSecond: 5 })).toThrow(/need a clock/);
  });

  it('tooFast refuses so many requests in each form of a 429', async () => {
    const forms = {
      error: RATE,
      errors: { errors: [{ error: 'RATE_LIMIT_REACHED', message: expect.any(String) }] },
      spent: {
        error: { type: 'PUBLIC_API_BILLING_LIMIT_EXCEEDED', message: expect.any(String) },
      },
    };
    for (const [form, body] of Object.entries(forms) as [keyof typeof forms, object][]) {
      const world = airtableWorld({ tooFast: { form, count: 2 } });
      for (const url of [BASES, boats()]) {
        const answer = await ask(world, url);
        expect(answer.status).toBe(429);
        expect(answer.body).toEqual(body);
      }
      expect((await ask(world, boats())).status).toBe(200);
      const later = airtableWorld({ tooFast: { form, count: 1, after: 2 } });
      const all = [tablesOf(BOAT_YARD), boats(), boats(), boats()];
      expect(await statuses(later, all)).toEqual([200, 200, 429, 200]);
      const always = airtableWorld({ tooFast: { form, count: Number.POSITIVE_INFINITY } });
      expect(await statuses(always, all)).toEqual([429, 429, 429, 429]);
    }
  });

  it('lostTable is gone from the request with that number on, and no other table', async () => {
    const world = airtableWorld({ lostTable: { table: BOATS, from: 3 } });
    const offset = (await ask(world, boats())).body.offset;
    // A request without a good token is not counted.
    await ask(world, boats(), { authorization: null });
    expect(await statuses(world, [boats(100, offset)])).toEqual([200]);
    expect(await ask(world, boats(100, offset))).toMatchObject({ status: 403, body: MISSING });
    expect((await ask(world, boats())).status).toBe(403);
    const { body } = await ask(world, tablesOf(BOAT_YARD));
    expect(body.tables.map((t: JsonObject) => t.id)).toEqual([VISITS, ODDITIES]);
    expect((await ask(world, visits())).status).toBe(200);
  });

  it('an option that names a table or base that is not there is an error of the test', () => {
    const wrong: AirtableOptions[] = [
      { emptyTable: 'tblx' },
      { lostTable: { table: 'tblx', from: 1 } },
      { hiddenBase: 'appx' },
    ];
    for (const options of wrong) expect(() => airtableWorld(options)).toThrow(/no (table|base)/);
  });
});

describe('world', () => {
  beforeAll(prepareKit, 60_000);

  const all = (world: FakeWorld) =>
    Promise.all(TABLES.map(([base, table]) => whole(world, base, table)));

  it('has the objects, ids and times the fake says a complete read gives', async () => {
    const world = airtableFake.world();
    expect(airtableFake.objects.map((o) => o.key)).toEqual(TABLES.map((t) => t.join(':')));
    const reads = await all(world);
    TABLES.forEach(([base, table], i) => {
      const { rows, columns, ...object } = objectOf(base, table);
      const { records = [], ids = [] } = reads[i] ?? {};
      expect(rows.map((row) => row.id).sort()).toEqual([...ids].sort());
      expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
      expect(object).toMatchObject({ idField: 'id', changes: 'full', paging: 'cursor' });
      expect(columns[0]).toBe('id');
      expect(new Set(columns).size).toBe(columns.length);
      const made = new Map(records.map((r) => [r.id, r.createdTime]));
      for (const { id, changedAt, cells = {} } of rows) {
        expect(changedAt).toBeNull();
        expect(cells.id).toBe(id);
        if ('createdTime' in cells) expect([id, cells.createdTime]).toEqual([id, made.get(id)]);
        for (const column of Object.keys(cells)) expect(columns).toContain(column);
      }
      const written = new Set(rows.flatMap((row) => Object.keys(row.cells ?? {})));
      expect([...written].sort()).toEqual([...columns].sort());
    });
  });

  it('has the texts the fake says, and nothing where it says nothing', async () => {
    const world = airtableFake.world();
    const PLAIN = ['singleLineText', 'multilineText', 'richText', 'email', 'url', 'phoneNumber'];
    let [seen, none] = [0, 0];
    for (const [base, table] of TABLES) {
      const { rows, columns } = objectOf(base, table);
      const fields = await schemaOf(world, base, table);
      const cells = new Map(
        (await whole(world, base, table)).records.map((r) => [r.id, r.fields as JsonObject]),
      );
      for (const { id, type, name } of fields) {
        // The two whose column has another name are looked up by it.
        const renamed: Record<string, string> = {
          [FIELD.oddNameAgain]: 'Name_2',
          [FIELD.ownId]: 'id_2',
        };
        const column = renamed[id as string] ?? (name as string);
        if (!columns.includes(column)) continue;
        for (const row of rows) {
          if (!Object.hasOwn(row.cells ?? {}, column)) continue;
          const cell = row.cells?.[column];
          const value = cells.get(row.id)?.[id as string];
          if (value === undefined) {
            none += 1;
            expect([row.id, column, cell]).toEqual([row.id, column, null]);
          } else if (PLAIN.includes(type as string)) {
            seen += 1;
            expect([row.id, column, cell]).toEqual([row.id, column, value]);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(480);
    expect(none).toBeGreaterThan(600);
  });

  it('has the files the fake says: all attachments but those of a lookup', async () => {
    const world = airtableFake.world();
    const files: unknown[] = [];
    for (const [base, table] of TABLES) {
      const own = (await schemaOf(world, base, table)).filter(
        (f) => f.type === 'multipleAttachments',
      );
      for (const { id: recordId, fields } of (await whole(world, base, table)).records) {
        for (const { id } of own) {
          const list = ((fields as JsonObject)[id as string] ?? []) as JsonObject[];
          for (const { id: file, filename: name, size } of list) {
            const object = `${base}:${table}`;
            files.push({ id: `${object}:${recordId}:${file}`, name, size, object, recordId });
          }
        }
      }
    }
    const byId = (list: readonly unknown[]) =>
      [...(list as { id: string }[])].sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(byId(files)).toEqual(byId(airtableFake.files ?? []));
    expect(files).toHaveLength(6);
  });

  it('says as many notices as there are cells in error and AI texts not ready', async () => {
    const { records } = await whole(airtableFake.world(), BOAT_YARD, ODDITIES);
    const text = JSON.stringify(records);
    const count = (part: string) => text.split(part).length - 1;
    const sum = (code: string) =>
      airtableFake.notices.filter((n) => n.code === code).reduce((n, one) => n + one.count, 0);
    expect(sum('error_cells')).toBe(count('"error":"#ERROR!"') + count('"specialValue"'));
    expect(sum('ai_not_ready')).toBe(count('"state":"loading"') + count('"state":"error"'));
  });

  it('is fresh each time: what one does, no other sees', async () => {
    const one = airtableFake.world();
    const object = objectOf(CLUBHOUSE, MEMBERS).key;
    one.addField(object);
    one.deleteRow(object, member(1));
    const other = airtableFake.world();
    expect(await schemaOf(other, CLUBHOUSE, MEMBERS)).toHaveLength(3);
    expect((await whole(other, CLUBHOUSE, MEMBERS)).ids).toHaveLength(3);
    expect((await whole(one, CLUBHOUSE, MEMBERS)).ids).toHaveLength(2);
  });

  it('adds a field in front of the others, with a value in every record', async () => {
    const world = airtableWorld();
    for (const [base, table] of TABLES) {
      const before = await schemaOf(world, base, table);
      world.addField(`${base}:${table}`);
      world.addField(`${base}:${table}`);
      const after = await schemaOf(world, base, table);
      expect([after[0], ...after.slice(3)]).toEqual(before);
      const [, two, one] = after.map((f) => f.id as string);
      expect(two).not.toBe(one);
      for (const { fields } of (await whole(world, base, table)).records) {
        expect(fields).toMatchObject({ [one as string]: 'new', [two as string]: 'new' });
      }
    }
  });

  it('knows no object or record that is not there', () => {
    const world: AirtableWorld = airtableWorld();
    const object = objectOf(BOAT_YARD, BOATS).key;
    expect(() => world.addField('boats')).toThrow(/has no boats/);
    expect(() => world.addRow(`${CLUBHOUSE}:${BOATS}`)).toThrow(/has no app/);
    expect(() => world.deleteRow(object, visit(1))).toThrow(/has no rec/);
  });

  it('is entered signed in first and with the token second, and names its hosts and its cursor', () => {
    expect(airtableVendor.hosts).toEqual(['api.airtable.com', 'airtable.com']);
    expect(airtableVendor.entries).toEqual([
      { connector: 'airtable_signin', settings: {}, secrets: {} },
      { connector: 'airtable', settings: {}, secrets: { token: AIRTABLE_TOKEN } },
    ]);
    expect(Object.keys(airtableVendor.cursorNames ?? {})).toEqual(['offset']);
    expect(airtableVendor.cursorNames?.offset?.trim()).not.toBe('');
    expect(airtableFake).toMatchObject({ params: {}, posts: [], account: { label: null } });
    for (const name of ['posts', 'files', 'pipelines', 'users', 'objects', 'notices'] as const) {
      expect([name, name in airtableVendor]).toEqual([name, name === 'posts']);
    }
    for (const name of ['pipelines', 'users', 'offsetLists']) {
      expect(airtableFake).not.toHaveProperty(name);
    }
  });

  it('takes for reading exactly the paths it answers', () => {
    const why = (url: string, method = 'GET') =>
      badRequest(airtableFake, { method, url: `https://api.airtable.com${url}`, body: '' });
    for (const url of [WHOAMI, BASES, tablesOf(BOAT_YARD), boats(100, 'itrx/recx')]) {
      expect(why(url)).toBeNull();
      expect(why(url, 'POST')).toContain('POST');
    }
    for (const url of [
      `${boats()}#x`,
      '/oauth2/v1/token',
      `/v0/${BOAT_YARD}/${BOATS}/${boat(1)}`,
    ]) {
      expect(why(url)).not.toBeNull();
    }
    const asked = (url: string) => airtableFake.asked(request(url));
    expect([boats(), boats(7), BASES, tablesOf(BOAT_YARD), WHOAMI].map(asked)).toEqual([
      100,
      7,
      null,
      null,
      null,
    ]);
  });

  it('hands edit a flat row, and puts what was changed back in its place', async () => {
    const world = airtableWorld();
    const { edit } = airtableFake;
    for (const [base, table] of TABLES) {
      const { raw } = objectOf(base, table);
      expect(raw.id).toBe('id');
      const req = request(page(base, table, 2));
      const { body } = await ask(world, page(base, table, 2));
      expect(edit(req, body, {})).toEqual(body);
      const flat: JsonObject[] = [];
      const out = edit(req, body, {
        row(row) {
          flat.push(row);
          return { ...row, [raw.id]: 'other', [raw.text]: 'text' };
        },
      });
      const [first] = body.records;
      expect(flat[0]).toEqual({ id: first.id, createdTime: first.createdTime, ...first.fields });
      expect((out.records as JsonObject[])[0]).toEqual({
        id: 'other',
        createdTime: first.createdTime,
        fields: { ...first.fields, [raw.text]: 'text' },
      });
      const without = edit(req, body, { row: ({ id: _id, ...row }) => row });
      expect((without.records as JsonObject[])[0]).toEqual({
        createdTime: first.createdTime,
        fields: first.fields,
      });
      expect(edit(req, body, { noRows: true, next: 'n' })).toEqual({ records: [], offset: 'n' });
    }
    const bases = (await ask(world, BASES)).body;
    expect(edit(request(BASES), bases, { noRows: true, next: 'n' })).toEqual({
      bases: [],
      offset: 'n',
    });
    const { tables } = (await ask(world, tablesOf(BOAT_YARD))).body;
    expect(edit(request(tablesOf(BOAT_YARD)), { tables }, { next: 'n' })).toEqual({ tables });
    const me = (await ask(world, WHOAMI)).body;
    expect(edit(request(WHOAMI), me, { next: 'n', noRows: true })).toEqual(me);
  });

  it('has a clock that shows the waits of a started source, not its requests', async () => {
    const s = await startSource(sample, sampleFake);
    try {
      const clock = clockOfWaits(() => s);
      const from = clock.now().getTime();
      await s.drive('people');
      expect(s.handed.length).toBeGreaterThan(3);
      // The kit's own clock moved 200 ms for each request, and by the pace of the sample.
      const passed = clock.now().getTime() - from;
      expect(passed).toBeLessThan(200);
      await s.clock.sleep(500);
      expect(clock.now().getTime() - from).toBe(passed + 500);
      clock.advance(50);
      expect(clock.now().getTime() - from).toBe(passed + 550);
    } finally {
      await s.close();
    }
  });
});
