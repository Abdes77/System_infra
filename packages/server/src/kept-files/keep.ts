// Files a job keeps for a person until a record takes them (docs/design/part-40-settings.md 4.2):
// `keepBytes` stores, `scanKept` judges, `dropKept` removes. A kept file has a kind of its own, so
// no procedure lists, serves or attaches it.
import type { Actor, TenantDb } from '@erp/db';

/** The kind of a kept file in `tenant.file_objects`, until `releaseForAttach` changes it. */
export const INTAKE_FILE_KIND = 'intake_file';

export type KeepResult =
  | { ok: true }
  | { ok: false; reason: 'file_type' | 'file_size' | 'empty' | 'taken' };

/** Stores `f.bytes` under the id the caller gives; never replaces bytes that were judged. */
export async function keepBytes(
  _db: TenantDb,
  _actor: Actor,
  _f: { fileId: string; name: string; bytes: Uint8Array },
): Promise<KeepResult> {
  throw new Error('kept-files: not built (TIMPFBS03)');
}

/** The verdict on a kept file; `pending` when it has to be asked for again. */
export async function scanKept(
  _db: TenantDb,
  _actor: Actor,
  _fileId: string,
): Promise<'clean' | 'infected' | 'failed' | 'pending'> {
  throw new Error('kept-files: not built (TIMPFBS03)');
}

/** Marks the person's kept files deleted, then removes their bytes. */
export async function dropKept(_db: TenantDb, _actor: Actor, _fileIds: string[]): Promise<void> {
  throw new Error('kept-files: not built (TIMPFBS03)');
}
