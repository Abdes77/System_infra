// Queueing a job: an outbox row with topic `job.<name>` and its pointer, written by `writeEvent`
// in the caller's write transaction. Nothing is queued outside such a transaction.
import {
  currentDbRole,
  InvalidChangeError,
  type Json,
  type OutboxEvent,
  type TenantWriteTx,
  writeEvent,
} from '@erp/db';
import { JOB_NAME, type JobDef, STAFF_PREFIX } from './registry.ts';

/** The event that queues `job`: for `Change.events`, or for `writeEvent`. */
export function jobEvent(
  job: JobDef | string,
  payload: Json,
  opts: { runAt?: Date } = {},
): OutboxEvent {
  const name = typeof job === 'string' ? job : job?.name;
  if (typeof name !== 'string' || !JOB_NAME.test(name)) {
    throw new InvalidChangeError(`job name "${String(name)}" is not valid`);
  }
  if (name.startsWith(STAFF_PREFIX) && currentDbRole() !== 'admin') {
    throw new InvalidChangeError(`job "${name}" is a staff job: it is queued from staff code only`);
  }
  return { topic: `job.${name}`, payload, availableAt: opts.runAt };
}

/** Writes the outbox row and the pointer in `tx`; resolves to the outbox id. */
export function enqueueJob(
  tx: TenantWriteTx,
  job: JobDef | string,
  payload: Json,
  opts: { runAt?: Date } = {},
): Promise<string> {
  return writeEvent(tx, jobEvent(job, payload, opts));
}

/** Marks the tenant's unprocessed outbox row done, so the runner skips it. */
export async function cancelJob(tx: TenantWriteTx, outboxId: string): Promise<void> {
  await tx.query(
    `update tenant.outbox set processed_at = now()
     where tenant_id = $1::uuid and id = $2::uuid and processed_at is null`,
    [tx.tenantId, outboxId],
  );
}
