// The source `monday` and its connector, attacked (TIMPVDS04): by someone with an account at
// monday.com whose board names, column ids, texts, cursors and answers are of their own choosing.
// They may get wrong text into a table; no row may go without a word, and nothing is written at the
// vendor. The names H6 to H30 are the rows of autobuild/archive/TIMPVD/HARDENING_LIST.md; the rows that are not here
// have their tests in the track's other files (the step's report names them).
import { readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RecordedRequest } from '@erp/egress/testing';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '../../../src/connectors/index.ts';
import {
  monday as connector,
  DOCUMENTS,
  MONDAY_HOST,
  MONDAY_VERSION,
} from '../../../src/connectors/types/monday.ts';
import {
  type CallOutcome,
  getIntakeSource,
  type IntakeSource,
  type Outcome,
  openSource,
  type ReadState,
  readSlice,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceField,
  type SourceNotice,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import { sumNotices } from '../../../src/intake/sources/monday-cells.ts';
import { askSource } from '../../../src/intake/sources/run.ts';
import { seedTenant } from '../../../src/testing.ts';
import { formsOf, foundIn } from '../../connectors/needles.ts';
import { SOURCE_CASES } from './cases.ts';
import { EXTRA_CASES } from './cases-extra.ts';
import {
  type Asked,
  BOARDS,
  EVERY_TYPE_CHILDREN,
  JOB_CHILDREN,
  LIST_NOTICES,
  MONDAY_TOKEN,
  type MondayWorld,
  mondayFake,
  mondayWorld,
  ORDER_COUNT,
} from './fakes/monday.ts';
import {
  type Drive,
  type DriveOptions,
  faults,
  prepareKit,
  recordsOf,
  runCase,
  StartedSource,
  startSource,
  textOf,
} from './kit.ts';

const found = getIntakeSource('monday');
if (found === undefined) throw new Error('the source monday is not registered');
const monday = found;

let logged: string[] = [];
let s: StartedSource;
let world: MondayWorld;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.map(String).join(' '));
  });
  s = await startSource(monday, mondayFake);
  world = s.world as MondayWorld;
  // The waits of a read pass at the vendor too.
  world.clock.follow(() => s.clock.now());
});
afterEach(async () => {
  await s.close();
  vi.restoreAllMocks();
});

// ---------- small ways to ask ----------

const MINUTE = 60_000;
const { orders, support, customers, jobs, jobsChild } = BOARDS;
type Name = Asked['document'];
const PAGES: readonly Name[] = ['page', 'page_levels', 'page_group'];
const PARENTS: readonly Name[] = ['children', 'children_group'];
const ROWS: readonly Name[] = [...PAGES, ...PARENTS, 'items'];

const refusedAs = (code: string) => ({ ok: false, code });
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const jobId = (n: number): string => String(8_600_000_000 + n);
const taskId = (n: number): string => String(8_610_000_000 + n);
const TASKS = range(38).map((i) => taskId(i + 1));
const orderIds = range(ORDER_COUNT).map((i) => String(8_100_000_001 + i));

const endOf = (d: Drive) => (d.end.state === 'stopped' ? d.end.code : d.end.state);
const drive = (object: string, more: DriveOptions = {}): Promise<Drive> =>
  s.drive(object, { maxPages: 5_000, ...more });
const idsOf = (d: Drive): string[] => [...d.rows.keys()].sort();
const sorted = (ids: readonly string[]): string[] => [...ids].sort();
const summed = (notices: readonly SourceNotice[]): SourceNotice[] => sumNotices(notices as never);
const counts = (d: Drive) =>
  Object.fromEntries(summed(d.notices).map(({ code, count }) => [code, count]));

/** A read that starts with this size: the first page of each cursor has a fifth of it. */
const startAt = (size: number): ReadState => ({
  ...{ cursor: null, done: false, mark: null, notBefore: null, size },
  ...{ rows: 0, bytes: 0, cutCells: 0, emptyPages: 0, refusals: null },
});
const after = (page: number, change: () => void): DriveOptions => ({
  afterPage: ({ pages }) => {
    if (pages === page) change();
  },
});
const askedOf = (names: readonly Name[]): JsonObject[] =>
  world.asked.filter(({ document }) => names.includes(document)).map(({ variables }) => variables);
const limits = (names: readonly Name[] = PAGES): Json[] =>
  askedOf(names).map(({ limit }) => limit ?? null);

/** Changes the data of the answers to these documents, or only of the one with this number. */
function rewrite(names: readonly Name[], change: (data: JsonObject) => void, only?: number): void {
  let n = 0;
  world.switches.rewrite = (body, { document }) => {
    if (!names.includes(document)) return body;
    n += 1;
    if (only !== undefined && n !== only) return body;
    const copy = structuredClone(body);
    change(copy.data as JsonObject);
    return copy;
  };
}
const boardOf = (data: JsonObject) => (data.boards as JsonObject[])[0] as JsonObject;
type Items = { cursor: Json; items: JsonObject[] };
/** The page of a board, or of its one group. */
function pageIn(data: JsonObject): Items {
  const board = boardOf(data);
  const [group] = (board.one ?? []) as JsonObject[];
  return (group ?? board).items_page as unknown as Items;
}

type BoardMore = NonNullable<Parameters<MondayWorld['addBoard']>[0]>;
type Column = NonNullable<BoardMore['columns']>[number];
const col = (id: string, type: string, title = id, more: Partial<Column> = {}): Column => ({
  ...{ id, title, type, archived: false, settings: {}, labels: [], rollup: null },
  ...more,
});
const group = (id: string) => ({ id, title: id });
/** A classic board with so many old rows in each group. */
function grouped(sizes: Record<string, number>): { id: string; rows: string[] } {
  const id = world.addBoard({ groups: Object.keys(sizes).map(group) });
  const rows = Object.entries(sizes).flatMap(([of, count]) =>
    world.addRows(id, count, { group: of, old: true }),
  );
  return { id, rows };
}

/** The HTTP status of every answer, beside whether it is one to a first page. */
function statuses(): { status: number; first: boolean }[] {
  const all: { status: number; first: boolean }[] = [];
  s.fault = async (req, real) => {
    const reply = await real();
    const { query, variables } = JSON.parse(req.body) as { query: string; variables: JsonObject };
    const ofRows = ROWS.some((name) => DOCUMENTS[name] === query);
    if (!('hang' in reply) && ofRows) {
      const first = variables.cursor === undefined && variables.ids === undefined;
      all.push({ status: reply.status ?? 200, first });
    }
    return reply;
  };
  return all;
}

/** A source asked by itself: the operations answer what a test says. */
const askedWith = (value: (operation: string, input: JsonObject) => unknown): SourceContext => ({
  connector: 'monday',
  now: new Date(),
  call: async (operation, input) =>
    ({ ok: true, value: value(operation, input) }) as unknown as CallOutcome,
});
const QUERY = { params: {}, size: 500, since: null, cursor: null };

/** A list that counts how often one of its members is looked at. */
function watched<T extends object>(list: T[]): { list: T[]; looks: () => number } {
  let looks = 0;
  const proxy = new Proxy(list, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) looks += 1;
      return Reflect.get(target, key, receiver);
    },
  });
  return { list: proxy, looks: () => looks };
}

// ---------- H6 ----------

describe('H6 a cursor that dies', () => {
  const DEATHS = [
    ['our clock', () => s.clock.advance(61 * MINUTE)],
    ['the vendor', () => world.expireCursors()],
  ] as const;
  /** A board that is long at this size, how it is read, and the ids it must give. */
  const LONG: Record<string, { size: number; make: () => { object: string; ids: string[] } }> = {
    'a board that counts as one': {
      size: 10,
      make() {
        const object = world.addBoard({ hierarchy: 'multi_level' });
        return { object, ids: world.addRows(object, 1_200, { old: true }) };
      },
    },
    'a group': {
      size: 10,
      make() {
        const { id, rows } = grouped({ a: 400, b: 400, c: 400 });
        return { object: id, ids: rows };
      },
    },
    'a page of parents': {
      size: 50,
      make() {
        const rows = world.addRows(jobs, 1_200, { old: true });
        const under = [5, 700, 1_190].flatMap((n) =>
          world.addRows(JOB_CHILDREN, 3, { parent: rows[n] as string, old: true }),
        );
        return { object: JOB_CHILDREN, ids: [...TASKS, ...under] };
      },
    },
  };
  const CASES = Object.keys(LONG).flatMap((name) =>
    DEATHS.map(([by, die]) => [name, by, die] as const),
  );

  it.each(CASES)(
    'in %s, by %s: once and every row comes',
    async (name, _by, die) => {
      const { size, make } = LONG[name] as (typeof LONG)[string];
      const { object, ids } = make();
      const d = await drive(object, { state: startAt(size), ...after(20, die) });
      expect(endOf(d)).toBe('done');
      expect(idsOf(d)).toEqual(sorted(ids));
      expect(d.notices).toEqual([]);
    },
    60_000,
  );

  it.each(CASES)(
    'in %s, by %s: twice and it is refused, said',
    async (name, _by, die) => {
      const { size, make } = LONG[name] as (typeof LONG)[string];
      const { object } = make();
      let dead = 0;
      const d = await drive(object, {
        state: startAt(size),
        afterPage: ({ raw }) => {
          const { course } = JSON.parse(raw.at(-1)?.cursor ?? '{}') as {
            course?: { group: string | null; calls: number };
          };
          // Some pages into the one cursor there is, or into that of the second group.
          const here = name !== 'a group' || course?.group === 'b';
          if (dead === 2 || !here || course === undefined || course.calls < 5) return;
          dead += 1;
          die();
        },
      });
      expect(dead).toBe(2);
      expect([endOf(d), d.askedAfterEnd]).toEqual(['too_large', 0]);
      expect(counts(d).board_too_long).toBeGreaterThan(0);
      // No third beginning: the fields apart, a page without a place is asked for at most twice a list.
      const starts = new Map<Json, number>();
      for (const { cursor, group: of = null } of askedOf([...PAGES, ...PARENTS])) {
        if (cursor === undefined) starts.set(of, (starts.get(of) ?? 0) + 1);
      }
      expect(Math.max(...starts.values())).toBeLessThanOrEqual(2);
    },
    60_000,
  );

  it('a board of 70 pages, one a minute, ends although a cursor lives for 60', async () => {
    // 88 rows cost eight tenths of the budget: under 100 calls, and over an hour.
    Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
    const { id, rows } = grouped({ a: 2_100, b: 2_100, c: 2_000 });
    const d = await drive(id);
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(rows));
    expect(d.notices).toEqual([]);
    expect(askedOf(['page_group']).length).toBeGreaterThan(0);
  }, 60_000);

  it('nor does one of 62 pages, just over the hour, begin anew without end', async () => {
    Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
    const { id, rows } = grouped({ a: 2_700, b: 2_700 });
    const d = await drive(id);
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(rows));
    expect(d.notices).toEqual([]);
  }, 60_000);

  it('pages of ids are counted as calls in the hour of the cursor they come under', async () => {
    world.switches.cutSubitems = 0;
    const [parent] = world.addRows(jobs, 240, { old: true });
    world.addRows(JOB_CHILDREN, 450, { parent: parent as string, old: true });
    const made: number[] = [];
    const d = await drive(JOB_CHILDREN, {
      afterPage: ({ raw }) => {
        const { cursor } = raw.at(-1) ?? {};
        if (cursor) made.push((JSON.parse(cursor) as { beside: number }).beside);
      },
    });
    expect(endOf(d)).toBe('done');
    // Uncounted, a board whose cursor dies under its pages of ids would begin anew without end.
    expect(Math.max(...made)).toBeGreaterThanOrEqual(5);
    expect(made).toEqual([...made].sort((x, y) => x - y));
    expect(Math.max(...made)).toBe(askedOf(['items']).length);
  }, 60_000);

  it('and in one group it is refused with a word, not begun anew without end', async () => {
    Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
    const { id } = grouped({ a: 6_200 });
    const d = await drive(id, {
      afterPage: ({ pages }) => {
        if (pages === 10 || pages === 20) world.expireCursors();
      },
    });
    expect(endOf(d)).toBe('too_large');
    expect(counts(d).board_too_long).toBeGreaterThan(0);
  }, 60_000);

  it('the subitems of 7,000 parents, one page a minute, end too', async () => {
    Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
    world.setGroup(jobs, 'second', 'Second');
    world.addRows(jobs, 3_400, { old: true });
    world.addRows(jobs, 3_400, { old: true, group: 'second' });
    const d = await drive(JOB_CHILDREN);
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(TASKS));
    expect(d.notices).toEqual([]);
  }, 60_000);

  it.each([
    ['board', 'page_group'],
    ['subitems', 'children_group'],
  ] as const)('an answer for another group than the one asked for: %s', async (what, document) => {
    const object = what === 'board' ? grouped({ a: 700, b: 700 }).id : JOB_CHILDREN;
    if (what === 'subitems') world.addRows(jobs, 1_200, { old: true });
    // Empty and at its end, and as it came: only the name of the group is wrong.
    for (const empty of [true, false]) {
      rewrite([document], (data) => {
        const [one] = boardOf(data).one as JsonObject[];
        Object.assign(one as JsonObject, {
          id: 'other',
          ...(empty && { items_page: { cursor: null, items: [] } }),
        });
      });
      const d = await drive(object, { state: startAt(10) });
      expect([endOf(d), d.log]).toEqual(['bad_answer', []]);
    }
    expect(askedOf([document]).length).toBeGreaterThan(0);
  });
});

// ---------- H9 ----------

describe('H9 subitems', () => {
  it('null lists on every page, at one parent too, are never "none"', async () => {
    world.switches.parentsAtOnce = 0;
    const d = await drive(JOB_CHILDREN);
    expect(d.end.state).toBe('stopped');
    expect(d.log).toEqual([]);
    expect(limits(PARENTS).at(-1)).toBe(1);
  });

  it('null lists after each second parent: every subitem comes, once', async () => {
    world.switches.parentsAtOnce = 2;
    const d = await drive(JOB_CHILDREN);
    expect(endOf(d)).toBe('done');
    expect(d.log.map(({ id }) => id).sort()).toEqual(sorted(TASKS));
  });

  it.each([0, 1, 7])('lists cut to %i on every page: all are asked for by id', async (kept) => {
    world.switches.cutSubitems = kept;
    const parents = world.addRows(jobs, 240, { old: true });
    const under = parents.flatMap((parent, i) =>
      i % 20 === 0 ? world.addRows(JOB_CHILDREN, 12, { parent, old: true }) : [],
    );
    const d = await drive(JOB_CHILDREN);
    expect(endOf(d)).toBe('done');
    expect(d.log.map(({ id }) => id).sort()).toEqual(sorted([...TASKS, ...under]));
    expect(d.notices).toEqual([]);
  });

  it('`ids: null` on every parent of every page is counted, and what came is kept', async () => {
    world.addRows(jobs, 240, { old: true });
    rewrite(PARENTS, (data) => {
      for (const parent of pageIn(data).items) parent.links = [];
    });
    const d = await drive(JOB_CHILDREN);
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(TASKS));
    expect(counts(d)).toEqual({ subitems_not_compared: 252 });
  });

  it('a child board that changes between two pages gives no row under the old name', async () => {
    world.addRows(jobs, 240, { old: true });
    const column = (id: string) => [{ id: 'subitems', settings: { boardIds: [Number(id)] } }];
    const changes: [string, string, (data: JsonObject) => void][] = [
      [
        'another one is named',
        'not_found',
        (data) => {
          boardOf(data).subtasks = column(BOARDS.everyTypeChild);
        },
      ],
      [
        'the settings are half a text',
        'not_found',
        (data) => {
          boardOf(data).subtasks = [{ id: 'subitems', settings: '{"boardIds":[71' }];
        },
      ],
      [
        'another one is given',
        'bad_answer',
        (data) => {
          for (const one of data.child as JsonObject[]) one.id = BOARDS.everyTypeChild;
        },
      ],
      [
        'it is gone',
        'not_found',
        (data) => {
          data.child = [];
        },
      ],
      [
        'it is archived',
        'not_found',
        (data) => {
          for (const one of data.child as JsonObject[]) one.state = 'archived';
        },
      ],
    ];
    for (const [name, code, change] of changes) {
      rewrite(PARENTS, change, 2);
      const d = await drive(JOB_CHILDREN);
      expect([name, endOf(d), d.pages]).toEqual([name, code, 1]);
    }
  });

  it('two ids that read as one are not one subitem', async () => {
    rewrite(PARENTS, (data) => {
      const [parent] = pageIn(data).items as [JsonObject];
      const [first, second] = parent.subitems as [JsonObject, JsonObject];
      second.id = `${first.id}\u0000`;
      const [link] = parent.links as [JsonObject];
      link.subitems_ids = [first.id as string, second.id, taskId(3)];
    });
    const d = await drive(JOB_CHILDREN);
    expect([endOf(d), d.log]).toEqual(['bad_answer', []]);
    // Nor where only the ids came, and one of them would never be asked for.
    rewrite(PARENTS, (data) => {
      const [parent] = pageIn(data).items as [JsonObject];
      const [link] = parent.links as [JsonObject];
      Object.assign(parent, { subitems: [] });
      link.subitems_ids = [taskId(1), `${taskId(1)}\u0000`, taskId(3)];
    });
    const unsent = await drive(JOB_CHILDREN);
    expect([endOf(unsent), unsent.log]).toEqual(['bad_answer', []]);
    // Nor where they stand under two parents, as a row beside an id, two ids or two rows.
    for (const [mine, theirs] of [
      [true, false],
      [false, false],
      [true, true],
    ]) {
      rewrite(PARENTS, (data) => {
        const [one, other] = pageIn(data).items as [JsonObject, JsonObject];
        const [row] = one.subitems as [JsonObject];
        const id = `${row.id}\u0000`;
        const under = { ...row, id, parent_item: { id: other.id as string } };
        Object.assign((one.links as JsonObject[])[0] as JsonObject, { subitems_ids: [row.id] });
        Object.assign((other.links as JsonObject[])[0] as JsonObject, { subitems_ids: [id] });
        one.subitems = mine ? [row] : [];
        other.subitems = theirs ? [under] : [];
      });
      const apart = await drive(JOB_CHILDREN);
      expect([mine, theirs, endOf(apart), apart.log]).toEqual([mine, theirs, 'bad_answer', []]);
    }
  });
});

// ---------- H14 ----------

describe('H14 rows that move', () => {
  it('to a place already read, while a new one comes at the end: the sums agree', async () => {
    const lost = orderIds[1_200] as string;
    const d = await drive(
      orders,
      after(2, () => {
        world.moveRow(lost, { to: 0 });
        world.addRows(orders, 1);
      }),
    );
    expect(endOf(d)).toBe('done');
    expect(d.rows.has(lost)).toBe(false);
    expect(d.log.length).toBeGreaterThanOrEqual(ORDER_COUNT);
    expect(counts(d).rows_moved).toBeGreaterThanOrEqual(1);
  });

  it('into a group already read, while another is added to a later one', async () => {
    const { id, rows } = grouped({ a: 400, b: 400, c: 400 });
    const lost = rows[1_199] as string;
    let done = false;
    const d = await drive(id, {
      state: startAt(10),
      afterPage: () => {
        if (done || askedOf(['page_group']).at(-1)?.group !== 'b') return;
        done = true;
        world.moveRow(lost, { group: 'a' });
        world.addRows(id, 1, { group: 'c' });
      },
    });
    expect(done).toBe(true);
    expect(endOf(d)).toBe('done');
    expect(d.rows.has(lost)).toBe(false);
    expect(d.rows.size).toBe(1_200);
    expect(counts(d)).toEqual({ rows_moved: 1 });
  });

  it('a parent that moves to where the read has been takes its subitems, and is counted', async () => {
    const parents = world.addRows(jobs, 240, { old: true });
    const lost = parents.at(-1) as string;
    const under = world.addRows(JOB_CHILDREN, 2, { parent: lost, old: true });
    const d = await drive(
      JOB_CHILDREN,
      after(1, () => {
        world.moveRow(lost, { to: 0 });
        world.addRows(jobs, 1);
      }),
    );
    expect(endOf(d)).toBe('done');
    expect(under.some((id) => d.rows.has(id))).toBe(false);
    expect(counts(d).rows_moved).toBeGreaterThanOrEqual(1);
  });

  it('a first page that ends short of the vendor’s own count is no plain end', async () => {
    world.changeBoard(customers, { count: 500 });
    const board = await drive(customers);
    expect(endOf(board)).toBe('done');
    expect(board.notices).toEqual([{ code: 'rows_moved', object: customers, count: 497 }]);
    world.changeBoard(BOARDS.projects, { count: 7 });
    expect(counts(await drive(BOARDS.projects)).rows_moved).toBe(1);
    world.changeBoard(jobs, { count: 13 });
    expect(counts(await drive(JOB_CHILDREN))).toEqual({ rows_moved: 1 });
    // Nothing to say where the count holds or is lower.
    for (const count of [3, 2]) {
      world.changeBoard(customers, { count });
      expect((await drive(customers)).notices).toEqual([]);
    }
  });

  it('a first page that ends without a count to hold it against says so', async () => {
    world.changeBoard(customers, { count: null });
    expect((await drive(customers)).notices).toEqual([
      { code: 'rows_not_compared', object: customers, count: 3 },
    ]);
    // Of subitems the parents are counted.
    world.changeBoard(jobs, { count: null });
    expect((await drive(JOB_CHILDREN)).notices).toEqual([
      { code: 'rows_not_compared', object: JOB_CHILDREN, count: 12 },
    ]);
    const empty = world.addBoard({ count: null });
    expect((await drive(empty)).notices).toEqual([
      { code: 'rows_not_compared', object: empty, count: 1 },
    ]);
  });

  it('lower rows do not stand for top ones that a single answer leaves out', async () => {
    world.switches.countsEveryLevel = false;
    const object = world.addBoard({ hierarchy: 'multi_level' });
    for (const parent of world.addRows(object, 10, { old: true })) {
      world.addRows(object, 5, { parent, old: true });
    }
    expect((await drive(object)).notices).toEqual([]);
    // 40 top rows, of which 10 came with 50 below them.
    world.changeBoard(object, { count: 40 });
    const d = await drive(object);
    expect([endOf(d), d.rows.size]).toEqual(['done', 60]);
    expect(d.notices).toEqual([{ code: 'rows_moved', object, count: 30 }]);
  });

  it('an empty body in place of a list of boards or users is not "none"', async () => {
    for (const status of [204, 304]) {
      s.fault = faults.empty(status);
      expect(await s.tryAll('objects')).toEqual(refusedAs('bad_answer'));
      expect(await s.tryAll('users')).toEqual(refusedAs('bad_answer'));
    }
  });

  it('an empty body in place of the first page does not pass for an empty board', async () => {
    for (const object of [customers, JOB_CHILDREN]) {
      const fields = await s.fields(object);
      s.fault = faults.empty(204);
      const d = await drive(object, { fields });
      s.fault = null;
      expect(d.log).toEqual([]);
      expect(d.notices).toEqual([{ code: 'rows_not_compared', object, count: 1 }]);
    }
  });

  it('two ids that read as one are not one row', async () => {
    rewrite(PAGES, (data) => {
      const [first, second] = pageIn(data).items as [JsonObject, JsonObject];
      second.id = `${first.id}\u0000`;
    });
    const d = await drive(customers);
    expect([endOf(d), d.log]).toEqual(['bad_answer', []]);
  });
});

// ---------- H16 ----------

describe('H16 a query that costs too much', () => {
  /** No page after the first is refused, whatever the wait after each was. */
  const refusedLater = (all: ReturnType<typeof statuses>) =>
    all.filter(({ status, first }) => !first && status !== 200);

  it.each([200, 429])('a board on a small budget, refused with HTTP %i', async (status) => {
    Object.assign(world.switches, { rowCost: 6_000, budget: 1_000_000 });
    world.switches.forms = {
      COMPLEXITY_BUDGET_EXHAUSTED: status,
      REQUEST_MAX_COMPLEXITY_EXCEEDED: status,
    };
    const all = statuses();
    const d = await drive(orders);
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(orderIds));
    expect(refusedLater(all)).toEqual([]);
    expect(d.refusals).toEqual([]);
  });

  it.each([200, 429])(
    'group by group, refused with HTTP %i',
    async (status) => {
      Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
      world.switches.forms = { COMPLEXITY_BUDGET_EXHAUSTED: status };
      const { id, rows } = grouped({ a: 1_600, b: 1_600, c: 1_600 });
      const all = statuses();
      const d = await drive(id);
      expect(endOf(d)).toBe('done');
      expect(idsOf(d)).toEqual(sorted(rows));
      expect(refusedLater(all)).toEqual([]);
      expect(d.refusals).toEqual([]);
    },
    60_000,
  );

  it.each([200, 429])(
    'pages of subitems asked for by id, with HTTP %i',
    async (status) => {
      Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000, cutSubitems: 25 });
      world.switches.forms = { COMPLEXITY_BUDGET_EXHAUSTED: status };
      world.addRows(jobs, 200, { old: true });
      const under = range(12).flatMap((n) =>
        world.addRows(JOB_CHILDREN, 60, { parent: jobId(n + 1), old: true }),
      );
      const all = statuses();
      const d = await drive(JOB_CHILDREN);
      expect(endOf(d)).toBe('done');
      expect(d.log.map(({ id }) => id).sort()).toEqual(sorted([...TASKS, ...under]));
      expect(refusedLater(all)).toEqual([]);
      expect(d.refusals).toEqual([]);
      // Never more ids than the budget pays parents: 88.
      const ids = askedOf(['items']).map((one) => (one.ids as Json[]).length);
      expect(ids.length).toBeGreaterThan(3);
      expect(Math.max(...ids)).toBeLessThanOrEqual(88);
    },
    60_000,
  );

  it('a later group whose first page names no cost does not lift what is known', async () => {
    Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
    const { id, rows } = grouped({ a: 2_700, b: 2_700 });
    let groups = 0;
    rewrite(['page_group'], (data) => {
      if (askedOf(['page_group']).at(-1)?.cursor !== undefined) return;
      groups += 1;
      data.complexity = null;
    });
    const all = statuses();
    const d = await drive(id);
    expect([endOf(d), groups]).toEqual(['done', 2]);
    expect(idsOf(d)).toEqual(sorted(rows));
    expect(refusedLater(all)).toEqual([]);
    expect(Math.max(...(limits(['page_group']) as number[]))).toBeLessThanOrEqual(100);
  }, 60_000);

  it('few parents and then many ids: the wait is for the ids', async () => {
    // 30 parents cost 270,000 points of 900,000; 79 ids cost more than what is left.
    Object.assign(world.switches, { rowCost: 9_000, budget: 900_000, cutSubitems: 5 });
    const under = range(12).flatMap((n) =>
      world.addRows(JOB_CHILDREN, 30, { parent: jobId(n + 1), old: true }),
    );
    const all = statuses();
    const d = await drive(JOB_CHILDREN, { state: startAt(150) });
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted([...TASKS, ...under]));
    expect(refusedLater(all)).toEqual([]);
    expect(d.refusals).toEqual([]);
  }, 60_000);

  it('a first page dearer than the budget gets smaller while the header shows it is full', async () => {
    Object.assign(world.switches, { rowCost: 15_000, budget: 1_000_000, budgetLeftShown: true });
    world.switches.forms = { COMPLEXITY_BUDGET_EXHAUSTED: 200 };
    const all = statuses();
    const d = await drive(orders);
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(orderIds));
    expect(refusedLater(all)).toEqual([]);
    expect(limits().slice(0, 2)).toEqual([100, 50]);
  }, 60_000);
});

// ---------- H17 ----------

describe('H17 odd and long cursors', () => {
  /** The vendor writes its cursors as `odd` makes them, and takes them back only so. */
  function writeCursors(odd: (cursor: string) => string): string[] {
    const given = new Map<string, string>();
    const back: string[] = [];
    s.fault = async (req: RecordedRequest, real) => {
      const sent = JSON.parse(req.body) as { variables: JsonObject };
      const { cursor } = sent.variables;
      if (typeof cursor === 'string') {
        back.push(cursor);
        sent.variables.cursor = given.get(cursor) ?? 'unknown';
        req.body = JSON.stringify(sent);
      }
      const reply = await real();
      if ('hang' in reply || typeof reply.body !== 'string') return reply;
      const body = JSON.parse(reply.body) as { data?: JsonObject };
      const page = body.data?.boards === undefined ? undefined : pageIn(body.data);
      if (typeof page?.cursor === 'string') {
        const made = odd(page.cursor);
        given.set(made, page.cursor);
        page.cursor = made;
      }
      return { ...reply, body: JSON.stringify(body) };
    };
    return back;
  }

  it.each<[string, (cursor: string) => string]>([
    ['3,000 characters', (cursor) => `${cursor}.${'x'.repeat(3_000)}`],
    ['the longest that is taken', (cursor) => cursor.padEnd(16_384, 'x')],
    ['signs of JSON and of an address', (cursor) => `%2F"{'\\ ${cursor} ?a=b&c#}]`],
    ['a query of its own', (cursor) => `") { id } } mutation { delete_board(board_id: "${cursor}`],
    ['line breaks and U+0000', (cursor) => `\r\nx: y\u0000${cursor}\u2028`],
    ['letters of other scripts', (cursor) => `Å李👩‍🔧عربي${cursor}`],
    ['half a surrogate pair', (cursor) => `${cursor}\ud83d`],
    ['a name of the prototype', (cursor) => `__proto__${cursor}`],
  ])('%s: it goes back as it came, in a variable', async (_name, odd) => {
    const back = writeCursors(odd);
    const d = await drive(orders);
    expect(endOf(d)).toBe('done');
    expect(d.log.map(({ id }) => id)).toEqual(orderIds);
    expect(back).toHaveLength(4);
    expect(s.badRequests()).toEqual([]);
  });

  it.each<[string, string]>([
    ['one character too many', 'x'.repeat(16_385)],
    ['4 million characters', 'x'.repeat(4_000_000)],
    ['the mark of a placeholder', 'a{{secret:token}}'],
    ['nothing', ''],
  ])('%s: bad_answer, never cut and never the end', async (_name, cursor) => {
    writeCursors(() => cursor);
    const d = await drive(orders);
    expect([endOf(d), d.log]).toEqual(['bad_answer', []]);
  });

  it('one of signs that are written long stops the read with a code', async () => {
    writeCursors((cursor) => `${cursor}${'\u0001'.repeat(16_000)}`);
    expect(endOf(await drive(orders))).toBe('bad_answer');
    world.addRows(jobs, 200, { old: true });
    expect(endOf(await drive(JOB_CHILDREN))).toBe('too_large');
  });
});

// ---------- H18 ----------

describe('H18 3,000 boards', () => {
  /** Every page of `objects` without the kit's limit of 60, and the requests it took. */
  async function listed(): Promise<{ keys: string[]; requests: number }> {
    const open = await s.open();
    const from = s.handed.length;
    const keys: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 500; page += 1) {
      const answer: Awaited<ReturnType<typeof askSource<'objects'>>> = await askSource(
        open,
        'objects',
        { cursor, params: {} },
      );
      if (!answer.ok) throw new Error(answer.code);
      keys.push(...answer.value.items.map(({ key }) => key));
      cursor = answer.value.cursor;
      if (cursor === null) return { keys, requests: s.handed.length - from };
    }
    throw new Error('the list does not end');
  }
  const wanted = (made: readonly string[]) =>
    sorted([...made, ...mondayFake.objects.map(({ key }) => key)]);

  it('are listed with one request for each hundred, and none for one board', async () => {
    const made = range(3_000).map(() => world.addBoard());
    // 118 more in the fake: 32 pages, and an empty one at the end.
    const { keys, requests } = await listed();
    expect(sorted(keys)).toEqual(wanted(made));
    expect(requests).toBe(33);
  });

  it('and where more than 25 are over 4 MiB, in pages of 25, two of them in vain', async () => {
    const made = range(3_000).map(() => world.addBoard());
    s.fault = async (req, real) => {
      const reply = await real();
      const { variables } = JSON.parse(req.body) as { variables: { limit: number } };
      if ('hang' in reply || variables.limit <= 25) return reply;
      return { ...reply, body: `${reply.body}${' '.repeat(SOURCE_LIMITS.answerBytes)}` };
    };
    const { keys, requests } = await listed();
    expect(sorted(keys)).toEqual(wanted(made));
    expect(requests).toBe(2 + Math.ceil(3_118 / 25) + 1);
  }, 60_000);
});

// ---------- H19 ----------

describe('H19 a smaller page in the middle of a list', () => {
  it('after page 2: every row once, with the cursor that a larger page gave', async () => {
    const d = await drive(
      orders,
      after(2, () => {
        s.fault = faults.tooLargeOver(mondayFake, 130);
      }),
    );
    expect(endOf(d)).toBe('done');
    expect(d.log.map(({ id }) => id)).toEqual(orderIds);
    expect(limits().slice(0, 5)).toEqual([100, 500, 500, 250, 125]);
    expect(d.notices).toEqual([]);
  });

  it('subitems: fewer parents after page 1, every subitem once', async () => {
    const parents = world.addRows(jobs, 400, { old: true });
    const under = world.addRows(JOB_CHILDREN, 9, { parent: parents.at(-1) as string, old: true });
    const d = await drive(
      JOB_CHILDREN,
      after(1, () => {
        s.fault = faults.tooLargeOver(mondayFake, 30);
      }),
    );
    expect(endOf(d)).toBe('done');
    expect(d.log.map(({ id }) => id).sort()).toEqual(sorted([...TASKS, ...under]));
    expect(d.notices).toEqual([]);
  });

  it('a vendor whose cursor counts in pages of the limit loses rows, and that is said', async () => {
    const open = await s.open();
    const fields = await s.fields(orders);
    const { page } = await s.goodPage(open, { object: orders, fields });
    expect(page.ids).toHaveLength(100);
    let n = 0;
    world.switches.rewrite = (body, { document, variables }) => {
      if (!PAGES.includes(document)) return body;
      n += 1;
      const limit = variables.limit as number;
      const copy = structuredClone(body);
      const items = pageIn(copy.data as JsonObject);
      const [row] = items.items;
      const ids = orderIds.slice((n - 1) * limit, n * limit);
      items.items = ids.map((id) => ({ ...row, id }));
      if (n * limit >= ORDER_COUNT) items.cursor = null;
      return copy;
    };
    const d = await drive(orders, { fields });
    expect(endOf(d)).toBe('done');
    // Page 1 gave 100 rows and page 2 begins at 500.
    expect(d.rows.size).toBe(ORDER_COUNT - 400);
    expect(counts(d)).toEqual({ rows_moved: 400 });
  });
});

// ---------- H20, H21 ----------

describe('H20 columns named like ours', () => {
  it('ids and titles of ours: each cell comes from its own place', async () => {
    const ids = ['id', 'group', 'parent_id', 'updated_at', 'created_at', 'item', 'parent_item'];
    const titles = ['Group', 'Name', 'name', 'group', 'id', 'updated_at', ''];
    const object = world.addBoard({
      columns: [
        col('name', 'name', 'Name'),
        ...ids.map((id, i) => col(id, 'text', titles[i] ?? id)),
      ],
    });
    const cells = Object.fromEntries(ids.map((id) => [id, `cell of ${id}`]));
    const [row] = world.addRows(object, 1, { name: 'The item', cells, old: true });
    const fields = await s.fields(object);
    // Five of ours beside the seven; the vendor's own `name` is the item's.
    expect(fields).toHaveLength(12);
    expect(new Set(fields.map(({ column }) => column)).size).toBe(12);
    expect(fields.map(({ column }) => column)).toEqual(
      expect.arrayContaining(['Group', 'Name', 'name', 'name_2', 'group', 'group_2', 'id_2']),
    );
    const d = await drive(object, { fields });
    const got = d.rows.get(row as string)?.cells;
    for (const { key, column } of fields) {
      if (ids.includes(key)) expect([key, got?.get(column)]).toEqual([key, `cell of ${key}`]);
    }
    const ours = (key: string) => got?.get(fields.find((f) => f.key === key)?.column ?? '');
    expect([ours('item.id'), ours('item.name'), ours('item.group')]).toEqual([
      row,
      'The item',
      'Open',
    ]);
  });

  it('an id with a point could take the key of ours: the board is refused, not mixed up', async () => {
    const object = world.addBoard({ columns: [col('item.id', 'text')] });
    expect(await s.tryAll('fields', object)).toEqual(refusedAs('bad_answer'));
  });
});

describe('H21 names of the prototype', () => {
  const NAMES = ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'];

  it('as columns, options and groups are names like any other', async () => {
    const object = world.addBoard({
      columns: [...NAMES.map((id) => col(id, 'text')), col('other', 'text')],
      groups: NAMES.map(group),
    });
    const full = NAMES.map((id) => {
      const cells = Object.fromEntries(NAMES.map((name) => [name, `${id} ${name}`]));
      return world.addRows(object, 1, { group: id, cells, old: true })[0] as string;
    });
    const [empty] = world.addRows(object, 1, { group: '__proto__', old: true });
    const d = await drive(object);
    expect(endOf(d)).toBe('done');
    expect(d.notices).toEqual([]);
    NAMES.forEach((id, i) => {
      const { cells } = d.rows.get(full[i] as string) ?? {};
      expect(cells?.get('group')).toBe(id);
      expect(NAMES.map((name) => cells?.get(name))).toEqual(NAMES.map((name) => `${id} ${name}`));
    });
    expect(NAMES.map((name) => d.rows.get(empty as string)?.cells.get(name))).toEqual(
      NAMES.map(() => null),
    );
    expect(Object.keys(Object.prototype)).toEqual([]);
  });

  it('as groups of a long board each is read by its own cursor', async () => {
    const { id, rows } = grouped(
      Object.fromEntries(NAMES.map((name) => [name, 0]).filter(([n]) => n !== '__proto__')),
    );
    expect(rows).toEqual([]);
    world.setGroup(id, '__proto__', 'P');
    const all = NAMES.flatMap((of) => world.addRows(id, 230, { group: of, old: true }));
    const d = await drive(id, { state: startAt(10) });
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(sorted(all));
    expect(new Set(askedOf(['page_group']).map((one) => one.group))).toEqual(new Set(NAMES));
  }, 60_000);

  it('a column the page has and a row gives no value for is counted, not quietly empty', async () => {
    rewrite(PAGES, (data) => {
      const [first] = pageIn(data).items as [JsonObject];
      first.column_values = [];
    });
    const d = await drive(customers);
    expect(endOf(d)).toBe('done');
    expect(d.rows.get('8300000001')?.cells.get('Email')).toBeNull();
    // Once for the vendor's cell, of which there are two of ours.
    expect(d.notices).toEqual([
      { code: 'cell_unreadable', object: customers, column: 'Email', count: 1 },
    ]);
  });
});

// ---------- H22 ----------

describe('H22 answers of 4 MiB', () => {
  const board = (more: JsonObject = {}): JsonObject => ({
    ...{ id: '7', state: 'active', type: 'board', hierarchy_type: 'classic', items_count: 1 },
    ...{ groups: [], columns: [{ id: 'c', type: 'text', archived: false }], ...more },
  });
  const FIELDS: SourceField[] = [
    { key: 'item.id', column: 'id', label: 'Id', custom: false, type: 'text' },
    { key: 'c', column: 'C', label: 'C', custom: true, type: 'text' },
  ];
  const item = (id: string, values: unknown = [{ id: 'c', type: 'text', text: 'x' }]) => ({
    ...{ id, name: 'x', created_at: null, updated_at: null, board: { id: '7' }, group: null },
    ...{ parent_item: null, column_values: values },
  });
  const read = (answer: Record<string, unknown>, fields = FIELDS): Promise<Outcome<SourcePage>> =>
    monday.read(
      askedWith(() => answer),
      { ...QUERY, object: '7', fields },
    );

  /** The same for a page after the first, which may have 500 rows. */
  async function readLater(answer: { board: JsonObject; rows: unknown[] }, fields: SourceField[]) {
    const { rows, ...rest } = answer;
    const first = await read({ ...rest, rows: rows.slice(0, 1), next: 'n' }, fields);
    if (!first.ok) throw new Error(first.code);
    return monday.read(
      askedWith(() => ({ ...rest, rows, next: null })),
      { ...QUERY, object: '7', fields, cursor: first.value.cursor },
    );
  }

  it('more items, parents or boards than asked for are refused before one is looked at', async () => {
    const many = watched(range(3_000).map((i) => item(String(i + 1))));
    expect(await read({ board: board(), rows: many.list, next: null })).toEqual(
      refusedAs('bad_answer'),
    );
    const parents = await monday.read(
      askedWith(() => ({ board: board({ subtasks: [] }), parents: many.list, next: null })),
      { ...QUERY, object: '7.8', fields: FIELDS },
    );
    expect(parents).toEqual(refusedAs('bad_answer'));
    for (const ask of [monday.objects, monday.users]) {
      const list = await ask?.(
        askedWith(() => ({ rows: many.list })),
        { cursor: null, params: {} },
      );
      expect(list).toEqual(refusedAs('bad_answer'));
    }
    expect(many.looks()).toBe(0);
  });

  it('100,000 values in a row or 1,000,000 columns are refused before one is looked at', async () => {
    const values = watched(range(100_000).map(() => ({ id: 'c' })));
    const wide = { board: board(), rows: [item('1', values.list)], next: null };
    expect(await read(wide)).toEqual(refusedAs('bad_answer'));
    expect(values.looks()).toBe(0);
    const columns = watched(range(1_000_000).map(() => ({})));
    const answer = { board: board({ columns: columns.list as Json }), rows: [], next: null };
    expect(await read(answer)).toEqual(refusedAs('bad_answer'));
    const fields = await monday.fields(
      askedWith(() => answer),
      { object: '7', cursor: null, params: {} },
    );
    expect(fields).toEqual(refusedAs('bad_answer'));
    expect(columns.looks()).toBe(0);
  });

  it('1,000,000 labels empty the options, 1,000,000 groups are gone through a few times', async () => {
    const labels = watched(range(1_000_000).map(() => ({})));
    const settings = { labels: labels.list } as unknown as JsonObject;
    const status = { id: 's', type: 'status', title: 'S', archived: false, settings };
    const fields = await monday.fields(
      askedWith(() => ({ board: board({ columns: [status] }) })),
      { object: '7', cursor: null, params: {} },
    );
    expect(fields).toMatchObject({
      ok: true,
      value: { notices: [{ code: 'settings_unreadable', column: 'S', count: 1 }] },
    });
    expect(labels.looks()).toBe(0);
    const groups = watched(range(1_000_000).map((i) => ({ id: `g${i}` })));
    const page = await read({
      board: board({ groups: groups.list as Json }),
      rows: [item('1')],
      next: 'n',
    });
    expect(page.ok).toBe(true);
    expect(groups.looks()).toBeLessThanOrEqual(3 * 1_000_000);
  });

  it('500 rows of 495 columns: each value and each option is looked at a fixed number of times', async () => {
    const names = range(495).map((i) => `c${i}`);
    const options = watched(range(2_000).map((i) => ({ value: `${i}`, label: `L${i}` })));
    const fields = names.map(
      (key): SourceField => ({
        ...{ key, column: key, label: key, custom: true, type: 'choice', options: options.list },
      }),
    );
    const values = names.map((id) => ({ id, type: 'status', text: 'L7', index: 7, label: 'x' }));
    const lists = range(500).map(() => watched(values));
    const answer = await readLater(
      {
        board: board({ columns: names.map((id) => ({ id, type: 'status', archived: false })) }),
        rows: lists.map(({ list }, i) => item(String(i + 1), list)),
      },
      fields,
    );
    expect(answer.ok && answer.value.table.rows[499]?.[494]).toBe('L7');
    // The first row came on the page before too.
    const looks = lists.reduce((sum, { looks: of }) => sum + of(), 0);
    expect(looks).toBeLessThanOrEqual(2 * 501 * 495);
    // Once for each column that has them and each of the two pages, not once for each cell.
    expect(options.looks()).toBeLessThanOrEqual(2 * 2 * 495 * 2_000);
  });

  it('500 rows with a label of 200,000 characters are too large, before they fill the memory', async () => {
    const options = [{ value: '1', label: 'x'.repeat(200_000) }];
    const fields: SourceField[] = [
      { key: 'c', column: 'C', label: 'C', custom: true, type: 'choice', options },
    ];
    const rows = range(500).map((i) =>
      item(String(i + 1), [{ id: 'c', type: 'status', text: '', index: 1, label: '' }]),
    );
    const columns = [{ id: 'c', type: 'status', archived: false }];
    const answer = await readLater({ board: board({ columns }), rows }, fields);
    expect(answer).toEqual(refusedAs('too_large'));
  });

  it('100,000 rows leave a cursor of one size: nothing else is kept between two pages', async () => {
    let at = 0;
    let cursor: string | null = null;
    const sizes: number[] = [];
    const made = '2026-01-05T08:00:00Z';
    do {
      const answer: Outcome<SourcePage> = await monday.read(
        askedWith((_operation, input) => {
          const rows = range(input.limit as number).map((i) => ({
            ...item(String(9_000_000_000 + at + i)),
            ...{ created_at: made, updated_at: made },
          }));
          at += rows.length;
          const of = board({ items_count: 100_100 });
          return { board: of, rows, next: at >= 100_100 ? null : `next-${at}` };
        }),
        { ...QUERY, object: '7', fields: FIELDS, cursor },
      );
      if (!answer.ok) throw new Error(answer.code);
      cursor = answer.value.cursor;
      if (cursor === null) expect(answer.value.notices).toBeUndefined();
      else sizes.push(cursor.length);
    } while (cursor !== null);
    expect(at).toBe(100_100);
    // 500 ids of the page before, and a few digits more.
    expect(Math.max(...sizes)).toBeLessThan(10_000);
    expect(Math.max(...sizes.slice(1)) - Math.min(...sizes.slice(1))).toBeLessThan(40);
  }, 60_000);
});

// ---------- H23 to H26 ----------

describe('H23 12,000 links in one cell', () => {
  it('the cell ends after a whole id, and the rest is counted', async () => {
    const all = range(12_000).map((i) => String(8_300_000_000 + i));
    const people = all.map((id) => ({ id, kind: 'person' }));
    const object = world.addBoard({
      columns: [col('links', 'board_relation'), col('needs', 'dependency'), col('who', 'people')],
    });
    const cells = { links: all, needs: all, who: people };
    const [row] = world.addRows(object, 1, { cells, old: true });
    const d = await drive(object);
    expect(endOf(d)).toBe('done');
    for (const column of ['links', 'needs', 'who']) {
      const cell = d.rows.get(row as string)?.cells.get(column) ?? '';
      const kept = cell.split('|');
      expect(cell.length).toBeLessThanOrEqual(SOURCE_LIMITS.cellChars);
      expect(kept).toEqual(all.slice(0, kept.length));
      expect(kept.length).toBeGreaterThan(9_000);
      expect(d.notices).toContainEqual({
        ...{ code: 'ids_cut', object, column, count: 12_000 - kept.length },
      });
    }
    // The runner had nothing to cut.
    expect(d.end.read.cutCells).toBe(0);
  });
});

describe('H24 teams, agents and people who left', () => {
  it('only a person gives a user id; the others are counted', async () => {
    const object = world.addBoard({ columns: [col('who', 'people')] });
    const kinds = (...all: [string, string][]) => ({
      who: all.map(([id, kind]) => ({ id, kind })),
    });
    const rows = [
      kinds(['5001', 'team'], ['5002', 'person'], ['5003', 'agent'], ['5001', 'person']),
      kinds(['5001', 'team']),
      kinds(['5001', 'Person'], ['5002', '__proto__']),
    ].map((cells) => world.addRows(object, 1, { cells, old: true })[0] as string);
    const d = await drive(object);
    expect(rows.map((id) => d.rows.get(id)?.cells.get('who'))).toEqual(['5002|5001', null, null]);
    expect(counts(d)).toEqual({ teams_left_out: 5 });
  });

  it('a user without a status is bad_answer, not one who left', async () => {
    const users = async (change: (user: JsonObject) => void) => {
      rewrite(['users', 'users_next'], (data) => {
        for (const user of data.users as JsonObject[]) if (user.id === '5002') change(user);
      });
      return s.tryAll('users');
    };
    for (const status of [undefined, null, 1, {}]) {
      const answer = await users((user) => {
        if (status === undefined) delete user.status;
        else user.status = status;
      });
      expect(answer).toEqual(refusedAs('bad_answer'));
    }
    const odd = await users((user) => {
      user.status = 'LEFT';
    });
    const list = odd.ok ? odd.value.flatMap(({ items }) => items) : [];
    expect(list.find(({ id }) => id === '5002')).toMatchObject({ active: false });
    // Those who left are asked for.
    expect(list.find(({ id }) => id === '5004')).toMatchObject({ active: false });
  });
});

describe('H25 numbers and large ids', () => {
  it.each<[string | null, string | null]>([
    ['12345678901234567890', '12345678901234567890'],
    ['0.1', '0.1'],
    ['1234567.89', '1234567.89'],
    ['-0', '-0'],
    ['0', '0'],
    ['00012.50', '00012.50'],
    [null, null],
  ])('the number %s is the cell %s, digit by digit', async (numbers, cell) => {
    const object = world.addBoard({ columns: [col('n', 'numbers')] });
    const [row] = world.addRows(object, 1, { cells: { n: numbers }, old: true });
    const d = await drive(object);
    expect(d.rows.get(row as string)?.cells.get('n')).toBe(cell);
    expect(d.notices).toEqual([]);
  });

  it.each(['1e400', '1,5', 'NaN', '0x10', '12 kr'])(
    '%s is no number: empty, counted',
    async (n) => {
      const object = world.addBoard({ columns: [col('n', 'numbers')] });
      const [row] = world.addRows(object, 1, { cells: { n }, old: true });
      const d = await drive(object);
      expect(d.rows.get(row as string)?.cells.get('n')).toBeNull();
      expect(counts(d)).toEqual({ cell_unreadable: 1 });
    },
  );

  it('a unit gives a notice and never a currency', async () => {
    const units: JsonObject[] = [
      { symbol: '$' },
      { symbol: 'kr' },
      { symbol: 'custom', custom_unit: 'pcs' },
    ];
    const object = world.addBoard({
      columns: units.map((unit, i) => col(`n${i}`, 'numbers', `N${i}`, { settings: { unit } })),
    });
    const [page] = await s.all('fields', object);
    expect(page?.notices).toEqual(
      units.map((_, i) => ({ code: 'number_unit', object, column: `N${i}`, count: 1 })),
    );
    expect(page?.items.filter(({ type }) => type === 'money' || type === 'currency')).toEqual([]);
  });

  /** Writes a number no double holds in place of an id, in the text of the answer. */
  const asNumber = (id: string, written = '9007199254740993') => {
    s.fault = async (_req, real) => {
      const reply = await real();
      if ('hang' in reply || typeof reply.body !== 'string') return reply;
      return { ...reply, body: reply.body.replaceAll(`"${id}"`, written) };
    };
  };

  it('an id JSON cannot hold is bad_answer wherever it stands', async () => {
    const link = BOARDS.everyType;
    for (const [object, id] of [
      [customers, '8300000001'],
      [link, '8300000001'],
      [link, '5001'],
      [BOARDS.projects, '8500000001'],
      [JOB_CHILDREN, taskId(1)],
      [JOB_CHILDREN, jobId(1)],
    ] as const) {
      const fields = await s.fields(object);
      asNumber(id);
      const d = await drive(object, { fields });
      s.fault = null;
      expect([object, id, endOf(d), d.log]).toEqual([object, id, 'bad_answer', []]);
    }
  });
});

describe('H26 JSON inside a text', () => {
  const DEEP = `${'['.repeat(50_000)}${']'.repeat(50_000)}`;
  const TEXTS: [string, string][] = [
    ['50,000 lists in each other', DEEP],
    ['50,000 lists below a date', `{"date":${DEEP}}`],
    ['4,000 lists below a date', `{"date":${'['.repeat(4_000)}${']'.repeat(4_000)}}`],
    ['half a text', '{"date":"2026-06'],
    ['null', 'null'],
    ['a number', '7'],
    ['a list', '["2026-06-15"]'],
    ['3 MB', `{"date":"2026-06-15","x":"${'x'.repeat(3_000_000)}"}`],
    ['a day that is none', '{"date":"2026-02-30"}'],
    ['a member of the prototype', '{"__proto__":{"date":"2026-06-15"}}'],
  ];

  it.each(TEXTS)('%s as a date empties its own cell, with one notice', async (_name, value) => {
    const object = world.addBoard({ columns: [col('due', 'date')] });
    const cells = { due: { date: '2026-06-15', time: null } };
    const [bad, ...good] = world.addRows(object, 3, { cells, old: true });
    rewrite(PAGES, (data) => {
      const [first] = pageIn(data).items as [JsonObject];
      (first.column_values as JsonObject[])[0] = {
        ...{ id: 'due', type: 'date', text: '2026-06-15', date: '2026-06-15', time: '', value },
      };
    });
    const d = await drive(object);
    expect(endOf(d)).toBe('done');
    expect(d.rows.get(bad as string)?.cells.get('due')).toBeNull();
    expect(good.map((id) => d.rows.get(id)?.cells.get('due'))).toEqual([
      '2026-06-15',
      '2026-06-15',
    ]);
    expect(d.notices).toEqual([{ code: 'cell_unreadable', object, column: 'due', count: 1 }]);
    expect(logged).toEqual([]);
  });

  it.each([
    DEEP,
    `{"labels":${DEEP}}`,
    '{"labels":',
    '7',
    '"labels"',
    `{"labels":[],"x":"${'x'.repeat(3_000_000)}"}`,
  ])('settings nobody can read give a field without options (%#)', async (settings) => {
    const object = world.addBoard({ columns: [col('s', 'status', 'S')] });
    rewrite(['fields'], (data) => {
      for (const column of boardOf(data).columns as JsonObject[]) {
        if (column.id === 's') column.settings = settings;
      }
    });
    const [page] = await s.all('fields', object);
    expect(page?.items.find(({ key }) => key === 's')?.options).toBeUndefined();
    expect(page?.notices).toEqual([{ code: 'settings_unreadable', object, column: 'S', count: 1 }]);
    expect(logged).toEqual([]);
  });

  it('50,000 levels in the answer itself are bad_answer', async () => {
    s.fault = async (_req, real) => {
      const reply = await real();
      if ('hang' in reply) return reply;
      return {
        ...reply,
        body: String(reply.body).replace('"name":"Almby Gård"', `"name":${DEEP}`),
      };
    };
    const d = await drive(customers);
    expect([endOf(d), d.log, logged]).toEqual(['bad_answer', [], []]);
  });
});

// ---------- H27, H28, H30 ----------

describe('H27 formulas and mirrors', () => {
  it('are not asked for, so the vendor refuses nothing, and are counted', async () => {
    const calculated = [
      ...range(9).map((i) => col(`f${i}`, 'formula')),
      ...range(4).map((i) => col(`m${i}`, 'mirror')),
      ...[col('p', 'progress'), col('a', 'auto_number'), col('b', 'button')],
    ];
    const object = world.addBoard({ columns: [...calculated, col('text', 'text')] });
    const rows = world.addRows(object, 640, { cells: { text: 'kept' }, old: true });
    const [page] = await s.all('fields', object);
    expect(page?.notices).toEqual([{ code: 'columns_calculated', object, count: 16 }]);
    const d = await drive(object);
    expect(endOf(d)).toBe('done');
    expect(d.log.map(({ id }) => id)).toEqual(rows);
    expect(new Set([...d.rows.values()].map(({ cells }) => cells.get('text')))).toEqual(
      new Set(['kept']),
    );
    for (const { columns } of askedOf(PAGES)) expect(columns).toEqual(['text']);
    // The fake refuses them when somebody asks: more than five formulas in one request.
    const ctx = { ...QUERY, object, fields: calculated.map(({ id }) => asField(id)) };
    expect(await s.page(await s.open(), ctx)).toEqual(refusedAs('refused'));
  });
  const asField = (key: string): SourceField => ({
    ...{ key, column: key, label: key, custom: true, type: 'text' },
  });

  it('every type of the fake says what it left out', async () => {
    const [page] = await s.all('fields', BOARDS.everyType);
    expect(page?.notices).toEqual(
      expect.arrayContaining(LIST_NOTICES.fields.filter((n) => n.object === BOARDS.everyType)),
    );
  });
});

describe('H28 more rows or boards than were asked for', () => {
  /** On page 1, on a later one, in a group and among parents: where the page stands. */
  const PLACES: [string, () => { object: string; names: readonly Name[]; page: number }][] = [
    ['page 1', () => ({ object: orders, names: PAGES, page: 1 })],
    ['a later page', () => ({ object: orders, names: PAGES, page: 3 })],
    ['a group', () => ({ object: grouped({ a: 700, b: 700 }).id, names: ['page_group'], page: 2 })],
    ['every level', () => ({ object: BOARDS.projects, names: PAGES, page: 1 })],
    ['parents', () => ({ object: JOB_CHILDREN, names: PARENTS, page: 1 })],
  ];
  const FORGED = PLACES.flatMap(([name, make]) =>
    [1_001, 3_000].map((count) => [count, name, make] as const),
  );
  const state = (names: readonly Name[]) =>
    names.includes('page_group') && names.length === 1 ? startAt(10) : null;

  it.each(FORGED)('%i items in one board, on %s', async (count, _name, make) => {
    const { object, names, page } = make();
    let handed = 0;
    rewrite(
      names,
      (data) => {
        const items = pageIn(data);
        const [first] = items.items;
        // Lean, or the answer would be over 4 MiB and be asked for again, smaller.
        const lean: JsonObject = names === PARENTS ? { links: [], subitems: [] } : {};
        items.items = range(count).map((i) => ({ ...first, ...lean, id: String(i + 1) }));
        handed = world.asked.length;
      },
      page,
    );
    const d = await drive(object, { state: state(names) });
    expect(endOf(d)).toBe('bad_answer');
    expect(handed).toBe(world.asked.length);
    expect(d.log.some(({ id }) => id.length < 5)).toBe(false);
  });
  it.each(PLACES)('two boards in an answer for one, on %s', async (_name, make) => {
    const { object, names, page } = make();
    rewrite(
      names,
      (data) => {
        const all = data.boards as JsonObject[];
        data.boards = [...all, { ...all[0], id: support } as JsonObject];
      },
      page,
    );
    expect(endOf(await drive(object, { state: state(names) }))).toBe('bad_answer');
  });

  it('two groups, two child boards, or more items by id than were asked for', async () => {
    const { id } = grouped({ a: 700, b: 700 });
    rewrite(['page_group'], (data) => {
      const board = boardOf(data);
      board.one = [...(board.one as Json[]), ...(board.one as Json[])];
    });
    expect(endOf(await drive(id, { state: startAt(10) }))).toBe('bad_answer');
    for (const names of [PARENTS, ['items'] as const]) {
      world.switches.cutSubitems = 1;
      rewrite(names, (data) => {
        data.child = [...(data.child as Json[]), ...(data.child as Json[])];
      });
      expect(endOf(await drive(JOB_CHILDREN))).toBe('bad_answer');
    }
    rewrite(['items'], (data) => {
      data.items = [...(data.items as Json[]), ...(data.items as Json[])];
    });
    expect(endOf(await drive(JOB_CHILDREN))).toBe('bad_answer');
  });
});

describe('H30 the vendor’s error texts', () => {
  const MARK = 'Marked Customer 7f31c9';
  const NEEDLES = [...formsOf('token', MONDAY_TOKEN), ...formsOf('mark', MARK)];
  const CODES: [string, string][] = [
    [MARK, 'bad_answer'],
    ['InvalidArgumentException', 'refused'],
    ['ResourceNotFoundException', 'not_found'],
    ['UserUnauthorizedException', 'not_allowed'],
    ['Unauthorized', 'signed_out'],
    ['DAILY_LIMIT_EXCEEDED', 'quota_spent'],
  ];
  const FORMS: [string, (code: string, text: string) => JsonObject][] = [
    [
      'the list',
      (code, text) => ({
        errors: [
          { message: text, extensions: { code, error_data: { [text]: text }, [text]: [text] } },
        ],
      }),
    ],
    [
      'the older form',
      (code, text) => ({
        error_code: code,
        error_message: text,
        error_data: { name: text },
        status_code: text,
      }),
    ],
  ];

  it.each(FORMS)('in %s: only our codes leave the connector', async (_name, form) => {
    for (const [code, ours] of CODES) {
      for (const page of [1, 2]) {
        let n = 0;
        world.switches.rewrite = (body, { document, variables }) => {
          if (!PAGES.includes(document)) return body;
          n += 1;
          const text = `${MONDAY_TOKEN} ${MARK} ${JSON.stringify(variables)}`;
          return n === page ? { ...body, ...form(code, text) } : body;
        };
        const d = await drive(orders);
        expect([code, page, endOf(d), d.pages]).toEqual([code, page, ours, page - 1]);
        expect(foundIn(textOf({ ...d, rows: [...d.rows] }), NEEDLES)).toEqual([]);
      }
    }
    expect(foundIn(textOf(s.outcomes), NEEDLES)).toEqual([]);
    expect(foundIn(textOf(await recordsOf(s)), NEEDLES)).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('a code of the older form counts beside a list that names none we know', async () => {
    world.switches.rewrite = (body, { document }) =>
      PAGES.includes(document)
        ? { ...body, errors: [{ message: MARK }], error_code: 'DAILY_LIMIT_EXCEEDED' }
        : body;
    const d = await drive(orders);
    expect([endOf(d), d.log]).toEqual(['quota_spent', []]);
  });

  it('beside an HTTP status the connector’s own `readError` gives a code or nothing', () => {
    for (const { key, readError } of connector.operations) {
      for (const [, form] of FORMS) {
        for (const [code, ours] of CODES) {
          const body = JSON.stringify(form(code, `${MONDAY_TOKEN} ${MARK}`));
          for (const written of [body, body.replaceAll('m', '\\u006d')]) {
            const got = readError?.({
              ...{ status: 400, headers: {}, ms: 1, address: '127.0.0.1' },
              body: new TextEncoder().encode(written),
              call: { method: 'POST', host: MONDAY_HOST, path: '/v2' },
            });
            const want = ours === 'bad_answer' ? null : { error: ours };
            expect([key, code, got]).toEqual([key, code, want]);
          }
        }
      }
    }
  });
});

// ---------- beyond the list ----------

describe('beyond the list', () => {
  /** A place in the middle of a read, with its saved fields. */
  async function started(object: string, more: { size?: number } = {}) {
    const fields = await s.fields(object);
    const { page } = await s.goodPage(await s.open(), { object, fields, ...more });
    if (page.cursor === null) throw new Error('one page');
    return { object, fields, cursor: page.cursor };
  }
  const LONG = 'x'.repeat(200_000);
  const ODD: Json[] = [
    ...[null, true, false, '', 'x', LONG, '__proto__', 0, -1, 1.5, 1e300, 2 ** 53, [], {}],
    ...[[null], [[]], ['1', '1'], { __proto__: null, a: 1 }],
  ];
  /** The place with one member after the other replaced, at every depth; and with one too many. */
  function* changed(place: JsonObject): Generator<[string, string]> {
    for (const [name, old] of Object.entries(place)) {
      for (const [i, odd] of ODD.entries()) {
        if (JSON.stringify(odd) === JSON.stringify(old)) continue;
        yield [`${name}: ${i}`, JSON.stringify({ ...place, [name]: odd })];
      }
      const { [name]: _, ...without } = place;
      yield [`${name}: none`, JSON.stringify(without)];
      if (old !== null && typeof old === 'object' && !Array.isArray(old)) {
        for (const [inner, text] of changed(old as JsonObject)) {
          yield [`${name}.${inner}`, JSON.stringify({ ...place, [name]: JSON.parse(text) })];
        }
      }
    }
    const text = JSON.stringify(place);
    yield ['one more', JSON.stringify({ ...place, more: 1 })];
    yield ['__proto__', `{"__proto__":{"refused":true},${text.slice(1)}`];
  }

  it('a saved cursor changed by hand gives a code, or rows of its own object only', async () => {
    world.switches.cutSubitems = 1;
    world.addRows(jobs, 200, { old: true });
    const long = grouped({ a: 700, b: 700 });
    const places = [
      await started(orders),
      await started(long.id, { size: 10 }),
      await started(JOB_CHILDREN),
    ];
    const own: Record<string, ReadonlySet<string>> = {
      [orders]: new Set(orderIds),
      [long.id]: new Set(long.rows),
      [JOB_CHILDREN]: new Set(TASKS),
    };
    const open = await s.open();
    let refused = 0;
    let taken = 0;
    for (const { object, fields, cursor } of places) {
      for (const [name, text] of changed(JSON.parse(cursor) as JsonObject)) {
        const from = s.handed.length;
        const answer = await s.page(open, { object, fields, cursor: text });
        expect(s.handed.length - from, name).toBeLessThanOrEqual(1);
        if (!answer.ok) {
          refused += 1;
          expect(
            ['cursor_expired', 'refused', 'too_large', 'bad_answer'],
            `${object} ${name}`,
          ).toContain(answer.code);
          continue;
        }
        taken += 1;
        for (const id of answer.value.page.ids) expect(own[object]?.has(id), name).toBe(true);
      }
    }
    expect(refused).toBeGreaterThan(500);
    // A count that is only another number is not to be told from one of ours.
    expect(taken).toBeGreaterThan(0);
    expect(s.badRequests()).toEqual([]);
    expect(logged).toEqual([]);
    expect(({} as JsonObject).refused).toBeUndefined();
  }, 120_000);

  it('waiting ids of another board are counted as not given, and no row of it comes', async () => {
    world.switches.cutSubitems = 1;
    const { fields, cursor } = await started(JOB_CHILDREN);
    const place = JSON.parse(cursor) as JsonObject;
    const others = ['8810000001', '8300000001', '8201000001', '1'];
    const answer = await s.goodPage(await s.open(), {
      ...{ object: JOB_CHILDREN, fields },
      cursor: JSON.stringify({ ...place, ids: others }),
    });
    expect(answer.page.ids).toEqual([]);
    expect(answer.page.notices).toEqual([
      { code: 'subitems_not_given', object: JOB_CHILDREN, count: 4 },
    ]);
  });

  it('cursors of another vendor, of a list and of another kind of object ask for nothing', async () => {
    const board = await started(orders);
    world.switches.cutSubitems = 1;
    const child = await started(JOB_CHILDREN);
    const open = await s.open();
    const from = s.handed.length;
    const foreign = [
      ...['{"v":2,"next":"eyJ2IjoxfQ"}', '{"start":100,"last":"7"}', 'eyJhIjoxfQ==', '~!!~AI9FV7'],
      '{"list":"boards","page":2,"limit":100,"last":"7100000001"}',
      '[]',
      'null',
      '"__proto__"',
    ];
    for (const { object, fields } of [board, child]) {
      const other = object === orders ? child.cursor : board.cursor;
      for (const cursor of [...foreign, other]) {
        const answer = await s.page(open, { object, fields, cursor });
        expect([cursor, answer]).toEqual([cursor, refusedAs('cursor_expired')]);
      }
    }
    expect(s.handed).toHaveLength(from);
  });

  it('two tenants with one board id, two reads that overlap: each gets its own', async () => {
    const tag = crypto.randomUUID().slice(0, 8);
    const email = `mo${tag}@example.test`;
    const other = await seedTenant({ subdomain: `mo${tag}`, plan: `mo${tag}`, users: [email] });
    const db = getTenantDb(other.tenantId);
    const actor = { userId: other.users[email] ?? null, staffId: null, requestId: `req-${tag}` };
    const token = `mo-token-other-${tag}`;
    const connectionId = newId();
    await createConnection(
      db,
      actor,
      {
        ...{ id: connectionId, key: `k_${tag}`, name: 'Other', connector: 'monday' },
        ...{ settings: {}, secrets: { token } },
      },
      { features: s.features },
    );
    const theirs = mondayWorld();
    theirs.clock.follow(() => s.clock.now());
    s.fault = (req, real) =>
      req.headers.authorization === token ? theirs.answer(req, new Set([token])) : real();
    // One board of two kinds: other labels, other texts, other subitems, and lists cut in one only.
    theirs.setLabel(jobsChild, 'status', { id: 7, label: 'Theirs', order: 1 });
    theirs.setLabel(jobsChild, 'status', { id: 1, label: 'Theirs too', order: 0 });
    for (const id of TASKS) theirs.editRow(id, { name: 'their task' });
    for (const id of orderIds) theirs.editRow(id, { name: 'their order' });
    theirs.switches.cutSubitems = 1;

    const mine = await openSource(s.db, s.actor, {
      ...{ connectionId: s.connectionId, source: monday, features: s.features },
    });
    const his = await openSource(db, actor, { connectionId, source: monday, features: s.features });
    if (!mine.ok || !his.ok) throw new Error('not open');
    // Neither can open the connection of the other.
    const crossed = { connectionId: s.connectionId, source: monday, features: s.features };
    expect(await openSource(db, actor, crossed)).toEqual(refusedAs('connection_off'));

    const readAll = async (open: typeof mine.value, object: string) => {
      const page = await askSource(open, 'fields', { object, cursor: null, params: {} });
      if (!page.ok) throw new Error(page.code);
      const fields = page.value.items;
      const rows: SourcePage[] = [];
      let state: ReadState | null = null;
      for (let slice = 0; slice < 200; slice += 1) {
        const answer: Awaited<ReturnType<typeof readSlice>> = await readSlice(
          open,
          { object, fields, params: {}, since: null, state },
          {
            clock: s.clock,
            onPage: async (one) => {
              rows.push(one);
            },
          },
        );
        if (answer.state === 'done') return textOf(rows);
        if (answer.state === 'stopped') throw new Error(answer.code);
        state = answer.read;
        s.clock.advance(answer.afterSeconds * 1_000);
      }
      throw new Error('no end');
    };
    for (const object of [JOB_CHILDREN, orders]) {
      const [a, b] = await Promise.all([readAll(mine.value, object), readAll(his.value, object)]);
      expect(/their/i.test(a)).toBe(false);
      expect(/Task \d|Order \d|Won|Lost/.test(b)).toBe(false);
      expect(/their (task|order)/.test(b)).toBe(true);
      expect(a.includes(object === orders ? 'Order 1640' : 'Task 38')).toBe(true);
    }
  }, 60_000);

  it('a whole run of the kit: one address, the closed set, the version, one call a question', async () => {
    const seen: StartedSource[] = [];
    const { close } = StartedSource.prototype;
    vi.spyOn(StartedSource.prototype, 'close').mockImplementation(function (this: StartedSource) {
      seen.push(this);
      return close.call(this);
    });
    /** What was asked in one session, and whether the answer asks for less. */
    const calls: { text: string; rows: number; tooLarge: boolean }[] = [];
    let most = 0;
    let ran = 0;
    const counted = (ctx: SourceContext): SourceContext => {
      let n = 0;
      return {
        connector: ctx.connector,
        now: ctx.now,
        async call(operation, input) {
          n += 1;
          most = Math.max(most, n);
          ran += 1;
          const outcome = await ctx.call(operation, input);
          const asked = Array.isArray(input.ids)
            ? input.ids.length
            : ((input.limit ?? 1) as number);
          const small = outcome.ok
            ? outcome.value.field_limit === true
            : outcome.code === 'too_large';
          calls.push({
            text: `${seen.length} ${operation} ${JSON.stringify(input)}`,
            ...{ rows: asked, tooLarge: small },
          });
          return outcome;
        },
      };
    };
    const { users } = monday;
    const spied: IntakeSource = {
      ...monday,
      account: (ctx) => monday.account(counted(ctx)),
      objects: (ctx, q) => monday.objects(counted(ctx), q),
      fields: (ctx, q) => monday.fields(counted(ctx), q),
      read: (ctx, q) => monday.read(counted(ctx), q),
      ...(users && { users: (ctx, q) => users.call(monday, counted(ctx), q) }),
    };
    for (const { id } of [...SOURCE_CASES, ...EXTRA_CASES]) await runCase(id, spied, mondayFake);

    expect(most).toBe(1);
    expect(ran).toBeGreaterThan(500);
    const texts = new Set<string>(Object.values(DOCUMENTS));
    let handed = 0;
    for (const { handed: all } of seen) {
      for (const { method, url, headers, body } of all) {
        handed += 1;
        const sent = JSON.parse(body) as JsonObject;
        expect([method, url]).toEqual(['POST', `https://${MONDAY_HOST}/v2`]);
        expect(headers['api-version']).toBe(MONDAY_VERSION);
        expect(Object.keys(sent)).toEqual(['query', 'variables']);
        expect(texts.has(sent.query as string)).toBe(true);
      }
    }
    expect(handed).toBeGreaterThan(500);
    const again = calls.filter(
      ({ text, tooLarge, rows }, i) => tooLarge && rows > 1 && calls[i + 1]?.text === text,
    );
    expect(again).toEqual([]);
    expect(calls.some(({ tooLarge }) => tooLarge)).toBe(true);
  }, 300_000);

  it('with a feature off nothing is asked, in the middle of a read either', async () => {
    const d = await s.part(orders, 1);
    const from = s.handed.length;
    for (const off of ['intake.monday', 'connectors.core']) {
      const features = s.features.filter((key) => key !== off);
      const input = { connectionId: s.connectionId, source: monday, features };
      expect(await openSource(s.db, s.actor, input)).toEqual(refusedAs('connection_off'));
    }
    expect(d.pages).toBe(1);
    expect(s.handed).toHaveLength(from);
  });

  /** The regular expressions of a file: those written as such, and how many are made from a text. */
  function patternsIn(file: string): { written: RegExp[]; made: number } {
    const text = readFileSync(new URL(`../../../src/${file}`, import.meta.url), 'utf8')
      .replace(/^\s*(\/\/|\/?\*).*$/gm, '')
      .replace(/\s\/\/ .*$/gm, '');
    const literal =
      /(?<=[\s(,=!:])\/(?! )((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+)\/([a-z]*)(?=[.,;)\]\s])/g;
    const written = [...text.matchAll(literal)].map(([, of = '', flags]) => new RegExp(of, flags));
    return { written, made: text.split('new RegExp(').length - 1 };
  }

  it('no regular expression takes 50 ms for 100,000 characters', () => {
    const files = ['', '-cells', '-long', '-subitems'].map((n) => `intake/sources/monday${n}.ts`);
    const all = ['connectors/types/monday.ts', 'intake/sources/cells.ts', ...files].map(patternsIn);
    const written = all.flatMap((one) => one.written);
    // Those of today; a new one is found too.
    expect(written.length).toBeGreaterThanOrEqual(12);
    // The ones made from a text are those of the connector's inputs, which it names as patterns.
    expect(all.map(({ made }) => made)).toEqual([1, 0, 0, 0, 0, 0]);
    const inputs = connector.operations.flatMap(({ input }) =>
      input.flatMap(({ pattern }) => (pattern === undefined ? [] : [new RegExp(pattern)])),
    );
    expect(inputs.length).toBeGreaterThan(5);
    const SIZE = 100_000;
    const parts = ['a', '0', '1', ' ', '\t', '-', '.', '{', '{ ', '|', '\\', '\\u', '"', ',', ';'];
    const more = [
      '1.',
      '-1',
      '2026-06-15',
      '2026-06-15T',
      '12:30:',
      'a_',
      '\n',
      'Å',
      '\u0000',
      '=',
    ];
    const texts = [...parts, ...more].flatMap((part) => {
      const long = part.repeat(Math.ceil(SIZE / part.length)).slice(0, SIZE);
      return [long, `${long.slice(1)}!`, `!${long.slice(1)}`, `2026-06-15${long.slice(10)}`];
    });
    const slow: string[] = [];
    for (const pattern of [...written, ...inputs]) {
      for (const text of texts) {
        let best = Number.POSITIVE_INFINITY;
        for (let run = 0; run < 5 && best >= 50; run += 1) {
          pattern.lastIndex = 0;
          const from = performance.now();
          if (pattern.global) text.replace(pattern, '');
          else pattern.test(text);
          best = Math.min(best, performance.now() - from);
        }
        if (best >= 50) slow.push(`${pattern} on ${JSON.stringify(text.slice(0, 20))}: ${best} ms`);
      }
    }
    expect(slow).toEqual([]);
  }, 120_000);

  it('a value under another type than its column, or a group of no id, is counted', async () => {
    const object = BOARDS.everyType;
    const id = '8200000001';
    const of = (row: JsonObject, column: string) =>
      (row.column_values as JsonObject[]).find((one) => one.id === column) as JsonObject;
    const changes: [string, (row: JsonObject) => void][] = [
      ['Customer', (row) => Object.assign(of(row, 'connect'), { type: 'connect_boards' })],
      ['Time', (row) => delete of(row, 'time_tracking').type],
      ['group', (row) => Object.assign(row, { group: {} })],
      ['group', (row) => Object.assign(row, { group: { id: 'unknown' } })],
    ];
    for (const [column, change] of changes) {
      rewrite(PAGES, (data) => change(pageIn(data).items[0] as JsonObject));
      const d = await drive(object);
      expect(endOf(d)).toBe('done');
      expect([column, d.rows.get(id)?.cells.get(column)]).toEqual([column, null]);
      expect(d.notices).toContainEqual({ code: 'cell_unreadable', object, column, count: 1 });
    }
  });

  it('two values for one cell are bad_answer: one of them would be gone', async () => {
    rewrite(PAGES, (data) => {
      const [first] = pageIn(data).items as [JsonObject];
      const [value] = first.column_values as [JsonObject];
      first.column_values = [value, { ...value, text: 'other', email: 'other@example.test' }];
    });
    const d = await drive(customers);
    expect([endOf(d), d.log]).toEqual(['bad_answer', []]);
  });

  it('10,000 good answers with one member removed or replaced: a code, or nothing lost unsaid', async () => {
    // Every answer the source reads, from the made-up vendor, and what an attacker puts into it.
    const answers: {
      object: string;
      fields: SourceField[];
      value: JsonObject;
      page: SourcePage;
    }[] = [];
    world.switches.cutSubitems = 1;
    for (const object of [customers, BOARDS.everyType, EVERY_TYPE_CHILDREN, BOARDS.projects]) {
      const fields = await s.fields(object);
      s.outcomes.length = 0;
      const { page } = await s.goodPage(await s.open(), { object, fields });
      const [outcome] = s.outcomes;
      if (outcome?.ok !== true) throw new Error('no answer');
      answers.push({ object, fields, value: outcome.value, page });
    }
    let refused = 0;
    let emptied = 0;
    let seed = 20_261_225;
    const next = (most: number): number => {
      // mulberry32: every bit of it varies.
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) % most;
    };
    const holders = (value: Json, all: (JsonObject | Json[])[] = []): (JsonObject | Json[])[] => {
      if (value === null || typeof value !== 'object') return all;
      all.push(value);
      for (const one of Object.values(value)) holders(one as Json, all);
      return all;
    };
    for (let n = 0; n < 10_000; n += 1) {
      const { object, fields, value, page } = answers[n % answers.length] as (typeof answers)[0];
      const copy = structuredClone(value);
      const all = holders(copy);
      const holder = all[next(all.length)] as JsonObject;
      const names = Object.keys(holder);
      const name = names[next(Math.max(1, names.length))];
      if (name === undefined) continue;
      const odd = ODD[next(ODD.length + 1)];
      const isList = Array.isArray(holder);
      if (odd === undefined && !isList) delete holder[name];
      else holder[name] = odd ?? null;
      const answer = await monday.read(
        askedWith(() => copy),
        { ...QUERY, object, fields },
      );
      const what = `${object} ${name} ${JSON.stringify(odd)?.slice(0, 40)}`;
      if (!answer.ok) {
        refused += 1;
        continue;
      }
      const { ids, notices = [], cursor, table } = answer.value;
      expect(
        table.rows.every((row) => row.length === fields.length),
        what,
      ).toBe(true);
      // A row less, or a place given up, is said.
      const less = ids.length < page.ids.length && cursor === null;
      if (less) expect(notices.length, what).toBeGreaterThan(0);
      // So is a cell that is empty now, unless it was emptied as the vendor empties one.
      if (odd === null || odd === '' || (Array.isArray(odd) && odd.length === 0)) continue;
      const before = new Map(page.ids.map((id, i) => [id, page.table.rows[i]]));
      const lost = ids.some((id, i) =>
        before.get(id)?.some((cell, c) => cell !== null && table.rows[i]?.[c] === null),
      );
      if (lost) expect(notices, what).not.toEqual(page.notices ?? []);
      emptied += lost ? 1 : 0;
    }
    expect(refused).toBeGreaterThan(1_000);
    expect(emptied).toBeGreaterThan(500);
    expect(logged).toEqual([]);
  }, 120_000);
});
