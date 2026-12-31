// The email to a tenant's admins when staff sign in as one of its users (docs/design/part-01.md
// 2.10, item 1.13): `tenantAdmins` (the `manageMembers` holders, else the person responsible for
// payment), the outbox handler `staff_access.started` and the email it sends. The email is sent
// for the tenant: each message adds `emails_sent` 1 to it (design part 11, 2.19; found by the
// review of the merge of `main` into T01A).
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processOutbox } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { type CronJob, outboxHandlers, outboxJob } from '../../src/cron.ts';
import { cronRoute } from '../../src/routes/cron.ts';
import { staffAccessStarted } from '../../src/staff-access.ts';
import { tenantAdmins } from '../../src/tenant-admins.ts';
import { testApp } from '../../src/testing.ts';
import { cookieOf } from '../contract/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';

afterAll(removeSupportStaff);

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const SECRET = 'staff-access-cron-secret';
const actor = { userId: null, staffId: null, requestId: 'staff-access-email-test' };
const STAFF_EMAIL = 'dana.secret@staff.example.test';
const REASON = 'reason-sentinel-customer-complaint';

describe('staff access email', () => {
  const app = testApp();
  let ws: Workspace;

  beforeAll(async () => {
    ws = await crmWorkspace();
  }, 120_000);

  afterEach(() => vi.unstubAllEnvs());

  const names = (list: { userId: string }[]) => list.map((a) => a.userId).sort();

  /** A support sign-in of `userId`, redeemed through the tenant host: row and event are written. */
  async function signInAsUser(userId: string, staffName: string): Promise<string> {
    const token = randomBytes(32).toString('hex');
    const handoffId = newId();
    const staffId = await supportStaffMember();
    await withConn('admin', 'platform', (c) =>
      c.query(
        `insert into platform.handoffs
           (id, token_hash, kind, user_id, tenant_id, staff_id, staff_name, expires_at)
         values ($1, $2, 'support', $3, $4, $5, $6, now() + interval '60 seconds')`,
        [handoffId, sha256(token), userId, ws.tenantId, staffId, staffName],
      ),
    );
    const res = await app.as(null, ws.host).get(`/api/handoff/redeem?token=${token}`);
    expect(res.status).toBe(302);
    expect(cookieOf(res)).not.toBe('');
    return handoffId;
  }

  const setBillingUser = (userId: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1, $2)
         on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
        [ws.tenantId, userId],
      ),
    );

  const outboxOf = (handoffId: string) =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(
        `select o.attempts, o.processed_at is not null as processed
           from tenant.outbox o join tenant.staff_access s on s.id::text = o.payload->>'id'
          where o.topic = 'staff_access.started' and s.handoff_id = $1::uuid`,
        [handoffId],
      );
      await c.query('commit');
      return rows[0] as { attempts: number; processed: boolean };
    });

  const retryNow = () =>
    withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(`update tenant.outbox set available_at = now() where processed_at is null`);
      await c.query('commit');
    });

  const drain = () => processOutbox({ handlers: outboxHandlers, tenantId: ws.tenantId });

  /** The tenant's `emails_sent`, every day together. */
  const emailsSent = async (): Promise<number> => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select coalesce(sum(value), 0)::int as n from platform.usage_daily
          where tenant_id = $1 and metric = 'emails_sent'`,
        [ws.tenantId],
      ),
    );
    return Number(rows[0]?.n);
  };

  it('is the registered handler of staff_access.started', () => {
    expect(outboxHandlers['staff_access.started']).toBe(staffAccessStarted);
  });

  it('the admins are the members whose roles hold manageMembers', async () => {
    expect(await tenantAdmins(ws.tenantId)).toEqual([
      { userId: ws.members.admin.userId, email: ws.members.admin.email, name: expect.any(String) },
    ]);
    // A second holder (the "mover" is a viewer) joins; sales, viewer and limited never do.
    await setUserRoles(ws.db, actor, ws.mover.userId, [ROLE_IDS.viewer, ROLE_IDS.admin]);
    expect(names(await tenantAdmins(ws.tenantId))).toEqual(
      [ws.members.admin.userId, ws.mover.userId].sort(),
    );
    await setUserRoles(ws.db, actor, ws.mover.userId, [ROLE_IDS.viewer]);
  });

  it('mails the admins through the cron route, with name, user and time and nothing else', async () => {
    vi.stubEnv('CRON_SECRET', SECRET);
    const user = ws.members.sales;
    const before = (await readFakeInbox(ws.members.admin.email)).length;
    const beforeSales = (await readFakeInbox(user.email)).length;
    const beforeViewer = (await readFakeInbox(ws.members.viewer.email)).length;
    const started = Date.now();
    await signInAsUser(user.userId, 'Dana Support');
    const sentBefore = await emailsSent();

    // The every-minute route, for this tenant only, with the registered handlers.
    const real = outboxJob();
    const job: CronJob = {
      name: 'outbox-mine',
      run: (tenantId, budget) =>
        tenantId === ws.tenantId ? real.run(tenantId, budget) : Promise.resolve(),
    };
    // The drain of the job queue is off, as in every cron test but cron-drain-default.test.ts: it
    // would run the due jobs of every test file before (up to DRAIN_BUDGET_MS, 12 s) and is not
    // what this test is about.
    const route = testApp({ routes: [cronRoute({ drain: false, jobs: [job] })] });
    const res = await route.fetch(
      new Request(`https://app.${process.env.APP_DOMAIN ?? 'erp.test'}/api/internal/cron`, {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET },
      }),
    );
    expect(res.status).toBe(200);

    const inbox = await readFakeInbox(ws.members.admin.email);
    expect(inbox).toHaveLength(before + 1);
    const mail = inbox[inbox.length - 1];
    if (!mail) throw new Error('no mail');
    const everything = `${mail.subject}\n${mail.html}\n${mail.text}`;
    expect(everything).toContain('Dana Support');
    expect(everything).toContain(user.email);
    expect(mail.text).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
    expect(everything).not.toContain(STAFF_EMAIL);
    expect(everything).not.toContain(REASON);
    // The time named is the start of the sign-in (to the minute).
    const day = new Date(started).toISOString().slice(0, 10);
    expect(mail.text).toContain(day);
    // Nobody else is told.
    expect(await readFakeInbox(user.email)).toHaveLength(beforeSales);
    expect(await readFakeInbox(ws.members.viewer.email)).toHaveLength(beforeViewer);
    // The one message is counted for this tenant.
    expect(await emailsSent()).toBe(sentBefore + 1);
  });

  it('a failing send is retried by the outbox', async () => {
    const user = ws.members.viewer;
    const admin = ws.members.admin.email;
    const handoffId = await signInAsUser(user.userId, 'Kim Retry');
    const before = (await readFakeInbox(admin)).length;

    // The inbox "directory" is a file: the fake adapter cannot write, so the send fails.
    const blocker = join(await mkdtemp(join(tmpdir(), 'staff-access-')), 'file');
    await writeFile(blocker, 'x');
    vi.stubEnv('FAKE_INBOX_DIR', blocker);
    const failed = await drain();
    expect(failed.failed).toBeGreaterThanOrEqual(1);
    expect(await outboxOf(handoffId)).toMatchObject({ attempts: 1, processed: false });

    vi.unstubAllEnvs();
    await retryNow();
    const ok = await drain();
    expect(ok.failed).toBe(0);
    expect(await outboxOf(handoffId)).toMatchObject({ attempts: 1, processed: true });
    const inbox = await readFakeInbox(admin);
    expect(inbox).toHaveLength(before + 1);
    expect(inbox[inbox.length - 1]?.text).toContain('Kim Retry');
  });

  it('an event that is sent again, because its end was not stored, mails nobody twice', async () => {
    const before = (await readFakeInbox(ws.members.admin.email)).length;
    const handoffId = await signInAsUser(ws.members.sales.userId, 'Mo Again');
    await drain();
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.outbox set processed_at = null, available_at = now()
          where topic = 'staff_access.started'
            and payload->>'id' in (select id::text from tenant.staff_access
                                    where handoff_id = $1::uuid)`,
        [handoffId],
      );
      await c.query('commit');
    });
    expect((await drain()).failed).toBe(0);
    expect(await outboxOf(handoffId)).toMatchObject({ processed: true });
    expect(await readFakeInbox(ws.members.admin.email)).toHaveLength(before + 1);
  });

  it('without a manageMembers holder the person responsible for payment is told, nobody else', async () => {
    const admin = ws.members.admin;
    const payer = ws.members.limited;
    await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.viewer]);
    await setBillingUser(payer.userId);
    try {
      expect(names(await tenantAdmins(ws.tenantId))).toEqual([payer.userId]);

      const before = {
        payer: (await readFakeInbox(payer.email)).length,
        admin: (await readFakeInbox(admin.email)).length,
        sales: (await readFakeInbox(ws.members.sales.email)).length,
      };
      await signInAsUser(ws.members.sales.userId, 'Lee Payment');
      await drain();
      const mails = await readFakeInbox(payer.email);
      expect(mails).toHaveLength(before.payer + 1);
      expect(mails[mails.length - 1]?.text).toContain('Lee Payment');
      expect(await readFakeInbox(admin.email)).toHaveLength(before.admin);
      expect(await readFakeInbox(ws.members.sales.email)).toHaveLength(before.sales);
    } finally {
      await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.admin]);
      await setBillingUser(admin.userId);
    }
  });

  it('a tenant with neither a holder nor a payment person has nobody to tell', async () => {
    const admin = ws.members.admin;
    await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.viewer]);
    await setBillingUser(newId());
    try {
      expect(await tenantAdmins(ws.tenantId)).toEqual([]);
    } finally {
      await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.admin]);
      await setBillingUser(admin.userId);
    }
  });

  it('the handler refuses an event without a row id, so the outbox keeps it', async () => {
    await expect(
      staffAccessStarted({
        id: newId(),
        tenantId: ws.tenantId,
        topic: 'staff_access.started',
        payload: {},
        attempts: 0,
      }),
    ).rejects.toThrow(/row id/);
    await expect(
      staffAccessStarted({
        id: newId(),
        tenantId: ws.tenantId,
        topic: 'staff_access.started',
        payload: { id: newId() },
        attempts: 0,
      }),
    ).rejects.toThrow(/not found/);
  });
});
