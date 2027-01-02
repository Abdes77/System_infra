// Whether a load may start, and its start (docs/design/part-40-core.md 5.4, C7, C14; autobuild/SPEC.md
// Q40.135, Q40.139, Q40.145). The refusals come in the order of `refusals` below, so a person puts one
// thing right after the other. What an import would do without having been asked (change records, leave
// something behind) is refused until the person has named it, and the refusal says what is missing.
//
// Everything is judged before the write, since the cells nobody reads take about a second to count and
// the quota reads the workspace's usage. The commit then locks the project and asks again only what may
// have changed: plan, files and options cannot without taking `preview_run_id` away. The same commit
// takes it away itself, so a preview is used once.
import {
  commitChange,
  ForbiddenError,
  type JsonObject,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { jobEvent } from '@erp/jobs';
import { checkQuota, RECORDS_COUNT } from '../limits/quota.ts';
import { liveRecordsOf } from '../limits/record-count.ts';
import type { TenantContext } from '../middleware/context.ts';
import { LOAD_MARK, loadMark } from './known.ts';
import { checkPlan, needsOf } from './plan.ts';
import {
  change,
  IntakeConflictError,
  type IntakeProject,
  LOAD_JOB,
  ownPlan,
  ownProjectForUpdate,
  ownRun,
  type RunCounts,
  refuseActiveRun,
  refuseUnlessOpen,
  runChanged,
  startIntakeRun,
} from './store.ts';
import { targetsFor } from './targets.ts';
import { unusedOf } from './unused.ts';

/** What the person agrees to; tables and columns by their keys. */
export interface LoadConfirm {
  /** The tables whose rows may change records. */
  updates: readonly string[];
  /** Whether what the workspace does not have yet is left out. */
  leaveOut: boolean;
  /** What of the source stays behind. */
  unusedColumns: readonly { object: string; column: string }[];
  unusedTables: readonly string[];
}
export interface LoadInput {
  projectId: string;
  previewRunId: string;
  confirm: LoadConfirm;
}

/** What `confirm` does not name, in its own form: keys, never a cell or a number of rows. */
export interface Unconfirmed {
  updates: string[];
  unusedColumns: { object: string; column: string }[];
  unusedTables: string[];
}
/** `confirm_updates` or `confirm_columns`; the keys stand in `missing`, not in the message. */
export class UnconfirmedError extends IntakeConflictError {
  readonly missing: Unconfirmed;
  constructor(reason: 'confirm_updates' | 'confirm_columns', missing: Partial<Unconfirmed>) {
    super(reason);
    this.name = 'UnconfirmedError';
    this.missing = { updates: [], unusedColumns: [], unusedTables: [], ...missing };
  }
}

function refuseOtherPreview({ previewRunId }: IntakeProject, given: string): void {
  if (previewRunId !== given) throw new IntakeConflictError('preview_outdated');
}

/** `confirm_updates` for each table with updates that is not named. */
function refuseUpdates({ objects }: RunCounts, confirm: LoadConfirm): void {
  const named = new Set(confirm.updates);
  const updates = Object.entries(objects).flatMap(([key, { update }]) =>
    update > 0 && !named.has(key) ? [key] : [],
  );
  if (updates.length > 0) throw new UnconfirmedError('confirm_updates', { updates });
}

/** `confirm_columns` for each table and column that stays behind now and is not named. */
async function refuseUnused(
  { db }: TenantContext,
  project: IntakeProject,
  confirm: LoadConfirm,
): Promise<void> {
  const unused = await db.read((tx) => unusedOf(tx, project));
  const idOf = ({ object, column }: { object: string; column: string }) =>
    JSON.stringify([object, column]);
  const tables = new Set(confirm.unusedTables);
  const columns = new Set(confirm.unusedColumns.map(idOf));
  const unusedTables = unused.tables.flatMap(({ object }) => (tables.has(object) ? [] : [object]));
  const unusedColumns = unused.columns.flatMap(({ object, column }) =>
    columns.has(idOf({ object, column })) ? [] : [{ object, column }],
  );
  if (unusedTables.length + unusedColumns.length > 0) {
    throw new UnconfirmedError('confirm_columns', { unusedTables, unusedColumns });
  }
}

/** Every refusal in its order; what the run is made of when there is none. */
async function refusals(t: TenantContext, { projectId, previewRunId, confirm }: LoadInput) {
  // The records would carry only the name of the person the staff member acts as.
  if (t.session.supportStaffId) throw new ForbiddenError();
  const state = await ownPlan(t.db, t.user.id, projectId);
  const { project, plan } = state;
  const preview = await ownRun(t.db, t.user.id, project.id, previewRunId);
  refuseUnlessOpen(project);
  if (state.hasActiveRun) throw new IntakeConflictError('run_active');
  refuseOtherPreview(project, preview.id);
  // The gate of the procedure asks for `intake.core` only; the job that writes needs this one.
  if (!t.features.includes('records.csv')) throw new IntakeConflictError('imports_off');

  const { issues } = checkPlan({ plan, objects: state.ready, targets: targetsFor(t) });
  const wrong = issues.filter(({ level }) => level === 'error');
  if (wrong.length > 0) {
    throw new ValidationError(wrong.map(({ path, code }) => ({ path, code })));
  }
  const { counts } = preview;
  const needs = needsOf(plan);
  // `needsOf` knows the options the plan names; those only the file holds the preview has found.
  const needsNew = needs.types + needs.fields + needs.options + counts.noHome.options.length > 0;
  if (needsNew && !confirm.leaveOut) throw new IntakeConflictError('configuration_needed');
  refuseUpdates(counts, confirm);
  await refuseUnused(t, project, confirm);

  const creates = Object.values(counts.objects).reduce((sum, { create }) => sum + create, 0);
  // With 0 the quota would still refuse a workspace over its limit, which a mere update is not about.
  if (creates > 0) {
    const { tenant, limits, usage } = t;
    const count = liveRecordsOf(tenant.id);
    await checkQuota({ tenantId: tenant.id, limits, usage, count }, RECORDS_COUNT.key, creates);
  }
  return { project, preview, plan: plan as unknown as JsonObject };
}

/** Starts the load of what the preview `previewRunId` showed, and answers its run. */
export async function startLoad(t: TenantContext, input: LoadInput): Promise<{ runId: string }> {
  const { project: seen, preview, plan } = await refusals(t, input);
  const { leaveOut } = input.confirm;
  const runId = await commitChange(t.db, {
    ...change(t.actor, 'load.start', 'project', seen.id),
    authorize: async () => {},
    apply: async (tx: TenantWriteTx) => {
      const project = await ownProjectForUpdate(tx, t.user.id, seen.id);
      refuseUnlessOpen(project);
      await refuseActiveRun(tx, project.id);
      refuseOtherPreview(project, preview.id);
      const id = await startIntakeRun(tx, {
        projectId: project.id,
        kind: 'load',
        plan: { plan, version: project.planVersion },
        setsOff: project.options.setsOff,
        leaveOut,
      });
      const mark = await loadMark(tx, project.id);
      await tx.query(
        `update tenant.intake_runs set cursor = $3::jsonb, counts = $4::jsonb
          where tenant_id = $1::uuid and id = $2::uuid`,
        [
          tx.tenantId,
          id,
          JSON.stringify({ [LOAD_MARK]: mark }),
          JSON.stringify({ noHome: preview.counts.noHome }),
        ],
      );
      await tx.query(
        `update tenant.intake_projects set preview_run_id = null
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, project.id],
      );
      return id;
    },
    audit: (id) => ({
      ...{ projectId: seen.id, runId: id, previewRunId: preview.id },
      ...{ planVersion: seen.planVersion, leaveOut },
    }),
    events: (id) => [runChanged(seen.id, id, 'queued'), jobEvent(LOAD_JOB, { runId: id })],
  });
  return { runId };
}
