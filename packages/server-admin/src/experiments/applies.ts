// The records of what was put into use for things of the platform (`platform.experiment_applies`,
// design part 43, 7.4), and the way back. Whoever calls a function that writes holds `lockSubject` and
// the row of the test already. For this folder only; apply.ts and the stop in store.ts use it, which
// must not import each other.
import type { Row, SqlRunner } from '@erp/db';
import {
  type ApplyFns,
  type ApplyRecord,
  applyRegistry,
  type EndOfUse,
  isTestId,
  type NewApply,
  takeBackNoted,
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

/** The applies of these tests that were not undone, read without a lock. */
export const standingApplies = (
  conn: SqlRunner,
  testIds: readonly string[],
): Promise<ApplyRecord[]> =>
  conn.query<Row & ApplyRecord>(
    `select ${COLUMNS} from platform.experiment_applies
      where test_id = any($1::uuid[]) and undone_at is null`,
    [testIds],
  );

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

export async function insertApply(tx: SqlRunner, apply: NewApply): Promise<void> {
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

const noteRefused = (tx: SqlRunner, { id }: ApplyRecord, now: Date, code: string) =>
  tx.query(
    `update platform.experiment_applies
        set undo_refused_at = $2::timestamptz, undo_code = $3
      where id = $1::uuid`,
    [id, now.toISOString(), code],
  );

/** `takeBackNoted` for a record of this home. */
export const takeBack = (
  tx: SqlRunner,
  apply: ApplyRecord,
  mark: UndoMark,
  now: Date,
  countsAsUndone = false,
): Promise<'done' | 'changed_since'> =>
  takeBackNoted(
    tx,
    platformApplies.of(apply.kind),
    apply,
    { mark, countsAsUndone },
    {
      undone: ({ by, staffId, code, reason }) =>
        tx.query(
          `update platform.experiment_applies
              set undone_at = $2::timestamptz, undone_by = $3, undone_staff_id = $4::uuid,
                  undo_code = $5, undo_reason = $6
            where id = $1::uuid`,
          [apply.id, now.toISOString(), by, staffId, code, reason],
        ),
      refused: (code) => noteRefused(tx, apply, now, code),
    },
  );

/** What the end of a test does to what its apply put into use. */
export const endOfUse = (tx: SqlRunner, now: Date): EndOfUse => ({
  takeBack: (apply, mark, countsAsUndone) => takeBack(tx, apply, mark, now, countsAsUndone),
  finish: async ({ kind, subject, before, after }) =>
    platformApplies.of(kind).finish?.(tx, { subject, before, after }),
  noteReplaced: (apply) => noteRefused(tx, apply, now, 'changed_since'),
});
