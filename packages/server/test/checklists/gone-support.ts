// Test support of checklists that go (steps TPREP1S06 and TPREP1S09): a checklist with everything one
// can have, what every table and the object store still hold of it, and records deleted long ago.
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { testRecordTable } from '@erp/records/testing';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import type { Subject } from '../../src/checklists/index.ts';
import { sweepFiles } from '../../src/jobs/file-jobs.ts';
import { contextOf } from '../files/jobs-support.ts';
import { bytesOf } from '../files/support.ts';
import { at, type SaveOffice, saveAs, says, upload } from './save-support.ts';
import { putInState, stored } from './support.ts';

/** What stands in the answers of a full one: it must stand nowhere else. */
export const SECRET = 'secret scratch';

/** How many rows of the checklist every table has. */
export async function leftOf(tenantId: string, id: string) {
  const [row] = await stored<Record<string, number>>(
    tenantId,
    `select (select count(*)::int from tenant.checklists
              where tenant_id = $1::uuid and id = $2::uuid) as checklists,
            (select count(*)::int from tenant.checklist_subjects
              where tenant_id = $1::uuid and checklist_id = $2::uuid) as subjects,
            (select count(*)::int from tenant.checklist_answers
              where tenant_id = $1::uuid and checklist_id = $2::uuid) as answers,
            (select count(*)::int from tenant.checklist_answer_history
              where tenant_id = $1::uuid and checklist_id = $2::uuid) as history,
            (select count(*)::int from tenant.checklist_photos
              where tenant_id = $1::uuid and checklist_id = $2::uuid) as photos,
            (select count(*)::int from tenant.checklist_reports
              where tenant_id = $1::uuid and checklist_id = $2::uuid) as reports,
            (select count(*)::int from tenant.checklist_reopenings
              where tenant_id = $1::uuid and checklist_id = $2::uuid) as reopenings`,
    [id],
  );
  return row;
}
export const NOTHING = {
  ...{ checklists: 0, subjects: 0, answers: 0, history: 0, photos: 0, reports: 0 },
  reopenings: 0,
};

/**
 * A checklist of the owner alone, version 3: an answer and an earlier one, a photo with its small
 * picture, a reason to open it again, a report somebody made and one under way that has a file
 * already; a locked one also has its stored report. The bytes of each file are in the store, and the
 * files are older than their links, so that the next sweep takes what nobody holds.
 */
export async function fullOne(
  office: SaveOffice,
  state: 'draft' | 'locked',
): Promise<{ id: string; files: string[] }> {
  const { tenantId, users } = office;
  const store = objectStore() as ObjectStore;
  const id = await office.begin();
  const file = async () => {
    const fileId = await upload(tenantId, users.owner);
    await store.write({ tenantId, fileId, contentType: 'image/jpeg', bytes: bytesOf(fileId) });
    return fileId;
  };
  const [photo, small, done, making] = [await file(), await file(), await file(), await file()];
  const files = [photo, small, done, making];
  await saveAs(office, 'owner', id, {
    answers: [says(SECRET)],
    photos: [{ id: newId(), itemKey: 'damage', fileId: photo, takenAt: null }],
  });
  await saveAs(office, 'owner', id, {
    answers: [says(`${SECRET} again`, { answeredAt: at(2) })],
  });
  await stored(
    tenantId,
    `update tenant.checklist_photos set small_file_id = $3::uuid
      where tenant_id = $1::uuid and checklist_id = $2::uuid`,
    [id, small],
  );
  await stored(
    tenantId,
    `insert into tenant.checklist_reports
       (tenant_id, id, checklist_id, checklist_version, user_id, perm_version, lang, state,
        file_id, expires_at)
     select $1::uuid, n.id, $2::uuid, 3, $3::uuid, 1, 'en', n.state, n.file_id,
            now() + interval '1 day'
       from unnest($4::uuid[], $5::text[], $6::uuid[]) as n(id, state, file_id)`,
    [id, users.owner, [newId(), newId()], ['done', 'making'], [done, making]],
  );
  await stored(
    tenantId,
    `insert into tenant.checklist_reopenings
       (tenant_id, id, checklist_id, checklist_version, reason, reopened_by)
     values ($1::uuid, $3::uuid, $2::uuid, 2, 'A slip', $4::uuid)`,
    [id, newId(), users.owner],
  );
  if (state === 'locked') {
    const report = await file();
    files.push(report);
    await putInState(tenantId, id, 'locked');
    await stored(
      tenantId,
      `update tenant.checklists set report_file_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id, report],
    );
  }
  await stored(
    tenantId,
    `update tenant.file_objects
        set created_at = now() - interval '2 days', uploaded_by = null,
            attached_at = coalesce(attached_at, now())
      where tenant_id = $1::uuid and id = any($2::uuid[])`,
    [files],
  );
  return { id, files };
}
/** The rows of `fullOne`. */
export const FULL = {
  ...{ checklists: 1, subjects: 1, answers: 1, history: 1, photos: 1, reports: 2 },
  reopenings: 1,
};

/** Which of these files the store still has after the next sweep. */
export async function filesAfterSweep(
  { tenantId, db }: SaveOffice,
  files: readonly string[],
): Promise<string[]> {
  await sweepFiles(contextOf('files.sweep', db, undefined));
  const store = objectStore() as ObjectStore;
  const there = await Promise.all(files.map((fileId) => store.stat({ tenantId, fileId })));
  return files.filter((_, n) => there[n] !== null);
}

/** The records a checklist hangs on. */
export const subjectsIn = (tenantId: string, id: string): Promise<Subject[]> =>
  stored(
    tenantId,
    `select type_id::text as "typeId", record_id::text as id from tenant.checklist_subjects
      where tenant_id = $1::uuid and checklist_id = $2::uuid order by type_id, record_id`,
    [id],
  );

/** Sets when a record was deleted: `ago` before now (an SQL interval), or not at all. */
export const deletedAgo = (tenantId: string, { typeId, id }: Subject, ago: string | null) =>
  stored(
    tenantId,
    `update ${testRecordTable()} set deleted_at = now() - $4::text::interval
      where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid`,
    [typeId, id, ago],
  );

/** The details of the audit rows about a checklist, by action. */
export const auditAbout = async (tenantId: string, id: string, action: string) =>
  (
    await stored<{ detail: Record<string, unknown> }>(
      tenantId,
      `select detail from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid and action = $3::text
          and detail ->> 'checklistId' = $2::text order by id`,
      [id, action],
    )
  ).map(({ detail }) => detail);
/** The topics of the events about it that say it went. */
export const goneEvents = async (tenantId: string, id: string) =>
  (
    await stored<{ topic: string }>(
      tenantId,
      `select topic from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid
          and topic in ('checklist.erased', 'checklist.removed')
          and payload = jsonb_build_object('id', $2::text) order by topic`,
      [id],
    )
  ).map(({ topic }) => topic);
/** The rows a restore keeps. */
export const erasuresOf = (tenantId: string, id: string) =>
  stored<{ kind: string; by: string | null; at: Date | string }>(
    tenantId,
    `select kind, by::text as "by", at from tenant.preparation_erasures
      where tenant_id = $1::uuid and key = $2::text order by at`,
    [id],
  );
