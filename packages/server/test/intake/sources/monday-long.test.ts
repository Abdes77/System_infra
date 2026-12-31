// The source `monday` where no case of the kit looks: rows that move under a read, and boards too long
// for one cursor. The rule for rows that move is held against 2,000 made-up histories over the pure
// functions of monday-long.ts and a small list; the rest runs through the real runner against the
// made-up monday.com of fakes/monday.ts, asked in this process (`near`): a case asks for more than
// a hundred pages, each with its call record. A case reads one long board once.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import * as fc from 'fast-check';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getIntakeSource, SOURCE_LIMITS } from '../../../src/intake/sources/index.ts';
import { cursorOf, type Place, placeIn } from '../../../src/intake/sources/monday.ts';
import {
  type Answer,
  type Course,
  newCourse,
  type Seen,
  type Step,
  stepAfter,
  stepAfterDeath,
} from '../../../src/intake/sources/monday-long.ts';
import { type Asked, BOARDS, type MondayWorld, mondayFake, ORDER_COUNT } from './fakes/monday.ts';
import {
  type Drive,
  type DriveOptions,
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
  s = await startSource(monday, mondayFake, { near: true });
  world = s.world as MondayWorld;
  world.clock.follow(() => s.clock.now());
});
afterEach(() => s.close());

// ---------- small ways to ask ----------

const MINUTE = 60_000;
const { orders } = BOARDS;
const PAGES: readonly Asked['document'][] = ['page', 'page_levels', 'page_group'];

/** A read that starts with this size: the first page of each cursor has a fifth of it. */
const startAt = (size: number): DriveOptions['state'] => ({
  ...{ cursor: null, done: false, mark: null, notBefore: null, size },
  ...{ rows: 0, bytes: 0, cutCells: 0, emptyPages: 0, refusals: null },
});

const asked = (): Asked[] => world.asked.filter(({ document }) => PAGES.includes(document));
const groupOf = ({ variables }: Asked): string => (variables.group as string | undefined) ?? '';
/** How often a first page was asked for, by group; '' is the board as a whole. */
function starts(): Record<string, number> {
  const all: Record<string, number> = {};
  for (const one of asked().filter(({ variables }) => variables.cursor === undefined)) {
    all[groupOf(one)] = (all[groupOf(one)] ?? 0) + 1;
  }
  return all;
}

const endOf = (d: Drive) => (d.end.state === 'stopped' ? d.end.code : d.end.state);
const drive = (object: string, size: number, more: DriveOptions = {}): Promise<Drive> =>
  s.drive(object, { state: startAt(size), maxPages: 2_000, ...more });

/** Runs `act` once, right after the `n`-th page of a group ('': of the whole board). */
function afterPageOf(group: string, n: number, act: () => void): DriveOptions {
  let done = false;
  return {
    afterPage: () => {
      const last = asked().at(-1);
      if (done || last === undefined || groupOf(last) !== group) return;
      if (asked().filter((one) => groupOf(one) === group).length !== n) return;
      done = true;
      act();
    },
  };
}

/** A classic board with so many old rows in each group, the groups in this order. */
function boardOf(groups: Record<string, number>): { id: string; rows: Record<string, string[]> } {
  const id = world.addBoard({
    groups: Object.keys(groups).map((one) => ({ id: one, title: one })),
  });
  const rows = Object.fromEntries(
    Object.entries(groups).map(([group, count]) => [
      group,
      count === 0 ? [] : world.addRows(id, count, { group, old: true }),
    ]),
  );
  return { id, rows };
}
/** A multi-level board: so many top rows, with so many rows below each. */
function levelBoard(tops: number, below: number): { id: string; tops: string[] } {
  const id = world.addBoard({ hierarchy: 'multi_level' });
  const ids = world.addRows(id, tops, { old: true });
  if (below > 0) for (const parent of ids) world.addRows(id, below, { parent, old: true });
  return { id, tops: ids };
}
const all = ({ rows }: { rows: Record<string, string[]> }): string[] => Object.values(rows).flat();
const idsOf = (d: Drive): string[] => [...d.rows.keys()].sort();
const notice = (code: string, object: string, count: number) => ({ code, object, count });

// ---------- the made-up histories ----------

const START = Date.parse('2026-12-24T08:00:00Z');
const GROUPS = ['a', 'b', 'c', 'd'];
const PAGE = 5;
const isoOf = (ms: number): string => new Date(ms).toISOString();

interface Row {
  id: string;
  group: string;
  created: number;
  updated: number;
  /** A deleted row keeps its place, for a cursor that stands for it. */
  gone: boolean;
}
interface Change {
  kind: 'create' | 'delete' | 'edit' | 'move' | 'regroup';
  row: number;
  to: number;
  group: string;
}
interface History {
  /** The groups of the rows that are there at the start. */
  rows: string[];
  byGroups: boolean;
  /** The cursor stands for the row it stopped at, not for a place in the list. */
  follows: boolean;
  /** What happens after each page. */
  between: Change[][];
  /** Pages after which the cursor of a long board dies. */
  dies: number[];
}

const group = fc.constantFrom(...GROUPS);
const change: fc.Arbitrary<Change> = fc.record({
  kind: fc.constantFrom('create', 'delete', 'edit', 'move', 'regroup'),
  row: fc.nat(99),
  to: fc.nat(99),
  group,
});
const history: fc.Arbitrary<History> = fc.record({
  rows: fc.array(group, { minLength: 0, maxLength: 45, size: 'max' }),
  byGroups: fc.boolean(),
  follows: fc.boolean(),
  between: fc.array(fc.array(change, { maxLength: 4 }), { maxLength: 14, size: 'max' }),
  dies: fc.array(fc.nat(12), { maxLength: 2 }),
});

/** What a test takes out of the rule: both conditions of "counted" by hand. */
interface Without {
  times?: boolean;
  before?: boolean;
}

/** Reads a small list whose rows move, and compares what came with what was there all the time. */
function readHistory(
  { rows: first, byGroups, follows, between, dies }: History,
  out: Without = {},
) {
  let made = 0;
  const rowOf = (of: string, at: number): Row => {
    made += 1;
    return { id: String(made), group: of, created: at, updated: at, gone: false };
  };
  const list = first.map((of) => rowOf(of, START - 60 * MINUTE));
  const old = [...list];
  const given = new Set<string>();
  const most = { long: byGroups ? 4 : 1_000, calls: 1_000, rows: 1_000 };
  let now = START;
  let course: Course = newCourse(list.length, new Date(START));
  let cursor: { place: number; after: string } | null = null;
  let changed = false;

  const live = (of: string | null) => (row: Row) => !row.gone && (of === null || row.group === of);
  function page(): { rows: Row[]; more: boolean } {
    const from = cursor === null || follows ? 0 : cursor.place;
    const start =
      cursor !== null && follows ? list.findIndex(({ id }) => id === cursor?.after) + 1 : 0;
    const rest = list.slice(start).filter(live(course.group)).slice(from);
    return { rows: rest.slice(0, PAGE), more: rest.length > PAGE };
  }
  function apply({ kind, row, to, group: into }: Change): void {
    if (kind === 'create') {
      list.splice(to % (list.length + 1), 0, rowOf(into, now));
      changed = true;
      return;
    }
    // The very row a cursor stands for is moved only by hand, further down.
    const held = follows ? cursor?.after : undefined;
    const some = list.filter(
      (one) => !one.gone && (one.id !== held || kind === 'edit' || kind === 'delete'),
    );
    const one = some[row % Math.max(1, some.length)];
    if (one === undefined) return;
    changed = true;
    if (kind === 'delete') {
      one.gone = true;
      return;
    }
    one.updated = now;
    if (kind === 'edit') return;
    if (kind === 'regroup') one.group = into;
    list.splice(list.indexOf(one), 1);
    list.splice(to % (list.length + 1), 0, one);
  }

  for (let n = 0; n < 500; n += 1) {
    const { rows, more } = page();
    const seen = rows.map(({ id, created, updated }): Seen => {
      const times = out.times ? { created: 0, updated: 0 } : { created, updated };
      return { id, created: isoOf(times.created), updated: isoOf(times.updated), top: true };
    });
    const answer: Answer = {
      ...{ rows: seen, more, first: cursor === null, groups: [...GROUPS].reverse() },
      ...{ levels: false, limit: PAGE },
    };
    const step: Step = stepAfter(out.before ? { ...course, before: [] } : course, answer, most);
    if (step.to === 'refused') throw new Error('refused');
    if (step.to !== 'start' || step.rowsKept) for (const { id } of rows) given.add(id);
    if (step.to === 'end') {
      const missing = old.filter(({ id, gone }) => !gone && !given.has(id)).length;
      return { ...step, missing, changed, grouped: course.group !== null };
    }
    const place: number = (cursor?.place ?? 0) + rows.length;
    cursor = step.to === 'next' ? { place, after: rows.at(-1)?.id ?? '' } : null;
    course = step.course;
    now += MINUTE;
    for (const one of between[n] ?? []) apply(one);
    if (dies.includes(n) && cursor !== null && course.died === 0) {
      const anew = stepAfterDeath(course, PAGE);
      if (anew?.to === 'start') {
        cursor = null;
        course = anew.course;
      }
    }
  }
  throw new Error('the read does not end');
}
/** Every row that was there all the time came, or the notice counts at least the missing ones. */
const holds = (of: ReturnType<typeof readHistory>): boolean =>
  of.notCompared > 0 || of.moved >= of.missing;

describe('rows that move', () => {
  const seed = Date.now() % 2_147_483_647;

  it('are handed on or counted, in 2,000 made-up histories', async () => {
    process.stdout.write(`rows that move: seed ${seed}\n`);
    const seen = { grouped: 0, missing: 0, still: 0 };
    await fc.assert(
      fc.property(history, (one) => {
        const read = readHistory(one);
        if (read.grouped) seen.grouped += 1;
        if (read.missing > 0) seen.missing += 1;
        expect(holds(read)).toBe(true);
        // On a classic board the number of the vendor's is never passed.
        expect(read.notCompared).toBe(0);
        if (read.changed) return;
        seen.still += 1;
        expect([read.moved, read.missing]).toEqual([0, 0]);
      }),
      { seed, numRuns: 2_000 },
    );
    // The histories are of every kind, or they would prove nothing.
    expect(seen.grouped).toBeGreaterThan(200);
    expect(seen.missing).toBeGreaterThan(200);
    expect(seen.still).toBeGreaterThan(20);
  });

  it.each<[string, Without]>([
    ['the times of a row', { times: true }],
    ['the ids of the page before', { before: true }],
  ])('would be lost without a word if %s were not looked at', async (_name, out) => {
    const search = async () =>
      fc.assert(
        fc.property(history, (one) => holds(readHistory(one, out))),
        { seed, numRuns: 2_000, endOnFailure: true },
      );
    await expect(search()).rejects.toThrow(/Property failed/);
  });

  it('by one place shift all others, and the lost one is counted', async () => {
    const last = mondayFake.objects.find(({ key }) => key === orders)?.rows.at(-1)?.id ?? '';
    const d = await drive(
      orders,
      500,
      afterPageOf('', 1, () => world.moveRow(last, { to: 0 })),
    );
    expect(endOf(d)).toBe('done');
    // As many rows as before: the last of page 1 came again on page 2.
    expect(d.log).toHaveLength(ORDER_COUNT);
    expect(d.rows.has(last)).toBe(false);
    expect(d.notices).toEqual([notice('rows_moved', orders, 1)]);
  });

  it('into a group already read, while one is added to a later group', async () => {
    const board = boardOf({ c: 300, a: 300, b: 300, d: 300 });
    const [lost = ''] = board.rows.d ?? [];
    let added: string[] = [];
    const d = await drive(
      board.id,
      10,
      afterPageOf('b', 1, () => {
        world.moveRow(lost, { group: 'a' });
        added = world.addRows(board.id, 1, { group: 'c' });
      }),
    );
    expect(endOf(d)).toBe('done');
    // The sums agree, and a row is missing.
    expect(d.rows.size).toBe(1_200);
    expect(idsOf(d)).toEqual([...all(board).filter((id) => id !== lost), ...added].sort());
    expect(d.notices).toEqual([notice('rows_moved', board.id, 1)]);
  });

  it('are not suspected when nothing changed, whole or by groups', async () => {
    expect((await drive(orders, 500)).notices).toEqual([]);
    const from = asked().length;
    const d = await drive(orders, 10);
    expect(
      new Set(
        asked()
          .slice(from + 1)
          .map(groupOf),
      ),
    ).toEqual(new Set(['done', 'topics']));
    expect(d.notices).toEqual([]);
    expect(d.rows.size).toBe(ORDER_COUNT);
    expect(d.log).toHaveLength(ORDER_COUNT);
  });

  it('come twice when a cursor stands for the very row that is moved', async () => {
    world.switches.cursorsFollowRows = true;
    const held = mondayFake.objects.find(({ key }) => key === orders)?.rows[599]?.id ?? '';
    const d = await drive(
      orders,
      500,
      afterPageOf('', 2, () => world.moveRow(held, { to: 0 })),
    );
    expect(endOf(d)).toBe('done');
    expect(d.rows.size).toBe(ORDER_COUNT);
    // The read went on after the new place of row 600, so 599 rows came again. The 400 of them that
    // had stood on the page before are known; the 100 and the 99 others count twice.
    expect(d.log).toHaveLength(ORDER_COUNT + 599);
    expect(d.notices).toEqual([notice('rows_not_compared', orders, ORDER_COUNT + 199)]);
  });

  it('cannot be compared where the vendor gives no number', async () => {
    const board = boardOf({ a: 30 });
    world.changeBoard(board.id, { count: null });
    const d = await drive(board.id, 25);
    expect(d.pages).toBe(2);
    expect(d.notices).toEqual([notice('rows_not_compared', board.id, 30)]);
    // Nor where one answer gives all there is: it may have been cut (TIMPVDS04).
    expect((await drive(board.id, 500)).notices).toEqual([
      notice('rows_not_compared', board.id, 30),
    ]);
  });

  it('nor where a classic board has more rows than its number', async () => {
    const board = boardOf({ a: 30 });
    world.changeBoard(board.id, { count: 29 });
    expect((await drive(board.id, 25)).notices).toEqual([
      notice('rows_not_compared', board.id, 30),
    ]);
    expect((await drive(board.id, 500)).notices).toEqual([]);
    // A larger number is a loss nobody can rule out.
    world.changeBoard(board.id, { count: 32 });
    expect((await drive(board.id, 25)).notices).toEqual([notice('rows_moved', board.id, 2)]);
  });

  it.each([
    [true, 0],
    [false, 40],
  ])('on a multi-level board whose number counts every level: %s', async (every, below) => {
    world.switches.countsEveryLevel = every;
    const { id, tops } = levelBoard(20, 2);
    const compared = below > 0 ? [notice('rows_not_compared', id, below)] : [];
    const still = await drive(id, 25);
    expect(still.pages).toBe(4);
    expect(still.rows.size).toBe(60);
    expect(still.notices).toEqual(compared);
    // Its last top row goes to the front with the two below it.
    const last = tops.at(-1) ?? '';
    const d = await drive(id, 25, {
      afterPage: ({ pages }) => {
        if (pages === 1) world.moveRow(last, { to: 0 });
      },
    });
    expect(d.rows.has(last)).toBe(false);
    expect(d.notices).toContainEqual(notice('rows_moved', id, every ? 3 : 1));
    // The two lower ones that are lost show only as less that was not compared.
    expect(d.notices.find(({ code }) => code === 'rows_not_compared')?.count).toBe(
      every ? undefined : 38,
    );
  });

  // A page of rows as the pure functions see them; the time of the read is START.
  const course = (expected: number | null, more: Partial<Course> = {}): Course => ({
    ...newCourse(expected, new Date(START)),
    ...more,
  });
  const row = (id: string, more: Partial<Seen> = {}): Seen => ({
    ...{ id, created: isoOf(START - 60 * MINUTE), updated: isoOf(START - 60 * MINUTE), top: true },
    ...more,
  });
  const last = (rows: Seen[], levels = false): Answer => ({
    ...{ rows, more: false, first: false, groups: [], levels, limit: 500 },
  });

  it.each<[string, Partial<Seen>, number]>([
    ['older than the read less a minute', { updated: isoOf(START - MINUTE) }, 0],
    ['changed in that minute', { updated: isoOf(START - MINUTE + 1) }, 1],
    ['made in that minute', { created: isoOf(START - MINUTE + 1) }, 1],
    ['without a time it was made', { created: null }, 1],
    ['without a time it was changed', { updated: null }, 1],
  ])('a row %s', (_name, more, moved) => {
    expect(stepAfter(course(1), last([row('1', more)]))).toEqual({
      to: 'end',
      moved,
      notCompared: 0,
    });
  });

  it('a row of the page before does not stand for a lost one, over an empty page too', () => {
    const answer = { ...last([row('1'), row('2')]), more: true };
    const one = stepAfter(course(3), { ...answer, first: true });
    if (one.to !== 'next') throw new Error(one.to);
    const none = stepAfter(one.course, { ...answer, rows: [] });
    if (none.to !== 'next') throw new Error(none.to);
    const end = stepAfter(none.course, last([row('2')]));
    expect(end).toEqual({ to: 'end', moved: 1, notCompared: 0 });
  });

  it('edits of top rows do not make their number one of all levels', () => {
    const later = { updated: isoOf(START) };
    const rows = [row('1'), row('2', later), row('3', later)];
    const below = ['4', '5'].map((id) => row(id, { top: false }));
    // Three top rows are named, five came, three of them unchanged.
    expect(stepAfter(course(3), last([...rows, ...below], true))).toEqual({
      ...{ to: 'end', moved: 2, notCompared: 2 },
    });
  });

  it('more top rows than the number are compared with nothing, and so are none of an unknown one', () => {
    const three = [row('1'), row('2'), row('3', { top: false })];
    expect(stepAfter(course(1), last(three, true))).toEqual({
      to: 'end',
      moved: 0,
      notCompared: 3,
    });
    expect(stepAfter(course(null), last([]))).toEqual({ to: 'end', moved: 0, notCompared: 1 });
  });
});

describe('long boards', () => {
  const FOUR = { d: 300, b: 300, a: 300, c: 300 };

  // The whole board once, then each group: 2 rows and 30 pages of up to 10.
  const CALLS = 1 + 4 * 31;

  it('are read by groups, one after the other', async () => {
    const board = boardOf(FOUR);
    const once = await drive(board.id, 10);
    expect(asked()).toHaveLength(CALLS);
    expect(asked().map(groupOf)).toEqual([
      '',
      ...['a', 'b', 'c', 'd'].flatMap((one) => Array<string>(31).fill(one)),
    ]);
    expect(once.raw[0]?.ids).toEqual([]);
    expect(idsOf(once)).toEqual(all(board).sort());
    expect(once.notices).toEqual([]);
    expect(starts()).toEqual({ '': 1, a: 1, b: 1, c: 1, d: 1 });
  });

  it.each([1, 2])('go on after an hour once page %i of the third group is read', async (page) => {
    const board = boardOf(FOUR);
    const d = await drive(board.id, 10, {
      ...(() => {
        let done = false;
        const hour = () => {
          const third = asked().filter((one) => groupOf(one) === 'c');
          if (done || third.length !== page) return;
          done = true;
          s.clock.advance(61 * MINUTE);
        };
        return { afterPage: hour };
      })(),
    });
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual(all(board).sort());
    expect(d.notices).toEqual([]);
    // Only the pages of the third group that were read before come again.
    expect(asked()).toHaveLength(CALLS + page);
    expect(asked().length).toBeLessThan(2 * CALLS);
    expect(starts()).toEqual({ '': 1, a: 1, b: 1, c: 2, d: 1 });
  });

  it('ask the vendor for nothing while the cursor is known to be dead', async () => {
    const board = boardOf(FOUR);
    const d = await drive(
      board.id,
      10,
      afterPageOf('c', 2, () => s.clock.advance(61 * MINUTE)),
    );
    expect(endOf(d)).toBe('done');
    expect(s.outcomes.filter(({ ok }) => !ok)).toEqual([]);
  });

  it('pass over a group that was removed just before it is asked for', async () => {
    const board = boardOf(FOUR);
    const d = await drive(
      board.id,
      10,
      afterPageOf('b', 31, () => world.removeGroup(board.id, 'c')),
    );
    expect(endOf(d)).toBe('done');
    expect(asked().filter((one) => groupOf(one) === 'c')).toHaveLength(1);
    const left = all(board).filter((id) => !board.rows.c?.includes(id));
    expect(idsOf(d)).toEqual(left.sort());
    expect(d.notices).toEqual([notice('rows_moved', board.id, 300)]);
  });

  it.each(['c', 'd'])('and one removed while it is read, group %s', async (gone) => {
    const board = boardOf(FOUR);
    const d = await drive(
      board.id,
      10,
      afterPageOf(gone, 5, () => world.removeGroup(board.id, gone)),
    );
    expect(endOf(d)).toBe('done');
    // 42 of its rows had come.
    expect(d.rows.size).toBe(942);
    expect(d.notices).toEqual([notice('rows_moved', board.id, 258)]);
  });

  it('read a group that is added behind the present one', async () => {
    const board = boardOf(FOUR);
    let added: string[] = [];
    const d = await drive(
      board.id,
      10,
      afterPageOf('b', 1, () => {
        world.setGroup(board.id, 'bb', 'New');
        added = world.addRows(board.id, 5, { group: 'bb' });
      }),
    );
    expect(endOf(d)).toBe('done');
    expect(idsOf(d)).toEqual([...all(board), ...added].sort());
    // The saved options of the field do not know the group; no row is missed.
    expect(new Set(d.notices.map(({ code }) => code))).toEqual(new Set(['option_unknown']));
  });

  type Rewrite = NonNullable<MondayWorld['switches']['rewrite']>;
  const groupPage =
    (change: (one: JsonObject) => JsonObject): Rewrite =>
    (body, { document }) => {
      if (document !== 'page_group') return body;
      const data = body.data as JsonObject;
      const boards = (data.boards as JsonObject[]).map((board) => ({
        ...board,
        one: (board.one as JsonObject[]).map(change),
      }));
      return { ...body, data: { ...data, boards } };
    };

  it.each<[string, (one: JsonObject) => JsonObject]>([
    ['another group with rows', (one) => ({ ...one, id: 'b' })],
    ['another group without', () => ({ id: 'b', items_page: { cursor: null, items: [] } })],
    ['a group in capitals', () => ({ id: 'A', items_page: { cursor: null, items: [] } })],
  ])('refuse an answer for %s', async (_name, change) => {
    const board = boardOf(FOUR);
    world.switches.rewrite = groupPage(change);
    const d = await drive(board.id, 10);
    expect([endOf(d), d.pages, d.rows.size]).toEqual(['bad_answer', 1, 0]);
  });

  it('refuse an answer that names no group, or one nobody asked for', async () => {
    const board = boardOf(FOUR);
    const fields = await s.fields(board.id);
    const ask = async (cursor: string | null, change: (value: JsonObject) => JsonObject) => {
      const call = async () => {
        const last = s.outcomes.at(-1);
        if (last?.ok !== true) throw new Error('no answer');
        return { ok: true as const, value: change(last.value) };
      };
      const ctx = { connector: 'monday', now: s.clock.now(), call };
      const query = { object: board.id, fields, params: {}, size: 10, since: null, cursor };
      return monday.read(ctx, query);
    };
    const bad = { ok: false, code: 'bad_answer' };
    const open = await s.open();
    const { page } = await s.goodPage(open, { object: board.id, fields, size: 10 });
    expect(await ask(null, (value) => ({ ...value, group: 'a' }))).toEqual(bad);
    expect(await ask(null, ({ board: one }) => ({ board: one as Json, group_gone: true }))).toEqual(
      bad,
    );
    const { cursor } = page;
    await s.goodPage(open, { object: board.id, fields, size: 10, cursor });
    expect(await ask(cursor, (value) => value)).toMatchObject({ ok: true });
    expect(await ask(cursor, ({ group: _, ...value }) => value)).toEqual(bad);
    expect(await ask(cursor, (value) => ({ ...value, rows: [], next: null, group: '' }))).toEqual(
      bad,
    );
  });

  it.each([
    // [points a row, budget, size, rows of each group, the count the board gives]
    [4_000, 1_000_000, 500, 350, 30_000],
    // Many small pages fit where the larger first page of the next group does not.
    [1_000, 11_500, 50, 15, 200],
  ])('%i points a row, budget %i, size %i: no 429', async (rowCost, budget, size, rows, count) => {
    const board = boardOf({ a: rows, b: rows, c: rows });
    world.changeBoard(board.id, { count });
    Object.assign(world.switches, { rowCost, budget });
    const statuses = new Set<number>();
    s.fault = async (_req, real) => {
      const reply = await real();
      if (!('hang' in reply)) statuses.add(reply.status ?? 200);
      return reply;
    };
    const d = await drive(board.id, size);
    expect(endOf(d)).toBe('done');
    expect(statuses).toEqual(new Set([200]));
    expect(d.refusals).toEqual([]);
    expect(starts()).toEqual({ '': 1, a: 1, b: 1, c: 1 });
    expect(idsOf(d)).toEqual(all(board).sort());
  });

  it('are not made of pages without rows', async () => {
    const fields = await s.fields(orders);
    let n = 0;
    let body = '';
    s.fault = async (_req, real) => {
      if (body === '') {
        const reply = await real();
        if ('hang' in reply || typeof reply.body !== 'string') return reply;
        body = reply.body;
      }
      n += 1;
      const answer = JSON.parse(body) as { data: { boards: JsonObject[] } };
      for (const one of answer.data.boards) one.items_page = { cursor: `n${n}`, items: [] };
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(answer),
      };
    };
    const d = await drive(orders, 500, {
      fields,
      afterPage: ({ pages }) => {
        if (pages === 150) s.clock.advance(61 * MINUTE);
      },
    });
    expect([endOf(d), d.pages, d.askedAfterEnd]).toEqual(['cursor_expired', 150, 0]);
  });

  it.each([
    [10_100, 'page'],
    // 100 rows and 99 pages of 500 are 100 calls.
    [49_600, 'page'],
    [49_601, 'page_group'],
  ])('%i rows go on with %s', async (count, document) => {
    world.changeBoard(orders, { count });
    await drive(orders, 500);
    expect(asked()[1]?.document).toBe(document);
  });

  // ----- the pure functions

  const course = (more: Partial<Course> = {}): Course => ({
    ...newCourse(100_000, new Date(START)),
    ...more,
  });
  const tally = (rows: number) => ({ rows, older: rows, counted: rows, top: rows, below: 0 });
  const seen = (count: number, from = 1): Seen[] =>
    Array.from({ length: count }, (_, i) => ({
      ...{ id: String(from + i), created: isoOf(0), updated: isoOf(0), top: true },
    }));
  const answer = (more: Partial<Answer>): Answer => ({
    ...{ rows: [], more: true, first: false, groups: ['a'], levels: false, limit: 500 },
    ...more,
  });

  it('are judged by what the pages after the first really gave', () => {
    // 100 rows, then 500 a page: 49,500 more rows are 99 more calls.
    const first = stepAfter(course({ expected: 49_600 }), answer({ rows: seen(100), first: true }));
    if (first.to !== 'next') throw new Error(first.to);
    expect(first.course.long).toBe(false);
    // The second page gives 400 of the 500: 49,100 rows are 123 calls and no longer 99.
    const second = stepAfter(first.course, answer({ rows: seen(400, 101) }));
    if (second.to !== 'next') throw new Error(second.to);
    expect(second.course).toMatchObject({ long: true, calls: 2, first: 100 });
    // Found long only later it goes on, and stays long.
    const third = stepAfter({ ...second.course, expected: 1 }, answer({ rows: seen(500, 501) }));
    expect(third).toMatchObject({ to: 'next', course: { long: true, calls: 3 } });
  });

  it('are long by the calls made alone, and a page without rows is none', () => {
    const at = course({ expected: null, calls: 99, first: 100, now: tally(9_900) });
    const one = stepAfter(at, answer({ rows: seen(100) }));
    expect(one).toMatchObject({ to: 'next', course: { long: false, calls: 100 } });
    if (one.to !== 'next') throw new Error(one.to);
    const none = stepAfter(one.course, answer({}));
    expect(none).toMatchObject({ to: 'next', course: { long: false, calls: 100 } });
    const more = stepAfter(one.course, answer({ rows: seen(100, 101) }));
    expect(more).toMatchObject({ to: 'next', course: { long: true, calls: 101 } });
  });

  it.each<[string, Partial<Answer>, number | null, string | null]>([
    ['the smallest group first, as text', { groups: ['b', '9', '10'] }, 100_000, '10'],
    ['fewer groups than calls', { groups: seen(200).map(({ id }) => id) }, 100_000, '1'],
    ['as many groups as calls', { groups: seen(201).map(({ id }) => id) }, 100_000, null],
    ['no groups', { groups: [] }, 100_000, null],
    ['not long', {}, 1_000, null],
    ['no number', {}, null, null],
  ])('by groups or not: %s', (_name, more, expected, group) => {
    const rows = seen(100);
    const step = stepAfter(course({ expected }), answer({ rows, first: true, ...more }));
    if (group === null) expect(step.to).toBe('next');
    else
      expect(step).toMatchObject({ to: 'start', rowsKept: false, course: { group, long: true } });
  });

  it('go by groups when they begin anew, though the number still names few calls', () => {
    const at = course({ expected: 40, long: true, died: 1 });
    const page = { rows: seen(5), first: true, limit: 5 };
    // 8 calls by the number, and 100 were made.
    const groups = seen(100).map(({ id }) => id);
    const step = stepAfter(at, answer({ ...page, groups }));
    expect(step).toMatchObject({ to: 'start', rowsKept: false, course: { group: '1', died: 0 } });
    const more = seen(101).map(({ id }) => id);
    expect(stepAfter(at, answer({ ...page, groups: more })).to).toBe('next');
  });

  it('go to the next group as text, never to one before it, and end after the last', () => {
    const at = course({ long: true, group: 'b', died: 1, now: tally(5), done: tally(7) });
    const next = stepAfter(at, answer({ more: false, groups: ['z', 'a', 'c', 'b', 'bb'] }));
    expect(next).toMatchObject({ to: 'start', rowsKept: true });
    if (next.to !== 'start') throw new Error(next.to);
    expect(next.course).toMatchObject({ group: 'bb', died: 0, calls: 0, now: tally(0) });
    expect(next.course.done).toEqual(tally(12));
    // The present one is gone, and all behind it.
    const end = stepAfter({ ...at, expected: 13 }, answer({ more: false, groups: ['a'] }));
    expect(end).toEqual({ to: 'end', moved: 1, notCompared: 0 });
  });
});

/** Two ways a cursor dies: our own clock says so, or the vendor does. */
const DEATHS = [
  ['our clock', () => s.clock.advance(61 * MINUTE)],
  ['the vendor', () => world.expireCursors()],
] as const;

describe('begins anew', () => {
  it.each(DEATHS)('a multi-level board of an unknown length, once, by %s', async (_name, die) => {
    world.switches.countsEveryLevel = false;
    const { id } = levelBoard(40, 13);
    // 40 rows are named and 560 come: only the calls made show that the board is long.
    const once = await drive(id, 5, afterPageOf('', 103, die));
    expect(endOf(once)).toBe('done');
    expect(once.rows.size).toBe(560);
    expect(once.notices).toEqual([notice('rows_not_compared', id, 520)]);
    expect(starts()).toEqual({ '': 2 });
  });

  it.each(DEATHS)('such a board only once: dead again it is refused, by %s', async (_name, die) => {
    world.switches.countsEveryLevel = false;
    const { id } = levelBoard(40, 13);
    const d = await drive(id, 5, {
      afterPage: () => {
        const calls = asked().length;
        if (calls >= 103 && calls % 20 === 3) die();
      },
    });
    expect([endOf(d), d.askedAfterEnd]).toEqual(['too_large', 0]);
    expect(d.notices).toEqual([notice('board_too_long', id, expect.any(Number) as never)]);
    expect(starts()).toEqual({ '': 2 });
  });

  const HALVED = { a: 60, c: 60, b: 80 };
  const halved = (more: () => void): DriveOptions => ({
    afterPage: ({ pages }) => {
      // 100 to 50, 25, 12, 6 and 3 rows a page.
      const on = ['page' as const];
      if (pages === 1) world.fail({ code: 'REQUEST_MAX_COMPLEXITY_EXCEEDED', on, times: 6 });
      more();
    },
  });

  it.each(DEATHS)(
    'a board whose size is halved after page 1, by groups, by %s',
    async (_name, die) => {
      const board = boardOf(HALVED);
      let done = false;
      const d = await drive(
        board.id,
        100,
        halved(() => {
          if (done || asked().length !== 20) return;
          done = true;
          die();
        }),
      );
      expect(endOf(d)).toBe('done');
      expect(idsOf(d)).toEqual(all(board).sort());
      expect(d.notices).toEqual([]);
      expect(starts()).toEqual({ '': 2, a: 1, b: 1, c: 1 });
    },
  );

  it.each(DEATHS)(
    'a group of it once: dead again and again the board is refused, by %s',
    async (_name, die) => {
      const board = boardOf(HALVED);
      const again = await drive(
        board.id,
        100,
        halved(() => {
          const calls = asked().length;
          if (calls >= 20 && calls % 10 === 0) die();
        }),
      );
      expect([endOf(again), again.askedAfterEnd]).toEqual(['too_large', 0]);
      expect(starts()).toEqual({ '': 2, a: 2 });
      expect(again.notices.map(({ code }) => code)).toEqual(['board_too_long']);
    },
  );

  it.each(DEATHS)('never a board that is not long, by %s', async (_name, die) => {
    const d = await drive(orders, 500, { afterPage: die });
    expect([endOf(d), d.pages]).toEqual(['cursor_expired', 1]);
    expect(starts()).toEqual({ '': 1 });
  });

  it('with one call a page, and the ids and the count of its group emptied', async () => {
    const board = boardOf({ a: 300, b: 300, c: 300, d: 300 });
    const d = await drive(
      board.id,
      10,
      afterPageOf('b', 3, () => world.expireCursors()),
    );
    expect(d.pages).toBe(asked().length);
    expect(d.notices).toEqual([]);
    const course = {
      ...newCourse(100, new Date(START)),
      long: true,
      group: 'b',
      calls: 3,
      first: 2,
    };
    const now = { rows: 9, older: 9, counted: 9, top: 9, below: 0 };
    const none = { rows: 0, older: 0, counted: 0, top: 0, below: 0 };
    const step = stepAfterDeath({ ...course, now, done: now, before: ['1'] }, 10);
    const emptied = { ...course, calls: 0, first: 0, now: none, done: now, before: [], died: 1 };
    expect(step).toEqual({ to: 'start', rowsKept: false, course: emptied });
    expect(stepAfterDeath({ ...course, long: false, group: null }, 10)).toBeNull();
  });
});

describe('refused beforehand', () => {
  /** One answer, the notice, and not a request after it. */
  async function refused(object: string, size: number, calls: number): Promise<void> {
    const from = asked().length;
    const d = await drive(object, size);
    expect([endOf(d), d.pages, d.rows.size, d.askedAfterEnd]).toEqual(['too_large', 1, 0, 0]);
    expect(d.notices).toEqual([notice('board_too_long', object, calls)]);
    expect(asked()).toHaveLength(from + 1);
  }

  it('250,001 rows, with groups, without and on a multi-level board', async () => {
    const board = boardOf({ a: 300, b: 300 });
    const bare = world.addBoard({ groups: [] });
    world.addRows(bare, 300, { group: 'x', old: true });
    const levels = levelBoard(300, 0).id;
    for (const id of [board.id, bare, levels]) {
      world.changeBoard(id, { count: 250_001 });
      await refused(id, 500, 501);
      world.changeBoard(id, { count: 250_000 });
      const from = asked().length;
      expect(endOf(await drive(id, 500))).toBe('done');
      expect(asked()[from + 1]?.document).toBe(
        id === board.id ? 'page_group' : id === bare ? 'page' : 'page_levels',
      );
    }
  });

  it('over 1,500 calls where it cannot be read by groups', async () => {
    const { id } = levelBoard(300, 0);
    // 20 rows, then 100 a page.
    world.changeBoard(id, { count: 20 + 1_499 * 100 });
    expect(endOf(await drive(id, 100))).toBe('done');
    world.changeBoard(id, { count: 21 + 1_499 * 100 });
    await refused(id, 100, 1_501);
    const board = boardOf({ a: 300 });
    world.changeBoard(board.id, { count: 21 + 1_499 * 100 });
    expect(endOf(await drive(board.id, 100))).toBe('done');
  });

  it.each(DEATHS)('a group whose cursor dies twice, by %s', async (_name, die) => {
    const board = boardOf({ a: 300, b: 300, c: 300, d: 300 });
    let deaths = 0;
    const d = await drive(board.id, 10, {
      afterPage: () => {
        const last = asked().at(-1);
        if (last === undefined || groupOf(last) !== 'b' || deaths === 2) return;
        const pages = asked().filter((one) => groupOf(one) === 'b').length;
        if (pages !== 5 && pages !== 15) return;
        deaths += 1;
        die();
      },
    });
    expect(deaths).toBe(2);
    expect([endOf(d), d.askedAfterEnd]).toEqual(['too_large', 0]);
    expect(starts()).toEqual({ '': 1, a: 1, b: 2 });
    // 10 calls gave 92 rows of the group. The 300 of the group before are not left either: 808 rows
    // of the 1,200 are 81 more calls.
    expect(d.notices).toEqual([notice('board_too_long', board.id, 91)]);
    // The rows of the groups before stay.
    expect(board.rows.a?.every((id) => d.rows.has(id))).toBe(true);
  });

  it('on a later page too, for a group by the calls made', () => {
    const rows = [{ id: '1', created: null, updated: null, top: true }];
    const answer: Answer = {
      ...{ rows, more: true, first: false, groups: ['a'], levels: false, limit: 500 },
    };
    const none = { rows: 0, older: 0, counted: 0, top: 0, below: 0 };
    const at = (more: Partial<Course>): Course => ({
      ...{ ...newCourse(200_000, new Date(START)), long: true, calls: 1_499, first: 1 },
      ...{ now: { ...none, rows: 199_999 }, ...more },
    });
    expect(stepAfter(at({ group: 'a' }), answer).to).toBe('next');
    expect(stepAfter(at({ group: 'a', calls: 1_500 }), answer)).toMatchObject({
      ...{ to: 'refused', calls: 1_501, course: { refused: true } },
    });
    // A group is not judged by what is left of the whole board.
    expect(stepAfter(at({ group: 'a', calls: 3, now: none }), answer).to).toBe('next');
    // 10 rows a page so far: 199,980 rows more are far over 1,500 calls.
    const slow = at({ calls: 2, first: 10, now: { ...none, rows: 20 } });
    expect(stepAfter(slow, answer).to).toBe('refused');
    // The last page is handed on, whatever it took to get there.
    expect(stepAfter(at({ calls: 1_500 }), { ...answer, more: false }).to).toBe('end');
    // Calls beside the pages of these rows count as made, but not for those to come.
    const aside = { ...answer, beside: 40 };
    expect(stepAfter(at({ group: 'a', calls: 1_459 }), aside).to).toBe('next');
    expect(stepAfter(at({ group: 'a', calls: 1_460 }), aside)).toMatchObject({ calls: 1_501 });
    const few = at({ expected: 1_000, calls: 1, first: 100, now: { ...none, rows: 100 } });
    expect(stepAfter(few, aside).to).toBe('next');
    expect(stepAfterDeath({ ...few, died: 1 }, 100, 40)).toMatchObject({
      ...{ to: 'refused', calls: 50 },
    });
    // Of parents the number says nothing about the rows.
    const parents = { long: 100, calls: 1_500, rows: Number.POSITIVE_INFINITY };
    const many = { ...newCourse(300_000, new Date(START)) };
    expect(stepAfter(many, { ...answer, first: true, groups: [] }, parents).to).toBe('next');
  });
});

describe('cursor', () => {
  /** A cursor in the middle of a group, with every member filled. */
  async function inGroup() {
    const board = boardOf({ a: 300, b: 300, c: 300, d: 300 });
    const fields = await s.fields(board.id);
    const open = await s.open();
    let cursor: string | null = null;
    for (let n = 0; n < 3; n += 1) {
      const { page } = await s.goodPage(open, { object: board.id, fields, size: 10, cursor });
      ({ cursor } = page);
    }
    const place = placeIn(board.id, cursor ?? '');
    if (!place.ok) throw new Error(place.code);
    return { id: board.id, fields, open, place: place.value };
  }

  it('is refused without a request when a member is missing, unknown or of another type', async () => {
    const { id, fields, open, place } = await inGroup();
    expect(place).toMatchObject({ cap: 500, course: { group: 'a', calls: 2, first: 2 } });
    expect(place.course.before).toHaveLength(10);
    const { course } = place;
    const nullable = ['at', 'group', 'expected'];
    /** One object with each of its members spoilt in turn. */
    const spoilt = (one: object): object[] => {
      const members = Object.entries(one);
      const others = (name: string, value: unknown): unknown[] => [
        ...(nullable.includes(name) ? [] : [null]),
        ...(typeof value === 'number' ? [`${value}`, 1.5, -1, true] : [7]),
        ...(typeof value === 'boolean' ? ['true', 1] : []),
        { a: 1 },
        [7],
      ];
      return [
        ...members.map(([name]) => Object.fromEntries(members.filter(([other]) => other !== name))),
        ...members.flatMap(([name, value]) =>
          others(name, value)
            // Only the times may be below zero.
            .filter((wrong) => !(wrong === -1 && (name === 'began' || name === 'from')))
            .map((wrong) => ({ ...one, [name]: wrong })),
        ),
        { ...one, more: 1 },
      ];
    };
    const wrong: unknown[] = [
      ...spoilt(place),
      ...spoilt(course).map((one) => ({ ...place, course: one })),
      ...spoilt(course.now).map((now) => ({ ...place, course: { ...course, now } })),
      ...spoilt(course.done).map((done) => ({ ...place, course: { ...course, done } })),
      // Members that do not go together.
      { ...place, course: { ...course, long: false } },
      { ...place, course: { ...course, died: 2 } },
      { ...place, course: { ...course, refused: true } },
      { ...place, course: { ...course, group: '' } },
      { ...place, course: { ...course, group: 'x'.repeat(201) } },
      { ...place, course: { ...course, before: Array<string>(501).fill('1') } },
      { ...place, course: { ...course, before: [''] } },
      { ...place, at: null, course: { ...course, group: null } },
    ];
    expect(wrong.length).toBeGreaterThan(100);
    const from = s.handed.length;
    for (const one of wrong) {
      const cursor = JSON.stringify(one);
      const answer = await s.page(open, { object: id, fields, size: 10, cursor });
      expect([cursor, answer]).toEqual([cursor, { ok: false, code: 'cursor_expired' }]);
    }
    expect(s.handed).toHaveLength(from);
    const good = await s.page(open, { object: id, fields, size: 10, cursor: cursorOf(place) });
    expect(good.ok).toBe(true);
  });

  it('of a group goes with the fields of a classic board only', async () => {
    const { id, open, place } = await inGroup();
    const fields = await s.fields(BOARDS.projects);
    const from = s.handed.length;
    const answer = await s.page(open, { object: id, fields, size: 10, cursor: cursorOf(place) });
    expect(answer).toEqual({ ok: false, code: 'cursor_expired' });
    expect(s.handed).toHaveLength(from);
  });

  it('of a refused board gives too_large without a request, however old it is', async () => {
    const { id, fields, open, place } = await inGroup();
    const course = { ...place.course, refused: true };
    const cursor = cursorOf({ ...place, at: null, course });
    const from = s.handed.length;
    for (const from61 of [0, 61]) {
      s.clock.advance(from61 * MINUTE);
      const answer = await s.page(open, { object: id, fields, size: 10, cursor });
      expect(answer).toEqual({ ok: false, code: 'too_large' });
    }
    expect(s.handed).toHaveLength(from);
  });

  it('is never too long for the runner', async () => {
    const { MAX_SAFE_INTEGER: most } = Number;
    const tally = { rows: most, older: most, counted: most, top: most, below: most };
    const longest: Place = {
      ...{ object: '9'.repeat(19), at: 'M'.repeat(16_384), from: most, cap: 500 },
      types: 'x'.repeat(22),
      course: {
        ...{ expected: most, began: most, long: false, refused: false, group: 'g'.repeat(200) },
        ...{ died: 1, calls: most, first: most, done: tally, now: tally },
        before: Array.from({ length: 500 }, (_, i) =>
          String(9_000_000_000_000_000_000n + BigInt(i)),
        ),
      },
    };
    longest.course.long = true;
    const cursor = cursorOf(longest);
    expect(cursor.length).toBeLessThan(SOURCE_LIMITS.cursorChars);
    expect(placeIn(longest.object, cursor)).toEqual({ ok: true, value: longest });

    // The same out of an answer of the vendor's, through the runner.
    let n = 0;
    world.switches.rewrite = (body, { document }) => {
      if (document !== 'page') return body;
      const data = body.data as JsonObject;
      const boards = (data.boards as JsonObject[]).map((board) => {
        const { items } = board.items_page as { items: JsonObject[] };
        const renamed = items.map((one) => {
          n += 1;
          return { ...one, id: String(9_000_000_000_000_000_000n + BigInt(n)) };
        });
        return {
          ...board,
          items_page: { cursor: `${'M'.repeat(16_383)}${n % 7}`, items: renamed },
        };
      });
      return { ...body, data: { ...data, boards } };
    };
    const fields = await s.fields(orders);
    const open = await s.open();
    const first = await s.goodPage(open, { object: orders, fields });
    s.fault = (req) => {
      // Our made-up cursor is none of the fake's.
      const { variables, query } = JSON.parse(req.body) as { variables: JsonObject; query: string };
      const { cursor: _, ...others } = variables;
      const body = JSON.stringify({ query, variables: others });
      return world.answer({ ...req, body }, new Set(Object.values(s.planted)));
    };
    const second = await s.goodPage(open, {
      ...{ object: orders, fields, cursor: first.page.cursor },
    });
    expect(second.page.ids).toHaveLength(500);
    expect(second.page.cursor?.length).toBeGreaterThan(16_384 + 500 * 22);
    expect(second.page.cursor?.length).toBeLessThan(SOURCE_LIMITS.cursorChars);
  });
});
