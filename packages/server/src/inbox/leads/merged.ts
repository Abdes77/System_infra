// Whether a lead is part of another one by now (`merge.ts`), for a write that names the lead of a call
// that began before the merge: the AI's booking tools give it to the schedule (`HoldCaller.gone`).
import type { TenantReadTx, TenantWriteTx } from '@erp/db';

/**
 * Whether a merge has taken the identities and bookings of the lead `leadId` to the lead it keeps
 * (step 2 of `merge.ts`, whose change says so with its next step). Under the booking lock the answer
 * holds until the caller's change ends, because step 2 takes the same lock.
 */
export async function leadMergedAway(
  tx: TenantReadTx | TenantWriteTx,
  leadId: string,
): Promise<boolean> {
  const rows = await tx.query(
    `select 1 from tenant.inbox_merge_suggestions
      where tenant_id = $1::uuid and (lead_id = $2::uuid or other_lead_id = $2::uuid)
        and keep_lead_id <> $2::uuid
        and (state = 'merged' or state = 'merging' and (merge_cursor->>'step')::int > 2)
      limit 1`,
    [tx.tenantId, leadId],
  );
  return rows.length > 0;
}
