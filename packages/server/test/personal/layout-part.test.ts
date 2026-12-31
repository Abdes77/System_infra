// The part `layout` (TUP1S05; docs/design/part-47.md, sections 4 to 6): what `config.resolved` tells
// of a user's arrangement and what that costs, the statements on `tenant.personal_layouts`
// (layouts.ts), the forgetting and the limits. The changes are the product's own functions inside
// `commitChange`; what only a damaged row or a long table can show is written by the owner of the
// tables.
import {
  mustStay,
  PERSONAL_LIMITS,
  type PersonalLayout,
  type ResolvedConfig,
  type ResolvedNavItem,
  reconcileLayout,
} from '@erp/config';
import {
  ownRows,
  type PersonalUser,
  personalUser,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext, TenantContext } from '../../src/middleware/context.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import {
  dropLayouts,
  lockLayout,
  NAVIGATION,
  readLayouts,
  swapLayout,
  writeLayout,
} from '../../src/personal/layouts.ts';
import { type LoadPersonalOptions, loadPersonal } from '../../src/personal/load.ts';
import { layoutPart } from '../../src/personal/parts/layout.ts';
import type { PersonalPartEntry } from '../../src/personal/parts.ts';
import {
  PERSONAL_KEEP_VISIBLE,
  PERSONAL_LAYOUT,
  PERSONAL_OFF_FOR,
} from '../../src/personal/settings.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import {
  ALL_ON,
  createPersonalWorld,
  mark,
  ownChange,
  PARTS,
  type Person,
  type PersonalWorld,
  setPersonal,
} from './support.ts';
import { type SweepTenant, sweepTenant } from './sweep-support.ts';

// Counted, and otherwise the real ones.
vi.mock('@erp/config', async (original) => {
  const real = await original<typeof import('@erp/config')>();
  return {
    ...real,
    mustStay: vi.fn(real.mustStay),
    reconcileLayout: vi.fn(real.reconcileLayout),
  };
});

afterEach(() => usePersonalSwitch(null));
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);

const TABLE = 'personal_layouts';
const { layoutTargets, layoutBytes, batchRows } = PERSONAL_LIMITS;
const KB = 1024;

/** One container whose order is `ids`. */
const order = (...ids: string[]) => ({ order: ids, hidden: [] as string[] });
const hide = (...ids: string[]) => ({ order: [] as string[], hidden: ids });
const menu = (...ids: string[]): PersonalLayout => ({ root: order(...ids) });
/** A layout of exactly `bytes` bytes of JSON text in UTF-8. */
const sized = (bytes: number, letter = 'x'): PersonalLayout => {
  const rest = bytes - Buffer.byteLength(JSON.stringify(menu('')));
  const layout = menu(letter.repeat(rest / Buffer.byteLength(letter)));
  expect(Buffer.byteLength(JSON.stringify(layout))).toBe(bytes);
  return layout;
};

type Page = ResolvedConfig['pages'][number];
/** The first list of blocks a page's root holds: its key and their ids. */
function blocksOf({ root }: Page): { key: string; ids: string[] } {
  const lists = Object.entries({ children: root.children ?? [], ...root.slots });
  const [name, blocks] = lists.find(([, held]) => held.length > 0) as (typeof lists)[number];
  return { key: `${root.id}/${name}`, ids: blocks.map(({ id }) => id) };
}
/** A layout that names the blocks of that list in their order. */
const inOrder = (page: Page): PersonalLayout => ({
  [blocksOf(page).key]: order(...blocksOf(page).ids),
});

const write = (db: TenantDb, user: string, target: string, layout: PersonalLayout) =>
  ownChange(db, user, (tx, who) => writeLayout(tx, who, target, layout));
const swap = (db: TenantDb, user: string, target: string) =>
  ownChange(db, user, (tx, who) => swapLayout(tx, who, target));
const drop = (db: TenantDb, user: string, target: string | null) =>
  ownChange(db, user, (tx, who) => dropLayouts(tx, who, target));

/** The rows of a user by target: layout, the one before it, version. */
async function rowsOf(db: TenantDb, user: string) {
  const own = ownRows(TABLE, personalUser(db.tenantId, user));
  const rows = await db.read((tx) =>
    tx.query<{ target: string; layout: unknown; previous: unknown; version: number }>(
      `select target, layout, previous, version from tenant.personal_layouts where ${own.text}`,
      [...own.params],
    ),
  );
  return Object.fromEntries(rows.map((r) => [r.target, [r.layout, r.previous, r.version]]));
}
/** The user's row of `personal_users`: the mark, and since when they are gone; null without one. */
async function userRow(db: TenantDb, user: string) {
  const own = ownRows('personal_users', personalUser(db.tenantId, user));
  const [row] = await db.read((tx) =>
    tx.query<{ layout: boolean; gone: string | null }>(
      `select has_layout as layout, gone_since::text as gone
         from tenant.personal_users where ${own.text}`,
      [...own.params],
    ),
  );
  return row ? { layout: row.layout, gone: row.gone } : null;
}

/** A statement of the tables' owner in the tenant, whose first two parameters are the user's. */
const asOwner = (db: TenantDb, user: string, text: string, params: readonly unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    await c.query(text, [db.tenantId, user, ...params]);
    await c.query('commit');
  });
/** A row as nothing of the product writes it. */
const putRow = (db: TenantDb, user: string, target: string, layout: unknown) =>
  asOwner(
    db,
    user,
    `insert into tenant.personal_layouts (tenant_id, user_id, target, layout)
     values ($1::uuid, $2::uuid, $3, $4::text::jsonb)
     on conflict (tenant_id, user_id, target) do update set layout = excluded.layout`,
    [target, JSON.stringify(layout)],
  );
/** `count` rows of a user, each with the smallest layout. */
const putMany = (db: TenantDb, user: string, count: number) =>
  asOwner(
    db,
    user,
    `insert into tenant.personal_layouts (tenant_id, user_id, target, layout)
     select $1::uuid, $2::uuid, 'page ' || n, '{}' from generate_series(1, $3::int) n`,
    [count],
  );

const isWrite = (text: string) => /^\s*(insert|update|delete)\b/i.test(text);
/** The texts of the statements `run` sends in one change of the user. */
async function sentBy(
  db: TenantDb,
  user: string,
  run: (tx: TenantWriteTx, who: PersonalUser) => Promise<unknown>,
): Promise<string[]> {
  const sent: string[] = [];
  await ownChange(db, user, async (tx, who) => {
    const query: TenantWriteTx['query'] = (text, params) => {
      sent.push(text.replace(/\s+/g, ' ').trim());
      return tx.query(text, params);
    };
    await run({ ...tx, query }, who);
  });
  return sent;
}

describe('what the start of the app tells', () => {
  let w: PersonalWorld;
  let ctx: TenantContext;
  let config: ResolvedConfig;
  let item: ResolvedNavItem;
  let db: TenantDb;
  beforeAll(async () => {
    w = await createPersonalWorld();
    ({ db } = w.a);
    ctx = await w.contextOf(w.owner);
    ({ config } = ctx);
    item = config.navigation[0] as ResolvedNavItem;
  }, 240_000);
  beforeEach(async () => {
    for (const { userId } of [w.owner, w.colleague]) await drop(db, userId, null);
    vi.mocked(mustStay).mockClear();
    vi.mocked(reconcileLayout).mockClear();
  });

  const load = async (who: Person, options?: LoadPersonalOptions, app?: ResolvedConfig) => {
    const asked = await w.contextOf(who);
    return loadPersonal(asked, app ?? asked.config, options);
  };
  /** `given` with its statements in the tenant's database written down. */
  const listened = (given: TenantContext) => {
    const sent: string[] = [];
    const listening: TenantDb = {
      ...given.db,
      read: (fn) =>
        given.db.read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              sent.push(text);
              return tx.query(text, params);
            },
          }),
        ),
    };
    return { given: { ...given, db: listening }, sent };
  };
  const onTable = (sent: readonly string[]) => sent.filter((text) => text.includes(TABLE));

  it('load 1: each of two of one role gets their own arrangement, and nothing of the other', async () => {
    const [first, second] = config.navigation.map(({ id }) => id) as [string, string];
    const page = config.pages[0] as Page;
    const list = blocksOf(page);
    const hidden = { [list.key]: hide(list.ids[0] as string) };
    await write(db, w.owner.userId, NAVIGATION, menu(second, first));
    await write(db, w.colleague.userId, NAVIGATION, { root: hide(first) });
    await write(db, w.colleague.userId, page.id, hidden);
    const theirs = { [NAVIGATION]: menu(second, first) };
    const others = {
      [NAVIGATION]: { root: hide(first) },
      [page.id]: hidden,
    };
    expect((await load(w.owner))?.layouts).toEqual(theirs);
    expect((await load(w.colleague))?.layouts).toEqual(others);
    for (const [who, layouts] of [
      [w.owner, theirs],
      [w.colleague, others],
    ] as const) {
      const { data } = await w.call(who, 'config.resolved');
      expect((data as { personal: unknown }).personal).toMatchObject({ layouts });
    }
  });

  it('load 2: it is cut to the app of this answer, what is the user’s own stays, and an empty rest is not told', async () => {
    const [mine, gone] = [newId(), newId()];
    const page = config.pages[0] as Page;
    await write(db, w.owner.userId, NAVIGATION, {
      root: { order: [gone, mine, item.id], hidden: [gone] },
      [gone]: order(item.id),
    });
    await write(db, w.owner.userId, page.id, { [`${gone}/children`]: order(gone) });
    expect((await load(w.owner))?.layouts).toEqual({ [NAVIGATION]: menu(item.id) });
    // With an own page, which the part `pages` tells the layout.
    await mark(db, w.owner.userId, { pages: true });
    const pages: PersonalPartEntry = {
      key: 'pages',
      feature: 'personal.pages',
      load: async () => [{ id: mine, title: 'Mine', position: 1 }],
      own: () => ({ pages: [{ id: mine }] }),
      forget: async () => ({ read: 0, deleted: 0 }),
    };
    const parts = [pages, layoutPart];
    expect((await load(w.owner, { parts }))?.layouts).toEqual({
      [NAVIGATION]: menu(mine, item.id),
    });
    await mark(db, w.owner.userId, { pages: false });
    // The app of the answer decides, not the request's: here it has not even the item.
    const narrower = { ...config, navigation: config.navigation.slice(1) };
    expect((await load(w.owner, {}, narrower))?.layouts).toEqual({});
  });

  it('load 3: a page that is not in the user’s app is left out, and is there again with the page', async () => {
    const holding = config.pages.filter(({ root }) => root.children?.length || root.slots);
    const [page, other] = holding as [Page, Page];
    for (const one of [page, other]) await write(db, w.owner.userId, one.id, inOrder(one));
    await write(db, w.owner.userId, newId(), menu(item.id));
    const both = { [page.id]: inOrder(page), [other.id]: inOrder(other) };
    expect((await load(w.owner))?.layouts).toEqual(both);
    const lost = { ...config, pages: config.pages.filter(({ id }) => id !== page.id) };
    const answer = await load(w.owner, {}, lost);
    expect(answer?.layouts).toEqual({ [other.id]: both[other.id] });
    expect(JSON.stringify(answer)).not.toContain(page.id);
    expect((await load(w.owner))?.layouts).toEqual(both);
  });

  it('load 4: what must stay is not told as hidden, and `keep` is the whole set of it', async () => {
    const second = config.navigation[1]?.id as string;
    const field = [...mustStay(config, [])].find((id) => id.includes('#fields/')) as string;
    const [list, fieldId] = field.split('/') as [string, string];
    const form = config.pages.find((page) =>
      JSON.stringify(page).includes(list.split('#')[0] ?? ''),
    );
    await write(db, w.owner.userId, NAVIGATION, { root: hide(item.id, second) });
    await write(db, w.owner.userId, form?.id as string, { [list]: hide(fieldId) });
    // The field alone was hidden, so nothing is left of the page.
    const before = await load(w.owner);
    expect(before?.layouts).toEqual({
      [NAVIGATION]: { root: { order: [], hidden: expect.arrayContaining([item.id, second]) } },
    });
    expect(before?.keep).toEqual([...mustStay(config, [])]);
    await setPersonal(db, PERSONAL_KEEP_VISIBLE, [item.id.toUpperCase(), newId()]);
    try {
      const after = await load(w.owner);
      expect(after?.layouts).toEqual({ [NAVIGATION]: { root: hide(second) } });
      expect(after?.keep).toEqual([...mustStay(config, [item.id])]);
      expect(after?.keep).toEqual(expect.arrayContaining([item.id, field]));
    } finally {
      await setPersonal(db, PERSONAL_KEEP_VISIBLE, []);
    }
  });

  it('load 5: a damaged row is left out and logged by its kind alone, and the rest is told', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const report = vi.fn();
    const { userId } = w.owner;
    const page = config.pages[0] as Page;
    const layout = inOrder(page);
    await write(db, userId, page.id, layout);
    await write(db, userId, NAVIGATION, menu(item.id));
    const line = (target: string) => [
      'personal.layout_damaged',
      { tenantId: w.owner.tenantId, target },
    ];
    for (const damaged of [
      null,
      'a text',
      7,
      ['root'],
      { root: null },
      { root: [item.id] },
      { root: { order: item.id, hidden: [] } },
      { root: { order: [item.id] } },
      { root: { order: [{ id: item.id }], hidden: [] } },
    ]) {
      await putRow(db, userId, NAVIGATION, damaged);
      const answer = await load(w.owner, { report });
      expect(answer?.layouts, JSON.stringify(damaged)).toEqual({ [page.id]: layout });
      expect(error.mock.calls).toEqual([line(NAVIGATION)]);
      error.mockClear();
    }
    await putRow(db, userId, page.id, [page.id]);
    await putRow(db, userId, newId(), 'of no page');
    expect((await load(w.owner, { report }))?.layouts).toEqual({});
    expect(error.mock.calls.map(([, told]) => (told as { target: string }).target).sort()).toEqual([
      NAVIGATION,
      'page',
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toContain(page.id);
    expect(report).not.toHaveBeenCalled();
    // And it can be arranged anew: a change takes it for an empty one.
    const locked = await ownChange(db, userId, (tx, who) => lockLayout(tx, who, NAVIGATION));
    expect(locked).toEqual({ layout: {}, previous: null });
    await write(db, userId, NAVIGATION, menu(item.id));
    error.mockClear();
    expect((await load(w.owner))?.layouts).toEqual({ [NAVIGATION]: menu(item.id) });
  });

  it('load 6: without the mark nothing is read of the table', async () => {
    const { userId } = w.owner;
    await write(db, userId, NAVIGATION, menu(item.id));
    const marked = listened(await w.contextOf(w.owner));
    expect((await loadPersonal(marked.given, config))?.layouts).toEqual({
      [NAVIGATION]: menu(item.id),
    });
    expect(onTable(marked.sent)).toHaveLength(1);
    await mark(db, userId, { layout: false });
    const { given, sent } = listened(await w.contextOf(w.owner));
    expect((await loadPersonal(given, config))?.layouts).toEqual({});
    expect(sent.length).toBeGreaterThan(0);
    expect(onTable(sent)).toEqual([]);
  });

  it('cost 1: without an arrangement no statement more than before the part, no cutting, one set of what stays', async () => {
    // The stop for all is read once in 5 s: here, so that the call that is counted has it.
    await load(w.owner);
    const asked = await w.contextOf(w.owner);
    vi.mocked(mustStay).mockClear();
    let answer: unknown;
    const statements = await countStatements(async () => {
      answer = await loadPersonal(asked, config);
    });
    expect(answer).toMatchObject({ layouts: {}, keep: expect.any(Array) });
    // As many as the loader of the commit before (4b22bbc2de) sent in the place of this one.
    expect(statements).toBe(8);
    expect(reconcileLayout).not.toHaveBeenCalled();
    expect(mustStay).toHaveBeenCalledTimes(1);
  });

  it('cost 2: with twenty targets one statement on the table, one set of what stays, one cutting each', async () => {
    const page = config.pages[0] as Page;
    const pages = Array.from({ length: 19 }, () => ({ ...page, id: newId() }));
    const app = { ...config, pages: [...config.pages, ...pages] };
    const { userId } = w.owner;
    const layout = inOrder(page);
    await write(db, userId, NAVIGATION, menu(item.id));
    for (const { id } of pages) await write(db, userId, id, layout);
    const { given, sent } = listened(await w.contextOf(w.owner));
    vi.mocked(mustStay).mockClear();
    const answer = await loadPersonal(given, app);
    expect(Object.keys(answer?.layouts ?? {})).toHaveLength(20);
    expect(onTable(sent)).toHaveLength(1);
    expect(mustStay).toHaveBeenCalledTimes(1);
    expect(mustStay).toHaveBeenCalledWith(app, []);
    expect(reconcileLayout).toHaveBeenCalledTimes(20);
  });

  it('cost 3: a part that is switched off does none of it', async () => {
    const { userId } = w.owner;
    await write(db, userId, NAVIGATION, menu(item.id));
    const without = (given: TenantContext, off: readonly string[]) => ({
      ...given,
      features: given.features.filter((key) => !off.some((part) => key === `personal.${part}`)),
    });
    /** What a start of the app does with the features `off`: statements on the table, sets, cuttings. */
    const does = async (off: readonly string[] = []) => {
      const { given, sent } = listened(without(await w.contextOf(w.owner), off));
      vi.mocked(mustStay).mockClear();
      vi.mocked(reconcileLayout).mockClear();
      const answer = await loadPersonal(given as RequestContext, config);
      expect(answer?.layouts ?? {}).toEqual(
        vi.mocked(reconcileLayout).mock.calls.length > 0 ? { [NAVIGATION]: menu(item.id) } : {},
      );
      const calls = [mustStay, reconcileLayout].map((fn) => vi.mocked(fn).mock.calls.length);
      return { answered: answer !== undefined, did: [onTable(sent).length, ...calls] };
    };
    expect(await does()).toEqual({ answered: true, did: [1, 1, 1] });
    // All of it off, or the member in `off_for`: no answer, and nothing done for one.
    const nothing = { answered: false, did: [0, 0, 0] };
    expect(await does(PARTS)).toEqual(nothing);
    usePersonalSwitch({ layout: false, fields: false, pages: false, share: false });
    expect(await does()).toEqual(nothing);
    usePersonalSwitch(null);
    await setPersonal(db, PERSONAL_OFF_FOR, [userId]);
    expect(await does().finally(() => setPersonal(db, PERSONAL_OFF_FOR, []))).toEqual(nothing);
    // The part alone off, in each of the three ways: the answer still says what must stay.
    const alone = { answered: true, did: [0, 1, 0] };
    expect(await does(['layout'])).toEqual(alone);
    usePersonalSwitch({ ...ALL_ON, layout: false });
    expect(await does()).toEqual(alone);
    usePersonalSwitch(null);
    await setPersonal(db, PERSONAL_LAYOUT, false);
    expect(await does().finally(() => setPersonal(db, PERSONAL_LAYOUT, true))).toEqual(alone);
  });
});

describe('the statements on the table', () => {
  let t: SweepTenant;
  let db: TenantDb;
  let user: string;
  /** Somebody of the same workspace with a row of the same target, which no case may touch. */
  let colleague: string;
  const theirs = { [NAVIGATION]: [menu('theirs'), null, 1] };
  beforeAll(async () => {
    t = await sweepTenant({ setUp: false });
    ({ db } = t);
  }, 60_000);
  beforeEach(async () => {
    [user, colleague] = [newId(), newId()];
    await write(db, colleague, NAVIGATION, menu('theirs'));
  });
  afterEach(async () => {
    expect(await rowsOf(db, colleague)).toEqual(theirs);
    expect(await userRow(db, colleague)).toEqual({ layout: true, gone: null });
  });

  /** One batch of the forgetting, through the part. */
  const ownBatch = (of: string) => ownChange(db, of, (tx, who) => layoutPart.forget(tx, who));
  /** What a refused change threw. */
  const refusal = (change: Promise<unknown>) =>
    change.then(
      () => 'accepted',
      (error: { name: string; code: string; issues: unknown }) => [error.name, error.issues],
    );
  const tooLarge = (path: string) => ['ValidationError', [{ path, code: 'too_large' }]];

  it('store 1: the first change makes the row with nothing before it, and the mark', async () => {
    expect(await userRow(db, user)).toBeNull();
    const lock = (tx: TenantWriteTx, who: PersonalUser) => lockLayout(tx, who, NAVIGATION);
    expect(await ownChange(db, user, lock)).toBeNull();
    await write(db, user, NAVIGATION, menu('a'));
    expect(await rowsOf(db, user)).toEqual({ [NAVIGATION]: [menu('a'), null, 1] });
    expect(await userRow(db, user)).toEqual({ layout: true, gone: null });
    expect(await ownChange(db, user, lock)).toEqual({ layout: menu('a'), previous: null });
  });

  it('store 2: a second change keeps the one before it, target by target', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    await write(db, user, 'page', menu('p'));
    await write(db, user, NAVIGATION, menu('b'));
    await write(db, user, NAVIGATION, menu('c'));
    expect(await rowsOf(db, user)).toEqual({
      [NAVIGATION]: [menu('c'), menu('b'), 3],
      page: [menu('p'), null, 1],
    });
    const who = personalUser(t.tenantId, user);
    expect(await db.read((tx) => readLayouts(tx, who))).toEqual([
      { target: NAVIGATION, layout: menu('c') },
      { target: 'page', layout: menu('p') },
    ]);
    expect(await ownChange(db, user, (tx) => lockLayout(tx, who, NAVIGATION))).toEqual({
      ...{ layout: menu('c'), previous: menu('b') },
    });
  });

  it('store 3: a layout equal to the stored one writes nothing, so undo keeps where it goes back to', async () => {
    const two = { root: order('a'), other: hide('b') };
    await write(db, user, NAVIGATION, menu('before'));
    await write(db, user, NAVIGATION, two);
    const stored = { [NAVIGATION]: [two, menu('before'), 2] };
    // The order of the containers says nothing.
    for (const same of [two, { other: hide('b'), root: order('a') }]) {
      await write(db, user, NAVIGATION, same);
      expect(await rowsOf(db, user)).toEqual(stored);
    }
  });

  it('store 4: undo changes the two places, and undone again it is as before', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    await write(db, user, NAVIGATION, menu('b'));
    await write(db, user, 'page', menu('p'));
    expect(await swap(db, user, NAVIGATION)).toEqual(menu('a'));
    const page = [menu('p'), null, 1];
    expect(await rowsOf(db, user)).toEqual({ [NAVIGATION]: [menu('a'), menu('b'), 3], page });
    expect(await swap(db, user, NAVIGATION)).toEqual(menu('b'));
    expect(await rowsOf(db, user)).toEqual({ [NAVIGATION]: [menu('b'), menu('a'), 4], page });
  });

  it('store 5: undo of the first change is the company’s order, and nothing without a row', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    expect(await swap(db, user, NAVIGATION)).toEqual({});
    expect(await rowsOf(db, user)).toEqual({ [NAVIGATION]: [{}, menu('a'), 2] });
    expect(await swap(db, user, NAVIGATION)).toEqual(menu('a'));
    expect(await rowsOf(db, user)).toEqual({ [NAVIGATION]: [menu('a'), {}, 3] });
    expect(await swap(db, user, 'page')).toBeNull();
    expect(Object.keys(await rowsOf(db, user))).toEqual([NAVIGATION]);
  });

  it('store 6: a reset of one target leaves the others and the mark', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    await write(db, user, 'page', menu('p'));
    expect(await drop(db, user, NAVIGATION)).toBe(1);
    expect(await rowsOf(db, user)).toEqual({ page: [menu('p'), null, 1] });
    expect(await userRow(db, user)).toEqual({ layout: true, gone: null });
    // The last one takes the mark along, although the colleague still has a row.
    expect(await drop(db, user, 'page')).toBe(1);
    expect(await userRow(db, user)).toEqual({ layout: false, gone: null });
  });

  it('store 7: a reset of all takes every row and the mark, and leaves the marks of other parts', async () => {
    await mark(db, user, { pages: true });
    for (const target of [NAVIGATION, 'one', 'two']) await write(db, user, target, menu('a'));
    expect(await drop(db, user, null)).toBe(3);
    expect(await rowsOf(db, user)).toEqual({});
    expect(await userRow(db, user)).toEqual({ layout: false, gone: null });
    const own = ownRows('personal_users', personalUser(t.tenantId, user));
    const [row] = await db.read((tx) =>
      tx.query(`select has_pages from tenant.personal_users where ${own.text}`, [...own.params]),
    );
    expect(row).toEqual({ has_pages: true });
  });

  it('store 8: a reset sends the same writing statements whether or not there was something', async () => {
    const reset = (target: string | null) =>
      sentBy(db, user, (tx, who) => dropLayouts(tx, who, target));
    for (const target of [null, NAVIGATION]) {
      const without = await reset(target);
      await write(db, user, NAVIGATION, menu('a'));
      const sent = await reset(target);
      expect(await rowsOf(db, user)).toEqual({});
      expect(sent).toEqual(without);
      expect(sent.filter(isWrite).map((text) => text.split(' ').slice(0, 3).join(' '))).toEqual([
        'insert into tenant.personal_users',
        'delete from tenant.personal_layouts',
        'update tenant.personal_users as',
      ]);
    }
  });

  it('store 9: the first write of each function is the mark', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    const functions = {
      lock: (tx: TenantWriteTx, who: PersonalUser) => lockLayout(tx, who, NAVIGATION),
      write: (tx: TenantWriteTx, who: PersonalUser) => writeLayout(tx, who, NAVIGATION, menu('b')),
      swap: (tx: TenantWriteTx, who: PersonalUser) => swapLayout(tx, who, NAVIGATION),
      drop: (tx: TenantWriteTx, who: PersonalUser) => dropLayouts(tx, who, null),
    };
    for (const [name, run] of Object.entries(functions)) {
      const [first, ...rest] = await sentBy(db, user, run);
      // Before any reading too: what is read behind the lock nobody changes meanwhile.
      expect(first, name).toMatch(/^insert into tenant\.personal_users as mine /);
      expect(rest.join('\n'), name).toContain('tenant.personal_layouts');
      expect(rest.join('\n'), name).not.toContain('insert into tenant.personal_users');
    }
  });

  it('forget 1: everything of the user goes, with the row that says so', async () => {
    for (const target of [NAVIGATION, 'one', 'two']) await write(db, user, target, menu('a'));
    await forgetPersonal(t.tenantId, user);
    expect(await rowsOf(db, user)).toEqual({});
    expect(await userRow(db, user)).toBeNull();
  });

  it('forget 2: a batch takes 500 rows and says how many it read and deleted', async () => {
    await putMany(db, user, 2 * batchRows + 7);
    const batches = [];
    for (let i = 0; i < 4; i++) batches.push(await ownBatch(user));
    expect(batches).toEqual([batchRows, batchRows, 7, 0].map((read) => ({ read, deleted: read })));
    expect(await rowsOf(db, user)).toEqual({});
  });

  it('forget 3: a colleague keeps their rows, also when they have more than the user', async () => {
    const other = newId();
    await putMany(db, other, 3);
    await write(db, user, NAVIGATION, menu('a'));
    expect(await ownBatch(user)).toEqual({ read: 1, deleted: 1 });
    expect(await ownBatch(user)).toEqual({ read: 0, deleted: 0 });
    expect(Object.keys(await rowsOf(db, other))).toHaveLength(3);
  });

  it('forget 4: it may run twice, and for somebody who never had anything', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    for (const who of [user, user, newId()]) {
      await forgetPersonal(t.tenantId, who);
      expect(await rowsOf(db, who)).toEqual({});
      expect(await userRow(db, who)).toBeNull();
    }
  });

  it('forget 5: a batch leaves the date from which a leaver is counted', async () => {
    await write(db, user, NAVIGATION, menu('a'));
    await asOwner(
      db,
      user,
      `update tenant.personal_users set gone_since = '2026-01-01T00:00:00Z'
        where tenant_id = $1::uuid and user_id = $2::uuid`,
    );
    const before = await userRow(db, user);
    expect(before?.gone).toMatch(/^2026-01-01/);
    expect(await ownBatch(user)).toEqual({ read: 1, deleted: 1 });
    expect(await userRow(db, user)).toEqual(before);
  });

  it('forget 6: no row that says somebody has a layer appears for whoever had none', async () => {
    await putMany(db, user, 2);
    expect(await userRow(db, user)).toBeNull();
    expect(await ownBatch(user)).toEqual({ read: 2, deleted: 2 });
    expect(await ownBatch(user)).toEqual({ read: 0, deleted: 0 });
    expect(await userRow(db, user)).toBeNull();
  });

  it('limits 1: a user may arrange 200 targets, however many a colleague has', async () => {
    await putMany(db, newId(), layoutTargets);
    await putMany(db, user, layoutTargets - 1);
    await write(db, user, NAVIGATION, menu('a'));
    expect(Object.keys(await rowsOf(db, user))).toHaveLength(200);
  });

  it('limits 2: the 201st is refused and nothing of it stays; one of the 200 can still be changed', async () => {
    await putMany(db, user, layoutTargets);
    expect(await refusal(write(db, user, NAVIGATION, menu('a')))).toEqual(tooLarge('target'));
    expect(Object.keys(await rowsOf(db, user))).toHaveLength(200);
    // The mark went back too.
    expect(await userRow(db, user)).toBeNull();
    await write(db, user, 'page 1', menu('a'));
    expect((await rowsOf(db, user))['page 1']).toEqual([menu('a'), {}, 2]);
  });

  it('limits 3: 64 kB of all layouts together, in bytes and not in letters', async () => {
    await putRow(db, newId(), NAVIGATION, sized(60 * KB));
    await write(db, user, NAVIGATION, sized(layoutBytes - 101, 'é'));
    await write(db, user, 'page', sized(101));
    const before = await rowsOf(db, user);
    expect(await refusal(write(db, user, 'page', sized(102)))).toEqual(tooLarge('ops'));
    expect(await refusal(write(db, user, 'other', sized(100)))).toEqual(tooLarge('ops'));
    expect(await rowsOf(db, user)).toEqual(before);
    // The same check behind an undo: here of a row nothing of the product wrote.
    await putRow(db, user, 'page', sized(200));
    expect(await refusal(swap(db, user, 'page'))).toEqual(tooLarge('ops'));
    expect((await rowsOf(db, user)).page).toEqual([sized(200), null, 1]);
  });

  it('limits 4: of two requests at once the second is counted behind the first', async () => {
    await putMany(db, user, layoutTargets - 1);
    await mark(db, user, { layout: true });
    let second: Promise<unknown> | undefined;
    await ownChange(db, user, async (tx, who) => {
      await writeLayout(tx, who, 'first', menu('a'));
      const [me] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      second = refusal(write(db, user, 'second', menu('b')));
      await withConn('migrator', 'tenant', (look) =>
        pollUntil(
          async () =>
            (
              await look.query(
                'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
                [me?.pid],
              )
            ).length > 0,
        ),
      );
    });
    expect(await second).toEqual(tooLarge('target'));
    const targets = Object.keys(await rowsOf(db, user));
    expect(targets).toHaveLength(200);
    expect(targets).toContain('first');
  });

  it('limits 5: the layout before counts when it is the larger one, so no undo passes the limit', async () => {
    await write(db, user, NAVIGATION, sized(40 * KB));
    await write(db, user, NAVIGATION, menu('small'));
    expect(await refusal(write(db, user, 'page', sized(24 * KB + 1)))).toEqual(tooLarge('ops'));
    await write(db, user, 'page', sized(24 * KB));
    await write(db, user, 'page', menu('small'));
    expect(await swap(db, user, NAVIGATION)).toEqual(sized(40 * KB));
    expect(await swap(db, user, 'page')).toEqual(sized(24 * KB));
    const bytes = Object.values(await rowsOf(db, user)).map(([layout]) =>
      Buffer.byteLength(JSON.stringify(layout)),
    );
    expect(bytes.reduce((a, b) => a + b, 0)).toBe(layoutBytes);
  });

  it('limits 6: 60 kB on a page, then little there, then 60 kB on another page: the last is refused', async () => {
    await write(db, user, 'one', sized(60 * KB));
    await write(db, user, 'one', menu('small'));
    expect(await refusal(write(db, user, 'two', sized(60 * KB)))).toEqual(tooLarge('ops'));
    // Once more changed, the large one is behind it, and there is room.
    await write(db, user, 'one', menu('smaller'));
    await write(db, user, 'two', sized(60 * KB));
    expect(Object.keys(await rowsOf(db, user)).sort()).toEqual(['one', 'two']);
  });

  it('limits 7: whoever is at the limit can always make a layout smaller', async () => {
    await write(db, user, 'one', sized(layoutBytes - 2 * KB));
    await write(db, user, 'two', sized(2 * KB));
    await write(db, user, 'two', sized(2 * KB - 1));
    await write(db, user, 'one', sized(KB));
    expect(await rowsOf(db, user)).toMatchObject({
      one: [sized(KB), expect.anything(), 2],
      two: [expect.anything(), sized(2 * KB), 2],
    });
  });
});
