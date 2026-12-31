// The odd tables of fakes/notion.ts (`fullNotionFake`): what their lists and schemas show, the odd
// rows, the values cut at 25, the wide table, and that the hand-written cells and notices are those
// of the rules.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { RecordedRequest, TestReply } from '@erp/egress/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { joinFields } from '../../../src/intake/sources/cells.ts';
import {
  fieldsOf,
  fill,
  type NotionRow,
  propertiesOf,
  rowOf,
  sumNotices,
} from '../../../src/intake/sources/notion-cells.ts';
import { groupsOf, isPropertyId } from '../../../src/intake/sources/notion-ids.ts';
import {
  BERTH_LOG,
  BERTHS,
  CREWS,
  crewRow,
  type FakeTable,
  fullNotionFake,
  GEAR,
  gearRow,
  JOBS,
  LOOSE,
  listNotices,
  MIRROR,
  MIRROR_DATABASE,
  makeNotionFake,
  NOTION_TOKEN,
  type NotionFake,
  type NotionWorld,
  OLD_JOBS,
  oddRow,
  PROJECTS_DATABASE,
  SALARIES,
  TALLIES,
  tallyRow,
  UNNAMED,
  WIDE,
  WIDE_DATABASE,
  wideRow,
  wideTable,
} from './fakes/notion.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

async function ask(
  world: NotionWorld,
  url: string,
  body?: Json,
): Promise<{ status: number; body: JsonObject }> {
  const [path = ''] = url.split('?');
  const request: RecordedRequest = {
    method: body === undefined ? 'GET' : 'POST',
    url,
    path,
    query: {},
    headers: {
      authorization: `Bearer ${NOTION_TOKEN}`,
      'notion-version': '2026-12-01',
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? '' : JSON.stringify(body),
  };
  const reply: TestReply = await world.answer(request, new Set([NOTION_TOKEN]));
  if ('hang' in reply) throw new Error('the fake hangs');
  return { status: reply.status, body: JSON.parse(String(reply.body)) as JsonObject };
}

const results = (body: JsonObject) => body.results as JsonObject[];

/** Every result of a search, page by page. */
async function search(world: NotionWorld, what: string, size = 100): Promise<JsonObject[][]> {
  const pages: JsonObject[][] = [];
  let cursor: string | null = null;
  do {
    const { body } = await ask(world, '/v1/search', {
      filter: { property: 'object', value: what },
      page_size: size,
      ...(cursor !== null && { start_cursor: cursor }),
    });
    pages.push(results(body));
    cursor = body.next_cursor as string | null;
  } while (cursor !== null);
  return pages;
}

const schemaOf = async (world: NotionWorld, table: string) =>
  (await ask(world, `/v1/data_sources/${table}`)).body.properties as Record<string, JsonObject>;

async function fieldsIn(world: NotionWorld, table: string) {
  return fieldsOf(await schemaOf(world, table));
}

/** All pages of rows of a table, each with every property a source would ask for. */
async function pagesOf(world: NotionWorld, table: string, ids: readonly string[]) {
  const names = ids.map((id) => `filter_properties=${id}`).join('&');
  const all: JsonObject[] = [];
  let cursor: string | null = null;
  do {
    const { status, body } = await ask(world, `/v1/data_sources/${table}/query?${names}`, {
      sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
      archive_status: 'all',
      page_size: 100,
      ...(cursor !== null && { start_cursor: cursor }),
    });
    expect(status).toBe(200);
    all.push(...results(body));
    cursor = body.next_cursor as string | null;
  } while (cursor !== null);
  return all;
}

async function items(world: NotionWorld, page: string, property: string) {
  const { status, body } = await ask(world, `/v1/pages/${page}/properties/${property}`);
  expect(status).toBe(200);
  return body;
}

/** The rows of a table as `rowOf` gives them, with no further call. */
async function rowsOf(world: NotionWorld, table: string) {
  const { fields } = await fieldsIn(world, table);
  const pages = await pagesOf(world, table, propertiesOf(fields));
  return { fields, rows: pages.map((page) => rowOf([page], fields) as NotionRow) };
}

const cellsOf = (fields: readonly { column: string }[], row: NotionRow) =>
  Object.fromEntries(fields.map((field, i) => [field.column, row.cells[i] ?? null]));

const tableIds = fullNotionFake.objects.map((object) => object.key);
const objectOf = (key: string) => {
  const object = fullNotionFake.objects.find((o) => o.key === key);
  if (object === undefined) throw new Error(`no object ${key}`);
  return object;
};
const world = () => {
  const made = fullNotionFake.world();
  made.set({ queryLimit: 10_000 });
  return made;
};
const opened = (fake: NotionFake) => fake.world();

describe('tables', () => {
  it('holds ten tables, the largest first, and two of the earlier ones unchanged', () => {
    expect(tableIds).toHaveLength(10);
    expect(tableIds[0]).toBe(BERTH_LOG);
    expect(tableIds).toContain(BERTHS);
    expect(tableIds).not.toContain(SALARIES);
    const rows = fullNotionFake.objects.map((o) => o.rows.length);
    expect(rows[0]).toBe(Math.max(...rows));
    const added = fullNotionFake.objects.filter((o) => o.key !== BERTH_LOG && o.key !== BERTHS);
    expect(added.every((o) => o.rows.length >= 2 && o.rows.length <= 40)).toBe(true);
    expect(added.reduce((sum, o) => sum + o.rows.length, 0)).toBeLessThanOrEqual(300);
  });

  it('names for every table the rows edited since the minute of its time, not all of them', () => {
    for (const { key, since, rows, raw } of fullNotionFake.objects) {
      const from = `${since?.at.slice(0, 16)}:00.000Z`;
      const changed = rows.filter((row) => (row.changedAt ?? '') >= from).map((row) => row.id);
      expect([...(since?.ids ?? [])].sort(), key).toEqual(changed.sort());
      expect(changed.length, key).toBeGreaterThan(0);
      expect(changed.length, key).toBeLessThan(rows.length);
      expect(raw.textColumn).toBe('Name');
    }
  });

  it('lists in Projects three data sources and one that cannot be read', async () => {
    const w = world();
    const { body } = await ask(w, `/v1/databases/${PROJECTS_DATABASE}`);
    expect((body.data_sources as JsonObject[]).map((s) => [s.id, s.name])).toEqual([
      [JOBS, 'Jobs'],
      [OLD_JOBS, 'Jobs'],
      [UNNAMED, ''],
      [SALARIES, 'Salaries'],
    ]);
    expect((await ask(w, `/v1/data_sources/${SALARIES}`)).status).toBe(404);
  });

  it('finds by search a table whose database is a 404, one under a page, and not the crews', async () => {
    const w = world();
    const found = (await search(w, 'data_source')).flat();
    const ids = found.map((one) => one.id);
    expect(ids).toContain(MIRROR);
    expect(ids).not.toContain(CREWS);
    expect(ids).not.toContain(SALARIES);
    expect((await ask(w, `/v1/databases/${MIRROR_DATABASE}`)).status).toBe(404);
    const parent = (key: string) => found.find((one) => one.id === key)?.parent as JsonObject;
    expect(parent(LOOSE).type).toBe('page_id');
    expect(parent(MIRROR)).toMatchObject({
      type: 'data_source_id',
      database_id: MIRROR_DATABASE,
    });
    expect((await ask(w, `/v1/data_sources/${CREWS}`)).status).toBe(200);
  });

  it('shows the crews by their pages, and three pages outside tables', async () => {
    const pages = (await search(world(), 'page')).flat();
    const parents = pages.map((page) => page.parent as JsonObject);
    expect(parents.some((parent) => parent.data_source_id === CREWS)).toBe(true);
    expect(parents.filter((parent) => parent.type !== 'data_source_id')).toHaveLength(3);
    // The search for pages ends after ten pages.
    expect(pages.length).toBeLessThanOrEqual(1_000);
  });

  it('repeats a data source of the page before, by option', async () => {
    for (const repeatedSource of [false, true]) {
      const w = world();
      w.set({ repeatedSource });
      const pages = await search(w, 'data_source', 3);
      const ids = pages.flat().map((one) => one.id);
      expect(new Set(ids).size).toBe(9);
      expect(ids.length > 9).toBe(repeatedSource);
      expect(pages.every((page) => page.length <= 3)).toBe(true);
      if (repeatedSource) expect(pages[1]?.[0]?.id).toBe(pages[0]?.at(-1)?.id);
    }
  });

  it('has every type of column, one unknown, and the odd names and ids', async () => {
    const w = world();
    const all = await Promise.all(tableIds.map((id) => schemaOf(w, id)));
    const types = new Set(all.flatMap((schema) => Object.values(schema).map((p) => p.type)));
    expect([...types].sort()).toEqual(
      [
        'button',
        'checkbox',
        'created_by',
        'created_time',
        'date',
        'email',
        'files',
        'formula',
        'hologram',
        'last_edited_by',
        'last_edited_time',
        'multi_select',
        'number',
        'people',
        'phone_number',
        'place',
        'relation',
        'rich_text',
        'rollup',
        'select',
        'status',
        'title',
        'unique_id',
        'url',
        'verification',
      ].sort(),
    );
    const schema = await schemaOf(w, GEAR);
    expect(Object.keys(schema)).toEqual(
      expect.arrayContaining(['id', 'created_time', 'Due', 'Due (end)', '', 'Code', 'code']),
    );
    expect(Object.hasOwn(schema, '__proto__')).toBe(true);
    const ids = Object.values(schema).map((p) => p.id as string);
    expect(ids).toEqual(expect.arrayContaining(['%3AUP%3C', 'f%5C%5C%3Ap', 'a%2Fb', 'kr!o']));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(isPropertyId)).toBe(true);
  });

  it('adds a column whose id no rule takes, by option, and it is left out and counted', async () => {
    const w = world();
    const before = await fieldsIn(w, GEAR);
    w.set({ refusedId: true });
    const after = await fieldsIn(w, GEAR);
    expect((await schemaOf(w, GEAR)).Refused?.id).toBe('%2e%2e');
    expect(after.fields).toEqual(before.fields);
    expect(after.notices).toContainEqual({ code: 'column_not_readable', count: 1 });
  });

  it('leaves out the relation to a table that is not shared and keeps its rollup', async () => {
    const schema = await schemaOf(world(), TALLIES);
    expect(Object.keys(schema)).not.toContain('Pay');
    expect(Object.keys(schema)).toContain('Berths');
    expect(schema['Pay sum']).toMatchObject({ rollup: { relation_property_id: 'rel2' } });
  });

  it('gives the notices of fields that are written as those of the lists', async () => {
    const w = world();
    const made: unknown[] = [];
    for (const id of tableIds) {
      const { notices } = await fieldsIn(w, id);
      made.push(...notices.map((notice) => ({ ...notice, object: id })));
    }
    // `relation_hidden` is the one the source of the lists adds itself.
    const written = listNotices.fields.filter((n) => n.code !== 'relation_hidden');
    expect(made).toEqual(expect.arrayContaining(written));
    expect(made).toHaveLength(written.length);
  });

  it('has the tables and pages that the notices of the list of tables count', async () => {
    const w = world();
    const found = (await search(w, 'data_source')).flat();
    const named = new Set(found.map((one) => one.id));
    const pages = (await search(w, 'page')).flat().map((page) => page.parent as JsonObject);
    const byPage = pages.filter((p) => p.type === 'data_source_id' && !named.has(p.data_source_id));
    const listed = new Set<unknown>();
    const parents = [...found.map((one) => one.parent as JsonObject), ...byPage];
    for (const id of new Set(parents.map((p) => p.database_id).filter(Boolean))) {
      const { status, body } = await ask(w, `/v1/databases/${id}`);
      if (status === 200) for (const s of body.data_sources as JsonObject[]) listed.add(s.id);
    }
    const refused: unknown[] = [];
    for (const id of listed) {
      if ((await ask(w, `/v1/data_sources/${id}`)).status === 404) refused.push(id);
    }
    expect(refused).toEqual([SALARIES]);
    const counts = {
      table_parent_hidden: [...named].filter((id) => !listed.has(id)).length,
      table_not_readable: refused.length,
      pages_outside: pages.filter((p) => p.type !== 'data_source_id').length,
      list_may_be_short: new Set(byPage.map((p) => p.data_source_id)).size,
    };
    expect(Object.fromEntries(listNotices.objects.map((n) => [n.code, n.count]))).toEqual(counts);
  });

  it('names in a relation the database that its table is in', async () => {
    const w = world();
    for (const [table, column] of [
      [CREWS, 'Links'],
      [TALLIES, 'Berths'],
    ] as const) {
      const relation = (await schemaOf(w, table))[column]?.relation as JsonObject;
      const target = (await ask(w, `/v1/data_sources/${relation.data_source_id}`)).body;
      expect((target.parent as JsonObject).database_id).toBe(relation.database_id);
    }
  });

  it('has for users a person with and without e-mail, one without a name, and a bot', async () => {
    const users = results((await ask(world(), '/v1/users')).body);
    const emails = users.map((user) => (user.person as JsonObject | undefined)?.email);
    expect(emails.filter(Boolean).length).toBeGreaterThan(0);
    expect(users.some((user, i) => user.type === 'person' && !emails[i])).toBe(true);
    expect(users.some((user) => user.type === 'person' && user.name === null)).toBe(true);
    const bots = users.filter((user) => user.type === 'bot').length;
    expect(listNotices.users).toEqual([{ code: 'bots_left_out', count: bots }]);
  });
});

describe('odd rows', () => {
  it('has an archived row, and the property no schema names in a synced table', async () => {
    const w = world();
    const old = await pagesOf(w, OLD_JOBS, ['title']);
    expect(old.filter((page) => page.is_archived === true)).toHaveLength(1);
    const mirror = await pagesOf(w, MIRROR, ['sy%3Ant']);
    for (const page of mirror) {
      const properties = page.properties as Record<string, JsonObject>;
      expect(Object.keys(properties)).toContain('_external_object_url');
      expect(properties.Name?.id).toBe('sy%3Ant');
    }
    expect(Object.keys(await schemaOf(w, MIRROR))).not.toContain('_external_object_url');
  });

  it('gives a trashed row, a data source between the rows and a bare page, by option', async () => {
    const w = world();
    const plain = await pagesOf(w, JOBS, ['title']);
    expect(plain.map((p) => p.object)).toEqual(['page', 'page', 'page']);
    expect(plain.every((p) => p.in_trash === false && p.properties !== undefined)).toBe(true);
    const id = oddRow('jobs', 2);
    w.set({ trashedRow: id });
    expect((await pagesOf(w, JOBS, ['title'])).find((p) => p.id === id)?.in_trash).toBe(true);
    w.set({ trashedRow: null, bareRow: id });
    const bare = (await pagesOf(w, JOBS, ['title'])).find((p) => p.id === id);
    expect(bare && Object.hasOwn(bare, 'properties')).toBe(false);
    w.set({ bareRow: null, sourceAmongRows: true });
    const among = await pagesOf(w, JOBS, ['title']);
    expect(among.map((p) => p.object)).toEqual(['page', 'data_source', 'page', 'page']);
    const { fields } = await fieldsIn(w, JOBS);
    expect(rowOf([among[1]], fields).kind).toBe('other');
    // It takes the place of a row: no answer holds more than was asked for.
    const { body } = await ask(w, `/v1/data_sources/${JOBS}/query`, { page_size: 2 });
    expect(results(body).map((p) => p.object)).toEqual(['page', 'data_source']);
    expect(body.has_more).toBe(true);
  });
});

describe('cuts', () => {
  const rowOfCrew = async (w: NotionWorld, n: number) => {
    const { rows } = await rowsOf(w, CREWS);
    return rows.find((row) => row.id === crewRow(n)) as NotionRow;
  };
  const property = async (w: NotionWorld, table: string, row: string, name: string) => {
    const page = (await pagesOf(w, table, propertiesOf((await fieldsIn(w, table)).fields))).find(
      (one) => one.id === row,
    );
    const properties = (page?.properties ?? {}) as Record<string, JsonObject>;
    return properties[name] as JsonObject;
  };

  it('has two tables with gaps, and rows with gaps have minutes of their own', async () => {
    const w = world();
    const cut: string[] = [];
    for (const id of tableIds.filter((one) => one !== BERTH_LOG)) {
      const { rows } = await rowsOf(w, id);
      const gapped = rows.filter((row) => row.gaps.length > 0);
      if (gapped.length === 0) continue;
      cut.push(id);
      for (const row of gapped) {
        const minute = row.created.slice(0, 16);
        expect(rows.filter((r) => r.created.startsWith(minute))).toHaveLength(1);
        expect(objectOf(id).since?.ids).not.toContain(row.id);
      }
      expect(gapped.flatMap((row) => row.gaps).length).toBeGreaterThan(1);
    }
    expect(cut.sort()).toEqual([CREWS, TALLIES].sort());
    const crews = (await rowsOf(w, CREWS)).rows.flatMap((row) => row.gaps);
    // More gaps than the three calls a page has for them.
    expect(crews.length).toBeGreaterThan(3);
  });

  it('cuts a relation at 25 links and says so', async () => {
    const w = world();
    for (const n of [1, 2]) {
      const value = await property(w, CREWS, crewRow(n), 'Links');
      expect(value.relation).toHaveLength(25);
      expect(value.has_more).toBe(true);
    }
    const whole = await items(w, crewRow(2), 'lnk1');
    expect(results(whole)).toHaveLength(60);
    expect(whole.has_more).toBe(false);
  });

  it('cuts 27 people to 25 without a sign, like 25', async () => {
    const w = world();
    for (const [n, all] of [
      [3, 27],
      [5, 25],
    ] as const) {
      expect((await property(w, CREWS, crewRow(n), 'Crew')).people).toHaveLength(25);
      expect(results(await items(w, crewRow(n), 'crw1'))).toHaveLength(all);
    }
  });

  it('leaves out the mentions past 25, or writes them as Untitled by option', async () => {
    for (const mentionsPastCut of ['left_out', 'untitled'] as const) {
      const w = world();
      w.set({ mentionsPastCut });
      const pieces = (await property(w, CREWS, crewRow(4), 'Story')).rich_text as JsonObject[];
      expect(pieces).toHaveLength(mentionsPastCut === 'left_out' ? 25 : 40);
      expect(pieces.filter((p) => p.plain_text === 'Untitled')).toHaveLength(
        mentionsPastCut === 'left_out' ? 0 : 15,
      );
      const row = await rowOfCrew(w, 4);
      expect(row.gaps).toMatchObject([{ column: 'Story', sure: false }]);
      expect(results(await items(w, crewRow(4), 'sto1'))).toHaveLength(40);
    }
  });

  it('pages the property endpoint at the size asked', async () => {
    const { body } = await ask(world(), `/v1/pages/${crewRow(2)}/properties/lnk1?page_size=50`);
    expect(results(body)).toHaveLength(50);
    expect(body.has_more).toBe(true);
  });

  it('says of a calculated rollup incomplete while items follow, and unsupported with items', async () => {
    const w = world();
    const url = `/v1/pages/${tallyRow(3)}/properties/rc1?page_size=100`;
    const first = (await ask(w, url)).body;
    expect((first.property_item as JsonObject).rollup).toMatchObject({ type: 'incomplete' });
    expect(results(first).every((item) => item.type === 'relation')).toBe(true);
    const last = (await ask(w, `${url}&start_cursor=${first.next_cursor}`)).body;
    expect((last.property_item as JsonObject).rollup).toMatchObject({ type: 'number' });
    expect(results(first).length + results(last).length).toBe(101);
    const seen = await items(w, tallyRow(3), 'ru1');
    expect((seen.property_item as JsonObject).rollup).toMatchObject({ type: 'unsupported' });
    expect(results(seen)).toHaveLength(3);
  });

  it('holds 25 entries of a rollup array in the row and more on the endpoint', async () => {
    const w = world();
    for (const [name, id] of [
      ['Depths', 'rn1'],
      ['Notes', 'rt1'],
    ] as const) {
      const value = await property(w, TALLIES, tallyRow(2), name);
      expect((value.rollup as JsonObject).array).toHaveLength(25);
      expect(results(await items(w, tallyRow(2), id))).toHaveLength(30);
    }
  });
});

describe('wide', () => {
  it('is no table of the full fake', async () => {
    expect(tableIds).not.toContain(WIDE);
    const w = world();
    for (const id of tableIds) {
      expect(Object.keys(await schemaOf(w, id)).length).toBeLessThanOrEqual(100);
    }
  });

  it('has 130 properties in two groups and 12 rows in one minute', async () => {
    const table: FakeTable = wideTable();
    const w = opened(makeNotionFake({ tables: [table], databases: [WIDE_DATABASE] }));
    const { fields } = await fieldsIn(w, WIDE);
    const ids = propertiesOf(fields);
    expect(ids).toHaveLength(130);
    const { groups, left } = groupsOf(ids);
    expect(groups.map((g) => g.length)).toEqual([100, 30]);
    expect(left).toEqual([]);
    const rows = await pagesOf(w, WIDE, groups[1] as string[]);
    const minutes = rows.map((row) => String(row.created_time).slice(0, 16));
    expect(Math.max(...minutes.map((m) => minutes.filter((o) => o === m).length))).toBe(12);
    const from = `${table.since.at.slice(0, 16)}:00.000Z`;
    const changed = rows.filter((row) => String(row.last_edited_time) >= from);
    expect(changed.map((row) => row.id)).toEqual(table.since.ids);
    const first = await pagesOf(w, WIDE, ids.slice(0, 100));
    const second = await pagesOf(w, WIDE, ids.slice(100));
    const row = rowOf([first[0], second[0]], fields) as NotionRow;
    expect(row.id).toBe(wideRow(1));
    expect(cellsOf(fields, row)).toMatchObject(table.rows[0]?.cells ?? {});
  });
});

describe('expected', () => {
  it('writes a cell of every column of every table', () => {
    for (const { key, columns, rows } of fullNotionFake.objects) {
      const bare = columns.filter(
        (column) => !rows.some((row) => Object.hasOwn(row.cells ?? {}, column)),
      );
      expect(bare, key).toEqual([]);
    }
  });

  it('names the columns of each table as the source will', async () => {
    const w = world();
    for (const { key, columns } of fullNotionFake.objects) {
      const { fields } = await fieldsIn(w, key);
      const joined = joinFields([{ items: fields, cursor: null }]).fields;
      expect(
        joined.map((field) => field.column),
        key,
      ).toEqual(columns);
    }
  });

  it('names in every notice a column that its table has', () => {
    for (const notice of [...fullNotionFake.notices, ...listNotices.fields]) {
      const columns = objectOf(notice.object ?? '').columns;
      if (notice.column !== undefined) expect(columns).toContain(notice.column);
    }
  });

  it('gives by rowOf the cells of the rows that need no further call', async () => {
    const w = world();
    let compared = 0;
    for (const { key, rows: written } of fullNotionFake.objects) {
      const { fields, rows } = await rowsOf(w, key);
      for (const { id, cells, changedAt } of written) {
        const row = rows.find((one) => one.id === id) as NotionRow;
        expect(row.changedAt, id).toBe(changedAt);
        if (cells === undefined || row.gaps.length > 0) continue;
        compared += 1;
        const got = cellsOf(fields, row);
        for (const [column, cell] of Object.entries(cells)) {
          expect(got[column], `${key} ${id} ${column}`).toBe(cell);
        }
      }
    }
    expect(compared).toBeGreaterThan(30);
  });

  it('gives the cells and notices of a read with three calls a page for cut lists', async () => {
    const w = world();
    const sums: unknown[] = [];
    for (const { key, rows: written } of fullNotionFake.objects) {
      const { fields, rows } = await rowsOf(w, key);
      // Sure ones first, then by row, then by column.
      const gaps = rows
        .flatMap((row, at) => row.gaps.map((gap) => ({ at, gap })))
        .sort(
          (a, b) => Number(b.gap.sure) - Number(a.gap.sure) || a.at - b.at || a.gap.at - b.gap.at,
        );
      for (const { at, gap } of gaps.slice(0, 3)) {
        const row = rows[at] as NotionRow;
        const answer = await items(w, row.id, gap.property);
        expect(answer.has_more).toBe(false);
        const now = row.gaps.find((one) => one.property === gap.property);
        if (now) rows[at] = fill(row, now, results(answer), true);
      }
      for (const { id, cells } of written) {
        const got = cellsOf(fields, rows.find((one) => one.id === id) as NotionRow);
        for (const [column, cell] of Object.entries(cells ?? {})) {
          expect(got[column], `${key} ${id} ${column}`).toBe(cell);
        }
      }
      const notices = sumNotices(rows.flatMap((row) => row.notices));
      sums.push(...notices.map((notice) => ({ ...notice, object: key })));
    }
    expect(sums).toEqual(expect.arrayContaining([...fullNotionFake.notices]));
    expect(sums).toHaveLength(fullNotionFake.notices.length);
  });

  it('keeps the address of no file in a cell', () => {
    const gear = objectOf(GEAR).rows.find((row) => row.id === gearRow(2));
    expect(gear?.cells?.Papers).not.toContain('example.net');
  });
});
