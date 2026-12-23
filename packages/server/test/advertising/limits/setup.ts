// What the tests of `limits/` share: a tenant with accounts, a budget and limits, written through the
// same write path as the code, and a write transaction to call the functions in.
import {
  type Actor,
  commitChange,
  type FxRateRow,
  getTenantDb,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import type { Rates } from '../../../src/advertising/limits/money.ts';
import { limitRates } from '../../../src/advertising/limits/months.ts';
import { budgetRow } from '../../../src/advertising/limits/share.ts';
import { type LimitSetBy, setAccountLimits } from '../../../src/advertising/limits/split.ts';

export const NOW = '2027-02-10T12:00:00.000Z';
export const NOBODY: Actor = { userId: null, staffId: null, requestId: 'test' };

const made: string[] = [];

export async function tenant(): Promise<TenantDb> {
  const { tenantId } = await createTestTenant();
  made.push(tenantId);
  return getTenantDb(tenantId);
}

/** For the `afterAll` of each file. */
export async function purgeAll(): Promise<void> {
  for (const id of made.splice(0)) await purgeTenant(id);
}

/** Runs `fn` in one write transaction of the tenant; what it throws rolls everything back. */
export const inTx = <T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor: NOBODY,
    action: 'advertising.test',
    object: { kind: 'advertising.test', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'advertising.test.changed', payload: {} }],
  });

export interface AccountOptions {
  currency?: string;
  timeZone?: string;
  /** Connected when left out. */
  managed?: string;
  closed?: boolean;
  bookedThrough?: string;
}

/** Writes an account and answers its id; `managed` names its platform (one open one per platform). */
export async function putAccount(db: TenantDb, over: AccountOptions = {}): Promise<string> {
  const id = newId();
  await inTx(db, (tx) =>
    tx.query(
      `insert into tenant.ads_accounts (tenant_id, id, origin, connection_id, platform, currency,
                                        time_zone, status, closed_at, booked_through)
       values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7, $8, $9::timestamptz, $10::date)`,
      [
        tx.tenantId,
        id,
        over.managed ? 'managed' : 'connected',
        over.managed ? null : newId(),
        over.managed ?? 'google',
        over.currency ?? 'USD',
        over.timeZone ?? 'UTC',
        over.closed ? 'closed' : 'active',
        over.closed ? NOW : null,
        over.bookedThrough ?? null,
      ],
    ),
  );
  return id;
}

export async function closeAccount(db: TenantDb, id: string): Promise<void> {
  await inTx(db, (tx) =>
    tx.query(
      `update tenant.ads_accounts set status = 'closed', closed_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
}

/** Puts a budget in force: the row of `ads_limits` with the tenant's own id. */
export async function putBudget(
  tx: TenantWriteTx,
  amountMinor: number,
  currency = 'USD',
): Promise<void> {
  await tx.query(
    `insert into tenant.ads_limits (tenant_id, scope_id, amount_minor, currency, set_by, set_at)
     values ($1::uuid, $1::uuid, $2::bigint, $3, 'tenant', $4::timestamptz)
     on conflict (tenant_id, scope_id) do update
       set amount_minor = excluded.amount_minor, currency = excluded.currency`,
    [tx.tenantId, amountMinor, currency, NOW],
  );
}

/** A tenant with a budget in US dollars and connected accounts in US dollars, and the ids. */
export async function world(
  budgetMinor: number,
  accounts: number,
): Promise<{ db: TenantDb; ids: string[] }> {
  const db = await tenant();
  await inTx(db, (tx) => putBudget(tx, budgetMinor));
  const ids: string[] = [];
  for (let n = 0; n < accounts; n += 1) ids.push(await putAccount(db));
  return { db, ids };
}

/** The locks and the rates as a caller of the split takes them. */
export async function locked(
  tx: TenantWriteTx,
  now = NOW,
  rows: readonly FxRateRow[] = [],
): Promise<Rates> {
  await lockSettings(tx);
  const budget = await budgetRow(tx);
  return budget ? limitRates(tx, { now, to: budget.currency, rows }) : {};
}

/** `setAccountLimits` in a transaction of its own, with the locks. */
export const setLimits = (
  db: TenantDb,
  limits: Record<string, number>,
  {
    now = NOW,
    rows = [],
    setBy = 'staff',
  }: { now?: string; rows?: FxRateRow[]; setBy?: LimitSetBy } = {},
) =>
  inTx(db, async (tx) => {
    const rates = await locked(tx, now, rows);
    return setAccountLimits(tx, {
      limits: Object.entries(limits).map(([accountId, amountMinor]) => ({
        accountId,
        amountMinor,
      })),
      setBy,
      now,
      rates,
    });
  });

/** The issues of a refusal as `code path`; what is no refusal is thrown on. */
export async function refusal(work: Promise<unknown>): Promise<string[]> {
  try {
    await work;
  } catch (error) {
    const { issues } = error as { issues?: { code: string; path: string }[] };
    if (issues === undefined) throw error;
    return issues.map((i) => `${i.code} ${i.path}`);
  }
  return [];
}

/** The amounts of `ids`, then what they were split from; null: no row, or never split. */
export async function amounts(db: TenantDb, ids: readonly string[]): Promise<(number | null)[]> {
  const rows = await db.read((tx) =>
    tx.query<{ scope: string; minor: string; split: string | null }>(
      `select scope_id as scope, amount_minor::text as minor, split_minor::text as split
         from tenant.ads_limits where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  const of = (id: string) => rows.find((r) => r.scope === id);
  const number = (text: string | null | undefined) => (text == null ? null : Number(text));
  return [...ids.map((id) => number(of(id)?.minor)), number(of(db.tenantId)?.split)];
}

/** The audit rows of one action, from whichever table the database writes; the app role may not read them. */
export async function audits<T>(
  db: TenantDb,
  action: string,
): Promise<{ staff: string | null; detail: T }[]> {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const of = (table: string) =>
      `select actor_staff_id as staff, detail from tenant.${table}
        where tenant_id = $1::uuid and action = $2`;
    return c.query<{ staff: string | null; detail: JsonObject }>(
      `${of('audit_log')} union all ${of('audit_log_v2')}`,
      [db.tenantId, action],
    );
  });
  return rows as { staff: string | null; detail: T }[];
}

/** When the tenant is due for each kind of run. */
export async function dueRuns(db: TenantDb): Promise<[string, string][]> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query<{ kind: string; at: Date }>(
      'select kind, due_at as at from platform.ads_due where tenant_id = $1::uuid',
      [db.tenantId],
    ),
  );
  return rows.map((r) => [r.kind, r.at.toISOString()]);
}

/** Reference rates of one day: what one euro is in each currency. */
export const ecb = (day: string, perEuro: Record<string, string>): FxRateRow[] =>
  Object.entries(perEuro).map(([currency, rate]) => ({ day, base: 'EUR', currency, rate }));

/** A seeded generator of whole numbers from 0 to below `n` (mulberry32). */
export function seeded(seed: number): (n: number) => number {
  let a = seed;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}
