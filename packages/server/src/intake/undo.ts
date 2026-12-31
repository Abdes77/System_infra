// The undo of a load (docs/design/part-40-core.md C19 and 5.6; autobuild/SPEC.md Q40.162, Q40.165):
// what a load created goes again, newest first, with the rights the project's owner has now, and
// only when nobody else wrote the record and nothing points at it. The job is
// `../jobs/intake-undo.ts`; it calls `undoStep` until its slice is over, then `closeUndo`.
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
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import {
  ConflictError,
  createRecordStore,
  ForbiddenError,
  isPointedAt,
  liveAmong,
  NotFoundError,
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
import { CANCELLED_WRITES_MS, settleRun } from './settle.ts';
import { change, type RunAtWork, type RunCounts, runChanged, saveCursor, touch } from './store.ts';

/** The rows of the ledger one commit of the phase `undo` records at most. */
export const UNDO_PAGE_ROWS = 200;
/** How long the undo waits for an import that may still write. */
export const UNDO_WAIT_SECONDS = 30;

/** Why a record stays as it is. */
export type KeptReason = 'gone' | 'forbidden' | 'changed' | 'in_use' | 'cannot_restore';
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

/** What a step says: go on, wait, every row has its end, or the run cannot go on. */
export type UndoStep = 'on' | 'over' | { again: number } | { failed: string };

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
type UndoRow = {
  commandId: string;
  seq: number;
  typeId: string;
  recordId: string;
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
      `select w.command_id::text as "commandId", w.seq::float8 as seq, w.type_id::text as "typeId",
              w.record_id::text as "recordId", w.written_version as version,
              w.undo_command_id::text as "undoCommandId", l.record_version as "linkVersion"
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

/** Whether the load changed records that were there before it, which this code cannot take back. */
async function hasUpdates(s: UndoSlice): Promise<boolean> {
  const rows = await s.ctx.db.read((tx) =>
    tx.query(
      `select 1 from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid and state = 'written'
          and action is distinct from 'create' limit 1`,
      [tx.tenantId, s.loadId],
    ),
  );
  return rows.length > 0;
}

/**
 * The rows whose undo id was carried out, by command id: the history holds a write of the owner
 * with it, and the record is gone. The owner may have written the record with that id themselves
 * (`mark.ts`); such a record is still there, and the undo finds it changed.
 */
async function carriedOut(
  tx: TenantReadTx | TenantWriteTx,
  s: UndoSlice,
  rows: readonly UndoRow[],
): Promise<Set<string>> {
  const asked = rows.flatMap(({ undoCommandId: commandId, typeId, recordId }) =>
    commandId === null ? [] : [{ commandId, typeId, recordId, userId: s.ownerId }],
  );
  const made = await versionOfCommand(tx, asked);
  const found = rows.filter((r) => r.undoCommandId !== null && made.has(r.undoCommandId));
  const there = new Set<string>();
  for (const [typeId, ids] of idsByType(found)) {
    const live = await liveAmong({ read: (fn) => fn(tx) }, s.access.schema, typeId, ids);
    for (const id of live) there.add(recordKey({ typeId, recordId: id }));
  }
  return new Set(found.filter((r) => !there.has(recordKey(r))).map((r) => r.commandId));
}

async function giveIds(s: UndoSlice): Promise<UndoStep> {
  if (s.place.seq === undefined) {
    const seconds = await earlierUndoWrites(s);
    if (seconds > 0) return wait(s, seconds);
    if (await hasUpdates(s)) return { failed: 'internal' };
  }
  const rows = await writtenRows(s, 'asc', WRITTEN_BY_MAX);
  const last = rows.at(-1);
  await save(s, 'give_ids', async (tx) => {
    const done = await carriedOut(tx, s, rows);
    const [recorded, others] = [true, false].map((is) =>
      rows.filter((row) => done.has(row.commandId) === is),
    ) as [UndoRow[], UndoRow[]];
    await record(
      tx,
      s,
      recorded.map((row) => ({ row, reason: null })),
    );
    await tx.query(
      `update tenant.intake_writes w set undo_command_id = g.undo_id
         from unnest($2::uuid[], $3::uuid[]) as g(command_id, undo_id)
        where w.tenant_id = $1::uuid and w.command_id = g.command_id and w.state = 'written'`,
      [tx.tenantId, others.map((row) => row.commandId), others.map(() => newId())],
    );
    const taken = { removed: recorded.length, restored: 0, kept: {} };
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

/** The versions of those records of `rows` the owner may read now. */
async function versionsNow(s: UndoSlice, rows: readonly RecordAt[]): Promise<Map<string, number>> {
  const versions = new Map<string, number>();
  for (const [typeId, ids] of idsByType(rows)) {
    // The store throws for a type that is no longer in the schema.
    if (!knowsType(s, typeId)) continue;
    for (const { id, version } of await s.store.getMany(typeId, ids))
      versions.set(recordKey({ typeId, recordId: id }), version);
  }
  return versions;
}

/** The rows before the first one whose record already stands among them: one end a record a page. */
function untilRepeated(rows: readonly UndoRow[]): UndoRow[] {
  const seen = new Set<string>();
  const again = rows.findIndex((row) => seen.size === seen.add(recordKey(row)).size);
  return again === -1 ? [...rows] : rows.slice(0, again);
}

/**
 * The versions of the record the intake itself accounts for beside the row's own: what was taken
 * back, with the write that took it back, and what a later run of the project added to the record.
 */
async function ownVersions(s: UndoSlice, row: RecordAt): Promise<Set<number>> {
  return s.ctx.db.read(async (tx) => {
    const rows = await tx.query<{ version: number | null; undo: string | null; owner: string }>(
      `select w.written_version as version, p.owner_user_id::text as owner,
              case when w.state = 'undone' then w.undo_command_id::text end as undo
         from tenant.intake_writes w
         join tenant.intake_runs r on r.tenant_id = w.tenant_id and r.id = w.run_id
         join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
        where w.tenant_id = $1::uuid and w.type_id = $2::uuid and w.record_id = $3::uuid
          and (w.state = 'undone'
               or w.state = 'written' and r.kind in ('people', 'files') and p.id = $4::uuid)`,
      [tx.tenantId, row.typeId, row.recordId, s.projectId],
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

/** Whether anybody but the intake wrote the record after the load did; `now` is its version. */
async function writtenByOthers(s: UndoSlice, row: UndoRow, now: number): Promise<boolean> {
  // The link is at the record's version only while the intake wrote it last.
  if (row.linkVersion === now) return false;
  const later = await writesSince(s.ctx.db, row.typeId, row.recordId, row.version);
  if (later.length >= WRITES_SINCE_MAX) return true;
  // The system numbers old records when a numbered field is added: nobody's work is lost.
  const counted = later.filter((write) => write.cause !== 'number');
  if (counted.length === 0) return false;
  const own = await ownVersions(s, row);
  return counted.some((write) => !own.has(write.version));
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

/**
 * Deletes a record the load created, and answers null, or why it stays. `now` is its version when
 * the page was read: it is never read again, so that a save since then is a conflict. Nor is it
 * the ledger's, which the store refuses after a restore raised the record's.
 */
async function removeCreated(
  s: UndoSlice,
  row: UndoRow,
  now: number | undefined,
): Promise<KeptReason | null> {
  const { typeId, recordId } = row;
  if (row.undoCommandId === null) throw new Error('undo: a row without an id');
  if (now === undefined) return 'gone';
  if (!(await s.store.allows(typeId, 'delete', recordId))) {
    // Deleted since the page was read, or not theirs to delete: asked alike by `allows`.
    return (await versionsNow(s, [row])).size === 0 ? 'gone' : 'forbidden';
  }
  if (await writtenByOthers(s, row, now)) return 'changed';
  try {
    const input = { expectedVersion: now, commandId: row.undoCommandId };
    await s.store.remove(typeId, recordId, input);
    return null;
  } catch (error) {
    return reasonOf(error);
  }
}

/** What became of a row; without a reason it is undone. */
interface End {
  row: UndoRow;
  reason: KeptReason | null;
}

/** Writes the ends into the ledger. A record that is gone has no link in the project any more. */
async function record(tx: TenantWriteTx, s: UndoSlice, ends: readonly End[]): Promise<void> {
  if (ends.length === 0) return;
  await tx.query(
    `update tenant.intake_writes w
        set state = case when g.reason is null then 'undone' else 'kept' end,
            kept_reason = g.reason,
            undo_command_id = case when g.reason is null then w.undo_command_id end
       from unnest($2::uuid[], $3::text[]) as g(command_id, reason)
      where w.tenant_id = $1::uuid and w.command_id = g.command_id and w.state = 'written'`,
    [tx.tenantId, ends.map(({ row }) => row.commandId), ends.map(({ reason }) => reason)],
  );
  const gone = ends.filter(({ reason }) => reason === null).map(({ row }) => row);
  await tx.query(
    `delete from tenant.intake_links l
      using unnest($3::uuid[], $4::uuid[]) as g(type_id, record_id)
      where l.tenant_id = $1::uuid and l.project_id = $2::uuid
        and l.type_id = g.type_id and l.record_id = g.record_id`,
    [tx.tenantId, s.projectId, gone.map((r) => r.typeId), gone.map((r) => r.recordId)],
  );
}

async function takeBack(s: UndoSlice): Promise<UndoStep> {
  const page = untilRepeated(await writtenRows(s, 'desc', UNDO_PAGE_ROWS));
  if (page.length === 0) return 'over';
  // The store looks for pointers before it knows the id again, so what a slice that was cut off had
  // carried out is asked before.
  const versions = await versionsNow(s, page);
  const done = await s.ctx.db.read((tx) => carriedOut(tx, s, page));
  const ends: End[] = [];
  for (const row of page) {
    const reason = done.has(row.commandId)
      ? null
      : await removeCreated(s, row, versions.get(recordKey(row)));
    ends.push({ row, reason });
    if (s.ctx.signal.aborted || s.timeLeft() <= 0) break;
  }
  const { seq, commandId } = (ends.at(-1) as End).row;
  await save(s, 'take_back', async (tx) => {
    // The delete a cut-off slice had under way may have landed since the page was read; its record
    // then looked gone, or taken from the owner.
    const kept = ends.filter(({ reason }) => reason !== null).map(({ row }) => row);
    const late = await carriedOut(tx, s, kept);
    const taken: Taken = { removed: 0, restored: 0, kept: {} };
    for (const end of ends) {
      if (late.has(end.row.commandId)) end.reason = null;
      if (end.reason === null) taken.removed += 1;
      else taken.kept[end.reason] = (taken.kept[end.reason] ?? 0) + 1;
    }
    await record(tx, s, ends);
    await setCounts(tx, s.runId, await withMore(tx, s.runId, taken));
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
 * What became of the records of the load, by its ledger. Each record counts once: as removed, else
 * by the reason of its first row that was kept, else as restored.
 */
async function takenOf(tx: Tx, loadId: string): Promise<Taken> {
  const rows = await tx.query<{ became: 'removed' | 'restored' | 'kept'; why: string; n: number }>(
    `select became, coalesce(why, '') as why, count(*)::float8 as n from (
       select case when bool_or(state = 'undone' and action = 'create') then 'removed'
                   when bool_or(state = 'kept') then 'kept' else 'restored' end as became,
              case when not bool_or(state = 'undone' and action = 'create') then
                (array_agg(kept_reason order by seq) filter (where state = 'kept'))[1] end as why
         from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid and state in ('undone', 'kept')
        group by type_id, record_id) records
      group by became, why order by became, why`,
    [tx.tenantId, loadId],
  );
  const taken: Taken = { removed: 0, restored: 0, kept: {} };
  for (const { became, why, n } of rows) {
    if (became === 'kept') taken.kept[why] = n;
    else taken[became] = n;
  }
  return taken;
}

/** The counts the run has so far with those of one more page. */
async function withMore(tx: Tx, runId: string, more: Taken): Promise<Taken> {
  const [run] = await tx.query<{ undo: Taken | null }>(
    `select counts->'undo' as undo from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, runId],
  );
  const { removed = 0, restored = 0, kept = {} } = run?.undo ?? {};
  const all = { ...kept };
  for (const [why, n] of Object.entries(more.kept)) all[why] = (all[why] ?? 0) + n;
  return { removed: removed + more.removed, restored: restored + more.restored, kept: all };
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
