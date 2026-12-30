// The full check of a copy before it is `ready`, and what keeps a `ready` copy right
// (docs/design/part-33.md 2.10): every record of both tables is compared by checksum, a difference
// is copied again, and one that stays fails the move and says where.
//
// Everything rests on the line, `progress.verifiedSeq`. Every change noted up to it had committed when
// the line was drawn, so a look that began later saw it; every change after it has a larger number. A
// record that differs is therefore left aside only when it is noted after the line: the next look,
// in the end the one of the window, takes the noted ones. Any other difference is a fault.
//
// The shared table is read by the type as configured, which holds until `switching`. So each
// statement here runs in a change that has locked the placement and seen its state.
import { needsVacuum, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import { jsonRecordTable, tableOf } from '../store/get.ts';
import {
  TYPE_MOVE_CHECK_RANGE,
  TYPE_MOVE_COUNT_RANGE,
  TYPE_MOVE_COUNTS_FRESH_MS,
  TYPE_MOVE_FENCE_MAX_MS,
  TYPE_MOVE_VACUUM_WAIT_MS,
  TYPE_MOVE_WINDOW_ROWS,
} from './constants.ts';
import {
  type Batch,
  COPYING,
  catchUpSlice,
  deleteNotes,
  nextBatch,
  nextNotes,
  runBatch,
} from './copy.ts';
import type { PlacementState } from './decide.ts';
import {
  batchFor,
  changeFenced,
  changeMove,
  type FencedMove,
  liveColumns,
  type MoveContext,
  type MoveError,
  type MovePlacement,
  type MoveSlice,
  type MoveStage,
  type MoveWrite,
  moveSlice,
  timeOf,
} from './engine.ts';
import { CHECKED, CHECKING, COPIED, type MoveProgress } from './progress.ts';
import {
  copyIds,
  deleteGone,
  differingIds,
  digestIds,
  digestRange,
  findUnfitIds,
  type MovePair,
  type RangeDigest,
} from './sql.ts';

const READY: readonly PlacementState[] = ['ready'];
/** How often what differs is copied again before the move fails. */
export const CHECK_ROUNDS = 3;
/**
 * So many notes are read, per record a window may look at, to see whether too many records are noted.
 * More notes than that are worked off however few records they are of: nobody counts them all.
 */
const NOTES_PER_RECORD = 10;

/** The members of `progress` that can be absent. */
type Optional = {
  [K in keyof MoveProgress]-?: undefined extends MoveProgress[K] ? K : never;
}[keyof MoveProgress];
function without(progress: MoveProgress, ...keys: Optional[]): MoveProgress {
  const rest = { ...progress };
  for (const key of keys) delete rest[key];
  return rest;
}

// ---------- the line ----------

/**
 * Hands `write` the line: the largest number a note of the type has, behind the exclusive lock of
 * the tenant. Every write holds that lock shared before it draws its number, so whatever got a
 * smaller one has committed, and whatever comes later gets a larger one. The largest number read
 * without the lock is no such line: numbers are not given in the order of the commits.
 */
export function drawLine(
  ctx: MoveContext,
  stage: MoveStage,
  write: (tx: TenantWriteTx, at: MovePlacement, line: string) => Promise<MoveWrite | null>,
): Promise<FencedMove> {
  return changeFenced(
    ctx,
    stage,
    async (tx, at) => {
      const { copiedSeq, verifiedSeq } = at.progress;
      // With every note deleted the last known number still holds.
      const [row] = await tx.query<{ line: string }>(
        `select greatest(coalesce(max(d.seq), 0), $3::bigint, $4::bigint)::text as line
           from tenant.record_type_move_dirty d
          where d.tenant_id = $1::uuid and d.type_id = $2::uuid`,
        [tx.tenantId, ctx.type.id, copiedSeq, verifiedSeq],
      );
      if (!row) throw new Error('drawLine: no answer');
      return write(tx, at, row.line);
    },
    { maxWaitMs: Math.max(1, Math.min(TYPE_MOVE_FENCE_MAX_MS, ctx.budget.remainingMs())) },
  );
}

/**
 * Those of `ids` that are not noted after `line`. To be asked after the look that found them: what
 * a writer changed before that look is in the notes by now, for both are of one commit.
 */
async function notNoted(
  tx: TenantReadTx,
  typeId: string,
  line: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.query<{ id: string }>(
    `select distinct d.id::text as id from tenant.record_type_move_dirty d
      where d.tenant_id = $1::uuid and d.type_id = $2::uuid and d.seq > $3::bigint
        and d.id = any($4::uuid[])`,
    [tx.tenantId, typeId, line, ids],
  );
  const noted = new Set(rows.map((r) => r.id));
  return ids.filter((id) => !noted.has(id));
}

// ---------- comparing and repairing ----------

/** One look at some records: the ids that are a fault, and what is written when there is none. */
interface Look {
  pair: MovePair;
  faults: string[];
  /** The progress past these records, without `rounds`. */
  past: MoveProgress;
  /** The records compared. */
  compared: number;
}

/**
 * Goes past the records of a look without a fault; else copies the faults again, to be looked at
 * anew in the next change, and after three rounds fails the move with the first of them.
 */
async function settle(tx: TenantWriteTx, at: MovePlacement, look: Look): Promise<MoveWrite> {
  const { pair, faults, past, compared } = look;
  const [first] = faults;
  if (first === undefined) {
    return { event: 'copied', progress: { ...past, rounds: 0 }, counts: { compared } };
  }
  const rounds = at.progress.rounds ?? 0;
  if (rounds >= CHECK_ROUNDS) {
    const place = await findUnfitIds(tx, pair, faults);
    const lastError: MoveError = place
      ? { code: 'value_not_castable', recordId: place.recordId, fieldId: place.fieldId }
      : { code: 'check_failed', recordId: first };
    return { event: 'changed', to: ['failed'], lastError, counts: { differing: faults.length } };
  }
  const copied = new Set(await copyIds(tx, pair, faults));
  const gone = faults.filter((id) => !copied.has(id));
  const deleted = gone.length > 0 ? await deleteGone(tx, pair, gone) : [];
  return {
    event: 'copied',
    progress: { ...at.progress, rounds: rounds + 1 },
    counts: { differing: faults.length, copied: copied.size, deleted: deleted.length },
  };
}

/** A look per change; one that has nothing to look at answers null. */
const comparing = (
  name: string,
  from: readonly PlacementState[],
  lookAt: (tx: TenantReadTx, at: MovePlacement) => Promise<Look | MoveWrite | null>,
): Batch => ({
  name,
  from,
  copy: async (tx, at) => {
    const look = await lookAt(tx, at);
    return look && 'pair' in look ? settle(tx, at, look) : look;
  },
  // The database refused a value while a fault was copied again.
  unfit: async (tx, at) => {
    const look = await lookAt(tx, at);
    if (!look || !('pair' in look) || look.faults.length === 0) return null;
    return findUnfitIds(tx, look.pair, look.faults);
  },
});

/** The next range of both tables after `after`, in one snapshot, and what in it is a fault. */
async function compareRange(
  ctx: MoveContext,
  tx: TenantReadTx,
  at: MovePlacement,
  after: string | null,
): Promise<{ pair: MovePair; range: RangeDigest; faults: string[]; compared: number }> {
  const { pair, limit } = await nextBatch(ctx, tx, at, TYPE_MOVE_CHECK_RANGE);
  const range = await digestRange(tx, pair, after, limit);
  const { source, target, last } = range;
  const same = source.rows === target.rows && source.sum === target.sum;
  const differing = same ? [] : await differingIds(tx, pair, after, limit, last);
  const faults = await notNoted(tx, ctx.type.id, at.progress.verifiedSeq, differing);
  return { pair, range, faults, compared: Math.max(source.rows, target.rows) };
}

/** Runs `batch` change after change until it has nothing to do; false when the budget ended first. */
async function runThrough(ctx: MoveContext, batch: Batch): Promise<boolean> {
  for (;;) {
    if (ctx.budget.expired()) return false;
    const { wrote, at } = await runBatch(ctx, batch);
    if (!wrote || !at || !batch.from.includes(at.state)) return true;
  }
}

// ---------- the full check ----------

/**
 * Begins the full check of a copied type: draws the line and asks for the vacuum of the table, which
 * the generated phase does while the check goes on. To be called when the catch-up is done.
 */
export function startCheck(ctx: MoveContext): Promise<MoveSlice> {
  return moveSlice(async () => {
    const drawn = await drawLine(
      ctx,
      { name: 'startCheck', from: COPYING },
      async (tx, at, line) => {
        if (at.progress.stage !== COPIED) return null;
        const progress: MoveProgress = {
          ...without(at.progress, 'checkCursor'),
          stage: CHECKING,
          verifiedSeq: line,
          rounds: 0,
          checkedSource: 0,
          checkedTarget: 0,
          vacuumAskedAt: (await timeOf(ctx, tx)).toISOString(),
        };
        return { event: 'changed', progress, counts: {} };
      },
    );
    return { more: !drawn.granted };
  });
}

/** Compares every record of both tables, a range of ids per change. */
export function checkSlice(ctx: MoveContext): Promise<MoveSlice> {
  const batch = comparing('check', COPYING, async (tx, at) => {
    const { progress } = at;
    if (progress.stage !== CHECKING) return null;
    const { range, ...seen } = await compareRange(ctx, tx, at, progress.checkCursor ?? null);
    // Only no row on either side is the end. A record made behind the cursor meanwhile is noted.
    if (range.last === null) {
      return { event: 'changed', progress: { ...progress, stage: CHECKED }, counts: {} };
    }
    const past = {
      ...progress,
      checkCursor: range.last,
      checkedSource: (progress.checkedSource ?? 0) + range.source.rows,
      checkedTarget: (progress.checkedTarget ?? 0) + range.target.rows,
    };
    return { ...seen, past };
  });
  return moveSlice(async () => ({ more: !(await runThrough(ctx, batch)) }));
}

/**
 * `copying` to `ready` once every range was compared and the table is vacuumed and analyzed since the
 * copy began. Until then the type waits, with nothing left to do at once; after three hours its
 * placement says so.
 */
export function finishCheck(ctx: MoveContext): Promise<MoveSlice> {
  return moveSlice(async () => {
    const finish = async (tx: TenantWriteTx, at: MovePlacement): Promise<MoveWrite | null> => {
      const { progress, lastError, table } = at;
      if (progress.stage !== CHECKED || table === null) return null;
      const waits = (lastError as { code?: unknown } | null)?.code === 'vacuum_waiting';
      if (await needsVacuum(tx, table, at.copyStartedAt)) {
        const now = await timeOf(ctx, tx);
        if (progress.vacuumAskedAt === undefined) {
          const asked = { ...progress, vacuumAskedAt: now.toISOString() };
          return { event: 'changed', progress: asked, counts: {} };
        }
        const waited = now.getTime() - Date.parse(progress.vacuumAskedAt);
        if (waits || waited < TYPE_MOVE_VACUUM_WAIT_MS) return null;
        return { event: 'changed', lastError: { code: 'vacuum_waiting' }, counts: {} };
      }
      const { checkedSource: total = 0, checkedTarget: copied = 0 } = progress;
      return {
        event: 'changed',
        to: ['ready'],
        ready: true,
        progress: {
          ...without(
            progress,
            'checkCursor',
            'checkedSource',
            'checkedTarget',
            'rounds',
            'vacuumAskedAt',
          ),
          total,
          copied,
        },
        ...(waits ? { lastError: null } : {}),
        counts: { total, copied },
      };
    };
    await changeMove(ctx, { name: 'finishCheck', from: COPYING }, finish);
    return { more: false };
  });
}

// ---------- keeping ready ----------

/** Whether more records are noted after the line than a window may look at. */
export async function tooManyNoted(
  tx: TenantReadTx,
  typeId: string,
  line: string,
  most: number,
): Promise<boolean> {
  const notes = most * NOTES_PER_RECORD;
  const [row] = await tx.query<{ notes: number; ids: number }>(
    `with noted as materialized (
       select d.id from tenant.record_type_move_dirty d
        where d.tenant_id = $1::uuid and d.type_id = $2::uuid and d.seq > $3::bigint
        order by d.seq limit $4::int
     )
     select count(*)::int as notes, count(distinct n.id)::int as ids from noted n`,
    [tx.tenantId, typeId, line, notes + 1],
  );
  return row !== undefined && (row.ids > most || row.notes > notes);
}

/** Compares the records noted between the two lines, some notes per change. */
const compareNoted = (ctx: MoveContext): Batch =>
  comparing('keepReady', READY, async (tx, at) => {
    const { progress } = at;
    const { lineSeq } = progress;
    if (lineSeq === undefined) return null;
    const { pair, limit } = await nextBatch(ctx, tx, at, TYPE_MOVE_CHECK_RANGE);
    const from = progress.lineCursor ?? progress.verifiedSeq;
    const { ids, last } = await nextNotes(tx, ctx.type.id, from, limit, lineSeq);
    if (last === undefined) {
      const kept = { ...without(progress, 'lineSeq', 'lineCursor'), verifiedSeq: lineSeq };
      return { event: 'changed', progress: { ...kept, clearing: true }, counts: {} };
    }
    const rows = await digestIds(tx, pair, ids);
    const differing = rows.filter((r) => r.source !== r.target).map((r) => r.id);
    const faults = await notNoted(tx, ctx.type.id, lineSeq, differing);
    return { pair, faults, past: { ...progress, lineCursor: last }, compared: ids.length };
  });

/** Deletes the notes up to the line, which say nothing any more. */
const clearNotes = (ctx: MoveContext): Batch => ({
  name: 'clearNotes',
  from: READY,
  copy: async (tx, { progress }) => {
    if (!progress.clearing) return null;
    const notes = await deleteNotes(tx, ctx.type.id, TYPE_MOVE_WINDOW_ROWS, progress.verifiedSeq);
    const done = notes < TYPE_MOVE_WINDOW_ROWS;
    return {
      event: 'changed',
      ...(done ? { progress: without(progress, 'clearing') } : {}),
      counts: { notes },
    };
  },
  unfit: async () => null,
});

/**
 * Keeps the copy of a `ready` type right: a catch-up, and once more records are noted than a window
 * may look at, a new line up to which they are compared, repaired and their notes deleted.
 */
export function keepReady(ctx: MoveContext): Promise<MoveSlice> {
  return moveSlice(async () => {
    for (;;) {
      const caught = await catchUpSlice(ctx);
      if (caught.more) return caught;
      for (const batch of [compareNoted(ctx), clearNotes(ctx)]) {
        if (!(await runThrough(ctx, batch))) return { more: true };
      }
      let many = false;
      await changeMove(ctx, { name: 'keepReady', from: READY }, async (tx, at) => {
        const live = await liveColumns(tx, ctx.type.id);
        const most = batchFor(live.length, TYPE_MOVE_WINDOW_ROWS);
        many = await tooManyNoted(tx, ctx.type.id, at.progress.verifiedSeq, most);
        return null;
      });
      if (!many) return { more: false };
      if (ctx.budget.expired()) return { more: true };
      const stage = { name: 'drawLine', from: READY };
      const drawn = await drawLine(ctx, stage, async (_tx, at, lineSeq) => {
        // Another run has drawn it.
        if (at.progress.lineSeq !== undefined) return null;
        const progress = { ...without(at.progress, 'lineCursor'), lineSeq, rounds: 0 };
        return { event: 'changed', progress, counts: {} };
      });
      if (!drawn.granted) return { more: true };
      // No longer `ready`: nothing to keep.
      if (drawn.result.at?.state !== 'ready') return { more: false };
    }
  });
}

// ---------- the counts before a window ----------

interface SideCount {
  all: number;
  live: number;
}

/**
 * The rows of the next ids after the cursor on each side, all and live, without those noted after
 * the line; one statement, so both sides and the notes are of one moment. `last` as `digestRange`.
 */
export async function countRange(
  tx: TenantReadTx,
  pair: MovePair,
  after: string | null,
  line: string,
): Promise<{ last: string | null; source: SideCount; target: SideCount }> {
  const rows = (table: string) => `select r.id, r.deleted_at is null as live
      from ${table} r
     where r.tenant_id = $1::uuid and r.type_id = $2::uuid
       and r.id > coalesce($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
     order by r.id limit $4::int`;
  // Each side has its own first ids, so it has every one up to the last id of both together.
  // `not in` asks a hash of the noted ids. With `not exists` the planner, which without fresh
  // statistics expects one note, compared every row with every note: 2.8 s for 5,000 of them.
  const counted = (side: string) => `(select jsonb_build_object('all', count(*),
           'live', count(*) filter (where x.live))
      from ${side} x
     where x.id <= (select e.id from edge e)
       and x.id not in (select n.id from noted n)) as ${side}`;
  const [row] = await tx.query<{ last: string | null; source: SideCount; target: SideCount }>(
    `with source as materialized (${rows(jsonRecordTable())}
     ), target as materialized (${rows(tableOf(pair.target))}
     ), noted as materialized (
       select distinct d.id from tenant.record_type_move_dirty d
        where d.tenant_id = $1::uuid and d.type_id = $2::uuid and d.seq > $5::bigint
     ), edge as materialized (
       select u.id from (
         select b.id from (select s.id from source s union select t.id from target t) b
          order by b.id limit $4::int) u
        order by u.id desc limit 1
     )
     select (select e.id::text from edge e) as last, ${counted('source')}, ${counted('target')}`,
    [tx.tenantId, pair.source.id, after, TYPE_MOVE_COUNT_RANGE, line],
  );
  if (!row) throw new Error('countRange: no answer');
  return row;
}

/** Whether the rows were counted at most ten minutes ago: only then a window may open. */
export function countsAreFresh(progress: MoveProgress, now: Date): boolean {
  if (progress.countedAt === undefined) return false;
  return now.getTime() - Date.parse(progress.countedAt) <= TYPE_MOVE_COUNTS_FRESH_MS;
}

/**
 * Counts the rows of a `ready` type on both sides before its window, range by range; one that
 * differs is compared by checksum and repaired. A window that counted them itself would be as long
 * as the type is large. Nothing to do while the counts are fresh.
 */
export function countSlice(ctx: MoveContext): Promise<MoveSlice> {
  const batch = comparing('count', READY, async (tx, at) => {
    const { progress } = at;
    if (progress.countedAt !== undefined) {
      if (countsAreFresh(progress, await timeOf(ctx, tx))) return null;
      const anew = without(progress, 'countedAt', 'countCursor', 'countUntil');
      return { event: 'changed', progress: { ...anew, rounds: 0 }, counts: {} };
    }
    const after = progress.countCursor ?? null;
    const until = progress.countUntil;
    if (until !== undefined) {
      const { range, ...seen } = await compareRange(ctx, tx, at, after);
      const past = { ...progress, countCursor: range.last ?? until };
      // Ids are written in one form, whose order as text is that of the ids.
      const through = past.countCursor >= until;
      return { ...seen, past: through ? without(past, 'countUntil') : past };
    }
    const { pair } = await nextBatch(ctx, tx, at, TYPE_MOVE_COUNT_RANGE);
    const { last, source, target } = await countRange(tx, pair, after, progress.verifiedSeq);
    if (last === null) {
      const countedAt = (await timeOf(ctx, tx)).toISOString();
      const done = { ...without(progress, 'countCursor'), countedAt };
      return { event: 'changed', progress: done, counts: {} };
    }
    const same = source.all === target.all && source.live === target.live;
    const next = same ? { countCursor: last } : { countUntil: last, rounds: 0 };
    const counts = { counted: Math.max(source.all, target.all) };
    return { event: 'copied', progress: { ...progress, ...next }, counts };
  });
  return moveSlice(async () => ({ more: !(await runThrough(ctx, batch)) }));
}
