// The staff tasks `jobs.retry` and `jobs.discard` (track T12H): what the two procedures of
// `../../procedures/jobs.ts` change in the tenant of a failure, by the reach of its database, and then
// the failure row itself. The input is the id of the failure; tenant, event and job are read from its
// row each time. Interrupted between the tenant's change and the failure row, the failure stays open
// and a second retry or discard ends it: both changes may be made twice.
import {
  authDb,
  commitChange,
  getTenantDb,
  markEventDone,
  type TenantDb,
  type TenantWriteTx,
  updateOutboxRow,
  writePointer,
} from '@erp/db';
import {
  eventToDiscard,
  eventToRetry,
  findFailure,
  isTenantGone,
  resolveOpen,
} from '../../procedures/jobs.ts';
import { conflict } from '../access-log.ts';
import { contractErrors as errors } from '../errors.ts';
import { registerStaffTaskKind, type StaffTaskAnswer } from '../kinds.ts';

interface FailureInput {
  id: string;
}
type Done = StaffTaskAnswer<{ ok: true }>;

/** The tenant of the failure row. One that went while the task waited is answered `tenant_gone`. */
async function tenantOf({ id }: FailureInput): Promise<string | null> {
  const { tenantId } = (await findFailure(id, errors)).failure;
  if (tenantId === null) return null;
  const known = await authDb('admin').query(
    'select 1 as one from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (known.length === 0) throw conflict('tenant_gone');
  return tenantId;
}

/** The tenant's database; the runner has written its log row. */
const open = (tenantId: string): TenantDb => getTenantDb(tenantId);

/**
 * The failure `id` as it is when the work begins. The runner wrote the log row in `tenantId`, the tenant
 * `tenantOf` read: a row that names another tenant now is not found, so no tenant is opened whose log
 * does not say so.
 */
async function failureOf(id: string, tenantId: string | null) {
  const found = await findFailure(id, errors);
  if ((found.failure.tenantId?.toLowerCase() ?? null) !== tenantId) throw errors.NOT_FOUND();
  return found;
}

/** Thrown inside the retry's transaction when the event row is not there (it rolls back). */
class EventGoneError extends Error {}

registerStaffTaskKind<FailureInput, { ok: true }>({
  name: 'jobs.retry',
  permission: 'jobs.manage',
  access: 'job_retry',
  mode: 'write',
  tenantOf,
  async run({ id }, { tenantId: logged, staffId, requestId }): Promise<Done> {
    const { queue, failure } = await failureOf(id, logged);
    const { tenantId, outboxId } = eventToRetry(failure, errors);
    const { job } = failure;
    try {
      await commitChange(open(tenantId), {
        actor: { userId: null, staffId, requestId },
        action: 'job.retry',
        object: { kind: 'job', id: outboxId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx: TenantWriteTx) => {
          // The row is reset in the outbox table that holds it (part 11, 2.3); in neither, its day
          // was dropped or the id is not of this tenant.
          const found = await updateOutboxRow(tx, outboxId, { attempts: 0, availableAt: 'now' });
          if (!found) throw new EventGoneError();
          await writePointer(tx, { outboxId, topic: `job.${job}` });
          return null;
        },
        audit: () => ({ failureId: failure.id, job }),
        // Not `job.*`: that prefix names a job to run.
        events: () => [{ topic: 'jobs.failure.retried', payload: { failureId: failure.id, job } }],
      });
    } catch (error) {
      if (isTenantGone(error)) throw conflict('tenant_gone');
      if (error instanceof EventGoneError) throw conflict('event_gone');
      throw error;
    }
    const audit = await resolveOpen(queue, failure, 'retried', staffId, errors);
    return { output: { ok: true }, audit };
  },
});

registerStaffTaskKind<FailureInput, { ok: true }>({
  name: 'jobs.discard',
  permission: 'jobs.manage',
  access: 'job_discard',
  mode: 'write',
  tenantOf,
  async run({ id }, { tenantId: logged, staffId }): Promise<Done> {
    const { queue, failure } = await failureOf(id, logged);
    const event = eventToDiscard(failure, errors);
    if (event) {
      try {
        // This job only, and never `processed_at`: other jobs of the event may still be open.
        await markEventDone(open(event.tenantId), event.outboxId, failure.job, null);
      } catch (error) {
        // A tenant that is gone has nothing left to mark; the failure is still given up.
        if (!isTenantGone(error)) throw error;
      }
    }
    const audit = await resolveOpen(queue, failure, 'discarded', staffId, errors);
    return { output: { ok: true }, audit };
  },
});
