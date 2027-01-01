// Starting a workflow run (docs/design/part-08.md 2.32, 2.34, 2.40, 2.41, 4.5). Every way a run
// starts (a record trigger, a schedule, a button, an incoming call, a chained run) goes through
// `startRun`, so its refusals are the engine's front door. In order: the tenant can write (its
// billing stage is neither `restricted` nor `shut`) else `read_only`; the published workflow
// exists, is enabled and has the trigger asked for, else `disabled`; the tenant has every feature
// the body needs, else `feature_off`; a run as the trigger's person has one, else `no_user`; the
// chain is at most 5 deep, else `chain` (and `skipped_chain` rises); the month's runs are under
// `workflows.runsPerMonth`, else `limit` (and `skipped_limit` rises). Then one transaction writes
// the run (a trigger starts a run once: a second insert of its `trigger_key` writes nothing and
// answers `duplicate`), the definition row of its body by hash, `runs` + 1 of today's usage, the
// first step run and its job. With `tx` everything is written into that transaction (a job's
// `ctx.commit`); with `tx: null` `startRun` commits its own change (`workflow.run.start`).
// `cancelRun` and `retryRun` (T08ES03) end a run and start its failed step again.
import { createHash } from 'node:crypto';
import {
  type Actor,
  commitChange,
  type Json,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { cancelJob, enqueueJob } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { canonicalJson, type WorkflowBody, workflowFeatureUnits } from '@erp/workflow';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { archiveNotifications } from '../notifications/notify.ts';
import { queueStepRun } from './advance.ts';
import { workflowLimitsOf } from './limits.ts';
import { publishedConfig } from './principal.ts';
import { addUsage, lockUsage, monthUsage, type UsageCounts } from './usage.ts';

/** The job that runs one step run (T08ES03 defines it); payload `{ runId, stepRunId }`. */
export const WORKFLOWS_STEP_JOB = 'workflows.step';
/** The job that escalates an approval past its due time (T08ES07); payload `{ approvalId }`. */
export const WORKFLOWS_ESCALATE_JOB = 'workflows.escalate';
/** The notification kinds of an approval: asked, and passed on after its due time. */
export const APPROVAL_KIND = 'workflow.approval';
/** An approval rejected because everybody who was asked has left, told to the workflow's owner. */
export const APPROVAL_ENDED_KIND = 'workflow.approval_ended';
export const APPROVAL_ESCALATED_KIND = 'workflow.approval_escalated';
/** The deepest chain of runs started by runs. */
export const MAX_RUN_DEPTH = 5;

/** What started a run. */
export type StartTrigger =
  | {
      kind: 'record';
      typeId: string;
      recordId: string;
      version: number;
      event: string;
      outboxId: string;
    }
  | { kind: 'schedule'; at: Date }
  | { kind: 'button'; recordId?: string; commandId: string }
  | { kind: 'webhook'; receiptDigest: string; input: Record<string, Json> };

export interface StartRunInput {
  workflowId: string;
  trigger: StartTrigger;
  /** The person who caused the trigger, if any. */
  startedBy: string | null;
  /**
   * The staff member of the support session in which that person caused it, if it was one
   * (repair F4): kept on the run, and part of the actor of what the run writes as the person.
   */
  startedByStaff?: string | null;
  /** 1 for a run a trigger started; a run started by a run's write is one deeper. */
  depth: number;
}

export type SkipReason =
  | 'limit'
  | 'chain'
  | 'disabled'
  | 'feature_off'
  | 'read_only'
  | 'no_user'
  | 'duplicate';

export type StartRunResult = { runId: string } | { skipped: SkipReason };

export interface StartRunOptions {
  /** The reader of the tenant's state; default one shared reader (30 s cache). */
  runtime?: RuntimeReader | undefined;
}

/** A row of `tenant.workflow_runs`, as the engine reads it. */
export interface RunRow {
  id: string;
  workflowId: string;
  defHash: string;
  configVersion: number;
  triggerKind: StartTrigger['kind'];
  triggerKey: string;
  typeId: string | null;
  recordId: string | null;
  recordVersion: number | null;
  event: 'created' | 'updated' | 'deleted' | null;
  startedBy: string | null;
  /** The staff member of the support session that started the run; null without one. */
  startedByStaff: string | null;
  principalKind: 'user' | 'role';
  principalUserId: string | null;
  principalRoleId: string | null;
  depth: number;
  status: 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'cancelled';
  errorCode: string | null;
  errorStepId: string | null;
  vars: Record<string, Json>;
  input: Record<string, Json> | null;
  stepsDone: number;
  startedAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
}

/** The columns of `tenant.workflow_runs` in `RunRow` order, for a `select`. */
export const RUN_COLUMNS =
  'id, workflow_id, def_hash, config_version, trigger_kind, trigger_key, type_id, record_id, ' +
  'record_version, event, started_by, started_by_staff, principal_kind, principal_user_id, ' +
  'principal_role_id, depth, status, error_code, error_step_id, vars, input, steps_done, ' +
  'started_at, updated_at, finished_at';

/** A `RunRow` from a row selected with `RUN_COLUMNS`. */
export function runRowOf(r: Record<string, unknown>): RunRow {
  const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
  return {
    id: r.id as string,
    workflowId: r.workflow_id as string,
    defHash: r.def_hash as string,
    configVersion: Number(r.config_version),
    triggerKind: r.trigger_kind as RunRow['triggerKind'],
    triggerKey: r.trigger_key as string,
    typeId: (r.type_id as string | null) ?? null,
    recordId: (r.record_id as string | null) ?? null,
    recordVersion: num(r.record_version),
    event: (r.event as RunRow['event']) ?? null,
    startedBy: (r.started_by as string | null) ?? null,
    startedByStaff: (r.started_by_staff as string | null) ?? null,
    principalKind: r.principal_kind as RunRow['principalKind'],
    principalUserId: (r.principal_user_id as string | null) ?? null,
    principalRoleId: (r.principal_role_id as string | null) ?? null,
    depth: Number(r.depth),
    status: r.status as RunRow['status'],
    errorCode: (r.error_code as string | null) ?? null,
    errorStepId: (r.error_step_id as string | null) ?? null,
    vars: (r.vars as Record<string, Json>) ?? {},
    input: (r.input as Record<string, Json> | null) ?? null,
    stepsDone: Number(r.steps_done),
    startedAt: new Date(r.started_at as string | Date),
    updatedAt: new Date(r.updated_at as string | Date),
    finishedAt: r.finished_at ? new Date(r.finished_at as string | Date) : null,
  };
}

/** A row of `tenant.workflow_step_runs`, as the engine reads it. */
export interface StepRunRow {
  id: string;
  runId: string;
  stepId: string;
  seq: number;
  status: 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped' | 'cancelled';
  commandId: string;
  outboxId: string | null;
  wakeAt: Date | null;
  emailState: 'none' | 'sending' | 'sent' | null;
  output: Record<string, Json>;
  errorCode: string | null;
  errorDetail: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
}

/** The columns of `tenant.workflow_step_runs` in `StepRunRow` order, for a `select`. */
export const STEP_RUN_COLUMNS =
  'id, run_id, step_id, seq, status, command_id, outbox_id, wake_at, email_state, output, ' +
  'error_code, error_detail, started_at, finished_at';

/** A `StepRunRow` from a row selected with `STEP_RUN_COLUMNS`. */
export function stepRunRowOf(r: Record<string, unknown>): StepRunRow {
  const time = (v: unknown): Date | null => (v ? new Date(v as string | Date) : null);
  return {
    id: r.id as string,
    runId: r.run_id as string,
    stepId: r.step_id as string,
    seq: Number(r.seq),
    status: r.status as StepRunRow['status'],
    commandId: r.command_id as string,
    outboxId: (r.outbox_id as string | null) ?? null,
    wakeAt: time(r.wake_at),
    emailState: (r.email_state as StepRunRow['emailState']) ?? null,
    output: (r.output as Record<string, Json>) ?? {},
    errorCode: (r.error_code as string | null) ?? null,
    errorDetail: (r.error_detail as string | null) ?? null,
    startedAt: time(r.started_at),
    finishedAt: time(r.finished_at),
  };
}

/** The codes of a call that failed after the request was sent (../connectors/call.ts). */
const CALL_SENT_CODES = ['timeout', 'response_too_large', 'too_many_redirects'];

/** A failed step run of the same step: what a retry by hand goes on from (`earlierTries`). */
export interface EarlierTry {
  stepRunId: string;
  commandId: string;
  /** Whether it may have sent mail: it had claimed its messages. */
  mailed: boolean;
  /**
   * Whether a call of it may have arrived: one was counted ahead and never given back as refused, or
   * one was answered, or cut off after it was sent.
   */
  called: boolean;
  /** The status of its call that the other system took; null when none is known. */
  taken: number | null;
}

/**
 * The failed step runs of step run `s`'s step before it, oldest first; empty unless a person retried
 * the run: a run does a step once, so another step run of it is there only by `retryRun`. What they
 * had begun may have taken effect, also while nobody heard of it, so the step goes on with their
 * keys (./steps/tries.ts).
 */
export async function earlierTries(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
  s: Pick<StepRunRow, 'runId' | 'stepId' | 'seq'>,
): Promise<EarlierTry[]> {
  // A run that was retried has a step run before this one.
  if (s.seq <= 1) return [];
  const rows = await tx.query<{
    id: string;
    command_id: string;
    mailed: boolean;
    called: boolean;
    taken: number | null;
  }>(
    `select s.id::text as id, s.command_id::text as command_id,
            coalesce(s.email_state, 'none') <> 'none' as mailed,
            s.usage_reserved > 0 or coalesce(c.arrived, false) as called, c.taken
       from tenant.workflow_step_runs s
       left join lateral (
         select bool_or(status < 400 or error_code = any($5::text[])) as arrived,
                min(status) filter (where status < 400) as taken
           from tenant.connector_calls
          where tenant_id = $1::uuid and run_id = $2::uuid and step_run_id = s.id) c on true
      where s.tenant_id = $1::uuid and s.run_id = $2::uuid and s.step_id = $3::uuid
        and s.seq < $4::int and s.status = 'failed'
      order by s.seq`,
    [tx.tenantId, s.runId, s.stepId, s.seq, CALL_SENT_CODES],
  );
  return rows.map(({ id, command_id, mailed, called, taken }) => ({
    stepRunId: id,
    commandId: command_id,
    mailed,
    called,
    taken: taken === null ? null : Number(taken),
  }));
}

/**
 * The entry of a run's `vars` that says it was paused more than 24 hours for the account
 * (`jobs/workflows-step.ts`): it sends nothing by itself any more. No `saveAs` can take the name
 * (`VAR_NAME_PATTERN`), and no formula can read it.
 */
export const ACCOUNT_WAITED_VAR = '@account_waited';
/** The statuses of a run that is over: nothing moves it any more (but `retryRun` of `failed`). */
export const RUN_ENDED: readonly RunRow['status'][] = ['done', 'failed', 'cancelled'];
/** The statuses of a step run that is not over. */
export const STEP_RUN_OPEN: readonly StepRunRow['status'][] = ['queued', 'running', 'waiting'];

/** The sha256 hex of the canonical JSON of a body: the key of its definition row (2.32). */
export function definitionHash(body: unknown): string {
  return createHash('sha256').update(canonicalJson(body)).digest('hex');
}

/** The `trigger_key` of a trigger (2.34): a trigger starts a run of a workflow once. */
export function triggerKeyOf(trigger: StartTrigger): string {
  switch (trigger.kind) {
    case 'record':
      return `rec:${trigger.outboxId}`;
    case 'schedule':
      return `sch:${trigger.at.toISOString()}`;
    case 'button':
      return `btn:${trigger.commandId}`;
    case 'webhook':
      return `hook:${trigger.receiptDigest}`;
  }
}

const sharedRuntime = runtimeReader();

/** Thrown inside the own change of `startRun` to roll back a duplicate; never leaves it. */
class DuplicateRun extends Error {}
/** The month's runs reached `workflows.runsPerMonth` under the lock: the start's change rolls back. */
class RunLimitReached extends Error {}

const noCheck = async (): Promise<void> => {};

/**
 * Whether `body` is a workflow a trigger of kind `kind` may start: enabled, with that trigger
 * kind and a first step. The one test `startRun`, the record-trigger index, the schedules,
 * incoming calls and the button share, so none of them starts what another would refuse.
 */
export function isStartable<K extends WorkflowBody['trigger']['kind']>(
  body: WorkflowBody | null | undefined,
  kind: K,
): body is WorkflowBody & {
  trigger: Extract<WorkflowBody['trigger'], { kind: K }>;
  start: string;
} {
  return body?.enabled === true && body.trigger?.kind === kind && typeof body.start === 'string';
}

/** The published, enabled workflow with the trigger kind asked for and a first step; else null. */
async function publishedWorkflow(
  tenantId: string,
  workflowId: string,
  kind: StartTrigger['kind'],
): Promise<{ body: WorkflowBody; version: number } | null> {
  const published = await publishedConfig(tenantId);
  if (!published) return null;
  const found = published.effective.objects.find(
    (o) => o.kind === 'workflow' && o.id === workflowId,
  );
  if (found?.kind !== 'workflow') return null;
  const body = found.body;
  if (!isStartable(body, kind)) return null;
  return { body, version: published.version };
}

/**
 * The staff member beside the person who started the run: none without a person, whatever the
 * caller hands over (a staff id beside nobody would name a support session that acted as nobody).
 * Exported for its test.
 */
export const staffOf = (s: Pick<StartRunInput, 'startedBy' | 'startedByStaff'>): string | null =>
  s.startedBy === null ? null : (s.startedByStaff ?? null);

/** Adds one to a skipped counter: in `tx`, or in a change of its own. */
async function countSkip(
  db: TenantDb,
  tx: TenantWriteTx | null,
  s: StartRunInput,
  reason: 'limit' | 'chain',
): Promise<void> {
  const counts: Partial<UsageCounts> =
    reason === 'limit' ? { skippedLimit: 1 } : { skippedChain: 1 };
  if (tx) {
    await addUsage(tx, counts);
    return;
  }
  await commitChange(db, {
    actor: {
      userId: s.startedBy,
      staffId: staffOf(s),
      requestId: `wf:skip:${s.workflowId}`,
    },
    action: 'workflow.run.skip',
    object: { kind: 'workflow', id: s.workflowId },
    authorize: noCheck,
    validate: noCheck,
    apply: (t) => addUsage(t, counts),
    audit: () => ({ workflowId: s.workflowId, reason }),
    events: () => [{ topic: 'workflow.run.skip', payload: { workflowId: s.workflowId, reason } }],
  });
}

const INSERT_RUN = `insert into tenant.workflow_runs
  (tenant_id, id, workflow_id, def_hash, config_version, trigger_kind, trigger_key, type_id,
   record_id, record_version, event, started_by, principal_kind, principal_user_id,
   principal_role_id, depth, status, input, started_by_staff)
  values ($1::uuid, $2::uuid, $3::uuid, $4, $5::int, $6, $7, $8::uuid, $9::uuid, $10::int, $11,
          $12::uuid, $13, $14::uuid, $15::uuid, $16::smallint, 'running', $17::jsonb, $18::uuid)
  on conflict (tenant_id, workflow_id, trigger_key) do nothing
  returning id`;
const INSERT_DEFINITION = `insert into tenant.workflow_definitions (tenant_id, workflow_id, hash, body)
  values ($1::uuid, $2::uuid, $3, $4::jsonb)
  on conflict do nothing`;
/** Holds the definition row until the run commits, so `workflows.cleanup` cannot delete it. */
const LOCK_DEFINITION = `select 1 from tenant.workflow_definitions
  where tenant_id = $1::uuid and workflow_id = $2::uuid and hash = $3 for key share`;
const INSERT_STEP_RUN = `insert into tenant.workflow_step_runs
  (tenant_id, id, run_id, step_id, seq, status, command_id, outbox_id)
  values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, 'queued', $5::uuid, $6::uuid)`;

/** The trigger columns of a run: type, record, version, event, input. */
function triggerColumns(
  trigger: StartTrigger,
  body: WorkflowBody,
): [string | null, string | null, number | null, string | null, string | null] {
  switch (trigger.kind) {
    case 'record':
      return [trigger.typeId, trigger.recordId, trigger.version, trigger.event, null];
    case 'button': {
      const recordId = trigger.recordId ?? null;
      const typeId =
        recordId !== null && body.trigger.kind === 'button' ? (body.trigger.typeId ?? null) : null;
      return [typeId, recordId, null, null, null];
    }
    case 'webhook':
      return [null, null, null, null, JSON.stringify(trigger.input)];
    case 'schedule':
      return [null, null, null, null, null];
  }
}

/**
 * The writes of a started run, in `tx`: the run first (nothing else when its trigger key is taken:
 * null), then the definition row, `runs` + 1, the job of the first step and the step run.
 */
async function writeRun(
  tx: TenantWriteTx,
  s: StartRunInput,
  body: WorkflowBody,
  version: number,
): Promise<string | null> {
  const runId = newId();
  const stepRunId = newId();
  const hash = definitionHash(body);
  const [typeId, recordId, recordVersion, event, input] = triggerColumns(s.trigger, body);
  const byRole = body.runAs.kind === 'role';
  const inserted = await tx.query(INSERT_RUN, [
    tx.tenantId,
    runId,
    s.workflowId,
    hash,
    version,
    s.trigger.kind,
    triggerKeyOf(s.trigger),
    typeId,
    recordId,
    recordVersion,
    event,
    s.startedBy,
    byRole ? 'role' : 'user',
    byRole ? null : s.startedBy,
    body.runAs.kind === 'role' ? body.runAs.roleId : null,
    s.depth,
    input,
    staffOf(s),
  ]);
  if (inserted.length === 0) return null;
  // T08ES13: the definition stays locked until the run commits (`workflows.cleanup` skips it); a
  // row a cleanup deleted meanwhile is written again.
  do {
    await tx.query(INSERT_DEFINITION, [tx.tenantId, s.workflowId, hash, canonicalJson(body)]);
  } while ((await tx.query(LOCK_DEFINITION, [tx.tenantId, s.workflowId, hash])).length === 0);
  await addUsage(tx, { runs: 1 });
  const outboxId = await enqueueJob(tx, WORKFLOWS_STEP_JOB, { runId, stepRunId });
  await tx.query(INSERT_STEP_RUN, [
    tx.tenantId,
    stepRunId,
    runId,
    body.start as string,
    newId(),
    outboxId,
  ]);
  return runId;
}

/**
 * Starts a run of the published workflow `s.workflowId` for `s.trigger`, or says why it did not
 * (`{ skipped }`; only `limit` and `chain` write anything: their counter). With `tx` every write
 * goes into that transaction; with `tx: null` into one change of its own (audit action and event
 * `workflow.run.start`, identifiers only). The month's runs are checked against
 * `workflows.runsPerMonth` in that transaction, after `lockUsage` (T08E merge-check L1): with `tx`
 * the lock of today's usage row is held until the caller commits.
 */
export async function startRun(
  db: TenantDb,
  tx: TenantWriteTx | null,
  s: StartRunInput,
  options: StartRunOptions = {},
): Promise<StartRunResult> {
  if (!Number.isInteger(s.depth) || s.depth < 1) {
    throw new TypeError('startRun: depth must be an integer of 1 or more');
  }
  if (tx && tx.tenantId !== db.tenantId) {
    throw new TypeError('startRun: the transaction is not of the database tenant');
  }
  const state = await (options.runtime ?? sharedRuntime).get(db.tenantId);
  if (
    state?.status !== 'active' ||
    state.billing.stage === 'restricted' ||
    state.billing.stage === 'shut'
  ) {
    return { skipped: 'read_only' };
  }
  const workflow = await publishedWorkflow(db.tenantId, s.workflowId, s.trigger.kind);
  if (!workflow) return { skipped: 'disabled' };
  const { body, version } = workflow;
  if (!workflowFeatureUnits(body).every((key) => state.features.includes(key))) {
    return { skipped: 'feature_off' };
  }
  if (body.runAs.kind === 'trigger' && s.startedBy === null) return { skipped: 'no_user' };
  if (s.depth > MAX_RUN_DEPTH) {
    await countSkip(db, tx, s, 'chain');
    return { skipped: 'chain' };
  }
  // T08E merge-check L1: the month's runs are read under the lock of today's usage row, in the
  // transaction that writes the run, so starts at the same time cannot pass the limit together.
  const runsPerMonth = workflowLimitsOf(state.limits).runsPerMonth;
  const underLimit = async (t: TenantWriteTx): Promise<boolean> => {
    await lockUsage(t);
    return (await monthUsage(t)).runs < runsPerMonth;
  };

  if (tx) {
    if (!(await underLimit(tx))) {
      await countSkip(db, tx, s, 'limit');
      return { skipped: 'limit' };
    }
    const runId = await writeRun(tx, s, body, version);
    return runId === null ? { skipped: 'duplicate' } : { runId };
  }
  const requestId = `wf:start:${s.workflowId}`;
  try {
    const runId = await commitChange<string>(db, {
      actor: { userId: s.startedBy, staffId: staffOf(s), requestId },
      action: 'workflow.run.start',
      object: { kind: 'workflow', id: s.workflowId },
      authorize: noCheck,
      validate: noCheck,
      async apply(t) {
        if (!(await underLimit(t))) throw new RunLimitReached();
        const id = await writeRun(t, s, body, version);
        if (id === null) throw new DuplicateRun();
        return id;
      },
      audit: (runId) => ({ workflowId: s.workflowId, runId, trigger: s.trigger.kind }),
      events: (runId) => [
        { topic: 'workflow.run.start', payload: { workflowId: s.workflowId, runId } },
      ],
    });
    return { runId };
  } catch (error) {
    if (error instanceof DuplicateRun) return { skipped: 'duplicate' };
    if (error instanceof RunLimitReached) {
      await countSkip(db, null, s, 'limit');
      return { skipped: 'limit' };
    }
    throw error;
  }
}

/** The run `runId` of the transaction's tenant, locked for this transaction; null when none. */
async function lockedRun(tx: TenantWriteTx, runId: string): Promise<RunRow | null> {
  if (!UUID.test(runId)) return null;
  const [row] = await tx.query(
    `select ${RUN_COLUMNS} from tenant.workflow_runs
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, runId],
  );
  return row ? runRowOf(row) : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ends the open run `runId` as `cancelled` (2.32 `workflows.cancel`), in one change (audit action
 * and event `workflow.run.cancel`, identifiers only): its open step runs (`queued`, `running`,
 * `waiting`) become `cancelled` and their queued jobs are taken back (`cancelJob` of `outbox_id`),
 * its open approvals become `cancelled` with their escalation jobs taken back and the notifications
 * of both approval kinds archived. An unknown run is
 * `NotFoundError`; a run that is over (`done`, `failed`, `cancelled`) is `ValidationError` with
 * code `not_open`. Who may cancel is the caller's check.
 */
export async function cancelRun(db: TenantDb, actor: Actor, runId: string): Promise<void> {
  await commitChange(db, {
    actor,
    action: 'workflow.run.cancel',
    object: { kind: 'workflow_run', id: runId },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const run = await lockedRun(tx, runId);
      if (!run) throw new NotFoundError('unknown workflow run');
      if (RUN_ENDED.includes(run.status)) {
        throw new ValidationError([{ path: 'runId', code: 'not_open' }]);
      }
      const steps = await tx.query<{ outbox_id: string | null }>(
        `update tenant.workflow_step_runs
            set status = 'cancelled', finished_at = now()
          where tenant_id = $1::uuid and run_id = $2::uuid
            and status in ('queued', 'running', 'waiting')
        returning outbox_id::text as outbox_id`,
        [tx.tenantId, run.id],
      );
      const approvals = await tx.query<{ id: string; escalate_outbox_id: string | null }>(
        `update tenant.workflow_approvals
            set state = 'cancelled', decided_at = now()
          where tenant_id = $1::uuid and run_id = $2::uuid and state = 'open'
        returning id::text as id, escalate_outbox_id::text as escalate_outbox_id`,
        [tx.tenantId, run.id],
      );
      for (const approval of approvals) {
        for (const kind of [APPROVAL_KIND, APPROVAL_ESCALATED_KIND]) {
          await archiveNotifications(tx, { kind, dedupeKey: approval.id });
        }
      }
      const jobs = [
        ...steps.map((s) => s.outbox_id),
        ...approvals.map((a) => a.escalate_outbox_id),
      ];
      for (const outboxId of jobs) if (outboxId) await cancelJob(tx, outboxId);
      await tx.query(
        `update tenant.workflow_runs
            set status = 'cancelled', finished_at = now(), updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, run.id],
      );
      return { runId: run.id, workflowId: run.workflowId };
    },
    audit: (r) => r,
    events: (r) => [{ topic: 'workflow.run.cancel', payload: r }],
  });
}

/**
 * Starts the failed step of the failed run `runId` again (2.42 `workflows.retry`), in one change
 * (audit action and event `workflow.run.retry`, identifiers only): the run is `running` again
 * without its error and its end, and the step it failed at gets a new step run (the next `seq`)
 * with a new `command_id` and its job, made by the step-run creation of `advanceRun`. What the failed
 * step runs had begun goes on under their keys (`earlierTries`), so nothing happens twice. An unknown
 * run is `NotFoundError`; a run that is not `failed` is `ValidationError` with code `not_failed`.
 * Who may retry is the caller's check.
 */
export async function retryRun(db: TenantDb, actor: Actor, runId: string): Promise<void> {
  await commitChange(db, {
    actor,
    action: 'workflow.run.retry',
    object: { kind: 'workflow_run', id: runId },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const run = await lockedRun(tx, runId);
      if (!run) throw new NotFoundError('unknown workflow run');
      if (run.status !== 'failed') {
        throw new ValidationError([{ path: 'runId', code: 'not_failed' }]);
      }
      const [failed] = await tx.query<{ step_id: string }>(
        `select step_id::text as step_id from tenant.workflow_step_runs
          where tenant_id = $1::uuid and run_id = $2::uuid and status = 'failed'
          order by seq desc limit 1`,
        [tx.tenantId, run.id],
      );
      const stepId = failed?.step_id ?? run.errorStepId;
      if (!stepId) throw new ValidationError([{ path: 'runId', code: 'not_failed' }]);
      await tx.query(
        `update tenant.workflow_runs
            set status = 'running', error_code = null, error_step_id = null, finished_at = null,
                vars = vars - $3::text, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, run.id, ACCOUNT_WAITED_VAR],
      );
      const stepRunId = await queueStepRun(tx, run.id, stepId);
      return { runId: run.id, workflowId: run.workflowId, stepRunId };
    },
    audit: (r) => r,
    events: (r) => [{ topic: 'workflow.run.retry', payload: r }],
  });
}
