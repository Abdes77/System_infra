// The job `formula.recalc { typeId }` (docs/design/part-07.md 2.22, 2.23, 4.7 "Jobs"; steps
// T07DS08, T07DS10b), queued by `formula.reconcile`: one slice of `recalcComputed` per run (500
// records of the type for `save` fields, 100 for `job` fields, one change with one audit row),
// `again` while a field of the type is `filling`. A slice that makes a field `ready` also queues
// `formula.recalc` for the other types whose `job` fields read it (they wait for it). The
// values are written as the system without a new version, history row or `record.*` event
// (records.md §6.15). A run that fails is retried by the queue; the fifth failed attempt sets the
// type's `filling` fields `failed` with an error code instead of failing once more.
import { type Change, commitChange, OUTBOX_SOURCE, type TenantDb } from '@erp/db';
import {
  defineJob,
  type JobContext,
  type JobDef,
  type JobResult,
  jobByName,
  jobEvent,
} from '@erp/jobs';
import { failComputed, RECALC_PAGE_MAX, recalcComputed, type SchemaView } from '@erp/records';
import { defaultSchemaOf } from '../usage-sweep.ts';

export const FORMULA_RECALC_JOB = 'formula.recalc';
/** Records per slice (design 2.23). */
export const FORMULA_RECALC_PAGE = RECALC_PAGE_MAX;
/** The attempt that ends the run with `failed` instead of an error (the queue `bulk` gives five). */
export const FORMULA_RECALC_ATTEMPTS = 5;

/** An outbox row with this many attempts failed for good (`failEvent` of `@erp/db`). */
export const FAILED_ATTEMPTS = 10;
/**
 * The condition of an event `o` of the outbox that will still run `formula.recalc` for a type;
 * `$2` is the job's topic. Shared with the daily pass (`formula-reconcile.ts`).
 */
export const OPEN_RECALC = `o.topic = $2 and o.processed_at is null and o.attempts < ${FAILED_ATTEMPTS}`;

export interface FormulaRecalcOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** Records per slice; default 500. */
  page?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/** The record type an event of `formula.recalc` names: `{ typeId }`. */
function typeOf(ctx: Pick<JobContext, 'event'>): string | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { typeId } = payload as Record<string, unknown>;
  return typeof typeId === 'string' && UUID.test(typeId) ? typeId : null;
}

/** The record types a slice names for a recalculation of their own (`queue`), each once. */
function queuedTypes(slice: unknown): string[] {
  const queue = (slice as { queue?: unknown } | null)?.queue;
  if (!Array.isArray(queue)) return [];
  return [...new Set(queue.filter((id): id is string => typeof id === 'string' && UUID.test(id)))];
}

/** The code of a failure: the error's own `code` when it is a short word, never its text. */
export function recalcErrorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && CODE.test(code) ? code : 'recalc_failed';
}

/**
 * The handler of `formula.recalc { typeId }`: loads the published schema of the run's tenant and
 * runs one slice of `recalcComputed`; `{ again: {} }` while a field is still `filling`. A payload
 * that names no type of the tenant ends the run with nothing written. The slice is committed with
 * `commitChange(ctx.db, …)`, not `ctx.commit`: `ctx.commit` records the event done with its first
 * write, and the continuation queued with `again` would then be skipped (as `applyLinkRules` of
 * `record-jobs.ts` says); the runner records the event done when a run ends without `again`, and
 * until then the rows of `computed_fields` are the cursor. A run that throws is retried by the
 * queue; on the fifth attempt (or the queue's last) the type's `filling` fields are set `failed`
 * with the error's code (`recalcErrorCode`) and the run ends without an error.
 */
export async function recalcFormulas(
  ctx: JobContext,
  options: FormulaRecalcOptions = {},
): Promise<JobResult> {
  const typeId = typeOf(ctx);
  if (!typeId) return;
  const commit = <T>(change: Change<T>): Promise<T> => {
    // A run that was cut off writes nothing more; the retry goes on where the rows say.
    if (ctx.signal.aborted) return Promise.reject(new Error('formula.recalc: run cut off'));
    // The types whose `job` fields waited for a field this slice made ready go on, queued in
    // the same change.
    return commitChange(ctx.db, {
      ...change,
      events: (slice: T) => [
        ...change.events(slice),
        ...queuedTypes(slice).map((id) => jobEvent(FORMULA_RECALC_JOB, { typeId: id })),
      ],
    });
  };
  try {
    const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
    const { more } = await recalcComputed(
      { db: ctx.db, schema, commit, requestId: ctx.idempotencyKey },
      { typeId, limit: options.page ?? FORMULA_RECALC_PAGE },
    );
    return more ? { again: {} } : undefined;
  } catch (error) {
    if (!ctx.lastAttempt && ctx.attempt < FORMULA_RECALC_ATTEMPTS) throw error;
    await failComputed(
      { db: ctx.db, schema: { types: [] }, requestId: ctx.idempotencyKey },
      { typeId, code: recalcErrorCode(error) },
    );
    return;
  }
}

/**
 * Whether another open event than `eventId` will recalculate the type: a newer publish set its
 * fields `filling` again and queued its own run, so the end of an older one is not their end
 * (review R5, SHOULD C). `eventId` null: any open event.
 */
async function otherRecalcOpen(
  db: TenantDb,
  typeId: string,
  eventId: string | null,
): Promise<boolean> {
  const found = await db.read((tx) =>
    tx.query(
      `select 1 from ${OUTBOX_SOURCE} o
        where o.tenant_id = $1::uuid and ${OPEN_RECALC} and o.payload ->> 'typeId' = $3
          and ($4::uuid is null or o.id <> $4::uuid)
        limit 1`,
      [tx.tenantId, `job.${FORMULA_RECALC_JOB}`, typeId, eventId],
    ),
  );
  return found.length > 0;
}

/** Defines `formula.recalc`, unless this process knows it already. */
export function registerFormulaRecalcJob(options: FormulaRecalcOptions = {}): JobDef {
  const known = jobByName(FORMULA_RECALC_JOB);
  if (known) return known;
  // Started by `jobEvent` (topic `job.formula.recalc`) in the change of `formula.reconcile`.
  return defineJob({
    name: FORMULA_RECALC_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => recalcFormulas(ctx, options),
    // Failed for good outside the handler (review G, G3): the type's `filling` fields become
    // `failed`, as the handler does on its last attempt, so `formulas.retry` takes them. While
    // another event will still recalculate the type, the fields are that run's and stay `filling`.
    failed: async (ctx) => {
      const typeId = typeOf(ctx);
      if (!typeId || (await otherRecalcOpen(ctx.db, typeId, ctx.event?.id ?? null))) return;
      await failComputed(
        { db: ctx.db, schema: { types: [] }, requestId: ctx.actor.requestId },
        { typeId, code: ctx.code },
      );
    },
  });
}
