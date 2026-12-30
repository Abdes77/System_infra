// What a load tells once its rows are written (docs/design/part-40-core.md 4.4, 5.4 "verify" and 5.5;
// autobuild/SPEC.md Q40.140, Q40.141). Whose the project is: `skippedPage` asks it itself, the other
// functions are for the job of the load.
//
//   verifySlice   the phase `verify`: the sums of money, read back from the records as the person
//   reportOf      the counts the run keeps from its last commit on; every staged row is in one of them
//   closeLoad     writes them on a load that ends or has ended, once its rows are settled
//   unclosedLoads the loads somebody still has to close
//   loadNotice    the notice to the person, in the commit that ends the run
//   skippedPage   the rows that became no record, as a CSV file to correct and send again
//
// The staged rows say how each of them ended (`ENDED`), so the counts and the file of skipped rows
// cannot differ. Counts, cursor and notice hold keys of tables and fields, ids, codes and numbers; the
// file alone holds the cells of the source, and is for its owner.
import type { JsonObject, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { IntakePlan, PlanObject } from '@erp/intake';
import { GET_MANY_IDS_MAX } from '@erp/records';
import type { MemberAccess } from '../context.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import { INTAKE_FAILED, INTAKE_FINISHED } from '../notifications/kinds.ts';
import { notify } from '../notifications/notify.ts';
import { csvLine } from '../procedures/csv.ts';
import {
  IMPORT_MAX_BYTES,
  LIST_SEPARATOR,
  neutralise,
  policyOf,
  visibleFields,
} from '../procedures/csv-import.ts';
import { PROBLEM_COLUMN } from './collect.ts';
import { moneyOf } from './preview.ts';
import { cursorOf, positionOf, READS_ALL, readKeyOf, type StoredTotal } from './preview-read.ts';
import {
  IntakeConflictError,
  type IntakeRun,
  ownRun,
  type RunCounts,
  type RunState,
} from './store.ts';

/** A load by its ids. */
export interface LoadRun {
  projectId: string;
  runId: string;
}

// ---------- the sums read back ----------

/** A sum for each currency; null once a record or the field could not be read. */
type Sums = Record<string, number> | null;
/** Where the reading back stands. The run's cursor keeps it, with what else stands there. */
export type VerifyCursor = {
  /** The place of the table in the plan; the number of tables once all are read. */
  table: number;
  /** The last record of the table that is in the sums. */
  after: string | null;
  /** For each table of the plan the sums of its money fields, by their keys. */
  sums: Record<string, Sums>[];
  /** For each table begun, the `readKeyOf` its first records were read with. */
  readBy: string[];
};
/** The member of a load's cursor that holds its `VerifyCursor`. */
export const VERIFY = 'verify';
/** What a load's cursor holds of the reading back, or null before it began. */
export const verifyCursorOf = (cursor: JsonObject): VerifyCursor | null =>
  (cursor[VERIFY] as VerifyCursor | undefined) ?? null;

/** The most ids read from the ledger at a time. */
const LEDGER_IDS = 5_000;

/** The records the run wrote for a table, each once, in the order of their ids. */
const writtenIds = (
  tx: TenantReadTx,
  runId: string,
  source: string,
  after: string | null,
): Promise<{ id: string }[]> =>
  tx.query<{ id: string }>(
    `select distinct w.record_id, w.record_id::text as id from tenant.intake_writes w
      where w.tenant_id = $1::uuid and w.run_id = $2::uuid and w.source_object = $3
        and w.state = 'written' and ($4::uuid is null or w.record_id > $4::uuid)
      order by w.record_id limit ${LEDGER_IDS}`,
    [tx.tenantId, runId, source, after],
  );

/** The fields of `keys` the person may read now, by their keys; null: the type itself is not theirs. */
function readableFields(
  { schema, policy }: Pick<MemberAccess, 'schema' | 'policy'>,
  { target }: PlanObject,
  keys: readonly string[],
): { typeId: string; readBy: string; fields: Map<string, string> } | null {
  const type =
    'typeKey' in target ? schema.types.find(({ key }) => key === target.typeKey) : undefined;
  const rule = type && policyOf(policy, type.id);
  if (!type || rule?.read.allow !== true) return null;
  const seen = visibleFields(type, rule).filter(({ key }) => keys.includes(key));
  return {
    ...{ typeId: type.id, readBy: readKeyOf(policy, type.id) },
    fields: new Map(seen.map(({ key, id }) => [key, id])),
  };
}

/** `sums` with the amount of `value`; an empty field adds nothing. */
function withAmount(sums: Sums, value: unknown): Sums {
  if (sums === null || typeof value !== 'object' || value === null) return sums;
  const { amount, currency } = value as { amount: number; currency: string };
  const sum = (sums[currency] ?? 0) + amount;
  // Past this a number no longer holds every unit: no sum is better than one that is nearly right.
  return Number.isSafeInteger(sum) ? { ...sums, [currency]: sum } : null;
}

/**
 * Reads back what the load wrote and adds up each money field of the plan, for as long as a slice
 * lasts; start with null and hand the cursor in again until `done`. It reads as the person, with
 * `access` of this slice: a record or a field they cannot read makes the sums it belongs to null and
 * never smaller, whether it was hidden, handed on or deleted meanwhile. A record that two rows of the
 * source became counts once.
 */
export async function verifySlice(
  { db, access }: { db: TenantDb; access: Pick<MemberAccess, 'schema' | 'policy' | 'store'> },
  { runId, plan }: { runId: string; plan: IntakePlan },
  saved: VerifyCursor | null,
  { clock = Date.now, sliceMs = SLICE_MS }: { clock?: () => number; sliceMs?: number } = {},
): Promise<{ cursor: VerifyCursor; done: boolean }> {
  const started = clock();
  const { objects } = plan;
  const cursor: VerifyCursor = saved
    ? structuredClone(saved)
    : {
        ...{ table: 0, after: null },
        sums: objects.map((object) => Object.fromEntries(moneyOf(object).map((key) => [key, {}]))),
        readBy: [],
      };
  for (; cursor.table < objects.length; cursor.table += 1, cursor.after = null) {
    const object = objects[cursor.table] as PlanObject;
    const sums = cursor.sums[cursor.table] ?? {};
    const keys = Object.keys(sums);
    const readable = readableFields(access, object, keys);
    for (const key of keys) if (!readable?.fields.has(key)) sums[key] = null;
    cursor.readBy[cursor.table] ??= readable?.readBy ?? '';
    const isOpen = () => Object.values(sums).some((sum) => sum !== null);

    for (let isEnd = false; readable && !isEnd && isOpen(); ) {
      const page = await db.read((tx) => writtenIds(tx, runId, object.source, cursor.after));
      isEnd = page.length < LEDGER_IDS;
      for (let first = 0; first < page.length && isOpen(); first += GET_MANY_IDS_MAX) {
        const ids = page.slice(first, first + GET_MANY_IDS_MAX).map(({ id }) => id);
        const records = await access.store.getMany(readable.typeId, ids);
        for (const [key, fieldId] of readable.fields) {
          sums[key] =
            records.length < ids.length
              ? null
              : records.reduce(
                  (sum, { values }) => withAmount(sum, values[fieldId]),
                  sums[key] as Sums,
                );
        }
        cursor.after = ids.at(-1) ?? cursor.after;
        if (clock() - started >= sliceMs) return { cursor, done: false };
      }
    }
  }
  return { cursor, done: true };
}

// ---------- the counts ----------

/**
 * How the staged row `r` ended. A load that is over has no other rows: one it did not come to was not
 * imported, and is `skipped` as one that was refused.
 */
const ENDED = `coalesce(r.result, case r.outcome when 'unchanged' then 'unchanged' else 'skipped' end)`;
/** Why the skipped row `r` is no record; `not_reached` for a row the load did not come to. */
const PROBLEM = `coalesce(case when r.result = 'skipped' or r.outcome = 'skip' then r.reason end,
  'not_reached')`;

type Table = RunCounts['objects'][string];
type Totals = RunCounts['totals'];

/** The counts of the preview the load was started from: the newest that ended well before it. */
async function previewOf(tx: TenantReadTx, runId: string): Promise<Partial<RunCounts>> {
  const [preview] = await tx.query<{ counts: Partial<RunCounts> }>(
    `select p.counts from tenant.intake_runs r
       join tenant.intake_runs p on p.tenant_id = r.tenant_id and p.project_id = r.project_id
      where r.tenant_id = $1::uuid and r.id = $2::uuid and p.kind = 'preview' and p.state = 'done'
        and p.plan_version = r.plan_version and (p.created_at, p.id) < (r.created_at, r.id)
      order by p.created_at desc, p.id desc limit 1`,
    [tx.tenantId, runId],
  );
  return preview?.counts ?? {};
}

/**
 * The sums of the source beside those read back. A currency only the records hold (a default, or an
 * amount an update left as it was) stands there with a source of 0. Without the sums of the source, or
 * before all is read back, `written` is null. A sum read with a right to some records only keeps which
 * right that was (`readBy`), for `runsShown`.
 */
function totalsOf(plan: IntakePlan, source: Totals, verified: VerifyCursor | null): StoredTotal[] {
  const isRead = verified !== null && verified.table >= plan.objects.length;
  return plan.objects.flatMap((object, i) => {
    const readBy = verified?.readBy[i];
    return moneyOf(object).flatMap((fieldKey) => {
      const own = source.filter((t) => t.object === object.source && t.fieldKey === fieldKey);
      const sums = isRead ? (verified.sums[i]?.[fieldKey] ?? null) : null;
      const added = Object.keys(sums ?? {}).filter((c) => !own.some((t) => t.currency === c));
      return [
        ...own,
        ...added.map((currency) => ({ object: object.source, fieldKey, currency, source: 0 })),
      ].map((total) => ({
        ...{ ...total, written: sums && (sums[total.currency] ?? 0) },
        ...(sums !== null && readBy !== undefined && readBy !== READS_ALL && { readBy }),
      }));
    });
  });
}

/**
 * The counts of a load whose rows are all settled, for its last commit, which writes them as the run's
 * `counts`. For each table `rows = created + updated + unchanged + skipped`, and `reasons` has as many
 * rows as `skipped`. Beside them `create`, `update` and `skip` as the preview decided, `issues` of the
 * rows that are records, `noHome` as the run has it since its start, and the totals. `verified` is the
 * last cursor of `verifySlice`; null for a load that ends without that phase.
 *
 * Only while the staged rows are the load's: the run itself, still active, sees to that.
 */
export async function reportOf(
  tx: TenantReadTx,
  { projectId, runId, plan }: LoadRun & { plan: IntakePlan },
  verified: VerifyCursor | null,
): Promise<RunCounts> {
  const at = [tx.tenantId, projectId];
  const [run] = await tx.query<{ noHome: Partial<RunCounts['noHome']> | null }>(
    `select counts->'noHome' as "noHome" from tenant.intake_runs
      where tenant_id = $1::uuid and project_id = $2::uuid and id = $3::uuid`,
    [...at, runId],
  );
  const ready = await tx.query<{ no: number; key: string }>(
    `select object_no as no, object_key as key from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' and object_key = any($3)
      order by object_no`,
    [...at, plan.objects.map(({ source }) => source)],
  );
  const tables = ready.map(({ no }) => no);
  const ends = await tx.query<{
    no: number;
    ended: 'created' | 'updated' | 'unchanged' | 'skipped';
    outcome: 'create' | 'update' | 'unchanged' | 'skip';
    problem: string | null;
    n: number;
  }>(
    `select r.object_no as no, ${ENDED} as ended, coalesce(r.outcome, 'skip') as outcome,
            case when ${ENDED} = 'skipped' then ${PROBLEM} end as problem, count(*)::int as n
       from tenant.intake_rows r
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = any($3::int[])
      group by 1, 2, 3, 4`,
    [...at, tables],
  );
  const issues = await tx.query<{ no: number; code: string; n: number }>(
    `select r.object_no as no, i.issue->>'code' as code, count(*)::int as n
       from tenant.intake_rows r cross join lateral jsonb_array_elements(r.issues) as i(issue)
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = any($3::int[])
        and ${ENDED} <> 'skipped'
      group by 1, 2 order by 1, 2`,
    [...at, tables],
  );
  const preview = await previewOf(tx, runId);

  const objects = ready.map(({ no, key }): [string, Table] => {
    const own = ends.filter((end) => end.no === no);
    const sum = (is: (end: (typeof own)[number]) => boolean) =>
      own.reduce((n, end) => (is(end) ? n + end.n : n), 0);
    const reasons = new Map<string, number>();
    for (const { problem, n } of own) {
      if (problem !== null) reasons.set(problem, (reasons.get(problem) ?? 0) + n);
    }
    const table: Table = {
      rows: sum(() => true),
      create: sum(({ outcome }) => outcome === 'create'),
      update: sum(({ outcome }) => outcome === 'update'),
      unchanged: sum(({ ended }) => ended === 'unchanged'),
      skip: sum(({ outcome }) => outcome === 'skip'),
      created: sum(({ ended }) => ended === 'created'),
      updated: sum(({ ended }) => ended === 'updated'),
      skipped: sum(({ ended }) => ended === 'skipped'),
      reasons: Object.fromEntries(reasons),
      issues: Object.fromEntries(
        issues.flatMap((issue) => (issue.no === no ? [[issue.code, issue.n]] : [])),
      ),
      identicalRows: preview.objects?.[key]?.identicalRows ?? 0,
    };
    return [key, table];
  });
  return {
    objects: Object.fromEntries(objects),
    totals: totalsOf(plan, preview.totals ?? [], verified),
    noHome: { objects: [], columns: [], options: [], ...run?.noHome },
  };
}

/** What the ledger alone says of a table: the rows that were written, each once, by its first pass. */
const ledgerCounts = (
  tx: TenantReadTx,
  runId: string,
): Promise<{ key: string; created: number; updated: number }[]> =>
  tx.query<{ key: string; created: number; updated: number }>(
    `select f.source_object as key, count(*) filter (where f.action = 'create')::int as created,
            count(*) filter (where f.action = 'update')::int as updated
       from (select distinct on (w.source_object, w.source_key) w.source_object, w.action
               from tenant.intake_writes w
              where w.tenant_id = $1::uuid and w.run_id = $2::uuid
                and w.state in ('written', 'undone', 'kept')
              order by w.source_object, w.source_key, w.pass, w.seq) f
      group by 1`,
    [tx.tenantId, runId],
  );

/** Whether the staged rows are still the load's (`ownTables`). */
const isStaged = (tx: TenantReadTx, run: LoadRun): Promise<boolean> =>
  ownTables(tx, run).then(
    () => true,
    (error) => {
      if (error instanceof IntakeConflictError) return false;
      throw error;
    },
  );

/** The run `r` is a load that is over and whose books are not closed (`closeLoad`). */
const UNCLOSED = `r.kind = 'load' and r.state in ('done', 'failed', 'cancelled')
  and (r.batch_import_id is not null or not r.counts ? 'objects')`;
/** The run `r` may lose its ledger, from which alone a load that is not closed may get its counts. */
export const LEDGER_TOLD = `not (${UNCLOSED})`;

/** The run `r` has a row whose end nobody knows yet. */
const HAS_OPEN = `exists (select 1 from tenant.intake_writes w
  where w.tenant_id = r.tenant_id and w.run_id = r.id and w.state in ('open', 'handed'))`;

/**
 * Closes the books of a load that ends or has ended, in the caller's transaction, which holds the
 * project: its counts, with every table of its plan, and no batch any more, both in one update. Not
 * while a row is without its end: then nothing is written and the answer is false. So it is for a load
 * that is closed already: its staged rows may be another run's by now, and would tell less. Once they
 * are not the load's any more, its tables tell only what the ledger knows, `created` and `updated`.
 * `verified` as for `reportOf`; left out, it is the run's own.
 */
export async function closeLoad(
  tx: TenantWriteTx,
  { projectId, runId }: LoadRun,
  verified?: VerifyCursor | null,
): Promise<boolean> {
  const at = [tx.tenantId, runId];
  const [run] = await tx.query<{
    plan: IntakePlan | null;
    cursor: JsonObject;
    counts: Partial<RunCounts>;
    open: boolean;
    closed: boolean;
  }>(
    `select r.plan, r.cursor, r.counts, ${HAS_OPEN} as open,
            r.state in ('done', 'failed', 'cancelled') and not (${UNCLOSED}) as closed
       from tenant.intake_runs r
      where r.tenant_id = $1::uuid and r.id = $2::uuid and r.kind = 'load' for update`,
    at,
  );
  if (!run || run.open || run.closed) return false;
  const plan = run.plan ?? { objects: [] };
  const sums = verified === undefined ? verifyCursorOf(run.cursor) : verified;
  let counts: Partial<RunCounts>;
  if (run.plan && (await isStaged(tx, { projectId, runId }))) {
    counts = await reportOf(tx, { projectId, runId, plan: run.plan }, sums);
  } else {
    const written = new Map((await ledgerCounts(tx, runId)).map((table) => [table.key, table]));
    const objects = plan.objects.map(({ source }): [string, Table] => {
      const { created = 0, updated = 0 } = written.get(source) ?? {};
      return [
        source,
        {
          ...{ rows: created + updated, create: created, update: updated, unchanged: 0, skip: 0 },
          ...{ created, updated, skipped: 0, reasons: {}, issues: {}, identicalRows: 0 },
        },
      ];
    });
    counts = { ...run.counts, objects: Object.fromEntries(objects) };
  }
  await tx.query(
    `update tenant.intake_runs set counts = $3::jsonb, batch_import_id = null
      where tenant_id = $1::uuid and id = $2::uuid`,
    [...at, JSON.stringify(counts)],
  );
  return true;
}

/**
 * Loads that are over and settled and whose books are open: a restore ended them, or an import that
 * wrote on after a cancel, or whoever settled their last row died before `closeLoad`. In the order of
 * their ids, after `after`; of one project, or of all.
 */
export const unclosedLoads = (
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  { projectId = null, after = null, limit }: Unclosed,
): Promise<UnclosedLoad[]> =>
  tx.query<UnclosedLoad>(
    `select r.id::text as id, r.project_id::text as "projectId", r.state from tenant.intake_runs r
      where r.tenant_id = $1::uuid and ${UNCLOSED} and not ${HAS_OPEN}
        and ($2::uuid is null or r.project_id = $2::uuid) and ($3::uuid is null or r.id > $3::uuid)
      order by r.id limit $4::int`,
    [tx.tenantId, projectId, after, limit],
  );
interface Unclosed {
  projectId?: string | null;
  after?: string | null;
  limit: number;
}
export type UnclosedLoad = { id: string; projectId: string; state: RunState };

// ---------- the notice ----------

/**
 * Tells the owner of the project how a load or an undo ended, in the transaction that ends it: `run` is
 * what `moveRun` answers, since a cancel wins over any other end. Once a run, however often the commit
 * is tried. A run its person cancelled tells nobody, nor does one that is not over.
 */
export async function loadNotice(
  tx: TenantWriteTx,
  { id: runId, projectId, state }: Pick<IntakeRun, 'id' | 'projectId' | 'state'>,
): Promise<void> {
  if (state !== 'done' && state !== 'failed') return;
  const [project] = await tx.query<{ owner: string }>(
    `select owner_user_id::text as owner from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, projectId],
  );
  if (!project) return;
  await notify(tx, {
    kind: (state === 'done' ? INTAKE_FINISHED : INTAKE_FAILED).key,
    userIds: [project.owner],
    subject: { projectId, runId },
    dedupeKey: `intake:${runId}`,
  });
}

// ---------- the skipped rows ----------

/** The most rows of a page of the file. */
export const SKIPPED_ROWS_MAX = 5_000;

/**
 * The numbers of the tables of a load, or `rows_gone` when the staged rows are not its any more: a later
 * preview, load or collect has begun, however it ended, or a table is not `ready` or lacks rows, as
 * after a removed file and the sweep.
 */
async function ownTables(tx: TenantReadTx, { projectId, runId }: LoadRun): Promise<number[]> {
  const tables = await tx.query<{ no: number | null }>(
    `select case when o.rows = (select count(*) from tenant.intake_rows s
                                 where s.tenant_id = o.tenant_id and s.project_id = o.project_id
                                   and s.object_no = o.object_no)
                 then o.object_no end as no
       from tenant.intake_runs r
      cross join lateral jsonb_array_elements(r.plan->'objects') as p(object)
       left join tenant.intake_objects o on o.tenant_id = r.tenant_id
        and o.project_id = r.project_id and o.object_key = p.object->>'source' and o.state = 'ready'
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.id = $3::uuid
        and r.kind = 'load'
        and not exists (select 1 from tenant.intake_runs n
                         where n.tenant_id = r.tenant_id and n.project_id = r.project_id
                           and n.kind in ('collect', 'preview', 'load') and n.started_at is not null
                           and (n.created_at, n.id) > (r.created_at, r.id))`,
    [tx.tenantId, projectId, runId],
  );
  const numbers = tables.flatMap(({ no }) => no ?? []);
  if (numbers.length === 0 || numbers.length < tables.length) {
    throw new IntakeConflictError('rows_gone');
  }
  return numbers;
}

interface SkippedRow {
  table: number;
  rowNo: number;
  cells: (string | null)[];
  problem: string;
  codes: string[];
  columns: string[];
  /** The skipped rows from the first one on, one more than a page has at most. */
  found: number;
}

/**
 * The next skipped rows: at least one, and no more than `maxBytes` of cells. Of a load at work only the
 * rows that have their end.
 */
const skippedRows = (
  tx: TenantReadTx,
  { projectId, runId }: LoadRun,
  tables: readonly number[],
  [table, row]: readonly [table: number, row: number],
  { maxRows, maxBytes }: { maxRows: number; maxBytes: number },
): Promise<SkippedRow[]> =>
  tx.query<SkippedRow & Record<string, unknown>>(
    `with next as materialized (
       select r.object_no, r.row_no, r.cells, ${PROBLEM} as problem, r.issues
         from tenant.intake_rows r
         join tenant.intake_runs l on l.tenant_id = r.tenant_id and l.id = $4::uuid
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = any($3::int[])
          and (r.object_no, r.row_no) > ($5::int, $6::int) and ${ENDED} = 'skipped'
          and (l.finished_at is not null or r.result = 'skipped' or r.outcome = 'skip')
        order by r.object_no, r.row_no limit $7::int),
     sized as (
       select n.*, sum(octet_length(n.cells::text)) over (order by n.object_no, n.row_no) as bytes,
              row_number() over (order by n.object_no, n.row_no) as n,
              count(*) over ()::int as found
         from next n)
     select s.object_no as "table", s.row_no as "rowNo", s.cells, s.problem, s.found,
            o.columns,
            array(select i->>'code' from jsonb_array_elements(s.issues) as i) as codes
       from sized s
       join tenant.intake_objects o on o.tenant_id = $1::uuid and o.project_id = $2::uuid
        and o.object_no = s.object_no
      where s.n = 1 or s.bytes <= $8::float8
      order by s.object_no, s.row_no`,
    [tx.tenantId, projectId, tables, runId, table, row, maxRows + 1, maxBytes],
  );

export interface SkippedPage {
  csv: string;
  /** The rows of this page, without the header. */
  rows: number;
  nextCursor: string | null;
}

/**
 * A page of the rows of a load of `userId` that are no record: the columns of the source as they were
 * and `erp_import_problem` with the codes, the reason first, joined by `|`. Each page is a whole file of
 * one table with its header, so that it can be corrected and sent again as it is; the rows of the next
 * table begin a page. A file sent again has the column of the problems already: it is not repeated.
 *
 * Every cell and name goes through `neutralise`: both come from the customer's file, and the page is
 * opened in a spreadsheet. `rows_gone` once the staged rows are another run's (`ownTables`).
 */
export async function skippedPage(
  db: TenantDb,
  userId: string,
  { projectId, runId, cursor }: LoadRun & { cursor?: string | undefined },
  {
    maxRows = SKIPPED_ROWS_MAX,
    maxBytes = IMPORT_MAX_BYTES,
  }: Partial<Record<'maxRows' | 'maxBytes', number>> = {},
): Promise<SkippedPage> {
  const run = await ownRun(db, userId, projectId, runId);
  const at = { projectId: run.projectId, runId: run.id };
  const after = positionOf(cursor);
  const found = await db.read(async (tx) => {
    const rows = await skippedRows(tx, at, await ownTables(tx, at), after, { maxRows, maxBytes });
    // Asked again: a run that began while the rows were read has begun to take them away.
    await ownTables(tx, at);
    return rows;
  });
  const [first] = found;
  if (!first) return { csv: '', rows: 0, nextCursor: null };

  const rows = found.filter(({ table }) => table === first.table).slice(0, maxRows);
  const places = first.columns.flatMap((name, i) => (name === PROBLEM_COLUMN ? [] : [i]));
  const lineOf = (cells: readonly string[]) => `${csvLine(cells.map(neutralise))}\r\n`;
  const lines = rows.map(({ cells, problem, codes }) =>
    lineOf([
      ...places.map((i) => cells[i] ?? ''),
      [...new Set([problem, ...codes])].join(LIST_SEPARATOR),
    ]),
  );
  const header = lineOf([...places.map((i) => first.columns[i] ?? ''), PROBLEM_COLUMN]);
  const last = rows.at(-1) ?? first;
  return {
    csv: header + lines.join(''),
    rows: rows.length,
    nextCursor: first.found > rows.length ? cursorOf(last.table, last.rowNo) : null,
  };
}
