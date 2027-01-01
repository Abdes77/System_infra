// Removing whole checklists (docs/design/part-50.md 4 and 5.1; autobuild/SPEC.md Q50.122): the only
// file that deletes the row of a checklist or any row that belongs to one, and the only one that sets
// `erp.checklist_removal`, the mark that lets the rows of a locked checklist go (migration 5002). The
// mark lets nothing be changed.
//
// `tenant.checklists` and `tenant.checklist_answers` are tables with a version: a restore must know
// the last number of what is gone (`REMOVALS` in `packages/server-admin/src/restore/versions.ts`). So
// every way a checklist goes writes an audit row with the action `CHECKLIST_REMOVE`, and in its
// detail `version`, the number answered here, and `why`: `draft` (`finish.ts`), `subject_gone`
// (`../jobs/checklists-gone.ts`) or `erased`.
//
// `eraseChecklistsCore` is the erasure itself: a person must be forgotten, so the whole checklist goes
// at once, locked or not. The restore of a workspace does it again for what was erased since, on the
// staff side: this file imports nothing of sign-in, of React or of the environment, and nothing that
// does. Who may ask for it and which rows are held first is `erasure.ts`.
import {
  type Actor,
  type TenantWriteTx,
  ValidationError,
  writeAuditEntry,
  writeEvent,
} from '@erp/db';
import { releaseFiles } from '../files/take.ts';

/** The action of the audit row of every removal, whoever asked for it. */
export const CHECKLIST_REMOVE = 'checklist.remove';
/** The topic of an erasure; its payload is `{ id }`, the checklist's. */
export const CHECKLIST_ERASED = 'checklist.erased';

/** `CHECKLIST_KIND` of `start.ts`, which this file does not load; also the kind of the erasure. */
const KIND = 'checklist';

/** What went with one checklist; `version` is the greatest it or one of its answers had. */
export type RemovedChecklist = { id: string; version: number; answers: number; photos: number };

/** The mark of a removal, for this transaction alone. */
const mark = (tx: TenantWriteTx, on: boolean) =>
  tx.query(`select set_config('erp.checklist_removal', $1, true)`, [on ? 'on' : 'off']);

/**
 * Removes these checklists with their answers, earlier answers, photos, reopenings, reports and places
 * on records, and lets go of every file of them: its bytes go with the next sweep. The caller holds
 * the rows of the checklists, taken in the order of their ids, has asked everything there is to ask,
 * and writes the audit row of each. One that is not there is not in the answer.
 */
export async function removeChecklistRows(
  tx: TenantWriteTx,
  ids: readonly string[],
): Promise<RemovedChecklist[]> {
  if (ids.length === 0) return [];
  const params = [tx.tenantId, [...ids]];
  const removed = await tx.query<RemovedChecklist>(
    `select c.id::text as id,
            greatest(c.version, coalesce(max(a.version), 0))::int as version,
            count(a.item_key)::int as answers,
            (select count(*)::int from tenant.checklist_photos p
              where p.tenant_id = c.tenant_id and p.checklist_id = c.id) as photos
       from tenant.checklists c
       left join tenant.checklist_answers a on a.tenant_id = c.tenant_id and a.checklist_id = c.id
      where c.tenant_id = $1::uuid and c.id = any($2::uuid[])
      group by c.tenant_id, c.id order by c.id`,
    params,
  );

  await mark(tx, true);
  const reports = await tx.query<{ fileId: string | null }>(
    `delete from tenant.checklist_reports
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])
      returning file_id::text as "fileId"`,
    params,
  );
  await tx.query(
    `delete from tenant.checklist_subjects
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])`,
    params,
  );
  await tx.query(
    `delete from tenant.checklist_answer_history
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])`,
    params,
  );
  await tx.query(
    `delete from tenant.checklist_answers
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])`,
    params,
  );
  await tx.query(
    `delete from tenant.checklist_reopenings
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])`,
    params,
  );
  const photos = await tx.query<{ fileId: string; smallFileId: string | null }>(
    `delete from tenant.checklist_photos
      where tenant_id = $1::uuid and checklist_id = any($2::uuid[])
      returning file_id::text as "fileId", small_file_id::text as "smallFileId"`,
    params,
  );
  const checklists = await tx.query<{ fileId: string | null }>(
    `delete from tenant.checklists where tenant_id = $1::uuid and id = any($2::uuid[])
      returning report_file_id::text as "fileId"`,
    params,
  );
  // What else the caller does in this change has no mark.
  await mark(tx, false);

  const files = [
    ...[...reports, ...checklists].map(({ fileId }) => fileId),
    ...photos.flatMap(({ fileId, smallFileId }) => [fileId, smallFileId]),
  ];
  // All in one call, which takes their rows in the order of the ids.
  await releaseFiles({ tx }, { fileIds: files.filter((id) => id !== null) });
  return removed;
}

/** Which checklists: every one of a record, or one. */
export type ErasedWhich = { subject: { typeId: string; id: string } } | { id: string };

export interface Erasure {
  /** Who asked for it: a person, or nobody for a module or a restore. */
  by: Actor;
  /**
   * Why, as a code of the caller: small letters and `_`, at most 40. It stands in the audit log, which
   * nobody can erase, so it is never text a person typed.
   */
  reason: string;
  /** When it was erased, for one that is done again after a restore; default now. */
  at?: Date | string;
}

const REASON = /^[a-z][a-z_]{0,39}$/;

/**
 * Erases these checklists, whose rows the caller holds: the rows and files, one row each in
 * `tenant.preparation_erasures`, which a restore keeps, one audit row and one event. A reason that is
 * no code is refused before anything is written, also when there is nothing to erase.
 */
export async function eraseRows(
  tx: TenantWriteTx,
  ids: readonly string[],
  { by, reason, at }: Erasure,
): Promise<{ count: number }> {
  if (!REASON.test(reason)) throw new ValidationError([{ path: 'reason', code: 'characters' }]);
  const removed = await removeChecklistRows(tx, ids);
  if (removed.length === 0) return { count: 0 };
  await tx.query(
    `insert into tenant.preparation_erasures (tenant_id, kind, key, at, by)
     select $1::uuid, $2::text, n.id, coalesce($4::timestamptz, now()), $5::uuid
       from unnest($3::text[]) as n(id)
     on conflict do nothing`,
    [tx.tenantId, KIND, removed.map(({ id }) => id), at ?? null, by.userId],
  );
  for (const { id, version, answers, photos } of removed) {
    await writeAuditEntry(tx, {
      ...{ actor: by, action: CHECKLIST_REMOVE, object: { kind: KIND, id } },
      detail: { checklistId: id, why: 'erased', reason, version, answers, photos },
    });
    await writeEvent(tx, { topic: CHECKLIST_ERASED, payload: { id } });
  }
  return { count: removed.length };
}

/**
 * The erasure in a transaction that is open, and nothing else: it takes no lock of its own, asks for
 * no right and no feature, and a record or checklist that is not there is no error. `count` is how
 * many checklists went; asked again it is 0 and nothing is written.
 */
export async function eraseChecklistsCore(
  tx: TenantWriteTx,
  which: ErasedWhich,
  erasure: Erasure,
): Promise<{ count: number }> {
  if ('id' in which) return eraseRows(tx, [which.id], erasure);
  const { typeId, id } = which.subject;
  const rows = await tx.query<{ id: string }>(
    `select checklist_id::text as id from tenant.checklist_subjects
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      order by checklist_id`,
    [tx.tenantId, typeId, id],
  );
  return eraseRows(
    tx,
    rows.map((row) => row.id),
    erasure,
  );
}
