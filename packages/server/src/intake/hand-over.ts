// The hand-over of a load (docs/design/part-40-core.md C2 to C4, C9, C10 and 5.4 steps 3 and 4;
// autobuild/SPEC.md Q40.134): up to 1,000 rows as one import of T06C with their rows of the ledger.
//
//   const batch = await prepareBatch(ctx, run, object, pass);   reads only; before the commit
//   if (batch?.lines.length) await handOver(tx, run, batch);    in the caller's commit
//
// T06C's job `records.import` then writes the rows as the owner of the project. A row that comes back
// (`open`) goes with the command id and the record id its ledger row has, so it is written once however
// often it is handed over.
//
// The import is written here and not by `writeImport`, which makes the command ids itself. What
// `importStart` refuses is judged with rights read at every batch, past the shared caches.
import { ForbiddenError, type TenantReadTx, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { type IntakePlan, loadOrder, type PlanObject } from '@erp/intake';
import { enqueueJob, type JobContext } from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { prepareImport } from '../imports/start.ts';
import { BULK_BATCH_ROWS } from '../limits/bulk.ts';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';
import {
  IMPORT_CHUNK_ROWS,
  IMPORT_MAX_BYTES,
  type ImportMode,
  policyOf,
  RECORDS_IMPORT_JOB,
} from '../procedures/csv-import.ts';
import { checkPlan } from './plan.ts';
import { type ImportsSeen, roomFor } from './room.ts';
import {
  bytesOfCells,
  type IntakeRow,
  linkedOf,
  loadRows,
  type PreparedRow,
  prepareRow,
  type RowContext,
  rowContext,
} from './rows.ts';
import { type ProjectOptions, projectOwner } from './store.ts';
import { targetsFor } from './targets.ts';

/** The run a batch belongs to. */
export interface BatchRun {
  projectId: string;
  runId: string;
  /** The run's own copy, never the project's plan of today. */
  plan: IntakePlan;
  options: RowContext['options'];
  /**
   * How far the new rows of this table and pass are done with: 0 to begin with, then `Batch.after`,
   * saved in the commit that hands the batch over.
   */
  after: number;
}

/** A row that is handed over: what its row of the ledger says. */
export interface BatchRow {
  commandId: string;
  rowNo: number;
  sourceKey: string;
  recordId: string;
  /** What was dropped of it now, after the tables before are written; never a value. */
  issues: PreparedRow['issues'];
}

/**
 * A row that is not imported after all. The caller ends it, in the commit of the batch. In pass 2 its
 * record is there, and only the references of the row are not written: also those lost for an issue,
 * which the preview could not know when the row they lead to was refused by the load.
 */
export interface SkippedRow {
  rowNo: number;
  sourceKey: string;
  reason: string;
  issues: PreparedRow['issues'];
  /** Of a row that was handed over before: its row of the ledger is still `open`. */
  commandId: string | null;
}

export interface Batch {
  mode: ImportMode;
  typeId: string;
  object: { objectNo: number; source: string };
  pass: 1 | 2;
  /** `id` first, then the columns every row of the batch has. */
  header: string[];
  /** Empty when all rows that were looked at are skipped or have nothing to write. */
  lines: { commandId: string; cells: string[] }[];
  /** One for each line, in their order. */
  rows: BatchRow[];
  skipped: SkippedRow[];
  /** `BatchRun.after` of the next call. Without it that call may look at the same rows for ever. */
  after: number;
  /** What the room for its new records was worked out with (`isAsSeen`); null when nothing limits them. */
  imports: ImportsSeen | null;
}

/**
 * No further row of the run may be written: `no_access`, the owner is no member any more;
 * `plan_refused`, the plan or the batch is more than the owner may do now; `outdated`, a row that was
 * to be new has a record by now; `quota_exceeded`, the records that exist leave no room for the new ones.
 */
export class HandOverRefused extends Error {
  constructor(
    readonly code: 'no_access' | 'plan_refused' | 'outdated' | 'quota_exceeded',
    options?: ErrorOptions,
  ) {
    super(`intake hand-over: ${code}`, options);
    this.name = 'HandOverRefused';
  }
}

/**
 * The records that exist leave room for the batch, but rows other imports still have to write may take
 * it. Nothing is decided: the same batch is prepared again once some of them have their end.
 */
export class RoomTaken extends Error {
  constructor() {
    super('intake hand-over: rows that wait may take the room');
    this.name = 'RoomTaken';
  }
}

/** The most pages of staged rows one batch is looked for in. */
const PAGES_MAX = 5;

/** The bytes of a record's id. */
const ID_BYTES = 36;

// ---------- what is read ----------

interface Staged extends IntakeRow {
  outcome: 'create' | 'update';
  recordId: string | null;
}
interface Place {
  projectId: string;
  runId: string;
  objectNo: number;
  source: string;
  pass: 1 | 2;
}

const STAGED = `select r.row_no as "rowNo", r.source_key as "sourceKey", r.cells, r.reason, r.outcome,
    r.record_id::text as "recordId"
  from tenant.intake_rows r
 where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = $3::int
   and r.outcome in ('create', 'update')`;

/** C11: what the project does with a record that was changed here since it was imported, as it is now. */
async function changedHereOf(
  tx: TenantReadTx,
  projectId: string,
): Promise<ProjectOptions['onChangedHere']> {
  const [project] = await tx.query<{ choice: string | null }>(
    `select options->>'onChangedHere' as choice from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, projectId],
  );
  return project?.choice === 'overwrite' ? 'overwrite' : 'skip';
}

/** The tables of the project a plan can name. */
const readyTables = (tx: TenantReadTx, projectId: string) =>
  tx.query<{ objectNo: number; key: string; columns: string[] }>(
    `select object_no as "objectNo", object_key as key, columns from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' order by object_no`,
    [tx.tenantId, projectId],
  );

type Open = { commandId: string; rowNo: number; sourceKey: string; recordId: string };
/** The rows that came back, in the order they were handed over, each with its staged row. */
async function openRows(
  tx: TenantReadTx,
  at: Place,
): Promise<{ open: Open; row: Staged | undefined }[]> {
  const open = await tx.query<Open & Record<string, unknown>>(
    `select command_id::text as "commandId", row_no as "rowNo", source_key as "sourceKey",
            record_id::text as "recordId"
       from tenant.intake_writes
      where tenant_id = $1::uuid and run_id = $2::uuid and pass = $3::int
        and source_object = $4 and state = 'open'
      order by seq, command_id limit $5::int`,
    [tx.tenantId, at.runId, at.pass, at.source, BULK_BATCH_ROWS],
  );
  if (open.length === 0) return [];
  const staged = await tx.query<Staged & Record<string, unknown>>(
    `${STAGED} and r.row_no = any($4::int[])`,
    [tx.tenantId, at.projectId, at.objectNo, open.map(({ rowNo }) => rowNo)],
  );
  // A place in a table proves nothing (`setResults` of settle.ts): the row must have the same key.
  const rows = new Map(staged.map((row) => [JSON.stringify([row.rowNo, row.sourceKey]), row]));
  return open.map((one) => ({
    open: one,
    row: rows.get(JSON.stringify([one.rowNo, one.sourceKey])),
  }));
}

/** The next rows after `after` that the pass may have to write; `known` stand in its ledger already. */
async function pageOf(
  tx: TenantReadTx,
  at: Place,
  after: number,
): Promise<{ rows: Staged[]; known: ReadonlySet<number> }> {
  const due = at.pass === 1 ? 'r.result is null' : "r.result in ('created', 'updated')";
  const rows = await tx.query<Staged & Record<string, unknown>>(
    `${STAGED} and ${due} and r.row_no > $4::int order by r.row_no limit $5::int`,
    [tx.tenantId, at.projectId, at.objectNo, after, BULK_BATCH_ROWS],
  );
  const handed = await tx.query<{ rowNo: number }>(
    `select row_no as "rowNo" from tenant.intake_writes
      where tenant_id = $1::uuid and run_id = $2::uuid and pass = $3::int
        and source_object = $4 and row_no between $5::int and $6::int`,
    [tx.tenantId, at.runId, at.pass, at.source, after, rows.at(-1)?.rowNo ?? after],
  );
  return { rows, known: new Set(handed.map(({ rowNo }) => rowNo)) };
}

// ---------- the rights of now ----------

/** The owner of the project as they are at this moment: the shared caches may be 30 seconds behind. */
async function ownerNow(
  ctx: Pick<JobContext, 'db' | 'tenantId' | 'idempotencyKey'>,
  projectId: string,
): Promise<Recipient> {
  const owner = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    await projectOwner(ctx.db, projectId),
    ctx.idempotencyKey,
    null,
    { roles: createRoleCache(), attributes: createAttributeCache() },
  );
  if (!owner) throw new HandOverRefused('no_access');
  return owner;
}

/**
 * Refuses what `importStart` would refuse, but for the number of rows, which has the limit of a batch.
 * Beside `prepareImport` stands the right to update: for `upsert` it is content with the right to
 * create. The bytes are counted while the batch is filled.
 */
async function judge(
  { store, schema, policy }: Recipient['access'],
  { typeId, mode, header, lines }: Pick<Batch, 'typeId' | 'mode' | 'header' | 'lines'>,
): Promise<void> {
  try {
    const body = lines.map(({ cells }) => cells);
    await prepareImport({ store, schema, policy }, {}, { typeId, mode, header, body });
    if (mode === 'upsert' && policyOf(policy, typeId)?.update.allow !== true) {
      throw new ForbiddenError();
    }
  } catch (cause) {
    const isRefusal =
      cause instanceof ForbiddenError ||
      cause instanceof NotFoundError ||
      cause instanceof ValidationError;
    throw isRefusal ? new HandOverRefused('plan_refused', { cause }) : cause;
  }
}

// ---------- the batch ----------

/** Fills one batch: rows of one action and one header, up to the most rows and bytes of an import. */
class Filling {
  readonly lines: Batch['lines'] = [];
  readonly rows: BatchRow[] = [];
  readonly skipped: SkippedRow[] = [];
  mode: ImportMode = 'create';
  columns: string[] = [];
  #bytes = 0;
  /** The next row like these was too much for one import. */
  #isOver = false;

  get isFull(): boolean {
    const { lines, skipped } = this;
    return this.#isOver || lines.length >= BULK_BATCH_ROWS || skipped.length >= BULK_BATCH_ROWS;
  }

  /** False: the row belongs in another batch. */
  add(row: BatchRow, mode: ImportMode, cells: PreparedRow['cells']): boolean {
    const columns = Object.keys(cells);
    if (this.lines.length === 0) {
      this.mode = mode;
      this.columns = columns;
    }
    const isAlike =
      mode === this.mode &&
      columns.length === this.columns.length &&
      this.columns.every((column) => Object.hasOwn(cells, column));
    if (!isAlike) return false;
    // As in a file: with the id, and what stands between the cells. The first row always fits, since
    // `prepareRow` leaves out one whose cells alone are too much.
    const bytes = this.#bytes + bytesOfCells({ cells }) + ID_BYTES + columns.length + 1;
    if (this.lines.length > 0 && bytes > IMPORT_MAX_BYTES) {
      this.#isOver = true;
      return false;
    }
    this.#bytes = bytes;
    const { commandId, recordId } = row;
    this.lines.push({
      commandId,
      cells: [recordId, ...this.columns.map((column) => cells[column] ?? '')],
    });
    this.rows.push(row);
    return true;
  }
}

/** What this pass writes of a loaded row, `cells` empty for nothing, or why the row is left out. */
function preparedOf(
  ctx: RowContext,
  object: PlanObject,
  row: Staged,
  pass: 1 | 2,
  {
    hasLater,
    onChangedHere,
  }: { hasLater: boolean; onChangedHere: ProjectOptions['onChangedHere'] },
): Pick<PreparedRow, 'cells' | 'issues' | 'skip'> {
  const { outcome: action } = row;
  const { cells, issues, skip } = prepareRow(ctx, object, row, pass, action);
  if (skip !== undefined) return { cells, issues, skip };
  if (pass === 1 && hasLater) {
    // A row its references to the own table skip is skipped before it is written.
    const later = prepareRow(ctx, object, row, 2, action);
    if (later.skip !== undefined) return later;
  }
  const { link, record } = linkedOf(ctx, object, row);
  if (pass === 1 && action === 'create') {
    // Written now it would be there twice.
    if (link !== null) throw new HandOverRefused('outdated');
    return { cells, issues };
  }
  const isThere = record !== null && link?.recordId === row.recordId;
  // T06C would make a new record of a row it finds none for.
  if (!isThere && (pass === 1 || Object.keys(cells).length > 0)) {
    return { cells: {}, issues, skip: 'record_gone' };
  }
  // The preview may be days old: what a person changed since is theirs (C11). Not asked in pass 2,
  // which writes the references alone: by then the load itself, and what it sets off, wrote the record.
  const isChanged = isThere && record.version !== link.recordVersion;
  if (pass === 1 && isChanged && onChangedHere !== 'overwrite') {
    return { cells: {}, issues, skip: 'changed_here' };
  }
  return { cells, issues };
}

/**
 * The next batch of a table, or null when the pass has nothing left there. Nothing is written. Rows
 * that came back go first, then the staged rows after `run.after`; those of another action or with
 * other columns left out stay for a later batch. Pass 1 writes the rows of the table, pass 2 their
 * references to it. Only while no batch of the run is at work, and once every row of the tables
 * before has its `result`.
 *
 * Throws `HandOverRefused` when the owner may not do now what the plan or the batch asks for, and
 * `RoomTaken` when the batch has to wait.
 */
export async function prepareBatch(
  ctx: Pick<JobContext, 'db' | 'tenantId' | 'idempotencyKey'>,
  run: BatchRun,
  object: PlanObject,
  pass: 1 | 2,
): Promise<Batch | null> {
  const { projectId, runId, plan, options } = run;
  const { source, target } = object;
  const hasLater = loadOrder(plan).later.some((later) => later.object === source);
  // No row of a type the workspace lacks is imported.
  if ('newType' in target || (pass === 2 && !hasLater)) return null;

  const { access } = await ownerNow(ctx, projectId);
  const [tables, onChangedHere] = await ctx.db.read(async (tx) => [
    await readyTables(tx, projectId),
    await changedHereOf(tx, projectId),
  ]);
  const { issues: wrong } = checkPlan({ plan, objects: tables, targets: targetsFor(access) });
  const objectNo = tables.find(({ key }) => key === source)?.objectNo;
  const typeId = access.schema.types.find(({ key }) => key === target.typeKey)?.id;
  if (wrong.some(({ level }) => level === 'error') || objectNo === undefined || !typeId) {
    throw new HandOverRefused('plan_refused', { cause: wrong });
  }
  const rowsWith = await rowContext({ db: ctx.db, projectId, plan, options, access });
  const at: Place = { projectId, runId, objectNo, source, pass };
  const filling = new Filling();
  /** False: the row stays for another batch. */
  const take = (row: Staged, open?: Open): boolean => {
    const { rowNo, sourceKey } = row;
    const { cells, issues, skip } = preparedOf(rowsWith, object, row, pass, {
      hasLater,
      onChangedHere,
    });
    const isEmpty = pass === 2 && Object.keys(cells).length === 0;
    if (isEmpty && skip === undefined && issues.length === 0 && !open) return true;
    if (isEmpty || skip !== undefined) {
      const reason = skip ?? issues[0]?.code ?? 'not_reached';
      const commandId = open?.commandId ?? null;
      filling.skipped.push({ rowNo, sourceKey, reason, issues, commandId });
      return true;
    }
    const recordId = open?.recordId ?? row.recordId;
    if (recordId === null) throw new Error('hand-over: a row that has no record id yet');
    const commandId = open?.commandId ?? newId();
    const mode = pass === 1 && row.outcome === 'create' ? 'create' : 'upsert';
    return filling.add({ commandId, rowNo, sourceKey, recordId, issues }, mode, cells);
  };

  const cameBack = await ctx.db.read((tx) => openRows(tx, at));
  const known = cameBack.flatMap(({ row }) => row ?? []);
  await loadRows(rowsWith, object, known);
  for (const { open, row } of cameBack) {
    if (row) take(row, open);
    else {
      // Staging holds another row there by now, or none: nobody can say what was to be written.
      const { commandId, rowNo, sourceKey } = open;
      filling.skipped.push({ rowNo, sourceKey, reason: 'not_reached', issues: [], commandId });
    }
  }

  let { after } = run;
  let isEnd = false;
  /** The first row that stays for another batch. */
  let left: number | null = null;
  for (let n = 0; n < PAGES_MAX && !isEnd && !filling.isFull; n += 1) {
    const page = await ctx.db.read((tx) => pageOf(tx, at, after));
    const due = page.rows.filter(({ rowNo }) => !page.known.has(rowNo));
    await loadRows(rowsWith, object, due);
    for (const row of due) {
      if (filling.isFull || !take(row)) left ??= row.rowNo;
      if (filling.isFull && left !== null) break;
    }
    isEnd = page.rows.length < BULK_BATCH_ROWS;
    after = page.rows.at(-1)?.rowNo ?? after;
  }
  if (left !== null) after = left - 1;

  const { mode, columns, lines, rows } = filling;
  // In pass 2 nothing marks a row as skipped, so one after `after` is told by the batch that passes it.
  const skipped = filling.skipped.filter(
    ({ rowNo, commandId }) => pass === 1 || commandId !== null || rowNo <= after,
  );
  if (lines.length === 0 && skipped.length === 0 && isEnd) return null;
  const header = ['id', ...columns];
  if (lines.length > 0) await judge(access, { typeId, mode, header, lines });
  let imports: Batch['imports'] = null;
  if (lines.length > 0 && mode === 'create') {
    const room = await roomFor(ctx, lines.length);
    if (room.isFull) throw new HandOverRefused('quota_exceeded');
    if (!room.isEnough) throw new RoomTaken();
    imports = room.imports;
  }
  return {
    mode,
    typeId,
    object: { objectNo, source },
    pass,
    header,
    lines,
    rows,
    skipped,
    after,
    imports,
  };
}

/**
 * Writes the batch as an import of T06C: the import, its rows, their rows of the ledger and the event
 * of `records.import`, in the caller's transaction, which holds the lock of the run and sets its
 * `batch_import_id` to the id answered. The import is the project owner's, never a support session's.
 */
export async function handOver(
  tx: TenantWriteTx,
  { projectId, runId }: Pick<BatchRun, 'projectId' | 'runId'>,
  { mode, typeId, object, pass, header, lines, rows }: Batch,
): Promise<{ importId: string }> {
  if (lines.length === 0) throw new TypeError('hand-over: a batch without rows');
  const importId = newId();
  const [made] = await tx.query(
    `insert into tenant.imports (tenant_id, id, type_id, mode, header, rows, created_by)
     select p.tenant_id, $4::uuid, $5::uuid, $6, $7::jsonb, $8::int, p.owner_user_id
       from tenant.intake_runs r
       join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.id = $3::uuid
     returning id`,
    [tx.tenantId, projectId, runId, importId, typeId, mode, JSON.stringify(header), lines.length],
  );
  if (!made) throw new NotFoundError();
  for (let first = 0; first < lines.length; first += IMPORT_CHUNK_ROWS) {
    await tx.query(
      `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
       values ($1::uuid, $2::uuid, $3::int, $4::int, $5::jsonb)`,
      [
        tx.tenantId,
        importId,
        first / IMPORT_CHUNK_ROWS,
        first,
        JSON.stringify(lines.slice(first, first + IMPORT_CHUNK_ROWS)),
      ],
    );
  }
  // `line` counts from 0, as T06C does. A row that came back is `open` and keeps its two ids.
  const handed = await tx.query(
    `insert into tenant.intake_writes
       (tenant_id, command_id, run_id, seq, import_id, line, object_no, row_no, pass, type_id,
        record_id, source_object, source_key, state)
     select $1::uuid, g."commandId", $2::uuid, before.seq + g.n, $3::uuid, g.n - 1, $4::int,
            g."rowNo", $5::int, $6::uuid, g."recordId", $7, g."sourceKey", 'handed'
       from (select coalesce(max(seq), 0) as seq from tenant.intake_writes
              where tenant_id = $1::uuid and run_id = $2::uuid) before,
            rows from (jsonb_to_recordset($8::jsonb)
              as ("commandId" uuid, "rowNo" int, "recordId" uuid, "sourceKey" text))
              with ordinality as g("commandId", "rowNo", "recordId", "sourceKey", n)
     on conflict (tenant_id, command_id) do update
        set state = 'handed', import_id = excluded.import_id, line = excluded.line,
            seq = excluded.seq
      where intake_writes.state = 'open' and intake_writes.run_id = excluded.run_id
        and intake_writes.pass = excluded.pass and intake_writes.record_id = excluded.record_id
     returning 1`,
    [
      tx.tenantId,
      runId,
      importId,
      object.objectNo,
      pass,
      typeId,
      object.source,
      JSON.stringify(
        rows.map(({ commandId, rowNo, recordId, sourceKey }) => ({
          commandId,
          rowNo,
          recordId,
          sourceKey,
        })),
      ),
    ],
  );
  // The whole commit goes: a row that is at work or has its end already is not handed over again.
  if (handed.length !== lines.length) {
    throw new Error('hand-over: a row of the batch is not open any more');
  }
  await enqueueJob(tx, RECORDS_IMPORT_JOB, { importId });
  return { importId };
}
