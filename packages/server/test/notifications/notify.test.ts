// T07AS02: `notify()` is the one way notifications are created (docs/design/part-07.md sections
// 2.3 to 2.5 and 4.1): nothing for a tenant without `notifications.inbox`, an unknown kind
// throws, duplicates and the actor are dropped, at most 200 recipients, one row per user with a
// channel on, a repeated dedupe key creates nothing for that user, the states follow the
// channels and `notifications.deliver` is queued in the same transaction. `commitNotify` is one
// change with its audit row and event; the deliver job marks the queued states `skipped`.
import { getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import {
  archiveNotifications,
  commitNotify,
  NOTIFICATIONS_DELIVER_JOB,
  type NotifyInput,
  notify,
  notifyAll,
} from '../../src/notifications/notify.ts';
import { writeDefaults, writePrefs } from '../../src/notifications/prefs.ts';
import {
  inChange,
  type NotificationTenant,
  notificationTenant,
  rowsOf,
  setVapid,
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

interface Row {
  id: string;
  user_id: string;
  kind: string;
  actor_user_id: string | null;
  inbox: boolean;
  email_state: string;
  push_state: string;
  dedupe_key: string | null;
  archived_at: Date | null;
  subject: unknown;
  text: unknown;
}

/** A kind whose author text is allowed (part 8's notify step). */
const AUTHORED = defineNotificationKind({
  key: 'notifytest.authored',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'notifytest.authored.title',
  authorText: true,
});
/** A kind that needs a feature no test tenant has. */
const ELSEWHERE = defineNotificationKind({
  key: 'notifytest.elsewhere',
  feature: 'calendar.view',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'notifytest.elsewhere.title',
});

let t: NotificationTenant;
let bare: NotificationTenant;
let inboxOnly: NotificationTenant;
const tenants: string[] = [];

beforeAll(async () => {
  registerServerJobs();
  t = await notificationTenant();
  bare = await notificationTenant([]);
  inboxOnly = await notificationTenant(['notifications.inbox']);
  tenants.push(t.tenantId, bare.tenantId, inboxOnly.tenantId);
}, 120_000);

afterEach(() => setVapid(false));

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
}, 30_000);

const send = (tenantId: string, n: NotifyInput, features?: readonly string[]) =>
  inChange(tenantId, (tx) => notify(tx, n, features ? { features } : {}));

const rowsOfUsers = (tenantId: string, userIds: string[]) =>
  rowsOf<Row>(
    tenantId,
    `select id::text as id, user_id::text as user_id, kind, actor_user_id::text as actor_user_id,
            inbox, email_state, push_state, dedupe_key, archived_at, subject, text
     from tenant.notifications where user_id = any($1::uuid[]) order by created_at, id`,
    [userIds],
  );

const deliverJobsOf = (tenantId: string, ids: string[]) =>
  rowsOf<{ id: string }>(
    tenantId,
    `select payload->>'notificationId' as id from tenant.outbox
     where topic = $1 and payload->>'notificationId' = any($2::text[])`,
    [`job.${NOTIFICATIONS_DELIVER_JOB}`, ids],
  );

const issuesOf = (e: unknown) => {
  expect(e).toBeInstanceOf(ValidationError);
  return (e as ValidationError).issues.map((i) => `${i.path}:${i.code}`);
};

describe('notify: who gets a row', () => {
  it('creates nothing for a tenant without notifications.inbox', async () => {
    const u = newId();
    expect(await send(bare.tenantId, { kind: 'system.test', userIds: [u] })).toEqual({
      created: 0,
      ids: [],
    });
    expect(await rowsOfUsers(bare.tenantId, [u])).toEqual([]);
    // Features the caller passes are used in place of tenant_runtime's.
    expect(
      await send(t.tenantId, { kind: 'system.test', userIds: [u] }, ['notifications.email']),
    ).toEqual({ created: 0, ids: [] });
    expect(await rowsOfUsers(t.tenantId, [u])).toEqual([]);
  });

  it('creates nothing for a kind whose feature the tenant lacks', async () => {
    const u = newId();
    expect(await send(t.tenantId, { kind: ELSEWHERE.key, userIds: [u] })).toEqual({
      created: 0,
      ids: [],
    });
    expect(await rowsOfUsers(t.tenantId, [u])).toEqual([]);
  });

  it('throws for an unknown kind', async () => {
    await expect(
      send(t.tenantId, { kind: 'notifytest.unknown', userIds: [newId()] }),
    ).rejects.toThrow(/not defined/);
  });

  it('removes duplicates and drops the actor', async () => {
    const [actor, u1, u2] = [newId(), newId(), newId()];
    const result = await send(t.tenantId, {
      kind: 'system.test',
      userIds: [u1, actor, u1, u2, u2.toUpperCase(), actor],
      actorUserId: actor,
    });
    expect(result.created).toBe(2);
    const rows = await rowsOfUsers(t.tenantId, [actor, u1, u2]);
    expect(rows.map((r) => r.user_id).sort()).toEqual([u1, u2].sort());
    expect(rows.map((r) => r.id).sort()).toEqual([...result.ids].sort());
    expect(rows.every((r) => r.actor_user_id === actor)).toBe(true);
    // Only the actor: nothing.
    expect(
      await send(t.tenantId, { kind: 'system.test', userIds: [actor], actorUserId: actor }),
    ).toEqual({ created: 0, ids: [] });
  });

  it('refuses 201 recipients with ValidationError userIds too_many; 200 after the actor is dropped pass', async () => {
    const many = Array.from({ length: 201 }, () => newId());
    const e = await send(t.tenantId, { kind: 'system.test', userIds: many }).catch(
      (x: unknown) => x,
    );
    expect(issuesOf(e)).toEqual(['userIds:too_many']);
    expect(await rowsOfUsers(t.tenantId, many)).toEqual([]);
    const result = await send(t.tenantId, {
      kind: 'system.test',
      userIds: [...many, many[0] as string],
      actorUserId: many[200] as string,
    });
    expect(result.created).toBe(200);
  });

  it('notifyAll tells a longer list in groups, each person once, without the actor', async () => {
    // A tenant without email and push: no job of this case waits for the ones below.
    const many = Array.from({ length: 402 }, () => newId());
    const n = {
      kind: 'system.test',
      userIds: [...many, (many[0] as string).toUpperCase()],
      actorUserId: many[7] as string,
      dedupeKey: `all:${newId()}`,
    };
    const result = await inChange(inboxOnly.tenantId, (tx) => notifyAll(tx, n));
    expect(result.created).toBe(401);
    expect(new Set(result.ids).size).toBe(401);
    const told = await rowsOfUsers(inboxOnly.tenantId, many);
    expect(told.map((r) => r.user_id).sort()).toEqual(many.filter((_, i) => i !== 7).sort());
    expect((await inChange(inboxOnly.tenantId, (tx) => notifyAll(tx, n))).created).toBe(0);
    expect(
      await inChange(inboxOnly.tenantId, (tx) => notifyAll(tx, { ...n, userIds: [] })),
    ).toEqual({
      created: 0,
      ids: [],
    });
    // Without a dedupe key only the list itself keeps a person of two groups from two rows.
    const twice = many.slice(0, 201);
    const again = await inChange(inboxOnly.tenantId, (tx) =>
      notifyAll(tx, { kind: 'system.test', userIds: [...twice, ...twice] }),
    );
    expect(again.created).toBe(201);
  }, 30_000);

  it('refuses ids that are not uuids, record data in a subject too large and author text for a kind without it', async () => {
    const u = newId();
    expect(
      issuesOf(
        await send(t.tenantId, { kind: 'system.test', userIds: ['x'] }).catch((x: unknown) => x),
      ),
    ).toEqual(['userIds:invalid']);
    expect(
      issuesOf(
        await send(t.tenantId, {
          kind: 'system.test',
          userIds: [u],
          subject: { big: 'x'.repeat(2001) },
        }).catch((x: unknown) => x),
      ),
    ).toEqual(['subject:too_large']);
    // 1,959 bytes as JSON.stringify writes it, 2,009 as the jsonb column stores it (a space
    // after each `:` and `,`): the column's limit applies, as a ValidationError, not a check
    // violation from the insert.
    const ids = Array.from({ length: 50 }, () => newId());
    expect(JSON.stringify({ ids }).length).toBeLessThanOrEqual(2000);
    expect(
      issuesOf(
        await send(t.tenantId, {
          kind: 'system.test',
          userIds: [u],
          subject: { ids },
        }).catch((x: unknown) => x),
      ),
    ).toEqual(['subject:too_large']);
    expect(
      issuesOf(
        await send(t.tenantId, {
          kind: 'system.test',
          userIds: [u],
          text: { title: { en: 'Hi' } },
        }).catch((x: unknown) => x),
      ),
    ).toEqual(['text:not_allowed']);
    const authored = await send(t.tenantId, {
      kind: AUTHORED.key,
      userIds: [u],
      subject: { count: 3 },
      text: { title: { en: 'Order {record} is late' } },
    });
    expect(authored.created).toBe(1);
    const [row] = await rowsOfUsers(t.tenantId, [u]);
    expect(row?.subject).toEqual({ count: 3 });
    expect(row?.text).toEqual({ title: { en: 'Order {record} is late' } });
  });

  it('writes no row for a user whose three channels are off', async () => {
    setVapid(true);
    const [off, on] = [newId(), newId()];
    await inChange(t.tenantId, (tx) =>
      writePrefs(tx, off, [{ kind: 'system.test', inbox: false, email: 'off', push: false }]),
    );
    const result = await send(t.tenantId, { kind: 'system.test', userIds: [off, on] });
    expect(result.created).toBe(1);
    expect((await rowsOfUsers(t.tenantId, [off, on])).map((r) => r.user_id)).toEqual([on]);
  });

  it('a repeated dedupe key creates nothing for a user who has it, and a row for one who has not', async () => {
    const [u1, u2, u3] = [newId(), newId(), newId()];
    const key = `due:${newId()}`;
    const first = await send(t.tenantId, {
      kind: 'system.test',
      userIds: [u1, u2],
      dedupeKey: key,
    });
    expect(first.created).toBe(2);
    const second = await send(t.tenantId, {
      kind: 'system.test',
      userIds: [u1, u2, u3],
      dedupeKey: key,
    });
    expect(second.created).toBe(1);
    const rows = await rowsOfUsers(t.tenantId, [u1, u2, u3]);
    expect(rows.map((r) => r.user_id).sort()).toEqual([u1, u2, u3].sort());
    expect(second.ids).toEqual([rows.find((r) => r.user_id === u3)?.id]);
    // Only the new row queued a delivery.
    expect(
      (
        await deliverJobsOf(
          t.tenantId,
          rows.map((r) => r.id),
        )
      ).length,
    ).toBe(3);
    // Without a key every call creates a row.
    expect((await send(t.tenantId, { kind: 'system.test', userIds: [u1] })).created).toBe(1);
  });
});

describe('notify: the states and the deliver job', () => {
  it('sets inbox, email_state and push_state from the channels and queues the job for queued states only', async () => {
    const kind = defineNotificationKind({
      key: 'notifytest.states',
      feature: 'notifications.inbox',
      defaults: { inbox: true, email: 'instant', push: false },
      titleKey: 'notifytest.states.title',
    });
    setVapid(true);
    const [instant, digest, pushOnly, inboxOnlyUser] = [newId(), newId(), newId(), newId()];
    await inChange(t.tenantId, async (tx) => {
      await writePrefs(tx, digest, [{ kind: kind.key, email: 'digest' }]);
      await writePrefs(tx, pushOnly, [{ kind: kind.key, inbox: false, email: 'off', push: true }]);
      await writePrefs(tx, inboxOnlyUser, [{ kind: kind.key, email: 'off' }]);
    });
    const users = [instant, digest, pushOnly, inboxOnlyUser];
    const result = await send(t.tenantId, { kind: kind.key, userIds: users });
    expect(result.created).toBe(4);
    const rows = await rowsOfUsers(t.tenantId, users);
    const of = (u: string) => {
      const r = rows.find((x) => x.user_id === u);
      return [r?.inbox, r?.email_state, r?.push_state];
    };
    expect(of(instant)).toEqual([true, 'queued', 'none']);
    expect(of(digest)).toEqual([true, 'digest', 'none']);
    expect(of(pushOnly)).toEqual([false, 'none', 'queued']);
    expect(of(inboxOnlyUser)).toEqual([true, 'none', 'none']);
    const queued = rows
      .filter((r) => r.user_id === instant || r.user_id === pushOnly)
      .map((r) => r.id);
    expect((await deliverJobsOf(t.tenantId, result.ids)).map((r) => r.id).sort()).toEqual(
      queued.sort(),
    );
  });

  it('turns email and push off for a tenant without their features, and push without VAPID', async () => {
    const u = newId();
    setVapid(true);
    const onlyInbox = await send(inboxOnly.tenantId, { kind: 'system.test', userIds: [u] });
    expect(onlyInbox.created).toBe(1);
    expect(
      (await rowsOfUsers(inboxOnly.tenantId, [u])).map((r) => [r.email_state, r.push_state]),
    ).toEqual([['none', 'none']]);
    expect(await deliverJobsOf(inboxOnly.tenantId, onlyInbox.ids)).toEqual([]);
    setVapid(false);
    const noVapid = await send(t.tenantId, { kind: 'system.test', userIds: [u] });
    expect((await rowsOfUsers(t.tenantId, [u])).map((r) => [r.email_state, r.push_state])).toEqual([
      ['queued', 'none'],
    ]);
    expect((await deliverJobsOf(t.tenantId, noVapid.ids)).length).toBe(1);
  });

  it('a tenant default decides when the user set nothing, and a locked one over the user', async () => {
    const kind = defineNotificationKind({
      key: 'notifytest.defaults',
      feature: 'notifications.inbox',
      defaults: { inbox: true, email: 'instant', push: false },
      titleKey: 'notifytest.defaults.title',
    });
    const [u1, u2] = [newId(), newId()];
    await inChange(t.tenantId, async (tx) => {
      await writeDefaults(tx, t.ownerId, [{ kind: kind.key, email: 'digest' }]);
      await writePrefs(tx, u2, [{ kind: kind.key, email: 'instant' }]);
    });
    await send(t.tenantId, { kind: kind.key, userIds: [u1, u2] });
    let rows = await rowsOfUsers(t.tenantId, [u1, u2]);
    expect(rows.find((r) => r.user_id === u1)?.email_state).toBe('digest');
    expect(rows.find((r) => r.user_id === u2)?.email_state).toBe('queued');
    await inChange(t.tenantId, (tx) =>
      writeDefaults(tx, t.ownerId, [{ kind: kind.key, inbox: false, email: 'off', locked: true }]),
    );
    expect((await send(t.tenantId, { kind: kind.key, userIds: [u1, u2] })).created).toBe(0);
    rows = await rowsOfUsers(t.tenantId, [u1, u2]);
    expect(rows).toHaveLength(2);
  });

  it('a rolled-back change leaves no notification and no job row', async () => {
    const u = newId();
    let ids: string[] = [];
    const e = await inChange(t.tenantId, async (tx) => {
      ids = (await notify(tx, { kind: 'system.test', userIds: [u] })).ids;
      expect(ids).toHaveLength(1);
      expect(
        await tx.query('select 1 from tenant.notifications where tenant_id = $1 and id = $2', [
          tx.tenantId,
          ids[0],
        ]),
      ).toHaveLength(1);
      throw new Error('the change fails after notify');
    }).catch((x: unknown) => x);
    expect((e as Error).message).toBe('the change fails after notify');
    expect(await rowsOfUsers(t.tenantId, [u])).toEqual([]);
    expect(await deliverJobsOf(t.tenantId, ids)).toEqual([]);
    expect(
      await rowsOf(
        t.tenantId,
        "select 1 from tenant.outbox where payload->>'notificationId' = $1",
        [ids[0]],
      ),
    ).toEqual([]);
  });
});

describe('archiveNotifications', () => {
  it('archives the rows of a kind and dedupe key, of the users given or of everyone', async () => {
    const [u1, u2, u3] = [newId(), newId(), newId()];
    const key = `task:${newId()}`;
    await send(t.tenantId, { kind: 'system.test', userIds: [u1, u2, u3], dedupeKey: key });
    await send(t.tenantId, { kind: AUTHORED.key, userIds: [u1], dedupeKey: key });
    expect(
      await inChange(t.tenantId, (tx) =>
        archiveNotifications(tx, { kind: 'system.test', dedupeKey: key, userIds: [u1] }),
      ),
    ).toBe(1);
    expect(
      await inChange(t.tenantId, (tx) =>
        archiveNotifications(tx, { kind: 'system.test', dedupeKey: key, userIds: [] }),
      ),
    ).toBe(0);
    expect(
      await inChange(t.tenantId, (tx) =>
        archiveNotifications(tx, { kind: 'system.test', dedupeKey: key }),
      ),
    ).toBe(2);
    const rows = await rowsOfUsers(t.tenantId, [u1, u2, u3]);
    const archived = (r: Row) => r.archived_at !== null;
    expect(rows.filter((r) => r.kind === 'system.test').every(archived)).toBe(true);
    expect(rows.filter((r) => r.kind === AUTHORED.key).some(archived)).toBe(false);
    // Archived rows still hold the key: the same key creates nothing again.
    expect(
      (await send(t.tenantId, { kind: 'system.test', userIds: [u1], dedupeKey: key })).created,
    ).toBe(0);
    await expect(
      inChange(t.tenantId, (tx) => archiveNotifications(tx, { kind: 'nope.kind', dedupeKey: key })),
    ).rejects.toThrow(/not defined/);
  });
});

describe('commitNotify', () => {
  it('is one change: the audit row notification.created and the event with the kind and count', async () => {
    const [actor, u1, u2] = [newId(), newId(), newId()];
    const requestId = newId();
    const result = await commitNotify(
      getTenantDb(t.tenantId),
      { userId: actor, staffId: null, requestId },
      { kind: 'system.test', userIds: [u1, u2, actor], actorUserId: actor },
    );
    expect(result.created).toBe(2);
    const audit = await rowsOf<{
      action: string;
      object_kind: string;
      detail: unknown;
      actor: string;
    }>(
      t.tenantId,
      `select action, object_kind, detail, actor_user_id::text as actor from tenant.audit_log
       where request_id = $1`,
      [requestId],
    );
    expect(audit).toEqual([
      {
        action: 'notification.created',
        object_kind: 'notification',
        detail: { kind: 'system.test', count: 2 },
        actor,
      },
    ]);
    const events = await rowsOf<{ payload: unknown }>(
      t.tenantId,
      `select payload from tenant.outbox where topic = 'notification.created'
       and payload->>'kind' = 'system.test' and created_at >= now() - interval '1 minute'
       and payload = '{"kind":"system.test","count":2}'::jsonb`,
    );
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0]?.payload).toEqual({ kind: 'system.test', count: 2 });
    expect((await rowsOfUsers(t.tenantId, [u1, u2])).length).toBe(2);
  });

  it('commits an audit row with count 0 for a tenant without notifications.inbox', async () => {
    const requestId = newId();
    expect(
      await commitNotify(
        getTenantDb(bare.tenantId),
        { userId: null, staffId: null, requestId },
        { kind: 'system.test', userIds: [newId()] },
      ),
    ).toEqual({ created: 0, ids: [] });
    const audit = await rowsOf<{ detail: unknown }>(
      bare.tenantId,
      'select detail from tenant.audit_log where request_id = $1',
      [requestId],
    );
    expect(audit).toEqual([{ detail: { kind: 'system.test', count: 0 } }]);
  });
});

describe('the job notifications.deliver', () => {
  it('sets each queued state to skipped through its own change, and leaves other states alone', async () => {
    setVapid(true);
    const [u1, u2] = [newId(), newId()];
    await inChange(t.tenantId, (tx) =>
      writePrefs(tx, u2, [{ kind: 'system.test', email: 'digest' }]),
    );
    const result = await send(t.tenantId, { kind: 'system.test', userIds: [u1, u2] });
    expect(result.created).toBe(2);
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    const runs = ran.filter((r) => r.job === NOTIFICATIONS_DELIVER_JOB);
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(runs.every((r) => r.outcome === 'done' && r.tenantId === t.tenantId)).toBe(true);
    const rows = await rowsOfUsers(t.tenantId, [u1, u2]);
    const of = (u: string) => {
      const r = rows.find((x) => x.user_id === u);
      return [r?.email_state, r?.push_state];
    };
    expect(of(u1)).toEqual(['skipped', 'skipped']);
    expect(of(u2)).toEqual(['digest', 'skipped']);
    const audit = await rowsOf<{ object_id: string; detail: unknown; actor: string | null }>(
      t.tenantId,
      `select object_id, detail, actor_user_id::text as actor from tenant.audit_log
       where action = 'notification.delivered' and object_id = any($1::text[])`,
      [result.ids],
    );
    expect(audit).toHaveLength(2);
    expect(audit.every((a) => a.actor === null)).toBe(true);
    const events = await rowsOf<{ payload: unknown }>(
      t.tenantId,
      `select payload from tenant.outbox where topic = 'notification.delivered'
       and payload->>'notificationId' = any($1::text[])`,
      [result.ids],
    );
    expect(events.map((e) => e.payload)).toEqual(
      expect.arrayContaining(result.ids.map((id) => ({ notificationId: id }))),
    );
    expect(events).toHaveLength(2);
  }, 60_000);

  it("ends without a change for an id that is not a uuid, unknown, or another tenant's", async () => {
    const u = newId();
    const theirs = await send(inboxOnly.tenantId, { kind: AUTHORED.key, userIds: [u] });
    // A row of another tenant with a queued state, named from tenant t.
    const queuedElsewhere = await send(bare.tenantId, { kind: 'system.test', userIds: [u] }, [
      'notifications.inbox',
      'notifications.email',
    ]);
    expect(queuedElsewhere.created).toBe(1);
    const before = await rowsOf(
      t.tenantId,
      `select count(*)::int as n from tenant.audit_log where action = 'notification.delivered'`,
    );
    await inChange(t.tenantId, async (tx) => {
      await enqueueJob(tx, NOTIFICATIONS_DELIVER_JOB, { notificationId: 'not-a-uuid' });
      await enqueueJob(tx, NOTIFICATIONS_DELIVER_JOB, { notificationId: newId() });
      await enqueueJob(tx, NOTIFICATIONS_DELIVER_JOB, { notificationId: theirs.ids[0] as string });
      await enqueueJob(tx, NOTIFICATIONS_DELIVER_JOB, {
        notificationId: queuedElsewhere.ids[0] as string,
      });
    });
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    const runs = ran.filter((r) => r.job === NOTIFICATIONS_DELIVER_JOB);
    expect(runs.map((r) => r.outcome)).toEqual(['done', 'done', 'done', 'done']);
    expect(
      await rowsOf(
        t.tenantId,
        `select count(*)::int as n from tenant.audit_log where action = 'notification.delivered'`,
      ),
    ).toEqual(before);
    expect((await rowsOfUsers(bare.tenantId, [u])).map((r) => r.email_state)).toEqual(['queued']);
  }, 60_000);
});
