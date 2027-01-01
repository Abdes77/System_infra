// What a tenant restore needs of this folder (docs/design/part-50.md 4, "After a restore";
// autobuild/SPEC.md Q50.124): the few names the staff side may load, as `@erp/server/checklists/restore`.
// The hook `preparation.erasures` of `@erp/server-admin` erases again, inside the swap, what was erased
// after the restore point. So this file and everything it loads know nothing of sign-in, of the whole
// server or of `TENANT_SECRETS_KEYS`, which the staff side never has.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';

export { eraseChecklistsCore } from './erase.ts';

/** What a row of `tenant.preparation_erasures` may name (migration 5007). */
export type ErasedKind = 'checklist' | 'run' | 'place' | 'partner' | 'address';

/** One erasure: what was erased, and when, in UTC and as finely as the database keeps it. */
export interface Erased {
  /** The id, or for `address` the keyed hash (`../privacy/address-hash.ts`). */
  key: string;
  /** Text and no `Date`, which would cut the time off: written again it must be the same row. */
  at: string;
}

/**
 * The erasures of one kind that a restore to `point` undid, the oldest first. Those of the last minute
 * before the point are among them: a row has the time its change began, and the change may have been
 * under way at the point.
 */
export function erasuresSince(
  tx: TenantReadTx | TenantWriteTx,
  kind: ErasedKind,
  point: Date,
): Promise<Erased[]> {
  return tx.query<{ key: string; at: string }>(
    `select e.key, to_char(e.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
       from tenant.preparation_erasures e
      where e.tenant_id = $1::uuid and e.kind = $2::text
        and e.at > $3::timestamptz - interval '1 minute'
      order by e.at, e.key`,
    [tx.tenantId, kind, point.toISOString()],
  );
}
