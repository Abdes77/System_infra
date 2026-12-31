// Whether a lead is part of another one by now (`merge.ts`), for a write that names the lead of a call
// that began before the merge: the AI's booking tools give it to the schedule (`HoldCaller.gone`). And
// which lead that is, for what such a call has to take back.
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

/**
 * The lead of whoever writes in `conversationId`, now; null for none. By their identity, which a merge
 * moves in one change with the bookings of its lead; the conversation's record follows a step later.
 */
export async function leadOfWriter(
  tx: TenantReadTx | TenantWriteTx,
  conversationId: string,
): Promise<string | null> {
  const [row] = await tx.query<{ lead_id: string | null }>(
    `select i.lead_id from tenant.inbox_threads t
       join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
      where t.tenant_id = $1::uuid and t.conversation_id = $2::uuid`,
    [tx.tenantId, conversationId],
  );
  return row?.lead_id ?? null;
}
