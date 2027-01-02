// `personal.admin.reset` (TUP1S06a; autobuild/SPEC.md Q47.109, docs/design/part-47.md section 9,
// rows 1, 3 and 16): an admin puts a member's arrangement back, and neither the answer, nor what is
// written, nor the statements that run tell whether there was one. Every call goes over HTTP, with
// real sessions. That a support session, a preview and a part that is off are refused is
// matrix.test.ts.
import { Socket } from 'node:net';
import type { PersonalLayout } from '@erp/config';
import { applyDraftOps, publish } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NAVIGATION } from '../../src/personal/layouts.ts';
import { PERSONAL_OFF_FOR } from '../../src/personal/settings.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { asMigrator } from '../settings-module/rows.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  columnListsOf,
  createPersonalWorld,
  layoutRows,
  mark,
  type Person,
  type PersonalWorld,
  setLayout,
  setPersonal,
  type WireAnswer,
} from './support.ts';

/**
 * The clock of what this process keeps for a while (the switches, the network rules, the flag of the log),
 * which a case can hold: what runs out between two readings is read again, and that says nothing about them.
 * Set before any module takes `Date.now` for its own.
 */
const held = vi.hoisted(() => {
  const real = Date.now;
  const clock = { at: null as number | null, real };
  Date.now = () => clock.at ?? real();
  return clock;
});

/**
 * The texts of the statements this process sends, in their order, read at the sockets. A prepared
 * statement sends its text once for each connection, so its name is kept from the first one on:
 * this stands from before the first connection of the file until its end.
 */
const sent: string[] = [];
const realWrite = Socket.prototype.write;
const namesOf = new WeakMap<Socket, Map<string, string>>();
function note(socket: Socket, chunk: unknown): void {
  if (!(chunk instanceof Uint8Array)) return;
  const names = namesOf.get(socket) ?? new Map<string, string>();
  namesOf.set(socket, names);
  const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  const textAt = (at: number) => buf.toString('utf8', at, buf.indexOf(0, at));
  for (let at = 0; at + 5 <= buf.length; at += 1 + buf.readInt32BE(at + 1)) {
    const type = String.fromCharCode(buf[at] as number);
    // Not of the database: the rest of the write is no list of messages.
    if (!/[BCDEFHPQSXpdcf]/.test(type) || buf.readInt32BE(at + 1) < 4) return;
    const first = textAt(at + 5);
    const second = () => textAt(at + 5 + Buffer.byteLength(first) + 1);
    if (type === 'P') names.set(first, second().replace(/\s+/g, ' ').trim());
    if (type === 'B') sent.push(names.get(second()) ?? `unknown statement ${second()}`);
    if (type === 'Q') sent.push(first.replace(/\s+/g, ' ').trim());
  }
}
const writes = (texts: readonly string[]) =>
  texts.filter((text) => /\b(insert into|update|delete from)\s/i.test(text));

let w: PersonalWorld;
let db: TenantDb;
let admin: Person;
/** The member who is reset; without the grant. */
let member: Person;
/** A third member, without the grant too. */
let third: Person;
/** A layout of each of two pages of the member's app, and one of the menu. */
let arrangement: Readonly<Record<string, PersonalLayout>>;
/** Roles with one grant each: the template's admin has both, so it cannot tell which one is asked. */
const ONE_GRANT = { manageMembers: newId(), customize: newId() };
const actor = { userId: null, staffId: null, requestId: 'personal-admin-reset' };

beforeAll(async () => {
  Socket.prototype.write = function write(this: Socket, ...args: unknown[]) {
    note(this, args[0]);
    return Reflect.apply(realWrite, this, args) as boolean;
  } as typeof realWrite;
  w = await createPersonalWorld(['audit.log']);
  ({ db } = w.a);
  const draft = await applyDraftOps(db, actor, {
    expectedRev: 0,
    ops: Object.entries(ONE_GRANT).map(([grant, id]) => ({
      op: 'add' as const,
      object: {
        ...{ id, kind: 'role' as const, key: `x_${grant.toLowerCase()}` },
        body: { name: { en: grant }, grants: { [grant]: true }, rules: {} },
      },
    })),
  });
  await publish(db, actor, { baseVersion: 1, expectedRev: draft.rev });
  admin = w.owner;
  const person = ({ userId, session }: (typeof w.a.members)['sales']): Person => ({
    ...{ ...admin, userId, cookie: session.cookie },
  });
  member = person(w.a.members.sales);
  third = person(w.a.members.viewer);
  const { config } = await w.contextOf(member);
  const [one, two] = columnListsOf(config);
  if (!one || !two) throw new Error('the template has too few pages with a list');
  arrangement = {
    [NAVIGATION]: { root: { order: [], hidden: [config.navigation.at(-1)?.id as string] } },
    [one.page]: { [one.key]: { order: [], hidden: [one.ids[0] as string] } },
    [two.page]: { [two.key]: { order: [], hidden: [two.ids[0] as string] } },
  };
}, 240_000);

afterAll(() => {
  Socket.prototype.write = realWrite;
  Date.now = held.real;
});
afterAll(removeSupportStaff);
afterEach(() => {
  vi.restoreAllMocks();
  held.at = null;
});

const arrange = async (userId: string, of: TenantDb = db) => {
  for (const [target, layout] of Object.entries(arrangement)) {
    await setLayout(of, userId, target, layout);
  }
};
beforeEach(async () => {
  for (const { userId } of [admin, w.colleague, member, third])
    await setLayout(db, userId, null, null);
});

const reset = (who: Person, userId: string) => w.call(who, 'personal.admin.reset', { userId });
const OK: WireAnswer = { status: 200, data: { ok: true } };
const rows = (userId: string) => layoutRows(db, userId);

type Row = Record<string, unknown>;
/** Everything in a workspace a reset could touch or leave: the log, the events, the feed and what people made. */
async function everythingOf(tenantId: string): Promise<Record<string, Row[]>> {
  const read = (text: string) => asMigrator<Row>(tenantId, text, [tenantId]);
  const tables = await read(
    `select c.table_name as name from information_schema.columns c
      where $1::uuid is not null and c.table_schema = 'tenant' and c.column_name = 'tenant_id'
        and c.table_name like 'personal\\_%' order by 1`,
  );
  const personal = await Promise.all(
    tables.map(async ({ name }) => [
      name,
      await read(
        `select to_jsonb(t) as row from tenant.${name} t where t.tenant_id = $1::uuid
          order by to_jsonb(t)::text`,
      ),
    ]),
  );
  return {
    ...Object.fromEntries(personal),
    audit: await read(
      `select a.id::text, a.action, a.object_kind, a.object_id, a.detail,
              a.actor_user_id::text as actor, a.actor_staff_id::text as staff
         from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid order by a.id`,
    ),
    events: await read(
      `select o.id::text, o.topic, o.payload from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid order by o.id`,
    ),
    feed: await read(
      `select id::text, subject, user_id::text, type_id, record_id, kind, version
         from tenant.change_log where tenant_id = $1::uuid order by id`,
    ),
  };
}

/** Runs `run`, which must leave each of these workspaces as it was. */
async function writesNothing<T>(run: () => Promise<T>, ...others: string[]): Promise<T> {
  const look = () => Promise.all([admin.tenantId, ...others].map(everythingOf));
  const before = await look();
  expect(Object.keys(before[0] ?? {})).toEqual(
    expect.arrayContaining(['personal_users', 'personal_layouts']),
  );
  sent.length = 0;
  const answer = await run();
  // Not even something that was taken back again.
  expect(sent.length).toBeGreaterThan(0);
  expect(writes(sent).filter((text) => /personal_|audit_log|outbox/.test(text))).toEqual([]);
  expect(await look()).toEqual(before);
  return answer;
}

/** What a reset of `userId` answers, sends and leaves behind, without the ids of the new rows. */
async function tracesOf(userId: string) {
  const before = await everythingOf(admin.tenantId);
  sent.length = 0;
  const answer = await reset(admin, userId);
  expect(sent.filter((text) => text.startsWith('unknown statement'))).toEqual([]);
  const from = sent.indexOf('begin read write');
  const change = sent.slice(from, sent.indexOf('commit', from) + 1);
  // Two readings at once come in either order: all of them are compared without it.
  const statements = [...sent].sort();
  const after = await everythingOf(admin.tenantId);
  const added = (key: 'audit' | 'events' | 'feed') => {
    const known = new Set(before[key]?.map(({ id }) => id));
    return after[key]?.filter(({ id }) => !known.has(id)).map(({ id: _, ...row }) => row);
  };
  return {
    ...{ answer, change, statements },
    ...{ audit: added('audit'), events: added('events'), feed: added('feed') },
  };
}

describe('personal.admin.reset', () => {
  it('admin reset 1: with an arrangement and without one, the answer, what is written and every statement are the same', async () => {
    const { userId } = member;
    // What a process reads once, and what it keeps for a while, is read, and none of it runs out.
    held.at = held.real();
    await reset(admin, userId);
    await asMigrator(
      admin.tenantId,
      'delete from tenant.personal_users where tenant_id = $1::uuid and user_id = $2::uuid',
      [admin.tenantId, userId],
    );
    const never = await tracesOf(userId);
    await arrange(userId);
    expect(Object.keys(await rows(userId))).toHaveLength(3);
    const something = await tracesOf(userId);
    expect(await rows(userId)).toEqual({});
    const nothingLeft = await tracesOf(userId);

    expect(something.answer).toEqual(OK);
    expect(something.audit).toEqual([
      {
        ...{ action: 'personal.reset', object_kind: 'personal', object_id: userId, detail: {} },
        ...{ actor: admin.userId, staff: null },
      },
    ]);
    expect(something.events).toEqual([{ topic: 'personal.changed', payload: { userId } }]);
    expect(something.feed).toEqual([
      {
        ...{ subject: 'personal', user_id: userId, type_id: null, record_id: null },
        ...{ kind: expect.anything(), version: null },
      },
    ]);
    const mine = writes(something.change).filter((text) => text.includes('tenant.personal_'));
    expect(mine.map((text) => text.split(' ').slice(0, 3).join(' '))).toEqual([
      'insert into tenant.personal_users',
      'delete from tenant.personal_layouts',
      'update tenant.personal_users as',
    ]);
    expect(never).toEqual(something);
    expect(nothingLeft).toEqual(something);
  });

  it('admin reset 2: an id nobody has is answered the same, and nothing is written', async () => {
    await arrange(member.userId);
    // Another spelling of a member's id is not the id the workspace gave out.
    for (const id of [newId(), member.userId.toUpperCase()]) {
      expect(await writesNothing(() => reset(admin, id))).toEqual(OK);
    }
    // What is no id at all the input refuses, as everywhere.
    expect((await writesNothing(() => reset(admin, 'somebody'))).status).toBe(400);
  });

  it('admin reset 3: a member of another workspace is answered the same, and what they arranged there stays', async () => {
    const { tenantId, userId } = w.stranger;
    const there = getTenantDb(tenantId);
    await arrange(userId, there);
    const theirs = await layoutRows(there, userId);
    expect(Object.keys(theirs)).toHaveLength(3);
    expect(await writesNothing(() => reset(admin, userId), tenantId)).toEqual(OK);

    // As a member of both, they are reset in the admin's workspace alone.
    const membership = (text: string) =>
      withConn('migrator', 'platform', (c) => c.query(text, [admin.tenantId, userId]));
    await membership(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       values (gen_random_uuid(), $1::uuid, $2::uuid, 'member', now())`,
    );
    try {
      await arrange(userId);
      const before = await everythingOf(tenantId);
      expect(await reset(admin, userId)).toEqual(OK);
      expect(await rows(userId)).toEqual({});
      expect(await everythingOf(tenantId)).toEqual(before);
    } finally {
      await membership(
        'delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      );
    }
  });

  it('admin reset 4: somebody who has left is answered the same, and nothing is written', async () => {
    const { userId } = w.a.members.limited;
    await arrange(userId);
    const gone = await w.call(admin, 'members.remove', { userId });
    expect(gone.status).toBe(200);
    // What they arranged is still there: the sweep takes it later.
    expect(Object.keys(await rows(userId))).toHaveLength(3);
    expect(await writesNothing(() => reset(admin, userId))).toEqual(OK);
  });

  it('admin reset 5: without the grant it is refused, for a colleague, for oneself and for nobody, and nothing is written', async () => {
    await arrange(third.userId);
    await arrange(member.userId);
    for (const id of [third.userId, member.userId, newId()]) {
      const refused = await writesNothing(() => reset(member, id));
      expect(refused).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    }
    // The control: with it they are reset.
    expect(await reset(admin, third.userId)).toEqual(OK);
    expect(await rows(third.userId)).toEqual({});

    // It is `manageMembers` that is asked for: another grant does not do, and that one is enough.
    const hold = (...roles: string[]) => setUserRoles(db, actor, third.userId, roles);
    try {
      await hold(ROLE_IDS.viewer, ONE_GRANT.customize);
      const refused = await writesNothing(() => reset(third, member.userId));
      expect(refused).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
      await hold(ROLE_IDS.viewer, ONE_GRANT.manageMembers);
      expect(await reset(third, member.userId)).toEqual(OK);
      expect(await rows(member.userId)).toEqual({});
    } finally {
      await hold(ROLE_IDS.viewer);
    }
  });

  it('admin reset 6: the member’s own fields and pages stay, and so do their marks', async () => {
    const { userId } = member;
    await arrange(userId);
    await mark(db, userId, { fields: true, pages: true });
    /** All that people made in this workspace but their arrangements, and the member's marks. */
    const look = async () => {
      const { audit: _a, events: _e, feed: _f, ...made } = await everythingOf(admin.tenantId);
      const { personal_layouts: _l, personal_users: users = [], ...others } = made;
      const all = users.map(({ row }) => row as Row);
      return { others, user: all.find((row) => row.user_id === userId) };
    };
    const before = await look();
    expect(before.user).toMatchObject({ has_layout: true, has_fields: true, has_pages: true });
    expect(await reset(admin, userId)).toEqual(OK);
    expect(await rows(userId)).toEqual({});
    expect(await look()).toEqual({ ...before, user: { ...before.user, has_layout: false } });
    await mark(db, userId, { fields: false, pages: false });
  });

  it('admin reset 7: a member the personal layer is off for can be reset too', async () => {
    const { userId } = member;
    await arrange(userId);
    await setPersonal(db, PERSONAL_OFF_FOR, [userId]);
    try {
      // The control: it is off for them.
      const own = await w.call(member, 'personal.layout.reset', { target: null });
      expect(own.status).toBe(404);
      expect(await reset(admin, userId)).toEqual(OK);
      expect(await rows(userId)).toEqual({});
    } finally {
      await setPersonal(db, PERSONAL_OFF_FOR, []);
    }
  });

  it('admin reset 8: what the admin and a third member arranged is untouched, unless the id is the admin’s own', async () => {
    const others = [admin.userId, w.colleague.userId, third.userId];
    for (const userId of [member.userId, ...others]) await arrange(userId);
    const look = () => Promise.all(others.map(rows));
    const before = await look();
    expect(before.map((of) => Object.keys(of).length)).toEqual([3, 3, 3]);
    expect(await reset(admin, member.userId)).toEqual(OK);
    expect(await rows(member.userId)).toEqual({});
    expect(await look()).toEqual(before);
    expect(await reset(admin, admin.userId)).toEqual(OK);
    expect(await look()).toEqual([{}, ...before.slice(1)]);
  });

  it('admin reset 9: the member’s app starts without a layout, and neither the log an admin reads nor a log line names a target or a number', async () => {
    const { userId } = member;
    const told = async () => {
      const { status, data } = await w.call(member, 'config.resolved');
      expect(status).toBe(200);
      return (data as { personal: { layouts: Row } }).personal.layouts;
    };
    await arrange(userId);
    expect(await told()).toEqual(arrangement);
    const seen = async () => {
      const page = await w.call(admin, 'audit.list', { limit: 100 });
      expect(page.status).toBe(200);
      return (page.data as { items: ({ id: string } & Row)[] }).items;
    };
    const known = new Set((await seen()).map(({ id }) => id));
    const lines = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    expect(await reset(admin, userId)).toEqual(OK);
    const logged = JSON.stringify(lines.flatMap(({ mock }) => mock.calls));
    for (const line of lines) line.mockRestore();
    for (const target of Object.keys(arrangement)) expect(logged).not.toContain(target);
    expect(logged).not.toContain('personal');

    expect(await told()).toEqual({});
    const fresh = (await seen()).filter(({ id }) => !known.has(id));
    expect(fresh).toHaveLength(1);
    const { id: _, at: _at, requestId: _r, ...item } = fresh[0] as Row;
    expect(item).toMatchObject({ action: 'personal.reset', actorUserId: admin.userId, detail: {} });
    expect(item).toMatchObject({ objectKind: 'personal', objectId: userId });
    expect(JSON.stringify(Object.values(item))).not.toMatch(/navigation|:\d/);
    for (const target of Object.keys(arrangement)) {
      expect(JSON.stringify(item)).not.toContain(target);
    }
  });
});
