// The undo of a load (docs/design/part-40-core.md C19 and 5.6; autobuild/SPEC.md Q40.162, Q40.163,
// Q40.165): what a load created goes again, newest first, with the rights the project's owner has
// now, and only when nobody else wrote the record and nothing points at it; a record it changed gets
// its old values back (`undo-update.ts`). The job is `../jobs/intake-undo.ts`; it calls `undoStep`
// until its slice is over, then `closeUndo`. Its run is made by `startUndo` (`store.ts`) and by
// nothing else. What was kept is listed by `keptRecords`, at the end of this file.
//
// The phases, kept in the cursor of the run:
//
//   settle  every row of the ledger gets its end, oldest run first, so that the links are right;
//   ids     every row still `written` gets an undo id of this run, committed before any write: the
//           mark of the undo's writes needs it (`mark.ts`). An id of an earlier undo is only asked
//           about, never sent again: a restore rewinds the records and not the command log;
//   undo    the rows by `seq` downwards, a page at a time.
//
// Never twice: a write of the undo and the commit that records it are two transactions, and a slice
// may be cut off between them. So a page asks the history first which of its ids were carried out.
//
// Audit entries and events hold ids, codes and numbers: the key of a row may be an e-mail address.
import {
  type JsonObject,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import type { JobContext } from '@erp/jobs';
import {
  ConflictError,
  createRecordStore,
  ForbiddenError,
  isPointedAt,
  type LaterWrite,
  liveAmong,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  ReferencedError,
  versionOfCommand,
  WRITES_SINCE_MAX,
  WRITTEN_BY_MAX,
  writesSince,
} from '@erp/records';
import type { MemberAccess } from '../context.ts';
import { IMPORT_SETTLES_SECONDS } from '../jobs/intake-sweep.ts';
import { commitInSlice } from './collect.ts';
import { CANCELLED_WRITES_MS, moveLinks, settleRun } from './settle.ts';
import {
  change,
  ownRun,
  type RunAtWork,
  type RunCounts,
  runChanged,
  saveCursor,
  touch,
} from './store.ts';
import {
  holdsLocked,
  leftToWrite,
  mayWriteAgain,
  oldValues,
  planOf,
  targetsThere,
  tookBack,
} from './undo-update.ts';

/** The rows of the ledger one commit of the phase `undo` records at most. */
export const UNDO_PAGE_ROWS = 200;
/** How long the undo waits for an import that may still write. */
export const UNDO_WAIT_SECONDS = 30;

/** Why a record stays as it is. */
export type KeptReason =
  | 'gone'
  | 'forbidden'
  | 'rights_changed'
  | 'changed'
  | 'in_use'
  | 'cannot_restore';
type Taken = NonNullable<RunCounts['undo']>;

/** Where the run stands; `seq` and `commandId` are the last row its phase handled. */
type Place = {
  phase: 'settle' | 'ids' | 'undo';
  /** Rows of the ledger that have their end, and all that a write was made for. */
  done: number;
  total: number;
  seq?: number;
  commandId?: string;
};

/** One slice of an undo. */
export interface UndoSlice {
  ctx: JobContext;
  /** The undo itself. */
  runId: string;
  projectId: string;
  /** As whom the undo writes. */
  ownerId: string;
  /** The load it takes back. */
  loadId: string;
  access: MemberAccess;
  /** The owner's store, which refuses a write of a record something points at (`InUse`). */
  store: RecordStore;
  /** Where the slice has come to; every commit moves it. */
  place: Place;
  timeLeft: () => number;
}

/** What a step says: go on, wait, or every row has its end. */
export type UndoStep = 'on' | 'over' | { again: number };

/** Something points at the record: thrown inside the transaction of its delete. */
class InUse extends Error {}
/** Rows without an end turned up while the run was to end. */
export class RowsLeft extends Error {}

type Tx = SqlRunner & { readonly tenantId: string };

/** The load `run` takes back, when it is one of the same project that has ended; else null. */
export async function loadBehind(db: TenantDb, { run }: RunAtWork): Promise<string | null> {
  if (run.undoesRunId === null) return null;
  const [load] = await db.read((tx) =>
    tx.query<{ id: string }>(
      `select id::text as id from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid and project_id = $3::uuid and kind = 'load'
          and state not in ('queued', 'running', 'paused')`,
      [tx.tenantId, run.undoesRunId, run.projectId],
    ),
  );
  return load?.id ?? null;
}

/** The slice of `at`, from where the one before saved it. */
export function undoSlice(
  ctx: JobContext,
  { run, project, cursor }: RunAtWork,
  loadId: string,
  access: MemberAccess,
  timeLeft: () => number,
): UndoSlice {
  const { schema, storeDeps } = access;
  /** The record the store is about to delete: `beforeWrite` is not told. */
  let about: { typeId: string; id: string } | undefined;
  const guarded = createRecordStore({
    ...storeDeps,
    db: ctx.db,
    beforeWrite: async (tx) => {
      if (!about) throw new Error('undo: a write of no record');
      const { typeId, id } = about;
      if (await isPointedAt({ read: (fn) => fn(tx) }, schema, typeId, id)) throw new InUse();
    },
  });
  const remove: RecordStore['remove'] = async (typeId, id, input) => {
    about = { typeId, id };
    await guarded.remove(typeId, id, input);
  };
  return {
    ctx,
    runId: run.id,
    projectId: project.id,
    ownerId: project.ownerUserId,
    loadId,
    access,
    store: { ...guarded, remove },
    place: { phase: 'settle', done: 0, total: 0, ...(cursor as Partial<Place>) },
    timeLeft,
  };
}

/**
 * One commit that does not end the run: what `write` does and the cursor it answers, under the lock
 * of the project. `saveCursor` throws `run_ended` when the run is over: then nothing is recorded.
 */
async function save(
  s: UndoSlice,
  verb: string,
  write: (tx: TenantWriteTx) => Promise<{ place: Place; taken?: Taken }>,
): Promise<void> {
  const ids = { projectId: s.projectId, runId: s.runId };
  const { place } = await commitInSlice(s.ctx, {
    ...change(s.ctx.actor, `run.${verb}`, 'run', s.runId),
    authorize: async () => {},
    apply: async (tx) => {
      await touch(tx, s.projectId);
      const to = await write(tx);
      await saveCursor(tx, { ...ids, cursor: to.place });
      return to;
    },
    audit: ({ taken }) => ({ ...ids, undoesRunId: s.loadId, ...taken }),
    events: () => [runChanged(s.projectId, s.runId, 'running')],
  });
  s.place = place;
}

/** Waits, and says so on the run, so that the sweep does not take it for one that stands still. */
async function wait(s: UndoSlice, seconds: number): Promise<UndoStep> {
  await save(s, 'progress', async (tx) => ({
    place: { ...s.place, ...(await rowsOf(tx, s.loadId)) },
  }));
  return { again: seconds };
}

/** The next piece of work of the run, in one commit. */
export function undoStep(s: UndoSlice): Promise<UndoStep> {
  switch (s.place.phase) {
    case 'settle':
      return settleNext(s);
    case 'ids':
      return giveIds(s);
    case 'undo':
      return takeBack(s);
  }
}

// ---------- 1. settle ----------

/**
 * The oldest ended run of the project with rows without an end, and whether one of its imports may
 * still write them: it is at work, or it was cut off a moment ago (`settleRun` would leave out the
 * rows of the first, and take those of the second for refused).
 */
async function unsettledRun(s: UndoSlice): Promise<{ id: string; waits: boolean } | undefined> {
  const [run] = await s.ctx.db.read((tx) =>
    tx.query<{ id: string; waits: boolean }>(
      `select r.id::text as id,
              bool_or(i.status in ('queued', 'running') or i.status <> 'done'
                and coalesce(i.finished_at, i.created_at)
                      > now() - $3::int * interval '1 second') is true as waits
         from tenant.intake_runs r
         join tenant.intake_writes w on w.tenant_id = r.tenant_id and w.run_id = r.id
          and w.state in ('open', 'handed')
         left join tenant.imports i on i.tenant_id = w.tenant_id and i.id = w.import_id
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid
          and r.state not in ('queued', 'running', 'paused')
        group by r.id, r.created_at
        order by r.created_at, r.id limit 1`,
      [tx.tenantId, s.projectId, IMPORT_SETTLES_SECONDS],
    ),
  );
  return run;
}

/** Older runs first: the link of a row is right only when it was moved in the order of the writes. */
async function settleNext(s: UndoSlice): Promise<UndoStep> {
  const run = await unsettledRun(s);
  if (run?.waits) return wait(s, UNDO_WAIT_SECONDS);
  if (run) {
    const sliceMs = Math.max(0, s.timeLeft());
    const { written, refused } = await settleRun(s.ctx.db, s.ctx.actor, run.id, { sliceMs });
    if (written + refused === 0) return wait(s, UNDO_WAIT_SECONDS);
  }
  await save(s, 'progress', async (tx) => ({
    place: { phase: run ? 'settle' : 'ids', ...(await rowsOf(tx, s.loadId)) },
  }));
  return 'on';
}

// ---------- 2. ids ----------

/** A row of the ledger the undo works on. */
export type UndoRow = {
  commandId: string;
  seq: number;
  action: 'create' | 'update';
  /** The load itself made the record this row changed. */
  madeHere: boolean;
  typeId: string;
  recordId: string;
  /** The row at the source: personal data, for the link and the plan only. */
  sourceObject: string;
  sourceKey: string;
  version: number;
  undoCommandId: string | null;
  /** The version its own link names, when that is a link of this very record. */
  linkVersion: number | null;
};

/**
 * The rows of the load still `written`, after the one the place names: all by `seq` upwards for the
 * phase `ids`, those with an id downwards for the phase `undo`. One that was settled in between has
 * none, and is found at the end (`RowsLeft`).
 */
function writtenRows(s: UndoSlice, order: 'asc' | 'desc', limit: number): Promise<UndoRow[]> {
  const { seq = null, commandId = null } = s.place;
  return s.ctx.db.read((tx) =>
    tx.query<UndoRow & Record<string, unknown>>(
      `select w.command_id::text as "commandId", w.seq::float8 as seq, w.action,
              w.action = 'update' and exists (
                select 1 from tenant.intake_writes c
                 where c.tenant_id = w.tenant_id and c.type_id = w.type_id
                   and c.record_id = w.record_id and c.run_id = w.run_id and c.action = 'create'
              ) as "madeHere",
              w.type_id::text as "typeId", w.record_id::text as "recordId",
              w.source_object as "sourceObject", w.source_key as "sourceKey",
              w.written_version as version, w.undo_command_id::text as "undoCommandId",
              l.record_version as "linkVersion"
         from tenant.intake_writes w
         left join tenant.intake_links l on l.tenant_id = w.tenant_id and l.project_id = $3::uuid
          and l.source_object = w.source_object and l.source_key = w.source_key
          and l.type_id = w.type_id and l.record_id = w.record_id
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and w.state = 'written'
          ${order === 'asc' ? '' : 'and w.undo_command_id is not null'}
          and ($4::bigint is null
               or (w.seq, w.command_id) ${order === 'asc' ? '>' : '<'} ($4::bigint, $5::uuid))
        order by w.seq ${order}, w.command_id ${order} limit $6::int`,
      [tx.tenantId, s.loadId, s.projectId, seq, commandId, limit],
    ),
  );
}

/** The seconds until the last write of an earlier undo of this load is surely over; 0: it is. */
async function earlierUndoWrites(s: UndoSlice): Promise<number> {
  const [last] = await s.ctx.db.read((tx) =>
    tx.query<{ seconds: number | null }>(
      `select ceil(extract(epoch from
                max(finished_at) + $5::int * interval '1 millisecond' - now()))::int as seconds
         from tenant.intake_runs
        where tenant_id = $1::uuid and project_id = $2::uuid and undoes_run_id = $3::uuid
          and id <> $4::uuid`,
      [tx.tenantId, s.projectId, s.loadId, s.runId, CANCELLED_WRITES_MS],
    ),
  );
  return Math.max(0, last?.seconds ?? 0);
}

/** The version the undo id of each row gave its record, by that id: the owner's write with it. */
const undoVersions = (
  tx: Tx,
  s: UndoSlice,
  rows: readonly UndoRow[],
): Promise<Map<string, number>> =>
  versionOfCommand(
    tx,
    rows.flatMap(({ undoCommandId: commandId, typeId, recordId }) =>
      commandId === null ? [] : [{ commandId, typeId, recordId, userId: s.ownerId }],
    ),
  );

/**
 * Which rows had their undo id used, by command id: `done`, the undo carried it out; else the owner
 * wrote the record with that id themselves (`mark.ts`), and the undo finds it changed. The history
 * holds the write in both. A delete is told by the record being gone, an update by its values.
 *
 * The history is read outside of any transaction of the undo: `tookBack` takes a connection of
 * its own.
 */
async function usedIds(
  s: UndoSlice,
  rows: readonly UndoRow[],
): Promise<Map<string, 'done' | 'taken'>> {
  const { db } = s.ctx;
  const made = await db.read((tx) => undoVersions(tx, s, rows));
  const found = rows.filter((r) => made.has(r.undoCommandId ?? ''));
  const there = new Set<string>();
  for (const [typeId, ids] of idsByType(found.filter(({ action }) => action === 'create'))) {
    const live = await liveAmong(db, s.access.schema, typeId, ids);
    for (const id of live) there.add(recordKey({ typeId, recordId: id }));
  }
  const used = new Map<string, 'done' | 'taken'>();
  for (const row of found) {
    const done =
      row.action === 'create'
        ? !there.has(recordKey(row))
        : await tookBack(s, row, made.get(row.undoCommandId ?? '') as number);
    used.set(row.commandId, done ? 'done' : 'taken');
  }
  return used;
}

async function giveIds(s: UndoSlice): Promise<UndoStep> {
  if (s.place.seq === undefined) {
    const seconds = await earlierUndoWrites(s);
    if (seconds > 0) return wait(s, seconds);
  }
  const rows = await writtenRows(s, 'asc', WRITTEN_BY_MAX);
  const last = rows.at(-1);
  // The writes of every earlier undo are over by now.
  const used = await usedIds(s, rows);
  const [recorded, others] = [true, false].map((is) =>
    rows.filter((row) => (used.get(row.commandId) === 'done') === is),
  ) as [UndoRow[], UndoRow[]];
  const ends = recorded.map((row): End => ({ row, reason: null, wrote: true }));
  await save(s, 'give_ids', async (tx) => {
    await record(tx, s, ends);
    await tx.query(
      `update tenant.intake_writes w set undo_command_id = g.undo_id
         from unnest($2::uuid[], $3::uuid[]) as g(command_id, undo_id)
        where w.tenant_id = $1::uuid and w.command_id = g.command_id and w.state = 'written'`,
      [tx.tenantId, others.map((row) => row.commandId), others.map(() => newId())],
    );
    const taken = takenBy(ends);
    if (last && rows.length === WRITTEN_BY_MAX) {
      const { done: before, total } = s.place;
      const { seq, commandId } = last;
      const place = {
        phase: 'ids',
        done: before + recorded.length,
        total,
        seq,
        commandId,
      } as const;
      return { place, taken };
    }
    // What earlier undo runs of the load did counts too.
    await setCounts(tx, s.runId, await takenOf(tx, s.loadId));
    return { place: { phase: 'undo', ...(await rowsOf(tx, s.loadId)) }, taken };
  });
  return 'on';
}

// ---------- 3. undo ----------

type RecordAt = Pick<UndoRow, 'typeId' | 'recordId'>;
const recordKey = ({ typeId, recordId }: RecordAt): string => `${typeId}:${recordId}`;
function idsByType(rows: readonly RecordAt[]): Map<string, string[]> {
  const ids = new Map<string, string[]>();
  for (const { typeId, recordId } of rows) ids.set(typeId, [...(ids.get(typeId) ?? []), recordId]);
  return ids;
}
const knowsType = (s: UndoSlice, typeId: string): boolean =>
  s.access.schema.types.some((type) => type.id === typeId);

/** Those records of `rows` the owner may read now, as they see them. */
async function recordsNow(
  s: UndoSlice,
  rows: readonly RecordAt[],
): Promise<Map<string, RecordRow>> {
  const records = new Map<string, RecordRow>();
  for (const [typeId, ids] of idsByType(rows)) {
    // The store throws for a type that is no longer in the schema.
    if (!knowsType(s, typeId)) continue;
    for (const record of await s.store.getMany(typeId, ids))
      records.set(recordKey({ typeId, recordId: record.id }), record);
  }
  return records;
}

/** The rows before the first one whose record already stands among them: one end a record a page. */
function untilRepeated(rows: readonly UndoRow[]): UndoRow[] {
  const seen = new Set<string>();
  const again = rows.findIndex((row) => seen.size === seen.add(recordKey(row)).size);
  return again === -1 ? [...rows] : rows.slice(0, again);
}

/**
 * The versions of the record the intake itself accounts for beside the row's own: what was taken
 * back, with the write that took it back. Of a record the load created also all else the load wrote
 * into it, and what a later run of the project added to it: that goes with the record.
 */
async function ownVersions(s: UndoSlice, row: UndoRow): Promise<Set<number>> {
  return s.ctx.db.read(async (tx) => {
    const rows = await tx.query<{ version: number | null; undo: string | null; owner: string }>(
      `select w.written_version as version, p.owner_user_id::text as owner,
              case when w.state = 'undone' then w.undo_command_id::text end as undo
         from tenant.intake_writes w
         join tenant.intake_runs r on r.tenant_id = w.tenant_id and r.id = w.run_id
         join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
        where w.tenant_id = $1::uuid and w.type_id = $2::uuid and w.record_id = $3::uuid
          and (w.state = 'undone' or $5 and (w.run_id = $6::uuid
               or w.state = 'written' and r.kind in ('people', 'files') and p.id = $4::uuid))`,
      [
        ...[tx.tenantId, row.typeId, row.recordId, s.projectId],
        ...[row.action === 'create' || row.madeHere, s.loadId],
      ],
    );
    const undone = await versionOfCommand(
      tx,
      rows.flatMap(({ undo, owner }) =>
        undo === null
          ? []
          : [{ commandId: undo, typeId: row.typeId, recordId: row.recordId, userId: owner }],
      ),
    );
    return new Set([...rows.flatMap((r) => r.version ?? []), ...undone.values()]);
  });
}

/**
 * What anybody but the intake wrote into the record after the row's own write, oldest first; null
 * when it was written so often since that the answer would be cut short.
 */
async function othersWrites(s: UndoSlice, row: UndoRow): Promise<LaterWrite[] | null> {
  const later = await writesSince(s.ctx.db, row.typeId, row.recordId, row.version);
  if (later.length >= WRITES_SINCE_MAX) return null;
  // The system numbers old records when a numbered field is added: nobody's work is lost.
  const counted = later.filter((write) => write.cause !== 'number');
  if (counted.length === 0) return [];
  const own = await ownVersions(s, row);
  return counted.filter((write) => !own.has(write.version));
}

/** Whether anybody but the intake wrote a record of the load after it did; `now` is its version. */
async function writtenByOthers(s: UndoSlice, row: UndoRow, now: number): Promise<boolean> {
  // The link is at the record's version only while the intake wrote it last.
  if (row.linkVersion === now) return false;
  return (await othersWrites(s, row))?.length !== 0;
}

/** What a refusal of the store says of the record; anything else is no answer. */
function reasonOf(error: unknown): KeptReason {
  if (error instanceof InUse || error instanceof ReferencedError) return 'in_use';
  if (error instanceof ConflictError) return 'changed';
  if (error instanceof ForbiddenError) return 'forbidden';
  if (error instanceof NotFoundError) return 'gone';
  // A posted document, for one.
  if (error instanceof ValidationError) return 'cannot_restore';
  throw error;
}

/** What became of a row; without a reason it is undone. */
interface End {
  row: UndoRow;
  reason: KeptReason | null;
  /** The undo wrote the record. An update that had nothing to give back is undone without a write. */
  wrote: boolean;
}
type Became = Omit<End, 'row'>;
const kept = (reason: KeptReason): Became => ({ reason, wrote: false });
const WRITTEN: Became = { reason: null, wrote: true };
const AS_IT_WAS: Became = { reason: null, wrote: false };

/**
 * Takes one row back, or says why its record stays. `now` is the record when the page was read: it
 * is never read again, so that the store sees every save since then. Nor is its version the
 * ledger's, which the store refuses after a restore raised the record's.
 */
async function takeRowBack(
  s: UndoSlice,
  row: UndoRow,
  now: RecordRow | undefined,
  plan: IntakePlan | null,
  idTaken: boolean,
): Promise<Became> {
  const { typeId, recordId, action } = row;
  if (now === undefined) return kept('gone');
  if (!(await s.store.allows(typeId, action === 'create' ? 'delete' : 'update', recordId))) {
    // Deleted since the page was read, or not theirs to write: asked alike by `allows`.
    return kept((await recordsNow(s, [row])).size === 0 ? 'gone' : 'forbidden');
  }
  try {
    return action === 'create'
      ? await removeCreated(s, row, now.version)
      : await restoreUpdated(s, row, now, plan, idTaken);
  } catch (error) {
    return kept(reasonOf(error));
  }
}

function idOf({ undoCommandId }: UndoRow): string {
  if (undoCommandId === null) throw new Error('undo: a row without an id');
  return undoCommandId;
}

/** Deletes a record the load created. */
async function removeCreated(s: UndoSlice, row: UndoRow, now: number): Promise<Became> {
  if (await writtenByOthers(s, row, now)) return kept('changed');
  const input = { expectedVersion: now, commandId: idOf(row) };
  await s.store.remove(row.typeId, row.recordId, input);
  return WRITTEN;
}

/**
 * Gives a record its old values back. One the load created itself is judged as a whole, as for its
 * delete: a reference the load put in later stays when anybody wrote the record since.
 *
 * The write goes through the owner's plain store: `s.store` asks who points at the record, which is
 * no matter here. The history comes after `now`, or a save between the two would be overwritten.
 */
async function restoreUpdated(
  s: UndoSlice,
  row: UndoRow,
  now: RecordRow,
  plan: IntakePlan | null,
  idTaken: boolean,
): Promise<Became> {
  const { typeId, recordId } = row;
  if (!mayWriteAgain(s, row, plan)) return kept('rights_changed');
  const old = await oldValues(s, row);
  if (holdsLocked(s, typeId, old)) return kept('rights_changed');
  if (Object.keys(old).length === 0) return AS_IT_WAS;
  // The store would take the owner's own write with this id for the undo's.
  if (idTaken) return kept('changed');
  const later = await othersWrites(s, row);
  if (later === null || (row.madeHere && later.length > 0)) return kept('changed');
  const values = leftToWrite(old, later, now);
  if (values === null) return kept('changed');
  if (Object.keys(values).length === 0) return AS_IT_WAS;
  if (!(await targetsThere(s, typeId, values))) return kept('cannot_restore');
  const input = { values, expectedVersion: now.version, commandId: idOf(row) };
  await s.access.store.update(typeId, recordId, input);
  return WRITTEN;
}

/**
 * Writes the ends into the ledger, and what follows for the links. A record that is gone has none in
 * the project any more, and no row of the load says that it was kept. The link of a record that got
 * its old values goes along with that write, but not over somebody else's: a further undo still sees
 * those. Without hash and time the next import writes the row again.
 */
async function record(tx: TenantWriteTx, s: UndoSlice, ends: readonly End[]): Promise<void> {
  if (ends.length === 0) return;
  await tx.query(
    `update tenant.intake_writes w
        set state = case when g.reason is null then 'undone' else 'kept' end,
            kept_reason = g.reason,
            undo_command_id = case when g.wrote then w.undo_command_id end
       from unnest($2::uuid[], $3::text[], $4::bool[]) as g(command_id, reason, wrote)
      where w.tenant_id = $1::uuid and w.command_id = g.command_id and w.state = 'written'`,
    [
      tx.tenantId,
      ends.map(({ row }) => row.commandId),
      ends.map(({ reason }) => reason),
      ends.map(({ wrote }) => wrote),
    ],
  );
  const undone = ends.filter(({ reason }) => reason === null);
  const gone = undone.map(({ row }) => row).filter(({ action }) => action === 'create');
  const goneIds = [gone.map((r) => r.typeId), gone.map((r) => r.recordId)];
  await tx.query(
    `update tenant.intake_writes w set state = 'undone', kept_reason = null
       from unnest($3::uuid[], $4::uuid[]) as g(type_id, record_id)
      where w.tenant_id = $1::uuid and w.run_id = $2::uuid and w.state = 'kept'
        and w.type_id = g.type_id and w.record_id = g.record_id`,
    [tx.tenantId, s.loadId, ...goneIds],
  );
  await tx.query(
    `delete from tenant.intake_links l
      using unnest($3::uuid[], $4::uuid[]) as g(type_id, record_id)
      where l.tenant_id = $1::uuid and l.project_id = $2::uuid
        and l.type_id = g.type_id and l.record_id = g.record_id`,
    [tx.tenantId, s.projectId, ...goneIds],
  );
  const restored = undone.filter(({ row }) => row.action === 'update');
  const written = restored.filter(({ wrote }) => wrote).map(({ row }) => row);
  const versions = await undoVersions(tx, s, written);
  const byRow = new Map(written.map((r) => [r, versions.get(r.undoCommandId ?? '')]));
  const rows = restored.map(({ row }) => row);
  await moveLinks(tx, s.projectId, rows, (row, link) => {
    if (link?.type_id !== row.typeId || link.record_id !== row.recordId) return undefined;
    const next = link.record_version + 1;
    return {
      ...link,
      ...(byRow.get(row) === next && { record_version: next }),
      content_hash: null,
      source_changed_at: null,
    };
  });
}

/** What a page did, row by row, for its audit entry; the counts of the run are of records. */
function takenBy(ends: readonly End[]): Taken {
  const taken: Taken = { removed: 0, restored: 0, kept: {} };
  for (const { row, reason } of ends) {
    if (reason !== null) taken.kept[reason] = (taken.kept[reason] ?? 0) + 1;
    else taken[row.action === 'create' ? 'removed' : 'restored'] += 1;
  }
  return taken;
}

async function takeBack(s: UndoSlice): Promise<UndoStep> {
  const page = untilRepeated(await writtenRows(s, 'desc', UNDO_PAGE_ROWS));
  if (page.length === 0) return 'over';
  // What a slice that was cut off had carried out is asked before: the store looks for pointers
  // before it knows the id of a delete again, and it knows no id its command log has forgotten.
  const records = await recordsNow(s, page);
  const used = await usedIds(s, page);
  const plan = page.some(({ action }) => action === 'update') ? await planOf(s) : null;
  const ends: End[] = [];
  for (const row of page) {
    const use = used.get(row.commandId);
    const became =
      use === 'done'
        ? WRITTEN
        : await takeRowBack(s, row, records.get(recordKey(row)), plan, use === 'taken');
    ends.push({ row, ...became });
    if (s.ctx.signal.aborted || s.timeLeft() <= 0) break;
  }
  // The write a cut-off slice had under way may have landed since the page was read; its record then
  // looked gone, changed, or taken from the owner.
  const late = await usedIds(
    s,
    ends.filter(({ reason }) => reason !== null).map(({ row }) => row),
  );
  for (const end of ends) if (late.get(end.row.commandId) === 'done') Object.assign(end, WRITTEN);
  const { seq, commandId } = (ends.at(-1) as End).row;
  await save(s, 'take_back', async (tx) => {
    const rows = ends.map(({ row }) => row);
    const before = await takenOf(tx, s.loadId, rows);
    await record(tx, s, ends);
    const after = await takenOf(tx, s.loadId, rows);
    await setCounts(tx, s.runId, await countsAfter(tx, s.runId, before, after));
    const taken = takenBy(ends);
    const { total } = s.place;
    const place: Place = {
      phase: 'undo',
      done: s.place.done + ends.length,
      total,
      seq,
      commandId,
    };
    return { place, taken };
  });
  return 'on';
}

// ---------- numbers ----------

/** The rows of the load a write was made for, or may have been, and those that have their end. */
async function rowsOf(tx: Tx, loadId: string): Promise<{ done: number; total: number }> {
  const [rows] = await tx.query<{ done: number; total: number }>(
    `select count(*) filter (where state in ('undone', 'kept'))::float8 as done,
            count(*)::float8 as total
       from tenant.intake_writes
      where tenant_id = $1::uuid and run_id = $2::uuid and state <> 'refused'`,
    [tx.tenantId, loadId],
  );
  return rows ?? { done: 0, total: 0 };
}

/**
 * What became of the records of the load, or of those of `only`, by its ledger. Each record counts
 * once: as removed, else by the reason of its first row that was kept, else as restored. Beside that
 * `reference_cleared` counts the records that were created and kept, but without a reference to
 * their own table, which the load put in with a write of its own and the undo took out before.
 */
async function takenOf(tx: Tx, loadId: string, only?: readonly RecordAt[]): Promise<Taken> {
  const rows = await tx.query<{
    became: 'removed' | 'restored' | 'kept';
    why: string;
    n: number;
    cleared: number;
  }>(
    `select became, coalesce(why, '') as why, count(*)::float8 as n,
            count(*) filter (where cleared)::float8 as cleared from (
       select case when bool_or(state = 'undone' and action = 'create') then 'removed'
                   when bool_or(state = 'kept') then 'kept' else 'restored' end as became,
              case when not bool_or(state = 'undone' and action = 'create') then
                (array_agg(kept_reason order by seq) filter (where state = 'kept'))[1] end as why,
              bool_or(state = 'kept' and action = 'create')
                and bool_or(state = 'undone' and pass = 2 and undo_command_id is not null)
                as cleared
         from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid and state in ('undone', 'kept')
          ${only ? 'and (type_id, record_id) in (select * from unnest($3::uuid[], $4::uuid[]))' : ''}
        group by type_id, record_id) records
      group by became, why order by became, why`,
    [
      ...[tx.tenantId, loadId],
      ...(only ? [only.map((r) => r.typeId), only.map((r) => r.recordId)] : []),
    ],
  );
  const taken: Taken = { removed: 0, restored: 0, kept: {} };
  let without = 0;
  for (const { became, why, n, cleared } of rows) {
    if (became === 'kept') taken.kept[why] = n;
    else taken[became] = n;
    without += cleared;
  }
  if (without > 0) taken.kept.reference_cleared = without;
  return taken;
}

/**
 * The counts of the run after one more page, whose records counted as `before` and count as `after`.
 * A record may stand in two pages: with the row that changed it, and then with the one that made it.
 */
async function countsAfter(tx: Tx, runId: string, before: Taken, after: Taken): Promise<Taken> {
  const [run] = await tx.query<{ undo: Taken | null }>(
    `select counts->'undo' as undo from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, runId],
  );
  const { removed = 0, restored = 0, kept: was = {} } = run?.undo ?? {};
  const all = { ...was };
  for (const why of new Set([...Object.keys(before.kept), ...Object.keys(after.kept)])) {
    const n = (was[why] ?? 0) + (after.kept[why] ?? 0) - (before.kept[why] ?? 0);
    if (n === 0) delete all[why];
    else all[why] = n;
  }
  return {
    removed: removed + after.removed - before.removed,
    restored: restored + after.restored - before.restored,
    kept: all,
  };
}

const setCounts = (tx: TenantWriteTx, runId: string, undo: Taken) =>
  tx.query(
    `update tenant.intake_runs set counts = counts || $3::jsonb
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, runId, JSON.stringify({ undo } satisfies JsonObject)],
  );

// ---------- 4. the end ----------

/**
 * What the end of an undo that is `done` writes beside the run, in the same transaction, after the
 * run moved: the load is undone, no preview counts any more, and the counts are those of the ledger.
 * `RowsLeft` when a row of the load has no end after all: then nothing ends.
 */
export async function closeUndo(tx: TenantWriteTx, s: UndoSlice): Promise<Taken> {
  const left = await tx.query(
    `select 1 from tenant.intake_writes
      where tenant_id = $1::uuid and run_id = $2::uuid and state in ('open', 'handed', 'written')
      limit 1`,
    [tx.tenantId, s.loadId],
  );
  if (left.length > 0) throw new RowsLeft();
  await tx.query(
    `update tenant.intake_runs set undone_by_run_id = $3::uuid
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, s.loadId, s.runId],
  );
  await tx.query(
    `update tenant.intake_projects set preview_run_id = null
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, s.projectId],
  );
  const taken = await takenOf(tx, s.loadId);
  await setCounts(tx, s.runId, taken);
  return taken;
}

/** Back to the first phase, for the rows that turned up. */
export const startOver = (s: UndoSlice): Promise<void> =>
  save(s, 'progress', async (tx) => ({
    place: { phase: 'settle', ...(await rowsOf(tx, s.loadId)) },
  }));

// ---------- what was kept (`intake.undo.kept`) ----------

/** The records of one page of `keptRecords`, the hidden ones too; `getMany` takes 200. */
export const KEPT_PAGE = 100;

export interface KeptPage {
  kept: { typeId: string; recordId: string; reason: KeptReason }[];
  /** How many more of the page there are, which the reader may not be told of by name. */
  hidden: number;
  nextCursor: string | null;
}

/**
 * Where a page ended: the `seq` of its last row and nothing else, for that row may be of a record the
 * reader must not hear of. In one run every row has a `seq` of its own (design section 3).
 */
function seqOf(cursor: string): string {
  const seq = Buffer.from(cursor, 'base64url').toString('latin1');
  if (!/^\d{1,16}$/.test(seq)) {
    throw new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);
  }
  return seq;
}

/**
 * The records of a load that its undo kept, a page at a time, in the order the load wrote them;
 * `runId` is the load or its undo. A record stands once, with the reason of its first kept row, as in
 * the counts of the run (`takenOf`). `store` is the reader's own and decides what is named: a record
 * that is gone, that they may not read, or whose type is gone only counts.
 */
export async function keptRecords(
  db: TenantDb,
  store: RecordStore,
  userId: string,
  at: { projectId: string; runId: string; cursor?: string | undefined },
): Promise<KeptPage> {
  const run = await ownRun(db, userId, at.projectId, at.runId);
  const after = at.cursor === undefined ? '0' : seqOf(at.cursor);
  const rows = await db.read((tx) =>
    tx.query<{ seq: string; typeId: string; recordId: string; reason: KeptReason }>(
      `select w.seq::text as seq, w.type_id::text as "typeId", w.record_id::text as "recordId",
              w.kept_reason as reason
         from tenant.intake_writes w
        where w.tenant_id = $1::uuid and w.run_id = $2::uuid and w.state = 'kept'
          and w.seq > $3::bigint
          and not exists (
            select 1 from tenant.intake_writes e
             where e.tenant_id = w.tenant_id and e.type_id = w.type_id
               and e.record_id = w.record_id and e.run_id = w.run_id and e.state = 'kept'
               and e.seq < w.seq)
        order by w.seq limit $4::int`,
      [tx.tenantId, run.undoesRunId ?? run.id, after, KEPT_PAGE + 1],
    ),
  );
  const page = rows.slice(0, KEPT_PAGE);
  const readable = new Set<string>();
  for (const [typeId, ids] of idsByType(page)) {
    for (const id of await readableOf(store, typeId, ids)) {
      readable.add(recordKey({ typeId, recordId: id }));
    }
  }
  const kept = page
    .filter((row) => readable.has(recordKey(row)))
    .map(({ typeId, recordId, reason }) => ({ typeId, recordId, reason }));
  const last = page.at(-1);
  return {
    kept,
    hidden: page.length - kept.length,
    nextCursor:
      rows.length > page.length && last ? Buffer.from(last.seq).toString('base64url') : null,
  };
}

/** Those of `ids` the store gives; none of a type its schema does not hold any more. */
async function readableOf(store: RecordStore, typeId: string, ids: string[]): Promise<string[]> {
  try {
    return (await store.getMany(typeId, ids)).map((record) => record.id);
  } catch (error) {
    if (error instanceof NotFoundError) return [];
    throw error;
  }
}
