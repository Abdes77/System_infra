// How a kept file becomes an attachment that the ordinary save of a record claims, and back
// (docs/design/part-40-settings.md 4.2).
import type { Actor, TenantDb, TenantWriteTx } from '@erp/db';

/** Turns the clean, unattached kept files of `userId` into attachments; answers how many. */
export async function releaseForAttach(
  _tx: TenantWriteTx,
  _fileIds: string[],
  _userId: string,
): Promise<number> {
  throw new Error('kept-files: not built (TIMPFBS04)');
}

/** Undoes `releaseForAttach` for the files no record claimed. */
export async function takeBack(_db: TenantDb, _actor: Actor, _fileIds: string[]): Promise<void> {
  throw new Error('kept-files: not built (TIMPFBS04)');
}
