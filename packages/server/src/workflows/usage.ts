// The usage counts of workflows (docs/design/part-08.md 2.40, 3.2 `0824_workflow_usage`): one row
// of `tenant.workflow_usage` per tenant and UTC day, written in the same transaction as what it
// counts. `addUsage` adds to today's row with one upsert; `monthUsage` and `dayUsage` read the
// sums of the current UTC month and today's row.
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
