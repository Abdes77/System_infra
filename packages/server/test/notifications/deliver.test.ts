// T07AS07: the email half of `notifications.deliver` (docs/design/part-07.md 2.4, 2.11, 4.1).
// An instant email reaches the recipient once, with the link into the inbox and the text built
// for them (their language, their record store); the tenant's `emails_sent` counts it. A crash
// between the claim and the send (the seam `deliverHooks.afterClaim`) fails the run; the retry
// finds a young `sending` and comes back later; once the claim is 10 minutes old the next run
// sends, and one message arrives in the end. A removed member, a tenant without
// `notifications.email`, no host and a refused send end `skipped` or `failed` without mail.
// Under the recipient's store a role that reads its own records gets the label of its own
// record and the neutral title for another's; a role whose rule is the negation gets the
// opposite. Runs go through `runJobsUntilIdle` and the fake inbox.
// T07AS18: the push half. A queued push reaches every subscription of the recipient (the fake push
// service, FAKE_PUSH_DIR): `sent` sets `last_ok_at` and clears `failures`; without the fake folder
// the push service's answers, through the gate for outgoing calls, decide: 404 or 410 (`gone`) deletes the row, anything else adds 1 to
// `failures`, and the state is `sent` when one push went out, else `failed`. A member removed, a
// tenant without `notifications.push`, no VAPID and no subscription end `skipped` with no push.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitVersion, resetLoaderCaches } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { enqueueJob, type JobContext } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateVapidKeys } from '../../../../tools/push/keys.mjs';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { readFakePushes } from '../../src/adapters/push.ts';
import { addressHash } from '../../src/email/hash.ts';
import { registerServerJobs } from '../../src/index.ts';
import { deliverHooks, deliverNotification } from '../../src/jobs/notifications-deliver.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import { commitNotify, NOTIFICATIONS_DELIVER_JOB } from '../../src/notifications/notify.ts';
import { subscribePush } from '../../src/notifications/push-subscriptions.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { testApp } from '../../src/testing.ts';
import { setHosting } from '../hosting/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { ALL_FEATURES, inChange, rowsOf, stopPushServices, stubPushServices } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/**
 * Every host resolves to a public address (the push half's cases without the fake push folder,
 * where the adapter's lookup seam is off and the real lookup runs).
 */
vi.mock('node:dns', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns')>();
  const lookup = async () => [{ address: '142.250.74.10', family: 4 }];
  const promises = { ...actual.promises, lookup };
  return { ...actual, default: { ...actual, promises }, promises };
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-notifications-'));
delete process.env.RESEND_API_KEY;

/** A kind that mails at once, with author text (part 8's notify step), about a record or not. */
const MAILED = defineNotificationKind({
  key: 'delivertest.mailed',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});

const OWN_ROLE = '0190f300-0000-7000-8000-000000007701';
const NOT_OWN_ROLE = '0190f300-0000-7000-8000-000000007702';
const ownerIsMe = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
const readRole = (id: string, key: string, root: unknown) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: {
      name: { en: key },
      grants: {},
      rules: { [DEAL]: { read: { allow: true, when: { v: 1, root } } } },
    },
  }) as unknown as ConfigObject;

const seedActor = { userId: null, staffId: null, requestId: 'deliver-test' };
const app = testApp();
let ws: Workspace;
/** A deal owned by `sales`, and one owned by `admin`. */
let salesDeal: { id: string; name: string };
let adminDeal: { id: string; name: string };

/** Switches notification features on (`on`) or off for the tenant, by its override row. */
async function setFeatures(tenantId: string, keys: readonly string[], on: boolean): Promise<void> {
  const value = Object.fromEntries(keys.map((k) => [k, on]));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, JSON.stringify(value)],
    );
  });
}

const setMetadata = (tenantId: string, metadata: unknown) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth.organization set metadata = $2 where id = $1::uuid', [
      tenantId,
      metadata === null ? null : JSON.stringify(metadata),
    ]),
  );
const metadataOf = async (tenantId: string): Promise<unknown> => {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select metadata from auth.organization where id = $1::uuid', [tenantId]),
  );
  const m = row?.metadata;
  return typeof m === 'string' ? JSON.parse(m) : (m ?? null);
};

const makeDeal = async (m: Member, name: string) => {
  const res = await answer<{ id: string }>(
    app.as(m.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead' },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { id: res.data.id, name };
};

/** One `MAILED` notification for `userId`, about `recordId` of a deal when given. */
async function mailed(
  userId: string,
  text: { title: Record<string, string>; body?: Record<string, string> },
  recordId?: string,
): Promise<string> {
  const made = await commitNotify(ws.db, seedActor, {
    kind: MAILED.key,
    userIds: [userId],
    actorUserId: null,
    ...(recordId ? { typeId: DEAL, recordId } : {}),
    text,
  });
  expect(made.created).toBe(1);
  return made.ids[0] as string;
}

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const deliverRuns = (ran: RanJob[]) =>
  ran.filter((r) => r.job === NOTIFICATIONS_DELIVER_JOB).map((r) => r.outcome);

interface StateRow {
  email_state: string;
  push_state: string;
  email_at: Date | null;
}
const stateOf = async (id: string): Promise<StateRow | undefined> =>
  (
    await rowsOf<StateRow>(
      ws.tenantId,
      'select email_state, push_state, email_at from tenant.notifications where id = $1::uuid',
      [id],
    )
  )[0];

/** The messages of `email` that hold the inbox link of notification `id`. */
const mailOf = async (email: string, id: string) =>
  (await readFakeInbox(email)).filter((m) => m.text.includes(`/inbox?n=${id}`));

const auditOf = (id: string) =>
  rowsOf<{ action: string; detail: unknown; actor: string | null }>(
    ws.tenantId,
    `select action, detail, actor_user_id::text as actor from tenant.audit_log
      where object_kind = 'notification' and object_id = $1 order by at, action`,
    [id],
  );

const sentToday = async (): Promise<number> => {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select value from platform.usage_daily
        where tenant_id = $1 and metric = 'emails_sent' and day = $2`,
      [ws.tenantId, day],
    ),
  );
  return Number(rows[0]?.value ?? 0);
};

/** A new run of the job for notification `id` (a fresh event, as a later attempt would be). */
const deliverAgain = (id: string) =>
  inChange(ws.tenantId, (tx) => enqueueJob(tx, NOTIFICATIONS_DELIVER_JOB, { notificationId: id }));

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  await setFeatures(ws.tenantId, ALL_FEATURES, true);
  await commitVersion(ws.db, seedActor, {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [ws.pin],
    doc: {
      schemaVersion: 1,
      objects: [
        readRole(OWN_ROLE, 'x_own', ownerIsMe),
        readRole(NOT_OWN_ROLE, 'x_not_own', { op: 'not', arg: ownerIsMe }),
      ],
    },
  });
  salesDeal = await makeDeal(ws.members.sales, `Sales deal ${newId().slice(-6)}`);
  adminDeal = await makeDeal(ws.members.admin, `Admin deal ${newId().slice(-6)}`);
  // The pending jobs of the setup (the records' events) run before the cases count runs.
  await run();
}, 120_000);

afterEach(() => {
  deliverHooks.afterClaim = null;
});

afterAll(async () => {
  deliverHooks.afterClaim = null;
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

describe('notifications.deliver: the instant email', () => {
  it('waits when the workspace moves while it is sent: not failed, and the person has it once', async () => {
    const { userId, email } = ws.members.viewer;
    const id = await mailed(userId, { title: { en: 'Moving' } });
    const ctx: JobContext = {
      job: NOTIFICATIONS_DELIVER_JOB,
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: true,
      signal: new AbortController().signal,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: `job:${id}` },
      idempotencyKey: `${NOTIFICATIONS_DELIVER_JOB}:${id}:test`,
      event: { id: newId(), topic: 'test', payload: { notificationId: id } },
      commit: async (change) => {
        // The window ends right before the run would store what became of the email.
        await setHosting(ws.tenantId, null);
        return commitChange(ws.db, change);
      },
    } as JobContext;
    deliverHooks.afterClaim = () => setHosting(ws.tenantId, 'read_only');
    try {
      const error = await deliverNotification(ctx).then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(hostingRefusal(error)).not.toBeNull();
    } finally {
      deliverHooks.afterClaim = null;
      await setHosting(ws.tenantId, null);
    }
    // The provider had it, its log row was refused: the claim stays for the run that takes it over.
    expect((await stateOf(id))?.email_state).toBe('sending');
    expect(await mailOf(email, id)).toHaveLength(1);
    await inChange(ws.tenantId, (tx) =>
      tx.query(
        `update tenant.notifications set email_at = now() - interval '11 minutes'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      ),
    );
    await deliverNotification(ctx);
    expect((await stateOf(id))?.email_state).toBe('sent');
    expect(await mailOf(email, id)).toHaveLength(1);
    // The queued job of the same notification finds nothing left to do.
    expect(deliverRuns(await run())).toEqual(['done']);
    expect(await mailOf(email, id)).toHaveLength(1);
  });

  it("is sent once, after the claim's commit, with the inbox link and the recipient's texts in their language, and counted as the tenant's emails_sent", async () => {
    const viewer = ws.members.viewer;
    await inChange(ws.tenantId, (tx) =>
      tx.query(
        `insert into tenant.notification_users (tenant_id, user_id, locale)
         values ($1::uuid, $2::uuid, 'fr')
         on conflict (tenant_id, user_id) do update set locale = excluded.locale`,
        [tx.tenantId, viewer.userId],
      ),
    );
    const id = await mailed(
      viewer.userId,
      {
        title: { en: '{record} changed', fr: '{record} a changé' },
        body: { en: 'Have a look.', fr: 'Jetez un œil.' },
      },
      salesDeal.id,
    );
    const before = await sentToday();
    // At the seam the claim has committed (read from another connection) and nothing is sent.
    const atClaim: { state?: string; mail?: number }[] = [];
    deliverHooks.afterClaim = async (nid) => {
      if (nid !== id) return;
      atClaim.push({
        state: (await stateOf(id))?.email_state,
        mail: (await mailOf(viewer.email, id)).length,
      });
    };
    expect(deliverRuns(await run())).toEqual(['done']);
    expect(atClaim).toEqual([{ state: 'sending', mail: 0 }]);

    const row = await stateOf(id);
    expect(row?.email_state).toBe('sent');
    expect(row?.email_at).not.toBeNull();
    const mail = await mailOf(viewer.email, id);
    expect(mail).toHaveLength(1);
    const [message] = mail;
    expect(message?.subject).toBe(`${salesDeal.name} a changé`);
    expect(message?.text).toContain('Jetez un œil.');
    expect(message?.text).toContain(`https://${ws.host}/inbox?n=${id}`);
    expect(message?.html).toContain(`https://${ws.host}/settings/notifications`);
    expect(message?.html).toContain('lang="fr"');
    expect(message?.text).not.toContain('Have a look.');
    expect(await sentToday()).toBe(before + 1);

    // The claim and the record, each with its audit row of states only, as the job's actor.
    const audit = await auditOf(id);
    expect(audit.map((a) => a.action)).toEqual([
      'notification.email_sending',
      'notification.delivered',
    ]);
    expect(audit[0]?.detail).toEqual({ email: 'sending', push: 'none' });
    expect(audit[1]?.detail).toEqual({ email: 'sent', push: 'none' });
    expect(audit.every((a) => a.actor === null)).toBe(true);
    const events = await rowsOf<{ topic: string; payload: unknown }>(
      ws.tenantId,
      `select topic, payload from tenant.outbox
        where topic in ('notification.email_sending', 'notification.delivered')
          and payload->>'notificationId' = $1 order by topic`,
      [id],
    );
    expect(events).toEqual([
      { topic: 'notification.delivered', payload: { notificationId: id } },
      { topic: 'notification.email_sending', payload: { notificationId: id } },
    ]);

    // Another run for the same notification sends nothing more.
    await deliverAgain(id);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect(await mailOf(viewer.email, id)).toHaveLength(1);
    expect(await sentToday()).toBe(before + 1);
  }, 60_000);

  it("goes as the tenant's mail to a member (its log row); a suppressed recipient is skipped, gets no mail and is not counted", async () => {
    // T07A merge review: the notification email is tenant mail (design part 9, 2.23), not
    // platform mail: the tenant's `email_messages` row, the tenant tag, the suppression list.
    const member = ws.members.limited;
    const sent = await mailed(member.userId, { title: { en: 'Tenant mail' } });
    const before = await sentToday();
    expect(deliverRuns(await run())).toEqual(['done']);
    expect((await stateOf(sent))?.email_state).toBe('sent');
    const [message] = await mailOf(member.email, sent);
    expect(message?.tenantId).toBe(ws.tenantId);
    const rows = await rowsOf<Record<string, unknown>>(
      ws.tenantId,
      `select kind, audience, ref_kind, ref_id::text as ref_id, recipient, status
         from tenant.email_messages where tenant_id = $1::uuid and ref_id::text = $2`,
      [ws.tenantId, sent],
    );
    expect(rows).toEqual([
      {
        kind: 'notification',
        audience: 'member',
        ref_kind: 'notification',
        ref_id: sent,
        recipient: member.email,
        status: 'sent',
      },
    ]);
    expect(await sentToday()).toBe(before + 1);

    const hash = addressHash(ws.tenantId, member.email);
    await inChange(ws.tenantId, (tx) =>
      tx.query(
        `insert into tenant.email_suppressions (tenant_id, address_hash, reason)
         values ($1::uuid, $2, 'manual')`,
        [tx.tenantId, hash],
      ),
    );
    try {
      const refused = await mailed(member.userId, { title: { en: 'Suppressed' } });
      expect(deliverRuns(await run())).toEqual(['done']);
      expect((await stateOf(refused))?.email_state).toBe('skipped');
      expect(await mailOf(member.email, refused)).toEqual([]);
      expect(await sentToday()).toBe(before + 1);
      const statuses = await rowsOf<{ status: string }>(
        ws.tenantId,
        `select status from tenant.email_messages
          where tenant_id = $1::uuid and ref_id::text = $2`,
        [ws.tenantId, refused],
      );
      expect(statuses).toEqual([{ status: 'suppressed' }]);
    } finally {
      await inChange(ws.tenantId, (tx) =>
        tx.query(
          'delete from tenant.email_suppressions where tenant_id = $1::uuid and address_hash = $2',
          [tx.tenantId, hash],
        ),
      );
    }
  }, 60_000);

  it('a crash between the claim and the send fails the run; the retry finds a young sending and ends again; once the claim is 11 minutes old the next run sends: one message in the end', async () => {
    const viewer = ws.members.viewer;
    const id = await mailed(viewer.userId, { title: { en: 'Crash test' } });
    let crashes = 0;
    deliverHooks.afterClaim = (nid) => {
      if (nid === id && crashes === 0) {
        crashes++;
        throw new Error('simulated crash after the claim');
      }
    };
    const silenced = vi.spyOn(console, 'error').mockImplementation(() => {});
    let first: RanJob[];
    try {
      first = await run();
    } finally {
      silenced.mockRestore();
    }
    expect(deliverRuns(first)).toEqual(['failed', 'again']);
    expect(crashes).toBe(1);
    expect((await stateOf(id))?.email_state).toBe('sending');
    expect(await mailOf(viewer.email, id)).toEqual([]);

    // A run within the 10 minutes still sends nothing.
    await deliverAgain(id);
    expect(deliverRuns(await run())).toEqual(['again']);
    expect(await mailOf(viewer.email, id)).toEqual([]);

    // The claim is moved back 11 minutes: the next run claims again and sends.
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.notifications set email_at = now() - interval '11 minutes'
          where id = $1::uuid`,
        [id],
      );
      await c.query('commit');
    });
    await deliverAgain(id);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect((await stateOf(id))?.email_state).toBe('sent');
    expect(await mailOf(viewer.email, id)).toHaveLength(1);
    const actions = (await auditOf(id)).map((a) => a.action);
    expect(actions.filter((a) => a === 'notification.email_sending')).toHaveLength(2);
    expect(actions.filter((a) => a === 'notification.delivered')).toHaveLength(1);
  }, 60_000);

  it('a member removed before the run gets no mail: recipientAccess is null and the email is skipped', async () => {
    const mover = ws.mover;
    const id = await mailed(mover.userId, { title: { en: 'You were removed' } });
    expect(await recipientAccess(ws.db, ws.tenantId, mover.userId, 'deliver-test')).not.toBeNull();
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        mover.userId,
      ]),
    );
    expect(await recipientAccess(ws.db, ws.tenantId, mover.userId, 'deliver-test')).toBeNull();
    expect(deliverRuns(await run())).toEqual(['done']);
    expect((await stateOf(id))?.email_state).toBe('skipped');
    expect(await mailOf(mover.email, id)).toEqual([]);
  }, 60_000);

  it('a tenant without notifications.email: skipped, no mail', async () => {
    const viewer = ws.members.viewer;
    const id = await mailed(viewer.userId, { title: { en: 'Email is off' } });
    await setFeatures(ws.tenantId, ['notifications.email'], false);
    try {
      expect(deliverRuns(await run())).toEqual(['done']);
    } finally {
      await setFeatures(ws.tenantId, ['notifications.email'], true);
    }
    expect((await stateOf(id))?.email_state).toBe('skipped');
    expect(await mailOf(viewer.email, id)).toEqual([]);
  }, 60_000);

  it('neither a Resend key nor a fake inbox: skipped, no mail', async () => {
    const viewer = ws.members.viewer;
    const id = await mailed(viewer.userId, { title: { en: 'Nowhere to send' } });
    const inbox = process.env.FAKE_INBOX_DIR;
    delete process.env.FAKE_INBOX_DIR;
    try {
      expect(deliverRuns(await run())).toEqual(['done']);
    } finally {
      process.env.FAKE_INBOX_DIR = inbox;
    }
    expect((await stateOf(id))?.email_state).toBe('skipped');
    expect(await mailOf(viewer.email, id)).toEqual([]);
  }, 60_000);

  it('no host that resolves to the tenant, and a send the provider refuses: failed, no mail, no error text kept', async () => {
    const viewer = ws.members.viewer;
    const metadata = await metadataOf(ws.tenantId);
    const noHost = await mailed(viewer.userId, { title: { en: 'No host' } });
    await setMetadata(ws.tenantId, null);
    try {
      expect(deliverRuns(await run())).toEqual(['done']);
    } finally {
      await setMetadata(ws.tenantId, metadata);
    }
    expect((await stateOf(noHost))?.email_state).toBe('failed');
    expect(await mailOf(viewer.email, noHost)).toEqual([]);

    const refused = await mailed(viewer.userId, { title: { en: 'Refused' } });
    process.env.RESEND_API_KEY = 'test-key-not-real';
    const fetchMock = vi.fn(async () => new Response('{}', { status: 422 }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      expect(deliverRuns(await run())).toEqual(['done']);
    } finally {
      vi.unstubAllGlobals();
      delete process.env.RESEND_API_KEY;
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await stateOf(refused))?.email_state).toBe('failed');
    const audit = await auditOf(refused);
    expect(audit.at(-1)?.detail).toEqual({ email: 'failed', push: 'none' });
  }, 60_000);
});

describe('notifications.deliver: the email under the recipient’s permissions', () => {
  beforeAll(async () => {
    // `sales` reads only the deals it owns; `admin` only the deals it does not own.
    await setUserRoles(ws.db, seedActor, ws.members.sales.userId, [OWN_ROLE]);
    await setUserRoles(ws.db, seedActor, ws.members.admin.userId, [NOT_OWN_ROLE]);
    resetLoaderCaches();
  });

  const title = { title: { en: '{record} was updated' } };
  const NEUTRAL = 'This is a test notification';

  /** The subject of the email of notification `id` sent to `m`. */
  const subjectOf = async (m: Member, id: string) => {
    const mail = await mailOf(m.email, id);
    expect(mail).toHaveLength(1);
    return mail[0]?.subject;
  };

  it('a role whose read rule is owner = user.id: the label of its own record, the neutral title for another', async () => {
    const sales = ws.members.sales;
    const own = await mailed(sales.userId, title, salesDeal.id);
    const other = await mailed(sales.userId, title, adminDeal.id);
    expect(deliverRuns(await run())).toEqual(['done', 'done']);
    expect(await subjectOf(sales, own)).toBe(`${salesDeal.name} was updated`);
    expect(await subjectOf(sales, other)).toBe(NEUTRAL);
    const text = JSON.stringify(await mailOf(sales.email, other));
    expect(text).not.toContain(adminDeal.name);
    expect(text).not.toContain(adminDeal.id);
  }, 60_000);

  it('a role whose read rule is not (owner = user.id): the opposite', async () => {
    const admin = ws.members.admin;
    const own = await mailed(admin.userId, title, adminDeal.id);
    const other = await mailed(admin.userId, title, salesDeal.id);
    expect(deliverRuns(await run())).toEqual(['done', 'done']);
    expect(await subjectOf(admin, own)).toBe(NEUTRAL);
    expect(await subjectOf(admin, other)).toBe(`${salesDeal.name} was updated`);
    const text = JSON.stringify(await mailOf(admin.email, own));
    expect(text).not.toContain(adminDeal.name);
    expect(text).not.toContain(adminDeal.id);
  }, 60_000);
});

// ---------- T07AS18: the push half ----------

/** A kind that pushes and mails nothing. */
const PUSHED = defineNotificationKind({
  key: 'delivertest.pushed',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: true },
  titleKey: 'system.test.title',
});
/** A kind that mails at once and pushes. */
const BOTH = defineNotificationKind({
  key: 'delivertest.both',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'instant', push: true },
  titleKey: 'system.test.title',
  authorText: true,
});

describe('notifications.deliver: the push', () => {
  const keys = generateVapidKeys();
  const saved = {
    dir: process.env.FAKE_PUSH_DIR,
    pub: process.env.VAPID_PUBLIC_KEY,
    priv: process.env.VAPID_PRIVATE_KEY,
    sub: process.env.VAPID_SUBJECT,
  };
  const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  const vapidOn = () => {
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    process.env.VAPID_SUBJECT = 'mailto:push@example.test';
  };
  let pushDir = '';

  beforeAll(() => {
    pushDir = mkdtempSync(join(tmpdir(), 'push-deliver-'));
    process.env.FAKE_PUSH_DIR = pushDir;
    vapidOn();
  });
  afterEach(async () => {
    process.env.FAKE_PUSH_DIR = pushDir;
    vapidOn();
    vi.unstubAllGlobals();
    stopPushServices();
    // Each case starts without subscriptions.
    await inChange(ws.tenantId, (tx) =>
      tx.query('delete from tenant.push_subscriptions where tenant_id = $1::uuid', [tx.tenantId]),
    );
  });
  afterAll(() => {
    restore('FAKE_PUSH_DIR', saved.dir);
    restore('VAPID_PUBLIC_KEY', saved.pub);
    restore('VAPID_PRIVATE_KEY', saved.priv);
    restore('VAPID_SUBJECT', saved.sub);
  });

  /** A fresh endpoint on a listed push service; `tag` tells the stubbed push service what to answer. */
  const endpoint = (tag: string) => `https://fcm.googleapis.com/fcm/send/dt-${tag}-${newId()}`;
  /** Subscribes `userId` to each endpoint, as the system. */
  const subscribe = async (userId: string, endpoints: string[]) => {
    for (const e of endpoints) await subscribePush(ws.db, seedActor, userId, e);
  };
  const pushed = async (userId: string, kind = PUSHED.key): Promise<string> => {
    const made = await commitNotify(ws.db, seedActor, {
      kind,
      userIds: [userId],
      actorUserId: null,
      ...(kind === BOTH.key ? { text: { title: { en: 'Push and mail' } } } : {}),
    });
    expect(made.created).toBe(1);
    return made.ids[0] as string;
  };
  interface SubRow {
    endpoint: string;
    user_id: string;
    failures: number;
    last_ok_at: Date | null;
  }
  const subsOf = (userId: string) =>
    rowsOf<SubRow>(
      ws.tenantId,
      `select endpoint, user_id::text as user_id, failures, last_ok_at
         from tenant.push_subscriptions where user_id = $1::uuid order by endpoint`,
      [userId],
    );
  const setFailures = (userId: string, failures: number) =>
    inChange(ws.tenantId, (tx) =>
      tx.query(
        'update tenant.push_subscriptions set failures = $3 where tenant_id = $1::uuid and user_id = $2::uuid',
        [tx.tenantId, userId, failures],
      ),
    );

  it('pushes to every subscription of the recipient through the fake service: sent, last_ok_at set, failures 0, states in the audit', async () => {
    const viewer = ws.members.viewer;
    const devices = [endpoint('one'), endpoint('two')];
    await subscribe(viewer.userId, devices);
    await setFailures(viewer.userId, 3);
    const id = await pushed(viewer.userId);
    expect((await stateOf(id))?.push_state).toBe('queued');
    expect(deliverRuns(await run())).toEqual(['done']);
    const row = await stateOf(id);
    expect(row).toMatchObject({ email_state: 'none', push_state: 'sent' });
    for (const e of devices) {
      const got = await readFakePushes(e);
      expect(got, e).toHaveLength(1);
      expect(got[0]?.headers.TTL).toBe('86400');
      expect(got[0]?.headers.Authorization).toMatch(/^vapid t=.+, k=.+$/);
    }
    const subs = await subsOf(viewer.userId);
    expect(subs).toHaveLength(2);
    for (const s of subs) {
      expect(s.failures).toBe(0);
      expect(s.last_ok_at).not.toBeNull();
    }
    // One record of the states, no claim (no email), and no endpoint in the audit.
    const audit = await auditOf(id);
    expect(audit).toEqual([
      { action: 'notification.delivered', detail: { email: 'none', push: 'sent' }, actor: null },
    ]);
    // Another run pushes nothing more.
    await deliverAgain(id);
    expect(deliverRuns(await run())).toEqual(['done']);
    for (const e of devices) expect(await readFakePushes(e)).toHaveLength(1);
  }, 60_000);

  it('sends the email and the push of one notification in one run', async () => {
    const viewer = ws.members.viewer;
    const device = endpoint('both');
    await subscribe(viewer.userId, [device]);
    const id = await pushed(viewer.userId, BOTH.key);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ email_state: 'sent', push_state: 'sent' });
    expect(await mailOf(viewer.email, id)).toHaveLength(1);
    expect(await readFakePushes(device)).toHaveLength(1);
    const audit = await auditOf(id);
    expect(audit.map((a) => a.detail)).toEqual([
      { email: 'sending', push: 'queued' },
      { email: 'sent', push: 'sent' },
    ]);
  }, 60_000);

  it("the push service's answers: gone deletes the row, failed adds to failures, one sent makes the state sent; all failed makes it failed", async () => {
    const viewer = ws.members.viewer;
    const ok = endpoint('ok');
    const gone = endpoint('gone');
    const broken = endpoint('broken');
    await subscribe(viewer.userId, [ok, gone, broken]);
    await setFailures(viewer.userId, 2);
    // The real push services, stubbed behind the gate: no fake folder.
    delete process.env.FAKE_PUSH_DIR;
    const calls: string[] = [];
    stubPushServices(({ url, method, body }) => {
      calls.push(url);
      expect(method).toBe('POST');
      expect(body).toBeNull();
      if (url.includes('-gone-')) return 410;
      if (url.includes('-broken-')) return 500;
      return 201;
    });
    const id = await pushed(viewer.userId);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect(calls.sort()).toEqual([ok, gone, broken].sort());
    expect((await stateOf(id))?.push_state).toBe('sent');
    const subs = await subsOf(viewer.userId);
    expect(subs.map((s) => s.endpoint).sort()).toEqual([ok, broken].sort());
    expect(subs.find((s) => s.endpoint === ok)).toMatchObject({ failures: 0 });
    expect(subs.find((s) => s.endpoint === ok)?.last_ok_at).not.toBeNull();
    expect(subs.find((s) => s.endpoint === broken)).toMatchObject({
      failures: 3,
      last_ok_at: null,
    });

    // Only the broken device left: the push failed, and its failures count on.
    await inChange(ws.tenantId, (tx) =>
      tx.query(
        'delete from tenant.push_subscriptions where tenant_id = $1::uuid and endpoint = $2',
        [tx.tenantId, ok],
      ),
    );
    const failed = await pushed(viewer.userId);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect((await stateOf(failed))?.push_state).toBe('failed');
    expect((await subsOf(viewer.userId)).map((s) => [s.endpoint, s.failures])).toEqual([
      [broken, 4],
    ]);
    expect((await auditOf(failed)).at(-1)?.detail).toEqual({ email: 'none', push: 'failed' });
  }, 60_000);

  it('a push that throws counts as failed: the email sent before it is recorded sent, not left to be sent again', async () => {
    const viewer = ws.members.viewer;
    const device = endpoint('throws');
    await subscribe(viewer.userId, [device]);
    // A fake push folder under a plain file: writing the push throws.
    const file = join(mkdtempSync(join(tmpdir(), 'push-deliver-file-')), 'plain');
    writeFileSync(file, 'not a folder');
    process.env.FAKE_PUSH_DIR = join(file, 'pushes');
    const id = await pushed(viewer.userId, BOTH.key);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ email_state: 'sent', push_state: 'failed' });
    expect(await mailOf(viewer.email, id)).toHaveLength(1);
    expect(await subsOf(viewer.userId)).toMatchObject([{ endpoint: device, failures: 1 }]);
  }, 60_000);

  it('no subscription: skipped, nothing sent', async () => {
    const sales = ws.members.sales;
    const id = await pushed(sales.userId);
    expect(deliverRuns(await run())).toEqual(['done']);
    expect((await stateOf(id))?.push_state).toBe('skipped');
  }, 60_000);

  it('a tenant without notifications.push, and no VAPID at the run: skipped, no push, the rows unchanged', async () => {
    const viewer = ws.members.viewer;
    const device = endpoint('off');
    await subscribe(viewer.userId, [device]);
    const featureOff = await pushed(viewer.userId);
    await setFeatures(ws.tenantId, ['notifications.push'], false);
    try {
      expect(deliverRuns(await run())).toEqual(['done']);
    } finally {
      await setFeatures(ws.tenantId, ['notifications.push'], true);
    }
    expect((await stateOf(featureOff))?.push_state).toBe('skipped');

    const vapidOff = await pushed(viewer.userId);
    delete process.env.VAPID_PRIVATE_KEY;
    expect(deliverRuns(await run())).toEqual(['done']);
    vapidOn();
    expect((await stateOf(vapidOff))?.push_state).toBe('skipped');
    expect(await readFakePushes(device)).toEqual([]);
    expect(await subsOf(viewer.userId)).toMatchObject([{ failures: 0, last_ok_at: null }]);
  }, 60_000);

  it('a member removed before the run: skipped, no push', async () => {
    const limited = ws.members.limited;
    const device = endpoint('removed');
    await subscribe(limited.userId, [device]);
    const id = await pushed(limited.userId);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        limited.userId,
      ]),
    );
    expect(deliverRuns(await run())).toEqual(['done']);
    expect((await stateOf(id))?.push_state).toBe('skipped');
    expect(await readFakePushes(device)).toEqual([]);
  }, 60_000);
});
