// `personal.layout.change`, `.undo` and `.reset` (TUP1S06; autobuild/SPEC.md Q47.108): how they
// behave, and the attacks of docs/design/part-47.md section 9 by their numbers there. Every call
// goes over HTTP, with real sessions. What the operations do to a layout is
// packages/config/test/personal-*; what the statements write is layout-part.test.ts; that nobody
// else reaches the rows is matrix.test.ts.
import { readdir, readFile } from 'node:fs/promises';
import { PERSONAL_LIMITS, type PersonalLayout, type PersonalOp } from '@erp/config';
import { applyDraftOps, publish } from '@erp/config/server';
import {
  AUDIT_LOG_SOURCE,
  getTenantDb,
  markPersonal,
  OUTBOX_SOURCE,
  type PersonalUser,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessDigest } from '../../src/ai/access.ts';
import { permissionsVersion } from '../../src/context.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { dropLayouts, NAVIGATION } from '../../src/personal/layouts.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from '../../src/personal/parts.ts';
import { PERSONAL_KEEP_VISIBLE } from '../../src/personal/settings.ts';
import { signInAs } from '../../src/testing.ts';
import { webhookEvents } from '../../src/webhooks/events.ts';
import { objectOf, ROLE_IDS } from '../procedures/support.ts';
import { asMigrator } from '../settings-module/fixtures.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { rows as layoutMatrix } from './rows/TUP1.ts';
import {
  columnListsOf,
  createPersonalWorld,
  layoutRows,
  mark,
  marksOf,
  ownChange,
  type PageList,
  type Person,
  type PersonalWorld,
  PREVIEWS,
  setLayout,
  setPersonal,
} from './support.ts';
import { emptyPart } from './sweep-support.ts';

afterAll(removeSupportStaff);
afterEach(() => {
  vi.restoreAllMocks();
});

const actor = { userId: null, staffId: null, requestId: 'layout-tests' };
const navItem = (key: string) => objectOf('nav_item', key).id;
const pageId = (key: string) => objectOf('page', key).id;
/** Menu entries: three of the top, a group in the group `SALES`, and the two pages in that. */
const [TODAY, TASKS, NOTES] = ['nav_today', 'nav_tasks', 'nav_notes'].map(navItem) as [
  string,
  string,
  string,
];
const [SALES, DEALS, BOARD, LIST] = [
  'nav_sales',
  'nav_deals',
  'nav_deals_board',
  'nav_deals_list',
].map(navItem) as [string, string, string, string];
/** The entry of the menu and the page only the role `admin` has. */
const SETTINGS = navItem('nav_settings');
const WORKSPACE = pageId('workspace');
const DASHBOARD = pageId('dashboard');

const hide = (container: string, id: string): PersonalOp => ({ op: 'hide', container, id });
const show = (container: string, id: string): PersonalOp => ({ op: 'show', container, id });
const place = (container: string, id: string, after: string | null): PersonalOp => ({
  ...{ op: 'place', container, id, after },
});
const hidden = (...ids: string[]) => ({ order: [], hidden: ids.sort() });

let w: PersonalWorld;
let db: TenantDb;
let me: Person;
/** A member whose roles the cases change: `sales` at the start of each. */
let mover: Person;
/** A page of the stranger's workspace alone. */
const theirPage = newId();
/** Two pages of the app with a list of columns. */
let list: PageList;
let other: PageList;
/** The blocks of the dashboard: the key of their list, and their ids. */
let blocks: { key: string; ids: string[] };

const roles = (...of: (keyof typeof ROLE_IDS)[]) =>
  setUserRoles(
    db,
    actor,
    mover.userId,
    of.map((role) => ROLE_IDS[role]),
  );

beforeAll(async () => {
  w = await createPersonalWorld();
  ({ db } = w.a);
  me = w.owner;
  const { sales } = w.a.members;
  mover = { ...me, userId: sales.userId, cookie: sales.session.cookie };
  const theirs = getTenantDb(w.stranger.tenantId);
  const draft = await applyDraftOps(theirs, actor, {
    expectedRev: 0,
    ops: [
      {
        op: 'add',
        object: {
          id: theirPage,
          kind: 'page',
          key: 'x_theirs',
          body: {
            title: { en: 'Theirs' },
            params: [],
            vars: [],
            root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Theirs' } } },
          },
        },
      },
    ],
  });
  await publish(theirs, actor, { baseVersion: 1, expectedRev: draft.rev });
  const { config } = await w.contextOf(me);
  [list, other] = columnListsOf(config) as [PageList, PageList];
  const root = config.pages.find(({ id }) => id === DASHBOARD)?.root;
  const lists = Object.entries({ children: root?.children ?? [], ...root?.slots });
  const [name, held] = lists.find(([, all]) => all.length > 3) as (typeof lists)[number];
  blocks = { key: `${root?.id}/${name}`, ids: held.map(({ id }) => id) };
}, 240_000);

beforeEach(async () => {
  for (const { userId } of [me, w.colleague, mover]) await setLayout(db, userId, null, null);
  await roles('sales');
});

// ---------- calls and what they leave ----------

type Answer = { status: number; data: { layout: PersonalLayout } & Record<string, unknown> };
type Headers = Readonly<Record<string, string>>;
const change = (who: Person, target: string, ops: unknown, headers?: Headers) =>
  w.call(who, 'personal.layout.change', { target, ops }, headers) as Promise<Answer>;
const undo = (who: Person, target: string, headers?: Headers) =>
  w.call(who, 'personal.layout.undo', { target }, headers) as Promise<Answer>;
const reset = (who: Person, target: string | null, headers?: Headers) =>
  w.call(who, 'personal.layout.reset', { target }, headers) as Promise<Answer>;
const ok = (layout: PersonalLayout) => ({ status: 200, data: { layout } });
/** The one issue of a refused change; anything else as it came. */
const issueOf = ({ status, data }: Answer) => {
  const { issues } = (data.data ?? {}) as { issues?: { path: string; code: string }[] };
  return status === 422 && issues?.length === 1 ? issues[0] : { status, data };
};
const refusal = (code: string, path = 'ops') => ({ path, code });
/** What the start of the app tells of the user's arrangement. */
const told = async (who: Person) => {
  const { data } = await w.call(who, 'config.resolved');
  return (data as { personal: { layouts: Record<string, PersonalLayout> } }).personal.layouts;
};
const rows = (who: Person) => layoutRows(db, who.userId);

/** Everything a change of a user leaves in the workspace beside its rows, oldest first. */
async function traces({ tenantId, userId }: Person) {
  const read = (text: string) =>
    asMigrator<Record<string, unknown>>(tenantId, text, [tenantId, userId]);
  return {
    audit: await read(
      `select a.object_kind, a.object_id, a.detail, a.actor_user_id::text from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.object_id = $2::text
          and a.action = 'personal.changed' order by a.id`,
    ),
    events: await read(
      `select o.topic, o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.payload->>'userId' = $2::text order by o.id`,
    ),
    feed: await read(
      `select subject, user_id::text, type_id, record_id, kind, version from tenant.change_log
        where tenant_id = $1::uuid and user_id = $2::uuid order by id`,
    ),
  };
}
/** Runs `run`, which must leave no trace, row or mark of the user. */
async function leavesNothing<T>(who: Person, run: () => Promise<T>): Promise<T> {
  const look = async () => ({
    ...{ traces: await traces(who), rows: await rows(who), marks: await marksOf(db, who.userId) },
  });
  const before = await look();
  const answer = await run();
  expect(await look()).toEqual(before);
  return answer;
}

/** The parts `fields` and `pages` answer what `of` gives for a user, as TUP2 and TUP3 will. */
async function withOwnThings(
  of: (userId: string) => { fields?: { id: string; typeId: string }[]; pages?: { id: string }[] },
  run: () => Promise<void>,
): Promise<void> {
  const parts = (['fields', 'pages'] as const).map(
    (key) => PERSONAL_PARTS.find((part) => part.key === key) as PersonalPartEntry,
  );
  const before = parts.map(({ load, own }) => ({ load, own }));
  // As the start of the app tells them.
  const whole = {
    fields: ({ fields = [] }: ReturnType<typeof of>) =>
      fields.map((field) => ({ ...field, label: 'Mine', type: 'text', options: [], position: 1 })),
    pages: ({ pages = [] }: ReturnType<typeof of>) =>
      pages.map((page) => ({ ...page, title: 'Mine', position: 1 })),
  };
  for (const part of parts) {
    const key = part.key as 'fields' | 'pages';
    part.load = async (_tx, who) => whole[key](of(who.userId));
    part.own = (loaded) => ({ [key]: loaded });
  }
  for (const { userId } of [me, w.colleague]) await mark(db, userId, { fields: true, pages: true });
  try {
    await run();
  } finally {
    for (const [i, part] of parts.entries()) Object.assign(part, before[i]);
    for (const { userId } of [me, w.colleague]) {
      await mark(db, userId, { fields: false, pages: false });
    }
  }
}

/** Waits until `count` sessions wait for the one with this process id. */
const waitingFor = (pid: number, count = 1) =>
  withConn('migrator', 'tenant', (look) =>
    pollUntil(async () => {
      // One may wait for another that waits for this one.
      const found = await look.query(
        `with recursive held as (
           select $1::int as pid
           union select a.pid from pg_stat_activity a join held h on h.pid = any(pg_blocking_pids(a.pid)))
         select pid from held`,
        [pid],
      );
      return found.length > count;
    }),
  );

/** Starts `run` while a change of the user, which `first` makes, holds the lock of their row. */
async function behind<T>(
  who: Person,
  first: (tx: TenantWriteTx, user: PersonalUser) => Promise<unknown>,
  run: () => Promise<T>[],
): Promise<T[]> {
  let started: Promise<T[]> | undefined;
  await ownChange(db, who.userId, async (tx, user) => {
    await first(tx, user);
    const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    const calls = run();
    started = Promise.all(calls);
    await waitingFor(own?.pid as number, calls.length);
  });
  return started as Promise<T[]>;
}

// ---------- the behaviour ----------

describe('change', () => {
  it('change 1: the menu is ordered and an entry hidden, and the start of the app tells the same', async () => {
    const answer = await change(me, NAVIGATION, [
      place('root', NOTES, null),
      hide('root', TASKS),
      hide(DEALS, LIST),
    ]);
    const { root, ...rest } = answer.data.layout;
    expect(answer.status).toBe(200);
    expect(root?.order[0]).toBe(NOTES);
    expect(root?.hidden).toEqual([TASKS]);
    expect(rest).toEqual({ [DEALS]: hidden(LIST) });
    expect(await told(me)).toEqual({ [NAVIGATION]: answer.data.layout });
    expect(await rows(me)).toEqual({
      [NAVIGATION]: { layout: answer.data.layout, previous: null, version: 1 },
    });
    expect(await marksOf(db, me.userId)).toMatchObject({ layout: true });
  });

  it('change 2: the blocks and the columns of a page', async () => {
    const [first, second] = blocks.ids as [string, string];
    const answer = await change(me, DASHBOARD, [
      hide(blocks.key, first),
      place(blocks.key, second, null),
      show(blocks.key, first),
      hide(blocks.key, second),
    ]);
    const others = blocks.ids.filter((id) => id !== second);
    expect(answer).toEqual(ok({ [blocks.key]: { order: [second, ...others], hidden: [second] } }));
    const column = list.ids[1] as string;
    const columns = { [list.key]: hidden(column) };
    expect(await change(me, list.page, [hide(list.key, column)])).toEqual(ok(columns));
    expect(await told(me)).toEqual({ [DASHBOARD]: answer.data.layout, [list.page]: columns });
  });

  it('change 3: a second change goes on from the first, and keeps it for the undo', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    const both = { root: hidden(TASKS, NOTES) };
    expect(await change(me, NAVIGATION, [hide('root', NOTES)])).toEqual(ok(both));
    expect(await rows(me)).toEqual({
      [NAVIGATION]: { layout: both, previous: { root: hidden(TASKS) }, version: 2 },
    });
  });

  it('change 4: the same request twice gives the same, and undo still goes back to before both', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    const ops = [place('root', NOTES, TODAY), hide('root', TODAY)];
    const once = await change(me, NAVIGATION, ops);
    const stored = await rows(me);
    expect(await change(me, NAVIGATION, ops)).toEqual(once);
    expect(await rows(me)).toEqual(stored);
    expect(await undo(me, NAVIGATION)).toEqual(ok({ root: hidden(TASKS) }));
  });

  it('change 5: a page that never was and one of another role are answered alike', async () => {
    await leavesNothing(mover, async () => {
      const [never, admins] = [
        await change(mover, newId(), [hide('root', TASKS)]),
        await change(mover, WORKSPACE, [hide('root', TASKS)]),
      ];
      expect(never.status).toBe(404);
      expect(admins).toEqual(never);
    });
    // The control: with the role it is a page of theirs, on which there is no such list.
    await roles('admin');
    expect(issueOf(await change(mover, WORKSPACE, [hide('root', TASKS)]))).toEqual(
      refusal('unknown_id'),
    );
  });

  it('change 6: an operation that cannot be is told by its code, without an id, and nothing of the request stays', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    const last = [...list.ids];
    for (const [code, target, ops] of [
      ['unknown_id', NAVIGATION, [hide('root', NOTES), hide('root', newId())]],
      ['not_here', NAVIGATION, [hide('root', NOTES), hide('root', DEALS)]],
      ['must_stay', list.page, last.map((id) => hide(list.key, id))],
    ] as const) {
      const answer = await leavesNothing(me, () => change(me, target, ops));
      expect(issueOf(answer)).toEqual(refusal(code));
      expect(JSON.stringify(answer)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    }
    expect(await told(me)).toEqual({ [NAVIGATION]: { root: hidden(TASKS) } });
  });

  it('change 7: an own page and an own field of the user can be placed', async () => {
    const context = await w.contextOf(me);
    const page = { id: newId() };
    const nodes = context.config.pages.filter(({ id }) => id === list.page);
    const typeId = JSON.stringify(nodes).match(/"typeId":"([^"]+)"/)?.[1] as string;
    const field = { id: newId(), typeId };
    await withOwnThings(
      (userId) => (userId === me.userId ? { fields: [field], pages: [page] } : {}),
      async () => {
        const menu = await change(me, NAVIGATION, [place('root', page.id, TODAY)]);
        const order = menu.data.layout.root?.order ?? [];
        expect(order.indexOf(page.id)).toBe(order.indexOf(TODAY) + 1);
        const columns = await change(me, list.page, [
          place(list.key, field.id, list.ids[0] as string),
        ]);
        expect(columns.data.layout[list.key]?.order.slice(0, 2)).toEqual([list.ids[0], field.id]);
        // The undo and the start of the app know them too.
        await change(me, NAVIGATION, [hide('root', TASKS)]);
        expect((await undo(me, NAVIGATION)).data.layout).toEqual(menu.data.layout);
        expect((await told(me))[NAVIGATION]).toEqual(menu.data.layout);
      },
    );
    // Without them, what named them is cut from the answer.
    const { root } = (await change(me, NAVIGATION, [hide('root', NOTES)])).data.layout;
    expect(root?.order).not.toContain(page.id);
  });

  it('change 8: 51 operations are refused, none too, and an operation behind an id a later one places', async () => {
    const ops = Array.from({ length: 50 }, (_, i) =>
      i % 2 === 0 ? hide('root', TASKS) : show('root', TASKS),
    );
    // The schema of the input refuses, before the handler.
    const refused = { status: 400, data: { code: 'BAD_REQUEST' } };
    const [behindLater, inOrder] = [
      [place('root', TASKS, NOTES), place('root', NOTES, null)],
      [place('root', NOTES, null), place('root', TASKS, NOTES)],
    ];
    await leavesNothing(me, async () => {
      for (const wrong of [[...ops, hide('root', NOTES)], [], behindLater]) {
        expect(await change(me, NAVIGATION, wrong)).toMatchObject(refused);
      }
    });
    expect((await change(me, NAVIGATION, ops)).status).toBe(200);
    expect((await change(me, NAVIGATION, inOrder)).status).toBe(200);
  });
});

describe('undo', () => {
  it('undo 1: the first change goes back to the order of the company', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    expect(await undo(me, NAVIGATION)).toEqual(ok({}));
    expect(await told(me)).toEqual({});
  });

  it('undo 2: undone twice it is where it began, and other targets are left alone', async () => {
    const page = { [list.key]: hidden(list.ids[0] as string) };
    await change(me, list.page, [hide(list.key, list.ids[0] as string)]);
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    await change(me, NAVIGATION, [hide('root', NOTES)]);
    expect(await undo(me, NAVIGATION)).toEqual(ok({ root: hidden(TASKS) }));
    expect(await undo(me, NAVIGATION)).toEqual(ok({ root: hidden(TASKS, NOTES) }));
    expect((await told(me))[list.page]).toEqual(page);
  });

  it('undo 3: without an arrangement nothing is written: no audit row, no event, no mark', async () => {
    await asMigrator(me.tenantId, 'delete from tenant.personal_users where tenant_id = $1::uuid', [
      me.tenantId,
    ]);
    expect(await leavesNothing(me, () => undo(me, NAVIGATION))).toEqual(ok({}));
    expect(await marksOf(db, me.userId)).toBeNull();
    // It only looks: it does not wait for a change of the same user that is under way.
    await ownChange(db, me.userId, async (tx, user) => {
      await dropLayouts(tx, user, null);
      expect(await undo(me, NAVIGATION)).toEqual(ok({}));
    });
    // Nor for a target beside one that is arranged.
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    expect(await leavesNothing(me, () => undo(me, list.page))).toEqual(ok({}));
  });

  it('undo 4: the arrangement went between the look and the lock: the transaction goes back whole', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    const before = await traces(me);
    const [answer] = await behind(
      me,
      (tx, user) => dropLayouts(tx, user, NAVIGATION),
      () => [undo(me, NAVIGATION)],
    );
    expect(answer).toEqual(ok({}));
    expect(await rows(me)).toEqual({});
    // As the reset left it: the undo set the mark, and took it back.
    expect(await marksOf(db, me.userId)).toMatchObject({ layout: false });
    // One row, that of the change it waited for.
    expect((await traces(me)).audit).toHaveLength(before.audit.length + 1);
    expect((await traces(me)).events).toHaveLength(before.events.length + 1);
  });

  it('undo 5: a page that left the user’s app is as without an arrangement, and its row stays as it is', async () => {
    await roles('admin');
    const layout = { [`${WORKSPACE}/x`]: hidden('a') };
    await setLayout(db, mover.userId, WORKSPACE, layout);
    await roles('sales');
    expect(await leavesNothing(mover, () => undo(mover, WORKSPACE))).toEqual(ok({}));
    expect(await rows(mover)).toEqual({ [WORKSPACE]: { layout, previous: null, version: 1 } });
  });

  it('undo 6: what comes back is cut to the app the user has now', async () => {
    await roles('admin');
    await change(mover, NAVIGATION, [hide('root', SETTINGS), hide('root', TASKS)]);
    await change(mover, NAVIGATION, [hide('root', NOTES)]);
    await roles('sales');
    expect(await undo(mover, NAVIGATION)).toEqual(ok({ root: hidden(TASKS) }));
    // Kept, for the day they hold the role again.
    expect((await rows(mover))[NAVIGATION]?.layout).toEqual({ root: hidden(SETTINGS, TASKS) });
  });
});

describe('reset', () => {
  const arrange = async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    for (const { page, key, ids } of [list, other]) {
      expect((await change(me, page, [hide(key, ids[0] as string)])).status).toBe(200);
    }
  };

  it('reset 1: one target goes, the others stay', async () => {
    await arrange();
    expect(await reset(me, list.page)).toEqual(ok({}));
    expect(Object.keys(await told(me)).sort()).toEqual([NAVIGATION, other.page].sort());
    expect(await marksOf(db, me.userId)).toMatchObject({ layout: true });
  });

  it('reset 2: with null everything goes, and nothing of a colleague', async () => {
    await arrange();
    await change(w.colleague, NAVIGATION, [hide('root', NOTES)]);
    expect(await reset(me, null)).toEqual(ok({}));
    expect(await rows(me)).toEqual({});
    expect(await marksOf(db, me.userId)).toMatchObject({ layout: false });
    expect(await told(w.colleague)).toEqual({ [NAVIGATION]: { root: hidden(NOTES) } });
  });

  it('reset 3: where there is nothing the answer is the same, and so is what it leaves in the log', async () => {
    const left = async (target: string | null) => {
      const before = await traces(me);
      const answer = await reset(me, target);
      const after = await traces(me);
      return {
        answer,
        audit: after.audit.slice(before.audit.length),
        events: after.events.slice(before.events.length),
        feed: after.feed.slice(before.feed.length),
      };
    };
    for (const target of [NAVIGATION, null]) {
      await change(me, NAVIGATION, [hide('root', TASKS)]);
      const something = await left(target);
      expect(something.answer).toEqual(ok({}));
      expect(await left(target)).toEqual(something);
    }
    expect(await reset(me, newId())).toEqual(ok({}));
  });

  it('reset 4: a page that left the user’s app can be reset, and not changed', async () => {
    await roles('admin');
    await setLayout(db, mover.userId, WORKSPACE, { [`${WORKSPACE}/x`]: hidden('a') });
    await roles('sales');
    expect((await change(mover, WORKSPACE, [hide('root', TASKS)])).status).toBe(404);
    expect(Object.keys(await rows(mover))).toEqual([WORKSPACE]);
    expect(await reset(mover, WORKSPACE)).toEqual(ok({}));
    expect(await rows(mover)).toEqual({});
  });

  it('reset 5: an undo after it finds nothing', async () => {
    await arrange();
    await reset(me, NAVIGATION);
    expect(await leavesNothing(me, () => undo(me, NAVIGATION))).toEqual(ok({}));
    await reset(me, null);
    expect(await leavesNothing(me, () => undo(me, list.page))).toEqual(ok({}));
  });
});

describe('at the same time', () => {
  it('race 1: two changes of one user at once both stand', async () => {
    await change(me, NAVIGATION, [hide('root', TODAY)]);
    const answers = await behind(
      me,
      (tx, user) => markPersonal(tx, user, 'layout', true),
      () => [
        change(me, NAVIGATION, [hide('root', TASKS)]),
        change(me, NAVIGATION, [hide('root', NOTES)]),
      ],
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect(await told(me)).toEqual({ [NAVIGATION]: { root: hidden(TODAY, TASKS, NOTES) } });
    expect((await rows(me))[NAVIGATION]?.version).toBe(3);
  });

  it('race 2: beside a forgetting no row is left that nothing leads to', async () => {
    const { userId, tenantId } = me;
    // After its last empty reading, and before it deletes the row of the user: gone with it.
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    let made: Answer | undefined;
    await forgetPersonal(tenantId, userId, {
      beforeLast: async () => {
        made ??= await change(me, NAVIGATION, [hide('root', NOTES)]);
      },
    });
    expect(made?.status).toBe(200);
    expect(await rows(me)).toEqual({});
    expect(await marksOf(db, userId)).toBeNull();

    // While the last transaction holds that row: it waits, and makes the row anew beside its own.
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    let last = false;
    let waiting: Promise<Answer> | undefined;
    const gate: PersonalPartEntry = {
      ...emptyPart('pages'),
      async forget(tx) {
        if (last && waiting === undefined) {
          const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
          waiting = change(me, NAVIGATION, [hide('root', NOTES)]);
          await waitingFor(own?.pid as number);
        }
        return { read: 0, deleted: 0 };
      },
    };
    await forgetPersonal(tenantId, userId, {
      parts: [...PERSONAL_PARTS, gate],
      beforeLast: async () => {
        last = true;
      },
    });
    // Of what was forgotten nothing came back.
    expect(await waiting).toEqual(ok({ root: hidden(NOTES) }));
    expect(Object.keys(await rows(me))).toEqual([NAVIGATION]);
    expect(await marksOf(db, userId)).toMatchObject({ layout: true });
  });
});

describe('whose it is, and who is told', () => {
  it('caller 1: every handler of the personal layer asks who calls before anything else', async () => {
    const folder = new URL('../../src/procedures/personal/', import.meta.url);
    const files = (await readdir(folder)).filter((name) => name !== 'index.ts');
    const first = await Promise.all(
      files.map(async (name) => {
        const text = await readFile(new URL(name, folder), 'utf8');
        const handlers = text.split('.handler(').slice(1);
        return handlers.map((handler) => handler.match(/=>\s*\{\s*([^\n]*)/)?.[1] ?? handler);
      }),
    );
    expect(first.flat().length).toBeGreaterThanOrEqual(3);
    for (const line of first.flat()) {
      expect(line).toMatch(/^const who = await personalCaller\(context, '\w+', '\w+'\);$/);
    }
  });

  it('caller 2: what the matrix takes for an attacker’s own answer is never one with the owner’s things', async () => {
    let judged = 0;
    const same: string[] = [];
    for (const [path, row] of Object.entries(layoutMatrix)) {
      // Its right answer to a colleague is the owner's: the state tells, not the answer.
      if (row.sameAnswer !== undefined && row.differs !== undefined) {
        // So it may be nobody but a colleague who may change the owner's things.
        expect(Object.keys(row.differs), path).toEqual(['colleague']);
        expect(row.differs.colleague?.changesOwner, path).toBe(true);
        same.push(path);
        continue;
      }
      for (const right of Object.values(row.differs ?? {})) {
        const ids = await row.seed(w);
        const answer = await w.call(me, path, row.input(ids));
        expect(row.control(answer, ids), path).toBe(true);
        expect(right.holds(answer, ids), path).toBe(false);
        judged += 1;
      }
    }
    expect(judged).toBe(2);
    expect(same).toEqual(['personal.admin.reset']);
  });

  it('guard 1: two members in one warm process each get their own, and no access changes', async () => {
    const access = async (who: Person) => {
      const ctx = await w.contextOf(who);
      const held = ctx.config.heldRoleIds;
      return {
        digest: accessDigest(held, ctx.policy),
        permissions: permissionsVersion(held, ctx.configVersion, ctx.attributesHash),
        configVersion: ctx.configVersion,
        config: ctx.config,
      };
    };
    const both = [me, w.colleague] as const;
    const before = await Promise.all(both.map(access));
    const [mine, theirs] = [TASKS, NOTES];
    for (let round = 0; round < 3; round++) {
      expect(await change(me, NAVIGATION, [hide('root', mine)])).toEqual(
        ok({ root: hidden(mine) }),
      );
      expect(await change(w.colleague, NAVIGATION, [hide('root', theirs)])).toEqual(
        ok({ root: hidden(theirs) }),
      );
      expect(await told(me)).toEqual({ [NAVIGATION]: { root: hidden(mine) } });
      expect(await told(w.colleague)).toEqual({ [NAVIGATION]: { root: hidden(theirs) } });
    }
    expect(await reset(me, null)).toEqual(ok({}));
    expect(await undo(w.colleague, NAVIGATION)).toEqual(ok({}));
    expect(await Promise.all(both.map(access))).toEqual(before);
  });

  it('guard 2: a preview changes nothing, in a support session neither', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    await leavesNothing(me, async () => {
      for (const headers of Object.values(PREVIEWS)) {
        for (const who of [me, w.support]) {
          const answers = [
            await change(who, NAVIGATION, [hide('root', NOTES)], headers),
            await undo(who, NAVIGATION, headers),
            await reset(who, null, headers),
          ];
          expect(answers.map(({ status }) => status)).toEqual([403, 403, 403]);
        }
      }
    });
  });

  it('guard 3: a member of two workspaces arranges each for itself', async () => {
    const { tenantId, host } = w.stranger;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into auth.member (id, organization_id, user_id, role, created_at)
         values (gen_random_uuid(), $1::uuid, $2::uuid, 'member', now())`,
        [tenantId, me.userId],
      ),
    );
    const there = getTenantDb(tenantId);
    await setUserRoles(there, actor, me.userId, [ROLE_IDS.admin]);
    const { cookie } = await signInAs(w.a.members.admin.email, host);
    const abroad: Person = { tenantId, host, cookie, userId: me.userId };
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    expect(await told(abroad)).toEqual({});
    expect(await change(abroad, NAVIGATION, [hide('root', NOTES)])).toEqual(
      ok({ root: hidden(NOTES) }),
    );
    expect(await told(me)).toEqual({ [NAVIGATION]: { root: hidden(TASKS) } });
    expect(await reset(abroad, null)).toEqual(ok({}));
    expect(await layoutRows(there, me.userId)).toEqual({});
    expect(Object.keys(await rows(me))).toEqual([NAVIGATION]);
  });

  it('guard 4: the audit row, the event, its row of the feed and the log tell the user and nothing of what was arranged', async () => {
    const before = await traces(me);
    const said = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const column = list.ids[0] as string;
    await change(me, list.page, [hide(list.key, column)]);
    await undo(me, list.page);
    await reset(me, list.page);
    await change(me, list.page, [hide(list.key, newId())]);
    const lines = JSON.stringify(said.flatMap((spy) => spy.mock.calls));
    const after = await traces(me);
    const { userId } = me;
    const three = <T>(row: T) => [row, row, row];
    expect(after.audit.slice(before.audit.length)).toEqual(
      three({ object_kind: 'personal', object_id: userId, detail: {}, actor_user_id: userId }),
    );
    expect(after.events.slice(before.events.length)).toEqual(
      three({ topic: 'personal.changed', payload: { userId } }),
    );
    const none = { type_id: null, record_id: null, version: null };
    expect(after.feed.slice(before.feed.length)).toEqual(
      three({ subject: 'personal', user_id: userId, kind: 'subject', ...none }),
    );
    for (const id of [list.page, list.key, column]) expect(lines).not.toContain(id);
    // No outgoing webhook has such an event to send.
    expect(webhookEvents().length).toBeGreaterThan(0);
    expect(webhookEvents().filter(({ topic }) => topic.startsWith('personal'))).toEqual([]);
  });
});

// ---------- the attacks of design section 9, by their numbers there ----------

describe('the attacks', () => {
  it('attack row 1 1: a page of another workspace is answered as one that never was, and no row is made', async () => {
    // The control: it is a page there.
    expect(issueOf(await change(w.stranger, theirPage, [hide('x', TASKS)]))).toEqual(
      refusal('unknown_id'),
    );
    await leavesNothing(me, async () => {
      const ops = [hide('root', TASKS)];
      const never = await change(me, newId(), ops);
      expect(never.status).toBe(404);
      expect(await change(me, theirPage, ops)).toEqual(never);
      expect(await undo(me, theirPage)).toEqual(await undo(me, newId()));
    });
  });

  it('attack row 1 2: a page of another role is answered as one that never was, and no row is made', async () => {
    const root = objectOf('page', 'workspace').body as { root: { id: string } };
    await leavesNothing(mover, async () => {
      // With operations that name what is there, too.
      for (const ops of [[hide('root', TASKS)], [hide(`${root.root.id}/children`, root.root.id)]]) {
        const never = await change(mover, newId(), ops);
        expect(never.status).toBe(404);
        expect(await change(mover, WORKSPACE, ops)).toEqual(never);
      }
      expect(await undo(mover, WORKSPACE)).toEqual(await undo(mover, newId()));
    });
  });

  it('attack row 2 1: the own field and the own page of a colleague are as nonsense', async () => {
    const { config } = await w.contextOf(me);
    const page = { id: newId() };
    const types = config.recordTypes.map(({ id }) => id);
    // One for every record type, so that the list is of the type of one of them.
    const fields = types.map((typeId) => ({ id: newId(), typeId }));
    await withOwnThings(
      (userId) => (userId === me.userId ? { fields, pages: [page] } : {}),
      async () => {
        const first = list.ids[0] as string;
        const attempts = [
          ...[page.id, newId()].flatMap((id) => [
            { target: NAVIGATION, ops: [place('root', id, null)] },
            { target: NAVIGATION, ops: [place('root', TASKS, id)] },
          ]),
          ...[...fields.map(({ id }) => id), newId()].flatMap((id) => [
            { target: list.page, ops: [place(list.key, id, first)] },
            { target: list.page, ops: [place(list.key, first, id)] },
          ]),
        ];
        await leavesNothing(w.colleague, async () => {
          for (const { target, ops } of attempts) {
            expect(issueOf(await change(w.colleague, target, ops))).toEqual(refusal('unknown_id'));
          }
        });
        // The control: the owner places them.
        expect((await change(me, NAVIGATION, [place('root', page.id, null)])).status).toBe(200);
        const placed = await Promise.all(
          fields.map(({ id }) => change(me, list.page, [place(list.key, id, first)])),
        );
        expect(placed.filter(({ status }) => status === 200)).toHaveLength(1);
      },
    );
  });

  it('attack row 4 1: an id the role hides is as nonsense, in every operation', async () => {
    await leavesNothing(mover, async () => {
      for (const id of [SETTINGS, newId()]) {
        for (const op of [
          hide('root', id),
          show('root', id),
          place('root', id, null),
          place('root', TASKS, id),
          hide(id, TASKS),
        ]) {
          expect(issueOf(await change(mover, NAVIGATION, [op])), JSON.stringify(op)).toEqual(
            refusal('unknown_id'),
          );
        }
      }
    });
    // The control: whoever has it can.
    expect((await change(me, NAVIGATION, [hide('root', SETTINGS)])).status).toBe(200);
  });

  it('attack row 4 2: what was stored under a former role brings nothing in', async () => {
    await roles('admin');
    await change(mover, NAVIGATION, [place('root', SETTINGS, null), hide('root', TASKS)]);
    await roles('sales');
    const { config } = await w.contextOf(mover);
    expect(JSON.stringify(config)).not.toContain(SETTINGS);
    const answers = [
      await told(mover),
      await change(mover, NAVIGATION, [hide('root', NOTES)]),
      await undo(mover, NAVIGATION),
      await told(mover),
    ];
    for (const answer of answers) {
      expect(JSON.stringify(answer)).toContain(TASKS);
      expect(JSON.stringify(answer)).not.toContain(SETTINGS);
    }
  });

  it('attack row 5 1: a container that does not exist, and a thing as its own child', async () => {
    const [block] = blocks.ids as [string];
    const root = blocks.key.split('/')[0] as string;
    await leavesNothing(me, async () => {
      for (const [target, op, code] of [
        [NAVIGATION, hide(newId(), TASKS), 'unknown_id'],
        [NAVIGATION, hide(blocks.key, TASKS), 'unknown_id'],
        [NAVIGATION, place(SALES, SALES, null), 'not_here'],
        [NAVIGATION, place(DEALS, SALES, BOARD), 'not_here'],
        [DASHBOARD, hide(`${root}/nowhere`, block), 'unknown_id'],
        [DASHBOARD, place(`${block}/children`, block, null), 'unknown_id'],
        [DASHBOARD, place(blocks.key, root, null), 'not_here'],
      ] as const) {
        expect(issueOf(await change(me, target, [op])), JSON.stringify(op)).toEqual(refusal(code));
      }
    });
  });

  it('attack row 5 2: names every object has, as container, id and target, and one id in two places', async () => {
    await leavesNothing(me, async () => {
      for (const name of ['__proto__', 'constructor', 'toString']) {
        for (const op of [
          hide(name, TASKS),
          place(name, TASKS, null),
          hide('root', name),
          place('root', name, null),
          place('root', TASKS, name),
        ]) {
          expect(issueOf(await change(me, NAVIGATION, [op])), JSON.stringify(op)).toEqual(
            refusal('unknown_id'),
          );
        }
        expect((await change(me, name, [hide('root', TASKS)])).status).toBe(404);
        expect(await undo(me, name)).toEqual(ok({}));
      }
      const twice = [place('root', SALES, null), place(DEALS, SALES, null)];
      expect(issueOf(await change(me, NAVIGATION, twice))).toEqual(refusal('not_here'));
    });
    expect(await reset(me, '__proto__')).toEqual(ok({}));
    // Placed twice in one list it stands once, where the last one put it.
    const { layout } = (
      await change(me, NAVIGATION, [place('root', NOTES, null), place('root', NOTES, TASKS)])
    ).data;
    expect(layout.root?.order.filter((id) => id === NOTES)).toEqual([NOTES]);
    // A stored row with such names, as nothing of the product writes it.
    const hostile = JSON.parse(
      `{"__proto__": {"order": ["${NOTES}"], "hidden": []}, "root": {"order": ["${NOTES}", "${NOTES}"], "hidden": ["constructor"]}}`,
    ) as PersonalLayout;
    await setLayout(db, me.userId, NAVIGATION, hostile);
    expect(await told(me)).toEqual({ [NAVIGATION]: { root: { order: [NOTES], hidden: [] } } });
    expect((await change(me, NAVIGATION, [hide('root', TASKS)])).status).toBe(200);
    expect(({} as Record<string, unknown>).order).toBeUndefined();
  });

  it('attack row 5 3: 10,000 ids, texts of 10,000 characters and what no database stores are refused', async () => {
    const long = 'x'.repeat(10_000);
    const inputs: [string, unknown][] = [
      ...[
        Array.from({ length: 10_000 }, () => place('root', newId(), newId())),
        [hide(long, TASKS)],
        [hide('root', long)],
        [place('root', TASKS, long)],
        [hide('root', '\u0000')],
        [{ ...hide('root', TASKS), op: 'remove' }],
        [{ op: 'place', container: 'root', id: TASKS }],
        { root: { order: [], hidden: [TASKS] } },
        null,
      ].map((ops): [string, unknown] => ['change', { target: NAVIGATION, ops }]),
      ...['change', 'undo', 'reset'].flatMap((name) =>
        [long, '', '\u0000', `${NAVIGATION}\ud800`, 7, [NAVIGATION], undefined].map(
          (target): [string, unknown] => [name, { target, ops: [hide('root', TASKS)] }],
        ),
      ),
      ['undo', { target: null }],
    ];
    await leavesNothing(me, async () => {
      for (const [name, input] of inputs) {
        const { status } = await w.call(me, `personal.layout.${name}`, input);
        expect(status, `${name} ${JSON.stringify(input).slice(0, 80)}`).toBe(400);
      }
    });
    // What the operations do not have is dropped, and a user named in the input is nobody.
    const more = { target: NAVIGATION, ops: [hide('root', TASKS)], userId: w.colleague.userId };
    expect((await w.call(me, 'personal.layout.change', more)).status).toBe(200);
    expect(await rows(w.colleague)).toEqual({});
  });

  it('attack row 7 1: a field a form needs and a notice the company keeps visible stay', async () => {
    const ctx = await w.contextOf(me);
    const { data } = await w.call(me, 'config.resolved');
    const { keep } = (data as { personal: { keep: string[] } }).personal;
    const field = keep.find((id) => id.includes('#fields/')) as string;
    const [key, id] = field.split('/') as [string, string];
    const form = ctx.config.pages.find(({ root }) =>
      JSON.stringify(root).includes(key.split('#')[0] as string),
    )?.id as string;
    const notice = blocks.ids[0] as string;
    await setPersonal(db, PERSONAL_KEEP_VISIBLE, [notice]);
    try {
      await leavesNothing(me, async () => {
        for (const [target, op] of [
          [form, hide(key, id)],
          [DASHBOARD, hide(blocks.key, notice)],
        ] as const) {
          expect(issueOf(await change(me, target, [op]))).toEqual(refusal('must_stay'));
        }
      });
      // It may stand elsewhere, and what is beside it may go.
      const next = blocks.ids[1] as string;
      expect(
        (await change(me, DASHBOARD, [place(blocks.key, notice, next), hide(blocks.key, next)]))
          .status,
      ).toBe(200);
    } finally {
      await setPersonal(db, PERSONAL_KEEP_VISIBLE, []);
    }
    expect((await change(me, DASHBOARD, [hide(blocks.key, notice)])).status).toBe(200);
  });

  it('attack row 7 2: what holds it stays too, also when it is emptied in two steps', async () => {
    const kept = async (ids: string[], run: () => Promise<void>) => {
      await setPersonal(db, PERSONAL_KEEP_VISIBLE, ids);
      try {
        await run();
      } finally {
        await setPersonal(db, PERSONAL_KEEP_VISIBLE, []);
        await reset(me, null);
      }
    };
    const mustStay = refusal('must_stay');
    // An entry two groups deep.
    await kept([BOARD], async () => {
      for (const op of [hide(DEALS, BOARD), hide(SALES, DEALS), hide('root', SALES)]) {
        expect(issueOf(await change(me, NAVIGATION, [op])), JSON.stringify(op)).toEqual(mustStay);
      }
    });
    // A group goes with the last thing in it, so that one stays: in two requests and in one.
    await kept([DEALS], async () => {
      expect((await change(me, NAVIGATION, [hide(DEALS, BOARD)])).status).toBe(200);
      expect(issueOf(await change(me, NAVIGATION, [hide(DEALS, LIST)]))).toEqual(mustStay);
      await reset(me, null);
      const both = [hide(DEALS, BOARD), hide(DEALS, LIST)];
      expect(issueOf(await change(me, NAVIGATION, both))).toEqual(mustStay);
      expect(await rows(me)).toEqual({});
    });
    // A block inside a block.
    const { config } = await w.contextOf(me);
    const root = config.pages.find(({ id }) => id === DASHBOARD)?.root;
    const held = [...(root?.children ?? []), ...Object.values(root?.slots ?? {}).flat()];
    const outer = held.find(({ children }) => (children?.length ?? 0) > 0);
    const inner = outer?.children?.[0]?.id as string;
    await kept([inner], async () => {
      for (const op of [
        hide(`${outer?.id}/children`, inner),
        hide(blocks.key, outer?.id as string),
      ]) {
        expect(issueOf(await change(me, DASHBOARD, [op])), JSON.stringify(op)).toEqual(mustStay);
      }
    });
    // The control: nothing of it stays by itself.
    expect((await change(me, NAVIGATION, [hide('root', SALES)])).status).toBe(200);
  });

  it('attack row 7 3: what was hidden before the company kept it visible is hidden in no answer', async () => {
    const [notice, next, third] = blocks.ids as [string, string, string];
    await change(me, DASHBOARD, [hide(blocks.key, notice)]);
    await change(me, DASHBOARD, [hide(blocks.key, next)]);
    await setPersonal(db, PERSONAL_KEEP_VISIBLE, [notice]);
    try {
      // Back at the notice alone, forward to both, and on from there.
      expect(await undo(me, DASHBOARD)).toEqual(ok({}));
      expect(await told(me)).toEqual({});
      expect(await undo(me, DASHBOARD)).toEqual(ok({ [blocks.key]: hidden(next) }));
      expect(await change(me, DASHBOARD, [hide(blocks.key, third)])).toEqual(
        ok({ [blocks.key]: hidden(next, third) }),
      );
    } finally {
      await setPersonal(db, PERSONAL_KEEP_VISIBLE, []);
    }
  });

  it('attack row 13 1: one target more than a user may have is refused with the name of the limit', async () => {
    await asMigrator(
      me.tenantId,
      `insert into tenant.personal_layouts (tenant_id, user_id, target, layout)
       select $1::uuid, $2::uuid, 'page ' || n, '{}' from generate_series(1, $3::int) n`,
      [me.tenantId, me.userId, PERSONAL_LIMITS.layoutTargets],
    );
    await leavesNothing(me, async () => {
      const answer = await change(me, NAVIGATION, [hide('root', TASKS)]);
      expect(issueOf(answer)).toEqual(refusal('too_large', 'target'));
    });
    // After a reset of all there is room again.
    await reset(me, null);
    expect((await change(me, NAVIGATION, [hide('root', TASKS)])).status).toBe(200);
  });
});

// TUP1S12: the ids above are stand-ins; here the pages are those of `personal.pages.*`.
describe('with the own pages of the procedures', () => {
  it('a page is placed and hidden like an entry of the role, still opens, and its id goes with it', async () => {
    const make = async (who: Person, words: string) => {
      const root = { id: newId(), type: 'text', settings: { text: { en: words } } };
      const input = { title: words, root, commandId: newId() };
      const { status, data } = await w.call(who, 'personal.pages.create', input);
      expect(status).toBe(200);
      return (data as { pageId: string }).pageId;
    };
    const mine = await make(me, 'Mine');
    const theirs = await make(w.colleague, 'Theirs');
    try {
      const placed = await change(me, NAVIGATION, [place('root', mine, TODAY)]);
      expect(placed.status).toBe(200);
      const order = placed.data.layout.root?.order ?? [];
      expect(order.indexOf(mine)).toBe(order.indexOf(TODAY) + 1);
      expect(order.filter((id) => id === mine)).toHaveLength(1);
      // A colleague's page answers as an id nobody has, to place, to hide and to stand behind.
      for (const op of [
        place('root', theirs, TODAY),
        hide('root', theirs),
        place('root', TASKS, theirs),
      ]) {
        expect(issueOf(await change(me, NAVIGATION, [op]))).toEqual(refusal('unknown_id'));
      }
      // At the top alone.
      expect(issueOf(await change(me, NAVIGATION, [place(SALES, mine, null)]))).toEqual(
        refusal('not_here'),
      );
      const layout = { root: { order, hidden: [mine] } };
      expect(await change(me, NAVIGATION, [hide('root', mine)])).toEqual(ok(layout));
      const { data } = await w.call(me, 'config.resolved');
      const { personal } = data as {
        personal: { pages: { id: string }[]; layouts: Record<string, PersonalLayout> };
      };
      expect(personal.pages.map(({ id }) => id)).toEqual([mine]);
      expect(personal.layouts.navigation).toEqual(layout);
      // Hiding decides no access.
      expect((await w.call(me, 'personal.pages.get', { id: mine })).status).toBe(200);
      expect((await w.call(w.colleague, 'personal.pages.get', { id: mine })).status).toBe(404);
    } finally {
      await w.call(me, 'personal.pages.remove', { id: mine });
      await w.call(w.colleague, 'personal.pages.remove', { id: theirs });
    }
    expect(JSON.stringify(await told(me))).not.toContain(mine);
  });
});
