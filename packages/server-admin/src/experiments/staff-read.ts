// The record that a member of the staff looked at a tenant's own tests (design part 43). Two
// databases, so two transactions: the tenant's half first, then the row of the staff audit. Each half
// looks for its own row, so what a process killed between the two left out is written at the next look.
import { authDb, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { commitStaffRead, STAFF_READ_ACTION } from '@erp/server/experiments';
import { staffAudit } from '../audit.ts';

/** The staff's half: one row of `platform.staff_audit` per tenant, staff member and UTC day. */
async function auditStaffRead(
  target: string,
  { staffId, requestId }: { staffId: string; requestId: string },
  day: string,
): Promise<void> {
  await authDb('admin').transaction(async (tx) => {
    await tx.query(
      `select pg_advisory_xact_lock(hashtextextended(
         'platform.staff_read:' || $1::text || ':' || ($2::uuid)::text || ':' || $3::text, 0))`,
      [target, staffId, day],
    );
    // A statement of its own: it sees what the call it waited for has committed.
    const [noted] = await tx.query(
      `select 1 from platform.staff_audit
        where action = $1 and target = $2 and staff_id = $3::uuid and detail->>'day' = $4
        limit 1`,
      [STAFF_READ_ACTION, target, staffId, day],
    );
    if (noted) return;
    await staffAudit(
      {
        id: newId(),
        staffId,
        procedure: STAFF_READ_ACTION,
        target,
        input: null,
        requestId,
        detail: { day },
      },
      tx,
    );
  });
}

/**
 * To be awaited before staff see a tenant's own test: records the look in the tenant (its audit log
 * and a notification to its administrators) and in the staff audit, each once per staff member and
 * UTC day. Throws when a part of it cannot be written; the caller then answers nothing of the test.
 * It opens the tenant itself and names no role: the staff tasks of `experiments.*` call it
 * (`staff-tasks/kinds/experiments.ts`), by the reach of the runner and after its log row.
 */
export async function noteStaffRead(
  tenantId: string,
  staff: { staffId: string; requestId: string },
  now: Date = new Date(),
): Promise<void> {
  await commitStaffRead(getTenantDb(tenantId), staff, now);
  const day = now.toISOString().slice(0, 10);
  await auditStaffRead(`tenant:${tenantId.toLowerCase()}`, staff, day);
}
