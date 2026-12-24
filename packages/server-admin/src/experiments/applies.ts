// The records of what was put into use for things of the platform (`platform.experiment_applies`,
// design part 43, 7.4), and the way back. Whoever calls a function that writes holds `lockSubject` and
// the row of the test already. For this folder only; apply.ts and the stop in store.ts use it, which
// must not import each other.
import type { Row, SqlRunner } from '@erp/db';
import type { Origin } from '@erp/experiment-rules';
import {
  type ApplyFns,
  type ApplyRecord,
  applyRegistry,
  isTestId,
  putBack,
  type UndoMark,
} from '@erp/server/experiments';

/** What the kinds of the platform registered. */
export const platformApplies = applyRegistry<SqlRunner>();

/**
 * How versions of `kind` are put into use and taken back. The functions run in a transaction that holds
 * locks: they read and write through the connection they are given and take no second one.
 */
export function registerPlatformApply(kind: string, fns: ApplyFns<SqlRunner>): void {
  platformApplies.register(kind, fns);
}

const COLUMNS = `id::text as id, test_id::text as "testId", kind, subject, version, before, after, by,
  undone_at is not null as "isUndone"`;

/** The apply of this test that was not undone, or null; its row stays locked. */
export async function standingApply(tx: SqlRunner, testId: string): Promise<ApplyRecord | null> {
  const [row] = await tx.query<Row & ApplyRecord>(
    `select ${COLUMNS} from platform.experiment_applies
      where test_id = $1::uuid and undone_at is null for update`,
    [testId],
  );
  return row ?? null;
}

/** One record, or null; with `lock` its row stays locked. */
export async function applyOf(
  conn: SqlRunner,
  applyId: string,
  lock: '' | 'for update' = '',
): Promise<ApplyRecord | null> {
  if (!isTestId(applyId)) return null;
  const [row] = await conn.query<Row & ApplyRecord>(
    `select ${COLUMNS} from platform.experiment_applies where id = $1::uuid ${lock}`,
    [applyId],
  );
  return row ?? null;
}

export async function insertApply(
  tx: SqlRunner,
  apply: Omit<ApplyRecord, 'isUndone' | 'by'> & {
    by: Origin;
    staffId: string | null;
    reason: string;
    at: Date;
  },
): Promise<void> {
  await tx.query(
    `insert into platform.experiment_applies
       (id, test_id, kind, subject, version, before, after, by, staff_id, reason, at)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6::text::jsonb, $7::text::jsonb, $8, $9::uuid, $10,
             $11::timestamptz)`,
    [
      ...[apply.id, apply.testId, apply.kind, apply.subject, apply.version],
      ...[JSON.stringify(apply.before), JSON.stringify(apply.after)],
      ...[apply.by, apply.staffId, apply.reason, apply.at.toISOString()],
    ],
  );
}

/**
 * Takes what `apply` put into use back. When something else is in use by now nothing of it changes,
 * and the record says that the undo was refused, or with `countsAsUndone` that it is undone. Takes no
 * lock but that of the record, which the caller holds.
 */
export async function takeBack(
  tx: SqlRunner,
  apply: ApplyRecord,
  mark: UndoMark,
  now: Date,
  countsAsUndone = false,
): Promise<'done' | 'changed_since'> {
  const answer = await putBack(tx, platformApplies.of(apply.kind), apply);
  if (answer === 'done' || countsAsUndone) {
    await tx.query(
      `update platform.experiment_applies
          set undone_at = $2::timestamptz, undone_by = $3, undone_staff_id = $4::uuid,
              undo_code = $5, undo_reason = $6
        where id = $1::uuid`,
      [apply.id, now.toISOString(), mark.by, mark.staffId, mark.code, mark.reason],
    );
  } else {
    await tx.query(
      `update platform.experiment_applies
          set undo_refused_at = $2::timestamptz, undo_code = $3
        where id = $1::uuid`,
      [apply.id, now.toISOString(), answer],
    );
  }
  return answer;
}

/** The test ended with what it put into use: the kind may close what it kept for version `a`. */
export async function finishApply(
  tx: SqlRunner,
  { kind, subject, before, after }: ApplyRecord,
): Promise<void> {
  await platformApplies.of(kind).finish?.(tx, { subject, before, after });
}
