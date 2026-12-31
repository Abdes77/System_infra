// Removing whole checklists (docs/design/part-50.md 4 and 5.1; autobuild/SPEC.md Q50.122): the only
// file that deletes the row of a checklist or any row that belongs to one, and the only one that sets
// `erp.checklist_removal`, the mark that lets the rows of a locked checklist go (migration 5002). The
// mark lets nothing be changed.
//
// `tenant.checklists` and `tenant.checklist_answers` are tables with a version: a restore must know
// the last number of what is gone (`REMOVALS` in `packages/server-admin/src/restore/versions.ts`). So
// every way a checklist goes writes an audit row with the action `CHECKLIST_REMOVE`, and in its
// detail `version`, the number answered here, and `why`.
import type { TenantWriteTx } from '@erp/db';
import { releaseFiles } from '../files/take.ts';

/** The action of the audit row of every removal, whoever asked for it. */
export const CHECKLIST_REMOVE = 'checklist.remove';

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
