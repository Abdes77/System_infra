// The lock of a record's own values (track TUP2; autobuild/SPEC.md Q47.203). `for update` cannot
// see a row of another transaction that is not committed, so a member's first note on a record
// could outlive the erasure of that record. `set` (values.ts) therefore takes this lock shared, and
// the erasure of everybody's values on the record takes it exclusive.
//
// It stands behind the lock of the user's row (`markPersonal`) and before any row of values: `set`
// holds its user's row when it asks; an erasure that holds it wants no user's row; forgetting and
// the sweep never ask for it. So nothing waits in a circle. Whoever else wants to take it has to
// judge that again.
import type { TenantWriteTx } from '@erp/db';

const LOCK = {
  shared: 'pg_advisory_xact_lock_shared',
  exclusive: 'pg_advisory_xact_lock',
} as const;

/** Holds the own values on one record to the end of the transaction. An id's case is no matter. */
export async function lockOwnValues(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
  mode: 'shared' | 'exclusive',
): Promise<void> {
  await tx.query(
    `select ${LOCK[mode]}(hashtextextended(
       'erp.own_values:' || $1::uuid || ':' || $2::uuid || ':' || $3::uuid, 0))`,
    [tx.tenantId, typeId, recordId],
  );
}
