// The subitems and levels of the source `monday` against the made-up monday.com, through the real
// runner: nested lists the vendor cuts, ids asked for by id, the guards of a page of parents, long
// boards of parents, every level of a multi-level board, and every notice with its text.
import { readFileSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  getIntakeSource,
  type SourceField,
  type SourceNotice,
} from '../../../src/intake/sources/index.ts';
import { NOTICE_CODES, sumNotices } from '../../../src/intake/sources/monday-cells.ts';
import {
  type Asked,
  BOARDS,
  EVERY_TYPE_CHILDREN,
  JOB_CHILDREN,
  type MondayWorld,
  mondayFake,
} from './fakes/monday.ts';
import {
  type Drive,
  type DriveOptions,
  prepareKit,
  type StartedSource,
  startSource,
} from './kit.ts';

const found = getIntakeSource('monday');
if (found === undefined) throw new Error('the source monday is not registered');
const monday = found;

let s: StartedSource;
let world: MondayWorld;
beforeAll(prepareKit, 60_000);
beforeEach(async () => {
  s = await startSource(monday, mondayFake);
  world = s.world as MondayWorld;
  world.clock.follow(() => s.clock.now());
});
afterEach(() => s.close());

const { jobs, jobsChild } = BOARDS;
const MINUTE = 60_000;
const job = (n: number): string => String(8_600_000_000 + n);
const task = (n: number): string => String(8_610_000_000 + n);
/** The 38 tasks of the fake. */
const TASKS = Array.from({ length: 38 }, (_, i) => task(i + 1));
const addTasks = (parent: string, count: number): string[] =>
  world.addRows(JOB_CHILDREN, count, { parent, old: true });

const askedOf = (...names: Asked['document'][]): JsonObject[] =>
  world.asked.filter(({ document }) => names.includes(document)).map(({ variables }) => variables);
const parentLimits = (): Json[] =>
  askedOf('children', 'children_group').map(({ limit }) => limit ?? null);
const idCounts = (): number[] => askedOf('items').map(({ ids }) => (ids as Json[]).length);

const stoppedWith = (d: Drive) => (d.end.state === 'stopped' ? d.end.code : d.end.state);
const counts = (d: Drive) =>
  Object.fromEntries(
    sumNotices(d.notices as never).map(({ code, count }: SourceNotice) => [code, count]),
  );
const drive = (object: string, options: DriveOptions = {}) =>
  s.drive(object, { maxPages: 5_000, ...options });
/** A complete read in which every one of these comes exactly once. */
async function once(ids: readonly string[], options: DriveOptions = {}): Promise<Drive> {
  const d = await drive(JOB_CHILDREN, options);
  expect(stoppedWith(d)).toBe('done');
  expect(d.log.map(({ id }) => id).sort()).toEqual([...ids].sort());
  return d;
}
const after = (page: number, change: () => void): DriveOptions => ({
  afterPage: ({ pages }) => {
    if (pages === page) change();
  },
});

/** Changes the data of the answers to these documents. */
function rewrite(names: readonly Asked['document'][], change: (data: JsonObject) => void): void {
  world.switches.rewrite = (body, asked) => {
    if (!names.includes(asked.document)) return body;
    const copy = structuredClone(body);
    change(copy.data as JsonObject);
    return copy;
  };
}
/** The one board of a page, the first of its groups, and the rows of a page of parents. */
const boardOf = (data: JsonObject) => (data.boards as JsonObject[])[0] as JsonObject;
const groupOf = (data: JsonObject) => (boardOf(data).one as JsonObject[])[0] as JsonObject;
const subitemsOf = (parent: JsonObject | undefined) =>
  (parent as JsonObject).subitems as JsonObject[];
/** The parents of a page as the vendor wrote them. */
const parentsIn = (data: JsonObject): JsonObject[] => {
  const board = boardOf(data);
  const holder = board.one === undefined ? board : groupOf(data);
  return (holder.items_page as { items: JsonObject[] }).items;
};
const idsOfLink = (parent: JsonObject) =>
  (parent.links as JsonObject[])[0] as { subitems_ids: Json[] };

describe('cut lists', () => {
  it('asks for what a nested list cut without a word left out, in one parent', async () => {
    world.switches.cutSubitems = 25;
    const d = await once(TASKS);
    expect(idCounts()).toEqual([2]);
    expect(d.notices).toEqual([]);
  });

  it('asks for them in every parent', async () => {
    const added = Array.from({ length: 12 }, (_, i) => addTasks(job(i + 1), 30)).flat();
    world.switches.cutSubitems = 25;
    const d = await once([...TASKS, ...added]);
    expect(idCounts().reduce((sum, n) => sum + n, 0)).toBe(398 - 300);
    expect(d.notices).toEqual([]);
  });

  it('reads a parent with 501 and one with 1,200, the last 200 ids in two calls', async () => {
    const added = [...addTasks(job(2), 501), ...addTasks(job(5), 1_200)];
    const d = await once([...TASKS, ...added]);
    expect(idCounts()).toEqual([100, 100]);
    expect(d.notices).toEqual([]);
  }, 60_000);

  it('asks for fewer ids after too_large, each number once, down to one', async () => {
    const added = addTasks(job(3), 130);
    world.switches.cutSubitems = 25;
    world.fail({ code: 'REQUEST_MAX_COMPLEXITY_EXCEEDED', times: 4, on: ['items'] });
    await once([...TASKS, ...added]);
    expect(idCounts().slice(0, 5)).toEqual([100, 50, 25, 5, 1]);
    expect(new Set(idCounts().slice(4))).toEqual(new Set([1]));
  }, 60_000);

  it('is too_large when one id is', async () => {
    addTasks(job(3), 130);
    world.switches.cutSubitems = 25;
    world.fail({ code: 'REQUEST_MAX_COMPLEXITY_EXCEEDED', times: 1_000, on: ['items'] });
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('too_large');
    expect(idCounts().slice(0, 6)).toEqual([100, 50, 25, 5, 1, 1]);
  });

  it('counts an id that was deleted or moved between the two pages, and goes on', async () => {
    world.switches.cutSubitems = 1;
    const d = await once(
      TASKS.filter((id) => id !== task(2) && id !== task(3)),
      after(1, () => {
        world.deleteRow(JOB_CHILDREN, task(2));
        world.moveRow(task(3), { board: jobs });
      }),
    );
    expect(counts(d)).toEqual({ subitems_not_given: 2 });
  });

  it('refuses an item nobody asked for', async () => {
    world.switches.cutSubitems = 1;
    rewrite(['items'], (data) => {
      const [first] = data.items as JsonObject[];
      if (first !== undefined) first.id = '8999999999';
    });
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('bad_answer');
  });

  it('refuses a nested subitem whose id its parent does not name', async () => {
    rewrite(['children'], (data) => {
      idsOfLink(parentsIn(data)[0] as JsonObject).subitems_ids.pop();
    });
    const d = await drive(JOB_CHILDREN);
    expect(stoppedWith(d)).toBe('bad_answer');
    expect(d.log).toEqual([]);
  });

  it('refuses a nested subitem of another board or under another parent', async () => {
    for (const change of [{ board: { id: jobs } }, { parent_item: { id: job(2) } }]) {
      rewrite(['children'], (data) => {
        Object.assign(subitemsOf(parentsIn(data)[0])[0] as JsonObject, change);
      });
      expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('bad_answer');
    }
  });

  it('keeps and counts a subitem that names no parent', async () => {
    rewrite(['children'], (data) => {
      const [first] = subitemsOf(parentsIn(data)[0]);
      if (first !== undefined) first.parent_item = null;
    });
    expect(counts(await once(TASKS))).toEqual({ subitems_without_parent: 1 });
  });

  it('never takes a parent without a list of ids for one without subitems', async () => {
    // Job 1 with rows, job 2 without.
    rewrite(['children'], (data) => {
      for (const parent of parentsIn(data).slice(0, 2)) parent.links = [];
    });
    expect(counts(await once(TASKS))).toEqual({ subitems_not_compared: 2 });
  });

  it('goes on after a stop behind each page and hands every subitem on once', async () => {
    world.switches.cutSubitems = 1;
    const d = await once(TASKS, { cut: true });
    expect(d.pages).toBeGreaterThan(1);
    expect(d.stops).toBe(d.pages);
    expect(d.log.length).toBe(38);
  });

  it('refuses a cursor that the vendor writes too long to keep', async () => {
    addTasks(job(3), 1_500);
    rewrite(['children'], (data) => {
      const [board] = data.boards as JsonObject[];
      (board?.items_page as JsonObject).cursor = '\u0001'.repeat(16_000);
    });
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('too_large');
  }, 60_000);

  it('does not take a board for too long because one item near its start has many', async () => {
    // It is the first of the second page, which comes down to that one parent and 12 pages of ids.
    const later = world.addRows(jobs, 490, { old: true });
    const added = addTasks(later[88] as string, 1_200);
    world.switches.cutSubitems = 25;
    const d = await once([...TASKS, ...added]);
    expect(idCounts()).toEqual([2, ...Array(11).fill(100), 75]);
    expect(d.notices).toEqual([]);
  }, 60_000);

  it('stops an item with more subitems than can wait', async () => {
    addTasks(job(3), 3_100);
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('too_large');
  }, 60_000);
});

describe('subitems', () => {
  it('reads null lists under the field limit again with fewer parents, all rows once', async () => {
    world.switches.parentsAtOnce = 3;
    await once(TASKS);
    const limits = parentLimits();
    expect(limits.slice(0, 6)).toEqual([100, 50, 25, 13, 7, 3]);
  });

  it('is rate_limited when the field limit is met with one parent', async () => {
    world.switches.parentsAtOnce = 0;
    const fields = await s.fields(JOB_CHILDREN);
    const open = await s.open();
    const asked = { object: JOB_CHILDREN, fields };
    expect(await s.page(open, { ...asked, size: 5 })).toEqual({ ok: false, code: 'rate_limited' });
    expect(parentLimits()).toEqual([1]);
    // The runner halves down to one parent, waits, and gives up without a row.
    const d = await drive(JOB_CHILDREN, { fields });
    expect(['rate_limited', 'quota_spent']).toContain(stoppedWith(d));
    expect(d.refusals[0]?.code).toBe('rate_limited');
    expect(d.log).toEqual([]);
    expect(parentLimits().at(-1)).toBe(1);
  });

  it('refuses a key that joins a board with the subitems of another, without a row', async () => {
    const fields = await s.fields(JOB_CHILDREN);
    const open = await s.open();
    for (const object of [
      `${jobs}.${BOARDS.everyTypeChild}`,
      `${BOARDS.orders}.${jobsChild}`,
      `${BOARDS.projects}.${jobsChild}`,
    ]) {
      expect(await s.page(open, { object, fields })).toEqual({ ok: false, code: 'not_found' });
    }
  });

  it('takes no cursor of the board, nor the board one of its subitems', async () => {
    const open = await s.open();
    const of = async (object: string) => {
      const fields: SourceField[] = await s.fields(object);
      const page = await s.page(open, { object, fields, size: 25 });
      if (!page.ok) throw new Error(page.code);
      return { object, fields, cursor: page.value.page.cursor };
    };
    const [board, child] = [await of(jobs), await of(JOB_CHILDREN)];
    const expired = { ok: false, code: 'cursor_expired' };
    expect(await s.page(open, { ...board, cursor: child.cursor })).toEqual(expired);
    expect(await s.page(open, { ...child, cursor: board.cursor })).toEqual(expired);
  });

  it('takes no ids that wait in the cursor of another table of subitems', async () => {
    world.switches.cutSubitems = 1;
    const open = await s.open();
    const mine = { object: JOB_CHILDREN, fields: await s.fields(JOB_CHILDREN) };
    const { cursor } = (await s.goodPage(open, mine)).page;
    expect(cursor).toContain(task(2));
    const asked = world.asked.length;
    const other = { object: EVERY_TYPE_CHILDREN, fields: mine.fields, cursor };
    expect(await s.page(open, other)).toEqual({ ok: false, code: 'cursor_expired' });
    expect(world.asked.length).toBe(asked);
  });

  it('asks for no more parents than the budget pays, and waits for it', async () => {
    world.addRows(jobs, 250, { old: true });
    // 88 parents cost under eight tenths of the budget; after the first page 99,990 points are left.
    Object.assign(world.switches, { rowCost: 9_000, budget: 1_000_000 });
    const d = await once(TASKS);
    expect(d.refusals).toEqual([]);
    expect(parentLimits()).toEqual([100, 88, 88]);
    expect(d.raw[0]?.waitMs).toBeGreaterThan(50_000);
  });

  it('hands the wait of the connector on with a page of ids', async () => {
    world.switches.cutSubitems = 1;
    // Fewer than three calls are left of the minute.
    world.switches.calls = 4;
    const fields = await s.fields(JOB_CHILDREN);
    const open = await s.open();
    const first = await s.goodPage(open, { object: JOB_CHILDREN, fields });
    const { cursor } = first.page;
    const ids = await s.goodPage(open, { object: JOB_CHILDREN, fields, cursor });
    expect(idCounts().length).toBe(1);
    expect(ids.page.waitMs).toBe(MINUTE);
  });

  it('refuses the cursor of the vendor that it has just used', async () => {
    world.addRows(jobs, 250, { old: true });
    let used: Json = null;
    rewrite(['children'], (data) => {
      const page = boardOf(data).items_page as JsonObject;
      used ??= page.cursor ?? null;
      page.cursor = used;
    });
    const d = await drive(JOB_CHILDREN);
    expect([stoppedWith(d), d.pages]).toEqual(['bad_answer', 1]);
  });

  it('refuses the parents of another board, and a child board its parent does not name', async () => {
    rewrite(['children'], (data) => {
      (parentsIn(data)[0] as JsonObject).board = { id: BOARDS.orders };
    });
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('bad_answer');
    rewrite(['children'], (data) => {
      const [board] = data.boards as JsonObject[];
      (board as JsonObject).subtasks = [];
    });
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('not_found');
  });

  it('finds no subitems under a board that has become a multi-level one', async () => {
    world.addRows(jobs, 150, { old: true });
    const d = await drive(
      JOB_CHILDREN,
      after(1, () => world.changeBoard(jobs, { hierarchy: 'multi_level' })),
    );
    expect(stoppedWith(d)).toBe('not_found');
  });

  it('says how many parents may be missing by the count of the parent board', async () => {
    world.addRows(jobs, 150, { old: true });
    const d = await once(
      TASKS,
      after(1, () => world.deleteRow(jobs, job(1))),
    );
    expect(counts(d)).toEqual({ rows_moved: 1 });
  });
});

describe('child columns', () => {
  const twoPages = async (change: () => void, options: { cut?: number } = {}) => {
    world.addRows(jobs, 150, { old: true });
    world.switches.cutSubitems = options.cut ?? null;
    return drive(JOB_CHILDREN, after(1, change));
  };

  it('is read anew when a column of the child board goes, is archived or changes its type', async () => {
    const changes = [
      () => world.removeColumn(JOB_CHILDREN, 'date0'),
      () => world.changeColumn(JOB_CHILDREN, 'date0', { archived: true }),
      () => world.changeColumn(JOB_CHILDREN, 'status', { type: 'text' }),
    ];
    for (const change of changes) {
      await s.close();
      s = await startSource(monday, mondayFake);
      world = s.world as MondayWorld;
      world.clock.follow(() => s.clock.now());
      expect(stoppedWith(await twoPages(change))).toBe('cursor_expired');
    }
  });

  it('sees such a change on a page of ids too', async () => {
    const d = await twoPages(() => world.removeColumn(JOB_CHILDREN, 'date0'), { cut: 1 });
    expect(stoppedWith(d)).toBe('cursor_expired');
    expect(idCounts().length).toBe(1);
  });

  it('sees another type of the vendor on a page of ids that is the same type here', async () => {
    world.changeColumn(JOB_CHILDREN, 'status', { type: 'text' });
    const change = () => world.changeColumn(JOB_CHILDREN, 'status', { type: 'country' });
    const d = await twoPages(change, { cut: 1 });
    // No row of that page is handed on, and no parents are asked for after it.
    expect([stoppedWith(d), d.pages]).toEqual(['cursor_expired', 1]);
    expect([idCounts().length, parentLimits().length]).toEqual([1, 1]);
  });

  it('goes on when a column is added', async () => {
    const d = await twoPages(() => world.addField(JOB_CHILDREN));
    expect(stoppedWith(d)).toBe('done');
    expect(d.log.length).toBe(38);
  });
});

describe('long boards', () => {
  /** 10,512 jobs in two groups, so over 100 calls of 100 parents. */
  function longJobs(): string[] {
    world.addRows(jobs, 5_250, { old: true });
    world.setGroup(jobs, 'second', 'Second');
    const [first] = world.addRows(jobs, 5_250, { old: true, group: 'second' });
    return addTasks(first as string, 3);
  }

  it('reads the subitems by groups, past a wait of 61 minutes', async () => {
    const added = longJobs();
    let waited = false;
    const d = await drive(JOB_CHILDREN, {
      afterPage: ({ pages }) => {
        if (pages !== 4 || waited) return;
        waited = true;
        s.clock.advance(61 * MINUTE);
      },
    });
    expect(stoppedWith(d)).toBe('done');
    // The group that began anew hands its first rows on again; by id each row is there once.
    expect([...d.rows.keys()].sort()).toEqual([...TASKS, ...added].sort());
    const grouped = askedOf('children_group');
    expect(new Set(grouped.map(({ group }) => group))).toEqual(new Set(['topics', 'second']));
    // The group whose cursor died began anew.
    expect(grouped.filter((q) => q.cursor === undefined).length).toBe(3);
    expect(d.notices).toEqual([]);
  }, 120_000);

  it('asks nothing with a cursor whose hour is over', async () => {
    world.addRows(jobs, 150, { old: true });
    const d = await drive(
      JOB_CHILDREN,
      after(1, () => s.clock.advance(61 * MINUTE)),
    );
    expect(stoppedWith(d)).toBe('cursor_expired');
    expect(parentLimits()).toEqual([100]);
  });

  it('takes the number of parents for no number of rows', async () => {
    world.addRows(jobs, 150, { old: true });
    // More than the rows an object may have; read by its groups it can still end.
    world.changeBoard(jobs, { count: 300_000 });
    const d = await once(TASKS);
    expect(askedOf('children_group').length).toBeGreaterThan(0);
    expect(counts(d)).toEqual({ rows_moved: 300_000 - 162 });
  });

  it('takes no empty answer of another group for the end of one', async () => {
    longJobs();
    rewrite(['children_group'], (data) => {
      const group = groupOf(data);
      Object.assign(group as JsonObject, { id: 'other', items_page: { cursor: null, items: [] } });
    });
    expect(stoppedWith(await drive(JOB_CHILDREN))).toBe('bad_answer');
  }, 60_000);
});

describe('levels', () => {
  it('gives every level of a multi-level board once, with its parents', async () => {
    const d = await drive(BOARDS.projects);
    expect(stoppedWith(d)).toBe('done');
    const parents = Object.fromEntries(
      [...d.rows].map(([id, row]) => [id, row.cells.get('parent_item')]),
    );
    expect(parents).toEqual({
      '8500000001': null,
      '8500000002': '8500000001',
      '8500000003': '8500000002',
      '8500000004': '8500000002',
      '8500000005': '8500000001',
      '8500000006': null,
    });
    expect(d.log.length).toBe(6);
  });

  it('makes one row of an id that comes twice', async () => {
    rewrite(['page_levels'], (data) => {
      const { items } = boardOf(data).items_page as { items: JsonObject[] };
      items.push(structuredClone(items[0] as JsonObject));
    });
    const d = await drive(BOARDS.projects);
    expect(d.log.length).toBe(6);
  });

  it('has no id twice over all objects of the account', async () => {
    const all: string[] = [];
    for (const { key } of mondayFake.objects) {
      const d = await drive(key);
      expect(stoppedWith(d)).toBe('done');
      all.push(...d.log.map(({ id }) => id));
    }
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(mondayFake.objects.reduce((sum, o) => sum + o.rows.length, 0));
  }, 60_000);
});

describe('notices', () => {
  const given = new Set<string>();
  const note = (notices: readonly SourceNotice[] = []) => {
    for (const { code } of notices) given.add(code);
  };
  const read = async (object: string, options: DriveOptions = {}) =>
    note((await drive(object, options)).notices);
  const fresh = async () => {
    await s.close();
    s = await startSource(monday, mondayFake);
    world = s.world as MondayWorld;
    world.clock.follow(() => s.clock.now());
  };
  const fields = async () => {
    for (const page of await s.all('fields', BOARDS.everyType)) note(page.notices);
  };
  const columns = (data: JsonObject) => (data.boards as JsonObject[])[0]?.columns as JsonObject[];

  it('gives every code', async () => {
    world.changeBoard(BOARDS.orders, { count: 100_000 });
    for (const page of await s.all('objects')) note(page.notices);
    await fields();
    rewrite(['fields'], (data) => {
      const status = columns(data).find(({ type }) => type === 'status') as JsonObject;
      status.settings = '{';
      columns(data).push(
        ...Array.from({ length: 600 }, (_, i) => ({ id: `t${i}`, title: `T${i}`, type: 'text' })),
      );
    });
    await fields();

    await fresh();
    const saved = await s.fields(BOARDS.everyType);
    world.setLabel(BOARDS.everyType, 'status', { id: 42, label: 'New one', order: 9 });
    world.editRow('8200000002', {
      cells: {
        status: 42,
        date: { date: 'someday', time: null },
        connect: Array.from({ length: 6_000 }, (_, i) =>
          String(9_000_000_000_000_000_000n + BigInt(i)),
        ),
      },
    });
    await read(BOARDS.everyType, { fields: saved });
    await read(BOARDS.projects);

    await fresh();
    await read(
      BOARDS.orders,
      after(1, () => world.deleteRow(BOARDS.orders, '8100000001')),
    );
    await fresh();
    world.changeBoard(BOARDS.orders, { count: null });
    await read(BOARDS.orders);
    await fresh();
    world.changeBoard(BOARDS.orders, { count: 300_000 });
    await read(BOARDS.orders);

    await fresh();
    world.switches.cutSubitems = 1;
    rewrite(['children'], (data) => {
      const [first, second] = parentsIn(data);
      (second as JsonObject).links = [];
      const [row] = subitemsOf(first);
      if (row !== undefined) row.parent_item = null;
    });
    await read(
      JOB_CHILDREN,
      after(1, () => world.deleteRow(JOB_CHILDREN, task(2))),
    );

    expect([...given].sort()).toEqual([...NOTICE_CODES].sort());
  }, 120_000);

  it('has a sentence in both catalogs and a line for TIMPVW for every code', () => {
    const root = new URL('../../../../../', import.meta.url);
    const text = (path: string) => readFileSync(new URL(path, root), 'utf8');
    const notes = text('autobuild/archive/TIMPVD/handoff/NOTICES.md');
    for (const language of ['en', 'ar-XB']) {
      const file = text(`packages/i18n/locales/${language}.json`);
      expect(file.split('"importNotices"').length).toBe(2);
      const sentences = JSON.parse(file).connectors.importNotices as Record<string, string>;
      for (const code of NOTICE_CODES) expect(sentences[code], `${language} ${code}`).toBeTruthy();
    }
    for (const code of NOTICE_CODES) expect(notes).toContain(`| \`${code}\``);
    expect(notes.trimEnd().split('\n').length).toBeLessThanOrEqual(80);
  });
});
