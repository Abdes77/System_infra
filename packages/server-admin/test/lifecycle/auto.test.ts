// T11FS06: the automatic deletion of closed tenants and its notice (docs/design/part-11.md 2.12;
// owner B4). The hourly part runs on this file's tenants only (the tick's `tenantIds` seam) on an
// injected time. The tenants are closed relative to a base time T0 more than a year ahead, so a
// part run on the real time by another file never finds them due; the database's time is the same
// injected one (`databaseNow`), and every tenant has the key `lifecycle.auto_delete` (without it:
// auto-switch.test.ts). The notice goes to the fake
// inbox, read with `readFakeInboxSince`; a failing `send` is the part's seam.
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { readFakeInboxSince, type sendEmail } from '@erp/server/adapters';
import { findOrCreateUser } from '@erp/server/auth';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { autoDeletions, createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner, NOTICE_WAIT_MS } from '../../src/lifecycle/delete.ts';
import { LIFECYCLE_HOURLY } from '../../src/lifecycle/index.ts';
import { cancelOperation } from '../../src/lifecycle/operations.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import { setAutoDelete, stubStores, useFakeInbox } from './delete-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

useFakeInbox();

const DAY = 86_400_000;
const HOUR = 3_600_000;
const tenants: string[] = [];

// T0: 10:00 UTC of a day more than a year from now.
const T0 = new Date(Math.floor((Date.now() + 400 * DAY) / DAY) * DAY + 10 * HOUR);
const at = (ms: number): Date => new Date(T0.getTime() + ms);
const day = (t: Date): string => t.toISOString().slice(0, 10);

afterAll(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]),
  );
});

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));

/**
 * A tenant of this file: `closed` at `closedAt` (null: closed without a time) unless `active`,
 * with a billing user whose address is returned, unless `billing` is false.
 */
async function tenant(
  closedAt: Date | null,
  opts: { status?: 'closed' | 'active'; billing?: boolean } = {},
): Promise<{ id: string; subdomain: string; email: string | null }> {
  const made = await createTestTenant({ status: opts.status ?? 'closed' });
  tenants.push(made.tenantId);
  await sql('update platform.tenants set closed_at = $2::timestamptz where id = $1::uuid', [
    made.tenantId,
    closedAt?.toISOString() ?? null,
  ]);
  await setAutoDelete(made.tenantId);
  let email: string | null = null;
  if (opts.billing !== false) {
    email = `t11fs06-${newId().slice(-12)}@example.test`;
    const userId = await findOrCreateUser(email);
    await sql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)`,
      [made.tenantId, userId],
    );
  }
  return { id: made.tenantId, subdomain: made.subdomain, email };
}

/** Closes again (planted: there is no reopen procedure) or reopens a tenant. */
async function setStatus(id: string, status: 'closed' | 'active', closedAt: Date | null) {
  await sql(
    'update platform.tenants set status = $2, closed_at = $3::timestamptz where id = $1::uuid',
    [id, status, closedAt?.toISOString() ?? null],
  );
}

type Op = {
  id: string;
  state: string;
  error_code: string | null;
  requested_by: string | null;
  reason: string | null;
  not_before: string;
  notice_sent_at: string | null;
  created_at: string;
  progress: Record<string, unknown>;
};

/** The tenant's deletions, oldest first. */
const ops = (tenantId: string) =>
  sql<Op>(
    `select id::text as id, state, error_code, requested_by::text as requested_by, reason,
            to_char(not_before at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as not_before,
            to_char(notice_sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as notice_sent_at,
            to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
            progress
       from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'
      order by created_at, id`,
    [tenantId],
  );

/** One run of the hourly part at `now` on the given tenants. */
const run = (now: Date, ids: string[], send?: typeof sendEmail) =>
  (send ? createAutoDeletions({ send }) : autoDeletions)({
    now,
    left: () => 60_000,
    databaseNow: async () => now,
    cursorPrefix: 't11fs06',
    tenantIds: ids,
  });

describe('the hourly part autoDeletions', () => {
  it('is a part of LIFECYCLE_HOURLY', () => {
    expect(LIFECYCLE_HOURLY.autoDeletions).toBe(autoDeletions);
  });

  it('creates the deletion exactly 7 days before the day and not at 8, then sends one notice naming the day', async () => {
    const closedAt = at(-80 * DAY);
    const t = await tenant(closedAt);
    const deleteAt = new Date(closedAt.getTime() + 90 * DAY);
    const since = Date.now();
    await run(new Date(deleteAt.getTime() - 8 * DAY), [t.id]);
    await run(new Date(deleteAt.getTime() - 7 * DAY - 1), [t.id]);
    expect(await ops(t.id)).toEqual([]);

    const sevenBefore = new Date(deleteAt.getTime() - 7 * DAY);
    const report = await run(sevenBefore, [t.id]);
    expect(report.detail).toMatchObject({ created: 1, noticesSent: 1 });
    const [op] = await ops(t.id);
    expect(op).toMatchObject({
      state: 'queued',
      requested_by: null,
      reason: 'automatic',
      not_before: deleteAt.toISOString(),
      notice_sent_at: sevenBefore.toISOString(),
      created_at: sevenBefore.toISOString(),
    });

    // A second hourly run sends nothing more.
    const again = await run(new Date(sevenBefore.getTime() + HOUR), [t.id]);
    expect(again.detail).toMatchObject({ created: 0, noticesSent: 0 });
    expect(await ops(t.id)).toHaveLength(1);
    const mail = await readFakeInboxSince(t.email as string, since);
    expect(mail).toHaveLength(1);
    const [message] = mail;
    expect(message?.tenantId).toBeNull();
    expect(message?.subject).toContain(day(deleteAt));
    expect(message?.text).toContain(day(deleteAt));
    expect(message?.text).toContain(t.subdomain);
    expect(message?.text).toContain('7 years');
  });

  it('makes no deletion and tells nobody for a tenant another region serves, and does once the EU serves it', async () => {
    const t = await tenant(at(-100 * DAY));
    const since = Date.now();
    const place = (region: string) =>
      sql('update platform.tenants set region = $2 where id = $1::uuid', [t.id, region]);
    // `ca` has no deployment of its own: the one of `na` serves it (finding TS7B-F4).
    for (const region of ['na', 'ca']) {
      await place(region);
      expect((await run(T0, [t.id])).detail).toMatchObject({ created: 0, noticesSent: 0 });
    }
    expect(await ops(t.id)).toEqual([]);
    expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);
    await place('eu');
    expect((await run(T0, [t.id])).detail).toMatchObject({ created: 1, noticesSent: 1 });
  });

  it('gives a tenant closed 85 days ago when the part first runs its day 7 days after the notice', async () => {
    const t = await tenant(at(-85 * DAY));
    const since = Date.now();
    await run(T0, [t.id]);
    const [op] = await ops(t.id);
    expect(op?.notice_sent_at).toBe(T0.toISOString());
    expect(op?.not_before).toBe(at(7 * DAY).toISOString());
    const [message] = await readFakeInboxSince(t.email as string, since);
    expect(message?.subject).toContain(day(at(7 * DAY)));
  });

  it('tries a failed send again at the next run and moves the day with it', async () => {
    const t = await tenant(at(-83 * DAY));
    const since = Date.now();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = vi.fn(async () => {
      throw new Error('provider down');
    }) as unknown as typeof sendEmail;
    const first = await run(T0, [t.id], failing);
    vi.mocked(console.error).mockRestore();
    expect(first.detail).toMatchObject({ created: 1, noticesSent: 0, noticesFailed: 1 });
    const [waiting] = await ops(t.id);
    expect(waiting?.notice_sent_at).toBeNull();
    expect(waiting?.not_before).toBe(at(7 * DAY).toISOString());
    expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);

    const later = at(DAY + HOUR);
    await run(later, [t.id]);
    const [sent] = await ops(t.id);
    expect(sent?.notice_sent_at).toBe(later.toISOString());
    expect(sent?.not_before).toBe(new Date(later.getTime() + 7 * DAY).toISOString());
    const mail = await readFakeInboxSince(t.email as string, since);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.subject).toContain(day(new Date(later.getTime() + 7 * DAY)));
  });

  it('counts a tenant reopened and closed again from its new closed_at', async () => {
    const t = await tenant(at(-83 * DAY));
    await run(T0, [t.id]);
    const [first] = await ops(t.id);
    expect(first?.state).toBe('queued');
    // Reopened and closed again between two runs.
    const again = at(2 * HOUR);
    await setStatus(t.id, 'active', null);
    await setStatus(t.id, 'closed', again);
    await run(at(3 * HOUR), [t.id]);
    expect((await ops(t.id)).map((o) => [o.state, o.error_code])).toEqual([
      ['cancelled', 'not_closed'],
    ]);
    await run(new Date(again.getTime() + 82 * DAY), [t.id]);
    expect(await ops(t.id)).toHaveLength(1);
    await run(new Date(again.getTime() + 83 * DAY), [t.id]);
    const [, second] = await ops(t.id);
    expect(second).toMatchObject({
      state: 'queued',
      not_before: new Date(again.getTime() + 90 * DAY).toISOString(),
    });
  });

  it("cancels a reopened tenant's waiting deletion", async () => {
    const t = await tenant(at(-83 * DAY));
    await run(T0, [t.id]);
    await setStatus(t.id, 'active', null);
    const report = await run(at(HOUR), [t.id]);
    expect(report.detail).toMatchObject({ cancelled: 1, created: 0 });
    expect((await ops(t.id)).map((o) => [o.state, o.error_code])).toEqual([
      ['cancelled', 'not_closed'],
    ]);
  });

  it("holds after a staff cancel until the tenant is closed again; an 'extended' cancel does not hold", async () => {
    const held = await tenant(at(-83 * DAY));
    const extended = await tenant(at(-83 * DAY));
    await run(T0, [held.id, extended.id]);
    const [h] = await ops(held.id);
    const [e] = await ops(extended.id);
    await cancelOperation(h?.id as string, 'staff_hold');
    await cancelOperation(e?.id as string, 'extended');
    await run(at(HOUR), [held.id, extended.id]);
    expect(await ops(held.id)).toHaveLength(1);
    const afterExtended = await ops(extended.id);
    expect(afterExtended.map((o) => o.state)).toEqual(['cancelled', 'queued']);

    // Closed again: the hold is over, the new closing counts.
    const again = at(2 * HOUR);
    await setStatus(held.id, 'active', null);
    await setStatus(held.id, 'closed', again);
    await run(new Date(again.getTime() + 83 * DAY), [held.id]);
    expect((await ops(held.id)).map((o) => o.state)).toEqual(['cancelled', 'queued']);
  });

  it('waits for a retention change in progress and makes no deletion on the days it replaced', async () => {
    // Review of T11FS06: the insert read the retention of its own snapshot, so a
    // `lifecycle.setRetention` that committed meanwhile was not seen by either side and the
    // deletion kept the old day. A transaction locks the tenant as setRetention does and
    // lengthens the retention while the part runs.
    const t = await tenant(at(-83 * DAY));
    let result: Awaited<ReturnType<typeof run>> | undefined;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('select 1 from platform.tenants where id = $1::uuid for update', [t.id]);
      await c.query(
        `insert into platform.tenant_retention (tenant_id, closed_keep_days, audit_keep_years, reason, updated_by)
         values ($1::uuid, 120, 7, 'review', $2::uuid)`,
        [t.id, newId()],
      );
      const running = run(T0, [t.id]).then((r) => {
        result = r;
      });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(result).toBeUndefined();
      await c.query('commit');
      await running;
    });
    expect(result?.detail).toMatchObject({ created: 0 });
    expect(await ops(t.id)).toEqual([]);
  });

  it('dates a closed tenant without closed_at from the run, and deletes it 90 days later', async () => {
    const t = await tenant(null);
    const report = await run(T0, [t.id]);
    expect(report.detail).toMatchObject({ closedAtSet: 1, created: 0 });
    const [row] = await sql<{ closed_at: string }>(
      `select to_char(closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as closed_at
         from platform.tenants where id = $1::uuid`,
      [t.id],
    );
    expect(row?.closed_at).toBe(T0.toISOString());
    await run(at(83 * DAY), [t.id]);
    expect((await ops(t.id)).map((o) => o.not_before)).toEqual([at(90 * DAY).toISOString()]);
  });

  it('never touches an active tenant', async () => {
    const t = await tenant(at(-100 * DAY), { status: 'active' });
    const report = await run(T0, [t.id]);
    expect(report.detail).toMatchObject({ closedAtSet: 0, created: 0, cancelled: 0 });
    expect(await ops(t.id)).toEqual([]);
    const [row] = await sql<{ status: string }>(
      'select status from platform.tenants where id = $1::uuid',
      [t.id],
    );
    expect(row?.status).toBe('active');
  });

  it('makes no deletion of a tenant another region serves and tells nobody; back in the EU it does (TS7B-F4)', async () => {
    const t = await tenant(at(-85 * DAY));
    const since = Date.now();
    // `ca` has no deployment of its own: the one of `na` serves it.
    for (const region of ['na', 'ca']) {
      await sql('update platform.tenants set region = $2 where id = $1::uuid', [t.id, region]);
      const report = await run(T0, [t.id]);
      expect(report.detail).toMatchObject({ created: 0, noticesSent: 0 });
      expect(await ops(t.id)).toEqual([]);
    }
    expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);
    await sql(`update platform.tenants set region = 'eu' where id = $1::uuid`, [t.id]);
    const report = await run(T0, [t.id]);
    expect(report.detail).toMatchObject({ created: 1, noticesSent: 1 });
  });

  /** What `fn` writes to the error log, line by line. */
  async function errorLines(fn: () => Promise<unknown>): Promise<string[]> {
    const said: string[] = [];
    const error = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      said.push(args.map(String).join(' '));
    });
    try {
      await fn();
    } finally {
      error.mockRestore();
    }
    return said;
  }
  const inRegion = (id: string, region: string) =>
    sql('update platform.tenants set region = $2 where id = $1::uuid', [id, region]);

  it('says each hour how many workspaces of another region stay past their day, without an id (TS7B-F4)', async () => {
    const [first, second] = await Promise.all([tenant(at(-100 * DAY)), tenant(at(-90 * DAY))]);
    const both = [first.id, second.id];
    await inRegion(first.id, 'na');
    await inRegion(second.id, 'ca');
    // A moment before the day of the second one, then on it.
    expect(await errorLines(() => run(at(-1), both))).toEqual([
      'lifecycle: auto_deletion.other_region 1',
    ]);
    expect(await errorLines(() => run(T0, both))).toEqual([
      'lifecycle: auto_deletion.other_region 2',
    ]);
    expect([await ops(first.id), await ops(second.id)]).toEqual([[], []]);
    // One the EU serves is made a deletion instead.
    await inRegion(first.id, 'eu');
    expect(await errorLines(() => run(T0, both))).toEqual([
      'lifecycle: auto_deletion.other_region 1',
    ]);
    expect(await ops(first.id)).toHaveLength(1);
  });

  it('is silent about one of another region that staff hold or whose key is off, and speaks without an ops store too', async () => {
    const [held, keyless] = await Promise.all([tenant(at(-100 * DAY)), tenant(at(-100 * DAY))]);
    await run(T0, [held.id]);
    const [op] = await ops(held.id);
    await cancelOperation(op?.id as string, 'staff_hold');
    await setAutoDelete(keyless.id, false);
    await inRegion(held.id, 'na');
    await inRegion(keyless.id, 'na');
    const withoutStore = () =>
      createAutoDeletions({ store: () => null })({
        now: T0,
        left: () => 60_000,
        databaseNow: async () => T0,
        cursorPrefix: 't11fs06',
        tenantIds: [held.id, keyless.id],
      });
    expect(await errorLines(withoutStore)).toEqual([]);
    await setAutoDelete(keyless.id);
    expect(await errorLines(withoutStore)).toEqual(['lifecycle: auto_deletion.other_region 1']);
  });

  it('makes no deletion and sends no notice without an ops store, and says so; with one it goes on', async () => {
    const t = await tenant(at(-85 * DAY));
    const undated = await tenant(null);
    const since = Date.now();
    const context = {
      now: T0,
      left: () => 60_000,
      databaseNow: async () => T0,
      cursorPrefix: 't11fs06',
    };
    const report = await createAutoDeletions({ store: () => null })({
      ...context,
      tenantIds: [t.id, undated.id],
    });
    // The time a closed tenant counts from is still set: it needs no store.
    expect(report).toEqual({
      ran: true,
      units: 0,
      detail: { closedAtSet: 1, cancelled: 0, skipped: 'no_store' },
    });
    expect(await ops(t.id)).toEqual([]);
    expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);

    // The product's own store: none in production without OPS_S3_BUCKET.
    vi.stubEnv('OPS_S3_BUCKET', '');
    vi.stubEnv('APP_ENV', 'production');
    try {
      const hosted = await autoDeletions({ ...context, tenantIds: [t.id] });
      expect(hosted.detail).toEqual({ closedAtSet: 0, cancelled: 0, skipped: 'no_store' });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await ops(t.id)).toEqual([]);
    expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);

    const withStore = await run(T0, [t.id]);
    expect(withStore.detail).toMatchObject({ created: 1, noticesSent: 1 });
    expect(await ops(t.id)).toHaveLength(1);
    expect(await readFakeInboxSince(t.email as string, since)).toHaveLength(1);
  });

  it('makes no deletion of a tenant without a billing user, and counts it each time it looks', async () => {
    const t = await tenant(at(-83 * DAY), { billing: false });
    for (const now of [T0, at(HOUR), at(60 * DAY)]) {
      const report = await run(now, [t.id]);
      expect(report.detail).toMatchObject({ created: 0, noticesSent: 0, noBillingUser: 1 });
    }
    expect(await ops(t.id)).toEqual([]);
  });
});

describe('the check phase of an automatic deletion', () => {
  const inline = (opId: string, tenantId: string, now: Date) =>
    runOperationInline(opId, 5_000, {
      now,
      // A still clock: the check reads its time as exactly `now`.
      clock: () => 0,
      seams: {
        tenantIds: [tenantId],
        databaseNow: async () => now,
        runners: { delete: createDeleteRunner({ cancelSubscriptions: false }) },
      },
    });

  it('waits for its notice, and for 7 days after it', async () => {
    const t = await tenant(at(-83 * DAY));
    const failing = vi.fn(async () => {
      throw new Error('provider down');
    }) as unknown as typeof sendEmail;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await run(T0, [t.id], failing);
    vi.mocked(console.error).mockRestore();
    const [op] = await ops(t.id);
    const due = at(7 * DAY);
    expect(await inline(op?.id as string, t.id, due)).toBe('queued');
    const [waiting] = await ops(t.id);
    expect(waiting?.not_before).toBe(new Date(due.getTime() + NOTICE_WAIT_MS).toISOString());

    // A notice sent a day ago (planted): the check waits until 7 days after it.
    const sent = new Date(due.getTime() - DAY);
    await sql(
      `update platform.tenant_operations set notice_sent_at = $2::timestamptz,
              not_before = $3::timestamptz where id = $1::uuid`,
      [op?.id, sent.toISOString(), due.toISOString()],
    );
    expect(await inline(op?.id as string, t.id, due)).toBe('queued');
    const [later] = await ops(t.id);
    expect(later?.not_before).toBe(new Date(sent.getTime() + 7 * DAY).toISOString());
  });

  it('ends cancelled when the tenant was closed again after the operation was made', async () => {
    const t = await tenant(at(-83 * DAY));
    await run(T0, [t.id]);
    const [op] = await ops(t.id);
    await setStatus(t.id, 'active', null);
    await setStatus(t.id, 'closed', at(HOUR));
    expect(await inline(op?.id as string, t.id, at(7 * DAY))).toBe('cancelled');
    const [ended] = await ops(t.id);
    expect(ended?.error_code).toBe('not_closed');
    const [still] = await sql('select 1 as one from platform.tenants where id = $1::uuid', [t.id]);
    expect(still).toBeDefined();
  });

  /** Whether the tenant still has its platform row. */
  const exists = async (id: string): Promise<boolean> =>
    (await sql('select 1 as one from platform.tenants where id = $1::uuid', [id])).length === 1;

  /** One slice at `now` with the whole deletion's budget, stores in folders of the test. */
  const slice = (opId: string, tenantId: string, now: Date) =>
    runOperationInline(opId, 60_000, {
      now,
      clock: () => 0,
      seams: {
        tenantIds: [tenantId],
        databaseNow: async () => now,
        runners: {
          delete: createDeleteRunner({ cancelSubscriptions: false, onlyTables: ['file_objects'] }),
        },
      },
    });

  it('goes on by itself once a store exists: one notice, then deleted on its day and not before', async () => {
    stubStores();
    try {
      // Its notice day (83 days after the closing) and its day (90) both pass without a store.
      const t = await tenant(at(-83 * DAY));
      const since = Date.now();
      const noStore = createAutoDeletions({ store: () => null });
      for (const d of [0, 1, 7, 8]) {
        const report = await noStore({
          now: at(d * DAY),
          left: () => 60_000,
          databaseNow: async () => at(d * DAY),
          cursorPrefix: 't11fs06',
          tenantIds: [t.id],
        });
        expect(report).toMatchObject({ units: 0, detail: { skipped: 'no_store' } });
      }
      expect(await ops(t.id)).toEqual([]);
      expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);

      const back = at(9 * DAY);
      await run(back, [t.id]);
      await run(at(9 * DAY + HOUR), [t.id]);
      const dueAt = new Date(back.getTime() + 7 * DAY);
      const made = await ops(t.id);
      expect(made).toHaveLength(1);
      expect(made[0]).toMatchObject({
        state: 'queued',
        notice_sent_at: back.toISOString(),
        not_before: dueAt.toISOString(),
      });
      const mail = await readFakeInboxSince(t.email as string, since);
      expect(mail).toHaveLength(1);
      expect(mail[0]?.subject).toContain(day(dueAt));

      const id = made[0]?.id as string;
      expect(await slice(id, t.id, new Date(dueAt.getTime() - 1))).toBe('queued');
      expect(await exists(t.id)).toBe(true);
      expect(await slice(id, t.id, dueAt)).toBe('done');
      expect(await exists(t.id)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  }, 30_000);

  it('deletes no tenant without its notice when the store went away before the notice was sent', async () => {
    stubStores();
    try {
      const t = await tenant(at(-83 * DAY));
      const since = Date.now();
      const failing = vi.fn(async () => {
        throw new Error('provider down');
      }) as unknown as typeof sendEmail;
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await run(T0, [t.id], failing);
      vi.mocked(console.error).mockRestore();
      const [op] = await ops(t.id);
      const id = op?.id as string;

      // Its day without a store: it waits for the notice, which the hourly part does not send.
      const due = at(7 * DAY);
      vi.stubEnv('NODE_ENV', 'production');
      const hosted = await autoDeletions({
        now: due,
        left: () => 60_000,
        databaseNow: async () => due,
        cursorPrefix: 't11fs06',
        tenantIds: [t.id],
      });
      expect(hosted.detail).toMatchObject({ skipped: 'no_store' });
      expect(await slice(id, t.id, due)).toBe('queued');
      vi.stubEnv('NODE_ENV', 'test');
      // With the store back and still no notice it waits too.
      const back = new Date(due.getTime() + NOTICE_WAIT_MS);
      expect(await slice(id, t.id, back)).toBe('queued');
      expect(await exists(t.id)).toBe(true);
      expect(await readFakeInboxSince(t.email as string, since)).toEqual([]);

      await run(back, [t.id]);
      const dueAt = new Date(back.getTime() + 7 * DAY);
      expect(await ops(t.id)).toMatchObject([
        { id, state: 'queued', not_before: dueAt.toISOString() },
      ]);
      const mail = await readFakeInboxSince(t.email as string, since);
      expect(mail.map((m) => m.subject?.includes(day(dueAt)))).toEqual([true]);
      expect(await slice(id, t.id, new Date(dueAt.getTime() - 1))).toBe('queued');
      expect(await exists(t.id)).toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('ends no_store on its day when the store went away after the notice, then is announced anew', async () => {
    stubStores();
    try {
      const t = await tenant(at(-83 * DAY));
      const since = Date.now();
      await run(T0, [t.id]);
      const [op] = await ops(t.id);
      const due = at(7 * DAY);
      vi.stubEnv('NODE_ENV', 'production');
      expect(await slice(op?.id as string, t.id, due)).toBe('failed');
      vi.stubEnv('NODE_ENV', 'test');
      expect((await ops(t.id))[0]).toMatchObject({ state: 'failed', error_code: 'no_store' });
      expect(await exists(t.id)).toBe(true);

      // A day after the failure, with a store: a new deletion with a notice and a day of its own.
      const back = new Date(due.getTime() + DAY + HOUR);
      await run(back, [t.id]);
      const dueAt = new Date(back.getTime() + 7 * DAY);
      expect((await ops(t.id))[1]).toMatchObject({
        state: 'queued',
        notice_sent_at: back.toISOString(),
        not_before: dueAt.toISOString(),
      });
      const mail = await readFakeInboxSince(t.email as string, since);
      expect(mail).toHaveLength(2);
      expect(mail.filter((m) => m.subject?.includes(day(dueAt)))).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
