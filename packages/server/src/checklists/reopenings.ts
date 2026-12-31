// Why a checklist was opened again (autobuild/SPEC.md Q50.109): the reasons people typed, kept with the
// checklist. The only code that writes `tenant.checklist_reopenings`, but for what removes a whole
// checklist. A row is never changed. The reason stands here alone: no audit row, event, log or error
// has it. It is shown to who may read the checklist, which the caller has asked before it reads here.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';

/** The most characters of a reason. */
export const REOPEN_REASON_MAX = 500;
/** The most reopenings of one checklist that are shown, the newest. */
export const REOPENINGS_SHOWN = 100;

/** `by` is the id of the person; `at` UTC to the millisecond. */
export type Reopening = { reason: string; by: string; at: string };

/** Keeps the reason; `version` is the number the checklist has after it. The checklist is held. */
export async function keepReopening(
  tx: TenantWriteTx,
  checklistId: string,
  { version, reason, by }: { version: number; reason: string; by: string },
): Promise<void> {
  await tx.query(
    `insert into tenant.checklist_reopenings
       (tenant_id, id, checklist_id, checklist_version, reason, reopened_by)
     values ($1::uuid, $2::uuid, $3::uuid, $4::int, $5, $6::uuid)`,
    [tx.tenantId, newId(), checklistId, version, reason, by],
  );
}

/** The reopenings of a checklist, the newest first, at most `REOPENINGS_SHOWN`. */
export const reopeningRows = (
  tx: Pick<TenantReadTx, 'tenantId' | 'query'>,
  checklistId: string,
): Promise<Reopening[]> =>
  tx.query<Reopening>(
    `select reason, reopened_by::text as "by",
            to_char(reopened_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "at"
       from tenant.checklist_reopenings
      where tenant_id = $1::uuid and checklist_id = $2::uuid
      order by checklist_version desc, id desc
      limit ${REOPENINGS_SHOWN}`,
    [tx.tenantId, checklistId],
  );
