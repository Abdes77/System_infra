// The job `workflows.trigger` (docs/design/part-08.md 2.33 to 2.35, 4.5): takes every `record.*`
// event on queue `automation`, so a save does no work for its workflows. Its job feature is `core`
// (always on, as `workflows.step`, T08ES03): the `workflows.core` key is checked here.
//   1. A topic other than `record.created`, `record.updated`, `record.deleted`, a tenant without
//      `workflows.core` or a payload that is not `{ typeId, id, version }`: nothing.
//   2. `matchRecordEvent` (../workflows/triggers.ts): the published, enabled workflows with a
//      record trigger the event starts. None: nothing.
//   3. Depth: `commandIdOf` of the event's version; the step run owning that command id
//      (`workflow_step_runs_command_idx`) gives its run's depth + 1, otherwise 1.
//   4. One `ctx.commit` with the job's completion (audit action `workflow.run.start`, an event
//      `workflow.run.start { workflowId, runId }` per started run and `workflow.run.skip
//      { workflowId, reason }` per workflow not started, identifiers only): `startRun`
//      for each match, trigger key `rec:<event id>`, so a repeated event starts nothing twice. A
//      start at depth 6 is not made and the day's `skipped_chain` rises in the same commit.
import type { JsonObject, TenantDb } from '@erp/db';
import { defineJob, type JobContext, jobByName, onEvent } from '@erp/jobs';
import { commandIdOf, type SchemaView } from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { isQuiet } from '../intake/mark.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { type SkipReason, startRun } from '../workflows/runs.ts';
import { matchRecordEvent, type RecordEventKind, recordTriggersOf } from '../workflows/triggers.ts';

export const WORKFLOWS_TRIGGER_JOB = 'workflows.trigger';

/** The topics the job acts on, and the event each names. */
const TOPICS = new Map<string, RecordEventKind>([
  ['record.created', 'created'],
  ['record.updated', 'updated'],
  ['record.deleted', 'deleted'],
]);

/**
 * The named test seam of this job: `runtime`, when set, is the reader of the tenant's state in
 * place of the shared one (30 s cache). Set only by `../workflows/testing.ts`; null outside tests.
 */
export const triggerJobHooks: { runtime: RuntimeReader | null } = { runtime: null };

const sharedRuntime = runtimeReader();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION_MAX = 2_147_483_647;

function payloadOf(payload: unknown): { typeId: string; id: string; version: number } | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { typeId, id, version } = payload as Record<string, unknown>;
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return null;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  if (typeof version !== 'number' || !Number.isInteger(version)) return null;
  return version >= 1 && version <= VERSION_MAX ? { typeId, id, version } : null;
}

/**
 * The depth of a run the write of version `version` starts: the depth of the run whose step run
 * holds the write's command id, plus one; 1 for a write no step made.
 */
export async function depthOfWrite(
  db: TenantDb,
  typeId: string,
  recordId: string,
  version: number,
): Promise<number> {
  const commandId = await commandIdOf(db, typeId, recordId, version);
  if (commandId === null) return 1;
  const [row] = await db.read((tx) =>
    tx.query<{ depth: number }>(
      `select r.depth from tenant.workflow_step_runs s
         join tenant.workflow_runs r on r.tenant_id = s.tenant_id and r.id = s.run_id
        where s.tenant_id = $1::uuid and s.command_id = $2::uuid`,
      [tx.tenantId, commandId],
    ),
  );
  return row ? Number(row.depth) + 1 : 1;
}

const noCheck = async (): Promise<void> => {};

interface Started {
  started: { workflowId: string; runId: string }[];
  skipped: { workflowId: string; reason: SkipReason }[];
}

async function runTrigger(ctx: JobContext): Promise<void> {
  const event = ctx.event;
  const kind = event ? TOPICS.get(event.topic) : undefined;
  if (!event || kind === undefined) return;
  const runtime = triggerJobHooks.runtime ?? sharedRuntime;
  const state = await runtime.get(ctx.tenantId);
  if (!state?.features.includes('workflows.core')) return;
  const payload = payloadOf(event.payload);
  if (!payload) return;
  const { typeId, id, version } = payload;
  const matches = await matchRecordEvent(
    ctx.db,
    { typeId, recordId: id, version, event: kind },
    { requestId: `wf:trigger:${event.id}` },
  );
  if (matches.length === 0) return;
  if (await isQuiet(ctx.db, payload, 'workflows')) return;
  const depth = await depthOfWrite(ctx.db, typeId, id, version);
  await ctx.commit<Started>({
    actor: ctx.actor,
    action: 'workflow.run.start',
    object: { kind: 'record', id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const out: Started = { started: [], skipped: [] };
      for (const match of matches) {
        const result = await startRun(
          ctx.db,
          tx,
          {
            workflowId: match.workflowId,
            trigger: {
              kind: 'record',
              typeId,
              recordId: id,
              version,
              event: kind,
              outboxId: event.id,
            },
            startedBy: match.startedBy,
            startedByStaff: match.startedByStaff,
            depth,
          },
          { runtime },
        );
        if ('runId' in result)
          out.started.push({ workflowId: match.workflowId, runId: result.runId });
        else out.skipped.push({ workflowId: match.workflowId, reason: result.skipped });
      }
      return out;
    },
    audit: (r): JsonObject => ({
      typeId,
      recordId: id,
      version,
      event: kind,
      depth,
      started: r.started,
      skipped: r.skipped,
    }),
    // Every match gives one event, so the change always has one (`commitChange` needs one).
    events: (r) => [
      ...r.started.map((s) => ({ topic: 'workflow.run.start', payload: s })),
      ...r.skipped.map((s) => ({ topic: 'workflow.run.skip', payload: s })),
    ],
  });
}

/** The types the runs that are not over name: of the record they run on and of their steps. */
const openRunTypes = (db: TenantDb): Promise<string[]> =>
  db.read(async (tx) => {
    const rows = await tx.query<{ type_id: string }>(
      `with open as (
         select distinct workflow_id, def_hash, type_id from tenant.workflow_runs
          where tenant_id = $1::uuid and status in ('running', 'waiting', 'paused')
       )
       select type_id::text as type_id from open where type_id is not null
       union
       select named.id #>> '{}'
         from open
         join tenant.workflow_definitions d
           on d.tenant_id = $1::uuid and d.workflow_id = open.workflow_id and d.hash = open.def_hash
        cross join lateral jsonb_path_query(d.body, 'lax $.steps[*].**.typeId') as named(id)`,
      [tx.tenantId],
    );
    return rows.map((row) => row.type_id);
  });

/** `from` and every type that links lead to from there, in either direction. */
function linkedTypes(schema: SchemaView, from: readonly string[]): Set<string> {
  const links = schema.types.flatMap((type) =>
    type.fields.flatMap((f) => (f.targetTypeId ? [[type.id, f.targetTypeId] as const] : [])),
  );
  const reached = new Set(from);
  for (let before = -1; before !== reached.size; ) {
    before = reached.size;
    for (const [a, b] of links) {
      if (reached.has(a)) reached.add(b);
      if (reached.has(b)) reached.add(a);
    }
  }
  return reached;
}

// The assistant asks before a save a workflow may start on, or that a run already started may read
// later: after a `wait` or an approval a step reads the record, and what formulas and templates
// reach from it through links, as it is then, so the save would decide whether a mail goes out.
// The trigger's `fields` and `when` are not looked at, nor what the open run still has to do: this
// says yes rather once too often. Nor does the feature of the request count: the job reads the
// tenant's own when it runs.
registerRecordReaction('workflows', async (ctx, typeId, event) => {
  const triggers = await recordTriggersOf(ctx.tenant.id, typeId);
  if (triggers.some(({ trigger }) => trigger.on.includes(event))) return true;
  return linkedTypes(ctx.schema, await openRunTypes(ctx.db)).has(typeId);
});

/** Defines the job `workflows.trigger` and its `record.*` subscription once; again: nothing. */
export function registerWorkflowsTriggerJob(): void {
  if (jobByName(WORKFLOWS_TRIGGER_JOB)) return;
  const job = defineJob({
    name: WORKFLOWS_TRIGGER_JOB,
    queue: 'automation',
    feature: 'core',
    handler: runTrigger,
  });
  onEvent('record.*', job);
}
