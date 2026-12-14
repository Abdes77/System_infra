// The usage counts of workflows (docs/design/part-08.md 2.40, 3.2 `0824_workflow_usage`): one row
// of `tenant.workflow_usage` per tenant and UTC day, written in the same transaction as what it
// counts. `addUsage` adds to today's row with one upsert; `monthUsage` and `dayUsage` read the
// sums of the current UTC month and today's row. T08E merge-check L1: a check of a limit locks
// today's row first (`lockUsage`), so two checks and the counts that follow them cannot interleave;
// a step counts what it will use in the commit that checks (`reserveUsage`, kept on its step run)
// and gives back what it did not use in its own commit (`settleUsage`).
import type { SqlRunner, TenantWriteTx } from '@erp/db';

/** The six counters of a day (or their sums over a month). */
export interface UsageCounts {
  runs: number;
  steps: number;
  calls: number;
  emails: number;
  skippedLimit: number;
  skippedChain: number;
}

const COLUMNS = {
  runs: 'runs',
  steps: 'steps',
  calls: 'calls',
  emails: 'emails',
  skippedLimit: 'skipped_limit',
  skippedChain: 'skipped_chain',
} as const satisfies Record<keyof UsageCounts, string>;
const MEMBERS = Object.keys(COLUMNS) as (keyof UsageCounts)[];

/** Today in UTC, as Postgres computes it inside the transaction. */
const TODAY = `(now() at time zone 'utc')::date`;

const UPSERT = `insert into tenant.workflow_usage
  (tenant_id, day, ${MEMBERS.map((m) => COLUMNS[m]).join(', ')})
  values ($1::uuid, ${TODAY}, $2::int, $3::int, $4::int, $5::int, $6::int, $7::int)
  on conflict (tenant_id, day) do update set
  ${MEMBERS.map((m) => `${COLUMNS[m]} = tenant.workflow_usage.${COLUMNS[m]} + excluded.${COLUMNS[m]}`).join(',\n  ')}`;

/**
 * Adds `counts` to today's UTC row of the transaction's tenant: one upsert. A member left out
 * adds nothing; every given member is a non-negative integer (else a `TypeError`). All zero: no
 * write.
 */
export async function addUsage(tx: TenantWriteTx, counts: Partial<UsageCounts>): Promise<void> {
  const values = MEMBERS.map((m) => {
    const v = counts[m] ?? 0;
    if (!Number.isInteger(v) || v < 0) {
      throw new TypeError(`addUsage: ${m} must be a non-negative integer`);
    }
    return v;
  });
  if (values.every((v) => v === 0)) return;
  await tx.query(UPSERT, [tx.tenantId, ...values]);
}

const SUMS = MEMBERS.map((m) => `coalesce(sum(${COLUMNS[m]}), 0)::int as "${m}"`).join(', ');

type Reader = SqlRunner & { readonly tenantId: string };

async function sums(tx: Reader, where: string): Promise<UsageCounts> {
  const [row] = await tx.query<Record<keyof UsageCounts, number | string>>(
    `select ${SUMS} from tenant.workflow_usage where tenant_id = $1::uuid and ${where}`,
    [tx.tenantId],
  );
  return Object.fromEntries(
    MEMBERS.map((m) => [m, Number(row?.[m] ?? 0)]),
  ) as unknown as UsageCounts;
}

/** The sums of the rows of the current UTC month (from its first day to today and beyond it). */
export function monthUsage(tx: Reader): Promise<UsageCounts> {
  return sums(
    tx,
    `day >= date_trunc('month', ${TODAY})::date
     and day < (date_trunc('month', ${TODAY}) + interval '1 month')::date`,
  );
}

/** Today's UTC row; zeros when there is none. */
export function dayUsage(tx: Reader): Promise<UsageCounts> {
  return sums(tx, `day = ${TODAY}`);
}

/**
 * Locks today's UTC row of the transaction's tenant for the rest of the transaction (a row of
 * zeros is written when there is none), so that a check of the usage and the count that follows it
 * in the same transaction see every count committed before and let none in between (T08E
 * merge-check L1). Every count of the tenant adds to today's row, so it waits for the lock too.
 */
export async function lockUsage(tx: TenantWriteTx): Promise<void> {
  await tx.query(
    `insert into tenant.workflow_usage (tenant_id, day) values ($1::uuid, ${TODAY})
      on conflict (tenant_id, day) do nothing`,
    [tx.tenantId],
  );
  await tx.query(
    `select 1 from tenant.workflow_usage where tenant_id = $1::uuid and day = ${TODAY} for update`,
    [tx.tenantId],
  );
}

/** The counters a step reserves ahead of what it does. */
export type ReservedMember = 'calls' | 'emails';

/**
 * Counts `n` of `member` for step run `stepRunId` ahead (T08E merge-check L1): adds them to today's
 * row and to the step run's `usage_reserved` (with the day, when it reserved nothing before). Call
 * it after `lockUsage` and the check, in the same transaction.
 */
export async function reserveUsage(
  tx: TenantWriteTx,
  stepRunId: string,
  member: ReservedMember,
  n: number,
): Promise<void> {
  if (!Number.isInteger(n) || n < 0) {
    throw new TypeError('reserveUsage: n must be a non-negative integer');
  }
  if (n === 0) return;
  await addUsage(tx, { [member]: n });
  await tx.query(
    `update tenant.workflow_step_runs
        set usage_reserved = usage_reserved + $3::int,
            usage_reserved_on = coalesce(usage_reserved_on, ${TODAY})
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, stepRunId, n],
  );
}

/**
 * Settles step run `stepRunId` that used `used` of `member` (T08E merge-check L1), in its commit:
 * what it reserved beyond `used` is taken back from the row of the day it reserved on (never below
 * zero), what it used beyond its reservation is added to today's row, and its reservation is 0.
 */
export async function settleUsage(
  tx: TenantWriteTx,
  stepRunId: string,
  member: ReservedMember,
  used: number,
): Promise<void> {
  if (!Number.isInteger(used) || used < 0) {
    throw new TypeError('settleUsage: used must be a non-negative integer');
  }
  const [row] = await tx.query<{ usage_reserved: number; usage_reserved_on: string | null }>(
    `select usage_reserved, usage_reserved_on::text as usage_reserved_on
       from tenant.workflow_step_runs where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, stepRunId],
  );
  const reserved = Number(row?.usage_reserved ?? 0);
  const column = COLUMNS[member];
  if (reserved > used && row?.usage_reserved_on) {
    await tx.query(
      `update tenant.workflow_usage set ${column} = greatest(${column} - $3::int, 0)
        where tenant_id = $1::uuid and day = $2::date`,
      [tx.tenantId, row.usage_reserved_on, reserved - used],
    );
  } else if (used > reserved) {
    await addUsage(tx, { [member]: used - reserved });
  }
  if (reserved > 0) {
    await tx.query(
      `update tenant.workflow_step_runs set usage_reserved = 0, usage_reserved_on = null
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, stepRunId],
    );
  }
}
