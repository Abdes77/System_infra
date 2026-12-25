// The job `formula.recompute` (docs/design/part-07.md 2.21, 4.7 "Jobs"; step T07DS10b; Q7.64):
// stored values from other records (`job` fields) follow every change of their source records
// within seconds. It takes every `record.*` event and `formula.values.changed { typeId, ids }`
// (computed values the system changed: a recalculation, or a `job` value another run changed, so
// chained values follow), and its own continuation `job.formula.recompute`. It returns at once
// when the event's type is neither a source of a `job` field nor a type with `job` fields.
// Otherwise `recomputeChanged` of the store computes, as the system, the changed records' own
// `job` fields (a new invoice gets its total, a repointed invoice the new `customer.country`) and
// the records that read them, found through `tenant.record_links` and `tenant.formula_links`
// (never the record index), 200 per run. No version, history row or `record.*` event is written.
import type { Change, Json } from '@erp/db';
import { defineJob, type JobContext, type JobDef, jobByName, jobEvent, onEvent } from '@erp/jobs';
import {
  FORMULA_VALUES_CHANGED,
  RECOMPUTE_CAUSES,
  RECOMPUTE_PAGE_MAX,
  type RecomputeCause,
  type RecomputeNext,
  recomputeChanged,
  recomputeReaches,
  type SchemaView,
} from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';

export const FORMULA_RECOMPUTE_JOB = 'formula.recompute';
/** Records computed per run (design 4.7). */
export const FORMULA_RECOMPUTE_PAGE = RECOMPUTE_PAGE_MAX;

export interface FormulaRecomputeOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** Records per run; default 200. */
  page?: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** What a run works on: the changed records, why, and where an earlier run stopped. */
interface RecomputeWork {
  typeId: string;
  ids: string[];
  cause: RecomputeCause;
  from?: RecomputeNext;
}

const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/**
 * The work an event names: `record.<…>` `{ typeId, id }` (`record.deleted`: cause `deleted`,
 * every other: `saved`), `formula.values.changed { typeId, ids }` (cause `values`), and the
 * continuation `job.formula.recompute { typeId, ids, cause, stage, cursor }`. Null for anything
 * else. Ids are only read here; the store looks them up in the run's tenant.
 */
export function workOf(ctx: Pick<JobContext, 'event'>): RecomputeWork | null {
  const event = ctx.event;
  const payload = event?.payload;
  if (!event || typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return null;
  }
  const p = payload as Record<string, unknown>;
  if (!isId(p.typeId)) return null;
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isId) : []);
  if (event.topic.startsWith('record.')) {
    const id = p.id ?? p.recordId;
    if (!isId(id)) return null;
    return {
      typeId: p.typeId,
      ids: [id],
      cause: event.topic === 'record.deleted' ? 'deleted' : 'saved',
    };
  }
  if (event.topic === FORMULA_VALUES_CHANGED) {
    const ids = list(p.ids);
    return ids.length > 0 ? { typeId: p.typeId, ids, cause: 'values' } : null;
  }
  if (event.topic === `job.${FORMULA_RECOMPUTE_JOB}`) {
    const ids = list(p.ids);
    const cause = RECOMPUTE_CAUSES.find((c) => c === p.cause);
    const stage = p.stage;
    if (ids.length === 0 || cause === undefined) return null;
    if (typeof stage !== 'number' || !Number.isInteger(stage) || stage < 0) return null;
    const cursor = isId(p.cursor) ? p.cursor : null;
    return { typeId: p.typeId, ids, cause, from: { stage, cursor } };
  }
  return null;
}

/**
 * The handler of `formula.recompute`. Loads the published schema of the run's tenant and returns
 * at once when the event's type reaches no `job` field (`recomputeReaches`). Otherwise one call of
 * `recomputeChanged` (at most 200 records) committed with `ctx.commit`, so the values and this
 * event's "done" are one commit. When targets are left, the same change queues the continuation
 * `job.formula.recompute` with the changed ids and the cursor in its payload, which the next run
 * takes up: the event that started a run never runs twice, and the continuation never repeats
 * records already done. Values that did not change emit no event, so the job cannot loop.
 */
export async function recomputeFormulas(
  ctx: JobContext,
  options: FormulaRecomputeOptions = {},
): Promise<void> {
  const work = workOf(ctx);
  if (!work) return;
  const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
  if (!recomputeReaches(schema, work.typeId)) return;
  const nextOf = (r: unknown): RecomputeNext | null =>
    (r as { next?: RecomputeNext | null } | null)?.next ?? null;
  await recomputeChanged(
    {
      db: ctx.db,
      schema,
      requestId: ctx.idempotencyKey,
      commit: <T>(change: Change<T>): Promise<T> =>
        ctx.commit({
          ...change,
          events: (r: T) => {
            const next = nextOf(r);
            if (next === null) return change.events(r);
            const payload: Json = {
              typeId: work.typeId,
              ids: work.ids,
              cause: work.cause,
              stage: next.stage,
              cursor: next.cursor,
            };
            return [...change.events(r), jobEvent(FORMULA_RECOMPUTE_JOB, payload)];
          },
        }),
    },
    {
      typeId: work.typeId,
      ids: work.ids,
      cause: work.cause,
      ...(work.from ? { from: work.from } : {}),
      limit: options.page ?? FORMULA_RECOMPUTE_PAGE,
    },
  );
}

// Never a reason to ask before a save: the job writes computed values only, with no version and no
// `record.*` event, so it starts nothing else and reaches nobody.
registerRecordReaction(FORMULA_RECOMPUTE_JOB, async () => false);

/** Defines `formula.recompute` on `record.*` and `formula.values.changed`, unless known already. */
export function registerFormulaRecomputeJob(options: FormulaRecomputeOptions = {}): JobDef {
  const known = jobByName(FORMULA_RECOMPUTE_JOB);
  if (known) return known;
  // Also started by its own continuation (topic `job.formula.recompute`).
  const job = defineJob({
    name: FORMULA_RECOMPUTE_JOB,
    queue: 'automation',
    feature: 'core',
    handler: (ctx) => recomputeFormulas(ctx, options),
  });
  onEvent('record.*', job);
  onEvent('formula.values.changed', job);
  return job;
}
