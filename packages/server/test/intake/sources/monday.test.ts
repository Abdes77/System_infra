// The source `monday` against the made-up monday.com of fakes/monday.ts, through the real runner: its
// lists, the read of a board by one cursor, and every way an answer can be wrong that only the
// question shows. The numbers of the requests are written out by hand. Subitems, levels and the cases
// of the kit are in files of their own (TIMPVDS03d).
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getIntakeSource,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourceUser,
} from '../../../src/intake/sources/index.ts';
import { callsFor, cursorOf, placeIn, waitBefore } from '../../../src/intake/sources/monday.ts';
import { savedTypes, sumNotices } from '../../../src/intake/sources/monday-cells.ts';
import { newCourse } from '../../../src/intake/sources/monday-long.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import {
  type Asked,
  BOARDS,
  EVERY_TYPE_CHILDREN,
  type Failure,
  ID_FIELD,
  JOB_CHILDREN,
  LIST_NOTICES,
  type MondayWorld,
  mondayFake,
  ORDER_COUNT,
} from './fakes/monday.ts';
import {
  type Drive,
  type DriveOptions,
  type Fault,
  faults,
  prepareKit,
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

const found = getIntakeSource('monday');
if (found === undefined) throw new Error('the source monday is not registered');
const monday = found;

let s: StartedSource;
let world: MondayWorld;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(monday, mondayFake);
  world = s.world as MondayWorld;
  // The waits of a read pass at the vendor too.
  world.clock.follow(() => s.clock.now());
});
afterEach(() => s.close());

// ---------- small ways to ask ----------

const { orders } = BOARDS;
const PAGES = ['page', 'page_levels', 'page_group'] as const;
const MINUTE = 60_000;

const fakeOf = (object: string) => {
  const one = mondayFake.objects.find((o) => o.key === object);
  if (one === undefined) throw new Error(`the fake has no ${object}`);
  return one;
};
const ofBoards = mondayFake.objects.filter(({ key }) => !key.includes('.'));

const askedOf = (...names: Asked['document'][]): JsonObject[] =>
  world.asked.filter(({ document }) => names.includes(document)).map(({ variables }) => variables);
/** The rows each request for a page asked for, in order. */
const limits = (): Json[] => askedOf(...PAGES).map(({ limit }) => limit ?? null);

const stoppedWith = (d: Drive) => (d.end.state === 'stopped' ? d.end.code : d.end.state);
async function whole(object: string, options: DriveOptions = {}): Promise<Drive> {
  const d = await s.drive(object, options);
  expect(stoppedWith(d)).toBe('done');
  return d;
}
/** Runs `change` once, after page `page`. */
const after = (page: number, change: () => void): DriveOptions => ({
  afterPage: ({ pages }) => {
    if (pages === page) change();
  },
});

/** Changes the answers to these documents, or only the one with this number. */
function rewrite(
  names: readonly Asked['document'][],
  change: (data: JsonObject, asked: Asked) => JsonObject,
  only?: number,
): void {
  let n = 0;
  world.switches.rewrite = (body, asked) => {
    if (!names.includes(asked.document)) return body;
    n += 1;
    if (only !== undefined && n !== only) return body;
    return { ...body, data: change(body.data as JsonObject, asked) };
  };
}
/** The same for the one board of a page. */
const rewriteBoard = (change: (board: JsonObject) => Json, only?: number): void =>
  rewrite(PAGES, (data) => ({ ...data, boards: (data.boards as JsonObject[]).map(change) }), only);
const pageOf = (board: JsonObject) => board.items_page as { cursor: Json; items: JsonObject[] };
const withItems = (board: JsonObject, items: JsonObject[]): JsonObject => ({
  ...board,
  items_page: { ...pageOf(board), items },
});

const objectList = async (): Promise<{ items: SourceObject[]; notices: SourceNotice[] }> => {
  const pages = await s.all('objects');
  return {
    items: pages.flatMap((page) => page.items),
    notices: sumNotices(pages.flatMap((page) => page.notices ?? []) as never),
  };
};
const refusedAs = (code: string) => ({ ok: false, code });
const PARAMS = { params: {} };

describe('account', () => {
  it('is the one of the token, by its id', async () => {
    expect(await askSource(await s.open(), 'account', {})).toEqual({
      ok: true,
      value: mondayFake.account,
    });
    expect(world.asked.map(({ document }) => document)).toEqual(['account']);
  });

  it('is never one without an id, and never an empty body', async () => {
    const open = await s.open();
    rewrite(['account'], () => ({ me: { id: '1', account: { id: '', name: 'No id' } } }));
    expect(await askSource(open, 'account', {})).toEqual(refusedAs('bad_answer'));
    s.fault = faults.empty(204);
    expect(await askSource(open, 'account', {})).toEqual(refusedAs('bad_answer'));
  });
});

describe('objects', () => {
  it('are the active boards of every kind and the subitems of the classic ones', async () => {
    const { items, notices } = await objectList();
    expect(items.map(({ key }) => key).sort()).toEqual(
      mondayFake.objects.map(({ key }) => key).sort(),
    );
    for (const one of items) expect(one).toMatchObject({ idField: ID_FIELD, changes: 'full' });
    const of = new Map(items.map((one) => [one.key, one]));
    expect(of.get(orders)).toMatchObject({ label: 'Orders', count: ORDER_COUNT });
    // One multi-level, one shared, one private; the archived ones are not even counted.
    expect(of.get(BOARDS.projects)?.label).toBe('Projects');
    expect(of.get(BOARDS.partners)?.label).toBe('Partners (shared)');
    expect(of.get(BOARDS.salaries)?.label).toBe('Salaries (private)');
    expect(of.get(JOB_CHILDREN)).toMatchObject({ label: 'Jobs / Tasks', count: null });
    expect(of.get(EVERY_TYPE_CHILDREN)?.label).toBe('Every type / Subitems');
    expect(notices).toEqual(LIST_NOTICES.objects);
  });

  it('are the same with the settings in the older form', async () => {
    const before = await objectList();
    world.switches.oldSettings = true;
    expect(await objectList()).toEqual(before);
  });

  it('say so when a board does not tell where its subitems stand', async () => {
    const column = { id: 'subitems', title: 'Tasks' };
    const unread: Json[] = [null, {}, 'no json', { boardIds: ['../1'] }, { boardIds: [1.5] }];
    for (const settings of unread) {
      rewrite(['objects'], (data) => ({
        ...data,
        boards: (data.boards as JsonObject[]).map((one) =>
          one.id === BOARDS.jobs ? { ...one, columns: [{ ...column, settings }] } : one,
        ),
      }));
      const { items, notices } = await objectList();
      expect(items.map(({ key }) => key)).not.toContain(JOB_CHILDREN);
      expect(notices).toContainEqual({
        code: 'settings_unreadable',
        object: BOARDS.jobs,
        column: 'Tasks',
        count: 1,
      });
    }
  });

  it('are one table for each board of subitems, and none for a board that names itself', async () => {
    const column = (id: string, boardIds: string[]) => ({ id, title: id, settings: { boardIds } });
    const { jobs, jobsChild, projects } = BOARDS;
    const columns = new Map<Json | undefined, JsonObject[]>([
      [jobs, [column('a', [jobsChild, jobs, jobsChild]), column('b', [jobsChild])]],
      // Its lower levels are rows of the board itself, whatever the column names.
      [projects, [column('a', [projects, jobsChild])]],
    ]);
    rewrite(['objects'], (data) => ({
      ...data,
      boards: (data.boards as JsonObject[]).map((one) => ({
        ...one,
        columns: columns.get(one.id) ?? one.columns ?? [],
      })),
    }));
    const { items } = await objectList();
    const keys = items.map(({ key }) => key);
    expect(keys.filter((key) => key.startsWith(jobs))).toEqual([jobs, JOB_CHILDREN]);
    expect(keys.filter((key) => key.startsWith(projects))).toEqual([projects]);
  });

  it('name the calls of a read that takes over 100, with the one for the fields', async () => {
    // 100 rows, then 99 pages of 500.
    world.changeBoard(orders, { count: 49_600 });
    world.changeBoard(BOARDS.support, { count: 49_601 });
    world.changeBoard(BOARDS.projects, { count: 250_000 });
    world.changeBoard(BOARDS.assets, { count: null });
    // Subitems come with 100 parents a call.
    world.changeBoard(BOARDS.everyType, { count: 10_000 });
    world.changeBoard(BOARDS.jobs, { count: 10_001 });
    const { items, notices } = await objectList();
    expect(notices.filter(({ code }) => code === 'calls_needed')).toEqual([
      { code: 'calls_needed', object: BOARDS.projects, count: 502 },
      { code: 'calls_needed', object: JOB_CHILDREN, count: 102 },
      { code: 'calls_needed', object: BOARDS.support, count: 102 },
    ]);
    expect(items.find(({ key }) => key === BOARDS.assets)?.count).toBeNull();
  });

  it('are listed 100 a call, 3,000 boards too', async () => {
    const ids = Array.from({ length: 3_000 }, () => world.addBoard());
    const { items } = await objectList();
    const keys = items.map(({ key }) => key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(ids.length + mondayFake.objects.length);
    // The fake lists 112 boards of its own; the last page is empty.
    expect(askedOf('objects', 'objects_next').map(({ limit, page }) => [limit, page])).toEqual(
      Array.from({ length: 33 }, (_, i) => [100, i + 1]),
    );
    expect(s.handed).toHaveLength(33);
  });

  it('end at an empty page, not at a short one', async () => {
    world.switches.boardsAPage = 40;
    const { items } = await objectList();
    expect(items).toHaveLength(mondayFake.objects.length);
    expect(askedOf('objects', 'objects_next')).toHaveLength(4);
  });

  /** The answer holds over 4 MiB while more than `most` boards are asked for. */
  const tooLargeOver =
    (most: number): Fault =>
    async (req, real) => {
      const reply = await real();
      const { limit } = (JSON.parse(req.body) as { variables: { limit: number } }).variables;
      if ('hang' in reply || limit <= most) return reply;
      return { ...reply, body: `${reply.body}${' '.repeat(4_194_304)}` };
    };

  it('are asked for in smaller pages after too_large, from the same place on', async () => {
    const before = await objectList();
    const from = world.asked.length;
    const pages = await s.tryAll('objects', undefined, (all) => {
      if (all.length === 1) s.fault = tooLargeOver(25);
    });
    expect(pages.ok && pages.value.flatMap((page) => page.items)).toEqual(before.items);
    const asked = world.asked.slice(from).map(({ variables: v }) => [v.limit, v.page]);
    expect(asked).toEqual([
      [100, 1],
      [100, 2],
      [50, 3],
      [25, 5],
      [25, 6],
    ]);
  });

  it('go down to one board and then answer too_large, each limit asked once', async () => {
    s.fault = tooLargeOver(0);
    expect(await s.tryAll('objects')).toEqual(refusedAs('too_large'));
    expect(askedOf('objects').map(({ limit }) => limit)).toEqual([100, 50, 25, 5, 1]);
  });

  it('never leave boards out when the vendor gives fewer than any limit asked for', async () => {
    world.switches.boardsAPage = 20;
    const pages = await s.tryAll('objects', undefined, (all) => {
      s.fault = all.length === 2 ? tooLargeOver(50) : null;
    });
    // Page 5 of 50 is not where two pages of 20 end.
    expect(pages).toEqual(refusedAs('cursor_expired'));
  });

  it('refuse more boards than asked for, an empty body and a wrong id', async () => {
    // On the first page too: "no boards" is an empty list, and an empty body is no list (TIMPVDS04).
    s.fault = faults.empty(204);
    expect(await s.tryAll('objects')).toEqual(refusedAs('bad_answer'));
    s.fault = null;
    const emptyLater = await s.tryAll('objects', undefined, () => {
      s.fault = faults.empty(204);
    });
    expect(emptyLater).toEqual(refusedAs('bad_answer'));
    s.fault = null;
    const change = (boards: (given: JsonObject[]) => JsonObject[]) =>
      rewrite(['objects'], (data) => ({ ...data, boards: boards(data.boards as JsonObject[]) }));
    change((given) => [...given, ...given.slice(0, 1)]);
    expect(await s.tryAll('objects')).toEqual(refusedAs('bad_answer'));
    for (const id of ['', '0', '007', '1.2', 'x', 7]) {
      change((given) => given.map((one) => ({ ...one, id })));
      expect(await s.tryAll('objects')).toEqual(refusedAs('bad_answer'));
    }
  });

  it('are listed once when the vendor names one twice on a page', async () => {
    const before = await objectList();
    rewrite(['objects'], (data) => {
      const boards = data.boards as JsonObject[];
      const [first] = boards;
      const others = boards.filter(({ type }) => type !== 'custom_object');
      return { ...data, boards: [first as JsonObject, ...others, boards.at(-1) as JsonObject] };
    });
    const { items } = await objectList();
    expect(items.map(({ key }) => key)).toEqual(before.items.map(({ key }) => key));
  });

  it('go on after the last id as the vendor gave it, also when it came twice', async () => {
    const board = (id: string) => ({ id, name: id, type: 'board', columns: [] });
    const rows = [board('1'), board('2'), board('1')];
    const call = async () => ({ ok: true as const, value: { rows } });
    const ctx = { connector: 'monday', now: new Date(), call };
    const page = await monday.objects(ctx, { ...PARAMS, cursor: null });
    if (!page.ok) throw new Error(page.code);
    expect(page.value.items.map(({ key }) => key)).toEqual(['1', '2']);
    // The next question compares it with the last of `before`, which has the repeated one too.
    expect(JSON.parse(page.value.cursor ?? '')).toMatchObject({ page: 2, last: '1' });
  });

  it('have fields, and a subitem object only the board its parent names', async () => {
    const jobs = await s.fields(BOARDS.jobs);
    expect(jobs.map(({ column }) => column)).toEqual(fakeOf(BOARDS.jobs).columns);
    const tasks = await s.fields(JOB_CHILDREN);
    expect(tasks.map(({ column }) => column)).toEqual(fakeOf(JOB_CHILDREN).columns);
    expect(tasks.find(({ key }) => key === 'item.parent_item')?.refersTo).toBe(BOARDS.jobs);
    for (const [parent, child] of [
      [BOARDS.jobs, BOARDS.everyTypeChild],
      [orders, BOARDS.jobsChild],
      [BOARDS.jobs, orders],
      [BOARDS.projects, BOARDS.jobsChild],
    ]) {
      expect(await s.tryAll('fields', `${parent}.${child}`)).toEqual(refusedAs('not_found'));
    }
  });

  it('refuse an answer without a member that was asked for', async () => {
    const without = (name: string) => (data: JsonObject) =>
      Object.fromEntries(Object.entries(data).filter(([key]) => key !== name));
    rewrite(['objects_next', 'users_next'], without('before'));
    expect(await s.tryAll('objects')).toEqual(refusedAs('bad_answer'));
    expect(await s.tryAll('users')).toEqual(refusedAs('bad_answer'));
    rewrite(['fields_child'], without('parent'));
    expect(await s.tryAll('fields', JOB_CHILDREN)).toEqual(refusedAs('bad_answer'));
    rewrite(['fields'], () => ({
      me: { id: '1' },
      boards: [{ id: '1', groups: [], columns: [] }],
    }));
    expect(await s.tryAll('fields', orders)).toEqual(refusedAs('bad_answer'));
  });
});

describe('users', () => {
  const list = async (): Promise<SourceUser[]> =>
    (await s.all('users')).flatMap(({ items }) => items);

  it('are all persons, those who left and those asked in as not active', async () => {
    expect(await list()).toEqual(mondayFake.users);
    expect(askedOf('users', 'users_next')).toEqual([
      { limit: 500, page: 1 },
      { limit: 500, page: 2, before: 1 },
      { limit: 500, page: 3, before: 2 },
    ]);
  });

  it('are asked for in smaller pages after too_large', async () => {
    world.fail({ code: 'REQUEST_MAX_COMPLEXITY_EXCEEDED', on: ['users_next'] });
    expect(await list()).toEqual(mondayFake.users);
    const asked = askedOf('users', 'users_next').map(({ limit, page }) => [limit, page]);
    expect(asked).toEqual([
      [500, 1],
      [500, 2],
      [100, 6],
      [100, 7],
    ]);
  });
});

describe('reading', () => {
  it('asks for 100, 500, 500, 500 and 500 rows of the large board', async () => {
    const d = await whole(orders);
    expect(limits()).toEqual([100, 500, 500, 500, 500]);
    expect(d.rows.size).toBe(ORDER_COUNT);
    expect(d.log).toHaveLength(ORDER_COUNT);
    expect(d.notices).toEqual([]);
    expect(callsFor(ORDER_COUNT, 500)).toBe(limits().length);
  });

  it.each(ofBoards.map(({ key }) => key))('gives every row of %s with its cells', async (key) => {
    const d = await whole(key);
    const { rows, columns } = fakeOf(key);
    expect([...d.rows.keys()].sort()).toEqual(rows.map(({ id }) => id).sort());
    for (const { id, cells, changedAt } of rows) {
      const got = d.rows.get(id);
      expect(got?.changedAt).toBe(changedAt);
      if (cells === undefined) continue;
      expect([...(got?.cells.keys() ?? [])]).toEqual(columns);
      expect(Object.fromEntries(got?.cells ?? [])).toMatchObject(cells);
    }
    const some = mondayFake.notices?.filter(({ object }) => object === key) ?? [];
    expect(sumNotices(d.notices as never)).toEqual(expect.arrayContaining([...some]));
  });

  it('asks for every level exactly where the saved fields have a parent', async () => {
    await whole(BOARDS.projects);
    await whole(BOARDS.jobs);
    const documents = world.asked.map(({ document }) => document);
    expect(documents).toEqual(['fields', 'page_levels', 'fields', 'page']);
  });

  it.each(PAGES)('a board that changed its kind is read anew (%s)', async (document) => {
    const [object, hierarchy] =
      document === 'page'
        ? [BOARDS.jobs, 'multi_level' as const]
        : [BOARDS.projects, 'classic' as const];
    const fields = await s.fields(object);
    world.changeBoard(object, { hierarchy });
    const d = await s.drive(object, { fields });
    expect([stoppedWith(d), d.pages]).toEqual(['cursor_expired', 0]);
  });

  it('gives an id that stands twice on a page once, as it came last', async () => {
    const [first] = fakeOf(BOARDS.customers).rows;
    rewriteBoard((board) => {
      const { items } = pageOf(board);
      return withItems(board, [...items, { ...(items[0] as JsonObject), name: 'Later' }]);
    });
    const d = await whole(BOARDS.customers);
    expect(d.log.filter(({ id }) => id === first?.id)).toHaveLength(1);
    expect(d.rows.get(first?.id ?? '')?.cells.get('name')).toBe('Later');
    expect(d.rows.size).toBe(3);
  });

  it('refuses the cursor it has just used', async () => {
    let used: Json = null;
    rewriteBoard((board) => {
      used ??= pageOf(board).cursor;
      return { ...board, items_page: { ...pageOf(board), cursor: used } };
    });
    const d = await s.drive(orders);
    expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', 1]);
  });

  it('refuses it by itself, whatever else its own cursor holds', async () => {
    const fields = await s.fields(orders);
    await s.goodPage(await s.open(), { object: orders, fields });
    const answer = s.outcomes.at(-1);
    const next = answer?.ok === true ? answer.value.next : null;
    if (answer === undefined || typeof next !== 'string') throw new Error('no second page');
    const page = await s.goodPage(await s.open(), { object: orders, fields });
    const place = placeIn(orders, page.page.cursor ?? '');
    if (!place.ok) throw new Error(place.code);
    // The runner compares our whole cursor only, and here that is another one.
    const ctx = { connector: 'monday', now: new Date(), call: async () => answer };
    const query = { ...PARAMS, object: orders, fields, size: 500, since: null };
    const cursor = ` ${cursorOf({ ...place.value, at: next })}`;
    expect(await monday.read(ctx, { ...query, cursor })).toEqual(refusedAs('bad_answer'));
  });

  it('hands the wait of the connector on with the rows, on the last page too', async () => {
    const fields = await s.fields(orders);
    const open = await s.open();
    // Fewer than three calls are left of the minute.
    world.switches.calls = 3;
    const big = await s.goodPage(open, { object: orders, fields });
    expect(big.page.ids).toHaveLength(100);
    expect(big.page.waitMs).toBe(MINUTE);
    const small = await s.goodPage(open, { object: BOARDS.assets, fields: fields.slice(0, 2) });
    expect(small.page).toMatchObject({ cursor: null, waitMs: MINUTE });
  });

  it('waits for the price of the next page only where there is one', async () => {
    const fields = await s.fields(orders);
    const open = await s.open();
    // 199 rows would cost 796,000 points: one more page like this one fits, the next one does not.
    rewrite(PAGES, (data) => ({ ...data, complexity: { query: 400_000 } }));
    world.switches.headers = {
      'ratelimit-policy': '"complexityMinute";q=1000000;w=60',
      ratelimit: '"complexityMinute";r=500000;t=40',
    };
    const big = await s.goodPage(open, { object: orders, fields });
    expect(big.page.waitMs).toBe(40_000);
    const last = await s.goodPage(open, { object: BOARDS.assets, fields: fields.slice(0, 2) });
    expect(last.page.cursor).toBeNull();
    expect(last.page.waitMs).toBeUndefined();
  });

  it.each([
    [0, 500, 1],
    [1, 500, 1],
    [100, 500, 1],
    [101, 500, 2],
    [600, 500, 2],
    [601, 500, 3],
    [1_640, 500, 5],
    [1_640, 199, 9],
    [10_100, 100, 101],
  ])('takes for %i rows, at most %i a page, %i calls', (rows, cap, calls) => {
    expect(callsFor(rows, cap)).toBe(calls);
  });
});

describe('sizes', () => {
  const failPages = (times: number, more: Partial<Failure> = {}) =>
    world.fail({ code: 'REQUEST_MAX_COMPLEXITY_EXCEEDED', status: 200, on: PAGES, times, ...more });
  /** The requests for pages that went out more than once, as the rows they asked for. */
  const repeated = (): Json[] => {
    const seen = new Set<string>();
    return askedOf(...PAGES)
      .filter((one) => {
        const text = JSON.stringify(one);
        return seen.has(text) || !seen.add(text);
      })
      .map(({ limit }) => limit ?? null);
  };

  it('no refused request goes out again as it was, on page 1', async () => {
    failPages(3);
    const d = await whole(orders);
    expect(limits().slice(0, 5)).toEqual([100, 50, 25, 13, 62]);
    expect(repeated()).toEqual([]);
    expect(d.log).toHaveLength(ORDER_COUNT);
    expect(d.rows.size).toBe(ORDER_COUNT);
  });

  it('nor on page 3, and every row comes once', async () => {
    const d = await whole(
      orders,
      after(2, () => failPages(2)),
    );
    expect(limits().slice(0, 6)).toEqual([100, 500, 500, 250, 125, 125]);
    expect(repeated()).toEqual([]);
    expect(d.log).toHaveLength(ORDER_COUNT);
    expect(d.rows.size).toBe(ORDER_COUNT);
  });

  it.each([0, 2])('down to one row after page %i, which alone is asked twice', async (page) => {
    const options = after(page, () => failPages(50));
    if (page === 0) failPages(50);
    const d = await s.drive(orders, options);
    expect([stoppedWith(d), d.pages]).toEqual(['too_large', page]);
    expect(limits().at(-1)).toBe(1);
    expect(new Set(repeated())).toEqual(new Set(page === 0 ? [1] : []));
  });

  it('a small cap makes no request twice either, but at one row', async () => {
    // 1,000 points a row: 8 rows cost under eight tenths of the budget.
    Object.assign(world.switches, { rowCost: 1_000, budget: 150_000 });
    world.switches.headers = {
      'ratelimit-policy': '"complexityMinute";q=11000;w=60',
      ratelimit: '"complexityMinute";r=11000;t=60',
    };
    const d = await s.drive(orders, {
      maxPages: 5,
      ...after(2, () => failPages(50)),
    });
    expect(stoppedWith(d)).toBe('too_large');
    // At 8 rows a page the board is long: it is read by groups, each from a page of 100 on.
    expect(limits().slice(0, 6)).toEqual([100, 100, 8, 4, 2, 1]);
    expect(new Set(repeated())).toEqual(new Set([1]));
  });

  it.each([
    // [points a row, budget, the largest page]: the first by the budget, the second by one query.
    [1_000, 200_000, 159],
    [12_000, 10_000_000, 333],
  ])('%i points a row and a budget of %i give pages of at most %i', async (row, budget, cap) => {
    for (const status of [200, 429]) {
      Object.assign(world.switches, { rowCost: row, budget });
      world.switches.forms = {
        COMPLEXITY_BUDGET_EXHAUSTED: status,
        REQUEST_MAX_COMPLEXITY_EXCEEDED: status,
      };
      const from = limits().length;
      const d = await whole(orders);
      expect(d.refusals).toEqual([]);
      expect(d.rows.size).toBe(ORDER_COUNT);
      const asked = limits().slice(from);
      expect(asked).toEqual([100, ...asked.slice(1).map(() => cap)]);
      expect(asked).toHaveLength(callsFor(ORDER_COUNT, cap));
      // The next one starts with a fresh minute.
      s.clock.advance(MINUTE);
    }
  });

  it('4,000 points a row of 1,000,000 a minute: no 429, and the first page has the wait', async () => {
    Object.assign(world.switches, { rowCost: 4_000, budget: 1_000_000 });
    const statuses: number[] = [];
    s.fault = async (_req, real) => {
      const reply = await real();
      if (!('hang' in reply)) statuses.push(reply.status ?? 200);
      return reply;
    };
    const d = await whole(orders);
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect(d.refusals).toEqual([]);
    expect(d.rows.size).toBe(ORDER_COUNT);
    expect(limits()).toEqual([100, ...Array.from({ length: 8 }, () => 199)]);
    // 599,990 points are left, and the next page costs 796,010.
    expect(d.raw[0]?.waitMs).toBeGreaterThan(50_000);
    expect(d.raw[0]?.waitMs).toBeLessThanOrEqual(MINUTE);
  });

  it('without a header the budget is the smallest one', async () => {
    world.switches.rowCost = 4_000;
    world.switches.headers = { ratelimit: null, 'ratelimit-policy': null };
    await whole(orders);
    expect(limits().slice(0, 2)).toEqual([100, 199]);
  });

  it.each<[string, Json | undefined]>([
    ['of 0', { query: 0 }],
    ['of none', undefined],
    ['nobody can read', { query: '4000' }],
  ])('a cost %s bounds nothing', async (_name, complexity) => {
    rewrite(PAGES, ({ complexity: _, ...data }) => ({
      ...data,
      ...(complexity !== undefined && { complexity }),
    }));
    await whole(orders);
    expect(limits()).toEqual([100, 500, 500, 500, 500]);
  });

  it('a row dearer than the whole budget is asked for alone', async () => {
    const place = async (cost: number, budget: number) => {
      rewrite(PAGES, (data) => ({ ...data, complexity: { query: cost } }));
      world.switches.headers = { 'ratelimit-policy': `"complexityMinute";q=${budget};w=60` };
      const fields = await s.fields(orders);
      const { page } = await s.goodPage(await s.open(), { object: orders, fields });
      const at = placeIn(orders, page.cursor ?? '');
      return at.ok ? at.value.cap : at.code;
    };
    expect(await place(5_000_000, 1_000)).toBe(1);
    expect(await place(5_000_000, 0)).toBe(1);
    // Eight tenths are not reached: 500 rows at 1,600 points would cost just that.
    expect(await place(160_000, 1_000_000)).toBe(499);
  });

  it.each<[string, JsonObject, number, number | undefined]>([
    ['fits', { cost: 1_000, left: 5_000, resetMs: 9_000 }, 500, undefined],
    ['fits, with a wait for calls', { cost: 1_000, left: 5_000, waitMs: 700 }, 500, 700],
    ['is dearer', { cost: 1_000, left: 4_999, resetMs: 9_000 }, 500, 9_000],
    ['is dearer', { cost: 1_000, left: 0, resetMs: 9_000, waitMs: 20_000 }, 500, 20_000],
    ['is dearer', { cost: 1_000, left: 0, resetMs: 9_000, waitMs: 700 }, 500, 9_000],
    ['is dearer, and no header says when', { cost: 1_000, left: 0 }, 500, MINUTE],
    ['has no known price', { left: 0, resetMs: 9_000, waitMs: 700 }, 500, 700],
    ['has an unknown rest', { cost: 1_000, resetMs: 9_000 }, 500, undefined],
    ['costs nothing', { cost: 0, left: 0, resetMs: 9_000 }, 500, undefined],
    ['is none', { cost: 1_000, left: 0, resetMs: 9_000 }, 0, undefined],
  ])('the next page %s: %j', (_name, answer, next, waitMs) => {
    expect(waitBefore(answer, 100, next)).toBe(waitMs);
  });
});

describe('gone', () => {
  it.each<[string, () => void]>([
    ['removed', () => world.removeBoard(orders)],
    ['archived', () => world.changeBoard(orders, { state: 'archived' })],
    ['hidden', () => world.changeBoard(orders, { visible: false })],
  ])('a board %s between two pages is not_found', async (_name, change) => {
    const d = await s.drive(orders, after(1, change));
    expect([stoppedWith(d), d.pages, d.rows.size]).toEqual(['not_found', 1, 100]);
  });

  it('a board that is shown beside its page as archived is not_found', async () => {
    rewriteBoard((board) => ({ ...board, state: 'archived' }), 2);
    const d = await s.drive(orders);
    expect([stoppedWith(d), d.pages]).toEqual(['not_found', 1]);
  });

  const NULLS: [string, string, (data: JsonObject) => JsonObject][] = [
    ['no board', 'not_found', (data) => ({ ...data, boards: [] })],
    ['boards: null', 'bad_answer', (data) => ({ ...data, boards: null })],
    ['a null board', 'bad_answer', (data) => ({ ...data, boards: [null] })],
    ['me: null', 'signed_out', (data) => ({ ...data, me: null })],
    ...['items_page', 'groups', 'columns', 'state', 'id'].map(
      (name): [string, string, (data: JsonObject) => JsonObject] => [
        `${name}: null`,
        name === 'state' ? 'not_found' : 'bad_answer',
        (data) => ({
          ...data,
          boards: (data.boards as JsonObject[]).map((one) => ({ ...one, [name]: null })),
        }),
      ],
    ),
    ...[{ items: null }, { cursor: 7 }, { cursor: '' }].map(
      (part): [string, string, (data: JsonObject) => JsonObject] => [
        `a page with ${JSON.stringify(part)}`,
        'bad_answer',
        (data) => ({
          ...data,
          boards: (data.boards as JsonObject[]).map((one) => ({
            ...one,
            items_page: { ...pageOf(one), ...part },
          })),
        }),
      ],
    ),
    [
      'a page without a cursor',
      'bad_answer',
      (data) => ({
        ...data,
        boards: (data.boards as JsonObject[]).map((one) => ({
          ...one,
          items_page: { items: pageOf(one).items },
        })),
      }),
    ],
  ];
  it.each(NULLS)('%s is %s, on both pages and without a row', async (_name, code, change) => {
    const fields = await s.fields(orders);
    for (const page of [1, 2]) {
      rewrite(PAGES, change, page);
      const d = await s.drive(orders, { fields });
      expect([stoppedWith(d), d.pages]).toEqual([code, page - 1]);
    }
  });

  it('an empty body is the end on page 1 only', async () => {
    const fields = await s.fields(orders);
    s.fault = faults.empty(204);
    expect((await whole(orders, { fields })).rows.size).toBe(0);
    s.fault = null;
    const d = await s.drive(orders, {
      fields,
      ...after(1, () => {
        s.fault = faults.empty(204);
      }),
    });
    expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', 1]);
    expect(await s.tryAll('fields', orders)).toEqual(refusedAs('bad_answer'));
  });

  it('a well-formed key of a board that is none of ours gives its code and no row', async () => {
    const fields = await s.fields(orders);
    const open = await s.open();
    const unseen = [
      '7999999999',
      // A document, a custom object and an archived board.
      '7200000001',
      '7200000101',
      '7200000201',
    ];
    for (const object of unseen) {
      expect(await s.tryAll('fields', object)).toEqual(refusedAs('not_found'));
      expect(await s.page(open, { object, fields })).toEqual(refusedAs('not_found'));
      expect(await s.page(open, { object, fields: [] })).toEqual(refusedAs('not_found'));
    }
    // The vendor pages no board of subitems.
    const object = BOARDS.jobsChild;
    expect(await s.tryAll('fields', object)).toEqual(refusedAs('not_found'));
    expect(await s.page(open, { object, fields })).toEqual(refusedAs('refused'));
  });

  it('a key of another form is not_found before any call', async () => {
    const open = await s.open();
    const keys = [
      ...['', '0', '007', '12e3', '-1', '1.0', '1 ', ' 1', '１', '12345678901234567890'],
      ...['__proto__', 'constructor', '1]) { id } }', '../1', `${orders}.`, `.${orders}`],
      ...[`${orders}.${orders}`, `${JOB_CHILDREN}.1`, `${orders}.007`, `${orders}\n`],
    ];
    for (const object of keys) {
      const fields = await askSource(open, 'fields', { ...PARAMS, object, cursor: null });
      expect([object, fields]).toEqual([object, refusedAs('not_found')]);
      expect(await s.page(open, { object, fields: [] })).toEqual(refusedAs('not_found'));
    }
    expect(s.handed).toEqual([]);
  });
});

describe('cursors', () => {
  /** The first page of an object, with its saved fields and a cursor to go on from. */
  async function started(object: string) {
    const fields = await s.fields(object);
    const { page } = await s.goodPage(await s.open(), { object, fields });
    return { fields, page, cursor: page.cursor ?? '' };
  }

  it('of every other object are cursor_expired without a request', async () => {
    const saved = new Map<string, SourceField[]>();
    for (const { key } of mondayFake.objects) saved.set(key, await s.fields(key));
    const open = await s.open();
    const from = s.handed.length;
    const now = Date.now();
    for (const { key: of } of mondayFake.objects) {
      const course = newCourse(1, new Date(now));
      const cursor = cursorOf({ object: of, at: 'TVN3', from: now, cap: 500, types: 'x', course });
      for (const [object, fields] of saved) {
        if (object === of) continue;
        const answer = await s.page(open, { object, fields, cursor });
        expect([object, of, answer]).toEqual([object, of, refusedAs('cursor_expired')]);
      }
    }
    expect(s.handed).toHaveLength(from);
  });

  it('taken from a real page go on in their own board only', async () => {
    const { fields, cursor } = await started(orders);
    const open = await s.open();
    const from = s.handed.length;
    const other = await s.page(open, { object: BOARDS.support, fields, cursor });
    expect(other).toEqual(refusedAs('cursor_expired'));
    expect(s.handed).toHaveLength(from);
    const own = await s.goodPage(open, { object: orders, fields, cursor });
    expect(own.page.ids).toHaveLength(500);
  });

  it('are dead 60 minutes after the first request, without another', async () => {
    const alive = await whole(
      orders,
      after(1, () => s.clock.advance(59 * MINUTE)),
    );
    expect(alive.rows.size).toBe(ORDER_COUNT);
    for (const page of [1, 3]) {
      const d = await s.drive(
        orders,
        after(page, () => s.clock.advance(61 * MINUTE)),
      );
      expect([stoppedWith(d), d.pages, d.askedAfterEnd]).toEqual(['cursor_expired', page, 0]);
    }
    // The hour counts from the first request, not from the last.
    const slow = await s.drive(orders, { afterPage: () => s.clock.advance(31 * MINUTE) });
    expect([stoppedWith(slow), slow.pages, slow.askedAfterEnd]).toEqual(['cursor_expired', 2, 0]);
  });

  it('keep the time and the cap of the first page, whatever a later one costs', async () => {
    const costs = [400_000, 10, 900_000];
    rewrite(PAGES, (data) => ({ ...data, complexity: { query: costs.shift() ?? 0 } }));
    world.switches.headers = { ratelimit: null, 'ratelimit-policy': null };
    const d = await s.drive(orders, {
      maxPages: 20,
      afterPage: () => s.clock.advance(MINUTE),
    });
    expect(stoppedWith(d)).toBe('done');
    expect(limits()).toEqual([100, ...Array.from({ length: 8 }, () => 199)]);
    const places = d.raw.slice(0, -1).map(({ cursor }) => placeIn(orders, cursor ?? ''));
    const kept = places.map((one) => one.ok && [one.value.from, one.value.cap]);
    expect(new Set(kept.map((one) => JSON.stringify(one))).size).toBe(1);
  });

  it('are dead when the vendor says so, and only then', async () => {
    const expired = await s.drive(
      orders,
      after(1, () => world.expireCursors()),
    );
    expect(stoppedWith(expired)).toBe('cursor_expired');
    const refused = await s.drive(
      orders,
      after(1, () => {
        s.fault = faults.status(400);
      }),
    );
    expect([stoppedWith(refused), refused.pages]).toEqual(['refused', 1]);
  });

  it('that this source did not write are cursor_expired without a request', async () => {
    const { fields, cursor } = await started(orders);
    const good = JSON.parse(cursor) as JsonObject;
    expect(Object.keys(good).sort()).toEqual(['at', 'cap', 'course', 'from', 'object', 'types']);
    const wrong: Json[] = [
      ...Object.keys(good).map((name) =>
        Object.fromEntries(Object.entries(good).filter(([key]) => key !== name)),
      ),
      ...Object.keys(good).flatMap((name) => [
        { ...good, [name]: null },
        { ...good, [name]: ['1'] },
        { ...good, [name]: typeof good[name] === 'number' ? '1' : 1 },
      ]),
      { ...good, more: 1 },
      { ...good, cap: 0 },
      { ...good, cap: 501 },
      { ...good, cap: 1.5 },
      { ...good, at: '' },
      { ...good, from: 0 },
      { ...good, from: (good.from as number) + 100 * MINUTE },
      [good],
      null,
      7,
    ];
    const texts = [...wrong.map((one) => JSON.stringify(one)), 'TVN3', '{', cursor.slice(1)];
    const open = await s.open();
    const from = s.handed.length;
    for (const text of texts) {
      const answer = await s.page(open, { object: orders, fields, cursor: text });
      expect([text, answer]).toEqual([text, refusedAs('cursor_expired')]);
    }
    const lists: Json[] = [
      {},
      { list: 'boards', page: 2, limit: 100 },
      { list: 'boards', page: 1, limit: 100, last: '1' },
      { list: 'boards', page: 0, limit: 100 },
      { list: 'boards', page: 2, limit: 99, last: '1' },
      { list: 'boards', page: 2, limit: 500, last: '1' },
      { list: 'boards', page: 2, limit: 100, last: 'x' },
      { list: 'boards', page: 2, limit: 100, last: '1', more: 1 },
      { list: 'users', page: 2, limit: 100, last: '1' },
    ];
    for (const place of lists) {
      const query = { ...PARAMS, cursor: JSON.stringify(place) };
      const answer = await askSource(open, 'objects', query);
      expect([place, answer]).toEqual([place, refusedAs('cursor_expired')]);
    }
    const query = { ...PARAMS, object: orders, cursor };
    expect(await askSource(open, 'fields', query)).toEqual(refusedAs('cursor_expired'));
    expect(s.handed).toHaveLength(from);
  });

  it('hold the board in every row: one of another board is bad_answer', async () => {
    const others: Json[] = [{ id: BOARDS.support }, null, {}, { id: null }, { id: Number(orders) }];
    for (const board of others) {
      for (const page of [1, 2]) {
        rewriteBoard((one) => {
          const { items } = pageOf(one);
          return withItems(
            one,
            items.map((item, i) => (i === items.length - 1 ? { ...item, board } : item)),
          );
        }, page);
        const d = await s.drive(orders);
        expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', page - 1]);
      }
    }
  });

  it('that the vendor takes across boards give no row of the other one', async () => {
    world.switches.cursorsCross = true;
    const { fields } = await started(BOARDS.support);
    const mine = placeIn(orders, (await started(orders)).cursor);
    if (!mine.ok) throw new Error('no place');
    const saved = savedTypes(fields, [{ id: 'text', type: 'text', archived: false }]);
    expect(saved).toEqual({ ok: true, value: ['text'] });
    // As if our own check of the object had let it through.
    const cursor = cursorOf({ ...mine.value, object: BOARDS.support });
    const answer = await s.page(await s.open(), { object: BOARDS.support, fields, cursor });
    expect(answer).toEqual(refusedAs('bad_answer'));
  });

  it('another board in place of the one asked for is bad_answer', async () => {
    rewriteBoard((board) => ({ ...board, id: BOARDS.support }), 2);
    const d = await s.drive(orders);
    expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', 1]);
  });

  it('two boards in an answer for one are bad_answer', async () => {
    const fields = await s.fields(orders);
    for (const page of [1, 2]) {
      rewrite(
        PAGES,
        (data) => {
          const boards = data.boards as JsonObject[];
          return { ...data, boards: [...boards, ...boards] };
        },
        page,
      );
      const d = await s.drive(orders, { fields });
      expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', page - 1]);
    }
  });

  it.each([1_001, 3_000])('%i rows in an answer are bad_answer', async (count) => {
    const fields = await s.fields(orders);
    for (const page of [1, 2]) {
      rewriteBoard((board) => {
        const [first] = pageOf(board).items;
        const many = Array.from({ length: count }, (_, i) => ({ ...first, id: `${i + 1}` }));
        return withItems(board, many);
      }, page);
      const d = await s.drive(orders, { fields });
      expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', page - 1]);
    }
  });

  it('one row more than asked for is bad_answer too, also when it came twice', async () => {
    for (const page of [1, 2]) {
      rewriteBoard((board) => {
        const { items } = pageOf(board);
        return withItems(board, [...items, items[0] as JsonObject]);
      }, page);
      const d = await s.drive(orders);
      expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', page - 1]);
    }
  });
});

describe('lists that move', () => {
  /** On the first page of each list, on its second, and the end of the second. */
  const LISTS = [
    { what: 'objects', list: 'boards', first: orders, last: BOARDS.assets },
    { what: 'users', list: 'users', first: '5003', last: '5512' },
  ] as const;
  type Of = (typeof LISTS)[number];
  const remove = ({ list, first }: Of) =>
    list === 'boards' ? world.removeBoard(first) : world.deleteRow('users', first);
  const add = ({ list }: Of, to?: number) =>
    list === 'boards' ? world.addBoard({}, to) : world.addUser('New', to);
  const CHANGES: [string, (of: Of) => void][] = [
    ['one removed', remove],
    ['one added at the front', (of) => add(of)],
    ['a later one moved to the front', ({ list, last }) => world.moveInList(list, last, 0)],
    ['an earlier one moved to the end', ({ list, first }) => world.moveInList(list, first, 900)],
  ];

  for (const of of LISTS) {
    it.each(CHANGES)(
      `${of.what} with %s after page 1 are cursor_expired`,
      async (_name, change) => {
        const answer = await s.tryAll(of.what, undefined, (pages) => {
          if (pages.length === 1) change(of);
        });
        expect(answer).toEqual(refusedAs('cursor_expired'));
      },
    );

    it(`${of.what} are whole when one goes after the last rows were given`, async () => {
      const before = await s.all(of.what);
      const answer = await s.tryAll(of.what, undefined, (pages) => {
        if (pages.length === 2) remove(of);
      });
      expect(answer).toEqual({ ok: true, value: before });
    });

    it(`${of.what} are listed whole when one comes at the end`, async () => {
      let id = '';
      const answer = await s.tryAll(of.what, undefined, (pages) => {
        if (pages.length === 1) id = add(of, 10_000);
      });
      if (!answer.ok) throw new Error(answer.code);
      const items = answer.value.flatMap<SourceObject | SourceUser>((page) => page.items);
      const ids = items.map((one) => ('key' in one ? one.key : one.id));
      expect(ids.at(-1)).toBe(id);
      const before = of.what === 'users' ? mondayFake.users : mondayFake.objects;
      expect(ids).toHaveLength((before ?? []).length + 1);
    });
  }
});

describe('columns that change', () => {
  const { support } = BOARDS;
  /** Pages of five rows: the runner's own size is too large for this board to have two. */
  const small = (change: () => void): DriveOptions => {
    let done = false;
    return {
      state: {
        ...{ cursor: null, done: false, mark: null, notBefore: null, size: 25 },
        ...{ rows: 0, bytes: 0, cutCells: 0, emptyPages: 0, refusals: null },
      },
      afterPage: () => {
        if (!done) change();
        done = true;
      },
    };
  };

  it.each<[string, () => void]>([
    ['removed', () => world.removeColumn(support, 'text')],
    ['archived', () => world.changeColumn(support, 'text', { archived: true })],
    ['made a number', () => world.changeColumn(support, 'text', { type: 'numbers' })],
    ['made a formula', () => world.changeColumn(support, 'text', { type: 'formula' })],
    // Both are text to us; the values of the first pages were of another kind all the same.
    ['made an hour', () => world.changeColumn(support, 'text', { type: 'hour' })],
  ])('a saved column %s after page 1 is cursor_expired', async (_name, change) => {
    const d = await s.drive(support, small(change));
    expect([stoppedWith(d), d.pages, d.rows.size]).toEqual(['cursor_expired', 1, 5]);
  });

  it.each<[string, () => void]>([
    ['removed', () => world.removeColumn(support, 'text')],
    ['archived', () => world.changeColumn(support, 'text', { archived: true })],
    ['of another type', () => world.changeColumn(support, 'text', { type: 'numbers' })],
  ])('a saved column %s before page 1 is cursor_expired', async (_name, change) => {
    const fields = await s.fields(support);
    change();
    const d = await s.drive(support, { fields });
    expect([stoppedWith(d), d.pages]).toEqual(['cursor_expired', 0]);
  });

  it('a new column, a new label and a changed column nobody saved change nothing', async () => {
    const { everyType, assets } = BOARDS;
    const fields = await s.fields(support);
    const d = await whole(support, { fields, ...small(() => world.addField(support)) });
    expect(d.rows.size).toBe(24);
    expect([...(d.rows.values().next().value?.cells.keys() ?? [])]).toEqual(
      fields.map(({ column }) => column),
    );
    const every = await s.fields(everyType);
    world.setLabel(everyType, 'status', { id: 9, label: 'New', order: 9 });
    world.changeColumn(everyType, 'mirror', { type: 'text' });
    await whole(everyType, { fields: every });
    const known = await s.fields(assets);
    world.changeColumn(assets, 'text', { archived: false });
    await whole(assets, { fields: known });
  });

  it('a page whose columns nobody can read is bad_answer', () => {
    const field = { key: 'a', column: 'A', label: 'A', custom: true, type: 'text' } as const;
    const bad = { ok: false, code: 'bad_answer' };
    for (const columns of [undefined, null, {}, [null], [{}], [{ id: 1 }]]) {
      expect(savedTypes([field], columns)).toEqual(bad);
    }
    for (const type of ['name', 'subtasks', 'mirror', 'status', null]) {
      expect(savedTypes([field], [{ id: 'a', type }])).toEqual(refusedAs('cursor_expired'));
    }
    // A type nobody knew when the fields were saved is text, and stays so under its own name.
    expect(savedTypes([field], [{ id: 'a', type: 'brand_new' }])).toEqual({
      ok: true,
      value: ['brand_new'],
    });
  });
});

describe('changes', () => {
  it('asks the same with a time as without one, and stops at no older row', async () => {
    const d = await whole(orders);
    const all = askedOf(...PAGES);
    const since = { at: '2026-12-01T00:00:00.000Z' };
    const later = await whole(orders, { since });
    const again = askedOf(...PAGES).slice(all.length);
    const plain = (asked: JsonObject[]) => asked.map(({ cursor, ...rest }) => [rest, !!cursor]);
    expect(plain(again)).toEqual(plain(all));
    expect(later.rows).toEqual(d.rows);
    const made = fakeOf(orders).rows.map(({ id, changedAt }) => [id, changedAt]);
    expect([...later.rows].map(([id, row]) => [id, row.changedAt])).toEqual(made);
  });

  it('a time nobody can read is null, and the row stays', async () => {
    const times: Json[] = ['yesterday', '', null, 7, '2026-13-01T00:00:00Z'];
    rewriteBoard((board) =>
      withItems(
        board,
        pageOf(board).items.map((item, i) => ({ ...item, updated_at: times[i] ?? null })),
      ),
    );
    const d = await whole(BOARDS.support);
    expect(d.rows.size).toBe(24);
    expect(new Set([...d.rows.values()].map((row) => row.changedAt))).toEqual(new Set([null]));
  });
});

describe('refusals', () => {
  const CODES: [Failure['code'], string][] = [
    ['Unauthorized', 'signed_out'],
    ['UserUnauthorizedException', 'not_allowed'],
    ['USER_ACCESS_DENIED', 'not_allowed'],
    ['missingRequiredPermissions', 'not_allowed'],
    ['DAILY_LIMIT_EXCEEDED', 'quota_spent'],
    ['Rate Limit Exceeded', 'rate_limited'],
    ['maxConcurrencyExceeded', 'rate_limited'],
    ['IP_RATE_LIMIT_EXCEEDED', 'rate_limited'],
    ['API_TEMPORARILY_BLOCKED', 'rate_limited'],
    ['COMPLEXITY_BUDGET_EXHAUSTED', 'rate_limited'],
    ['REQUEST_MAX_COMPLEXITY_EXCEEDED', 'too_large'],
    ['FIELD_LIMIT_EXCEEDED', 'too_large'],
    ['CursorExpiredError', 'cursor_expired'],
    ['ResourceNotFoundException', 'not_found'],
    ['InvalidArgumentException', 'refused'],
    ['CursorException', 'refused'],
    ['API_VERSION_REQUIRED', 'refused'],
    ['Bad request', 'refused'],
  ];
  it.each(CODES)('%s inside a 200 is %s, beside data too, on both pages', async (code, ours) => {
    const fields = await s.fields(orders);
    const open = await s.open();
    const first = await s.goodPage(open, { object: orders, fields });
    for (const cursor of [null, first.page.cursor]) {
      for (const more of [{}, { withData: true }, { old: true }]) {
        world.fail({ code, status: 200, ...more });
        const answer = await s.page(open, { object: orders, fields, cursor });
        expect(answer).toEqual(refusedAs(ours));
      }
    }
  });

  it('the limit of a field is waited for once a single row is asked for', async () => {
    const fields = await s.fields(orders);
    const open = await s.open();
    world.fail({ code: 'FIELD_LIMIT_EXCEEDED', status: 200, times: 2 });
    const query = { object: orders, fields };
    expect(await s.page(open, { ...query, size: 6 })).toEqual(refusedAs('too_large'));
    expect(await s.page(open, { ...query, size: 5 })).toEqual(refusedAs('rate_limited'));
    expect(limits()).toEqual([2, 1]);
  });

  it('a spent day stops the read, a spent minute only holds it up', async () => {
    const day = await s.drive(
      orders,
      after(1, () => world.fail({ code: 'DAILY_LIMIT_EXCEEDED', status: 200, times: 99 })),
    );
    expect(day.rows.size).toBe(100);
    expect(stoppedWith(day)).toBe('quota_spent');
  });

  it('a minute limit inside a 200 lets the read go on to its end', async () => {
    const d = await whole(
      orders,
      after(1, () => world.fail({ code: 'Rate Limit Exceeded', status: 200, on: PAGES })),
    );
    expect(d.refusals.map(({ code }) => code)).toEqual(['rate_limited']);
    expect(d.rows.size).toBe(ORDER_COUNT);
  });

  it('a token refused inside a 200 is signed_out, never an account', async () => {
    const open = await s.open();
    const answers = [
      { errors: [{ message: 'Not Authenticated' }] },
      { data: { me: null }, account_id: 1 },
    ];
    for (const body of answers) {
      s.fault = () => ({
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      expect(await askSource(open, 'account', {})).toEqual(refusedAs('signed_out'));
    }
  });
});
