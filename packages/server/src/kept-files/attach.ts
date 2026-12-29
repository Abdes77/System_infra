// How a kept file becomes an attachment that the ordinary save of a record claims, and back
// (docs/design/part-40-settings.md 4.2): `releaseForAttach` in a change of the caller, then the
// save, then `takeBack` when there was no claim.
//
// A released file and a person's own upload are both a clean `attachment`, and no column tells
// them apart. Their times do: the release writes `created_at` after the scan, an upload is created
// before its scan, and the file of a print output has no `scanned_at`. The condition
// `scanned_at < now()` of the release keeps that sign true for every file it changes: `now()` is
// the start of its transaction, which may be earlier than the verdict it reads.
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { INTAKE_FILE_KIND } from './keep.ts';

/** The kind `claimFiles` of `@erp/records` accepts. */
const ATTACHMENT_KIND = 'attachment';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Turns the clean, unattached kept files of `userId` into attachments, inside the caller's change,
 * which writes the audit row and the event; answers how many. `files.sweep` leaves them alone for
 * 24 hours. A file whose verdict came after this transaction began is not changed: ask again in a
 * new one.
 */
export async function releaseForAttach(
  tx: TenantWriteTx,
  fileIds: string[],
  userId: string,
): Promise<number> {
  const rows = await tx.query(
    `update tenant.file_objects set kind = $4, created_at = now()
      where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = $5
        and uploaded_by = $3::uuid and status = 'clean' and scanned_at < now()
        and deleted_at is null and record_id is null and detached_at is null
      returning id`,
    [tx.tenantId, fileIds.filter((id) => UUID.test(id)), userId, ATTACHMENT_KIND, INTAKE_FILE_KIND],
  );
  return rows.length;
}

/** Thrown inside the change that found no file to take back: nothing is written. */
class NothingToTakeBack extends Error {
  constructor() {
    super('kept-files: no file to take back');
    this.name = 'NothingToTakeBack';
  }
}

/**
 * Undoes `releaseForAttach` for the person's files that no record claimed. The condition stands in
 * the update, so a save that claims a file at the same moment either commits first and keeps it,
 * or finds a kept file and is refused (`unknown_file`).
 */
export async function takeBack(db: TenantDb, actor: Actor, fileIds: string[]): Promise<void> {
  const { userId } = actor;
  if (!userId) throw new TypeError('kept-files: the actor must be a person');
  const ids = fileIds.filter((id) => UUID.test(id));
  if (ids.length === 0) return;
  try {
    await commitChange(db, {
      actor,
      action: 'file.keep.take_back',
      object: { kind: 'file', id: db.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const rows = await tx.query<{ id: string }>(
          `update tenant.file_objects set kind = $4
            where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = $5
              and uploaded_by = $3::uuid and status = 'clean' and created_at > scanned_at
              and deleted_at is null and record_id is null and detached_at is null
            returning id::text as id`,
          [tx.tenantId, ids, userId, INTAKE_FILE_KIND, ATTACHMENT_KIND],
        );
        if (rows.length === 0) throw new NothingToTakeBack();
        return rows.map((r) => r.id);
      },
      audit: (taken) => ({ fileIds: taken }),
      events: (taken) => [{ topic: 'files.kept.taken_back', payload: { fileIds: taken } }],
    });
  } catch (error) {
    if (!(error instanceof NothingToTakeBack)) throw error;
  }
}
