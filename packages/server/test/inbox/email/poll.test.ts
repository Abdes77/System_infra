// The email poll (step TINBS08; docs/design/part-36.md D8, D9; QINB.9, QINB.16; KPI KINB2).
// Adapted from the owner's repository (`packages/channels/email/src/server/server.db.test.ts`,
// the IMAP case, see THIRD_PARTY.md): a new channel starts at the folder's next message, new mail
// is staged once and automatic mail is skipped, a second poll reads nothing. Added here: the
// cursor moves with each staged message, so a run cut off anywhere and a new UIDVALIDITY lose and
// duplicate nothing (KINB2); a run stops at 50 messages and returns `again`; a new UIDVALIDITY
// reads the last 7 days again; a wrong password sets the channel `error` and notifies the
// administrators once, a later good run sets it `active`; no password reaches a row; the same over
// the real IMAP server of `mail-server.ts`.
//
// KINB2 runs in its full form (200 messages, 30 of them automatic) with `INBOX_KPI=1`; a plain
// `pnpm test` (and so `pnpm verify`) runs a short form (60 messages, 9 automatic) of the same
// case, without timing.
import { commitChange, type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, scratchQueue, withConn } from '@erp/db/testing';
import { type JobContext, type JobResult, runJob, runSchedules, syncSchedules } from '@erp/jobs';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setMailSocketForTests } from '../../../src/adapters/mail-socket.ts';
import { listTenantMembers } from '../../../src/auth/index.ts';
import { channelLoopToken } from '../../../src/inbox/email/adapter.ts';
import type { EmailChannelSettings } from '../../../src/inbox/email/config.ts';
import { setMailTransportForTests } from '../../../src/inbox/email/mailbox.ts';
import {
  INBOX_EMAIL_POLL_JOB,
  POLL_BATCH,
  POLL_BUDGET_MS,
  type PollOptions,
  pollEmail,
  pollHooks,
} from '../../../src/inbox/email/poll.ts';
import {
  INBOX_ROUTES_RECONCILE_JOB,
  ROUTE_TAKEN_CODE,
  reconcileRoutes,
} from '../../../src/inbox/routes.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { useLocalStore } from '../../files/support.ts';
import { endTrial, removeOffers, startTrialWithout } from '../billing-support.ts';
import {
  addVerifiedEmailChannel,
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  releaseFixtureRoutes,
  rows,
  unique,
} from '../support.ts';
import {
  automaticMail,
  CUSTOMER,
  customerMail,
  IMAP_HOST,
  INBOX,
  MAIL_PASSWORD,
  mailboxLoad,
  outOfOffice,
  rawEmail,
  SMTP_HOST,
} from './fixtures.ts';
import {
  createFakeMailTransport,
  type FakeMailTransport,
  startLocalMailServer,
} from './mail-server.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** The administrators for one case, instead of the real ones: more than one `notify` takes. */
const crowd = vi.hoisted(() => ({ userIds: null as string[] | null }));
vi.mock('../../../src/tenant-admins.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/tenant-admins.ts')>();
  return {
    ...real,
    tenantAdmins: async (...args: Parameters<typeof real.tenantAdmins>) =>
      crowd.userIds?.map((userId) => ({ userId, email: `${userId}@example.test`, name: '' })) ??
      real.tenantAdmins(...args),
  };
});

const FULL = process.env.INBOX_KPI === '1';
/** KINB2: the messages of the load and how many of them are automatic. */
const TOTAL = FULL ? 200 : 60;
const AUTOMATIC = FULL ? 30 : 9;

const SETTINGS: EmailChannelSettings = {
  imap: { host: IMAP_HOST, port: 993, username: INBOX },
  smtp: { host: SMTP_HOST, port: 587, username: INBOX },
  fromName: null,
  folder: 'INBOX',
};

let fake: FakeMailTransport;

beforeEach(() => {
  fake = createFakeMailTransport();
  setMailTransportForTests(fake);
});

afterEach(() => {
  crowd.userIds = null;
  pollHooks.afterMessage = null;
  setMailTransportForTests(null);
  setMailSocketForTests(null);
});

afterAll(async () => {
  pollHooks.afterMessage = null;
  await removeOffers();
  await releaseFixtureRoutes();
});

/**
 * A bound inbox tenant with `inbox.email` and notifications; its owner is the person responsible
 * for payment, so an administrator `tenantAdmins` finds.
 */
async function emailTenant(): Promise<InboxTenant> {
  const t = await inboxTenant('inpoll');
  await grantFeatures(t.tenantId, ['inbox.email', 'notifications.inbox']);
  const [owner] = await listTenantMembers(t.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1, $2)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [t.tenantId, owner?.userId],
    ),
  );
  return t;
}

/** The tenant's audit rows (read as the migrator: the client role cannot read the audit log). */
const auditRows = (t: InboxTenant) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query<{ detail: unknown }>(
      'select detail from tenant.audit_log where tenant_id = $1::uuid',
      [t.tenantId],
    );
    await c.query('commit');
    return found;
  });
const auditCount = async (t: InboxTenant) => (await auditRows(t)).length;

/**
 * A verified email channel of the tenant (its mailbox proven, TINB2S16; its passwords sealed,
 * design D8): `addVerifiedEmailChannel` writes the row a finished proof leaves, with the route of
 * its address, an address of the business's domain of its own (routes are unique across tenants).
 * `route: false` leaves the route to the test.
 */
async function addEmailChannel(
  t: InboxTenant,
  input: {
    password?: string;
    settings?: EmailChannelSettings;
    address?: string;
    route?: boolean;
  } = {},
): Promise<string> {
  return addVerifiedEmailChannel(t, {
    address: input.address ?? `${unique('office-')}@${INBOX.split('@')[1]}`,
    settings: input.settings ?? SETTINGS,
    password: input.password ?? MAIL_PASSWORD,
    ...(input.route === undefined ? {} : { route: input.route }),
  });
}

/** The job context of a scheduled run of `inbox.email.poll` (no event). */
function pollContext(t: InboxTenant, signal = new AbortController().signal): JobContext {
  const runId = newId();
  return {
    job: INBOX_EMAIL_POLL_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${runId}` },
    idempotencyKey: `${INBOX_EMAIL_POLL_JOB}:${t.tenantId}:${new Date().toISOString()}`,
    commit: (change) => commitChange(t.db, change),
  };
}

const poll = (t: InboxTenant, options: PollOptions = {}): Promise<JobResult> =>
  pollEmail(pollContext(t), options);

/** A scheduled run of `inbox.routes.reconcile` for the tenant. */
const reconcile = (t: InboxTenant): Promise<JobResult> => {
  const runId = newId();
  return reconcileRoutes({
    job: INBOX_ROUTES_RECONCILE_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: t.db,
    actor: { userId: null, staffId: null, requestId: `job:${runId}` },
    idempotencyKey: `${INBOX_ROUTES_RECONCILE_JOB}:${t.tenantId}:${new Date().toISOString()}`,
    commit: (change) => commitChange(t.db, change),
  });
};

/** Polls until a run leaves nothing waiting; the runs it took. */
async function pollUntilDone(t: InboxTenant, max = 50): Promise<number> {
  for (let runs = 1; runs <= max; runs += 1) {
    if (!(await poll(t))) return runs;
  }
  throw new Error('the poll still had mail waiting');
}

interface MessageRow extends Record<string, unknown> {
  external_id: string;
  state: string;
  error_code: string | null;
  payload: { externalThreadId?: string | null; sender?: { email?: string } } | null;
}

const messagesOf = (t: InboxTenant, channelId: string) =>
  rows<MessageRow>(
    t,
    `select external_id, state, error_code, payload from tenant.inbox_messages
      where tenant_id = $1::uuid and channel_id = $2::uuid and direction = 'in'
      order by created_at, message_id`,
    [channelId],
  );

const channelOf = async (t: InboxTenant, channelId: string) =>
  (
    await rows<{
      status: string;
      cursor: Json;
      last_ok_at: string | null;
      last_error_code: string | null;
    }>(
      t,
      `select status, cursor, last_ok_at::text as last_ok_at, last_error_code
         from tenant.inbox_channels where tenant_id = $1::uuid and id = $2::uuid`,
      [channelId],
    )
  )[0];

const countOf = async (t: InboxTenant, sql: string, params: unknown[] = []) =>
  Number((await rows<{ n: string }>(t, sql, params))[0]?.n ?? 0);

const stagedEvents = (t: InboxTenant) =>
  countOf(
    t,
    `select count(*) as n from tenant.outbox
      where tenant_id = $1::uuid and topic = 'inbox.message.staged'`,
  );

const errorNotifications = (t: InboxTenant) =>
  rows<{ user_id: string; subject: Json }>(
    t,
    `select user_id, subject from tenant.notifications
      where tenant_id = $1::uuid and kind = 'inbox.channel.error' order by created_at`,
  );

const deliver = (raw: string) => {
  const uid = (fake.folder.messages.at(-1)?.uid ?? 0) + 1;
  fake.folder.messages.push({ uid, raw });
  return uid;
};

describe('the email poll', () => {
  it('starts a new channel at the next message, stages new mail once with the cursor, skips automatic mail and our own sends', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    deliver(rawEmail({ messageId: '<old@example.com>' }));

    // The first run only places the cursor: old mail is never read.
    expect(await poll(t)).toBeUndefined();
    expect(await messagesOf(t, channelId)).toEqual([]);
    expect(await channelOf(t, channelId)).toMatchObject({
      status: 'active',
      cursor: { uidvalidity: '1', last_uid: 1 },
      last_error_code: null,
    });

    deliver(rawEmail({ messageId: '<new-1@example.com>', to: INBOX }));
    deliver(outOfOffice('<nothing-of-ours@x>'));
    const token = channelLoopToken({ channelId, settings: SETTINGS });
    deliver(
      rawEmail({ messageId: '<ours-1@acme-roofing.com>', headers: { 'X-HSRB-Loop': token } }),
    );
    expect(await poll(t)).toBeUndefined();

    const messages = await messagesOf(t, channelId);
    expect(messages.map((m) => [m.external_id, m.state, m.error_code])).toEqual([
      ['<new-1@example.com>', 'staged', null],
      ['<oof-1@example.com>', 'skipped', 'auto_reply'],
      ['<ours-1@acme-roofing.com>', 'skipped', 'own_send'],
    ]);
    expect(messages[0]?.payload).toMatchObject({
      externalThreadId: 'mid:<new-1@example.com>',
      sender: { email: CUSTOMER },
    });
    for (const skipped of messages.slice(1)) expect(skipped.payload).toBeNull();
    expect(await stagedEvents(t)).toBe(1);
    const channel = await channelOf(t, channelId);
    expect(channel).toMatchObject({ status: 'active', cursor: { uidvalidity: '1', last_uid: 4 } });
    expect(channel?.last_ok_at).not.toBeNull();

    // Nothing new: nothing read, nothing written.
    const audits = await auditCount(t);
    expect(await poll(t)).toBeUndefined();
    expect(await messagesOf(t, channelId)).toHaveLength(3);
    expect(await auditCount(t)).toBe(audits);
  });

  // The rule at the open doors: what a provider holds for the company is recorded in every state.
  it('while a trial takes the email channel away, the schedule still reads the mailbox: the message is recorded', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    await poll(t);
    deliver(rawEmail({ messageId: '<during-trial@example.com>', to: INBOX }));
    registerServerJobs();
    const scratch = await scratchQueue({ retryDelay: 0 });
    try {
      await startTrialWithout(t.tenantId, ['inbox.email', 'inbox.core']);
      const only = { tenantIds: [t.tenantId], scheduleNames: [INBOX_EMAIL_POLL_JOB] };
      await syncSchedules(scratch.queue, { scheduleNames: [INBOX_EMAIL_POLL_JOB] });
      await withConn('dispatch', 'tenant', (c) =>
        c.query(
          `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
          [INBOX_EMAIL_POLL_JOB],
        ),
      );
      expect(await runSchedules(scratch.queue, only)).toMatchObject({ claimed: 1, sent: 1 });
      const [job] = await scratch.queue.fetch('automation', { tenantIds: [t.tenantId] });
      if (!job) throw new Error('the poll was not queued');
      expect(await runJob(job, { queue: scratch.queue, role: 'client' })).toBe('done');
    } finally {
      await endTrial(t.tenantId);
      await scratch.drop();
    }
    expect((await messagesOf(t, channelId)).map((m) => [m.external_id, m.state])).toEqual([
      ['<during-trial@example.com>', 'staged'],
    ]);
  }, 60_000);

  it(`KINB2: ${TOTAL} messages with a forced restart mid-way and a UIDVALIDITY change: 0 lost, 0 duplicates, the ${AUTOMATIC} automatic ones skipped; a run stops at ${POLL_BATCH} and returns again`, async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    expect(await poll(t)).toBeUndefined(); // the cursor of an empty folder: 0
    const load = mailboxLoad(TOTAL, AUTOMATIC, new Date());
    expect(load.filter((m) => m.automatic)).toHaveLength(AUTOMATIC);
    for (const mail of load) deliver(mail.raw);

    // A run reads 50 messages and says more are waiting.
    expect(await poll(t)).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(await messagesOf(t, channelId)).toHaveLength(POLL_BATCH);
    expect((await channelOf(t, channelId))?.cursor).toEqual({ uidvalidity: '1', last_uid: 50 });

    // The next run is cut off after its 7th message (a crash): what it staged stays, with the cursor.
    let taken = 0;
    pollHooks.afterMessage = () => {
      taken += 1;
      if (taken === 7) throw new Error('cut off');
    };
    await expect(poll(t)).rejects.toThrow('cut off');
    pollHooks.afterMessage = null;
    expect(await messagesOf(t, channelId)).toHaveLength(POLL_BATCH + 7);
    expect((await channelOf(t, channelId))?.cursor).toEqual({ uidvalidity: '1', last_uid: 57 });

    // A run after the restart, then the server renumbers the folder (a new UIDVALIDITY).
    await poll(t);
    fake.folder.uidValidity = '2';
    fake.folder.messages.forEach((message, index) => {
      message.uid = 1 + index;
    });
    const runs = await pollUntilDone(t);
    expect(runs).toBeGreaterThan(1);
    expect((await channelOf(t, channelId))?.cursor).toEqual({ uidvalidity: '2', last_uid: TOTAL });

    const messages = await messagesOf(t, channelId);
    const ids = messages.map((m) => m.external_id);
    expect(ids).toHaveLength(TOTAL); // 0 lost
    expect(new Set(ids).size).toBe(TOTAL); // 0 duplicates
    for (const mail of load) {
      if (mail.messageId !== null) expect(ids).toContain(mail.messageId);
    }
    const automaticIds = new Set(load.filter((m) => m.automatic).map((m) => m.messageId));
    const skipped = messages.filter((m) => m.state === 'skipped');
    expect(skipped).toHaveLength(AUTOMATIC);
    for (const m of skipped) expect(automaticIds.has(m.external_id)).toBe(true);
    expect(messages.filter((m) => m.state === 'staged')).toHaveLength(TOTAL - AUTOMATIC);
    expect(await stagedEvents(t)).toBe(TOTAL - AUTOMATIC);
    // Polling again finds nothing to do.
    expect(await poll(t)).toBeUndefined();
    expect(await messagesOf(t, channelId)).toHaveLength(TOTAL);
  }, 240_000);

  it('reads the last 7 days again after a new UIDVALIDITY, not older mail', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    const now = new Date();
    const old = Array.from({ length: 10 }, (_, i) =>
      customerMail(1000 + i, new Date(now.getTime() - (10 + i) * 24 * 3600_000)),
    ).reverse();
    const recent = Array.from({ length: 5 }, (_, i) =>
      customerMail(2000 + i, new Date(now.getTime() - (5 - i) * 24 * 3600_000)),
    );
    for (const mail of [...old, ...recent]) deliver(mail.raw);
    // The channel had read the whole folder under UIDVALIDITY 1 (the cursor of a first run).
    expect(await poll(t)).toBeUndefined();
    expect((await channelOf(t, channelId))?.cursor).toEqual({ uidvalidity: '1', last_uid: 15 });

    fake.folder.uidValidity = '7';
    expect(await poll(t)).toBeUndefined();
    const ids = (await messagesOf(t, channelId)).map((m) => m.external_id);
    expect(ids).toEqual(recent.map((m) => m.messageId));
    expect((await channelOf(t, channelId))?.cursor).toEqual({ uidvalidity: '7', last_uid: 15 });
  });

  it('after a new UIDVALIDITY, an oldest message without a usable date does not make it read the whole folder', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    const now = new Date();
    // The oldest message is over 10 MiB (never downloaded), the next has no Date header.
    fake.folder.messages.push({ uid: 1, raw: rawEmail(), size: 11 * 1024 * 1024 });
    const undated = customerMail(999, new Date(now.getTime() - 30 * 24 * 3600_000));
    deliver(undated.raw.replace(/^Date:.*\r\n/m, ''));
    const old = Array.from({ length: 8 }, (_, i) =>
      customerMail(1000 + i, new Date(now.getTime() - (20 - i) * 24 * 3600_000)),
    );
    const recent = Array.from({ length: 3 }, (_, i) =>
      customerMail(2000 + i, new Date(now.getTime() - (3 - i) * 24 * 3600_000)),
    );
    for (const mail of [...old, ...recent]) deliver(mail.raw);
    expect(await poll(t)).toBeUndefined();

    fake.folder.uidValidity = '9';
    expect(await poll(t)).toBeUndefined();
    const ids = (await messagesOf(t, channelId)).map((m) => m.external_id);
    expect(ids).toEqual(recent.map((m) => m.messageId));
  });

  it('a Message-ID or References too long to index neither fails the run nor holds the mailbox up', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    expect(await poll(t)).toBeUndefined();
    // Random text does not compress, so a key this long does not fit a btree index entry.
    const noise = (n: number) =>
      Array.from({ length: n }, () => Math.random().toString(36).slice(2, 10)).join('');
    const longId = `<${noise(600)}@example.com>`;
    deliver(rawEmail({ messageId: longId }));
    deliver(rawEmail({ messageId: '<short-1@example.com>', references: longId }));
    deliver(rawEmail({ messageId: '<after-long@example.com>' }));
    expect(await poll(t)).toBeUndefined();
    const messages = await messagesOf(t, channelId);
    expect(messages).toHaveLength(3);
    expect(messages.every((m) => m.external_id.length <= 998)).toBe(true);
    expect(messages.map((m) => m.state)).toEqual(['staged', 'staged', 'staged']);
    expect(messages[2]?.external_id).toBe('<after-long@example.com>');
    expect((await channelOf(t, channelId))?.cursor).toEqual({ uidvalidity: '1', last_uid: 3 });
    // Read again (a new UIDVALIDITY), the long one is the same message: stored once.
    fake.folder.uidValidity = '2';
    expect(await poll(t)).toBeUndefined();
    expect(await messagesOf(t, channelId)).toHaveLength(3);
  });

  it('stops when its time is up or the run is cancelled and returns again', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    expect(await poll(t)).toBeUndefined();
    deliver(automaticMail(1, new Date()).raw);
    deliver(customerMail(2, new Date()).raw);
    expect(await poll(t, { budgetMs: 0 })).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(await messagesOf(t, channelId)).toEqual([]);
    const cancelled = new AbortController();
    cancelled.abort();
    expect(await pollEmail(pollContext(t, cancelled.signal))).toEqual({
      again: { afterSeconds: expect.any(Number) },
    });
    expect(await messagesOf(t, channelId)).toEqual([]);
    expect(await poll(t)).toBeUndefined();
    expect(await messagesOf(t, channelId)).toHaveLength(2);
  });

  it('tells every administrator of a workspace that has more than 200', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t, { password: 'another-password-77c' });
    crowd.userIds = Array.from({ length: 201 }, () => newId());
    expect(await poll(t)).toBeUndefined();
    expect(await channelOf(t, channelId)).toMatchObject({ status: 'error' });
    const told = await errorNotifications(t);
    expect(told.map((n) => n.user_id).sort()).toEqual([...crowd.userIds].sort());
  }, 30_000);

  it('a wrong password sets the channel error and notifies the administrators once; a later good run sets it active', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t, { password: 'the-new-password-9d1' });
    // The mailbox's password is MAIL_PASSWORD: the stored one is refused.
    expect(await poll(t)).toBeUndefined();
    expect(await channelOf(t, channelId)).toMatchObject({
      status: 'error',
      last_error_code: 'imap_auth_failed',
      cursor: {},
    });
    const first = await errorNotifications(t);
    expect(first.length).toBeGreaterThan(0);
    for (const n of first) expect(n.subject).toEqual({ channelId, code: 'imap_auth_failed' });
    const recipients = first.map((n) => n.user_id);
    expect(new Set(recipients).size).toBe(recipients.length);

    // Still refused: still `error`, no second notification, no write.
    const audits = await auditCount(t);
    expect(await poll(t)).toBeUndefined();
    expect(await errorNotifications(t)).toHaveLength(first.length);
    expect(await auditCount(t)).toBe(audits);

    // The mailbox now takes the stored password: `active`, `last_ok_at`, the error cleared.
    fake.password = 'the-new-password-9d1';
    expect(await poll(t)).toBeUndefined();
    const channel = await channelOf(t, channelId);
    expect(channel).toMatchObject({ status: 'active', last_error_code: null });
    expect(channel?.last_ok_at).not.toBeNull();
    expect(await errorNotifications(t)).toHaveLength(first.length);

    // A failure again is a new change of state: notified again.
    fake.password = MAIL_PASSWORD;
    expect(await poll(t)).toBeUndefined();
    expect(await errorNotifications(t)).toHaveLength(first.length * 2);

    // No password in any row the poll wrote.
    const written = await rows(
      t,
      `select (select json_agg(c) from tenant.inbox_channels c where c.tenant_id = $1::uuid) as channels,
              (select json_agg(o) from tenant.outbox o where o.tenant_id = $1::uuid) as outbox,
              (select json_agg(n) from tenant.notifications n where n.tenant_id = $1::uuid) as notes`,
    );
    const text = JSON.stringify([written, await auditRows(t)]);
    expect(text).not.toContain(MAIL_PASSWORD);
    expect(text).not.toContain('the-new-password-9d1');
  });

  it('notifies when the channel turned active meanwhile (the reconcile) and this run finds it failing', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t, { password: 'the-new-password-4c7' });
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_channels set status = 'error', last_error_code = 'imap_timeout'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, channelId],
      ),
    );
    // The run read the channel as `error`; before it writes, another job sets it `active`.
    const open = fake.openMailbox.bind(fake);
    fake.openMailbox = async (server, credentials) => {
      await inChange(t.db, (tx) =>
        tx.query(
          `update tenant.inbox_channels set status = 'active', last_error_code = null
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, channelId],
        ),
      );
      return open(server, credentials);
    };
    expect(await poll(t)).toBeUndefined();
    expect(await channelOf(t, channelId)).toMatchObject({
      status: 'error',
      last_error_code: 'imap_auth_failed',
    });
    expect((await errorNotifications(t)).length).toBeGreaterThan(0);
  });

  it('a channel whose box does not open (settings changed without a new seal) is error with a code', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_channels set settings = jsonb_set(settings, '{imap,host}', '"evil.example"')
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, channelId],
      ),
    );
    expect(await poll(t)).toBeUndefined();
    expect(await channelOf(t, channelId)).toMatchObject({
      status: 'error',
      last_error_code: 'secrets_unavailable',
    });
  });

  it('keeps inbox_route_taken: a good or failing poll leaves the channel in error and notifies nobody again; only the reconcile claim sets it active (TINB2S15b)', async () => {
    const t = await emailTenant();
    const address = `${unique('taken')}@example.test`;
    // Verified, but another tenant took its address before the reconcile claimed it.
    const channelId = await addEmailChannel(t, { address, route: false });
    // Another tenant holds the address: the reconcile marks the channel and notifies once.
    const other = await inboxTenant('inpollo');
    await platformApi().inbox_route_claim(other.tenantId, 'email', address, newId());
    try {
      expect(await reconcile(t)).toBeUndefined();
      const taken = { status: 'error', last_error_code: ROUTE_TAKEN_CODE };
      expect(await channelOf(t, channelId)).toMatchObject(taken);
      const first = await errorNotifications(t);
      expect(first.length).toBeGreaterThan(0);

      // A good poll: the mail is read, the channel stays as the reconcile left it.
      deliver(customerMail(1, new Date()).raw);
      expect(await poll(t)).toBeUndefined();
      expect(await channelOf(t, channelId)).toMatchObject(taken);
      // Nothing to read: no write at all.
      const audits = await auditCount(t);
      expect(await poll(t)).toBeUndefined();
      expect(await auditCount(t)).toBe(audits);
      // The next reconcile finds it still taken: nobody is notified again.
      expect(await reconcile(t)).toBeUndefined();
      expect(await channelOf(t, channelId)).toMatchObject(taken);
      expect(await errorNotifications(t)).toHaveLength(first.length);

      // A failing poll keeps the code too (a later good poll would otherwise undo it).
      fake.password = 'another-password-5e2';
      expect(await poll(t)).toBeUndefined();
      expect(await channelOf(t, channelId)).toMatchObject(taken);
      fake.password = MAIL_PASSWORD;
      expect(await poll(t)).toBeUndefined();
      expect(await channelOf(t, channelId)).toMatchObject(taken);
      expect(await errorNotifications(t)).toHaveLength(first.length);
    } finally {
      await platformApi().inbox_route_release(other.tenantId, 'email', address);
    }

    // The address is free again: the reconcile's claim alone sets the channel active.
    expect(await reconcile(t)).toBeUndefined();
    expect(await channelOf(t, channelId)).toMatchObject({
      status: 'active',
      last_error_code: null,
    });
    await platformApi().inbox_route_release(t.tenantId, 'email', address);
  });

  it('leaves a paused channel and a tenant without a binding alone', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    await inChange(t.db, (tx) =>
      tx.query(
        `update tenant.inbox_channels set status = 'paused' where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, channelId],
      ),
    );
    deliver(customerMail(1, new Date()).raw);
    expect(await poll(t)).toBeUndefined();
    expect(await channelOf(t, channelId)).toMatchObject({ status: 'paused', cursor: {} });
  });
});

// TINB2S08b: the poll keeps references instead of a count. Each kept attachment is written with
// `storeSystemAttachment` (a system file: no uploader, its scan queued, held by no record until
// `inbox.media.fetch` attaches it) and staged as `{ type: 'storage', fileId }`; one the writer
// refuses is a catalog note; a message read again stores nothing again.
describe('the email poll keeps attachment references', () => {
  /** A PNG of one pixel's header: signature and IHDR. */
  const PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89,
  ]);
  /** The start of a Windows program (`MZ`, the DOS header). */
  const PROGRAM = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0, 0xff, 0xff, 0, 0]);

  interface StagedPayload {
    kind: string;
    text: string | null;
    attachments: {
      kind: string;
      fileName: string | null;
      source: { type: string; fileId?: string };
    }[];
  }
  const systemFiles = (t: InboxTenant) =>
    rows<{ id: string; status: string; uploaded_by: string | null; record_id: string | null }>(
      t,
      `select id::text as id, status, uploaded_by::text as uploaded_by,
              record_id::text as record_id
         from tenant.file_objects where tenant_id = $1::uuid order by created_at, id`,
    );

  beforeEach(() => {
    useLocalStore();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('stores ten attachments within its slice and stages them as references; a refused one is a note; nothing is stored twice', async () => {
    const t = await emailTenant();
    const channelId = await addEmailChannel(t);
    expect(await poll(t)).toBeUndefined(); // the cursor of an empty folder
    const ten = Array.from({ length: 10 }, (_, i) => ({
      fileName: `photo-${i + 1}.png`,
      mimeType: 'image/png',
      bytes: PNG,
    }));
    deliver(rawEmail({ messageId: '<ten@example.com>', attachments: ten }));
    deliver(
      rawEmail({
        messageId: '<refused@example.com>',
        text: '',
        attachments: [
          { fileName: 'roof.png', mimeType: 'image/png', bytes: PNG },
          { fileName: 'setup.exe', mimeType: 'application/x-msdownload', bytes: PROGRAM },
        ],
      }),
    );

    const started = Date.now();
    expect(await poll(t)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(POLL_BUDGET_MS);

    const [tenMail, refusedMail] = (await messagesOf(t, channelId)).map(
      (m) => m.payload as unknown as StagedPayload,
    );
    expect(tenMail?.attachments).toHaveLength(10);
    expect(tenMail?.attachments.map((a) => a.fileName)).toEqual(ten.map((a) => a.fileName));
    expect(tenMail?.text).toMatch(/Can someone take a look this week\?/);
    expect(tenMail?.text).not.toMatch(/left out|could not be stored/);
    expect(refusedMail?.kind).toBe('media');
    expect(refusedMail?.attachments.map((a) => a.fileName)).toEqual(['roof.png']);
    expect(refusedMail?.text).toBe(inboxText('message.attachmentNotStored'));

    // Each reference names a system file of the tenant: no uploader, being scanned, unclaimed.
    const files = await systemFiles(t);
    expect(files).toHaveLength(11);
    const refs = [...(tenMail?.attachments ?? []), ...(refusedMail?.attachments ?? [])];
    for (const ref of refs) expect(ref.source.type).toBe('storage');
    expect(refs.map((r) => r.source.fileId).sort()).toEqual(files.map((f) => f.id).sort());
    for (const file of files) {
      expect(file).toMatchObject({ status: 'scanning', uploaded_by: null, record_id: null });
    }

    // Nothing new, then the folder renumbered (both read again): no file is written again.
    expect(await poll(t)).toBeUndefined();
    fake.folder.uidValidity = '2';
    fake.folder.messages.forEach((message, index) => {
      message.uid = 1 + index;
    });
    await pollUntilDone(t);
    expect(await messagesOf(t, channelId)).toHaveLength(2);
    expect(await systemFiles(t)).toHaveLength(11);
  });
});

describe('the email poll over the local IMAP server', () => {
  it('stages new mail through the mail socket and turns error on a refused sign-in', async () => {
    const server = await startLocalMailServer();
    try {
      server.use();
      setMailTransportForTests(null);
      const t = await emailTenant();
      const channelId = await addEmailChannel(t, { settings: server.settings });
      server.deliver(rawEmail({ messageId: '<before@example.com>' }));
      expect(await poll(t)).toBeUndefined();
      expect((await channelOf(t, channelId))?.cursor).toMatchObject({ last_uid: 1 });

      server.deliver(rawEmail({ messageId: '<over-imap@example.com>' }));
      server.deliver(outOfOffice('<nothing@x>'));
      expect(await poll(t)).toBeUndefined();
      expect(
        (await messagesOf(t, channelId)).map((m) => [m.external_id, m.state, m.error_code]),
      ).toEqual([
        ['<over-imap@example.com>', 'staged', null],
        ['<oof-1@example.com>', 'skipped', 'auto_reply'],
      ]);
      expect(await channelOf(t, channelId)).toMatchObject({
        status: 'active',
        cursor: { last_uid: 3 },
      });

      const other = await emailTenant();
      const refused = await addEmailChannel(other, {
        settings: server.settings,
        password: 'not-the-password-3f2',
      });
      expect(await poll(other)).toBeUndefined();
      expect(await channelOf(other, refused)).toMatchObject({
        status: 'error',
        last_error_code: 'imap_auth_failed',
      });
    } finally {
      await server.stop();
    }
  }, 60_000);
});
