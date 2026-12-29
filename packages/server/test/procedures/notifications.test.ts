// `notifications.*` and `me.get`'s `inbox` (step T07AS05, docs/design/part-07.md 2.4, 2.9, 4.1):
// a member reads and handles their own notifications. Paging with the opaque cursor, the unread
// filter and the count up to 100, marking read and unread (by ids and all), archiving, the test
// notification, another user's ids changing nothing, a record the reader may not read giving a
// neutral title without ids, `me.get` with and without the feature, and 404 without the feature.
// Preferences (T07AS06, design 2.5, 2.7): `prefsGet` and `prefsSet` round trip, a locked kind
// refused and unchanged, the effective value following rule 2.5, `emailEnabled` and
// `push.enabled` per feature and VAPID keys, the grant of the two `defaults` procedures, and the
// validation of the digest hour and the time zone.
// Hardening (T07AS14): `notifications.test` is capped per user and hour, refused before anything
// is written; `markRead` with `all` puts a count, never the list of ids, into its event.
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import { commitNotify, type NotifyInput, notify } from '../../src/notifications/notify.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { TEST_NOTIFICATIONS_PER_HOUR } from '../../src/procedures/notifications.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { inChange, rowsOf } from '../notifications/support.ts';
import { unique } from '../request-path/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

interface Item {
  id: string;
  kind: string;
  createdAt: string;
  readAt: string | null;
  actor: { id: string; name: string } | null;
  title: string;
  body: string | null;
  typeId: string | null;
  recordId: string | null;
  link: string | null;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
  unread: number;
}
interface Refusal {
  code: string;
  data?: { issues?: { path: unknown; code: string }[] };
}

/** A kind with author text and a link of its own, as part 8's notify step has. */
const AUTHORED = defineNotificationKind({
  key: 'proctest.authored',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'system.test.title',
  authorText: true,
  link: (n) => `/proctest/${n.id}`,
});

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const app = testApp();
let ws: Workspace;
let companyId: string;
let dealId: string;
const token = unique('nt').toLowerCase();
const system = { userId: null, staffId: null, requestId: 'notifications-procedures-test' };

/** Switches features on for a tenant by an override row, before any request reads it. */
async function switchOn(tenantId: string, features: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, JSON.stringify(Object.fromEntries(features.map((k) => [k, true])))],
    );
  });
}

const call = <T = unknown>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const list = (m: Member, input: unknown = {}) => call<Page>(m, 'notifications.list', input);

/** One notification per call of `n`, each in its own change. */
const send = async (n: NotifyInput) => {
  const made = await commitNotify(ws.db, system, n);
  expect(made.created, JSON.stringify(n)).toBe(1);
  return made.ids[0] as string;
};
/** `count` notifications of `system.test` for `userId`, all in one change (one `created_at`). */
const sendMany = (userId: string, count: number) =>
  inChange(ws.tenantId, async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      ids.push(...(await notify(tx, { kind: 'system.test', userIds: [userId] })).ids);
    }
    return ids;
  });

const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );

beforeAll(async () => {
  ws = await crmWorkspace();
  await switchOn(ws.tenantId, ['notifications.inbox']);
  await nameUser(ws.members.sales.userId, `Sam ${token} Sales`);
  clearPeopleCache();
  const company = await call<{ id: string }>(ws.members.admin, 'records.create', {
    typeId: COMPANY,
    values: { [COMPANY_NAME]: `Company ${token}` },
  });
  expect(company.status, JSON.stringify(company.data)).toBe(200);
  companyId = company.data.id;
  const deal = await call<{ id: string }>(ws.members.admin, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: `Deal ${token}`, [STAGE]: 'lead' },
  });
  expect(deal.status, JSON.stringify(deal.data)).toBe(200);
  dealId = deal.data.id;
}, 120_000);

describe('notifications.test and notifications.list', () => {
  it('creates a system.test notification for the caller and lists it with the catalog text', async () => {
    const m = ws.members.viewer;
    const before = await list(m);
    expect(before.status, JSON.stringify(before.data)).toBe(200);
    const res = await call(m, 'notifications.test');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    const after = await list(m);
    expect(after.data.items.length).toBe(before.data.items.length + 1);
    const [newest] = after.data.items;
    expect(newest).toMatchObject({
      kind: 'system.test',
      readAt: null,
      actor: null,
      title: 'This is a test notification',
      typeId: null,
      recordId: null,
      link: null,
    });
    expect(newest?.body).toMatch(/inbox/);
    expect(after.data.unread).toBe(before.data.unread + 1);
    // Only the caller got it.
    const others = await rowsOf<{ n: number }>(
      ws.tenantId,
      `select count(*)::int as n from tenant.notifications where id = $1::uuid and user_id <> $2::uuid`,
      [newest?.id, m.userId],
    );
    expect(others[0]?.n).toBe(0);
  });

  it('pages newest first with the cursor, each row once, ties broken by id', async () => {
    const m = ws.members.sales;
    const first = await sendMany(m.userId, 4);
    const second = await sendMany(m.userId, 3);
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: Awaited<ReturnType<typeof list>> = await list(m, {
        limit: 3,
        ...(cursor ? { cursor } : {}),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.items.length).toBeLessThanOrEqual(3);
      seen.push(...res.data.items.map((i) => i.id));
      cursor = res.data.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(seen.length);
    const byIdDesc = (ids: string[]) => [...ids].sort().reverse();
    expect(seen).toEqual([...byIdDesc(second), ...byIdDesc(first)]);
  });

  it('refuses a cursor that is not one, or one of the other filter', async () => {
    const m = ws.members.sales;
    for (const cursor of [
      'not a cursor',
      'eyJ2IjoxfQ',
      Buffer.from('{"v":1,"f":"all","at":"x","id":"y"}').toString('base64url'),
    ]) {
      const res = await call<Refusal>(m, 'notifications.list', { cursor });
      expect(res.status, cursor).toBe(422);
      expect(res.data.data?.issues).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    }
    // A cursor of the right form whose moment is no date the database knows: refused as a cursor,
    // never passed on to the statement.
    for (const at of [
      '2026-02-30T00:00:00.000000Z',
      '0000-01-01T00:00:00.000000Z',
      '2026-01-01T24:00:00.000000Z',
    ]) {
      const cursor = Buffer.from(
        JSON.stringify({ v: 1, f: 'all', at, id: '0190f300-0000-7000-8000-000000000001' }),
      ).toString('base64url');
      const res = await call<Refusal>(m, 'notifications.list', { cursor });
      expect(res.status, at).toBe(422);
      expect(res.data.data?.issues, at).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    }
    const page = await list(m, { limit: 1 });
    const cursor = page.data.nextCursor as string;
    expect(cursor).toBeTruthy();
    const other = await call<Refusal>(m, 'notifications.list', { cursor, filter: 'unread' });
    expect(other.status).toBe(422);
    const big = await call<Refusal>(m, 'notifications.list', { limit: 51 });
    expect(big.status).toBe(400);
  });

  it('filters unread and counts unread up to 100, in the list and in me.get', async () => {
    const m = ws.mover;
    const ids = await sendMany(m.userId, 103);
    const all = await list(m, { limit: 50 });
    expect(all.data.unread).toBe(100);
    const me = await call<{ inbox?: { unread: number } }>(m, 'me.get');
    expect(me.status).toBe(200);
    expect(me.data.inbox).toEqual({ unread: 100 });
    // Read all but two.
    const read = await call<{ changed: number }>(m, 'notifications.markRead', {
      all: true,
      read: true,
    });
    expect(read.data).toEqual({ changed: 103 });
    const unreadIds = ids.slice(0, 2);
    const back = await call<{ changed: number }>(m, 'notifications.markRead', {
      ids: unreadIds,
      read: false,
    });
    expect(back.data).toEqual({ changed: 2 });
    const unread = await list(m, { filter: 'unread' });
    expect(unread.data.items.map((i) => i.id).sort()).toEqual([...unreadIds].sort());
    expect(unread.data.items.every((i) => i.readAt === null)).toBe(true);
    expect(unread.data.unread).toBe(2);
    expect((await call<{ inbox?: { unread: number } }>(m, 'me.get')).data.inbox).toEqual({
      unread: 2,
    });
    const page = await list(m, { limit: 5 });
    expect(page.data.items.filter((i) => i.readAt !== null).length).toBeGreaterThan(0);
  });
});

describe('notifications.markRead and notifications.archive', () => {
  it('marks read and unread, counting only rows that changed, with one audit row and event each', async () => {
    const m = ws.members.limited;
    const [a, b] = await sendMany(m.userId, 2);
    const ids = [a as string, b as string];
    const read = await call<{ changed: number }>(m, 'notifications.markRead', { ids, read: true });
    expect(read.status, JSON.stringify(read.data)).toBe(200);
    expect(read.data).toEqual({ changed: 2 });
    const again = await call<{ changed: number }>(m, 'notifications.markRead', { ids, read: true });
    expect(again.data).toEqual({ changed: 0 });
    const items = (await list(m)).data.items.filter((i) => ids.includes(i.id));
    expect(items.every((i) => i.readAt !== null)).toBe(true);
    const unread = await call<{ changed: number }>(m, 'notifications.markRead', {
      ids: [a, 'not-a-uuid'],
      read: false,
    });
    expect(unread.data).toEqual({ changed: 1 });

    const audit = await rowsOf<{ detail: unknown; object_kind: string }>(
      ws.tenantId,
      `select detail, object_kind from tenant.audit_log
        where action = 'notification.read' and actor_user_id = $1::uuid order by at`,
      [m.userId],
    );
    expect(audit.map((r) => r.detail)).toEqual([{ count: 2 }, { count: 0 }, { count: 1 }]);
    expect(audit.every((r) => r.object_kind === 'notification')).toBe(true);
    const events = await rowsOf<{ payload: { ids: string[] } }>(
      ws.tenantId,
      `select o.payload from tenant.outbox o
        where o.topic = 'notification.read' and o.payload->'ids' ?| $1::text[]`,
      [ids],
    );
    expect(events.map((e) => e.payload.ids.sort())).toEqual(
      expect.arrayContaining([[...ids].sort(), [a]]),
    );
  });

  it('refuses markRead with neither ids nor all, and more than 100 ids', async () => {
    const m = ws.members.limited;
    const none = await call<Refusal>(m, 'notifications.markRead', { read: true });
    expect(none.status).toBe(422);
    expect(none.data.data?.issues).toEqual([{ path: 'ids', code: 'required' }]);
    const many = Array.from({ length: 101 }, () => '0190f300-0000-7000-8000-000000000001');
    expect((await call(m, 'notifications.markRead', { ids: many, read: true })).status).toBe(400);
    expect((await call(m, 'notifications.archive', { ids: many })).status).toBe(400);
  });

  it('archives: the rows leave the list and a second archive changes nothing', async () => {
    const m = ws.members.limited;
    const [a, b] = await sendMany(m.userId, 2);
    const res = await call<{ changed: number }>(m, 'notifications.archive', { ids: [a, b] });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ changed: 2 });
    const items = (await list(m, { limit: 50 })).data.items.map((i) => i.id);
    expect(items).not.toContain(a);
    expect(items).not.toContain(b);
    expect((await call(m, 'notifications.archive', { ids: [a] })).data).toEqual({ changed: 0 });
    const audit = await rowsOf<{ detail: unknown }>(
      ws.tenantId,
      `select detail from tenant.audit_log
        where action = 'notification.archived' and actor_user_id = $1::uuid order by at`,
      [m.userId],
    );
    expect(audit.map((r) => r.detail)).toEqual([{ count: 2 }, { count: 0 }]);
    const events = await rowsOf<{ payload: unknown }>(
      ws.tenantId,
      `select payload from tenant.outbox where topic = 'notification.archived' and payload->'ids' ? $1`,
      [a],
    );
    expect(events.map((e) => e.payload)).toEqual([{ ids: expect.arrayContaining([a, b]) }]);
  });

  it("changes nothing of another user's notifications, and never lists them", async () => {
    const owner = ws.members.admin;
    const other = ws.members.viewer;
    const [x] = await sendMany(owner.userId, 1);
    const read = await call<{ changed: number }>(other, 'notifications.markRead', {
      ids: [x],
      read: true,
    });
    expect(read.data).toEqual({ changed: 0 });
    const archived = await call<{ changed: number }>(other, 'notifications.archive', { ids: [x] });
    expect(archived.data).toEqual({ changed: 0 });
    // `all` of the other user touches only their own rows.
    await call(other, 'notifications.markRead', { all: true, read: true });
    const [row] = await rowsOf<{ read_at: Date | null; archived_at: Date | null }>(
      ws.tenantId,
      'select read_at, archived_at from tenant.notifications where id = $1::uuid',
      [x],
    );
    expect(row).toEqual({ read_at: null, archived_at: null });
    const theirs = (await list(other, { limit: 50 })).data.items.map((i) => i.id);
    expect(theirs).not.toContain(x);
    expect((await list(owner, { limit: 50 })).data.items.map((i) => i.id)).toContain(x);
  });
});

describe('text built for the reader', () => {
  const about = (userId: string, typeId: string, recordId: string) =>
    send({
      kind: AUTHORED.key,
      userIds: [userId],
      actorUserId: ws.members.sales.userId,
      typeId,
      recordId,
      text: { title: { en: '{actor} updated {record}' } },
    });

  it('gives a reader who may read the record its label, its ids and the kind link', async () => {
    const m = ws.members.admin;
    const id = await about(m.userId, COMPANY, companyId);
    const item = (await list(m)).data.items.find((i) => i.id === id);
    expect(item).toMatchObject({
      title: `Sam ${token} Sales updated Company ${token}`,
      actor: { id: ws.members.sales.userId, name: `Sam ${token} Sales` },
      typeId: COMPANY,
      recordId: companyId,
      link: `/proctest/${id}`,
    });
  });

  it('gives a reader who may not read the record a neutral title, no ids and no link', async () => {
    const m = ws.members.limited;
    const id = await about(m.userId, COMPANY, companyId);
    const res = await list(m);
    const item = res.data.items.find((i) => i.id === id);
    expect(item).toMatchObject({
      title: 'This is a test notification',
      typeId: null,
      recordId: null,
      link: null,
    });
    expect(JSON.stringify(res.data)).not.toContain(`Company ${token}`);
    expect(JSON.stringify(res.data)).not.toContain(companyId);
    // A deal it may read: the label and the ids.
    const dealNote = await about(m.userId, DEAL, dealId);
    const deal = (await list(m)).data.items.find((i) => i.id === dealNote);
    expect(deal).toMatchObject({
      title: `Sam ${token} Sales updated Deal ${token}`,
      typeId: DEAL,
      recordId: dealId,
    });
  });
});

describe('without the feature', () => {
  it('answers 404 to every notifications procedure and leaves inbox out of me.get', async () => {
    const email = `${unique('plain')}@example.test`;
    const plain = await seedTenant({ subdomain: unique('ntp'), plan: 'standard', users: [email] });
    const session = await signInAs(email, plain.host);
    const as = app.as(session, plain.host);
    for (const [path, input] of [
      ['notifications.list', {}],
      ['notifications.markRead', { all: true, read: true }],
      ['notifications.archive', { ids: [] }],
      ['notifications.test', undefined],
    ] as const) {
      const res = await as.call(path, input);
      expect(res.status, path).toBe(404);
    }
    const me = await answer<Record<string, unknown>>(as.call('me.get'));
    expect(me.status).toBe(200);
    expect(me.data).not.toHaveProperty('inbox');
  });

  it('adds inbox to me.get of a tenant with the feature', async () => {
    const me = await call<Record<string, unknown>>(ws.members.viewer, 'me.get');
    expect(me.data.inbox).toEqual({ unread: expect.any(Number) });
  });
});

// ---------- T07AS06: preferences ----------

/** A kind of this file only, so its defaults and locks touch no other test. */
const PREFS_KIND = defineNotificationKind({
  key: 'proctest.prefs',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'system.test.title',
});
/** A kind of a feature the workspace of this file lacks: never offered there. */
const NOT_OFFERED = defineNotificationKind({
  key: 'proctest.not_offered',
  feature: 'notifications.push',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'system.test.title',
});

interface KindPref {
  key: string;
  label: string;
  inbox: boolean;
  email: string;
  push: boolean;
  locked: boolean;
}
interface Prefs {
  kinds: KindPref[];
  digestHour: number;
  timeZone: string;
  emailEnabled: boolean;
  push: { enabled: boolean; publicKey: string | null };
}
const prefsOf = async (m: Member) => {
  const res = await call<Prefs>(m, 'notifications.prefsGet');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const kindOf = (kinds: KindPref[], key: string) => kinds.find((k) => k.key === key);
const defaultsOf = async (m: Member) => {
  const res = await call<{ kinds: KindPref[] }>(m, 'notifications.defaultsGet');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.kinds;
};
const VAPID = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'] as const;

describe('notification preferences', () => {
  afterEach(() => {
    for (const name of VAPID) delete process.env[name];
  });

  it('gives the kind defaults and the summary defaults to a member with no row, labelled from the catalog', async () => {
    for (const name of VAPID) delete process.env[name];
    const prefs = await prefsOf(ws.members.viewer);
    expect(prefs).toMatchObject({
      digestHour: 7,
      timeZone: 'UTC',
      emailEnabled: false,
      push: { enabled: false, publicKey: null },
    });
    expect(kindOf(prefs.kinds, 'system.test')).toEqual({
      key: 'system.test',
      label: 'Test notification',
      inbox: true,
      email: 'off',
      push: false,
      locked: false,
    });
    expect(kindOf(prefs.kinds, PREFS_KIND.key)).toMatchObject({ label: PREFS_KIND.key });
    expect(kindOf(prefs.kinds, NOT_OFFERED.key)).toBeUndefined();
  });

  it('round trips the caller own settings in one audited change, and touches no other member', async () => {
    const m = ws.members.sales;
    const set = await call(m, 'notifications.prefsSet', {
      kinds: [{ key: PREFS_KIND.key, inbox: false }],
      digestHour: 18,
      timeZone: 'Europe/Paris',
      locale: 'fr',
    });
    expect(set.status, JSON.stringify(set.data)).toBe(200);
    expect(set.data).toEqual({ ok: true });
    const prefs = await prefsOf(m);
    expect(prefs).toMatchObject({ digestHour: 18, timeZone: 'Europe/Paris' });
    expect(kindOf(prefs.kinds, PREFS_KIND.key)).toMatchObject({ inbox: false, locked: false });
    // A member left out keeps its value; null clears it back to the default.
    await call(m, 'notifications.prefsSet', { digestHour: 6 });
    expect(await prefsOf(m)).toMatchObject({ digestHour: 6, timeZone: 'Europe/Paris' });
    await call(m, 'notifications.prefsSet', { kinds: [{ key: PREFS_KIND.key, inbox: null }] });
    expect(kindOf((await prefsOf(m)).kinds, PREFS_KIND.key)).toMatchObject({ inbox: true });
    // Another member is untouched.
    const other = await prefsOf(ws.members.limited);
    expect(other).toMatchObject({ digestHour: 7, timeZone: 'UTC' });

    const audit = await rowsOf<{ detail: unknown; object_kind: string; object_id: string }>(
      ws.tenantId,
      `select detail, object_kind, object_id::text as object_id from tenant.audit_log
        where action = 'notification.prefs_set' and actor_user_id = $1::uuid order by at`,
      [m.userId],
    );
    expect(audit.map((r) => r.detail)).toEqual([
      { kinds: [PREFS_KIND.key], digestHour: 18, timeZone: 'Europe/Paris' },
      { kinds: [], digestHour: 6 },
      { kinds: [PREFS_KIND.key] },
    ]);
    expect(audit.every((r) => r.object_kind === 'notification_prefs')).toBe(true);
    expect(audit.every((r) => r.object_id === m.userId)).toBe(true);
    const events = await rowsOf<{ payload: unknown }>(
      ws.tenantId,
      `select payload from tenant.outbox where topic = 'notification.prefs_set'
        and payload->>'digestHour' = '18'`,
    );
    expect(events.length).toBeGreaterThanOrEqual(1);
    const users = await rowsOf<{ locale: string }>(
      ws.tenantId,
      'select locale from tenant.notification_users where user_id = $1::uuid',
      [m.userId],
    );
    expect(users).toEqual([{ locale: 'fr' }]);
  });

  it('follows rule 2.5: lock, then own row, then workspace default, then kind default; a locked kind is refused and unchanged', async () => {
    const admin = ws.members.admin;
    const own = ws.members.limited;
    const none = ws.mover;
    // Own row: inbox on.
    expect(
      (await call(own, 'notifications.prefsSet', { kinds: [{ key: PREFS_KIND.key, inbox: true }] }))
        .status,
    ).toBe(200);
    // Workspace default, not locked: inbox off. The own row wins; the member without one gets it.
    const off = await call(admin, 'notifications.defaultsSet', {
      kinds: [{ key: PREFS_KIND.key, inbox: false }],
    });
    expect(off.status, JSON.stringify(off.data)).toBe(200);
    expect(kindOf((await prefsOf(own)).kinds, PREFS_KIND.key)).toMatchObject({ inbox: true });
    expect(kindOf((await prefsOf(none)).kinds, PREFS_KIND.key)).toMatchObject({
      inbox: false,
      locked: false,
    });
    // Locked: the workspace default wins over the own row.
    await call(admin, 'notifications.defaultsSet', {
      kinds: [{ key: PREFS_KIND.key, locked: true }],
    });
    expect(kindOf((await prefsOf(own)).kinds, PREFS_KIND.key)).toMatchObject({
      inbox: false,
      locked: true,
    });
    expect(kindOf(await defaultsOf(admin), PREFS_KIND.key)).toMatchObject({
      inbox: false,
      email: 'digest',
      push: false,
      locked: true,
    });
    // A locked kind is refused, and nothing of the call is written.
    const before = await rowsOf(
      ws.tenantId,
      'select * from tenant.notification_prefs where user_id = $1::uuid order by kind',
      [own.userId],
    );
    const refused = await call<Refusal>(own, 'notifications.prefsSet', {
      kinds: [
        { key: 'system.test', push: false },
        { key: PREFS_KIND.key, inbox: true },
      ],
      digestHour: 3,
    });
    expect(refused.status).toBe(422);
    expect(refused.data.data?.issues).toEqual([{ path: 'kinds.1', code: 'locked' }]);
    expect(
      await rowsOf(
        ws.tenantId,
        'select * from tenant.notification_prefs where user_id = $1::uuid order by kind',
        [own.userId],
      ),
    ).toEqual(before);
    expect((await prefsOf(own)).digestHour).toBe(7);
    // Unlocked and cleared: the own row decides again, the other member gets the kind default.
    await call(admin, 'notifications.defaultsSet', {
      kinds: [{ key: PREFS_KIND.key, inbox: null, locked: false }],
    });
    expect(kindOf((await prefsOf(own)).kinds, PREFS_KIND.key)).toMatchObject({ inbox: true });
    expect(kindOf((await prefsOf(none)).kinds, PREFS_KIND.key)).toMatchObject({ inbox: true });
    expect(kindOf(await defaultsOf(admin), PREFS_KIND.key)).toMatchObject({
      inbox: true,
      locked: false,
    });
    const audit = await rowsOf<{ detail: unknown; object_kind: string }>(
      ws.tenantId,
      `select detail, object_kind from tenant.audit_log
        where action = 'notification.defaults_set' and actor_user_id = $1::uuid order by at`,
      [admin.userId],
    );
    expect(audit.map((r) => r.detail)).toEqual([
      { kinds: [PREFS_KIND.key] },
      { kinds: [PREFS_KIND.key] },
      { kinds: [PREFS_KIND.key] },
    ]);
    expect(audit.every((r) => r.object_kind === 'notification_defaults')).toBe(true);
    const updatedBy = await rowsOf<{ updated_by: string }>(
      ws.tenantId,
      `select updated_by::text as updated_by from tenant.notification_defaults where kind = $1`,
      [PREFS_KIND.key],
    );
    expect(updatedBy).toEqual([{ updated_by: admin.userId }]);
  });

  it('refuses the defaults procedures without the grant customize, and changes nothing', async () => {
    const before = await rowsOf(
      ws.tenantId,
      'select * from tenant.notification_defaults order by kind',
    );
    for (const m of [ws.members.viewer, ws.members.sales, ws.members.limited]) {
      const get = await call<Refusal>(m, 'notifications.defaultsGet');
      expect(get.status, JSON.stringify(get.data)).toBe(403);
      expect(get.data.code).toBe('FORBIDDEN');
      const set = await call<Refusal>(m, 'notifications.defaultsSet', {
        kinds: [{ key: PREFS_KIND.key, inbox: false, locked: true }],
      });
      expect(set.status, JSON.stringify(set.data)).toBe(403);
      expect(set.data.code).toBe('FORBIDDEN');
    }
    expect(
      await rowsOf(ws.tenantId, 'select * from tenant.notification_defaults order by kind'),
    ).toEqual(before);
    // Control: the admin holds customize.
    expect(kindOf(await defaultsOf(ws.members.admin), 'system.test')).toMatchObject({
      label: 'Test notification',
      inbox: true,
      email: 'instant',
      push: true,
      locked: false,
    });
  });

  it('refuses an unknown kind, a kind named twice, a digest hour outside 0 to 23, an unknown time zone and too many kinds', async () => {
    const m = ws.members.viewer;
    const unknown = await call<Refusal>(m, 'notifications.prefsSet', {
      kinds: [
        { key: 'system.test', inbox: true },
        { key: 'no.such_kind', inbox: true },
        { key: NOT_OFFERED.key, inbox: true },
        { key: 'system.test', inbox: false },
      ],
    });
    expect(unknown.status).toBe(422);
    expect(unknown.data.data?.issues).toEqual([
      { path: 'kinds.1', code: 'unknown_kind' },
      { path: 'kinds.2', code: 'unknown_kind' },
      { path: 'kinds.3', code: 'duplicate' },
    ]);
    const zone = await call<Refusal>(m, 'notifications.prefsSet', { timeZone: 'Mars/Olympus' });
    expect(zone.status).toBe(422);
    expect(zone.data.data?.issues).toEqual([{ path: 'timeZone', code: 'invalid_time_zone' }]);
    for (const input of [
      { digestHour: 24 },
      { digestHour: -1 },
      { digestHour: 7.5 },
      { timeZone: 'x'.repeat(65) },
      { locale: 'x'.repeat(36) },
      { kinds: Array.from({ length: 101 }, () => ({ key: 'system.test' })) },
    ]) {
      const res = await call(m, 'notifications.prefsSet', input);
      expect(res.status, JSON.stringify(input)).toBe(400);
    }
    const badDefault = await call<Refusal>(ws.members.admin, 'notifications.defaultsSet', {
      kinds: [{ key: 'no.such_kind', locked: true }],
    });
    expect(badDefault.status).toBe(422);
    expect(badDefault.data.data?.issues).toEqual([{ path: 'kinds.0', code: 'unknown_kind' }]);
    // Nothing was written by the refused calls.
    expect(await prefsOf(m)).toMatchObject({ digestHour: 7, timeZone: 'UTC' });
    // The edges are accepted.
    expect((await call(m, 'notifications.prefsSet', { digestHour: 0 })).status).toBe(200);
    expect((await call(m, 'notifications.prefsSet', { digestHour: 23 })).status).toBe(200);
    expect((await prefsOf(m)).digestHour).toBe(23);
  });

  it('shows emailEnabled with notifications.email, and push enabled only with notifications.push and the VAPID keys', async () => {
    const email = `${unique('full')}@example.test`;
    const full = await seedTenant({ subdomain: unique('ntf'), plan: 'standard', users: [email] });
    await switchOn(full.tenantId, [
      'notifications.inbox',
      'notifications.email',
      'notifications.push',
    ]);
    const session = await signInAs(email, full.host);
    const get = async () => {
      const res = await answer<Prefs>(app.as(session, full.host).call('notifications.prefsGet'));
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data;
    };
    for (const name of VAPID) delete process.env[name];
    const without = await get();
    expect(without.emailEnabled).toBe(true);
    expect(without.push).toEqual({ enabled: false, publicKey: null });
    // Without the keys push is off for every kind, whatever its default.
    expect(kindOf(without.kinds, 'system.test')).toMatchObject({ email: 'instant', push: false });

    process.env.VAPID_PUBLIC_KEY = 'BPublicKeyOfTheTest';
    process.env.VAPID_PRIVATE_KEY = 'private-key-of-the-test';
    process.env.VAPID_SUBJECT = 'mailto:push@example.test';
    const withKeys = await get();
    expect(withKeys.push).toEqual({ enabled: true, publicKey: 'BPublicKeyOfTheTest' });
    expect(kindOf(withKeys.kinds, 'system.test')).toMatchObject({ push: true });
    expect(JSON.stringify(withKeys)).not.toContain('private-key-of-the-test');

    // The keys alone do not switch push on for a tenant without notifications.push.
    const plain = await prefsOf(ws.members.viewer);
    expect(plain.emailEnabled).toBe(false);
    expect(plain.push).toEqual({ enabled: false, publicKey: null });
  });
});

// ---------- T07AS14: the cap of notifications.test and the event of markRead all ----------

describe('T07AS14 hardening', () => {
  /** The `system.test` rows and `notification.created` audit rows of `userId`. */
  const madeFor = async (userId: string) => {
    const [rows] = await rowsOf<{ n: number }>(
      ws.tenantId,
      `select count(*)::int as n from tenant.notifications
        where user_id = $1::uuid and kind = 'system.test'`,
      [userId],
    );
    const [audit] = await rowsOf<{ n: number }>(
      ws.tenantId,
      `select count(*)::int as n from tenant.audit_log
        where action = 'notification.created' and actor_user_id = $1::uuid`,
      [userId],
    );
    return { rows: rows?.n ?? 0, audit: audit?.n ?? 0 };
  };

  it('T07AS14: notifications.test is capped per user', async () => {
    const m = ws.members.limited;
    const other = ws.members.admin;
    const before = await madeFor(m.userId);
    for (let i = 0; i < TEST_NOTIFICATIONS_PER_HOUR; i += 1) {
      const res = await call(m, 'notifications.test');
      expect(res.status, `call ${i + 1}: ${JSON.stringify(res.data)}`).toBe(200);
      expect(res.data).toEqual({ ok: true });
    }
    expect(await madeFor(m.userId)).toEqual({
      rows: before.rows + TEST_NOTIFICATIONS_PER_HOUR,
      audit: before.audit + TEST_NOTIFICATIONS_PER_HOUR,
    });
    // The next call of the hour is refused before anything is written.
    for (let i = 0; i < 2; i += 1) {
      const refused = await call<Refusal>(m, 'notifications.test');
      expect(refused.status, JSON.stringify(refused.data)).toBe(422);
      expect(refused.data.code).toBe('VALIDATION');
      expect(refused.data.data?.issues).toEqual([{ path: 'test', code: 'rate_limit' }]);
    }
    expect(await madeFor(m.userId)).toEqual({
      rows: before.rows + TEST_NOTIFICATIONS_PER_HOUR,
      audit: before.audit + TEST_NOTIFICATIONS_PER_HOUR,
    });
    // Another user of the same tenant is counted on their own.
    const otherBefore = await madeFor(other.userId);
    const res = await call(other, 'notifications.test');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((await madeFor(other.userId)).rows).toBe(otherBefore.rows + 1);
  });

  it('T07AS14: markRead all keeps the event payload bounded', async () => {
    const m = ws.members.viewer;
    /** The `notification.read` events of this tenant with `all`, oldest first. */
    const allEvents = () =>
      rowsOf<{ payload: Record<string, unknown> }>(
        ws.tenantId,
        `select payload from tenant.outbox
          where topic = 'notification.read' and payload ? 'all' order by created_at, id`,
      );
    // Start from nothing unread, then 150 unread rows.
    await call(m, 'notifications.markRead', { all: true, read: true });
    const ids = await sendMany(m.userId, 150);
    expect((await list(m)).data.unread).toBe(100);
    const seen = (await allEvents()).length;
    const res = await call<{ changed: number }>(m, 'notifications.markRead', {
      all: true,
      read: true,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ changed: 150 });
    const added = (await allEvents()).slice(seen);
    expect(added.map((e) => e.payload)).toEqual([{ all: true, read: true, count: 150 }]);
    expect(added[0]?.payload).not.toHaveProperty('ids');
    // The audit row still counts the rows.
    const [audit] = await rowsOf<{ detail: unknown }>(
      ws.tenantId,
      `select detail from tenant.audit_log
        where action = 'notification.read' and actor_user_id = $1::uuid
        order by at desc limit 1`,
      [m.userId],
    );
    expect(audit?.detail).toEqual({ count: 150 });
    // With ids, the event still lists the changed ids.
    const two = ids.slice(0, 2);
    const back = await call<{ changed: number }>(m, 'notifications.markRead', {
      ids: two,
      read: false,
    });
    expect(back.data).toEqual({ changed: 2 });
    const listed = await rowsOf<{ payload: { ids: string[] } }>(
      ws.tenantId,
      `select payload from tenant.outbox
        where topic = 'notification.read' and payload->'ids' ?& $1::text[]`,
      [two],
    );
    expect(listed.map((e) => [...e.payload.ids].sort())).toEqual([[...two].sort()]);
    expect((await list(m)).data.unread).toBe(2);
  });
});
