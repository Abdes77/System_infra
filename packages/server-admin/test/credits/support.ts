// Helpers of the service credit tests (T11CS03): a Stripe stand-in per file (port 0) with the
// product's client, tenants with a Stripe customer, planted invoices, a fixed uptime source, and
// `creditsLock`, a test-only lock around every test that computes, applies or changes the
// schedule (other files do so on the shared database). Each file has months of its own: compute
// 2021, apply 2020, run 2017, races 2019; a test clears its months before it starts.
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { monthDate, monthEnd, monthStart } from '../../src/credits/calendar.ts';
import { readSchedule, writeSchedule } from '../../src/credits/schedule.ts';
import type { CreditBand } from '../../src/credits/types.ts';
import type { UptimeSource } from '../../src/credits/uptime.ts';

export type { StripeMock };

/** The bands of migration 1105. */
export const DEFAULT_BANDS: CreditBand[] = [
  { belowPct: 99.9, creditPct: 10 },
  { belowPct: 99, creditPct: 25 },
  { belowPct: 95, creditPct: 50 },
];

/** A staff id for `applied_by` and the audit rows. */
export const STAFF = '0190f300-0000-7000-8000-00000000c003';

/** Long enough to wait for another file's locked test. */
export const SLOW = 120_000;

/** A fresh stand-in and a client of the product pointed at it. */
export async function standIn(): Promise<{ mock: StripeMock; stripe: StripeClient }> {
  const mock = await startStripeMock({ port: 0 });
  return { mock, stripe: createStripeClient({ mockUrl: mock.url }) };
}

/** A customer of the stand-in. */
export async function newCustomer(stripe: StripeClient): Promise<string> {
  return (await stripe.customers.create({ email: 'credits@example.test' })).id;
}

/**
 * A tenant (`createTestTenant`) with an `auth.organization` row holding a Stripe customer of the
 * stand-in, written as migrator.
 */
export async function tenantWithCustomer(
  stripe: StripeClient,
  options: { status?: 'active' | 'closed'; customer?: string | null } = {},
): Promise<{ tenantId: string; customer: string; subdomain: string }> {
  const tenant = await createTestTenant({ status: options.status ?? 'active' });
  const customer = options.customer === undefined ? await newCustomer(stripe) : options.customer;
  await withConn('migrator', 'platform', (conn) =>
    conn.query(
      `insert into auth.organization (id, name, slug, created_at, stripe_customer_id)
       values ($1::uuid, $2, $3, now(), $4)`,
      [tenant.tenantId, `Credits ${tenant.subdomain}`, tenant.subdomain, customer],
    ),
  );
  return { tenantId: tenant.tenantId, customer: customer ?? '', subdomain: tenant.subdomain };
}

/** A seconds timestamp inside the month (day 10, noon UTC). */
export const inMonth = (month: string): number =>
  Math.floor(monthStart(month).getTime() / 1000) + 9 * 86_400 + 12 * 3_600;

export const startOf = (month: string): number => Math.floor(monthStart(month).getTime() / 1000);
export const endOf = (month: string): number => Math.floor(monthEnd(month).getTime() / 1000);

/** Plants one invoice in the stand-in (default: paid, eur, created inside `month`). */
export async function plant(
  mock: StripeMock,
  body: {
    customer: string;
    amount_excluding_tax: number;
    month?: string;
    currency?: string;
    tax?: number;
    status?: string;
    created?: number;
    period_days?: number;
  },
): Promise<{ id: string }> {
  const { month, ...rest } = body;
  const res = await fetch(`${mock.url}/mock/invoices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      currency: 'eur',
      ...(month ? { created: inMonth(month) } : {}),
      ...rest,
    }),
  });
  if (res.status !== 200) throw new Error(`plant: HTTP ${res.status}`);
  return (await res.json()) as { id: string };
}

/** A source with a figure per month (null or absent: no figure); counts its reads. */
export function fixedSource(
  figures: Record<string, number | null>,
  kind: UptimeSource['kind'] = 'betterstack',
): UptimeSource & { reads: string[] } {
  const reads: string[] = [];
  return {
    kind,
    reads,
    async read(month) {
      reads.push(month);
      const value = figures[month];
      return value === undefined || value === null
        ? null
        : { availabilityPct: value, downtimeSeconds: 60 };
    },
  };
}

/** A source that always fails. */
export const failingSource: UptimeSource = {
  kind: 'betterstack',
  async read() {
    throw new Error('Better Stack is down');
  },
};

const TEST_LOCK = 1_105_000_003;

/**
 * Runs `fn` holding a test-only session lock (one per database, shared by every credit test file)
 * and with the default bands in place before and after.
 */
export async function creditsLock<T>(fn: () => Promise<T>): Promise<T> {
  return withConn('migrator', 'platform', async (conn) => {
    await conn.query('select pg_advisory_lock($1::bigint)', [TEST_LOCK]);
    try {
      await defaultBands();
      try {
        return await fn();
      } finally {
        await defaultBands();
      }
    } finally {
      await conn.query('select pg_advisory_unlock($1::bigint)', [TEST_LOCK]);
    }
  });
}

/** Puts the default bands back when they differ. */
async function defaultBands(): Promise<void> {
  const now = await readSchedule();
  if (JSON.stringify(now) !== JSON.stringify(DEFAULT_BANDS)) await writeSchedule(DEFAULT_BANDS);
}

/** Removes the rows and the figures of `months` (as migrator: the app never deletes them). */
export async function clearMonths(...months: string[]): Promise<void> {
  const dates = months.map(monthDate);
  await withConn('migrator', 'platform', async (conn) => {
    await conn.query('delete from platform.service_credits where month = any($1::date[])', [dates]);
    await conn.query('delete from platform.uptime_months where month = any($1::date[])', [dates]);
  });
}

/** Runs SQL as migrator on the platform database. */
export function asMigrator<R extends Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'platform', (conn) => conn.query<R>(text, params));
}

/** The audit rows of the credits for `month` written since `since`. */
export function auditRows(
  month: string,
  since: Date,
): Promise<{ staff_id: string | null; action: string; detail: Record<string, unknown> }[]> {
  return asMigrator(
    `select staff_id::text as staff_id, action, detail from platform.staff_audit
      where target = $1 and action like 'credits.%' and at >= $2::timestamptz
      order by at, action`,
    [month, since.toISOString()],
  );
}

/**
 * A client whose first `listBalanceTransactions` call waits until `release()`; `arrived`
 * resolves when it got there (an apply is then inside its month lock).
 */
export function gatedStripe(stripe: StripeClient): {
  client: StripeClient;
  arrived: Promise<void>;
  release: () => void;
} {
  let release!: () => void;
  let reached!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const arrived = new Promise<void>((done) => {
    reached = done;
  });
  let first = true;
  const customers = new Proxy(stripe.customers, {
    get(target, prop) {
      const value = Reflect.get(target, prop) as unknown;
      if (typeof value !== 'function') return value;
      if (prop !== 'listBalanceTransactions') return value.bind(target);
      return async (...args: unknown[]) => {
        if (first) {
          first = false;
          reached();
          await gate;
        }
        return value.apply(target, args);
      };
    },
  });
  const client = new Proxy(stripe, {
    get: (target, prop) => (prop === 'customers' ? customers : Reflect.get(target, prop)),
  });
  return { client, arrived, release };
}

/** A promise's state without waiting for it. */
export async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  await new Promise((r) => setTimeout(r, 300));
  return done;
}

export { newId };
