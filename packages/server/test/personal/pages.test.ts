// `personal.pages` through the API (TUP3S03; autobuild/archive/TUP3/SPEC.md Q47.302, Q47.304): what is stored,
// that it is only what the member may show now, that a command sent twice makes one page, every
// refusal with nothing written behind it, and that nothing of a page stands anywhere but in its row.
// Who gets whose page is the matrix (rows/tup3.ts); the statements below the API, the part in the
// start of the app and forgetting are pages-part.test.ts.
import { format } from 'node:util';
import type { ScreenDoc } from '@erp/api-contract/screen';
import { type BlockNode, PERSONAL_LIMITS } from '@erp/config';
import { type Actor, AUDIT_LOG_SOURCE, OUTBOX_SOURCE, personalUser, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { permissionsVersion } from '../../src/context.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { createOwnPage, updateOwnPage } from '../../src/personal/pages.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { rowsOf } from '../notifications/support.ts';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  LIMITED_ROLE,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  type RoleName,
} from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { elsewhere, whileHeld } from './held.ts';
import {
  createPersonalWorld,
  type Person,
  type PersonalWorld,
  type WireAnswer,
} from './support.ts';

afterEach(() => {
  usePersonalSwitch(null);
  vi.restoreAllMocks();
});
afterAll(removeSupportStaff);

const CASE_MS = 60_000;
let w: PersonalWorld;
/** Members of the workspace beside the two of the world; `limited` sees no amount of a deal. */
let members: Record<RoleName, Person>;
beforeAll(async () => {
  w = await createPersonalWorld();
  members = Object.fromEntries(
    Object.entries(w.a.members).map(([role, { userId, session }]) => [
      role,
      { ...w.owner, userId, cookie: session.cookie },
    ]),
  ) as Record<RoleName, Person>;
}, 240_000);

// ---------- what is put on a page ----------

/** What stands on every page of this file, and must be nowhere but in its row. */
const TITLE = 'own page SENTINEL-T';
const TEXT = 'SENTINEL-X on the page';

const block = (type: string, settings: unknown, more: Partial<BlockNode> = {}): BlockNode => ({
  id: newId(),
  type,
  v: 1,
  settings: settings as BlockNode['settings'],
  ...more,
});
const text = (en = TEXT, more: Partial<BlockNode> = {}) => block('text', { text: { en } }, more);
const list = (more: Record<string, unknown> = {}) =>
  block('list', { typeId: DEAL, columns: [{ field: NAME }], ...more });
const amounts = () => list({ columns: [{ field: AMOUNT }] });
/**
 * A page of `4 * count` numbers of `1e+300`: 6 bytes each in JSON, 301 in the column. The request
 * says `1e+300` too, so it goes over the wire as short as it is.
 */
const numbers = (count: number) => {
  const right = Array.from({ length: count }, () => ({ value: 1e300 }));
  const filter = { v: 1, root: { op: 'in', left: { field: PROBABILITY }, right } };
  return text(TEXT, { children: Array.from({ length: 4 }, () => list({ filter })) });
};

// ---------- calls ----------

interface Issue {
  path: string;
  code: string;
}
interface Listed {
  id: string;
  title: string;
  position: number;
  version: number;
}
const create = (who: Person, input: Record<string, unknown> = {}) =>
  w.call(who, 'personal.pages.create', {
    title: TITLE,
    root: text(),
    commandId: newId(),
    ...input,
  });
const update = (who: Person, input: Record<string, unknown>) =>
  w.call(who, 'personal.pages.update', { expectedVersion: 1, ...input });
const remove = (who: Person, id: string) => w.call(who, 'personal.pages.remove', { id });

const ok = <T>({ status, data }: WireAnswer): T => {
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const made = (answer: WireAnswer) => ok<{ pageId: string }>(answer).pageId;
const listed = async (who: Person) =>
  ok<{ pages: Listed[] }>(await w.call(who, 'personal.pages.list', {})).pages;
const issuesOf = ({ status, data }: WireAnswer): Issue[] => {
  const { code, data: more } = data as { code: string; data?: { issues: Issue[] } };
  expect([status, code], JSON.stringify(data)).toEqual([422, 'VALIDATION']);
  return more?.issues ?? [];
};
/** The one answer to every id that is no page of the caller. */
const NOT_THERE = { status: 404, data: { code: 'NOT_FOUND' } };

interface Row extends Listed {
  screen: ScreenDoc;
  command_id: string;
}
/** The rows of a member, read past the product. */
const stored = (who: Person) =>
  rowsOf<Row>(
    who.tenantId,
    `select id, title, position, version, screen, command_id from tenant.personal_pages
      where tenant_id = $1::uuid and user_id = $2::uuid order by position, id`,
    [who.tenantId, who.userId],
  );
/** How many audit rows and events the changes of a member have left. */
const traces = async (who: Person): Promise<{ audits: number; events: number }> => {
  const [n] = await rowsOf<{ audits: number; events: number }>(
    who.tenantId,
    `select (select count(*)::int from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid
                and a.action = 'personal.changed' and a.object_id = $2) as audits,
            (select count(*)::int from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid
                and o.topic = 'personal.changed' and o.payload ->> 'userId' = $2) as events`,
    [who.tenantId, who.userId],
  );
  return n as { audits: number; events: number };
};
/** Runs a call that must change nothing: no row, no audit row, no event. */
async function without<T>(who: Person, call: () => Promise<T>): Promise<T> {
  const before = [await stored(who), await traces(who)];
  const answer = await call();
  expect([await stored(who), await traces(who)]).toEqual(before);
  return answer;
}
/** The member without a page, and with `count` new ones; their ids in the order of the menu. */
async function start(who: Person, count = 0): Promise<string[]> {
  await forgetPersonal(who.tenantId, who.userId);
  const ids: string[] = [];
  const page = { title: TITLE, screen: { format: 1, title: '', root: text() } as ScreenDoc };
  for (let i = 0; i < count; i++) {
    ids.push(await createOwnPage(w.a.db, actorOf(who), userOf(who), newId(), page));
  }
  return ids;
}
const userOf = (who: Person) => personalUser(who.tenantId, who.userId);
const actorOf = (who: Person): Actor => ({
  userId: who.userId,
  staffId: null,
  requestId: 'pages-tests',
});

// ---------- making ----------

describe('personal.pages.create', () => {
  it('own page: keeps what the check made of it, not what was sent, last in the menu', async () => {
    const { owner } = w;
    await start(owner);
    const root = text(TEXT, { children: [list()] });
    const commandId = newId();
    const first = made(await create(owner, { title: `  ${TITLE}\u202e\n `, root, commandId }));
    const second = made(await create(owner));
    const [page, next] = await stored(owner);
    expect(page).toMatchObject({ id: first, title: TITLE, position: 0, version: 1 });
    expect(page?.command_id).toBe(commandId);
    expect(next).toMatchObject({ id: second, position: 1, version: 1 });
    // The blocks and settings as sent, with ids of the server and no title of its own.
    expect(page?.screen).toEqual({
      format: 1,
      title: '',
      root: {
        ...root,
        id: expect.any(String),
        children: [{ ...root.children?.[0], id: expect.any(String) }],
      },
    });
    for (const { id } of [root, ...(root.children ?? [])]) {
      expect(JSON.stringify(page?.screen)).not.toContain(id);
    }
    expect(await listed(owner)).toEqual([
      { id: first, title: TITLE, position: 0, version: 1 },
      { id: second, title: TITLE, position: 1, version: 1 },
    ]);
  });

  it('own page: a new one is last also behind a gap', async () => {
    const { owner } = w;
    const [, middle] = await start(owner, 3);
    ok(await remove(owner, middle as string));
    const last = made(await create(owner));
    expect((await listed(owner)).at(-1)?.id).toBe(last);
    expect((await stored(owner)).map(({ position }) => position)).toEqual([0, 2, 3]);
  });

  it('own page: a hidden field and a type out of reach read like invented ones, and nothing is kept', async () => {
    const { limited } = members;
    await start(limited);
    const count = (typeId: string) => block('figure', { typeId, measure: { fn: 'count' } });
    for (const [hidden, invented] of [
      [amounts(), list({ columns: [{ field: newId() }] })],
      [count(COMPANY), count(newId())],
    ]) {
      const answer = await without(limited, () => create(limited, { root: hidden }));
      const issues = issuesOf(answer);
      expect(issues).toHaveLength(1);
      expect(issues[0]?.code).toBe('not_available');
      expect(issues[0]?.path).toMatch(/^root\.settings\./);
      expect(await create(limited, { root: invented })).toEqual(answer);
    }
    // Somebody who sees the field keeps the same page.
    await start(w.owner);
    made(await create(w.owner, { root: amounts() }));
  });

  it.each<[string, () => unknown, Issue]>([
    [
      'a block outside the eight',
      () => block('form', { typeId: DEAL }),
      { path: 'root', code: 'block' },
    ],
    [
      'a button',
      () => text(TEXT, { children: [block('button', { label: { en: 'Go' } })] }),
      { path: 'root.children.0', code: 'block' },
    ],
    [
      'an action in the settings',
      () => list({ action: { kind: 'navigate', pageId: newId() } }),
      { path: 'root.settings', code: 'settings' },
    ],
    [
      'an event on a block',
      () => ({ ...text(), events: { onClick: [{ kind: 'deleteRecord' }] } }),
      { path: 'root', code: 'shape' },
    ],
    [
      'the delete button of a detail',
      () => block('detail', { typeId: DEAL, recordId: newId(), showDelete: true }),
      { path: 'root.settings.showDelete', code: 'settings' },
    ],
    ['no block', () => 'x', { path: 'root', code: 'shape' }],
    ['nothing', () => null, { path: 'root', code: 'shape' }],
    ['a text no column holds', () => text('a\0b'), { path: 'root', code: 'shape' }],
    ['too much', () => text('x'.repeat(33_000)), { path: 'root', code: 'too_large' }],
  ])('own page: %s is refused, and nothing is kept', async (_, root, issue) => {
    const { sales } = members;
    await start(sales);
    const answer = await without(sales, () => create(sales, { root: root() }));
    const issues = issuesOf(answer);
    expect(issues.map(({ path, code }) => ({ path, code }))).toContainEqual(issue);
    for (const { path } of issues) expect(path).toMatch(/^root(\.|$)/);
  });

  it('own page: a link in a text is kept as that text and nothing else', async () => {
    const { owner } = w;
    await start(owner);
    const link = 'See [the bank](javascript:alert(1)) and <a href="https://a.example">this</a>';
    made(await create(owner, { root: text(link) }));
    const [page] = await stored(owner);
    expect(page?.screen.root).toEqual({
      id: expect.any(String),
      type: 'text',
      v: 1,
      settings: { text: { en: link } },
    });
  });

  it('own page: a title is 1 to 120 characters that show something', async () => {
    const { sales } = members;
    await start(sales);
    for (const title of ['', '  \n', '\u200b\u202e', '\0']) {
      expect(issuesOf(await without(sales, () => create(sales, { title })))).toEqual([
        { path: 'title', code: 'required' },
      ]);
    }
    expect(issuesOf(await create(sales, { title: 'x'.repeat(121) }))).toEqual([
      { path: 'title', code: 'too_long' },
    ]);
    // Counted as the column counts: 120 characters of two code units each.
    const wide = '\u{1F600}'.repeat(120);
    made(await create(sales, { title: wide }));
    expect((await listed(sales)).map(({ title }) => title)).toEqual([wide]);
    // Both are said at once.
    const both = issuesOf(await create(sales, { title: '', root: 'x' }));
    expect(both.map(({ path }) => path)).toEqual(['title', 'root']);
  });

  it('own page: the 31st is refused with the final code, and nothing is kept', async () => {
    const { sales } = members;
    await start(sales, PERSONAL_LIMITS.pages);
    expect(issuesOf(await without(sales, () => create(sales)))).toEqual([
      { path: 'pages', code: 'too_many' },
    ]);
    // What is wrong with the page is said first.
    expect(issuesOf(await create(sales, { title: '' }))).toEqual([
      { path: 'title', code: 'required' },
    ]);
    const [first] = await listed(sales);
    ok(await remove(sales, first?.id as string));
    made(await create(sales));
  });
});

// ---------- the same command again ----------

/** Ends the connection that waits for the transaction of `c`, as a process that dies there. */
const killWaiting = (c: SqlRunner) =>
  c.query(
    `select pg_terminate_backend(a.pid) from pg_stat_activity a
      where pg_backend_pid() = any(pg_blocking_pids(a.pid))`,
  );

describe('a command sent twice', () => {
  it('own page: kept twice, killed: two at one moment, one whose answer is lost and one that dies, all repeated, make 1 page', async () => {
    const { owner } = w;
    // Two at the same moment.
    await start(owner);
    let input: Record<string, unknown> = { commandId: newId() };
    const answers = await Promise.all([create(owner, input), create(owner, input)]);
    expect(new Set(answers.map(made)).size).toBe(1);
    expect(await stored(owner)).toHaveLength(1);

    // Committed, and nobody heard the answer.
    await start(owner);
    input = { commandId: newId() };
    await create(owner, input);
    const repeated = made(await without(owner, () => create(owner, input)));
    expect((await stored(owner)).map(({ id }) => id)).toEqual([repeated]);

    // Dead while its row is written: another transaction holds the place of that row.
    await start(owner, 1);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const commandId = newId();
    const died = await whileHeld(
      owner,
      (c) =>
        c.query(
          `insert into tenant.personal_pages
             (tenant_id, user_id, id, title, screen, position, command_id)
           values ($1::uuid, $2::uuid, $3::uuid, 'own page held', '{}', 9, $4::uuid)`,
          [owner.tenantId, owner.userId, newId(), commandId],
        ),
      () => create(owner, { commandId }),
      async (c) => {
        expect(await killWaiting(c)).toHaveLength(1);
        await c.query('delete from tenant.personal_pages where command_id = $1::uuid', [commandId]);
      },
    );
    expect(died).toMatchObject({ status: 'fulfilled' });
    if (died.status === 'fulfilled') expect(died.value.status).toBeGreaterThanOrEqual(500);
    expect(await stored(owner)).toHaveLength(1);
    const again = made(await create(owner, { commandId }));
    expect(made(await create(owner, { commandId }))).toBe(again);
    expect((await stored(owner)).filter((row) => row.command_id === commandId)).toHaveLength(1);
  });

  it('own page: a repeat answers the first id whatever it says now, and leaves no second trace', async () => {
    const { owner } = w;
    await start(owner);
    const commandId = newId();
    const first = made(await create(owner, { commandId }));
    for (const input of [
      {},
      { title: 'own page, another' },
      { title: '' },
      { title: 'x'.repeat(500) },
      { root: block('frame', {}) },
      { root: null },
    ]) {
      const answer = await without(owner, () => create(owner, { commandId, ...input }));
      expect(made(answer)).toBe(first);
    }
  });

  it('own page: a repeat after a right the page needs went away answers the first id', async () => {
    const { colleague } = w;
    await start(colleague);
    const input = { root: amounts(), commandId: newId() };
    const first = made(await create(colleague, input));
    const actor = { userId: null, staffId: null, requestId: 'pages-tests' };
    await setUserRoles(w.a.db, actor, colleague.userId, [LIMITED_ROLE]);
    try {
      expect(made(await create(colleague, input))).toBe(first);
      // The right is gone: a new command is refused.
      const [issue] = issuesOf(await create(colleague, { ...input, commandId: newId() }));
      expect(issue?.code).toBe('not_available');
    } finally {
      await setUserRoles(w.a.db, actor, colleague.userId, [ROLE_IDS.admin]);
    }
  });

  it('own page: a repeat of the 30th answers its id, a new command after it is one too many', async () => {
    const { sales } = members;
    await start(sales, PERSONAL_LIMITS.pages - 1);
    const commandId = newId();
    const last = made(await create(sales, { commandId }));
    expect(made(await create(sales, { commandId }))).toBe(last);
    expect(issuesOf(await create(sales))).toEqual([{ path: 'pages', code: 'too_many' }]);
    expect(await stored(sales)).toHaveLength(PERSONAL_LIMITS.pages);
  });

  it('own page: two different ones at 29 pages make one, and the count waits for a change under way', async () => {
    const { sales } = members;
    await start(sales, PERSONAL_LIMITS.pages - 1);
    const answers = await Promise.all([create(sales), create(sales)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 422]);
    expect(await stored(sales)).toHaveLength(PERSONAL_LIMITS.pages);

    // Certain: the 30th is written, not committed, while another one is made.
    await start(sales, PERSONAL_LIMITS.pages - 1);
    const other = await whileHeld(
      sales,
      async (c) => {
        await c.query(
          `select 1 from tenant.personal_users
            where tenant_id = $1::uuid and user_id = $2::uuid for update`,
          [sales.tenantId, sales.userId],
        );
        await c.query(
          `insert into tenant.personal_pages
             (tenant_id, user_id, id, title, screen, position, command_id)
           values ($1::uuid, $2::uuid, $3::uuid, 'own page held', '{}', 99, $4::uuid)`,
          [sales.tenantId, sales.userId, newId(), newId()],
        );
      },
      () => create(sales),
    );
    expect(other.status).toBe('fulfilled');
    if (other.status === 'fulfilled') {
      expect(issuesOf(other.value)).toEqual([{ path: 'pages', code: 'too_many' }]);
    }
  });

  it("own page: a colleague's same command id makes a page of their own", async () => {
    const { owner, colleague } = w;
    await start(owner);
    await start(colleague);
    const commandId = newId();
    const mine = made(await create(owner, { commandId }));
    const theirs = made(await create(colleague, { commandId, title: 'own page of a colleague' }));
    expect(theirs).not.toBe(mine);
    expect((await stored(owner)).map(({ id }) => id)).toEqual([mine]);
    expect((await stored(colleague)).map(({ id }) => id)).toEqual([theirs]);
  });

  it('own page: the command of a page removed since makes a new one', async () => {
    const { owner } = w;
    await start(owner);
    const commandId = newId();
    const first = made(await create(owner, { commandId }));
    ok(await remove(owner, first));
    const second = made(await create(owner, { commandId }));
    expect(second).not.toBe(first);
    expect(await stored(owner)).toHaveLength(1);
  });

  it('own page: a command id that is none is refused, and the log of commands holds none of them', async () => {
    const { owner } = w;
    await start(owner);
    for (const commandId of ['', 'x', newId().toUpperCase(), `${newId()}\0`]) {
      expect(issuesOf(await without(owner, () => create(owner, { commandId })))).toEqual([
        { path: 'commandId', code: 'invalid_format' },
      ]);
    }
    const commandId = newId();
    made(await create(owner, { commandId }));
    const logged = await rowsOf(
      owner.tenantId,
      'select 1 from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid',
      [owner.tenantId, commandId],
    );
    expect(logged).toEqual([]);
  });
});

// ---------- changing ----------

describe('personal.pages.update', () => {
  it('own page: changes what it is given and keeps the rest; the version rises by one each time', async () => {
    const { owner } = w;
    const [id] = (await start(owner, 1)) as [string];
    const [before] = await stored(owner);
    expect(ok(await update(owner, { id, title: ' own page renamed ' }))).toEqual({ version: 2 });
    const [renamed] = await stored(owner);
    expect(renamed).toEqual({ ...before, title: 'own page renamed', version: 2 });
    const root = list();
    expect(ok(await update(owner, { id, root, expectedVersion: 2 }))).toEqual({ version: 3 });
    const [changed] = await stored(owner);
    expect(changed).toEqual({
      ...renamed,
      version: 3,
      screen: { format: 1, title: '', root: { ...root, id: expect.any(String) } },
    });
    // What is stored is what the check made: never the ids that were sent.
    expect(changed?.screen.root.id).not.toBe(root.id);
    // Also written in capitals the id is the same page's.
    ok(await update(owner, { id: id.toUpperCase(), title: TITLE, expectedVersion: 3 }));
  });

  it('own page: a place from 0, past the end the last; all are numbered again and only this one gets a version', async () => {
    const { owner } = w;
    const ids = await start(owner, 6);
    // Two gaps first: the numbers the menu had are not those it gets.
    for (const at of [1, 3]) ok(await remove(owner, ids[at] as string));
    let order = [ids[0], ids[2], ids[4], ids[5]] as string[];
    const versions = new Map(order.map((id) => [id, 1]));
    for (const [from, to] of [
      [3, 0],
      [0, 2],
      [1, 1],
      [0, 3],
      [2, 1000],
      [3, 1],
    ] as const) {
      const id = order[from] as string;
      const expectedVersion = versions.get(id) as number;
      const { version } = ok<{ version: number }>(
        await update(owner, { id, position: to, expectedVersion }),
      );
      expect(version).toBe(expectedVersion + 1);
      versions.set(id, version);
      order = order.filter((each) => each !== id);
      order.splice(to, 0, id);
      expect(await listed(owner)).toEqual(
        order.map((each, position) => ({
          id: each,
          title: TITLE,
          position,
          version: versions.get(each),
        })),
      );
    }
    // The start of the app has the same order.
    const { data } = await w.call(owner, 'config.resolved');
    const { pages } = (data as { personal: { pages: Listed[] } }).personal;
    expect(pages.map(({ id }) => id)).toEqual(order);
  });

  it('own page: unknown, removed, a colleague’s and no id at all are one answer, said before anything else', async () => {
    const { owner, colleague, stranger } = w;
    const [gone, mine] = (await start(owner, 2)) as [string, string];
    ok(await remove(owner, gone));
    const [theirs] = (await start(colleague, 1)) as [string];
    const elsewhereId = made(await create(stranger));
    for (const id of [newId(), gone, theirs, elsewhereId, 'x', `${mine}x`, '\0', '']) {
      for (const input of [
        { title: 'own page' },
        { position: 0 },
        // Wrong in every other way too.
        { title: '', root: 'x', position: 3, expectedVersion: 77 },
      ]) {
        const answer = await without(owner, () => update(owner, { id, ...input }));
        expect(answer, id).toMatchObject(NOT_THERE);
        expect(answer.data).not.toHaveProperty('data');
      }
      expect(await without(owner, () => remove(owner, id)), id).toMatchObject(NOT_THERE);
    }
    expect((await stored(colleague)).map(({ id, version }) => [id, version])).toEqual([
      [theirs, 1],
    ]);
  });

  it('own page: a stale version is a conflict that says nothing of the page, before what is wrong with the input', async () => {
    const { owner } = w;
    const [id] = (await start(owner, 2)) as [string];
    ok(await update(owner, { id, title: 'own page SENTINEL-N' }));
    for (const input of [{ title: 'own page' }, { position: 1 }, { title: '', root: 'x' }]) {
      for (const expectedVersion of [1, 3, -1, Number.MAX_SAFE_INTEGER]) {
        const answer = await without(owner, () => update(owner, { id, expectedVersion, ...input }));
        expect(answer).toMatchObject({
          status: 409,
          data: { code: 'CONFLICT', data: { reason: 'version' } },
        });
        expect(JSON.stringify(answer)).not.toMatch(/SENTINEL/);
        expect(JSON.stringify(answer)).not.toContain(id);
      }
    }
  });

  it('own page: a change is judged like a new page, and nothing of a refused one is kept, not its place either', async () => {
    const { limited } = members;
    const [id] = (await start(limited, 2)) as [string];
    const cases: [Record<string, unknown>, string, string][] = [
      [{ title: '\u200b' }, 'title', 'required'],
      [{ title: 'x'.repeat(121) }, 'title', 'too_long'],
      [{ root: null }, 'root', 'shape'],
      [{ root: block('button', {}) }, 'root', 'block'],
      [{ root: amounts() }, 'root.settings.columns.0.field', 'not_available'],
    ];
    for (const [input, path, code] of cases) {
      const answer = await without(limited, () => update(limited, { id, position: 1, ...input }));
      expect(issuesOf(answer)).toEqual([{ path, code }]);
    }
    // None of the three, and a place that is none: the contract refuses the call.
    for (const input of [{}, { position: -1 }, { position: 0.5 }]) {
      const answer = await without(limited, () => update(limited, { id, ...input }));
      expect(answer.status).toBe(400);
    }
  });

  it("own page: a new place waits for the user's row before it touches a page, then locks them in the order of their ids", async () => {
    const { sales } = members;
    const ids = await start(sales, 4);
    // The menu runs against the order of the ids.
    const byId = [...ids].sort();
    for (const [position, id] of [...byId].reverse().entries()) {
      const version = (await listed(sales)).find((page) => page.id === id)?.version;
      ok(await update(sales, { id, position, expectedVersion: version }));
    }
    const [lowest, ...others] = byId as [string, ...string[]];
    const free = (which: string[]) =>
      elsewhere(
        sales,
        `select id from tenant.personal_pages where id = any($1::uuid[])
          order by id for update nowait`,
        [which],
      );
    /** Moves the second of them while `hold` stands; the pages `still` are free meanwhile. */
    const moveWhile = async (position: number, hold: string, held: string, still: string[]) => {
      const [, id] = byId;
      const expectedVersion = (await listed(sales)).find((page) => page.id === id)?.version;
      const moved = await whileHeld(
        sales,
        (c) => c.query(`${hold} = $1::uuid for update`, [held]),
        () => update(sales, { id, position, expectedVersion }),
        async () => expect(await free(still)).toEqual(still.map((each) => ({ id: each }))),
      );
      expect(moved).toMatchObject({ status: 'fulfilled', value: { status: 200 } });
    };
    // Somebody holds the user's row, as forgetting does at its end: every page is still free.
    await moveWhile(0, 'select 1 from tenant.personal_users where user_id', sales.userId, byId);
    // Somebody holds the first of them, as a batch of forgetting does: the others are still free.
    await moveWhile(3, 'select 1 from tenant.personal_pages where id', lowest, others);
    // It waits for that one too when it keeps its place and gets no new number: what locks the pages
    // is their reading, before any of them is written.
    const first = (await listed(sales)).find(({ id }) => id === lowest);
    ok(await update(sales, { id: lowest, position: 0, expectedVersion: first?.version }));
    await moveWhile(2, 'select 1 from tenant.personal_pages where id', lowest, others);
  });

  it(
    'own page: new places and forgetting at one moment, 20 rounds: no deadlock, and no row is left',
    async () => {
      const { sales } = members;
      for (let round = 0; round < 20; round++) {
        const ids = await start(sales, 4);
        const results = await Promise.all([
          forgetPersonal(sales.tenantId, sales.userId).then(() => ({ status: 200, data: null })),
          ...ids.map((id, i) => update(sales, { id, position: 3 - i })),
          create(sales).then(async (answer) => {
            // Made behind the erasure it stays, with its mark; that is a new page, not one left over.
            const { pageId } = answer.data as { pageId: string };
            await remove(sales, pageId);
            return answer;
          }),
        ]);
        // Whoever came second finds no page; nothing else may go wrong.
        for (const { status, data } of results) {
          expect([200, 404], `round ${round} ${JSON.stringify(data)}`).toContain(status);
        }
        expect(await stored(sales), `round ${round}`).toEqual([]);
      }
    },
    CASE_MS,
  );
});

// ---------- what the database refuses ----------

describe('a page the column cannot hold', () => {
  it('own page: short as JSON and too long as `jsonb` is too large, for a new page and for a change', async () => {
    const { owner } = w;
    const [id] = (await start(owner, 1)) as [string];
    const root = numbers(100);
    expect(JSON.stringify(root).length).toBeLessThan(PERSONAL_LIMITS.pageBytes / 2);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const call of [
      () => create(owner, { root }),
      () => update(owner, { id, root }),
      () => update(owner, { id, root, position: 0, title: 'own page' }),
    ]) {
      const answer = await without(owner, call);
      expect(issuesOf(answer)).toEqual([{ path: 'root', code: 'too_large' }]);
    }
    expect(logged).not.toHaveBeenCalled();
    // The same page with fewer of them is kept.
    made(await create(owner, { root: numbers(40) }));
  });

  it('own page: any other refusal of the row names its code and the constraint, never the row', async () => {
    const { owner } = w;
    const [id] = (await start(owner, 1)) as [string];
    const title = `${TITLE} ${'x'.repeat(130)}`;
    const screen: ScreenDoc = { format: 1, title: '', root: text() };
    const [db, actor, who] = [w.a.db, actorOf(owner), userOf(owner)];
    for (const call of [
      () => createOwnPage(db, actor, who, newId(), { title, screen }),
      () => updateOwnPage(db, actor, who, id, { title, screen }, { expectedVersion: 1 }),
    ]) {
      const error = await without(owner, () => call().catch((e: unknown) => e));
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(
        'personal: the page was refused (23514 personal_pages_title_len)',
      );
      // With everything that hangs on it.
      expect(format('%O', error)).not.toMatch(/SENTINEL/);
    }
  });
});

// ---------- what a change leaves behind ----------

describe('what the pages leave behind', () => {
  it('own page: one audit row, event and row of the feed for each change, which name the user and nothing else', async () => {
    const { owner } = w;
    await start(owner);
    const before = await traces(owner);
    const id = made(await create(owner, { root: list() }));
    ok(await update(owner, { id, title: TITLE, position: 0 }));
    ok(await remove(owner, id));
    expect(await traces(owner)).toEqual({
      audits: before.audits + 3,
      events: before.events + 3,
    });
    const audits = await rowsOf<{ object_kind: string; detail: unknown; actor: string }>(
      owner.tenantId,
      `select a.object_kind, a.detail, a.actor_user_id::text as actor from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'personal.changed' and a.object_id = $2
        order by a.id desc limit 3`,
      [owner.tenantId, owner.userId],
    );
    const same = { object_kind: 'personal', actor: owner.userId };
    expect(audits).toEqual([
      { ...same, detail: { version: 2 } },
      { ...same, detail: {} },
      { ...same, detail: {} },
    ]);
    const events = await rowsOf(
      owner.tenantId,
      `select o.payload from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid
          and o.topic = 'personal.changed' and o.payload ->> 'userId' = $2
        order by o.id desc limit 3`,
      [owner.tenantId, owner.userId],
    );
    expect(events).toEqual(Array(3).fill({ payload: { userId: owner.userId } }));
    const feed = await rowsOf(
      owner.tenantId,
      `select subject, type_id, record_id, version from tenant.change_log
        where tenant_id = $1::uuid and user_id = $2::uuid order by id desc limit 3`,
      [owner.tenantId, owner.userId],
    );
    expect(feed).toEqual(
      Array(3).fill({ subject: 'personal', type_id: null, record_id: null, version: null }),
    );
  });

  it('own page: no title, text, id or type of a page is in any row but its own, in a log line or in an error', async () => {
    const { owner, colleague } = w;
    await start(owner);
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const root = text(TEXT, { children: [list()] });
    const commandId = newId();
    const id = made(await create(owner, { root, commandId }));
    ok(await update(owner, { id, title: `${TITLE} renamed`, root, position: 4 }));
    const errors = [
      await update(owner, { id, title: TITLE }),
      await update(owner, { id, title: TITLE.repeat(20), expectedVersion: 2 }),
      await create(owner, { root: { ...text(), surprise: TEXT } }),
      await create(owner, { root: text(TEXT, { children: [list({ typeId: newId() })] }) }),
      await create(owner, { title: '', root: numbers(100) }),
      await update(colleague, { id, title: TITLE }),
      await remove(colleague, id),
    ];
    for (const { status } of errors) expect(status).toBeGreaterThanOrEqual(400);
    const lines = logged.flatMap((spy) => spy.mock.calls.map((args) => format(...args)));
    for (const said of [JSON.stringify(errors), lines.join('\n')]) {
      for (const word of ['SENTINEL', id, DEAL, commandId]) expect(said).not.toContain(word);
    }

    // Every table with rows of a workspace but the one of the pages.
    const tables = await rowsOf<{ name: string }>(
      owner.tenantId,
      `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
          and exists (select 1 from pg_attribute a
                       where a.attrelid = c.oid and a.attname = 'tenant_id')
          and has_table_privilege(c.oid, 'select')
        order by 1`,
    );
    const names = tables.map(({ name }) => name);
    const logs = ['audit_log', 'audit_log_v2', 'outbox', 'outbox_v2', 'change_log', 'command_log'];
    expect(names).toEqual(expect.arrayContaining([...logs, 'personal_pages']));
    const holding = (words: string[]) => async (name: string) =>
      (
        await rowsOf(
          owner.tenantId,
          `select 1 from tenant.${name} t where t.tenant_id = $1::uuid
              and row_to_json(t)::text like any($2::text[]) limit 1`,
          [owner.tenantId, words.map((word) => `%${word}%`)],
        )
      ).length > 0
        ? [name]
        : [];
    const found: string[] = [];
    for (const name of names) found.push(...(await holding(['SENTINEL', id, commandId])(name)));
    expect(found).toEqual(['personal_pages']);
    // The rows of the change of a page name no type.
    const about = await rowsOf<{ said: string }>(
      owner.tenantId,
      `select row_to_json(a)::text as said from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'personal.changed'
       union all
       select row_to_json(o)::text from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and o.topic like 'personal.%'`,
      [owner.tenantId],
    );
    expect(about.length).toBeGreaterThan(2);
    expect(JSON.stringify(about)).not.toContain(DEAL);
  });

  it('own page: the next start of the app names it, and the configuration and its versions stay', async () => {
    const { owner } = w;
    await start(owner);
    interface Start {
      config: unknown;
      version: unknown;
      personal: { pages: unknown };
    }
    const opened = async () => {
      const answer = ok<Start>(await w.call(owner, 'config.resolved'));
      const { config, configVersion, attributesHash } = await w.contextOf(owner);
      return {
        ...answer,
        permissionsVersion: permissionsVersion(config.heldRoleIds, configVersion, attributesHash),
      };
    };
    const { personal: none, ...before } = await opened();
    expect(none.pages).toEqual([]);
    expect(before).toEqual({
      config: expect.any(Object),
      version: expect.any(Number),
      permissionsVersion: expect.any(Number),
    });
    const id = made(await create(owner));
    const { personal: one, ...after } = await opened();
    expect(one.pages).toEqual([{ id, title: TITLE, position: 0 }]);
    expect(after).toEqual(before);
    ok(await update(owner, { id, title: 'own page renamed' }));
    expect((await opened()).personal.pages).toEqual([
      { id, title: 'own page renamed', position: 0 },
    ]);
    ok(await remove(owner, id));
    const { personal: gone, ...last } = await opened();
    expect([gone.pages, last]).toEqual([[], before]);
  });
});
