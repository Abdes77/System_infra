// Forgetting one user's personal layer (autobuild/SPEC.md Q47.10): every part's rows and the row of
// `personal_users`, for a person who left 30 days ago (sweep.ts) or who is erased (track T12I). It
// asks no feature, setting or switch, and may be run again at any time.
//
// Rows go in batches until every part reads nothing. Then one last transaction takes the lock of
// the user's row, which every change of a part takes first (`markPersonal`), asks every part once
// more and deletes the row only when nothing is left. So a change committed after the last empty
// reading is deleted too, and one that waits for the lock writes a new row of `personal_users`
// beside its own rows, which the next sweep finds: no row is ever left that nothing leads to.
import {
  type Actor,
  commitChange,
  getTenantDb,
  ownRows,
  type PersonalUser,
  type TenantWriteTx,
} from '@erp/db';
import type { JobContext } from '@erp/jobs';
import { type PersonalBatchId, personalBatch } from './batch.ts';
import { forgetUser } from './makers.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from './parts.ts';

/** More rounds than the limits of one user can need: 20,000 values are 40 batches. */
const MAX_ROUNDS = 1000;

export interface ForgetOptions {
  /** Tests only; default `PERSONAL_PARTS`. */
  parts?: readonly PersonalPartEntry[];
  /** Tests only: runs between a batch that read nothing and the last transaction. */
  beforeLast?: () => Promise<void>;
}

/** How the batches of `forgetBatches` are written. */
interface ForgetRun extends ForgetOptions {
  id: PersonalBatchId;
  commit: JobContext['commit'];
  actor?: Actor;
  /** The time (ms) from which no further batch starts. */
  until?: number;
}

const endless = () => new Error('personal: forgetting a user did not come to an end');

/**
 * One batch: the parts in turn, until one had something. The number of rows it read, all of them
 * deleted; 0 when no part has anything left. A part that deleted another number than it read
 * throws, which rolls the batch back.
 */
async function forgetBatch(
  tx: TenantWriteTx,
  who: PersonalUser,
  parts: readonly PersonalPartEntry[],
): Promise<number> {
  for (const part of parts) {
    const { read, deleted } = await part.forget(tx, who);
    if (read !== deleted) {
      throw new Error(`personal: the part ${part.key} did not delete exactly the rows it read`);
    }
    if (read > 0) return read;
  }
  return 0;
}

/**
 * The last transaction's work: the lock, every part once more, the row. False when a part still had
 * something, which is deleted; there is more to do then. Without a row there is no lock, so a row
 * that appears meanwhile belongs to a change that brought its own rows, and is left to the sweep.
 */
async function forgetLast(
  tx: TenantWriteTx,
  who: PersonalUser,
  parts: readonly PersonalPartEntry[],
): Promise<boolean> {
  const own = ownRows('personal_users', who);
  const locked = await tx.query(
    `select 1 from tenant.personal_users where ${own.text} for update`,
    [...own.params],
  );
  if ((await forgetBatch(tx, who, parts)) > 0) return false;
  if (locked.length === 0) return true;
  const gone = await tx.query(
    `delete from tenant.personal_users where ${own.text} returning 1 as deleted`,
    [...own.params],
  );
  if (gone.length !== 1) throw new Error('personal: the row of a user could not be deleted');
  return true;
}

/**
 * Forgets `who` in short changes of `run.commit`. False when `run.until` passed first: what was
 * deleted stays deleted, and the next call goes on.
 */
export async function forgetBatches(who: PersonalUser, run: ForgetRun): Promise<boolean> {
  const { parts = PERSONAL_PARTS, until = Number.POSITIVE_INFINITY, commit, id, actor } = run;
  const change = <T>(apply: (tx: TenantWriteTx) => Promise<T>) =>
    commit(personalBatch('forget', apply, { id, ...(actor ? { actor } : {}) }));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (Date.now() >= until) return false;
    if ((await change((tx) => forgetBatch(tx, who, parts))) > 0) continue;
    await run.beforeLast?.();
    if (await change((tx) => forgetLast(tx, who, parts))) return true;
  }
  throw endless();
}

/**
 * Deletes everything `userId` made for themselves in `tenantId`, now, in changes of its own; a
 * caller with a transaction open uses `forgetPersonalIn`. Safe to run again: also after a run that
 * was killed or threw, whose finished batches stay deleted. While the workspace moves to another
 * database every batch is refused (`hostingRefusal`), also halfway: the caller repeats the call until it
 * returns, as a job does that throws the refusal on, and only then has the person been erased.
 */
export async function forgetPersonal(
  tenantId: string,
  userId: string,
  options: ForgetOptions = {},
): Promise<void> {
  const who = forgetUser(tenantId, userId);
  const db = getTenantDb(who.tenantId);
  await forgetBatches(who, {
    ...options,
    id: 'erasure',
    commit: (change) => commitChange(db, change),
  });
}

/**
 * The same inside the caller's transaction, all or nothing, without an audit row or an event of its
 * own: for the erasures repeated while a restore swaps a tenant's rows. The lock of the user's row
 * is taken first and held to the end of the transaction. Refuses a user of another tenant.
 */
export async function forgetPersonalIn(
  tx: TenantWriteTx,
  { tenantId, userId }: { tenantId: string; userId: string },
  { parts = PERSONAL_PARTS }: Pick<ForgetOptions, 'parts'> = {},
): Promise<void> {
  const who = forgetUser(tenantId, userId);
  if (who.tenantId !== tx.tenantId.toLowerCase()) {
    throw new Error('forgetPersonalIn: the transaction is not of the tenant');
  }
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (await forgetLast(tx, who, parts)) return;
  }
  throw endless();
}
