// The way back of a move (docs/design/part-33.md 2.12), an emergency tool of an operator: `pnpm
// db:typemoves revert`. Every record of a `moved` type goes from its own table into the shared one, with
// each write made since the move. It runs as the migrator, which alone may take a placement to
// `reverting` and to `reverted`, and which the guard of migration 3302 lets write the shared table then.
//
// From `reverting` on saves of the type are refused, and reads come from its own table until `reverted`:
// that table stands still while it is copied, and it is never written here. Where a run stopped is in
// `progress`, read under the lock of the placement by every change, so the next run goes on from there.
import { getTenantDb, mirrorAsMigrator, type TenantDb, type TenantWriteTx } from '@erp/db';
import type { RecordTypeDef } from '../contract.ts';
import { jsonRecordTable, tableOf, UUID } from '../store/get.ts';
import { CHECK_ROUNDS } from './check.ts';
import { deleteEntries } from './clean.ts';
import { TYPE_MOVE_BATCH, TYPE_MOVE_CHECK_RANGE } from './constants.ts';
import { deleteNotes, nextBatch } from './copy.ts';
import type { PlacementState } from './decide.ts';
import {
  changeFenced,
  changeMove,
  type MoveApply,
  type MoveContext,
  MoveNotSplitError,
  type MovePlacement,
  type MoveStage,
  type MoveWrite,
  readPlacement,
  timeOf,
} from './engine.ts';
import { CHECKED, CHECKING, type MoveProgress } from './progress.ts';
import { copyBack, differingIds, digestIds, digestRange, type MovePair } from './sql.ts';

export interface RevertOptions {
  tenantId: string;
  typeId: string;
  /** Gets a line per stage: ids and numbers, never a value. */
  log?: (line: string) => void;
  /** How a change is committed, as in `MoveContext`. */
  commit?: MoveContext['commit'];
}

/** The type is in a state no move back begins or goes on from; nothing was changed. */
export class MoveNotRevertibleError extends Error {
  readonly code = 'MOVE_NOT_REVERTIBLE';
  constructor(
    readonly typeId: string,
    /** Null: the type has no placement. */
    readonly state: PlacementState | null,
  ) {
    super(
      state === null
        ? `record type ${typeId} has no placement: it never moved`
        : `record type ${typeId} is in state ${state}: only a moved type is moved back`,
    );
    this.name = 'MoveNotRevertibleError';
  }
}

/** How long both ends wait for the exclusive records lock; writers go on between two attempts. */
const FENCE_WAIT_MS = 60_000;
/** The time one `analyze` may take: nobody waits for it, and a part may hold many tenants. */
const ANALYZE_LIMIT_MS = 300_000;
/** A line of progress after so many records. */
const LOG_EVERY = 100_000;

const BEGIN: MoveStage = { name: 'revert', from: ['moved'] };
const GOING_ON: MoveStage = { name: 'revert', from: ['reverting'] };

/** What stays of `progress`: cursors and times of the move say nothing about the way back. */
const keptOf = ({ answered, withdrawn, total }: MoveProgress): MoveProgress => ({
  copied: 0,
  total,
  copiedSeq: '0',
  verifiedSeq: '0',
  answered,
  ...(withdrawn ? { withdrawn } : {}),
});

// ---------- one change of each stage ----------

/** The next batch of the type's own table, over what the shared one has. */
async function copyStep(
  ctx: MoveContext,
  tx: TenantWriteTx,
  at: MovePlacement,
): Promise<MoveWrite> {
  const { progress } = at;
  const { pair, limit } = await nextBatch(ctx, tx, at, TYPE_MOVE_BATCH);
  const ids = await copyBack(tx, pair, progress.cursor ?? null, limit);
  const cursor = ids.at(-1);
  if (cursor === undefined) {
    const { cursor: _, ...rest } = progress;
    const next = { ...rest, stage: CHECKING, rounds: 0, checkedSource: 0, checkedTarget: 0 };
    return { event: 'changed', progress: next, lastError: null, counts: {} };
  }
  const copied = progress.copied + ids.length;
  return {
    event: 'copied',
    progress: { ...progress, cursor, copied },
    lastError: null,
    counts: { copied: ids.length },
  };
}

/**
 * Deletes the shared rows of the type among `ids` that its own table does not have; how many. The ids
 * stand between the cursor and `last`: without fresh statistics a list alone may be compared with every
 * row of the tenant.
 */
async function deleteLeft(
  tx: TenantWriteTx,
  pair: MovePair,
  ids: readonly string[],
  after: string | null,
  last: string,
): Promise<number> {
  const rows = await tx.query(
    `delete from ${jsonRecordTable()} r
      where r.tenant_id = $1::uuid and r.type_id = $2::uuid
        and r.id > coalesce($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        and r.id <= $4::uuid and r.id = any($5::uuid[])
        and (select true from ${tableOf(pair.target)} s
              where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.id = r.id) is null
     returning r.id`,
    [tx.tenantId, pair.source.id, after, last, ids],
  );
  return rows.length;
}

/**
 * Compares the next range of both tables; one that differs is repaired and looked at anew by the next
 * change. After three repairs that did not help, the record is named and `rounds` begins anew, so a
 * later run tries again.
 */
async function checkStep(
  ctx: MoveContext,
  tx: TenantWriteTx,
  at: MovePlacement,
): Promise<MoveWrite> {
  const { progress } = at;
  const after = progress.checkCursor ?? null;
  const { pair, limit } = await nextBatch(ctx, tx, at, TYPE_MOVE_CHECK_RANGE);
  const { source, target, last } = await digestRange(tx, pair, after, limit);
  const { checkedSource = 0, checkedTarget = 0, rounds = 0 } = progress;
  if (last === null) {
    const { checkCursor: _, ...rest } = progress;
    const next = { ...rest, stage: CHECKED };
    return { event: 'changed', progress: next, lastError: null, counts: {} };
  }
  if (source.rows === target.rows && source.sum === target.sum) {
    return {
      event: 'copied',
      progress: {
        ...progress,
        checkCursor: last,
        rounds: 0,
        checkedSource: checkedSource + source.rows,
        checkedTarget: checkedTarget + target.rows,
      },
      lastError: null,
      counts: { compared: target.rows },
    };
  }
  const differing = await differingIds(tx, pair, after, limit, last);
  const [first] = differing;
  if (first === undefined) throw new Error('a range differs and none of its records does');
  if (rounds >= CHECK_ROUNDS) {
    return {
      event: 'changed',
      progress: { ...progress, rounds: 0 },
      lastError: { code: 'check_failed', recordId: first },
      counts: { differing: differing.length },
    };
  }
  const digests = await digestIds(tx, pair, differing);
  // Deleted for good since the move: the type's own table is the one that is served.
  const left = digests.filter((d) => d.target === null).map((d) => d.id);
  const deleted = left.length > 0 ? await deleteLeft(tx, pair, left, after, last) : 0;
  // The range has at most `limit` rows of the type's own table, the first ones after the cursor.
  const copied =
    left.length < differing.length ? (await copyBack(tx, pair, after, limit)).length : 0;
  return {
    event: 'copied',
    progress: { ...progress, rounds: rounds + 1 },
    lastError: null,
    counts: { differing: differing.length, copied, deleted },
  };
}

/**
 * The type's state rows and entries of the shared index, and its notes: the fill job makes the first
 * two again. The state rows go first: one that is `ready` says that every entry is there.
 */
async function clearStep(ctx: MoveContext, tx: TenantWriteTx): Promise<MoveWrite | null> {
  const fields = await tx.query(
    `delete from tenant.record_index_fields s
      where s.tenant_id = $1::uuid and s.type_id = $2::uuid returning s.field_id`,
    [tx.tenantId, ctx.type.id],
  );
  const entries = await deleteEntries(tx, ctx.type.id, TYPE_MOVE_BATCH);
  const notes = await deleteNotes(tx, ctx.type.id, TYPE_MOVE_BATCH);
  if (fields.length + entries + notes === 0) return null;
  return { event: 'changed', counts: { fields: fields.length, entries, notes } };
}

/** The next change of the way back, by the stage the locked placement is in; null: only its end is left. */
const nextStep =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    if (at.progress.stage === CHECKED) return clearStep(ctx, tx);
    return at.progress.stage === CHECKING ? checkStep(ctx, tx, at) : copyStep(ctx, tx, at);
  };

// ---------- the way back ----------

/**
 * Fresh statistics of the parts of the shared tables that hold the tenant. Without them pages of the
 * index fill took up to 6.7 s of their 10 s (docs/DECISIONS.md, TS10BS15). `analyze` is allowed in a
 * read-only transaction and writes no row of the tenant.
 */
function analyzeParts(db: TenantDb): Promise<void> {
  return db.read(async (tx) => {
    await tx.query(`select set_config('statement_timeout', $1, true)`, [`${ANALYZE_LIMIT_MS}ms`]);
    const parts = await tx.query<{ part: string }>(
      `select format('%I.%I', n.nspname, c.relname) as part
         from pg_catalog.pg_inherits i
         join pg_catalog.pg_class c on c.oid = i.inhrelid
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        cross join lateral regexp_match(pg_get_expr(c.relpartbound, c.oid),
                                        'modulus (\\d+), remainder (\\d+)') m
        where i.inhparent in ('tenant.records_v2'::regclass, 'tenant.record_index_v2'::regclass)
          and satisfies_hash_partition(i.inhparent, m[1]::int, m[2]::int, $1::uuid)
        order by i.inhparent`,
      [tx.tenantId],
    );
    // Names of the catalog, quoted by it.
    for (const { part } of parts) await tx.query(`analyze ${part}`);
  });
}

/** `reverting` to `reverted`. */
const finish =
  (ctx: MoveContext): MoveApply =>
  async (tx, { progress }) => {
    if (progress.stage !== CHECKED) return null;
    const { checkedSource = 0, checkedTarget = 0, answered } = progress;
    // The time of the last request answered, a time of the platform row: the watch does not plan the
    // type again by its size, and any later request is new, whatever the clock of this database says.
    const at = answered.requestedAt ?? (await timeOf(ctx, tx)).toISOString();
    return {
      event: 'changed',
      to: ['reverted'],
      progress: {
        ...keptOf(progress),
        copied: checkedSource,
        total: checkedTarget,
        withdrawn: { code: null, at },
      },
      lastError: null,
      counts: { total: checkedTarget },
    };
  };

/** An error of the database without its text, which can repeat values of a record. */
function withoutValues(error: unknown): unknown {
  if (!(error instanceof Error) || error.name !== 'PostgresError') return error;
  const { code } = error as { code?: unknown };
  return new Error(`the database refused a statement of the move back with SQLSTATE ${code}`);
}

/** The placement of a change that found the type `reverting`; any other state ends the run. */
function stillReverting(typeId: string, at: MovePlacement | null): MovePlacement {
  if (at?.state !== 'reverting') throw new MoveNotRevertibleError(typeId, at?.state ?? null);
  return at;
}

async function run(ctx: MoveContext, log: (line: string) => void): Promise<number> {
  const { db } = ctx;
  const typeId = ctx.type.id;
  const first = await db.read(async (tx) => ({
    split: tx.storage.records === 'split',
    at: await readPlacement(tx, typeId),
  }));
  const state = first.at?.state ?? null;
  if (state !== 'moved' && state !== 'reverting') throw new MoveNotRevertibleError(typeId, state);
  // It would copy into a table this tenant does not read.
  if (!first.split) throw new MoveNotSplitError(db.tenantId);

  if (state === 'moved') {
    const begun = await changeFenced(
      ctx,
      BEGIN,
      async (_tx, { progress }) => ({
        event: 'changed',
        to: ['reverting'],
        progress: keptOf(progress),
        lastError: null,
        counts: {},
      }),
      { maxWaitMs: FENCE_WAIT_MS },
    );
    if (!begun.granted) {
      throw new Error('saves of the workspace held its records lock too long: nothing was changed');
    }
    stillReverting(typeId, begun.result.at);
    log(`record type ${typeId} is moving back: its saves are refused until it is done`);
  } else {
    log(`record type ${typeId} goes on moving back from where it stopped`);
  }

  let [stage, logged] = [first.at?.progress.stage, 0];
  for (;;) {
    const { wrote, at } = await changeMove(ctx, GOING_ON, nextStep(ctx));
    const { progress, lastError } = stillReverting(typeId, at);
    const { recordId } = (lastError ?? {}) as { recordId?: string };
    if (wrote && recordId !== undefined) {
      throw new Error(
        `record ${recordId} still differs after ${CHECK_ROUNDS} repairs: record type ${typeId} stays in ` +
          'state reverting and its saves are refused; once the record is repaired, run the command again',
      );
    }
    if (progress.stage !== stage) {
      if (progress.stage === CHECKING) log(`${progress.copied} record(s) copied back`);
      if (progress.stage === CHECKED) {
        log(`${progress.checkedTarget ?? 0} record(s) are the same in both tables`);
      }
      [stage, logged] = [progress.stage, 0];
    }
    const done = stage === CHECKING ? (progress.checkedTarget ?? 0) : progress.copied;
    if (stage !== CHECKED && done - logged >= LOG_EVERY) {
      log(`  ${done} record(s) ${stage === CHECKING ? 'compared' : 'copied back'} so far`);
      logged = done;
    }
    if (!wrote) break;
  }
  await analyzeParts(db);

  const ended = await changeFenced(ctx, GOING_ON, finish(ctx), { maxWaitMs: FENCE_WAIT_MS });
  if (!ended.granted) {
    throw new Error(
      `saves of the workspace held its records lock too long: record type ${typeId} is copied back but ` +
        'stays in state reverting; run the command again',
    );
  }
  const { at } = ended.result;
  if (at?.state !== 'reverted') throw new MoveNotRevertibleError(typeId, at?.state ?? null);
  return at.progress.total;
}

/**
 * Moves a `moved` type back into the shared record table, or goes on with one that is `reverting`; how
 * many records it has, soft-deleted ones too. Throws, with nothing changed, for a type in any other
 * state (`MoveNotRevertibleError`) and in a tenant that is not `split` (`MoveNotSplitError`). When it
 * throws later the type stays `reverting` and the next call goes on. The type's own table keeps its
 * rows; a later move empties it first. Needs the migrator's URLs in the process environment, and no other;
 * for a tenant in a database only the registry knows also DATABASE_SECRET_KEYS.
 */
export async function revertType(options: RevertOptions): Promise<number> {
  const { tenantId, typeId, log = () => {}, commit } = options;
  if (!UUID.test(tenantId)) throw new TypeError('the tenant id is not a UUID in lower case');
  if (!UUID.test(typeId)) throw new TypeError('the type id is not a UUID in lower case');
  // Without its fields, on purpose: the pair takes every live column from its row and all other values
  // from `extra`, so what comes back does not depend on what is published now.
  const type: RecordTypeDef = { id: typeId, key: 'moved', storage: 'json', fields: [] };
  const ctx: MoveContext = {
    db: getTenantDb(tenantId, 'migrator'),
    type,
    actor: { userId: null, staffId: null, requestId: 'typemoves-revert' },
    budget: { remainingMs: () => FENCE_WAIT_MS, expired: () => false },
    ...(commit ? { commit } : {}),
  };
  let records: number;
  try {
    records = await run(ctx, log);
  } catch (error) {
    throw withoutValues(error);
  }
  let mirrored: boolean;
  try {
    mirrored = await mirrorAsMigrator({ tenantId, typeId });
  } catch {
    throw new Error(
      `record type ${typeId} is back in the shared table, but its platform row could not be written: ` +
        'staff see the old state until the workspace reports it again',
    );
  }
  log(`record type ${typeId} is back in the shared table with ${records} record(s)`);
  if (!mirrored) log('it has no platform row, so none was written');
  return records;
}
