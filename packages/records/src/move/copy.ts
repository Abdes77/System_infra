// The copy of a type into its own table while people go on saving (docs/design/part-33.md 2.10):
// `created` to `copying`, the records by keyset, and the records noted meanwhile. Each function does
// one slice within the budget and is called again while it answers `more`.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { tableOf } from '../store/get.ts';
import { TYPE_MOVE_BATCH, TYPE_MOVE_FENCE_MAX_MS } from './constants.ts';
import type { PlacementState } from './decide.ts';
import {
  batchFor,
  changeFenced,
  changeMove,
  liveColumns,
  type MoveApply,
  type MoveContext,
  type MoveOutcome,
  type MovePlacement,
  type MoveSlice,
  type MoveWrite,
  moveSlice,
  pairOf,
  planIsLive,
} from './engine.ts';
import { COPIED, type MoveProgress } from './progress.ts';
import {
  copyAfter,
  copyIds,
  deleteGone,
  findUnfit,
  findUnfitIds,
  type MovePair,
  type UnfitField,
} from './sql.ts';

/** Noted rows of one round of the catch-up, for a type of few columns. */
const CATCH_UP_ROUND = 1_000;

// ---------- the start ----------

const CREATED: readonly PlacementState[] = ['created'];

/** `created` never stood in `copying` for anyone: both steps are in one change (migration 3301). */
const PLAN_MISMATCH: MoveWrite = {
  event: 'changed',
  to: ['copying', 'failed'],
  lastError: { code: 'plan_mismatch' },
  counts: {},
};

/**
 * Deletes up to `limit` rows of the type in its generated table; how many. Up to the last id of the
 * batch and not `id = any(…)`: without fresh statistics the planner may take the list as a filter
 * and compare it with every row of the type. The type is `created` or `cancelled` and its placement
 * locked, so nothing is written below that id meanwhile.
 */
export async function emptyTarget(
  tx: TenantWriteTx,
  pair: MovePair,
  limit: number,
): Promise<number> {
  const table = tableOf(pair.target);
  const rows = await tx.query(
    `delete from ${table} r
      where r.tenant_id = $1::uuid and r.type_id = $2::uuid
        and r.id <= (select b.id
                       from (select o.id from ${table} o
                              where o.tenant_id = $1::uuid and o.type_id = $2::uuid
                              order by o.id limit $3::int) b
                      order by b.id desc limit 1)
     returning r.id`,
    [tx.tenantId, pair.source.id, limit],
  );
  return rows.length;
}

/** The largest number a note can have. */
const LAST_SEQ = '9223372036854775807';

/**
 * Deletes up to `limit` notes of the type, the oldest first, by a range as `emptyTarget` does; how
 * many. Without `upTo` only where no note is needed: before a copy, after a cancel and after the move.
 */
export async function deleteNotes(
  tx: TenantWriteTx,
  typeId: string,
  limit: number,
  upTo = LAST_SEQ,
): Promise<number> {
  const rows = await tx.query(
    `delete from tenant.record_type_move_dirty d
      where d.tenant_id = $1::uuid and d.type_id = $2::uuid
        and d.seq <= (select max(b.seq)
                        from (select o.seq from tenant.record_type_move_dirty o
                               where o.tenant_id = $1::uuid and o.type_id = $2::uuid
                                 and o.seq <= $4::bigint
                               order by o.seq limit $3::int) b)
     returning d.seq`,
    [tx.tenantId, typeId, limit, upTo],
  );
  return rows.length;
}

/** Deletes every note of the type; how many. */
async function deleteAllNotes(tx: TenantWriteTx, typeId: string): Promise<number> {
  const rows = await tx.query(
    `delete from tenant.record_type_move_dirty d
      where d.tenant_id = $1::uuid and d.type_id = $2::uuid
     returning d.seq`,
    [tx.tenantId, typeId],
  );
  return rows.length;
}

/** The records of the type as the job `records.counts` last counted them; never a count here. */
async function countedRecords(tx: TenantReadTx, typeId: string): Promise<number> {
  const [row] = await tx.query<{ n: string }>(
    `select c.live_count::text as n from tenant.record_counts c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid`,
    [tx.tenantId, typeId],
  );
  return row ? Number(row.n) : 0;
}

/** What an earlier try left goes, in batches while writers go on; then nothing is left to write. */
const emptyBatch =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    const live = await liveColumns(tx, ctx.type.id);
    if (!planIsLive(at.plan, live)) return PLAN_MISMATCH;
    const limit = batchFor(live.length, TYPE_MOVE_BATCH);
    const emptied = await emptyTarget(tx, await pairOf(tx, ctx.type, at, live), limit);
    // No note is written while the type is `created`; the many old ones would hold up the fence.
    const notes = await deleteNotes(tx, ctx.type.id, limit);
    if (emptied + notes === 0) return null;
    const progress = { ...at.progress, emptying: true };
    return { event: 'changed', progress, counts: { emptied, notes } };
  };

/** Behind the fence: from its commit on every write of the type is noted. */
const beginCopy =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    if (!planIsLive(at.plan, await liveColumns(tx, ctx.type.id))) return PLAN_MISMATCH;
    const notes = await deleteAllNotes(tx, ctx.type.id);
    const total = await countedRecords(tx, ctx.type.id);
    // Cursors, counts and times of an earlier try say nothing about this one. The answers to staff
    // requests stay, or an old request would count as a new one.
    const { answered, withdrawn } = at.progress;
    const progress: MoveProgress = {
      copied: 0,
      total,
      copiedSeq: '0',
      verifiedSeq: '0',
      emptying: false,
      answered,
      ...(withdrawn ? { withdrawn } : {}),
    };
    return {
      event: 'changed',
      to: ['copying'],
      progress,
      lastError: null,
      copyStarted: true,
      counts: { total, notes },
    };
  };

/**
 * `created` to `copying`: empties the table of what an earlier try left, then changes the state behind
 * the fence. A plan with a column that is not live ends in `failed` instead: a value copied into a
 * column that is not served would look lost.
 */
export function startCopy(ctx: MoveContext): Promise<MoveSlice> {
  return moveSlice(async () => {
    for (;;) {
      if (ctx.budget.expired()) return { more: true };
      const batch = await changeMove(ctx, { name: 'empty', from: CREATED }, emptyBatch(ctx));
      if (batch.at?.state !== 'created') return { more: false };
      if (!batch.wrote) break;
    }
    const fence = await changeFenced(ctx, { name: 'startCopy', from: CREATED }, beginCopy(ctx), {
      maxWaitMs: Math.max(1, Math.min(TYPE_MOVE_FENCE_MAX_MS, ctx.budget.remainingMs())),
    });
    return { more: !fence.granted };
  });
}

// ---------- a value that does not fit ----------

/** The SQLSTATE of an error about a value of a row: of class 22 (data) or 23 (constraints). */
function valueState(error: unknown): string | null {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && /^2[23][0-9A-Z]{3}$/.test(code) ? code : null;
}

/**
 * A batch the database refused for a value that `findUnfit` does not name. The error of the database is
 * left out on purpose, as a cause too: its text and its detail repeat values of the record.
 */
export class MoveCopyError extends Error {
  readonly code = 'MOVE_COPY_REFUSED';
  constructor(
    readonly typeId: string,
    readonly sqlState: string,
  ) {
    super(`a batch of the copy of record type ${typeId} was refused with SQLSTATE ${sqlState}`);
    this.name = 'MoveCopyError';
  }
}

export interface Batch {
  name: string;
  from: readonly PlacementState[];
  /** Copies the batch. */
  copy: MoveApply;
  /** The first value of the same batch that does not fit. */
  unfit(tx: TenantReadTx, at: MovePlacement): Promise<UnfitField | null>;
}

/**
 * One batch in one change. When a value does not fit, nothing of the batch stays, and the placement
 * goes to `failed` with the record and the field in a change of its own. The place is looked for in
 * that change, under the lock: when somebody repaired the value meanwhile, the batch runs once more.
 */
export async function runBatch(ctx: MoveContext, batch: Batch): Promise<MoveOutcome> {
  const { name, from } = batch;
  for (let attempt = 1; ; attempt += 1) {
    let sqlState: string | null;
    try {
      return await changeMove(ctx, { name, from }, batch.copy);
    } catch (error) {
      sqlState = valueState(error);
      if (sqlState === null) throw error;
    }
    const failed = await changeMove(ctx, { name: 'unfit', from }, async (tx, at) => {
      const place = await batch.unfit(tx, at);
      if (!place) return null;
      const { recordId, fieldId } = place;
      return {
        event: 'changed',
        to: ['failed'],
        lastError: { code: 'value_not_castable', recordId, fieldId },
        counts: {},
      };
    });
    if (failed.wrote) return failed;
    if (attempt > 1) throw new MoveCopyError(ctx.type.id, sqlState);
  }
}

// ---------- the copy ----------

export const COPYING: readonly PlacementState[] = ['copying'];

/** The rows of the next batch: where it starts, how many, and the two sides. */
export async function nextBatch(
  ctx: MoveContext,
  tx: TenantReadTx,
  at: MovePlacement,
  base: number,
) {
  const live = await liveColumns(tx, ctx.type.id);
  return { pair: await pairOf(tx, ctx.type, at, live), limit: batchFor(live.length, base) };
}

/** Copies the records of the type by id, soft-deleted ones too, a batch per change. */
export function copySlice(ctx: MoveContext): Promise<MoveSlice> {
  const batch: Batch = {
    name: 'copy',
    from: COPYING,
    copy: async (tx, at): Promise<MoveWrite | null> => {
      const { progress } = at;
      // Copied; or on its way through the check, which must not begin anew.
      if (progress.stage !== undefined) return null;
      const { pair, limit } = await nextBatch(ctx, tx, at, TYPE_MOVE_BATCH);
      const ids = await copyAfter(tx, pair, progress.cursor ?? null, limit);
      const cursor = ids.at(-1);
      // Only no row at all is the end. A record made behind the cursor meanwhile is noted.
      if (cursor === undefined) {
        return { event: 'changed', progress: { ...progress, stage: COPIED }, counts: {} };
      }
      const copied = progress.copied + ids.length;
      return {
        event: 'copied',
        progress: { ...progress, cursor, copied },
        counts: { copied: ids.length },
      };
    },
    unfit: async (tx, at) => {
      const { pair, limit } = await nextBatch(ctx, tx, at, TYPE_MOVE_BATCH);
      return findUnfit(tx, pair, at.progress.cursor ?? null, limit);
    },
  };
  return moveSlice(async () => {
    for (;;) {
      if (ctx.budget.expired()) return { more: true };
      const { wrote, at } = await runBatch(ctx, batch);
      if (!wrote || at?.state !== 'copying' || at.progress.stage === COPIED) return { more: false };
    }
  });
}

// ---------- the catch-up ----------

/** While the type is `ready` its copy is kept right the same way. */
const NOTED: readonly PlacementState[] = ['copying', 'ready'];

/** The ids of the next `limit` notes up to `upTo`, each once, how many notes and the last number. */
export async function nextNotes(
  tx: TenantReadTx,
  typeId: string,
  after: string,
  limit: number,
  upTo = LAST_SEQ,
): Promise<{ ids: string[]; notes: number; last: string | undefined }> {
  const rows = await tx.query<{ seq: string; id: string }>(
    `select d.seq::text as seq, d.id::text as id
       from tenant.record_type_move_dirty d
      where d.tenant_id = $1::uuid and d.type_id = $2::uuid and d.seq > $3::bigint
        and d.seq <= $5::bigint
      order by d.seq limit $4::int`,
    [tx.tenantId, typeId, after, limit, upTo],
  );
  return { ids: [...new Set(rows.map((r) => r.id))], notes: rows.length, last: rows.at(-1)?.seq };
}

/**
 * Copies again what was noted since the copy began, until a round is not full; a record that is gone
 * for good is deleted in the table too. `copiedSeq` is a hint of what is worth copying now and no
 * more: a number is given before its transaction commits, so a smaller one can appear after a larger
 * one was read. The notes stay; what must be complete is decided behind the fence.
 */
export function catchUpSlice(ctx: MoveContext): Promise<MoveSlice> {
  let full = false;
  const round = async (tx: TenantReadTx, at: MovePlacement) => {
    const { pair, limit } = await nextBatch(ctx, tx, at, CATCH_UP_ROUND);
    const noted = await nextNotes(tx, ctx.type.id, at.progress.copiedSeq, limit);
    return { pair, limit, ...noted };
  };
  const batch: Batch = {
    name: 'catchUp',
    from: NOTED,
    copy: async (tx, at) => {
      const { pair, limit, ids, notes, last } = await round(tx, at);
      full = notes === limit;
      if (last === undefined) return null;
      const copied = new Set(await copyIds(tx, pair, ids));
      const gone = ids.filter((id) => !copied.has(id));
      const deleted = gone.length > 0 ? await deleteGone(tx, pair, gone) : [];
      return {
        event: 'copied',
        progress: { ...at.progress, copiedSeq: last },
        counts: { notes, copied: copied.size, deleted: deleted.length },
      };
    },
    unfit: async (tx, at) => {
      const { pair, ids } = await round(tx, at);
      return findUnfitIds(tx, pair, ids);
    },
  };
  return moveSlice(async () => {
    for (;;) {
      if (ctx.budget.expired()) return { more: true };
      const { wrote, at } = await runBatch(ctx, batch);
      if (!wrote || !full || !at || !NOTED.includes(at.state)) return { more: false };
    }
  });
}
