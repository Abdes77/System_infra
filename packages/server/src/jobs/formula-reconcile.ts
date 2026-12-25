// The job `formula.reconcile` (docs/design/part-07.md 2.22, 4.7 "Jobs"; step T07DS08), started by
// every `config.published` (publish, rollback, upgrade): it compares every stored formula of the
// published schema (`save` and `job` fields, T07DS10b) by `formulaHash` with the rows
// of `tenant.computed_fields`. A new or changed hash sets the field's row `filling` from the start
// and queues `formula.recalc { typeId }` in the same change; a field that lost its formula (or
// the field itself) loses its row, and its stored values stay. A second publish during a run sets
// the field `filling` again from the start, so the run restarts with the newer formula.
import { type Change, commitChange, OUTBOX_SOURCE } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobDef,
  jobByName,
  jobEvent,
  onEvent,
} from '@erp/jobs';
import { type FormulaReconcilePlan, reconcileComputed, type SchemaView } from '@erp/records';
import { defaultSchemaOf } from '../usage-sweep.ts';
import { FORMULA_RECALC_JOB } from './formula-recalc.ts';

export const FORMULA_RECONCILE_JOB = 'formula.reconcile';

export interface FormulaReconcileOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/** The record types a reconcile plan set fields `filling` in, each once, in plan order. */
function typesOf(plan: unknown): string[] {
  const filling = (plan as Partial<FormulaReconcilePlan> | null)?.filling;
  if (!Array.isArray(filling)) return [];
  const out: string[] = [];
  for (const f of filling) {
    const typeId = (f as { typeId?: unknown } | null)?.typeId;
    if (typeof typeId === 'string' && !out.includes(typeId)) out.push(typeId);
  }
  return out;
}

/** An outbox row with this many attempts failed for good (`failEvent` of `@erp/db`). */
const FAILED_ATTEMPTS = 10;

/**
 * The daily pass (review G, G3): a record type with a field still `filling` whose
 * `formula.recalc` job is gone or failed for good (killed outside its handler while the tenant's
 * database was away, so that neither the handler nor the job's `failed` could end it) gets the
 * job again; it goes on at the rows' cursor. Resolves to the types it queued.
 */
export async function requeueLostRecalcs(ctx: Pick<JobContext, 'db' | 'actor'>): Promise<string[]> {
  const rows = await ctx.db.read((tx) =>
    tx.query<{ type_id: string }>(
      `select distinct c.type_id::text as type_id from tenant.computed_fields c
        where c.tenant_id = $1::uuid and c.state = 'filling'
          and not exists (select 1 from ${OUTBOX_SOURCE} o
                           where o.tenant_id = c.tenant_id and o.topic = $2
                             and o.payload ->> 'typeId' = c.type_id::text
                             and o.processed_at is null and o.attempts < ${FAILED_ATTEMPTS})
        order by 1`,
      [tx.tenantId, `job.${FORMULA_RECALC_JOB}`],
    ),
  );
  const typeIds = rows.map((r) => r.type_id);
  if (typeIds.length === 0) return [];
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'formula.recalc.requeue',
    object: { kind: 'tenant', id: ctx.db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => typeIds,
    audit: () => ({ typeIds }),
    events: () => typeIds.map((typeId) => jobEvent(FORMULA_RECALC_JOB, { typeId })),
  });
  return typeIds;
}

/**
 * The handler of `formula.reconcile`: loads the published schema of the tenant the run is for and
 * calls `reconcileComputed`; each record type with a field set `filling` gets a
 * `formula.recalc { typeId }` job in the events of the same change, so the state rows and the
 * queued recalculation are one commit, which also records this event done (`ctx.commit`). The
 * event's payload is not read: the published schema of the moment is what counts. A run that
 * finds nothing that differs writes and queues nothing.
 */
export async function reconcileFormulas(
  ctx: JobContext,
  options: FormulaReconcileOptions = {},
): Promise<void> {
  const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
  await reconcileComputed({
    db: ctx.db,
    schema,
    requestId: ctx.idempotencyKey,
    commit: <T>(change: Change<T>): Promise<T> =>
      ctx.commit({
        ...change,
        events: (plan: T) => [
          ...change.events(plan),
          ...typesOf(plan).map((typeId) => jobEvent(FORMULA_RECALC_JOB, { typeId })),
        ],
      }),
  });
  // The schedule's daily run (no event) also takes up a recalculation that was lost.
  if (!ctx.event) await requeueLostRecalcs(ctx);
}

/** Defines `formula.reconcile` on `config.published`, unless this process knows it already. */
export function registerFormulaReconcileJob(options: FormulaReconcileOptions = {}): JobDef {
  const known = jobByName(FORMULA_RECONCILE_JOB);
  if (known) return known;
  const job = defineJob({
    name: FORMULA_RECONCILE_JOB,
    queue: 'automation',
    feature: 'core',
    handler: (ctx) => reconcileFormulas(ctx, options),
  });
  onEvent('config.published', job);
  defineSchedule({ name: FORMULA_RECONCILE_JOB, job, everySeconds: 86400 });
  return job;
}
