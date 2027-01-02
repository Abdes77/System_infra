// What the person sees of a preview (docs/design/part-40-core.md 4.3 and 5.3; autobuild/SPEC.md Q40.133,
// Q40.145): its start, its counts, and examples of the rows as they will look.
//
//   startPreview  the checks, then the run and the event of its job, in one commit
//   readPreview   the newest preview that ended well, with at most `EXAMPLES` examples
//   runsShown     any run as a procedure answers it: its counts with the rights of now
//
// An example is made when it is asked for, from the staged row, with `judgeRows` of the preview and the
// store and policy of the person who asks, now: the outcome the run wrote only chooses the rows. A field
// hidden since the run is named nowhere, in the counts and sums neither, and of a record the person
// cannot read is said what is said of one that is deleted. A value is what the source gives, never what
// a record holds.
import { createHash } from 'node:crypto';
import {
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import type { IntakePlan, IntakeValue, PlanObject, TargetType } from '@erp/intake';
import { jobEvent } from '@erp/jobs';
import { defaultEntity } from '@erp/records/entities';
import type { MemberAccess } from '../context.ts';
import { quotaLimit, RECORDS_COUNT, usageNow, usedOf } from '../limits/quota.ts';
import { recordsNow } from '../limits/record-room.ts';
import type { TenantContext } from '../middleware/context.ts';
import { policyOf } from '../procedures/csv-import.ts';
import { checkPlan, needsOf } from './plan.ts';
import { type JudgedRow, judgeRows, type PreviewRow, type RowJudge, rowJudge } from './preview.ts';
import { prepareRow, rowContext } from './rows.ts';
import {
  change,
  IntakeConflictError,
  type IntakeProject,
  type IntakeRun,
  ownPlan,
  ownProject,
  ownProjectForUpdate,
  ownRun,
  PREVIEW_JOB,
  type RunCounts,
  type RunView,
  refusePlanChange,
  runChanged,
  runView,
  startIntakeRun,
} from './store.ts';
import { targetsFor } from './targets.ts';
import { unusedOf } from './unused.ts';

/**
 * The rows a load writes in a second, from which `estimatedSeconds` is made: what `pnpm kpi:intake`
 * measured (TIMPSS10: 100,000 records in 991 seconds, the waiting in the queue included).
 */
export const LOAD_ROWS_PER_SECOND = 100;
/**
 * The seconds a load takes however few its rows are, nearly all of them waiting in the queue: 1,000
 * records took 26 seconds (TIMPSS10, review).
 */
export const LOAD_SECONDS_FIXED = 16;

/** The most examples of one answer; the contract allows no more. */
const EXAMPLES = 20;

/** The currency of a workspace without a default entity, as `money.context` answers it. */
const FALLBACK_CURRENCY = 'USD';

// ---------- start ----------

/** Starts a preview of the plan `planVersion` and answers its run. */
export async function startPreview(
  t: TenantContext,
  projectId: string,
  planVersion: number,
): Promise<string> {
  const seen = await ownProject(t.db, t.user.id, projectId);
  const targets = targetsFor(t);
  return commitChange(t.db, {
    ...change(t.actor, 'preview.start', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx: TenantWriteTx) => {
      // With the project locked, so that the plan and the tables checked are those of the run.
      await ownProjectForUpdate(tx, t.user.id, seen.id);
      const inside: TenantDb = { tenantId: tx.tenantId, read: (fn) => fn(tx) };
      const state = await ownPlan(inside, t.user.id, seen.id);
      refusePlanChange(state, planVersion);
      if (state.plan === null) throw new IntakeConflictError('no_plan');
      if (state.ready.length === 0) throw new IntakeConflictError('nothing_staged');
      const { issues } = checkPlan({ plan: state.plan, objects: state.ready, targets });
      const wrong = issues.filter(({ level }) => level === 'error');
      if (wrong.length > 0) {
        throw new ValidationError(wrong.map(({ path, code }) => ({ path, code })));
      }
      return startIntakeRun(tx, { projectId: seen.id, kind: 'preview' });
    },
    audit: (runId) => ({ projectId: seen.id, runId, planVersion }),
    events: (runId) => [runChanged(seen.id, runId, 'queued'), jobEvent(PREVIEW_JOB, { runId })],
  });
}

// ---------- what may be named ----------

/** Whether the person may be told of a field of a table of the plan. */
type Shows = (source: string, fieldKey: string) => boolean;

/** The fields of the plan the person sees now, and those it only wants to make. */
function showsOf(plan: IntakePlan | null, targets: readonly TargetType[]): Shows {
  const seen = new Map(targets.map(({ key, fields }) => [key, fields.map((field) => field.key)]));
  const shown = new Map(
    (plan?.objects ?? []).map(({ source, target, fields }) => [
      source,
      new Set([
        ...('typeKey' in target ? (seen.get(target.typeKey) ?? []) : []),
        ...fields.flatMap(({ to }) => {
          if ('newField' in to) return [to.newField.key];
          return 'system' in to ? [to.system] : [];
        }),
      ]),
    ]),
  );
  return (source, fieldKey) => shown.get(source)?.has(fieldKey) === true;
}

/** The counts without the fields the person cannot see: neither named nor set to 0. */
const shownCounts = (counts: RunCounts, shows: Shows): RunCounts => ({
  ...counts,
  objects: Object.fromEntries(
    Object.entries(counts.objects).map(([source, { clears, ...table }]) => [
      source,
      {
        ...table,
        ...(clears && {
          clears: Object.fromEntries(Object.entries(clears).filter(([key]) => shows(source, key))),
        }),
      },
    ]),
  ),
  totals: counts.totals.filter(({ object, fieldKey }) => shows(object, fieldKey)),
});

/** A sum as a load keeps it; `readBy`: it was read with a right to some records of the type only. */
export type StoredTotal = RunCounts['totals'][number] & { readBy?: string };

/** The `readKeyOf` of a person who may read every record of the type. */
export const READS_ALL = 'all';
/**
 * Which records of a type the person may read, as a text that is equal for equal rules: a sum over
 * records is theirs only while it is. A rule that follows links depends on the rules of other types.
 */
export function readKeyOf(policy: MemberAccess['policy'], typeId: string): string {
  const read = policyOf(policy, typeId)?.read;
  if (read?.allow === true && read.when === undefined && read.via === undefined) return READS_ALL;
  const rules = read?.via === undefined ? read : [read, policy.types];
  return createHash('sha256')
    .update(JSON.stringify(rules ?? null))
    .digest('hex');
}

/** The tables of the plan whose records the person may read now, each with its `readKeyOf`. */
function readableIn(
  plan: IntakePlan | null,
  { schema, policy }: TenantContext,
): Map<string, string> {
  const readable = new Map(
    schema.types.flatMap(({ id, key }): [string, string][] =>
      policyOf(policy, id)?.read.allow ? [[key, readKeyOf(policy, id)]] : [],
    ),
  );
  return new Map(
    (plan?.objects ?? []).flatMap(({ source, target }): [string, string][] => {
      const key = 'typeKey' in target ? readable.get(target.typeKey) : undefined;
      return key === undefined ? [] : [[source, key]];
    }),
  );
}

/**
 * The plan each of `runs` was made by: a load keeps its own; of a preview it is the project's while
 * that is still the version it judged. A run that is not in the answer has none any more.
 */
async function plansOf(
  { db }: TenantContext,
  projectId: string,
  runs: readonly IntakeRun[],
): Promise<Map<string, IntakePlan>> {
  const found = await db.read((tx) =>
    tx.query<{ id: string; plan: IntakePlan }>(
      `select r.id::text as id, case when r.kind = 'preview' then p.plan else r.plan end as plan
         from tenant.intake_runs r
         join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.id = any($3::uuid[])
          and case when r.kind = 'preview' then r.plan_version = p.version and p.plan is not null
                   else r.plan is not null end`,
      [tx.tenantId, projectId, runs.map(({ id }) => id)],
    ),
  );
  return new Map(found.map(({ id, plan }) => [id, plan]));
}

/** Whether the counts name a field of a record type. */
const namesFields = ({ counts: { objects, totals } }: IntakeRun): boolean =>
  totals.length > 0 || Object.values(objects).some(({ clears }) => clears !== undefined);

/**
 * Runs of a project of the caller as every procedure answers them. What a run may say is decided with
 * the rights of now, whatever they were when it ran: a field or a type hidden since is left out of
 * `totals` and `clears`, and the sum read back from records (`written`) is null for a type the person
 * may still fill but no more read, and for one of which they may read only some records, unless the sum
 * was read with that same right. Of a run whose plan is gone nobody can tell which fields its keys
 * mean, so it names none.
 */
export async function runsShown(
  t: TenantContext,
  projectId: string,
  runs: readonly IntakeRun[],
): Promise<RunView[]> {
  const naming = runs.filter(namesFields);
  if (naming.length === 0) return runs.map(runView);
  const plans = await plansOf(t, projectId, naming);
  const targets = targetsFor(t);
  return runs.map((run) => {
    const plan = plans.get(run.id) ?? null;
    const counts = shownCounts(run.counts, showsOf(plan, targets));
    const readable = readableIn(plan, t);
    const totals = counts.totals.flatMap(({ readBy, ...total }: StoredTotal) => {
      const now = readable.get(total.object);
      if (now !== undefined && (now === READS_ALL || now === readBy)) return [total];
      // A currency only the records hold: its name alone would tell of a stored value.
      if (total.source === 0 && total.written !== null) return [];
      return [{ ...total, written: null }];
    });
    return runView({ ...run, counts: { ...counts, totals } });
  });
}

/** `runsShown` for one run. */
export const runShown = async (t: TenantContext, run: IntakeRun): Promise<RunView> =>
  (await runsShown(t, run.projectId, [run]))[0] as RunView;

/** The amounts the plan stores in a currency it fixes, where that is not `usual`. */
const foreignIn = (plan: IntakePlan | null, usual: string, shows: Shows) =>
  (plan?.objects ?? []).flatMap(({ source: object, fields }) =>
    fields.flatMap(({ to, transform }) => {
      if (transform.kind !== 'money' || !('fixed' in transform.currency) || 'system' in to) {
        return [];
      }
      const { fixed: currency } = transform.currency;
      const fieldKey = 'newField' in to ? to.newField.key : to.fieldKey;
      return currency !== usual && shows(object, fieldKey) ? [{ object, fieldKey, currency }] : [];
    }),
  );

// ---------- the examples ----------

export interface ExamplesAsked {
  object?: string | undefined;
  outcome?: JudgedRow['outcome'] | undefined;
  reason?: string | undefined;
  cursor?: string | undefined;
}
export interface PreviewExample
  extends Pick<JudgedRow, 'outcome' | 'reason' | 'issues' | 'clears'> {
  object: string;
  rowNo: number;
  values: Record<string, IntakeValue>;
}

/** Where a page ended: the number of the table and of the row. */
const POSITION = /^(\d{1,9})\.(\d{1,9})$/;
export const cursorOf = (table: number, row: number): string =>
  Buffer.from(`${table}.${row}`, 'latin1').toString('base64url');
export function positionOf(cursor: string | undefined): [table: number, row: number] {
  if (cursor === undefined) return [0, 0];
  const [, table, row] = POSITION.exec(Buffer.from(cursor, 'base64url').toString('latin1')) ?? [];
  if (table === undefined || row === undefined) {
    throw new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);
  }
  return [Number(table), Number(row)];
}

/** The most characters of a text and texts of a list in an example. */
const TEXT_MAX = 500;
const LIST_MAX = 50;
const cutText = (text: string): string =>
  text.length <= TEXT_MAX ? text : [...text.slice(0, 2 * TEXT_MAX)].slice(0, TEXT_MAX).join('');
/** A value short enough to send: a cell may hold megabytes. */
function cutValue(value: IntakeValue): IntakeValue {
  if (typeof value === 'string') return cutText(value);
  if (Array.isArray(value)) return value.slice(0, LIST_MAX).map(cutText);
  if (typeof value !== 'object') return value;
  if ('options' in value) return { options: value.options.slice(0, LIST_MAX) };
  if ('reference' in value) {
    const { object, key } = value.reference;
    return { reference: { object, key: cutText(key) } };
  }
  if ('user' in value) return { user: { by: value.user.by, key: cutText(value.user.key) } };
  return value;
}

/**
 * What a judged row gives the fields the person may fill, without what the import drops. The rows were
 * given to `judgeRows` just before: `prepareRow` asks nothing of the database.
 */
function valuesOf(
  { rows, object }: RowJudge,
  row: PreviewRow,
  { outcome, issues }: JudgedRow,
): Record<string, IntakeValue> {
  const values = rows.page?.applied.get(row)?.values ?? {};
  // What is dropped is the same for a create and an update.
  const dropped = new Set(
    ([1, 2] as const).flatMap((pass) => prepareRow(rows, object, row, pass, 'create').dropped),
  );
  // Of a row that is written each issue is a value that is not; of a skipped one it is the reason.
  const refused = new Set(outcome === 'skip' ? [] : issues.map(({ field }) => field));
  return Object.fromEntries(
    (rows.tables.get(object.source)?.steps ?? []).flatMap(({ key, def, columns }) => {
      const value = values[key];
      if (def === null || value === undefined || refused.has(key)) return [];
      return columns.every((column) => dropped.has(column)) ? [] : [[key, cutValue(value)]];
    }),
  );
}

type ExampleRow = PreviewRow & { table: number };

/** The next rows the run judged, in the order of the tables and their rows; one more than are shown. */
const rowsAsked = (
  tx: TenantReadTx,
  projectId: string,
  tables: readonly number[],
  { outcome, reason, cursor }: ExamplesAsked,
): Promise<ExampleRow[]> => {
  const [table, row] = positionOf(cursor);
  return tx.query<ExampleRow & Record<string, unknown>>(
    `select r.object_no as "table", r.row_no as "rowNo", r.source_key as "sourceKey", r.cells,
            r.reason, r.record_id::text as "recordId"
       from tenant.intake_rows r
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = any($3::int[])
        and (r.object_no, r.row_no) > ($4::int, $5::int) and r.outcome is not null
        and ($6::text is null or r.outcome = $6::text) and ($7::text is null or r.reason = $7::text)
      order by r.object_no, r.row_no limit $8::int`,
    [tx.tenantId, projectId, tables, table, row, outcome ?? null, reason ?? null, EXAMPLES + 1],
  );
};

/** Rows of the preview that counts, each judged with the rights of now. */
async function examplesOf(
  { db }: TenantContext,
  access: MemberAccess,
  { id: projectId, options }: IntakeProject,
  plan: IntakePlan,
  shows: Shows,
  asked: ExamplesAsked,
): Promise<{ examples: PreviewExample[]; nextCursor: string | null }> {
  const context = await rowContext({ db, projectId, plan, options, access });
  const objects = new Map<number, PlanObject>();
  for (const { object, no } of context.tables.values()) {
    if (no !== null && (asked.object ?? object.source) === object.source) objects.set(no, object);
  }
  // No code holds a NUL, and the database takes no text with one.
  if (objects.size === 0 || asked.reason?.includes('\0')) return { examples: [], nextCursor: null };
  const found = await db.read((tx) => rowsAsked(tx, projectId, [...objects.keys()], asked));
  const rows = found.slice(0, EXAMPLES);

  const examples: PreviewExample[] = [];
  for (const [no, object] of [...objects].sort(([a], [b]) => a - b)) {
    const own = rows.filter(({ table }) => table === no);
    if (own.length === 0) continue;
    const judge = await rowJudge(db, access, plan, object, context, options.onChangedHere);
    const judged = await judgeRows(judge, own);
    const { source } = object;
    for (const [i, row] of own.entries()) {
      const one = judged[i] as JudgedRow;
      examples.push({
        object: source,
        rowNo: row.rowNo,
        outcome: one.outcome,
        reason: one.reason,
        issues: one.issues.filter(({ field }) => field === '' || shows(source, field)),
        values: valuesOf(judge, row, one),
        clears: one.clears.filter((field) => shows(source, field)),
      });
    }
  }
  const last = rows.at(-1);
  return {
    examples,
    nextCursor: found.length > rows.length && last ? cursorOf(last.table, last.rowNo) : null,
  };
}

// ---------- the answer ----------

/** The newest preview of the project that ended `done`, and whether it is the one a load may use. */
async function newestPreview(
  tx: TenantReadTx,
  projectId: string,
): Promise<{ id: string; planVersion: number; isCurrent: boolean }> {
  const [run] = await tx.query<{ id: string; planVersion: number; isCurrent: boolean }>(
    `select r.id::text as id, coalesce(r.plan_version, 0) as "planVersion",
            p.preview_run_id is not distinct from r.id as "isCurrent"
       from tenant.intake_runs r
       join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.kind = 'preview'
        and r.state = 'done'
      order by r.created_at desc, r.id desc limit 1`,
    [tx.tenantId, projectId],
  );
  if (!run) throw new IntakeConflictError('no_preview');
  return run;
}

/** The access of a request as the preview takes it; every `tenant` procedure has it whole. */
function accessOf(t: TenantContext): MemberAccess {
  const { storeDeps } = t;
  if (!storeDeps) throw new Error('intake.preview.get was called without the access of a member');
  return { ...t, storeDeps };
}

/** What `intake.preview.get` answers. */
export async function readPreview(
  t: TenantContext,
  { projectId, ...asked }: { projectId: string } & ExamplesAsked,
) {
  const { project, plan } = await ownPlan(t.db, t.user.id, projectId);
  positionOf(asked.cursor);
  const newest = await t.db.read((tx) => newestPreview(tx, project.id));
  const run = await ownRun(t.db, t.user.id, project.id, newest.id);
  const targets = targetsFor(t);
  const shows = showsOf(plan, targets);
  // As `runsShown`: the keys of the counts are those of the plan the run judged.
  const judged = newest.planVersion === project.planVersion ? plan : null;
  const counts = shownCounts(run.counts, showsOf(judged, targets));

  const none = { examples: [] as PreviewExample[], nextCursor: null as string | null };
  let { isCurrent } = newest;
  let shown = none;
  if (isCurrent && plan !== null) {
    const made = await examplesOf(t, accessOf(t), project, plan, shows, asked).then(
      (answer) => ({ answer }),
      (error: unknown) => ({ error }),
    );
    // A preview or a collect that began meanwhile takes the outcomes and keys off the rows, page by
    // page: what was made of them then says nothing, and may not even have been possible.
    const now = await t.db.read((tx) => newestPreview(tx, project.id));
    isCurrent = now.isCurrent && now.id === newest.id;
    if (isCurrent && 'error' in made) throw made.error;
    if (isCurrent && 'answer' in made) shown = made.answer;
  }

  const unused = await t.db.read((tx) => unusedOf(tx, project));
  const usage = await usageNow(t.tenant.id);
  const entity = await defaultEntity(t.db);
  const sum = (of: 'create' | 'update') =>
    Object.values(counts.objects).reduce((n, table) => n + table[of], 0);
  const create = sum('create');
  return {
    runId: newest.id,
    planVersion: newest.planVersion,
    outdated: !isCurrent,
    counts: { objects: counts.objects },
    totals: counts.totals,
    quota: {
      create,
      // What `load.start` will judge by.
      used: await recordsNow(t.tenant.id, t.limits, usedOf(usage, RECORDS_COUNT)),
      limit: quotaLimit(t.limits, RECORDS_COUNT.key),
    },
    mayStillRefuse: true as const,
    estimatedSeconds: isCurrent
      ? LOAD_SECONDS_FIXED + Math.ceil((create + sum('update')) / LOAD_ROWS_PER_SECOND)
      : null,
    needs: needsOf(plan),
    noHome: counts.noHome,
    foreignCurrencies: foreignIn(plan, entity?.baseCurrency ?? FALLBACK_CURRENCY, shows),
    unusedColumns: unused.columns,
    unusedTables: unused.tables,
    ...shown,
  };
}
