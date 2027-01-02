// Helpers of the billing sweep tests (`advance-notices.test.ts`, `advance-notices.slow.test.ts`,
// `ended-debt.test.ts`, `ended-sweep.test.ts`, `ended-paid-late.test.ts`).
// `billing_advance` and `billing_notices_claim(_region)` act on tenants of the whole shared test
// database while other files run, so the sweep is given a narrowed platform (docs/HOWTO.md "Write a test
// that runs beside the whole suite"):
//   * `billing_advance` runs while a migrator transaction holds every other tenant's billing and
//     tenant row (`for no key update ... skip locked`, which foreign-key checks do not wait for):
//     the function skips rows another transaction holds, so it moves only the file's tenants and
//     never closes or restores a tenant of another file. A hold that had to skip a row is tried
//     again (`holdOthers`). The rows are let go right after;
//   * `billing_notices_claim` and `billing_notices_claim_region` answer only the file's tenants'
//     claims (a claim of another tenant is made in the database, as it would be by any sweep, but
//     neither mailed nor asserted).
//   * `billing_ends_to_check` answers only the file's tenants' late ends (another tenant's is noted as
//     asked in the database, as by any sweep, but Stripe is not asked about it).
//   * `billing_end_wishes_take` answers only the file's tenants' wished ends, in the same way.
//   * `tenant_prices_due` answers nothing and asks nothing: the prices staff gave are swept by
//     `grant-support.ts`, which then needs no lock against the sweeps of the other files.
// What stays shared is the sweep itself: a claim takes the notice from its own file as well, and a run
// moves the cursor of every file. So a file that sweeps holds `holdSweep` while it does.
// The sweep's clock only spaces the runs (the cursor `billing.advance`); it starts after the
// cursor's value, so a run of the file shortly after another is not taken for a repeat.
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import {
  type BillingNotice,
  type EndToCheck,
  type EndWish,
  getTenantDb,
  type PlatformApi,
  platformApi,
} from '@erp/db';
import { holdLock, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { BILLING_ADVANCE_CURSOR, BILLING_ADVANCE_EVERY_MS } from '../../src/billing/advance-job.ts';
import type { Budget } from '../../src/cron.ts';
import { seedTenant } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

const DAY = 86_400_000;
const crm = readTemplate(join(templatesDir, 'crm')) as {
  id: string;
  doc: { objects: ConfigObject[] };
};
const roleId = (key: string): string => {
  const found = crm.doc.objects.find((o) => o.kind === 'role' && o.key === key);
  if (!found) throw new Error(`crm has no role ${key}`);
  return found.id;
};
const seedActor = { userId: null, staffId: null, requestId: 'billing-advance-test-seed' };

/** A budget that never runs out. */
export const FULL_BUDGET: Budget = { remainingMs: () => 20_000, expired: () => false };

export const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** The key of the lock of the sweep (`holdLock`). */
const SWEEP_LOCK_KEY = '6440000001';

/**
 * Waits until no other file sweeps; answers the release (`holdLock`: how to call both). Taken as
 * late and let go as early as the file can: the others wait in their hook meanwhile.
 */
export const holdSweep = (): Promise<() => Promise<void>> => holdLock(SWEEP_LOCK_KEY);

/** How long the hold looks for a moment in which no other file writes one of its tenants. */
const HOLD_WAIT_MS = 15_000;

/**
 * Begins a transaction on `c` that holds the billing and tenant row of every tenant but `own`. A
 * row another transaction is writing is skipped, and would be free for the sweep as soon as that
 * one commits; so a hold that is not whole is let go and tried again (never waited for while
 * holding: two holds would block each other).
 */
async function holdOthers(
  c: { query(text: string, params?: unknown[]): Promise<Record<string, unknown>[]> },
  own: readonly string[],
): Promise<void> {
  const until = Date.now() + HOLD_WAIT_MS;
  for (;;) {
    await c.query('begin');
    const rows = await c.query(
      `select 1 from platform.tenant_billing b join platform.tenants t on t.id = b.tenant_id
        where b.tenant_id <> all($1::uuid[])
          for no key update of b, t skip locked`,
      [own],
    );
    const [all] = await c.query(
      `select count(*)::int as n from platform.tenant_billing b
         join platform.tenants t on t.id = b.tenant_id where b.tenant_id <> all($1::uuid[])`,
      [own],
    );
    if (rows.length >= Number(all?.n)) return;
    await c.query('rollback');
    if (Date.now() > until) {
      throw new Error('advance-support: another file kept a tenant row locked; nothing was swept');
    }
    await new Promise((done) => setTimeout(done, 10 + Math.random() * 40));
  }
}

/**
 * The sweep's platform, narrowed to `own` (see the top of this file). `held` runs between the hold
 * and the sweep (a test of the hold itself).
 */
export function narrowedPlatform(
  own: readonly string[],
  held: () => Promise<void> = async () => {},
): PlatformApi {
  const real = platformApi();
  const mine = (tenantId: string) => own.includes(tenantId);
  /** Claims until a batch holds a notice of `own`, or none is left; only those of `own`. */
  const claimMine = async (claim: () => Promise<BillingNotice[]>): Promise<BillingNotice[]> => {
    for (;;) {
      const claimed = await claim();
      const ofMine = claimed.filter((n) => mine(n.tenantId));
      if (ofMine.length > 0 || claimed.length === 0) return ofMine;
    }
  };
  /** The next late ends of `own`; what was handed out before comes last, so a repeat ends the search. */
  const lateOfMine = async (region: string, limit: number): Promise<EndToCheck[]> => {
    const seen = new Set<string>();
    for (;;) {
      const late = await real.billing_ends_to_check(region, limit);
      const ofMine = late.filter((e) => mine(e.tenantId));
      if (ofMine.length > 0 || late.every((e) => seen.has(e.subscriptionId))) return ofMine;
      for (const e of late) seen.add(e.subscriptionId);
    }
  };
  /** The next wished ends of `own`; each one handed out is not due again for some time. */
  const wishesOfMine = async (region: string, limit: number): Promise<EndWish[]> => {
    for (;;) {
      const due = await real.billing_end_wishes_take(region, limit);
      const ofMine = due.filter((e) => mine(e.tenantId));
      if (ofMine.length > 0 || due.length === 0) return ofMine;
    }
  };
  return {
    ...real,
    tenant_prices_due: async () => [],
    billing_ends_to_check: lateOfMine,
    billing_end_wishes_take: wishesOfMine,
    billing_advance: (limit) =>
      withConn('migrator', 'platform', async (c) => {
        await holdOthers(c, own);
        try {
          await held();
          return (await real.billing_advance(limit)).filter((m) => mine(m.tenantId));
        } finally {
          await c.query('rollback');
        }
      }),
    billing_notices_claim: (limit) => claimMine(() => real.billing_notices_claim(limit)),
    billing_notices_claim_region: (region, limit) =>
      claimMine(() => real.billing_notices_claim_region(region, limit)),
  };
}

/** The sweep's clock: each `next()` is a run's start, eleven minutes after the one before. */
export async function sweepClock(): Promise<{ next(): Date; at(offsetMs: number): Date }> {
  const cursor = Date.parse((await platformApi().job_cursor_get(BILLING_ADVANCE_CURSOR)) ?? '');
  let t = Math.max(Date.now(), Number.isFinite(cursor) ? cursor : 0) + BILLING_ADVANCE_EVERY_MS;
  return {
    next() {
      t += BILLING_ADVANCE_EVERY_MS + 60_000;
      return new Date(t);
    },
    at: (offsetMs) => new Date(t + offsetMs),
  };
}

/** A billing policy of the run with the numbers the tests count on, set on `tenantIds`. */
export async function usePolicy(tenantIds: readonly string[]): Promise<string> {
  const key = `bs09-${Math.random().toString(36).slice(2, 10)}`;
  await platformSql(
    `insert into platform.billing_policy
       (key, name, grace_days, shut_days, trial_readonly_days, reminder_days, trial_reminder_days)
     values ($1, 'T06BS09', 14, 30, 30, '{0,3,7,12}', '{7,1}')`,
    [key],
  );
  for (const tenantId of tenantIds) {
    await platformSql(
      `insert into platform.tenant_overrides (tenant_id, billing_policy) values ($1::uuid, $2)
       on conflict (tenant_id) do update set billing_policy = excluded.billing_policy`,
      [tenantId, key],
    );
  }
  return key;
}

/** Sets the billing row of `tenantId`: the overdue payment's start and the trial's end. */
export async function setBilling(
  tenantId: string,
  b: { pastDueSince?: Date | null; trialEndsAt?: Date | null; billingUserId?: string | null },
): Promise<void> {
  await platformSql(
    `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at, billing_user_id)
     values ($1::uuid, $2, $3, $4::uuid)
     on conflict (tenant_id) do update
       set past_due_since = excluded.past_due_since, trial_ends_at = excluded.trial_ends_at,
           billing_user_id = coalesce(excluded.billing_user_id, platform.tenant_billing.billing_user_id),
           updated_at = now()`,
    [tenantId, b.pastDueSince ?? null, b.trialEndsAt ?? null, b.billingUserId ?? null],
  );
}

/** `days` days (and a minute) back from now; a negative number is ahead. */
export const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY - 60_000);

/** The UTC day of a time, as the notice keys hold it. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

export interface BillingTenant {
  tenantId: string;
  host: string;
  name: string;
  /** Addresses: the first user is the owner. */
  emails: string[];
  userIds: string[];
}

/**
 * A tenant with only members and no configuration: nobody holds `manageMembers`, so its owner
 * gets the mail only as the person responsible for payment (set here).
 */
export async function billingUserTenant(prefix: string): Promise<BillingTenant> {
  const emails = [`${unique(`${prefix}own`)}@example.test`];
  const subdomain = unique(prefix);
  const seeded = await seedTenant({ subdomain, plan: 'standard', users: emails });
  const userIds = emails.map((e) => seeded.users[e] as string);
  await setBilling(seeded.tenantId, { billingUserId: userIds[0] ?? null });
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    name: `Tenant ${subdomain}`,
    emails,
    userIds,
  };
}

/**
 * A tenant on the CRM template without a person responsible for payment: the first `admins`
 * users hold the role `admin` (with `manageMembers`), the last one the role `viewer`.
 */
export async function adminTenant(prefix: string, admins = 1): Promise<BillingTenant> {
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, seedActor, join(templatesDir, 'crm')),
  );
  const emails = Array.from(
    { length: admins + 1 },
    (_, i) => `${unique(`${prefix}${i < admins ? 'adm' : 'view'}`)}@example.test`,
  );
  const subdomain = unique(prefix);
  const tenant = await seedTenant({ subdomain, plan: 'standard', users: emails });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId: crm.id, version: seeded.version }],
    doc: { schemaVersion: 1, objects: [] },
  });
  const userIds = emails.map((e) => tenant.users[e] as string);
  for (const [i, userId] of userIds.entries()) {
    await setUserRoles(db, seedActor, userId, [roleId(i < admins ? 'admin' : 'viewer')]);
  }
  return {
    tenantId: tenant.tenantId,
    host: tenant.host,
    name: `Tenant ${subdomain}`,
    emails,
    userIds,
  };
}

/** The notices of `tenantId`, by key. */
export const noticesOf = (tenantId: string) =>
  platformSql(
    `select key, kind, attempts, sent_at is not null as sent from platform.billing_notices
      where tenant_id = $1::uuid order by key`,
    [tenantId],
  ) as Promise<{ key: string; kind: string; attempts: number; sent: boolean }[]>;

/** The stored billing state and the status of `tenantId`. */
export async function storedOf(tenantId: string): Promise<{ state: string; status: string }> {
  const [row] = await platformSql(
    `select b.state, t.status from platform.tenant_billing b
       join platform.tenants t on t.id = b.tenant_id where b.tenant_id = $1::uuid`,
    [tenantId],
  );
  return row as { state: string; status: string };
}
