// How a move ends without a switch, and what is deleted after one (docs/design/part-33.md 2.10, 2.12):
// the cancel, which leaves an empty table; the retry of a failed move; and the cleaning, which deletes
// what a moved type left in the shared tables. Each function does one slice within the budget and is
// called again while it answers `more`.
//
// Two copies of a record exist only while its type moves and until the cleaning, and only the one that is
// not served is deleted here. Until `moved` that is the one in the type's own table, from then on the one
// in the shared table. The state that says which is read under the lock of the placement, in the
// transaction that deletes. A move back begins behind the exclusive records lock of the tenant, which
// that transaction holds shared: the two never meet.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { indexTableOf, jsonRecordTable, tableOf } from '../store/get.ts';
import {
  TYPE_MOVE_BATCH,
  TYPE_MOVE_CLEAN_AFTER_DAYS,
  TYPE_MOVE_COUNT_RANGE,
  TYPE_MOVE_FENCE_MAX_MS,
} from './constants.ts';
import { deleteNotes, emptyTarget } from './copy.ts';
import { answersOf, isNewRequest, type PlacementState } from './decide.ts';
import {
  batchFor,
  changeFenced,
  changeMove,
  liveColumns,
  type MoveApply,
  type MoveContext,
  type MovePlacement,
  type MoveSlice,
  type MoveStage,
  type MoveWrite,
  moveSlice,
  pairOf,
  timeOf,
} from './engine.ts';
import { CLEANING, type MoveProgress } from './progress.ts';

// ---------- the cancel ----------

const CANCELLABLE: readonly PlacementState[] = ['planned', 'created', 'copying', 'ready', 'failed'];
const TOO_LATE: readonly PlacementState[] = ['switching', 'moved', 'reverting'];

/** The emptying of a cancelled type; nothing of the tenant's records is read or written. */
const EMPTYING: MoveStage = { name: 'cancelEmpty', from: ['cancelled'], anyLayout: true };

/** What `cancelMove` answers. */
export interface CancelSlice extends MoveSlice {
  /** The window is open, or the type has moved: nothing was done and the request stays open. */
  tooLate?: true;
}

const later = (a: string | undefined, b: string): string =>
  a !== undefined && Date.parse(a) > Date.parse(b) ? a : b;

/** The first change of a cancel: from its commit on no write of the type is noted or copied. */
const beginCancel =
  (time: Date, code: 'unknown_type' | null): MoveApply =>
  async (_tx, { state, progress }) => {
    // Another run was first, and the type may be planned anew by now. A type that is gone from the
    // configuration is cancelled without a request.
    if (code === null && !isNewRequest(time, progress.answered.cancelAt)) return null;
    const at = time.toISOString();
    const answered = { ...progress.answered, cancelAt: later(progress.answered.cancelAt, at) };
    const closed: MoveProgress = { ...progress, answered, withdrawn: { code, at } };
    // An error of the move that ends here would be shown as the reason of the cancel.
    const lastError = code === null ? null : { code };
    // Not on its way yet: no transition, and nothing to empty.
    if (state === 'flagged') return { event: 'changed', progress: closed, lastError, counts: {} };
    return {
      event: 'changed',
      to: ['cancelled'],
      progress: { ...closed, emptying: true },
      lastError,
      counts: {},
    };
  };

/** One batch of the type's rows in its table, if it has one, and of its notes. */
const emptyBatch =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    if (at.progress.emptying !== true) return null;
    const limit = batchFor((await liveColumns(tx, ctx.type.id)).length, TYPE_MOVE_BATCH);
    const emptied =
      at.table === null ? 0 : await emptyTarget(tx, await pairOf(tx, ctx.type, at, []), limit);
    const notes = await deleteNotes(tx, ctx.type.id, limit);
    return emptied + notes === 0 ? null : { event: 'changed', counts: { emptied, notes } };
  };

/**
 * Behind the fence every write that saw the type on its way has ended, and with it the last note is
 * committed: what is deleted here is the rest.
 */
const endEmptying =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    if (at.progress.emptying !== true) return null;
    const notes = await deleteNotes(tx, ctx.type.id, TYPE_MOVE_BATCH);
    const emptying = notes === TYPE_MOVE_BATCH;
    return { event: 'changed', progress: { ...at.progress, emptying }, counts: { notes } };
  };

/**
 * Ends the move of a type that has not switched, for the cancel given at `at` (a time of the platform
 * row), or with a `code` for a type that is gone from the configuration: `cancelled` at once, then the
 * rows in its table and its notes go. The table, its plan and its column rows stay for a later move. A
 * `flagged` type stays so and is only withdrawn. A type that is `cancelled` already is emptied to the end,
 * whatever `at` says. Works in a tenant of any layout.
 */
export function cancelMove(
  ctx: MoveContext,
  at: Date,
  code: 'unknown_type' | null = null,
): Promise<CancelSlice> {
  const first: MoveStage = {
    name: 'cancel',
    from: ['flagged', ...CANCELLABLE],
    anyLayout: true,
  };
  return moveSlice(async (): Promise<CancelSlice> => {
    const begun = await changeMove(ctx, first, beginCancel(at, code));
    const state = begun.at?.state;
    if (state !== undefined && TOO_LATE.includes(state)) return { more: false, tooLate: true };
    if (state !== 'cancelled' || begun.at?.progress.emptying !== true) return { more: false };
    for (;;) {
      if (ctx.budget.expired()) return { more: true };
      const batch = await changeMove(ctx, EMPTYING, emptyBatch(ctx));
      // Planned anew meanwhile: the copy empties the table before it begins.
      if (batch.at?.state !== 'cancelled') return { more: false };
      if (!batch.wrote) break;
    }
    const end = await changeFenced(ctx, EMPTYING, endEmptying(ctx), {
      maxWaitMs: Math.max(1, Math.min(TYPE_MOVE_FENCE_MAX_MS, ctx.budget.remainingMs())),
    });
    return { more: !end.granted || end.result.at?.progress.emptying === true };
  });
}

// ---------- the retry ----------

/**
 * `failed` to `created` for the retry given at `at`; `startCopy` then empties the table and begins anew.
 * `confirmedAt` is the confirmation on the platform row now: it was given for the move that failed, so
 * the next window needs another one. An open cancel stays open.
 */
export function retryMove(
  ctx: MoveContext,
  at: Date,
  confirmedAt: Date | null | undefined,
): Promise<MoveSlice> {
  return moveSlice(async () => {
    await changeMove(ctx, { name: 'retry', from: ['failed'] }, async (_tx, { progress }) => {
      const { answered, withdrawn, total } = progress;
      if (!isNewRequest(at, answered.retryAt)) return null;
      const now = answersOf({ confirmedAt, retryRequestedAt: at });
      return {
        event: 'changed',
        to: ['created'],
        failedWindows: 0,
        lastError: null,
        // Cursors, counts and times of the failed try say nothing about the next one.
        progress: {
          copied: 0,
          total,
          copiedSeq: '0',
          verifiedSeq: '0',
          answered: { ...answered, confirmedAt: now.confirmedAt, retryAt: now.retryAt },
          ...(withdrawn ? { withdrawn } : {}),
        },
        counts: {},
      };
    });
    return { more: false };
  });
}

// ---------- the cleaning ----------

const MOVED: readonly PlacementState[] = ['moved'];
const DAY_MS = 86_400_000;
const NIL = '00000000-0000-0000-0000-000000000000';

/** The next records the type left in the shared table after a cursor. */
interface Leftover {
  rows: number;
  /** The last of them; null when there is none. */
  last: string | null;
  /** The first one the served table does not hold, or holds in an older version. */
  missing: string | null;
}

async function nextLeftover(
  ctx: MoveContext,
  tx: TenantReadTx,
  at: MovePlacement,
  limit: number,
): Promise<Leftover> {
  // `at.table` is of the row that says `moved`: the table every read of the type goes to.
  const served = tableOf((await pairOf(tx, ctx.type, at, [])).target);
  const [found] = await tx.query<Leftover & Record<string, unknown>>(
    `with part as materialized (
       select r.id, r.version from ${jsonRecordTable()} r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid
          and r.id > coalesce($3::uuid, '${NIL}'::uuid)
        order by r.id limit $4::int
     )
     select (select count(*)::int from part) as rows,
            (select p.id::text from part p order by p.id desc limit 1) as last,
            (select p.id::text from part p
              where (select true from ${served} s
                      where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.id = p.id
                        and s.version >= p.version) is null
              order by p.id limit 1) as missing`,
    [tx.tenantId, ctx.type.id, at.progress.cleanCursor ?? null, limit],
  );
  if (!found) throw new Error('nextLeftover: no answer');
  return found;
}

/** `progress` without what the cleaning keeps in it. */
function withoutCleaning(progress: MoveProgress): MoveProgress {
  const { stage: _, cleanCursor: __, cleanStoppedAt: ___, ...rest } = progress;
  return rest;
}

/** A record would be gone for good: nothing more is deleted, and the next look proves all anew. */
const stopped = (at: MovePlacement, recordId: string, now: Date): MoveWrite => ({
  event: 'changed',
  progress: { ...withoutCleaning(at.progress), cleanStoppedAt: now.toISOString() },
  lastError: { code: 'check_failed', recordId },
  counts: {},
});

/** One range of the proof that runs before the first delete, over every record that is left. */
async function prove(
  ctx: MoveContext,
  tx: TenantReadTx,
  at: MovePlacement,
  now: Date,
): Promise<MoveWrite> {
  const { rows, last, missing } = await nextLeftover(ctx, tx, at, TYPE_MOVE_COUNT_RANGE);
  if (missing !== null) return stopped(at, missing, now);
  const progress = withoutCleaning(at.progress);
  if (last !== null) {
    return {
      event: 'copied',
      progress: { ...progress, cleanCursor: last },
      counts: { proven: rows },
    };
  }
  const ours = (at.lastError as { code?: unknown } | null)?.code === 'check_failed';
  return {
    event: 'changed',
    progress: { ...progress, stage: CLEANING },
    ...(ours ? { lastError: null } : {}),
    counts: {},
  };
}

/** Deletes up to `limit` entries of the type in the shared index, by a range as `emptyTarget`. */
export async function deleteEntries(
  tx: TenantWriteTx,
  typeId: string,
  limit: number,
): Promise<number> {
  const index = indexTableOf();
  const rows = await tx.query(
    `delete from ${index} i
      where i.tenant_id = $1::uuid and i.type_id = $2::uuid
        and (i.record_id, i.field_id) <= (
              select b.record_id, b.field_id
                from (select o.record_id, o.field_id from ${index} o
                       where o.tenant_id = $1::uuid and o.type_id = $2::uuid
                       order by o.record_id, o.field_id limit $3::int) b
               order by b.record_id desc, b.field_id desc limit 1)
     returning i.record_id`,
    [tx.tenantId, typeId, limit],
  );
  return rows.length;
}

/** One batch of the deletes: the records, then their index entries, then the notes, then the end. */
async function deleteBatch(
  ctx: MoveContext,
  tx: TenantWriteTx,
  at: MovePlacement,
  now: Date,
): Promise<MoveWrite> {
  const key = [tx.tenantId, ctx.type.id];
  // Looked at once more in the transaction that deletes them.
  const { last, missing } = await nextLeftover(ctx, tx, at, TYPE_MOVE_BATCH);
  if (missing !== null) return stopped(at, missing, now);
  if (last !== null) {
    // The guard of migration 3302 lets this transaction delete rows of this type, and no other one.
    await tx.query(`select set_config('erp.type_move_clean', $1::uuid::text, true)`, [ctx.type.id]);
    const gone = await tx.query(
      `delete from ${jsonRecordTable()} r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid
          and r.id > coalesce($3::uuid, '${NIL}'::uuid) and r.id <= $4::uuid
       returning r.id`,
      [...key, at.progress.cleanCursor ?? null, last],
    );
    return {
      event: 'copied',
      progress: { ...at.progress, cleanCursor: last },
      counts: { cleaned: gone.length },
    };
  }
  // The state rows first: one that is `ready` says that every entry is there.
  const fields = await tx.query(
    `delete from tenant.record_index_fields s
      where s.tenant_id = $1::uuid and s.type_id = $2::uuid returning s.field_id`,
    key,
  );
  const entries = await deleteEntries(tx, ctx.type.id, TYPE_MOVE_BATCH);
  const notes = await deleteNotes(tx, ctx.type.id, TYPE_MOVE_BATCH);
  const counts = { fields: fields.length, entries, notes };
  if (entries + notes > 0) return { event: 'changed', counts };
  return { event: 'changed', progress: withoutCleaning(at.progress), cleaned: true, counts };
}

const cleanStep =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    if (at.movedAt === null || at.cleanedAt !== null) return null;
    const now = await timeOf(ctx, tx);
    const age = now.getTime() - Date.parse(at.movedAt);
    if (age <= TYPE_MOVE_CLEAN_AFTER_DAYS * DAY_MS) return null;
    return at.progress.stage === CLEANING ? deleteBatch(ctx, tx, at, now) : prove(ctx, tx, at, now);
  };

/**
 * Deletes what a type that moved more than `TYPE_MOVE_CLEAN_AFTER_DAYS` ago left behind: its rows in the
 * shared table, its entries and state rows in the shared index, its notes. First every row left is found
 * in the type's own table with the same or a higher version; one that is not stops the cleaning with
 * `check_failed` and the record, before anything is deleted.
 */
export function cleanMoved(ctx: MoveContext): Promise<MoveSlice> {
  return moveSlice(async () => {
    for (;;) {
      if (ctx.budget.expired()) return { more: true };
      const { wrote, at } = await changeMove(ctx, { name: 'clean', from: MOVED }, cleanStep(ctx));
      if (!wrote || !at || at.cleanedAt !== null) return { more: false };
      if (at.progress.cleanStoppedAt !== undefined) return { more: false };
    }
  });
}
