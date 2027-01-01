// `workflows`: a tenant's workflows (docs/design/part-08.md 2.24, 2.26, 4.3). `check` gives the
// editor the detail of a body's problems: each issue with its step path and, for a formula, its
// character positions, checked against the caller's draft schema with the fields hidden from the
// caller removed, and the feature keys the body needs that are off. Needs the feature
// `workflows.core` and the grant `config.edit.workflows` (`customize` implies it).
//
// The run history (docs/design/part-08.md 2.32, 2.36, 2.40, 4.5): `list` the published workflows
// with their recent runs and the month's usage against the limits, `runs` a page of runs newest
// first, `runGet` one run with its steps (a step's output reduced to identifiers, the branch and
// the status: never a value), `cancel` and `retry`, all with the same feature and grant. `start`
// runs a published, enabled button workflow for any member: the clicker must hold one of the
// trigger's roles (when it lists any) and read the record (also when the run uses a service role).
import { z } from 'zod';
import { procedure } from '../meta.ts';

const edit = {
  feature: 'workflows.core',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

/** A lower-case UUID, as `newId()` makes them. */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** One problem of a body: where (`steps.<step id>.when`, `trigger.fields.0`), what, and for a
 * formula the characters it covers. */
export const workflowIssueSchema = z.object({
  path: z.string(),
  code: z.string(),
  from: z.number().int().optional(),
  to: z.number().int().optional(),
  message: z.string().optional(),
});

/** Runs in one page of `runs`: default and most. */
export const WORKFLOW_RUNS_LIMIT_DEFAULT = 20;
export const WORKFLOW_RUNS_LIMIT_MAX = 50;
/** Characters of a cursor of `runs`. */
export const WORKFLOW_RUNS_CURSOR_MAX = 300;

export const workflowRunStatusSchema = z.enum([
  'running',
  'waiting',
  'paused',
  'done',
  'failed',
  'cancelled',
]);
export const workflowStepStatusSchema = z.enum([
  'queued',
  'running',
  'waiting',
  'done',
  'failed',
  'skipped',
  'cancelled',
]);
export const workflowTriggerKindSchema = z.enum(['record', 'schedule', 'button', 'webhook']);

/** One run as the history shows it. */
export const runItemSchema = z.object({
  id: z.string(),
  workflowId: z.string(),
  /** The workflow's name in the published configuration, else in the body the run started from. */
  workflowName: z.string(),
  triggerKind: workflowTriggerKindSchema,
  status: workflowRunStatusSchema,
  depth: z.number().int(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  /** The id of the step the run failed at. */
  errorStep: z.string().nullable(),
  /** The run's record, when the caller's record store reads it; else null. */
  record: z.object({ typeId: z.string(), recordId: z.string(), label: z.string() }).nullable(),
  /**
   * The person who started the run (`name` `''` for someone no longer a member); null for none, and
   * for a run of a record trigger whose record the caller may not read, unless the caller reads
   * every record of that type: that person is who saved the record.
   */
  startedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
});
export type RunItem = z.infer<typeof runItemSchema>;

/** One step run of `runGet`. */
export const runStepSchema = z.object({
  id: z.string(),
  stepId: z.string(),
  /** The step's name in the run's definition; `''` without one. */
  name: z.string(),
  /** The step's type in the run's definition; `''` when the definition does not hold the step. */
  type: z.string(),
  status: workflowStepStatusSchema,
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  errorCode: z.string().nullable(),
  /** When a waiting step wakes. */
  waitUntil: z.string().nullable(),
  /**
   * The step's output reduced to identifiers, the branch and the status: `branch`, `decision`,
   * `reason` (why an approval was rejected that nobody decided), `approvalId`, `recordId` (only when the caller's store reads the record), `skipped`, `email`,
   * `status`, `waited`. Never a value of a record or of an outside call.
   */
  output: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
});

/** The four workflow limits of the tenant: `runsPerMonth`, `callsPerMonth`, `emailsPerDay`, `active`. */
export const workflowUsageSchema = z.object({
  month: z.object({
    runs: z.number().int(),
    calls: z.number().int(),
    skippedLimit: z.number().int(),
    skippedChain: z.number().int(),
  }),
  today: z.object({ emails: z.number().int() }),
  limits: z.record(z.string(), z.number()),
});

export const workflowListItemSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  triggerKind: workflowTriggerKindSchema,
  enabled: z.boolean(),
  /** Runs started in the last 7 days, and how many of them failed. */
  runs7d: z.number().int(),
  failed7d: z.number().int(),
  /** Runs not over (`running`, `waiting`, `paused`). */
  open: z.number().int(),
});

const member = { feature: 'workflows.core', scope: 'tenant' } as const;

export const workflows = {
  /**
   * The problems of `body` as the workflow `id` of the caller's draft (an id the draft does not
   * hold is a new workflow), sorted by path, code, then `from`; a body of the wrong shape
   * answers its shape issues. A type or field hidden from the caller is answered exactly like
   * one that does not exist. `features`: the keys the body needs that are off, sorted.
   */
  check: procedure({ ...edit, effect: 'read' })
    .input(z.object({ id: idSchema, body: z.unknown() }))
    .output(z.object({ issues: z.array(workflowIssueSchema), features: z.array(z.string()) })),
  /** The published workflows with their runs of the last 7 days, and the usage against the limits. */
  list: procedure({ ...edit, effect: 'read' }).output(
    z.object({ items: z.array(workflowListItemSchema), usage: workflowUsageSchema }),
  ),
  /**
   * Runs, newest first, of one workflow or all, of one status or all, in pages of `limit` (default
   * 20) after the opaque `cursor`.
   */
  runs: procedure({ ...edit, effect: 'read' })
    .input(
      z.object({
        workflowId: idSchema.optional(),
        status: workflowRunStatusSchema.optional(),
        cursor: z.string().max(WORKFLOW_RUNS_CURSOR_MAX).optional(),
        limit: z.number().int().min(1).max(WORKFLOW_RUNS_LIMIT_MAX).optional(),
      }),
    )
    .output(z.object({ items: z.array(runItemSchema), nextCursor: z.string().nullable() })),
  /** One run with its step runs in order; `NOT_FOUND` for an id of no run. */
  runGet: procedure({ ...edit, effect: 'read' })
    .input(z.object({ runId: idSchema }))
    .output(z.object({ run: runItemSchema, steps: z.array(runStepSchema) })),
  /**
   * Cancels one run (`runId`; `NOT_FOUND` for an id of no run, `0` for a run already over) or
   * every open run of a workflow (`workflowId`): their open steps, jobs and approvals end with it.
   */
  cancel: procedure({ ...edit, effect: 'change' })
    .input(z.union([z.strictObject({ runId: idSchema }), z.strictObject({ workflowId: idSchema })]))
    .output(z.object({ cancelled: z.number().int() })),
  /** Starts the failed step of a failed run again; `VALIDATION` code `not_failed` otherwise. */
  retry: procedure({ ...edit, effect: 'change' })
    .input(z.object({ runId: idSchema }))
    .output(z.object({ ok: z.literal(true) })),
  /**
   * Starts the published, enabled button workflow `workflowId` (on `recordId`) for the caller, once
   * per `commandId` (the same id again answers the same run). `NOT_FOUND` for any other workflow or
   * one whose features are off; `FORBIDDEN` when the trigger lists roles the caller holds none of,
   * or the caller cannot read the record; `VALIDATION` code `limit_runs` over the month's runs.
   */
  start: procedure({ ...member, effect: 'change' })
    .input(z.object({ workflowId: idSchema, recordId: idSchema.optional(), commandId: idSchema }))
    .output(z.object({ runId: z.string() })),
};
