// The attacks of the independent review of track TUP1 (TUP1S09; the numbers are those of
// docs/design/part-47.md section 9): what a request, or a row stored by hand, can bring on screen or
// hide that it must not, by whoever writes the layout. The cases of the steps before stand in
// layout.test.ts, admin-reset.test.ts, layout-part.test.ts and matrix.test.ts; none is repeated
// here. Every call goes over HTTP, with real sessions.
//
// What an answer may name is judged by `containersOf` below, which reads the user's app by itself
// and shares no line with `placesOf` of @erp/config: an id counts only in the very container the
// role's app has it in.
import type { BlockNode, PersonalLayout, PersonalOp, ResolvedConfig } from '@erp/config';
import { PERSONAL_ORDER_IDS } from '@erp/config';
import {
  AUDIT_LOG_SOURCE,
  hiddenFromTenant,
  OUTBOX_SOURCE,
  type TenantDb,
  UNEXPORTED_PERSONAL_TABLES,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { findActions } from '../../src/assistant/index.ts';
import { runAction } from '../../src/assistant/run.ts';
import { NAVIGATION } from '../../src/personal/layouts.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from '../../src/personal/parts.ts';
import { PERSONAL_KEEP_VISIBLE } from '../../src/personal/settings.ts';
import { procedures } from '../../src/procedures/index.ts';
import { objectOf, ROLE_IDS } from '../procedures/support.ts';
import { asMigrator } from '../settings-module/fixtures.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import {
  createPersonalWorld,
  layoutRows,
  mark,
  marksOf,
  type Person,
  type PersonalWorld,
  PREVIEWS,
  setLayout,
  setPersonal,
} from './support.ts';

afterAll(removeSupportStaff);
afterEach(() => {
  vi.restoreAllMocks();
});

const actor = { userId: null, staffId: null, requestId: 'layout-attacks' };
const navItem = (key: string) => objectOf('nav_item', key).id;
const pageId = (key: string) => objectOf('page', key).id;
const [TODAY, TASKS, NOTES, SALES, DEALS, BOARD, LIST] = [
  'nav_today',
  'nav_tasks',
  'nav_notes',
  'nav_sales',
  'nav_deals',
  'nav_deals_board',
  'nav_deals_list',
].map(navItem) as [string, string, string, string, string, string, string];
/** The entry of the menu and the page only the role `admin` has. */
const SETTINGS = navItem('nav_settings');
const WORKSPACE = pageId('workspace');
const DASHBOARD = pageId('dashboard');
/** A page with a list, one whose root is a block of tabs, and one with a form that creates. */
const COMPANIES = pageId('company_list');
const COMPANY = pageId('company_detail');
const NEW_COMPANY = pageId('company_new');

const hide = (container: string, id: string): PersonalOp => ({ op: 'hide', container, id });
const show = (container: string, id: string): PersonalOp => ({ op: 'show', container, id });
const place = (container: string, id: string, after: string | null): PersonalOp => ({
  ...{ op: 'place', container, id, after },
});
const hidden = (...ids: string[]) => ({ order: [], hidden: ids.sort() });

let w: PersonalWorld;
let db: TenantDb;
/** A member with the role `admin`, and the colleague at the next desk with the same role. */
let me: Person;
let colleague: Person;
/** A member with the role `viewer`, whose app has fewer columns, fields and pages. */
let viewer: Person;
/** A member whose roles the cases change: `sales` at the start of each. */
let mover: Person;

const roles = (...of: (keyof typeof ROLE_IDS)[]) =>
  setUserRoles(
    db,
    actor,
    mover.userId,
    of.map((role) => ROLE_IDS[role]),
  );

beforeAll(async () => {
  w = await createPersonalWorld(['audit.log']);
  ({ db } = w.a);
  me = w.owner;
  colleague = w.colleague;
  const { sales, viewer: reader } = w.a.members;
  viewer = { ...me, userId: reader.userId, cookie: reader.session.cookie };
  mover = { ...me, userId: sales.userId, cookie: sales.session.cookie };
}, 240_000);

beforeEach(async () => {
  for (const { userId } of [me, colleague, viewer, mover]) await setLayout(db, userId, null, null);
  await roles('sales');
});

// ---------- calls, and what they leave ----------

type Layouts = Record<string, PersonalLayout>;
type Answer = { status: number; data: { layout: PersonalLayout } & Record<string, unknown> };
type Headers = Readonly<Record<string, string>>;
const change = (who: Person, target: string, ops: unknown, headers?: Headers) =>
  w.call(who, 'personal.layout.change', { target, ops }, headers) as Promise<Answer>;
const undo = (who: Person, target: string, headers?: Headers) =>
  w.call(who, 'personal.layout.undo', { target }, headers) as Promise<Answer>;
const reset = (who: Person, target: string | null, headers?: Headers) =>
  w.call(who, 'personal.layout.reset', { target }, headers) as Promise<Answer>;
const adminReset = (who: Person, userId: string, headers?: Headers) =>
  w.call(who, 'personal.admin.reset', { userId }, headers);
const ok = (layout: PersonalLayout) => ({ status: 200, data: { layout } });
/** The one issue of a refused change; anything else as it came. */
const issueOf = ({ status, data }: Answer) => {
  const { issues } = (data.data ?? {}) as { issues?: { path: string; code: string }[] };
  return status === 422 && issues?.length === 1 ? issues[0] : { status, data };
};
const refusal = (code: string, path = 'ops') => ({ path, code });
/** The whole answer of the start of the app. */
const started = async (who: Person, headers?: Headers) => {
  const { status, data } = await w.call(who, 'config.resolved', undefined, headers);
  expect(status).toBe(200);
  return data as { config: ResolvedConfig; personal?: { layouts: Layouts; keep: string[] } };
};
/** What the start of the app tells of the user's arrangement. */
const told = async (who: Person) => ((await started(who)).personal as { layouts: Layouts }).layouts;
const rows = (who: Person) => layoutRows(db, who.userId);
const appOf = async (who: Person) => (await w.contextOf(who)).config;

/** Runs `run`, which must leave no row and no mark of the user other than they had. */
async function leavesNothing<T>(who: Person, run: () => Promise<T>): Promise<T> {
  const look = async () => ({ rows: await rows(who), marks: await marksOf(db, who.userId) });
  const before = await look();
  const answer = await run();
  expect(await look()).toEqual(before);
  return answer;
}

/**
 * Stores what a row of the user holds as it is given, a layout or not, as nothing of the product
 * writes it: the layout, and the one an undo goes back to.
 */
async function storeRaw(
  who: Person,
  target: string,
  layout: unknown,
  previous?: unknown,
): Promise<void> {
  await mark(db, who.userId, { layout: true });
  await asMigrator(
    who.tenantId,
    `insert into tenant.personal_layouts (tenant_id, user_id, target, layout, previous)
     values ($1::uuid, $2::uuid, $3, $4::jsonb, $5::jsonb)
     on conflict (tenant_id, user_id, target)
     do update set layout = excluded.layout, previous = excluded.previous`,
    [
      who.tenantId,
      who.userId,
      target,
      JSON.stringify(layout),
      previous === undefined ? null : JSON.stringify(previous),
    ],
  );
}

type Members = Record<string, unknown>;
const listOf = (value: unknown): Members[] => (Array.isArray(value) ? (value as Members[]) : []);
/** Every block of a page. */
function blocksOf(root: BlockNode): BlockNode[] {
  const nodes = [root];
  for (const node of nodes) {
    nodes.push(...(node.children ?? []), ...Object.values(node.slots ?? {}).flat());
  }
  return nodes;
}
const rootOf = (config: ResolvedConfig, page: string) =>
  (config.pages.find(({ id }) => id === page) as { root: BlockNode }).root;
const blockOf = (config: ResolvedConfig, page: string, type: string) =>
  blocksOf(rootOf(config, page)).find((node) => node.type === type) as BlockNode;

/**
 * The containers of a target of an app, each with the ids the role's app has in it: the review's own
 * reading of the app, written from the design (section 5) and not from the code that is judged.
 */
function containersOf(config: ResolvedConfig, target: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const idsOf = (members: readonly { id: string }[]) => new Set(members.map(({ id }) => id));
  if (target === NAVIGATION) {
    out.set('root', idsOf(config.navigation));
    const items = [...config.navigation];
    for (const item of items) {
      out.set(item.id, idsOf(item.children));
      items.push(...item.children);
    }
    return out;
  }
  const page = config.pages.find(({ id }) => id === target);
  for (const node of page ? blocksOf(page.root) : []) {
    if (node.children) out.set(`${node.id}/children`, idsOf(node.children));
    for (const [slot, blocks] of Object.entries(node.slots ?? {})) {
      out.set(`${node.id}/${slot}`, idsOf(blocks));
    }
    const { columns, sections, cardFieldIds, tabs } = node.settings as Members;
    const fields = listOf(sections).flatMap((section) => section.fields);
    const lists: Readonly<Record<string, [string, unknown[]]>> = {
      list: ['columns', listOf(columns).map(({ field }) => field)],
      detail: ['fields', fields],
      form: ['fields', fields],
      board: ['cardFieldIds', Array.isArray(cardFieldIds) ? cardFieldIds : []],
      tabs: ['tabs', listOf(tabs).map(({ id }) => id)],
    };
    const inside = Object.hasOwn(lists, node.type) ? lists[node.type] : undefined;
    if (inside) out.set(`${node.id}#${inside[0]}`, new Set(inside[1] as string[]));
  }
  return out;
}

/** Every id an answer names stands in that very container of `config`, once; `own` may stand too. */
function namesOnly(config: ResolvedConfig, layouts: Layouts, own: readonly string[] = []): void {
  for (const [target, layout] of Object.entries(layouts)) {
    const containers = containersOf(config, target);
    expect(containers.size, `${target} is a target of the app`).toBeGreaterThan(0);
    for (const [key, entry] of Object.entries(layout)) {
      const members = containers.get(key);
      expect(members, `${target}: ${key} is a container of the app`).toBeDefined();
      for (const ids of [entry.order, entry.hidden]) {
        expect(new Set(ids).size, `${key}: each id once`).toBe(ids.length);
        for (const id of ids) {
          expect(members?.has(id) || own.includes(id), `${key}: ${id} is in it`).toBe(true);
        }
      }
    }
  }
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
  const both = [me, colleague];
  for (const { userId } of both) await mark(db, userId, { fields: true, pages: true });
  try {
    await run();
  } finally {
    for (const [i, part] of parts.entries()) Object.assign(part, before[i]);
    for (const { userId } of both) await mark(db, userId, { fields: false, pages: false });
  }
}

/** Runs `run` while the workspace keeps `ids` visible. */
async function keeping(ids: string[], run: () => Promise<void>): Promise<void> {
  await setPersonal(db, PERSONAL_KEEP_VISIBLE, ids);
  try {
    await run();
  } finally {
    await setPersonal(db, PERSONAL_KEEP_VISIBLE, []);
  }
}

/** The list of columns of a page of an app: its key, its ids and the record type it shows. */
function columnsOf(config: ResolvedConfig, page: string) {
  const node = blockOf(config, page, 'list');
  const { columns, typeId } = node.settings as { columns: { field: string }[]; typeId: string };
  return { key: `${node.id}#columns`, ids: columns.map(({ field }) => field), typeId };
}

// ---------- the attacks of design section 9, by their numbers there ----------

describe('the attacks of the independent review', () => {
  it('attack row 2 1: the own page and the own field of a colleague are as nonsense as a container, as a target and in hide and show', async () => {
    const list = columnsOf(await appOf(me), COMPANIES);
    const [first] = list.ids as [string];
    const page = { id: newId() };
    const field = { id: newId(), typeId: list.typeId };
    await withOwnThings(
      (userId) => (userId === me.userId ? { fields: [field], pages: [page] } : {}),
      async () => {
        // The control, and what the colleague must not reach: the owner places and hides both.
        for (const [target, op] of [
          [NAVIGATION, place('root', page.id, TODAY)],
          [COMPANIES, place(list.key, field.id, first)],
          [NAVIGATION, hide('root', page.id)],
          [COMPANIES, hide(list.key, field.id)],
        ] as const) {
          expect((await change(me, target, [op])).status, JSON.stringify(op)).toBe(200);
        }
        const mine = await rows(me);
        const tellsMe = await told(me);
        expect(JSON.stringify(tellsMe)).toContain(page.id);
        expect(JSON.stringify(tellsMe)).toContain(field.id);

        /** The same attempt with the owner's ids and with ids nobody has: one answer. */
        const each = async (attempt: (id: string) => Promise<Answer>) => {
          const nobodys = await attempt(newId());
          expect(await attempt(page.id)).toEqual(nobodys);
          expect(await attempt(field.id)).toEqual(nobodys);
          return nobodys;
        };
        const unknown = refusal('unknown_id');
        await leavesNothing(colleague, async () => {
          for (const op of [
            (id: string) => hide('root', id),
            (id: string) => show('root', id),
            (id: string) => place('root', TASKS, id),
            (id: string) => hide(id, TASKS),
            (id: string) => place(id, TASKS, null),
            (id: string) => hide(`${id}/children`, TASKS),
          ]) {
            expect(issueOf(await each((id) => change(colleague, NAVIGATION, [op(id)])))).toEqual(
              unknown,
            );
          }
          for (const op of [
            (id: string) => hide(list.key, id),
            (id: string) => show(list.key, id),
            (id: string) => place(list.key, first, id),
            (id: string) => hide(`${id}#columns`, first),
            (id: string) => hide(`${id}#fields`, id),
          ]) {
            expect(issueOf(await each((id) => change(colleague, COMPANIES, [op(id)])))).toEqual(
              unknown,
            );
          }
          // As the target: a page that never was, to each procedure.
          expect((await each((id) => change(colleague, id, [hide('root', TASKS)]))).status).toBe(
            404,
          );
          expect(await each((id) => undo(colleague, id))).toEqual(ok({}));
        });
        // A reset of such a target is answered as ever, and takes nothing of the owner's.
        expect((await each((id) => reset(colleague, id))).status).toBe(200);
        expect(await rows(me)).toEqual(mine);
        expect(await told(me)).toEqual(tellsMe);
        const theirs = JSON.stringify(await started(colleague));
        expect(theirs).not.toContain(page.id);
        expect(theirs).not.toContain(field.id);
      },
    );
  }, 30_000);

  it('attack row 2 2: a row a colleague stored by hand with my ids tells and brings nothing of mine, and each places their own alone', async () => {
    const config = await appOf(me);
    const list = columnsOf(config, COMPANIES);
    const [first] = list.ids as [string];
    const [myPage, theirPage, myField, theirField] = [newId(), newId(), newId(), newId()];
    const things = {
      [me.userId]: { pages: [{ id: myPage }], fields: [{ id: myField, typeId: list.typeId }] },
      [colleague.userId]: {
        pages: [{ id: theirPage }],
        fields: [{ id: theirField, typeId: list.typeId }],
      },
    };
    await withOwnThings(
      (userId) => things[userId] ?? {},
      async () => {
        // As no request can write it: my page and my field in the colleague's own rows, hidden too,
        // beside their own things; and the same in what an undo goes back to.
        await storeRaw(
          colleague,
          NAVIGATION,
          { root: { order: [myPage, theirPage, TASKS], hidden: [myPage] } },
          { root: { order: [myPage], hidden: [myPage, TASKS] } },
        );
        await storeRaw(colleague, COMPANIES, {
          [list.key]: { order: [myField, first, theirField], hidden: [myField] },
        });
        const answers = [
          await told(colleague),
          (await change(colleague, NAVIGATION, [hide('root', NOTES)])).data,
          (await undo(colleague, NAVIGATION)).data,
          (await undo(colleague, NAVIGATION)).data,
          (await change(colleague, COMPANIES, [place(list.key, theirField, null)])).data,
          await started(colleague),
        ];
        for (const answer of answers) {
          expect(JSON.stringify(answer)).not.toContain(myPage);
          expect(JSON.stringify(answer)).not.toContain(myField);
        }
        const theirs = await told(colleague);
        namesOnly(config, theirs, [theirPage, theirField]);
        // Their own things are there, at the places the row gave them.
        expect(theirs[NAVIGATION]?.root).toEqual({ order: [theirPage, TASKS], hidden: [NOTES] });
        expect(theirs[COMPANIES]?.[list.key]?.order.slice(0, 2)).toEqual([theirField, first]);
        // Each places their own, and the other's is nonsense to them.
        for (const [who, own, other] of [
          [me, myPage, theirPage],
          [colleague, theirPage, myPage],
        ] as const) {
          expect((await change(who, NAVIGATION, [place('root', own, TASKS)])).status).toBe(200);
          expect(issueOf(await change(who, NAVIGATION, [place('root', other, TASKS)]))).toEqual(
            refusal('unknown_id'),
          );
        }
        namesOnly(config, await told(me), [myPage, myField]);
        expect(JSON.stringify(await started(me))).not.toContain(theirPage);
      },
    );
  });

  it('attack row 4 1: a column, a field and a page of another role are as nonsense, and what the company keeps visible there tells nothing of them', async () => {
    const [full, less] = [await appOf(me), await appOf(viewer)];
    expect(JSON.stringify(less)).not.toContain(SETTINGS);
    /** What the admin's app has in a container the viewer's has too, and the viewer's has not. */
    const all = [{ page: NAVIGATION, key: 'root', id: SETTINGS, there: TASKS }];
    for (const { id: page } of less.pages) {
      const theirs = containersOf(less, page);
      for (const [key, ids] of containersOf(full, page)) {
        const here = theirs.get(key);
        const [there] = here ?? [];
        if (here === undefined || there === undefined) continue;
        const [id] = [...ids].filter((one) => !here.has(one));
        if (id !== undefined) all.push({ page, key, id, there });
      }
    }
    // One of the menu, of a list, of a detail or a form, and of a board.
    const kinds = ['root', '#columns', '#fields', '#cardFieldIds'];
    const lacking = kinds.flatMap((kind) =>
      all.filter(({ key }) => key.endsWith(kind)).slice(0, 1),
    );
    expect(lacking.map(({ key }) => key.slice(key.lastIndexOf('#') + 1))).toEqual([
      ...['root', 'columns', 'fields', 'cardFieldIds'],
    ]);
    const attempts = ({ key, there }: (typeof lacking)[number], id: string) => [
      hide(key, id),
      show(key, id),
      place(key, id, null),
      place(key, id, there),
      place(key, there, id),
      hide(`${id}/children`, there),
      hide(`${id}#columns`, there),
    ];
    const answersOf = async (ids: (lack: (typeof lacking)[number]) => string) => {
      const answers: Answer[] = [];
      for (const lack of lacking) {
        for (const op of attempts(lack, ids(lack))) {
          const answer = await change(viewer, lack.page, [op]);
          expect(issueOf(answer), JSON.stringify(op)).toEqual(refusal('unknown_id'));
          answers.push(answer);
        }
      }
      return answers;
    };
    const guessed = await leavesNothing(viewer, () => answersOf(() => newId()));
    const real = await leavesNothing(viewer, () => answersOf(({ id }) => id));
    expect(real).toEqual(guessed);
    // The page of the other role, as a target of each procedure.
    await leavesNothing(viewer, async () => {
      expect(await change(viewer, WORKSPACE, [hide('root', TASKS)])).toEqual(
        await change(viewer, newId(), [hide('root', TASKS)]),
      );
      expect(await undo(viewer, WORKSPACE)).toEqual(ok({}));
    });

    // Kept visible by the company: no answer says so to whoever does not have it.
    const before = (await started(viewer)).personal?.keep;
    const kept = [...new Set(lacking.map(({ id }) => id))];
    await keeping(kept, async () => {
      expect((await started(viewer)).personal?.keep).toEqual(before);
      expect(await leavesNothing(viewer, () => answersOf(({ id }) => id))).toEqual(real);
      // The control: whoever has it is told, and may not hide it.
      expect((await started(me)).personal?.keep).toContain(SETTINGS);
      expect(issueOf(await change(me, NAVIGATION, [hide('root', SETTINGS)]))).toEqual(
        refusal('must_stay'),
      );
    });
    // The control: whoever has them arranges them, or is told that a form needs one.
    for (const { page, key, id } of lacking) {
      const answer = await change(me, page, [hide(key, id)]);
      expect(answer.status === 200 || issueOf(answer).code === 'must_stay', key).toBe(true);
    }
    expect((await told(me))[NAVIGATION]).toEqual({ root: hidden(SETTINGS) });
  }, 30_000);

  it('attack row 4 2: an id of a former role that still stands in the row is answered as nonsense in every operation, and comes back with the role alone', async () => {
    await roles('admin');
    const asAdmin = await appOf(mover);
    const placed = await change(mover, NAVIGATION, [
      place('root', SETTINGS, null),
      hide('root', SETTINGS),
    ]);
    expect(placed.status).toBe(200);
    // A row of the page the role alone has, as a request of then could have left it.
    const [block] = blocksOf(rootOf(asAdmin, WORKSPACE)).map(({ id }) => id) as [string];
    await storeRaw(mover, WORKSPACE, {
      [`${block}/children`]: { order: [block], hidden: [block] },
    });
    expect((await told(mover))[NAVIGATION]?.root?.hidden).toEqual([SETTINGS]);

    await roles('sales');
    const asSales = await appOf(mover);
    const kept = await rows(mover);
    // The control: the rows still name it.
    expect(JSON.stringify(kept[NAVIGATION])).toContain(SETTINGS);
    expect(Object.keys(kept).sort()).toEqual([WORKSPACE, NAVIGATION].sort());
    const attempts = (id: string) => [
      hide('root', id),
      show('root', id),
      place('root', id, null),
      place('root', id, TASKS),
      place('root', TASKS, id),
      hide(id, TASKS),
    ];
    const [former, nonsense] = [attempts(SETTINGS), attempts(newId())];
    for (const [i, op] of former.entries()) {
      const answer = await change(mover, NAVIGATION, [op]);
      expect(issueOf(answer), JSON.stringify(op)).toEqual(refusal('unknown_id'));
      expect(answer).toEqual(await change(mover, NAVIGATION, [nonsense[i]]));
    }
    const there = hide(`${block}/children`, block);
    expect(await change(mover, WORKSPACE, [there])).toEqual(await change(mover, newId(), [there]));
    expect(await undo(mover, WORKSPACE)).toEqual(await undo(mover, newId()));
    // Nothing of it was touched, and nothing of it is told; a change of something else keeps it.
    expect(await rows(mover)).toEqual(kept);
    expect(JSON.stringify(await started(mover))).not.toContain(SETTINGS);
    const later = await change(mover, NAVIGATION, [hide('root', NOTES)]);
    expect(later.data.layout.root?.hidden).toEqual([NOTES]);
    namesOnly(asSales, await told(mover));
    expect(Object.keys(await told(mover))).toEqual([NAVIGATION]);
    expect(JSON.stringify(await started(mover))).not.toContain(SETTINGS);

    // With the role it is there again as the member left it, and nothing beside it.
    await roles('admin');
    const back = await told(mover);
    expect(back[NAVIGATION]?.root?.hidden).toEqual([NOTES, SETTINGS].sort());
    expect(back[NAVIGATION]?.root?.order[0]).toBe(SETTINGS);
    namesOnly(asAdmin, back);
    expect(Object.keys(back)).toEqual([NAVIGATION]);
  });

  it('attack row 5 1: rows written by hand, hostile or damaged, bring nothing in, throw nothing and can be arranged anew', async () => {
    const config = await appOf(me);
    const tabs = rootOf(config, COMPANY);
    const tabIds = listOf(tabs.settings.tabs).map(({ id }) => id as string);
    const [firstTab, secondTab] = tabIds as [string, string];
    const inTab = (tabs.slots?.[firstTab] ?? []).map(({ id }) => id);
    const tabsKey = `${tabs.id}#tabs`;
    const list = columnsOf(config, COMPANIES);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const entry = (order: unknown, marks: unknown) => ({ order, hidden: marks });
    const everyName = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'];

    /** Rows that are a layout by their form: what they say is nonsense. */
    const hostile: [string, string][] = [
      // The parent as its own child, a child beside its parent, ids in two places and twice.
      [
        NAVIGATION,
        JSON.stringify({
          [SALES]: entry([SALES, DEALS, SALES, 'root'], [SALES, DEALS]),
          [DEALS]: entry([SALES, DEALS, BOARD, BOARD], [DEALS, TASKS]),
          root: entry([BOARD, LIST, DEALS, TASKS, TASKS, SALES], [BOARD, LIST, 'root']),
          [BOARD]: entry([BOARD], [BOARD]),
        }),
      ],
      // Containers that do not exist, with ids that do, and a container of a page.
      [
        NAVIGATION,
        JSON.stringify({
          [newId()]: entry([TASKS], [NOTES]),
          'root/children': entry([TASKS], [NOTES]),
          'root#columns': entry([TASKS], [NOTES]),
          '': entry([TASKS], [NOTES]),
          ROOT: entry([TASKS], [NOTES]),
          [tabsKey]: entry(tabIds, tabIds),
        }),
      ],
      // The names every object has, written as text so that `__proto__` is a member like another.
      [
        NAVIGATION,
        `{${everyName
          .map((name) => `"${name}": {"order": ["${TASKS}", "${name}"], "hidden": ["${name}"]}`)
          .join(',')},
          "root": {"order": ${JSON.stringify(everyName)}, "hidden": ${JSON.stringify(everyName)}}}`,
      ],
      // A page: the root as its own child, the blocks of one tab in another, every tab hidden, its
      // list named as one of another kind, and the keys of the menu.
      [
        COMPANY,
        JSON.stringify({
          [`${tabs.id}/children`]: entry([tabs.id], [tabs.id]),
          [`${tabs.id}/${secondTab}`]: entry(inTab, inTab),
          [`${tabs.id}/${firstTab}`]: entry([tabs.id, ...inTab, ...inTab], [tabs.id]),
          [tabsKey]: entry([...tabIds, ...tabIds, tabs.id], [...tabIds, tabs.id]),
          [`${tabs.id}#columns`]: entry(tabIds, tabIds),
          [`${tabs.id}#fields`]: entry(tabIds, tabIds),
          [`${tabs.id}/__proto__`]: entry(inTab, inTab),
          root: entry(tabIds, tabIds),
          [SALES]: entry([DEALS], [DEALS]),
        }),
      ],
      // Members a layout does not have are no part of it.
      [
        NAVIGATION,
        JSON.stringify({
          root: { order: [TASKS], hidden: [NOTES], previous: {}, userId: colleague.userId },
        }),
      ],
    ];
    for (const [target, text] of hostile) {
      await storeRaw(me, target, JSON.parse(text), JSON.parse(text));
      const tells = await told(me);
      namesOnly(config, tells);
      // Of every list at least one stays.
      expect((tells[COMPANY]?.[tabsKey]?.hidden ?? []).length).toBeLessThan(tabIds.length);
      const op =
        target === NAVIGATION
          ? place('root', TODAY, null)
          : place(tabsKey, tabIds.at(-1) as string, null);
      const changed = await change(me, target, [op]);
      expect(changed.status, text.slice(0, 80)).toBe(200);
      namesOnly(config, { [target]: changed.data.layout });
      const undone = await undo(me, target);
      expect(undone.status).toBe(200);
      namesOnly(config, { [target]: undone.data.layout });
      expect((await reset(me, null)).status).toBe(200);
    }
    expect(said).not.toHaveBeenCalled();
    for (const name of ['order', 'hidden', TASKS]) {
      expect(({} as Members)[name], `no object got a member ${name}`).toBeUndefined();
    }

    /** Rows that are no layout. */
    const deep = JSON.parse(`${'{"root":'.repeat(200)}{}${'}'.repeat(200)}`) as unknown;
    const damaged: unknown[] = [
      [],
      'text',
      7,
      true,
      null,
      [{ root: entry([TASKS], []) }],
      { root: null },
      { root: [] },
      { root: 'hidden' },
      { root: { order: [TASKS] } },
      { root: { hidden: [TASKS] } },
      { root: entry(TASKS, []) },
      { root: entry([TASKS], NOTES) },
      { root: entry([7, null, {}, [TASKS]], []) },
      { root: entry([TASKS], [{ id: NOTES }]) },
      { root: entry({ length: 1, 0: TASKS }, []) },
      deep,
    ];
    const other = { [list.key]: hidden(list.ids[0] as string) };
    await setLayout(db, me.userId, COMPANIES, other);
    for (const stored of damaged) {
      const what = JSON.stringify(stored).slice(0, 60);
      await storeRaw(me, NAVIGATION, stored, stored);
      // The app opens, with what is whole and without the rest.
      expect(await told(me), what).toEqual({ [COMPANIES]: other });
      // An undo brings nothing of it.
      expect(await undo(me, NAVIGATION), what).toEqual(ok({}));
      // Arranged anew it is a layout again, and the damaged one is nothing to go back to.
      const anew = await change(me, NAVIGATION, [hide('root', TASKS)]);
      expect(anew, what).toEqual(ok({ root: hidden(TASKS) }));
      expect((await told(me))[NAVIGATION]).toEqual({ root: hidden(TASKS) });
      expect(await undo(me, NAVIGATION), what).toEqual(ok({}));
    }
    expect(await told(me)).toEqual({ [COMPANIES]: other });
    // The log line names the workspace and the kind of the target: no user, no id, no content.
    expect(said.mock.calls.length).toBeGreaterThan(damaged.length);
    for (const call of said.mock.calls) {
      expect(call).toEqual([
        'personal.layout_damaged',
        { tenantId: me.tenantId, target: NAVIGATION },
      ]);
    }
  }, 30_000);

  it('attack row 5 2: 10,000 ids and 2,000 containers in a row bring nothing in, and a list full of ids that are gone is freed by a reset', async () => {
    const config = await appOf(me);
    const top = config.navigation.map(({ id }) => id);
    const many = (count: number) => Array.from({ length: count }, () => newId());
    const gone = many(10_000);
    const row: PersonalLayout = {
      root: {
        order: [...gone.slice(0, 5000), ...top, ...gone.slice(5000)],
        hidden: [...gone, TASKS],
      },
    };
    for (const key of many(2000)) row[key] = { order: [TASKS, key], hidden: [NOTES, key] };
    await storeRaw(me, NAVIGATION, row, row);
    expect(await told(me)).toEqual({ [NAVIGATION]: { root: { order: top, hidden: [TASKS] } } });
    // The row is more than a user may hold, which no request can have written: every change of it is
    // refused with the same words, nothing of it is answered, and a reset is the way back.
    await leavesNothing(me, async () => {
      for (const op of [hide('root', NOTES), show('root', TASKS), place('root', NOTES, null)]) {
        expect(issueOf(await change(me, NAVIGATION, [op])), op.op).toEqual(refusal('too_large'));
      }
      expect(issueOf(await undo(me, NAVIGATION))).toEqual(refusal('too_large'));
    });
    expect(await reset(me, NAVIGATION)).toEqual(ok({}));
    expect(await change(me, NAVIGATION, [hide('root', NOTES)])).toEqual(
      ok({ root: hidden(NOTES) }),
    );

    // TUP1-F1, kept. Within what a user may hold: an order of the most ids there may be, nearly all
    // of them gone from the app since, and two entries the admin added later. A place would write
    // the gone ones and the new ones into one order, which is too long: it is refused, as a hide is
    // where the marks are full of ids that are gone. Nothing is changed or told by it, the rest of
    // the menu can be arranged, and a reset frees the list.
    await reset(me, null);
    const [added, alsoAdded] = [top.at(-1) as string, TASKS];
    const had = top.filter((id) => id !== added && id !== alsoAdded);
    const old = many(PERSONAL_ORDER_IDS - had.length);
    const full = { root: { order: [...old.slice(0, 9), ...had, ...old.slice(9)], hidden: [] } };
    expect(full.root.order).toHaveLength(PERSONAL_ORDER_IDS);
    await storeRaw(me, NAVIGATION, full);
    const moving = place('root', TASKS, NOTES);
    await leavesNothing(me, async () => {
      expect(issueOf(await change(me, NAVIGATION, [moving]))).toEqual(refusal('too_large'));
    });
    expect(await told(me)).toEqual({ [NAVIGATION]: { root: { order: had, hidden: [] } } });
    for (const op of [hide(DEALS, LIST), hide('root', TASKS), show('root', TASKS)]) {
      const answer = await change(me, NAVIGATION, [op]);
      expect(answer.status, JSON.stringify(op)).toBe(200);
      namesOnly(config, { [NAVIGATION]: answer.data.layout });
    }
    await storeRaw(me, NAVIGATION, { root: { order: [], hidden: many(PERSONAL_ORDER_IDS) } });
    await leavesNothing(me, async () => {
      expect(issueOf(await change(me, NAVIGATION, [hide('root', NOTES)]))).toEqual(
        refusal('too_large'),
      );
    });
    expect((await change(me, NAVIGATION, [place('root', NOTES, null)])).status).toBe(200);
    for (const stored of [full, { root: { order: [], hidden: many(PERSONAL_ORDER_IDS) } }]) {
      await storeRaw(me, NAVIGATION, stored);
      expect(await reset(me, NAVIGATION)).toEqual(ok({}));
      const freed = await change(me, NAVIGATION, [moving, hide('root', NOTES)]);
      expect(freed.status).toBe(200);
      expect(freed.data.layout.root?.hidden).toEqual([NOTES]);
      const order = freed.data.layout.root?.order ?? [];
      expect(order.indexOf(TASKS)).toBe(order.indexOf(NOTES) + 1);
    }

    // One request at its largest: 50 operations with the longest ids there are.
    const long = (n: number) => `${n}`.padEnd(200, 'é');
    const largest = Array.from({ length: 50 }, (_, n) => place('root', long(n), long(n + 50)));
    await leavesNothing(me, async () => {
      expect(issueOf(await change(me, NAVIGATION, largest))).toEqual(refusal('unknown_id'));
    });
    // The same entry fifty times over ends where the last one put it, once.
    const again = Array.from({ length: 50 }, (_, n) =>
      place('root', TASKS, n % 2 === 0 ? null : TODAY),
    );
    const moved = (await change(me, NAVIGATION, again)).data.layout.root?.order ?? [];
    expect(moved.filter((id) => id === TASKS)).toEqual([TASKS]);
    expect(moved.indexOf(TASKS)).toBe(moved.indexOf(TODAY) + 1);
  }, 30_000);

  it('attack row 7 1: a field a form needs is hidden by no row written by hand, by no undo and by no request that hides all the rest', async () => {
    const config = await appOf(me);
    const { keep = [] } = (await started(me)).personal ?? {};
    const form = blockOf(config, NEW_COMPANY, 'form');
    const key = `${form.id}#fields`;
    const all = [...(containersOf(config, NEW_COMPANY).get(key) ?? [])];
    const needed = all.filter((id) => keep.includes(`${key}/${id}`));
    const rest = all.filter((id) => !needed.includes(id));
    expect(needed.length).toBeGreaterThan(0);
    expect(rest.length).toBeGreaterThan(1);

    // Written by hand: hidden now, and hidden in what an undo goes back to.
    await storeRaw(me, NEW_COMPANY, { [key]: hidden(...needed) }, { [key]: hidden(...all) });
    expect(await told(me)).toEqual({});
    const undone = await undo(me, NEW_COMPANY);
    expect(undone).toEqual(ok({ [key]: hidden(...rest) }));
    expect(await told(me)).toEqual({ [NEW_COMPANY]: { [key]: hidden(...rest) } });
    expect(await undo(me, NEW_COMPANY)).toEqual(ok({}));
    await reset(me, null);

    // Everything else of the form in one request, and then it among them: all or none.
    const others = rest.map((id) => hide(key, id));
    expect(await change(me, NEW_COMPANY, others)).toEqual(ok({ [key]: hidden(...rest) }));
    const [other] = rest as [string];
    await leavesNothing(me, async () => {
      for (const id of needed) {
        for (const ops of [
          [hide(key, id)],
          [show(key, other), hide(key, id), hide(key, other)],
          [place(key, id, null), hide(key, id)],
        ]) {
          expect(issueOf(await change(me, NEW_COMPANY, ops)), JSON.stringify(ops)).toEqual(
            refusal('must_stay'),
          );
        }
      }
    });
    // It may stand elsewhere in its section, and nobody else's form changed.
    const [first] = needed as [string];
    const section = (form.settings.sections as { fields: string[] }[]).find(({ fields }) =>
      fields.includes(first),
    ) as { fields: string[] };
    const behind = section.fields.filter((id) => id !== first).at(-1) as string;
    const moved = await change(me, NEW_COMPANY, [place(key, first, behind)]);
    expect(moved.status).toBe(200);
    const order = moved.data.layout[key]?.order ?? [];
    expect(order.indexOf(first)).toBe(order.indexOf(behind) + 1);
    expect(await told(colleague)).toEqual({});
    // The control: where no form needs it, the same field goes.
    const detail = blockOf(config, COMPANY, 'detail');
    expect(containersOf(config, COMPANY).get(`${detail.id}#fields`)?.has(first)).toBe(true);
    expect((await change(me, COMPANY, [hide(`${detail.id}#fields`, first)])).status).toBe(200);
  });

  it('attack row 7 2: a notice the company keeps visible is hidden neither by its tab, nor by a row written by hand, nor by how its id is spelt', async () => {
    const config = await appOf(me);
    const tabs = rootOf(config, COMPANY);
    const tabIds = listOf(tabs.settings.tabs).map(({ id }) => id as string);
    const tab = tabIds.at(-1) as string;
    const others = tabIds.filter((id) => id !== tab);
    const [notice] = (tabs.slots?.[tab] ?? []).map(({ id }) => id) as [string];
    const [tabsKey, slotKey] = [`${tabs.id}#tabs`, `${tabs.id}/${tab}`];
    // Hidden before the company kept it: the tab, the notice, and an entry of the menu two deep
    // with everything above it.
    const before = [
      await change(me, COMPANY, [hide(tabsKey, tab), hide(slotKey, notice)]),
      await change(me, NAVIGATION, [hide(DEALS, LIST), hide(DEALS, BOARD), hide(SALES, DEALS)]),
    ];
    expect(before.map(({ status }) => status)).toEqual([200, 200]);
    const mustStay = refusal('must_stay');

    // Spelt in capitals, as an admin may paste it.
    await keeping([notice.toUpperCase(), BOARD.toUpperCase()], async () => {
      const { personal } = await started(me);
      // It, and everything that holds it.
      const held = [notice, tabs.id, `${tabsKey}/${tab}`, BOARD, DEALS, SALES];
      expect(personal?.keep).toEqual(expect.arrayContaining(held));
      // What was hidden before is hidden in no answer.
      const tells = personal?.layouts ?? {};
      expect(tells[COMPANY]).toBeUndefined();
      expect(tells[NAVIGATION]).toEqual({ [DEALS]: hidden(LIST) });
      // By its tab, by itself, by all the other tabs at once and then it, by a mark taken and set.
      for (const ops of [
        [hide(tabsKey, tab)],
        [hide(slotKey, notice)],
        [...others.map((id) => hide(tabsKey, id)), hide(tabsKey, tab)],
        [show(tabsKey, tab), hide(tabsKey, tab)],
        [show(slotKey, notice), hide(slotKey, notice)],
        [hide(DEALS, BOARD)],
        [hide(SALES, DEALS)],
        [hide('root', SALES)],
      ]) {
        const target = ops[0]?.container.includes(tabs.id) ? COMPANY : NAVIGATION;
        const answer = await leavesNothing(me, () => change(me, target, ops));
        expect(issueOf(answer), JSON.stringify(ops)).toEqual(mustStay);
      }
      // A row written by hand that hides all of it, now and in what an undo goes back to.
      const forged = { [tabsKey]: hidden(...tabIds), [slotKey]: hidden(notice) };
      await storeRaw(me, COMPANY, forged, forged);
      for (const answer of [
        (await told(me))[COMPANY],
        (await undo(me, COMPANY)).data.layout,
        (await change(me, COMPANY, [show(tabsKey, others[0] as string)])).data.layout,
        (await told(me))[COMPANY],
      ]) {
        expect(answer?.[tabsKey]?.hidden.length).toBeGreaterThan(0);
        expect(answer?.[tabsKey]?.hidden).not.toContain(tab);
        expect(answer?.[slotKey]).toBeUndefined();
        namesOnly(config, { [COMPANY]: answer ?? {} });
      }
      // The control: its neighbours go, and it may stand first.
      const free = [hide(tabsKey, others[1] as string), place(tabsKey, tab, null)];
      expect((await change(me, COMPANY, free)).status).toBe(200);
      // A member of another role, whose app has the page too, is held the same way.
      expect(issueOf(await change(viewer, COMPANY, [hide(tabsKey, tab)]))).toEqual(mustStay);
    });
    // The control: nothing of it stays by itself.
    await reset(me, null);
    const free = await change(me, COMPANY, [hide(tabsKey, tab), hide(slotKey, notice)]);
    expect(free.status).toBe(200);
  });
});

// ---------- beside the numbered rows ----------

describe('whose it is, and who is told', () => {
  it('warm 1: two members of one role at once through one process, forty calls: each is answered and told their own alone', async () => {
    const list = columnsOf(await appOf(me), COMPANIES);
    const plan = [
      { who: me, menu: TASKS, column: list.ids[0] as string },
      { who: colleague, menu: NOTES, column: list.ids[1] as string },
    ] as const;
    for (let round = 0; round < 5; round++) {
      const calls = plan.flatMap(({ who, menu, column }) => [
        change(who, NAVIGATION, [hide('root', menu)]),
        change(who, COMPANIES, [hide(list.key, column)]),
        started(who).then(({ personal }) => ({ status: 200, data: personal?.layouts })),
        change(who, NAVIGATION, [show('root', menu), hide('root', menu)]),
      ]);
      const answers = await Promise.all(calls);
      for (const [i, answer] of answers.entries()) {
        const [own, other] = i < calls.length / 2 ? plan : [plan[1], plan[0]];
        expect(answer.status).toBe(200);
        const text = JSON.stringify(answer.data);
        expect(text).not.toContain(other.menu);
        expect(text).not.toContain(other.column);
        // What it names is its member's, and before the first change nothing.
        expect(text.includes(own.menu) || text.includes(own.column) || text === '{}', text).toBe(
          true,
        );
      }
    }
    const end = ({ menu, column }: (typeof plan)[number]) => ({
      [NAVIGATION]: { root: hidden(menu) },
      [COMPANIES]: { [list.key]: hidden(column) },
    });
    for (const one of plan) expect(await told(one.who)).toEqual(end(one));
    // One sets the other back at the moment that one changes: both end whole, one way or the other.
    const [back, changed] = await Promise.all([
      adminReset(colleague, me.userId),
      change(me, NAVIGATION, [hide('root', TODAY)]),
    ]);
    expect(back).toEqual({ status: 200, data: { ok: true } });
    expect(changed.status).toBe(200);
    expect([{}, { [NAVIGATION]: { root: hidden(TODAY) } }]).toContainEqual(await told(me));
    expect(await told(colleague)).toEqual(end(plan[1]));
  });

  it('outside 1: a preview is told nothing of an arrangement that is there, a support session is told it, and neither changes it by any of the four procedures', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    await change(colleague, NAVIGATION, [hide('root', NOTES)]);
    const mine = { [NAVIGATION]: { root: hidden(TASKS) } };
    expect(await told(w.support)).toEqual(mine);
    for (const headers of Object.values(PREVIEWS)) {
      for (const who of [me, w.support]) {
        const answer = await started(who, headers);
        expect(answer.personal).toBeUndefined();
        expect(JSON.stringify(answer)).not.toContain('"layouts"');
      }
    }
    const both = async () => ({ mine: await rows(me), theirs: await rows(colleague) });
    const before = await both();
    for (const headers of [undefined, ...Object.values(PREVIEWS)]) {
      for (const who of headers ? [me, w.support] : [w.support]) {
        const answers = [
          await change(who, NAVIGATION, [show('root', TASKS)], headers),
          await undo(who, NAVIGATION, headers),
          await reset(who, null, headers),
          await adminReset(who, colleague.userId, headers),
          await adminReset(who, me.userId, headers),
        ];
        expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403]);
      }
    }
    expect(await both()).toEqual(before);
    expect(await told(me)).toEqual(mine);
  });

  it('outside 2: a program with a key, and a visitor of the portal, are refused by each of the four handlers before a statement is sent', async () => {
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    const ctx = await w.contextOf(me);
    const apiKey = { id: newId(), tenantId: me.tenantId };
    const outside: Record<string, unknown> = {
      'a key': { ...ctx, user: null, session: null, apiKey },
      'a key beside a member': { ...ctx, apiKey },
      'a visitor of the portal': { ...ctx, portalUser: { id: newId() } },
    };
    const inputs = {
      change: { target: NAVIGATION, ops: [show('root', TASKS)] },
      undo: { target: NAVIGATION },
      reset: { target: null },
    };
    const handlers = [
      ...Object.entries(inputs).map(
        ([name, input]) => [procedures.personal.layout[name as 'undo'], input] as const,
      ),
      [procedures.personal.admin.reset, { userId: me.userId }] as const,
    ];
    const errors = new Proxy({}, { get: (_, code) => () => new Error(`contract ${String(code)}`) });
    await leavesNothing(me, async () => {
      for (const [who, context] of Object.entries(outside)) {
        for (const [procedure, input] of handlers) {
          let thrown: unknown;
          const sent = await countStatements(async () => {
            const call = { input, context, errors, path: [], procedure, signal: undefined };
            thrown = await procedure['~orpc']
              .handler({ ...call, lastEventId: undefined } as never)
              .then(
                () => 'answered',
                (error: unknown) => error,
              );
          });
          expect(thrown, who).toMatchObject({ code: 'FORBIDDEN', message: 'Not allowed' });
          expect(sent, who).toBe(0);
        }
      }
    });
  });

  it('told 1: every row a change, an undo, a reset and an admin’s reset write stands in a table the archive leaves out, or is a row it leaves out', async () => {
    /** The rows of the workspace in every table of both databases that names a workspace. */
    const counts = async () => {
      const out = new Map<string, number>();
      for (const [database, column] of [
        ['tenant', 'tenant_id'],
        ['platform', 'tenant_id'],
        ['platform', 'organization_id'],
      ] as const) {
        await withConn('migrator', database, async (c) => {
          const tables = (await c.query(
            `select quote_ident(n.nspname) || '.' || quote_ident(c.relname) as name
               from pg_class c
               join pg_namespace n on n.oid = c.relnamespace
               join pg_attribute a on a.attrelid = c.oid and a.attname = $1 and not a.attisdropped
              where c.relkind in ('r', 'p') and not c.relispartition
                and n.nspname not in ('pg_catalog', 'information_schema')
              order by 1`,
            [column],
          )) as { name: string }[];
          await c.query('begin');
          try {
            await c.query(`select set_config('app.tenant_id', $1, true)`, [me.tenantId]);
            for (const { name } of tables) {
              const [row] = (await c.query(
                `select count(*)::int as n from ${name} where ${column}::text = $1`,
                [me.tenantId],
              )) as { n: number }[];
              out.set(`${database} ${name}`, row?.n ?? 0);
            }
          } finally {
            await c.query('rollback');
          }
        });
      }
      return out;
    };
    const newest = async (table: string) => {
      const [row] = await asMigrator<{ id: string | null }>(
        me.tenantId,
        `select max(t.id::text) as id from ${table} t where t.tenant_id = $1::uuid`,
        [me.tenantId],
      );
      return row?.id ?? '';
    };
    // Something to set back, before the count.
    expect((await change(colleague, NAVIGATION, [hide('root', NOTES)])).status).toBe(200);
    const from = {
      audit: await newest(AUDIT_LOG_SOURCE),
      events: await newest(OUTBOX_SOURCE),
      feed: await newest('tenant.change_log'),
    };
    const before = await counts();
    expect(before.size).toBeGreaterThan(300);
    expect([...before.values()].filter((n) => n > 0).length).toBeGreaterThan(15);

    expect((await change(me, NAVIGATION, [hide('root', TASKS)])).status).toBe(200);
    expect((await change(me, DASHBOARD, [hide('nowhere', TASKS)])).status).toBe(422);
    expect((await undo(me, NAVIGATION)).status).toBe(200);
    expect((await change(me, NAVIGATION, [hide('root', NOTES)])).status).toBe(200);
    expect((await reset(me, NAVIGATION)).status).toBe(200);
    expect((await adminReset(me, colleague.userId)).status).toBe(200);

    const after = await counts();
    const grown = new Set(
      [...after].filter(([name, n]) => n !== before.get(name)).map(([name]) => name.split(' ')[1]),
    );
    // The three every change of a workspace writes to, in either of their two forms, and the
    // ticks of the feed: one row for a transaction that wrote, with no user and no subject.
    const logs = ['audit_log', 'outbox', 'change_log'].map((name) => `tenant.${name}`);
    const forms = [...logs, ...logs.map((name) => `${name}_v2`), 'feed.ticks'];
    const whole = UNEXPORTED_PERSONAL_TABLES.map((name) => `tenant.${name}`);
    expect(
      [...grown].filter((name) => !forms.includes(`${name}`) && !whole.includes(`${name}`)),
    ).toEqual([]);
    expect([...grown]).toEqual(
      expect.arrayContaining(['tenant.change_log', 'tenant.personal_layouts']),
    );

    // Of the tables that hold other rows too, each new row is one the archive and the log of the
    // workspace leave out, but for the one row that says an admin set a member back; and none says
    // what was arranged.
    const since = <T>(table: string, id: string, columns: string) =>
      asMigrator<T>(
        me.tenantId,
        `select ${columns} from ${table} t
          where t.tenant_id = $1::uuid and t.id::text > $2 order by t.id::text`,
        [me.tenantId, id],
      );
    const audit = await since<{ action: string; hidden: boolean }>(
      AUDIT_LOG_SOURCE,
      from.audit,
      `t.action, t.object_kind, t.object_id, t.detail, ${hiddenFromTenant('t')} as hidden`,
    );
    const row = (action: string, userId: string, away: boolean) => ({
      ...{ action, object_kind: 'personal', object_id: userId, detail: {}, hidden: away },
    });
    expect(audit).toEqual([
      ...Array.from({ length: 4 }, () => row('personal.changed', me.userId, true)),
      row('personal.reset', colleague.userId, false),
    ]);
    const events = await since<{ topic: string; payload: Members }>(
      OUTBOX_SOURCE,
      from.events,
      't.topic, t.payload',
    );
    const event = (userId: string) => ({ topic: 'personal.changed', payload: { userId } });
    expect(events).toEqual([
      ...Array.from({ length: 4 }, () => event(me.userId)),
      event(colleague.userId),
    ]);
    const feed = await since<Members>(
      'tenant.change_log',
      from.feed,
      't.subject, t.user_id::text as user_id, t.type_id, t.record_id, t.kind, t.version',
    );
    expect(feed.map(({ subject, user_id }) => [subject, user_id])).toEqual([
      ...Array.from({ length: 4 }, () => ['personal', me.userId]),
      ['personal', colleague.userId],
    ]);
    const all = JSON.stringify([audit, events, feed]);
    for (const what of [TASKS, NOTES, NAVIGATION, DASHBOARD, 'nowhere']) {
      expect(all).not.toContain(what);
    }
  });

  it('assistant 1: the assistant changes an arrangement only with the member’s own yes, for that member alone, and is found by no question about records', async () => {
    const ctx = await w.contextOf(me);
    const mode = async () => 'on' as const;
    const inputs: Record<string, unknown> = {
      'personal.layout.change': { target: NAVIGATION, ops: [hide('root', TASKS)] },
      'personal.layout.undo': { target: NAVIGATION },
      'personal.layout.reset': { target: null },
      'personal.admin.reset': { userId: colleague.userId },
    };
    await change(me, NAVIGATION, [hide('root', NOTES)]);
    await change(colleague, NAVIGATION, [hide('root', NOTES)]);
    const theirs = await rows(colleague);
    // Unasked, or by a permit, whatever it names: none of the four.
    await leavesNothing(me, async () => {
      for (const [path, input] of Object.entries(inputs)) {
        for (const approval of ['none', 'permit'] as const) {
          const result = await runAction(ctx, path, input, approval, { mode });
          expect(result, `${path} ${approval}`).toEqual({ ok: false, code: 'NOT_APPROVED' });
        }
      }
    });
    expect(await rows(colleague)).toEqual(theirs);
    // Not for a support session and not in a preview, even with a yes.
    await leavesNothing(me, async () => {
      const outside = [
        await w.contextOf(w.support),
        ...(await Promise.all(Object.values(PREVIEWS).map((headers) => w.contextOf(me, headers)))),
      ];
      for (const other of outside) {
        for (const [path, input] of Object.entries(inputs)) {
          const result = await runAction(other, path, input, 'confirmed', { mode });
          expect(result, path).toEqual({ ok: false, code: 'FORBIDDEN' });
        }
        expect(findActions(other, { query: 'arrange my menu' })).toEqual([]);
      }
    });
    // With the member's yes it is the member's own row that changes, and the answer names no record.
    const run = await runAction(
      ctx,
      'personal.layout.change',
      inputs['personal.layout.change'],
      'confirmed',
      { mode },
    );
    expect(run).toEqual({
      ok: true,
      output: { layout: { root: hidden(NOTES, TASKS) } },
      grounds: 'overflow',
    });
    expect(await rows(colleague)).toEqual(theirs);
    // A page that is not in the member's app is no target for it either.
    const nowhere = { target: newId(), ops: [hide('root', TASKS)] };
    expect(await runAction(ctx, 'personal.layout.change', nowhere, 'confirmed', { mode })).toEqual({
      ok: false,
      code: 'NOT_FOUND',
    });

    // TUP1-F2: the rows are found by the words of an arrangement, and stand behind the change of a
    // record for what is asked about records, for a member who has both.
    const found = (query: string) => findActions(ctx, { query }).map(({ path }) => path);
    for (const query of ['arrange my menu', 'hide a column of my layout', 'reorder the columns']) {
      expect(found(query)[0], query).toBe('personal.layout.change');
    }
    for (const query of ['move a deal', 'show the deals', 'edit a company', 'set a deal to won']) {
      const paths = found(query);
      const [mine, records] = ['personal.', 'records.'].map((group) =>
        paths.findIndex((path) => path.startsWith(group)),
      ) as [number, number];
      expect(records, query).toBeGreaterThan(-1);
      expect(mine === -1 || mine > records, `${query}: ${paths.join(' ')}`).toBe(true);
    }
    expect(found('move a deal')[0]).toBe('records.update');
  });
});
