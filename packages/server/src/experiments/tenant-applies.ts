// The records of what was put into use for a tenant's own things (`tenant.experiment_applies`, design
// part 43, 7.3), and the way back. Whoever calls a function that writes holds `lockSubject` and the row
// of the test already. For this folder only; tenant-apply.ts and the stop in tenant-store.ts use it,
// which must not import each other.
import type { Row, SqlRunner, TenantWriteTx } from '@erp/db';
import {
  type ApplyFns,
  type ApplyRecord,
  applyRegistry,
  type EndOfUse,
  type NewApply,
  takeBackNoted,
  type UndoMark,
} from './apply-fns.ts';
import { isTestId } from './row.ts';

/** What the kinds of the tenants registered. */
export const tenantApplies = applyRegistry<TenantWriteTx>();

/**
 * How versions of `kind` are put into use and taken back. The functions run in a change of the tenant
 * that holds locks: they read and write through the connection they are given and take no second one.
 */
export function registerTenantApply(kind: string, fns: ApplyFns<TenantWriteTx>): void {
  tenantApplies.register(kind, fns);
}

/** A transaction of the tenant `tenantId`. */
type TenantTx = SqlRunner & { readonly tenantId: string };

const COLUMNS = `id::text as id, test_id::text as "testId", kind, subject, version, before, after, by,
  undone_at is not null as "isUndone"`;

/** The apply of this test that was not undone, or null; its row stays locked, unless `lock` is empty. */
export async function standingApply(
  tx: TenantTx,
  testId: string,
  lock: '' | 'for update' = 'for update',
): Promise<ApplyRecord | null> {
  const [row] = await tx.query<Row & ApplyRecord>(
    `select ${COLUMNS} from tenant.experiment_applies
      where tenant_id = $1::uuid and test_id = $2::uuid and undone_at is null ${lock}`,
    [tx.tenantId, testId],
  );
  return row ?? null;
}

/** One record of the tenant, or null; with `lock` its row stays locked. */
export async function applyOf(
  tx: TenantTx,
  applyId: string,
  lock: '' | 'for update' = '',
): Promise<ApplyRecord | null> {
  if (!isTestId(applyId)) return null;
  const [row] = await tx.query<Row & ApplyRecord>(
    `select ${COLUMNS} from tenant.experiment_applies
      where tenant_id = $1::uuid and id = $2::uuid ${lock}`,
    [tx.tenantId, applyId],
  );
  return row ?? null;
}

export async function insertApply(tx: TenantTx, apply: NewApply): Promise<void> {
  await tx.query(
    `insert into tenant.experiment_applies
       (tenant_id, id, test_id, kind, subject, version, before, after, by, staff_id, reason, at)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::text::jsonb, $8::text::jsonb, $9,
             $10::uuid, $11, $12::timestamptz)`,
    [
      ...[tx.tenantId, apply.id, apply.testId, apply.kind, apply.subject, apply.version],
      ...[JSON.stringify(apply.before), JSON.stringify(apply.after)],
      ...[apply.by, apply.staffId, apply.reason, apply.at.toISOString()],
    ],
  );
}

const noteRefused = (tx: TenantWriteTx, { id }: ApplyRecord, now: Date, code: string) =>
  tx.query(
    `update tenant.experiment_applies
        set undo_refused_at = $3::timestamptz, undo_code = $4
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id, now.toISOString(), code],
  );

/** `takeBackNoted` for a record of this home. */
export const takeBack = (
  tx: TenantWriteTx,
  apply: ApplyRecord,
  mark: UndoMark,
  now: Date,
  countsAsUndone = false,
): Promise<'done' | 'changed_since'> =>
  takeBackNoted(
    tx,
    tenantApplies.of(apply.kind),
    apply,
    { mark, countsAsUndone },
    {
      undone: ({ by, staffId, code, reason }) =>
        tx.query(
          `update tenant.experiment_applies
              set undone_at = $3::timestamptz, undone_by = $4, undone_staff_id = $5::uuid,
                  undo_code = $6, undo_reason = $7
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, apply.id, now.toISOString(), by, staffId, code, reason],
        ),
      refused: (code) => noteRefused(tx, apply, now, code),
    },
  );

/** What the end of a test does to what its apply put into use. */
export const endOfUse = (tx: TenantWriteTx, now: Date): EndOfUse => ({
  takeBack: (apply, mark, countsAsUndone) => takeBack(tx, apply, mark, now, countsAsUndone),
  finish: async ({ kind, subject, before, after }) =>
    tenantApplies.of(kind).finish?.(tx, { subject, before, after }),
  noteReplaced: (apply) => noteRefused(tx, apply, now, 'changed_since'),
});
