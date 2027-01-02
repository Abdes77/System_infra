// `tenants.delete` (docs/ARCHITECTURE.md section 13; docs/design/part-11.md 4.6, T11FS05): ends a
// closed tenant for good. The checks stay those of before: the tenant exists, it is `closed`, the
// typed subdomain is its own (`VALIDATION`), it lives in the control plane's region (`CONFLICT`
// `other_region`, `servedElsewhere`), it has no open restore run (`CONFLICT` `restore_open`), and
// staff know of its posted financial documents: a tenant that has any answers `CONFLICT`
// `posted_documents` with their number until the request repeats that number (`confirmPostedDocuments`),
// and `posted_unreadable` when its database cannot say. A staff task counts them (`postedDocuments`): the
// request opens no tenant database, and nothing is made or taken over before the number is there. The
// deletion keeps them in the ops store (`../lifecycle/documents.ts`); the staff audit row holds the number. A stored file of such a document that is
// lost for good stops every deletion; `acceptLostFiles` with a reason lets this one request go on without it. The
// reason is kept with the operation and in the request's staff audit row, both in one transaction before
// anything runs, so it is on record however the deletion ends, in the tick too; how it ended then stands in
// the operation and in the row `lifecycle.delete`. Then the deletion is an operation of kind `delete` of the lifecycle tick
// (`../lifecycle/delete.ts`): a new one due now, requested by the staff member; when an automatic
// deletion of the tenant is `queued`, that one is taken instead (due now, requested by the staff
// member); a `running` one answers `CONFLICT` `operation_open`. Where no host reaches the tenant's database
// none is made or taken (`background_off`). The request runs nothing of it (track T12H): it starts a pass of
// the staff tasks, looks at the operation's row for some seconds (`./asked-operation.ts`) and answers by it
// `{ deleted, operationId }`: `deleted` is true only when it ended by then; otherwise
// the passes and the tick go on with it. One that was put back to wait, or that holds for the tenant's own
// names, is answered as soon as its row says so. A Stripe subscription that could not be cancelled ends it `failed`
// before anything was removed, answered as before: `CONFLICT` `stripe_cancel_failed` naming the
// subscription; any other end without a deletion answers `CONFLICT` with the operation's code
// and id. One that waits for the tenant's prepaid advertising money (`../lifecycle/open-funds.ts`) answers
// `CONFLICT` with the reason, `advertising_not_settled` or `advertising_refund_open`, and the operation's id:
// it goes on by itself, and nothing was cancelled or removed yet. The request's staff audit row names the operation; the deletion itself writes
// the row `lifecycle.delete` with the Stripe ids and the counts, and the certificate.
import { authDb, type SqlRunner } from '@erp/db';
import { storableText } from '../audit.ts';
import { hasOpenRestoreRun } from '../lifecycle/delete.ts';
import {
  closingToDelete,
  createOperation,
  LifecycleError,
  type LostFilesAccepted,
  OPERATION_COLUMNS,
  type OperationRow,
  OTHER_REGION,
  POSTED_DOCUMENTS,
  servedElsewhere,
} from '../lifecycle/operations.ts';
import { conflict } from '../staff-tasks/access-log.ts';
import { needBackground, runStaffTask } from '../staff-tasks/index.ts';
import { lookedAfter, type MadeDue } from './asked-operation.ts';
import { type AdminContext, impl } from './base.ts';

// The deletion itself lives with its runner; these names stay where callers have found them.
export {
  type DeletedTenant,
  type DeleteTenantOptions,
  deleteTenant,
  hasOpenRestoreRun,
  TenantDeleteError,
} from '../lifecycle/delete.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The tenant's `delete` operation to run now: a `queued` one (an automatic deletion) is taken over,
 * else a new one is made. `operation_open` when one is `running` (or became so meanwhile). One
 * transaction under the lock on the tenant (`closingToDelete`): a tenant that was reopened meanwhile
 * answers `not_closed` and nothing is written, and the closing staff asked about replaces an older one. So
 * does what they `accepted`: one that is taken over loses what an earlier request had said. `record`
 * runs last in that transaction. Answers what it made due (`MadeDue`), now by the platform database's clock.
 */
async function deletionToRun(
  tenantId: string,
  staffId: string,
  accepted: LostFilesAccepted | null,
  record: (tx: SqlRunner, operationId: string) => Promise<void>,
): Promise<({ id: string } & MadeDue) | { refused: 'operation_open' | 'not_closed' }> {
  try {
    return await authDb('admin').transaction(async (tx) => {
      const closing = await closingToDelete(tx, tenantId, staffId);
      const [taken] = await tx.query<OperationRow>(
        `update platform.tenant_operations
            set not_before = date_trunc('milliseconds', now()), requested_by = $2::uuid,
                cursor = (cursor - 'acceptLostFiles') || $3::text::jsonb
          where tenant_id = $1::uuid and kind = 'delete' and state = 'queued'
          returning ${OPERATION_COLUMNS}`,
        [
          tenantId,
          staffId,
          JSON.stringify({ closing, ...(accepted ? { acceptLostFiles: accepted } : {}) }),
        ],
      );
      if (taken) {
        await record(tx, taken.id);
        return { id: taken.id, at: taken.not_before, checkpointAt: taken.checkpoint_at };
      }
      const made = await createOperation(
        tenantId,
        'delete',
        { requestedBy: staffId, acceptLostFiles: accepted },
        { db: tx },
      );
      await record(tx, made.id);
      return { id: made.id, at: made.notBefore, checkpointAt: null };
    });
  } catch (error) {
    if (
      error instanceof LifecycleError &&
      (error.code === 'operation_open' || error.code === 'not_closed')
    ) {
      return { refused: error.code };
    }
    throw error;
  }
}

/** The answers of the count that say no more than that there is no number. */
const WITHOUT_NUMBER: readonly unknown[] = ['task_expired', 'task_interrupted'];

/**
 * How many posted documents the tenant has, asked as a staff task; `posted_unreadable` without a clear number.
 * The task holds the tenant's id alone, never what the person wrote. A repeated call goes on from its answer.
 */
async function postedDocuments(context: AdminContext, tenantId: string): Promise<number> {
  try {
    const { posted } = await runStaffTask<{ posted: number }>(
      context,
      'tenants.postedDocuments',
      tenantId,
      { tenantId },
    );
    return posted;
  } catch (error) {
    const reason = (error as { data?: { reason?: unknown } } | null)?.data?.reason;
    if (WITHOUT_NUMBER.includes(reason)) throw conflict('posted_unreadable');
    throw error;
  }
}

export const tenantsDelete = impl.tenants.delete.handler(async ({ input, context, errors }) => {
  if (!UUID.test(input.tenantId)) {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'invalid_id' }] } });
  }
  const tenantId = input.tenantId.toLowerCase();
  const [tenant] = await authDb('admin').query<{
    status: string;
    subdomain: string;
    region: string;
    database: string;
  }>(
    `select status, subdomain, region, database_id as database
       from platform.tenants where id = $1::uuid`,
    [tenantId],
  );
  if (!tenant) throw errors.NOT_FOUND();
  if (tenant.status !== 'closed') {
    throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'not_closed' }] } });
  }
  if (input.confirmSubdomain.trim().toLowerCase() !== tenant.subdomain) {
    throw errors.VALIDATION({
      data: { issues: [{ path: 'confirmSubdomain', code: 'subdomain_mismatch' }] },
    });
  }
  if (servedElsewhere(tenant.region)) throw errors.CONFLICT({ data: { reason: OTHER_REGION } });
  // An open restore run (part 38) is ended (`done`, `failed`, `cancelled`) before its tenant goes.
  if (await hasOpenRestoreRun(tenantId)) {
    throw errors.CONFLICT({ data: { reason: 'restore_open' } });
  }
  const posted = await postedDocuments(context, tenantId);
  if (posted > 0 && input.confirmPostedDocuments !== posted) {
    throw errors.CONFLICT({ data: { reason: POSTED_DOCUMENTS, fields: [String(posted)] } });
  }
  const accepted = input.acceptLostFiles && {
    reason: storableText(input.acceptLostFiles.reason),
    files: input.acceptLostFiles.files,
    by: context.staff.staffId,
  };
  const target = `tenant:${tenantId}`;
  await needBackground([tenant.database]);
  const asked = await deletionToRun(
    tenantId,
    context.staff.staffId,
    accepted ?? null,
    async (tx, operationId) => {
      if (!accepted) return;
      await context.audit.record(tx, {
        target,
        detail: {
          operationId,
          postedDocuments: posted,
          acceptLostFiles: { reason: accepted.reason, files: accepted.files },
        },
      });
    },
  );
  if ('refused' in asked) {
    if (asked.refused === 'not_closed') {
      throw errors.VALIDATION({ data: { issues: [{ path: 'tenantId', code: 'not_closed' }] } });
    }
    throw errors.CONFLICT({ data: { reason: 'operation_open' } });
  }
  const operationId = asked.id;

  const ended = await lookedAfter(operationId, asked);
  const state = ended?.state;
  if (state === 'failed' || state === 'cancelled') {
    // It ended by now without deleting (before anything was removed, or at a later
    // phase the operation names): answered with its code.
    const code = ended?.error_code ?? state;
    const subscription = ended?.progress?.stripeSubscriptionId;
    if (code === 'stripe_cancel_failed' && typeof subscription === 'string') {
      // Nothing was removed; the subscription still running is named in `fields`.
      throw errors.CONFLICT({
        message: `the deletion stopped: Stripe did not cancel subscription ${subscription}`,
        data: { reason: 'stripe_cancel_failed', fields: [subscription] },
      });
    }
    const files = ['Missing', 'Altered', 'InAll'].map(
      (what) => ended?.progress?.[`documentFiles${what}`],
    );
    throw errors.CONFLICT({
      data: {
        reason: code,
        // A deletion that met lost files says how many: missing, altered, and of how many.
        fields: [operationId, ...(files.every((n) => n !== undefined) ? files.map(String) : [])],
      },
    });
  }
  if (!accepted) {
    await context.audit.record(undefined, {
      target,
      detail: { operationId, deleted: state === 'done', postedDocuments: posted },
    });
  }
  const { waitingFor, advertising } = ended?.progress ?? {};
  if (state === 'queued' && waitingFor === 'advertising' && typeof advertising === 'string') {
    // The deletion was asked for and stands (the audit row above); staff see what it waits for.
    throw errors.CONFLICT({ data: { reason: advertising, fields: [operationId] } });
  }
  return { deleted: state === 'done', operationId };
});
