// What a preview does (docs/design/part-40-core.md 5.3, C8 to C14; autobuild/SPEC.md Q40.133,
// Q40.137, Q40.145): what an import would do with every staged row, and why. It writes the staged rows,
// their keys and the run, and never a record, a link or a row of the ledger.
//
//   start         what the preview is of (`beginPreview`): version of the plan, options, staging
//   stepOf        the next page of the phase the cursor stands in; the commit writes what it answers
//   previewCounts the counts, once the phase is `sum`
//
// The phases: `clear` takes off what an earlier preview or load left on the rows, `clear_keys` their
// keys, `keys` and `duplicates` give each row its own key (C12), `check` judges the rows table by
// table in the order they load, `sum` ends. Every step is one page in one commit with the cursor, so
// a run goes on from wherever it was cut off and counts the same.
//
// A table that refers to itself is judged in rounds. Whether the parent of a row will be there is
// known only once every row was looked at: round 0 decides which new rows are written at all and gives
// them their record ids, the next one judges the rows whole. When a row falls out of that round because
// of its reference (`skip_row`), its own children are judged by one round more.
//
// The cursor, the counts and the entries hold names, numbers and codes, never a value of a row.
import { createHash } from 'node:crypto';
import type { JsonObject, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { type IntakePlan, type IntakeValue, loadOrder, type PlanObject } from '@erp/intake';
import { GET_MANY_IDS_MAX, type RecordRow, type RecordStore } from '@erp/records';
import type { MemberAccess } from '../context.ts';
import { labelKey } from '../intake-setup/index.ts';
import { BULK_BATCH_ROWS } from '../limits/bulk.ts';
import {
  type DryRow,
  dryCheck,
  dryRowOf,
  fieldKeys,
  type HeaderColumn,
  type ImportError,
  importEntities,
  lockedFields,
  policyOf,
  readHeader,
  readRow,
  rowErrors,
  writeRow,
} from '../procedures/csv-import.ts';
import { type LoadMark, loadMark } from './known.ts';
import {
  DUPLICATE,
  hashOfRow,
  type IntakeRow,
  ISSUES_MAX,
  linkedOf,
  loadRows,
  markDuplicates,
  outcomeOf,
  type PreparedRow,
  prepareRow,
  type RowContext,
  rowContext,
  writeKeys,
} from './rows.ts';
import { deleteRows, type ProjectOptions, type RunCounts } from './store.ts';
import { filledOf, usesOf } from './unused.ts';

// ---------- what a preview is of ----------

/** What a preview is of; when any of it is another at the end, the preview says nothing any more. */
export type PreviewStart = {
  planVersion: number;
  options: LoadMark['options'];
  onChangedHere: ProjectOptions['onChangedHere'];
  /** The hash of the tables that are ready, with the newest collect run. */
  staging: string;
};

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The plan, the options that decide on a row and the staging of a project, as they are now. */
export async function previewStart(tx: TenantReadTx, projectId: string): Promise<PreviewStart> {
  const at = [tx.tenantId, projectId];
  const [project] = await tx.query<{ version: number; choice: string | null }>(
    `select version, options->>'onChangedHere' as choice from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    at,
  );
  const { options, collectRunId } = await loadMark(tx, projectId);
  const tables = await tx.query<Record<string, unknown>>(
    `select object_no, object_key, signature, rows, bytes::text as bytes from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' order by object_no`,
    at,
  );
  const staging = tables.map((t) => [t.object_no, t.object_key, t.signature, t.rows, t.bytes]);
  return {
    planVersion: project?.version ?? 0,
    options,
    onChangedHere: project?.choice === 'overwrite' ? 'overwrite' : 'skip',
    staging: sha256(JSON.stringify([collectRunId, staging])),
  };
}

// ---------- the cursor ----------

const PHASES = ['clear', 'clear_keys', 'keys', 'duplicates', 'check', 'sum'] as const;
type Phase = (typeof PHASES)[number];
type Outcome = 'create' | 'update' | 'unchanged' | 'skip';

/** What the rows of a table came to in the round that judges them whole. */
type Judgement = Record<Outcome, number> & {
  /** Codes of skips, and their rows. */
  reasons: Record<string, number>;
  /** Codes of values that are not written, and how many, of the rows that are not skipped. */
  issues: Record<string, number>;
  /** Fields an update would empty, and the updates. */
  clears: Record<string, number>;
  /** By field and currency, in minor units. */
  sums: Record<string, Record<string, number>>;
  /** By the place of a column: the rows with a value that needs a new option. */
  options: Record<string, number>;
};
type Tally = {
  /** Its rows as staging counts them, for the progress. */
  staged: number;
  identical: number;
  duplicates: number;
  /** By the place of a column the plan does not write: its filled cells. */
  filled: Record<string, number>;
  judged: Judgement;
};

export type PreviewCursor = {
  start: PreviewStart;
  phase: Phase;
  /** The table: its number in staging while rows are cleared, then its place in the order of loading. */
  table: number;
  /** The last row that is done with. */
  after: number;
  /** Of `check`. */
  round: number;
  /** A new row fell out in this round. */
  isChanged: boolean;
  tallies: Tally[];
  /** For whoever watches the run: rows judged, of all rows of the plan's tables. */
  done: number;
  total: number;
};

const nothingJudged = (): Judgement => ({
  ...{ create: 0, update: 0, unchanged: 0, skip: 0 },
  ...{ reasons: {}, issues: {}, clears: {}, sums: {}, options: {} },
});
const judgedRows = ({ judged }: Tally): number =>
  judged.create + judged.update + judged.unchanged + judged.skip;

/** The sources of the plan in the order they load: a table after those its references lead to. */
const sourcesOf = (plan: IntakePlan): string[] => loadOrder(plan).levels.flat();

/** The cursor of a run that has begun, else null. */
export const previewCursorOf = (cursor: JsonObject): PreviewCursor | null =>
  'start' in cursor ? (cursor as unknown as PreviewCursor) : null;

/** The cursor a preview of `plan` begins with. */
export async function beginPreview(
  tx: TenantReadTx,
  projectId: string,
  plan: IntakePlan,
): Promise<PreviewCursor> {
  const sizes = await tx.query<{ key: string; rows: number }>(
    `select object_key as key, rows from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready'`,
    [tx.tenantId, projectId],
  );
  const rowsOf = new Map(sizes.map(({ key, rows }) => [key, rows]));
  const tallies = sourcesOf(plan).map(
    (source): Tally => ({
      ...{ staged: rowsOf.get(source) ?? 0, identical: 0, duplicates: 0, filled: {} },
      judged: nothingJudged(),
    }),
  );
  return {
    start: await previewStart(tx, projectId),
    ...{ phase: PHASES[0], table: 0, after: 0, round: 0, isChanged: false },
    ...{ tallies, done: 0, total: tallies.reduce((sum, { staged }) => sum + staged, 0) },
  };
}

const nextPhase = (cursor: PreviewCursor): PreviewCursor => ({
  ...cursor,
  phase: PHASES[PHASES.indexOf(cursor.phase) + 1] ?? 'sum',
  ...{ table: 0, after: 0, round: 0, isChanged: false },
});
const nextTable = (cursor: PreviewCursor): PreviewCursor =>
  cursor.table + 1 < cursor.tallies.length
    ? { ...cursor, table: cursor.table + 1, after: 0, round: 0, isChanged: false }
    : nextPhase(cursor);
/** The cursor after a page whose last row is `last`; null: the table has no more. */
const goOn = (cursor: PreviewCursor, last: number | null): PreviewCursor =>
  last === null ? nextTable(cursor) : { ...cursor, after: last };
/** The cursor with another tally of its table. */
const withTally = (cursor: PreviewCursor, change: (tally: Tally) => Tally): PreviewCursor => ({
  ...cursor,
  tallies: cursor.tallies.map((tally, i) => (i === cursor.table ? change(tally) : tally)),
});

// ---------- one slice ----------

/** What the steps of one slice work with. */
export interface PreviewWork {
  db: TenantDb;
  projectId: string;
  plan: IntakePlan;
  /** The tables that are ready. */
  tables: ReadonlyMap<string, { objectNo: number; columns: string[] }>;
  /** Of the project's owner, now. */
  access: MemberAccess;
  rows: RowContext;
  start: PreviewStart;
  /** The most rows of a page; a page of `check` has `BULK_BATCH_ROWS` at most. */
  pageRows: number;
  /** By table. */
  judges: Map<string, RowJudge>;
}

export async function previewWork(
  of: Pick<PreviewWork, 'db' | 'projectId' | 'plan' | 'access' | 'start' | 'pageRows'>,
): Promise<PreviewWork> {
  const { db, projectId, plan, access, start } = of;
  const ready = await db.read((tx) =>
    tx.query<{ key: string; objectNo: number; columns: string[] }>(
      `select object_key as key, object_no as "objectNo", columns from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready'`,
      [tx.tenantId, projectId],
    ),
  );
  const rows = await rowContext({ db, projectId, plan, options: start.options, access });
  const tables = new Map(ready.map(({ key, ...table }) => [key, table]));
  return { ...of, rows, tables, judges: new Map() };
}

/** Writes a step and answers where the preview goes on; for the commit that saves the cursor. */
export type PreviewStep = (tx: TenantWriteTx) => Promise<PreviewCursor>;

/** Reads what the next page needs, and answers what the commit has to write. Not for `sum`. */
export async function stepOf(work: PreviewWork, cursor: PreviewCursor): Promise<PreviewStep> {
  if (cursor.phase === 'clear') return (tx) => clearRows(tx, work, cursor);
  if (cursor.phase === 'clear_keys') return (tx) => clearKeys(tx, work, cursor);
  const source = sourcesOf(work.plan)[cursor.table];
  const object = work.plan.objects.find((one) => one.source === source);
  // A plan without tables, or a table that is gone since: the last commit will say so.
  if (!object || !work.tables.has(object.source)) return async () => nextTable(cursor);
  if (cursor.phase === 'keys') return (tx) => keyRows(tx, work, cursor, object);
  if (cursor.phase === 'check') return checkRows(work, cursor, object);
  return async (tx) => {
    const page = { after: cursor.after, limit: work.pageRows };
    const { last, marked } = await markDuplicates(tx, work.rows, object, page);
    const next = withTally(cursor, (t) => ({ ...t, duplicates: t.duplicates + marked }));
    return goOn(next, last);
  };
}

// ---------- clear, keys ----------

/**
 * Takes off what was decided on a page of rows, of every table of the project. The `result` of an
 * earlier load goes too: with it no later load would take the row.
 */
async function clearRows(
  tx: TenantWriteTx,
  { projectId, pageRows }: PreviewWork,
  cursor: PreviewCursor,
): Promise<PreviewCursor> {
  const rows = await tx.query<{ no: number; row: number }>(
    `select r.object_no as no, r.row_no as row from tenant.intake_rows r
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid
        and (r.object_no, r.row_no) > ($3::int, $4::int)
      order by r.object_no, r.row_no limit $5::int for update`,
    [tx.tenantId, projectId, cursor.table, cursor.after, pageRows],
  );
  // By the primary key, as `writeKeys` does it: every row is there and locked, so none is inserted.
  await tx.query(
    `insert into tenant.intake_rows as r (tenant_id, project_id, object_no, row_no, cells)
     select $1::uuid, $2::uuid, k.no, k.row, '[]' from unnest($3::int[], $4::int[]) as k(no, row)
     on conflict (tenant_id, project_id, object_no, row_no) do update
        set source_key = null, outcome = null, reason = null, issues = '[]', record_id = null,
            result = null
      where r.source_key is not null or r.outcome is not null or r.reason is not null
         or r.issues <> '[]' or r.record_id is not null or r.result is not null`,
    [tx.tenantId, projectId, rows.map(({ no }) => no), rows.map(({ row }) => row)],
  );
  const last = rows.at(-1);
  return !last || rows.length < pageRows
    ? nextPhase(cursor)
    : { ...cursor, table: last.no, after: last.row };
}

async function clearKeys(
  tx: TenantWriteTx,
  { projectId, pageRows }: PreviewWork,
  cursor: PreviewCursor,
): Promise<PreviewCursor> {
  const own = 't.project_id = $3::uuid';
  const gone = await deleteRows(tx, 'intake_keys', own, [projectId], pageRows);
  return gone < pageRows ? nextPhase(cursor) : cursor;
}

/** Gives a page of rows their keys, and counts their cells in the columns the plan does not write. */
async function keyRows(
  tx: TenantWriteTx,
  { projectId, plan, tables, rows, pageRows }: PreviewWork,
  cursor: PreviewCursor,
  object: PlanObject,
): Promise<PreviewCursor> {
  const { after } = cursor;
  const { last, identical } = await writeKeys(tx, rows, object, { after, limit: pageRows });
  const { objectNo = 0, columns = [] } = tables.get(object.source) ?? {};
  const places = usesOf(plan, object.source, columns).flatMap((use, i) =>
    use === 'read' ? [] : [i],
  );
  const filled = await filledOf(tx, { projectId, objectNo }, places, { after, last });
  const next = withTally(cursor, (tally) => ({
    ...tally,
    identical: tally.identical + identical,
    filled: added(tally.filled, Object.fromEntries(filled)),
  }));
  return goOn(next, last);
}

/** The sums of two records of numbers. */
function added(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const sum = { ...a };
  for (const [key, n] of Object.entries(b)) sum[key] = (sum[key] ?? 0) + n;
  return sum;
}
const count = (of: Record<string, number>, key: string, n = 1): void => {
  of[key] = (of[key] ?? 0) + n;
};

// ---------- one row ----------

type RowIssue = PreparedRow['issues'][number];
/** A staged row, with the record id it has by now. */
export interface PreviewRow extends IntakeRow {
  recordId: string | null;
}
/** What an import does with a row. */
export interface JudgedRow {
  outcome: Outcome;
  /** The code of a skip. */
  reason: string | null;
  /** At most `ISSUES_MAX`: of a skip why, first; of any other row the values that are not written. */
  issues: RowIssue[];
  /** The fields an update would empty; empty for any other row. */
  clears: string[];
  /** The record it writes; null for a skip. */
  recordId: string | null;
}

/** What the rows of one table are judged with, for one slice. */
export interface RowJudge {
  rows: RowContext;
  object: PlanObject;
  /** The table has references to itself, which are written in a pass of their own. */
  hasLater: boolean;
  onChangedHere: ProjectOptions['onChangedHere'];
  /** Null: a type the workspace does not have, or not for this person; `prepareRow` skips the rows. */
  type: {
    def: MemberAccess['schema']['types'][number];
    store: RecordStore;
    dry: DryRow;
    keyOf: ReadonlyMap<string, string>;
    /** What `readHeader` says of the columns a row hands over, by their names. */
    headers: Map<string, { columns: HeaderColumn[]; errors: ImportError[] }>;
  } | null;
}

/** The judge of a table, with the person's rights as `access` has them. */
export async function rowJudge(
  db: TenantDb,
  access: MemberAccess,
  plan: IntakePlan,
  object: PlanObject,
  rows: RowContext,
  onChangedHere: ProjectOptions['onChangedHere'],
): Promise<RowJudge> {
  const { target, source } = object;
  const { schema, policy, store } = access;
  const hasLater = loadOrder(plan).later.some((later) => later.object === source);
  const def =
    'typeKey' in target ? schema.types.find(({ key }) => key === target.typeKey) : undefined;
  if (!def) return { rows, object, hasLater, onChangedHere, type: null };
  const rule = policyOf(policy, def.id);
  const locked = lockedFields(rule);
  // A required entity is given by the store: without the entities it would read as `required`. No
  // plan can fill a field of that type, so there is no column of one.
  const entities = await importEntities(db, def, [], locked, true);
  const dry = dryRowOf(access.storeDeps, def, rule, locked, entities);
  const type = { def, store, dry, keyOf: fieldKeys(def), headers: new Map() };
  return { rows, object, hasLater, onChangedHere, type };
}

/** The store, with the records of `ids` read at once: `writeRow` asks for them one by one. */
async function readAtOnce(store: RecordStore, typeId: string, ids: string[]): Promise<RecordStore> {
  const known = new Map<string, RecordRow>();
  for (let from = 0; from < ids.length; from += GET_MANY_IDS_MAX) {
    const page = await store.getMany(typeId, ids.slice(from, from + GET_MANY_IDS_MAX));
    for (const row of page) known.set(row.id, row);
  }
  const get: RecordStore['get'] = async (type, id) =>
    (type === typeId ? known.get(id) : undefined) ?? store.get(type, id);
  return { ...store, get };
}

/** What T06C's own check says of the cells of one pass; empty: it would write them. */
async function refusalsOf(
  type: NonNullable<RowJudge['type']>,
  store: RecordStore,
  { cells }: PreparedRow,
  how: { pass: 1 | 2; isNew: boolean; recordId: string },
): Promise<RowIssue[]> {
  const { def, dry, keyOf, headers } = type;
  const names = Object.keys(cells);
  const name = JSON.stringify(names);
  let header = headers.get(name);
  if (!header) {
    header = readHeader(def, dry.rule, ['id', ...names]);
    headers.set(name, header);
  }
  const issuesOf = (errors: readonly { field: string | null; message: string }[]): RowIssue[] =>
    errors.map(({ field, message }) => ({ field: field ?? '', code: message }));
  const read = readRow(header.columns, [how.recordId, ...Object.values(cells)], keyOf);
  const wrong = [...header.errors, ...read.errors];
  if (wrong.length > 0) return issuesOf(wrong);
  const { id, values } = read;
  try {
    if (!how.isNew) {
      const done = await writeRow(store, def, 'upsert', { id, values }, { dry });
      // Gone since the page was read. T06C would make it anew.
      return done === 'updated' ? [] : [{ field: '', code: 'record_gone' }];
    }
    if (how.pass === 1) {
      // As the row is handed over: the dry check gives the defaults itself, once, as the store does.
      await writeRow(store, def, 'create', { id, values }, { dry });
    } else {
      // Pass 1 will have made the record by then: `writeRow` would not find it and judge a create.
      // An update gets no defaults, and no plan fills a legal entity: there is no context to give.
      dryCheck(def, dry.rule, dry.locked, true, id, values);
    }
    return [];
  } catch (error) {
    return issuesOf(rowErrors(error, keyOf));
  }
}

/** Each issue once, the most a row keeps. */
const kept = (issues: readonly RowIssue[]): RowIssue[] =>
  [...new Map(issues.map((one) => [`${one.field} ${one.code}`, one])).values()].slice(
    0,
    ISSUES_MAX,
  );
const skipOf = (reason: string, issues: readonly RowIssue[]): JudgedRow => ({
  ...{ outcome: 'skip', reason, issues: kept(issues), clears: [], recordId: null },
});

/**
 * Says of each row what an import does with it, with the rights the judge was made with. The rows
 * need their keys, and those their references lead to a judgement or a record id. `isFirst` is round 0
 * of a table with references to itself: it says which new rows will be there, and of a linked row only
 * its record.
 *
 * Beside the outcome of C11 stands T06C's own check of what would be written, for both passes. A new
 * row is judged as `records.create`, which reads nothing, so a role that may create but not read can
 * import. A row that is `unchanged` is not written, so nothing is checked. What is refused of the second
 * pass is a value that is not written: the record is there by then.
 */
export async function judgeRows(
  judge: RowJudge,
  staged: readonly PreviewRow[],
  isFirst = false,
): Promise<JudgedRow[]> {
  const { rows, object, hasLater, onChangedHere, type } = judge;
  await loadRows(rows, object, staged);
  if (type?.dry.documentType) {
    // The documents this import makes: drafts by the time their lines are written.
    for (const target of [...(rows.page?.targets.values() ?? [])].flat()) {
      const isPlanned = target.outcome === 'create' && target.result === null;
      if (isPlanned && target.recordId !== null) {
        type.dry.documents?.set(target.recordId, { values: {} } as RecordRow);
      }
    }
  }

  const seen = staged.map((row) => {
    const { link, record } = linkedOf(rows, object, row);
    const action = link ? 'update' : 'create';
    const prepared = prepareRow(rows, object, row, 1, action);
    const later = hasLater && !isFirst ? prepareRow(rows, object, row, 2, action) : null;
    const decided =
      isFirst && link
        ? { outcome: 'update' as const }
        : outcomeOf({
            ...{ prepared, later, link, record, onChangedHere },
            hash: link && prepared.skip === undefined ? hashOfRow(rows, object, row) : '',
          });
    return { row, link, prepared, later, ...decided };
  });

  const updated = seen.flatMap(({ outcome, link }) =>
    outcome === 'update' && link && !isFirst ? [link.recordId] : [],
  );
  const store = type && (await readAtOnce(type.store, type.def.id, updated));
  const judged: JudgedRow[] = [];
  for (const { row, link, prepared, later, outcome, reason } of seen) {
    const issues = [...prepared.issues, ...(later?.issues ?? [])];
    if (outcome === 'skip') {
      judged.push(skipOf(reason ?? 'forbidden', issues));
      continue;
    }
    const recordId = link?.recordId ?? row.recordId ?? newId();
    const asIs = { outcome, reason: null, issues: kept(issues), clears: [], recordId };
    if (outcome === 'unchanged' || (isFirst && link) || !type || !store) {
      judged.push(asIs);
      continue;
    }
    const isNew = outcome === 'create';
    const [first, ...more] = await refusalsOf(type, store, prepared, { pass: 1, isNew, recordId });
    if (first) {
      judged.push(skipOf(first.code, [first, ...more, ...issues]));
      continue;
    }
    const refused =
      later && Object.keys(later.cells).length > 0
        ? await refusalsOf(type, store, later, { pass: 2, isNew, recordId })
        : [];
    judged.push({
      ...asIs,
      issues: kept([...issues, ...refused]),
      clears: [...prepared.clears, ...(refused.length === 0 ? (later?.clears ?? []) : [])],
    });
  }
  return judged;
}

// ---------- check ----------

/**
 * The most rounds of a table that refers to itself. A chain whose rows each fall out because of the row
 * below them takes one a link; what is left after so many is refused by the load, with its reason.
 */
const ROUNDS_MAX = 10;

/** Keys that are none: how a new option stands in `intake_keys`, under a column no reference has. */
const optionColumn = (place: number): number => -1 - place;

/** The fields of a table whose values are choices, each with the places of the columns it reads. */
const choicesOf = ({ fields }: PlanObject, columns: readonly string[]) =>
  fields.flatMap(({ to, from, transform }) => {
    if (!('map' in transform) || 'system' in to || 'constant' in from) return [];
    const names = 'column' in from ? [from.column] : from.columns;
    const key = 'newField' in to ? to.newField.key : to.fieldKey;
    return [{ key, places: names.map((name) => columns.indexOf(name)).filter((at) => at >= 0) }];
  });
/** The texts of the new options a value needs. */
function newOptionsOf(value: IntakeValue | undefined): string[] {
  if (typeof value !== 'object' || Array.isArray(value)) return [];
  const refs = 'option' in value ? [value.option] : 'options' in value ? value.options : [];
  return refs.flatMap((ref) => ('newOption' in ref ? [labelKey(ref.newOption)] : []));
}

/** The most fields of money a table's sums are made of. */
const MONEY_FIELDS_MAX = 10;
/** The first fields of the workspace the plan fills with money. */
export const moneyOf = ({ fields }: PlanObject): string[] => {
  const keys = fields.flatMap(({ to, transform }) =>
    transform.kind === 'money' && 'fieldKey' in to ? [to.fieldKey] : [],
  );
  return [...new Set(keys)].slice(0, MONEY_FIELDS_MAX);
};

type StagedRow = PreviewRow & { outcome: string | null };

/** Judges a page of the table and answers how it is written. */
async function checkRows(
  work: PreviewWork,
  cursor: PreviewCursor,
  object: PlanObject,
): Promise<PreviewStep> {
  const { db, projectId, plan, access, start, tables, judges, rows: context } = work;
  const { source } = object;
  const { objectNo = 0, columns = [] } = tables.get(source) ?? {};
  let judge = judges.get(source);
  if (!judge) {
    judge = await rowJudge(db, access, plan, object, context, start.onChangedHere);
    judges.set(source, judge);
  }
  const limit = Math.min(work.pageRows, BULK_BATCH_ROWS);
  const rows = await db.read((tx) =>
    tx.query<StagedRow & Record<string, unknown>>(
      `select r.row_no as "rowNo", r.source_key as "sourceKey", r.cells, r.reason, r.outcome,
              r.record_id::text as "recordId"
         from tenant.intake_rows r
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = $3::int
          and r.row_no > $4::int and r.reason is distinct from '${DUPLICATE}'
        order by r.row_no limit $5::int`,
      [tx.tenantId, projectId, objectNo, cursor.after, limit],
    ),
  );
  const isFirst = judge.hasLater && cursor.round === 0;
  const judged = await judgeRows(judge, rows, isFirst);

  const values = rows.map((row) => context.page?.applied.get(row)?.values ?? {});
  const options = new Map<string, { place: number; hash: string }>();
  const tally = structuredClone(cursor.tallies[cursor.table]?.judged ?? nothingJudged());
  if (!isFirst) {
    const [choices, money] = [choicesOf(object, columns), moneyOf(object)];
    for (const [i, { outcome, reason, issues, clears }] of judged.entries()) {
      tally[outcome] += 1;
      if (reason !== null) count(tally.reasons, reason);
      if (outcome !== 'skip') for (const { code } of issues) count(tally.issues, code);
      for (const field of clears) count(tally.clears, field);
      for (const field of money) {
        const value = values[i]?.[field];
        if (typeof value !== 'object' || !('amount' in value)) continue;
        const sums = tally.sums[field] ?? {};
        count(sums, value.currency, value.amount);
        tally.sums[field] = sums;
      }
      const withOption = new Set<number>();
      for (const { key, places } of choices) {
        for (const label of newOptionsOf(values[i]?.[key])) {
          const hash = sha256(label);
          for (const place of places) {
            withOption.add(place);
            options.set(`${place} ${hash}`, { place, hash });
          }
        }
      }
      for (const place of withOption) count(tally.options, `${place}`);
    }
  }
  const fellOut = rows.some(
    ({ outcome }, i) => outcome === 'create' && judged[i]?.outcome === 'skip',
  );

  return async (tx) => {
    await writeJudged(tx, { projectId, objectNo }, rows, judged);
    await writeOptions(tx, { projectId, objectNo }, [...options.values()]);
    const now: PreviewCursor = {
      ...withTally(cursor, (t) => ({ ...t, judged: tally })),
      isChanged: cursor.isChanged || fellOut,
    };
    now.done = Math.max(cursor.done, doneOf(now));
    if (rows.length === limit) return goOn(now, rows.at(-1)?.rowNo ?? null);
    const { hasLater } = judge;
    const isAgain = isFirst || (hasLater && now.isChanged && cursor.round < ROUNDS_MAX);
    if (!isAgain) return nextTable(now);
    return {
      ...withTally(now, (t) => ({ ...t, judged: nothingJudged() })),
      ...{ after: 0, round: cursor.round + 1, isChanged: false },
    };
  };
}

/** The rows of all tables that are judged; never more than the run says it has. */
const doneOf = ({ tallies, total }: PreviewCursor): number =>
  Math.min(
    total,
    tallies.reduce((sum, tally) => sum + judgedRows(tally) + tally.duplicates, 0),
  );

type Place = { projectId: string; objectNo: number };

async function writeJudged(
  tx: TenantWriteTx,
  { projectId, objectNo }: Place,
  rows: readonly StagedRow[],
  judged: readonly JudgedRow[],
): Promise<void> {
  if (rows.length === 0) return;
  const own = [tx.tenantId, projectId, objectNo];
  // Of a table that was deleted since the page was read no row may come back.
  const there = await tx.query<{ rowNo: number }>(
    `select r.row_no as "rowNo" from tenant.intake_rows r
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = $3::int
        and r.row_no >= $4::int and r.row_no <= $5::int
      order by r.row_no for update`,
    [...own, rows[0]?.rowNo, rows.at(-1)?.rowNo],
  );
  const isThere = new Set(there.map(({ rowNo }) => rowNo));
  const given = rows.flatMap(({ rowNo }, i) => {
    const { outcome, reason, issues, recordId } = judged[i] as JudgedRow;
    return isThere.has(rowNo) ? [{ rowNo, outcome, reason, issues, recordId }] : [];
  });
  await tx.query(
    `insert into tenant.intake_rows
            (tenant_id, project_id, object_no, row_no, cells, outcome, reason, issues, record_id)
     select $1::uuid, $2::uuid, $3::int, g."rowNo", '[]', g.outcome, g.reason, g.issues, g."recordId"
       from jsonb_to_recordset($4::jsonb)
         as g("rowNo" int, outcome text, reason text, issues jsonb, "recordId" uuid)
     on conflict (tenant_id, project_id, object_no, row_no) do update
        set outcome = excluded.outcome, reason = excluded.reason, issues = excluded.issues,
            record_id = excluded.record_id`,
    [...own, JSON.stringify(given)],
  );
}

/**
 * Remembers which new options a table needs, so that they can be counted at the end without a value
 * in the cursor: by their hashes, in `intake_keys` under a column number no reference has.
 */
async function writeOptions(
  tx: TenantWriteTx,
  { projectId, objectNo }: Place,
  options: readonly { place: number; hash: string }[],
): Promise<void> {
  if (options.length === 0) return;
  await tx.query(
    `insert into tenant.intake_keys
            (tenant_id, project_id, object_no, column_no, key_hash, row_no)
     select $1::uuid, $2::uuid, $3::int, o.column_no, o.hash, 0
       from unnest($4::int[], $5::text[]) as o(column_no, hash)
     on conflict do nothing`,
    [
      tx.tenantId,
      projectId,
      objectNo,
      options.map(({ place }) => optionColumn(place)),
      options.map(({ hash }) => hash),
    ],
  );
}

// ---------- sum ----------

/** How many different new options the column at each place needs. */
async function distinctOptions(
  tx: TenantReadTx,
  { projectId, objectNo }: Place,
  places: readonly number[],
): Promise<Map<number, number>> {
  if (places.length === 0) return new Map();
  const found = await tx.query<{ place: number; n: number }>(
    `select w.place, (select count(*)::int from tenant.intake_keys k
              where k.tenant_id = $1::uuid and k.project_id = $2::uuid and k.object_no = $3::int
                and k.column_no = -1 - w.place) as n
       from unnest($4::int[]) as w(place)`,
    [tx.tenantId, projectId, objectNo, places],
  );
  return new Map(found.map(({ place, n }) => [place, n]));
}

/**
 * The counts of a preview whose rows are all judged. `rows` of a table is the sum of its outcomes.
 * The sums of money are of every row but the duplicates, whatever becomes of it: of the source.
 */
export async function previewCounts(
  tx: TenantReadTx,
  projectId: string,
  plan: IntakePlan,
  { tallies }: PreviewCursor,
): Promise<RunCounts> {
  const ready = await tx.query<{ no: number; key: string; columns: string[]; rows: number }>(
    `select object_no as no, object_key as key, columns, rows from tenant.intake_objects
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'ready' order by object_no`,
    [tx.tenantId, projectId],
  );
  const tallyOf = new Map(sourcesOf(plan).map((source, i) => [source, tallies[i] as Tally]));
  const planned = new Map(plan.objects.map((object) => [object.source, object]));
  const objects: [string, RunCounts['objects'][string]][] = [];
  const totals: RunCounts['totals'] = [];
  const noHome: RunCounts['noHome'] = { objects: [], columns: [], options: [] };
  for (const { no, key, columns, rows } of ready) {
    const [object, tally] = [planned.get(key), tallyOf.get(key)];
    if (!object || !tally) {
      if (rows > 0) noHome.objects.push({ object: key, rows, reason: 'not_in_plan' });
      continue;
    }
    const { duplicates, identical, filled, judged } = tally;
    const { create, update, unchanged, reasons, issues, clears, sums, options } = judged;
    const count = judgedRows(tally) + duplicates;
    objects.push([
      key,
      {
        ...{ rows: count, create, update, unchanged, skip: judged.skip + duplicates },
        ...{ created: 0, updated: 0, skipped: 0 },
        reasons: duplicates > 0 ? added(reasons, { [DUPLICATE]: duplicates }) : reasons,
        ...{ issues, identicalRows: identical, clears },
      },
    ]);
    for (const fieldKey of moneyOf(object)) {
      const of = Object.entries(sums[fieldKey] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
      for (const [currency, source] of of) {
        totals.push({ object: key, fieldKey, currency, source, written: null });
      }
    }
    if ('newType' in object.target && count > 0) {
      noHome.objects.push({ object: key, rows: count, reason: 'needs_new' });
    }
    const uses = usesOf(plan, key, columns);
    const places = Object.keys(options).map(Number);
    const distinct = await distinctOptions(tx, { projectId, objectNo: no }, places);
    for (const [place, column] of columns.entries()) {
      const cells = filled[place] ?? 0;
      if (cells > 0) {
        const reason = uses[place] === 'new' ? 'needs_new' : 'not_in_plan';
        noHome.columns.push({ object: key, column, filled: cells, reason });
      }
      const [n, inRows] = [distinct.get(place) ?? 0, options[place] ?? 0];
      if (n > 0) noHome.options.push({ object: key, column, distinct: n, count: inRows });
    }
  }
  return { objects: Object.fromEntries(objects), totals, noHome };
}
