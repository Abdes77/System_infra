// Background jobs: a job is an outbox row with topic `job.<name>`, written in the caller's
// commitChange transaction and delivered by processOutbox.
import { InvalidChangeError, type Json, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';

export async function enqueueJob(tx: TenantWriteTx, name: string, payload: Json): Promise<string> {
  if (!/^[a-z0-9][a-z0-9_.-]*$/i.test(name)) {
    throw new InvalidChangeError(`job name "${name}" is not valid`);
  }
  const id = newId();
  await tx.query(
    `insert into tenant.outbox (tenant_id, id, topic, payload, attempts, processed_at)
     values ($1::uuid, $2::uuid, $3, $4::jsonb, 0, null)`,
    [tx.tenantId, id, `job.${name}`, JSON.stringify(payload)],
  );
  return id;
}
