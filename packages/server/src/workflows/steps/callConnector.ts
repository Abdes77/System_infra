// The runner of `callConnector` (docs/design/part-08.md 2.30, 2.40, 2.42, 4.5 "Step runners"): an
// operation of one of the tenant's connections, called through T08A's one call function.
//   1. The input: each member a formula (purpose `value`) or a template (`render.ts`), both
//      worked out as the run's principal, never as the system.
//   2. The limit, in a commit of its own (`workflow.step.call_reserve`, identifiers only) that
//      locks the step run and today's usage row (T08E merge-check L1): this UTC month's `calls`
//      + 1 against `workflows.callsPerMonth` (over: `limit_calls`), and the call is counted there
//      ahead (`reserveUsage`), so connector steps running at the same time cannot pass the limit.
//      A step run that reserved already (a job repeated after a crash or a transient failure)
//      checks and counts nothing again; one no longer open (a cancel) calls nothing.
//   3. With no transaction open, `callConnector` (`src/connectors/call.ts`) as the principal's
//      actor, `source: 'workflow'`, the run and step run ids, and the step run id as the
//      idempotency key: a job repeated after a crash between the call and its commit sends the
//      same key, so the outside system can tell the second call from a new one. A step that a person
//      retried sends the key of the try whose call may have arrived (`callKey`), and makes none when it is
//      known to have arrived and nothing uses the answer (`callTaken`). Once the step's time
//      is over no call goes out (`signal`).
//   4. The outcome: `ok` → done with `output: { status, …declared }`, the same under
//      `vars[saveAs]`, and the reserved call kept in the step's commit (`settleUsage` with 1); a
//      transient failure (a timeout, a 5xx or 429) is thrown, so the job is retried with the same
//      key and the same reservation; any other failure fails `connector_refused` (`repeat_refused` when
//      the other system refused the key of an earlier try) with the call's code as the detail (a code, never a value), and its commit gives the reserved call back. What the call returns holds no secret: the gate cleans what it injected, and
//      `callConnector` what the connector names (`cleanSecrets`).
import { commitChange, type Json, type JsonObject } from '@erp/db';
import type { FValue } from '@erp/formula';
import { plain } from '@erp/formula/eval';
import type { Step } from '@erp/workflow';
import { callConnector } from '../../connectors/call.ts';
import { workflowLimitsOf } from '../limits.ts';
import { renderTemplate } from '../render.ts';
import { STEP_RUN_OPEN } from '../runs.ts';
import { lockUsage, monthUsage, reserveUsage, settleUsage } from '../usage.ts';
import type { StepContext, StepOutcome } from './index.ts';
import { defineStepRunner } from './registry.ts';
import { callKey, callTaken } from './tries.ts';

type CallConnectorStep = Extract<Step, { type: 'callConnector' }>;
type InputMember = CallConnectorStep['input'][string];

/** A transient failure of the call: the job throws it and is retried; `code` is the detail. */
export class ConnectorCallTransientError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`callConnector: transient failure ${code}`);
    this.name = 'ConnectorCallTransientError';
    this.code = code;
  }
}

/** A member is a formula (`{ formula }` alone; no language tag is `formula`) or a template. */
const isFormula = (v: InputMember): v is { formula: string } =>
  Object.hasOwn(v, 'formula') &&
  typeof (v as { formula?: unknown }).formula === 'string' &&
  Object.keys(v).length === 1;

/** A formula's value as JSON: a number in digits, money and a duration as their parts. */
export function jsonOfValue(value: FValue | null): Json {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(jsonOfValue);
  if ('currency' in value && 'amount' in value) {
    return { amount: Number(plain(value.amount)), currency: value.currency };
  }
  if ('ms' in value) return Number(plain(value.ms));
  const n = Number(plain(value));
  return Number.isFinite(n) ? n : plain(value);
}

/** The step's input, each member worked out as the run's principal. */
async function inputOf(ctx: StepContext, step: CallConnectorStep): Promise<JsonObject> {
  const input: JsonObject = {};
  for (const [key, member] of Object.entries(step.input)) {
    const value = isFormula(member)
      ? jsonOfValue(await ctx.evaluate(member.formula, 'value'))
      : await renderTemplate(ctx, member);
    // An own data property even for a key like `__proto__`.
    Object.defineProperty(input, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return input;
}

type Reservation = 'reserved' | 'limit' | 'closed';

/**
 * Step 2's commit: under the lock of the step run and of today's usage row, the call counted
 * ahead when the month has room for it (`reserved`), or `limit`; `reserved` at once for a step run
 * that reserved before; `closed` for one that is no longer open.
 */
function reserveCall(ctx: StepContext, limit: number): Promise<Reservation> {
  const { run, stepRun } = ctx;
  return commitChange(ctx.job.db, {
    actor: { userId: null, staffId: null, requestId: `wf:${run.id}:${stepRun.id}` },
    action: 'workflow.step.call_reserve',
    object: { kind: 'workflow_run', id: run.id },
    authorize: async () => {},
    validate: async () => {},
    async apply(tx): Promise<Reservation> {
      const [row] = await tx.query<{ status: string; usage_reserved: number }>(
        `select status, usage_reserved from tenant.workflow_step_runs
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, stepRun.id],
      );
      if (!row || !(STEP_RUN_OPEN as readonly string[]).includes(row.status)) return 'closed';
      if (Number(row.usage_reserved) >= 1) return 'reserved';
      await lockUsage(tx);
      if ((await monthUsage(tx)).calls + 1 > limit) return 'limit';
      await reserveUsage(tx, stepRun.id, 'calls', 1);
      return 'reserved';
    },
    audit: (r) => ({ runId: run.id, stepRunId: stepRun.id, reservation: r }),
    events: (r) => [
      {
        topic: 'workflow.step.call_reserve',
        payload: { runId: run.id, stepRunId: stepRun.id, reservation: r },
      },
    ],
  });
}

defineStepRunner('callConnector', async (ctx): Promise<StepOutcome> => {
  const step = ctx.step as CallConnectorStep;
  const taken = callTaken(ctx);
  if (taken !== null && step.saveAs === undefined)
    return { kind: 'done', output: { status: taken } };
  const input = await inputOf(ctx, step);
  ctx.job.signal.throwIfAborted();
  const reservation = await reserveCall(ctx, workflowLimitsOf(ctx.limits).callsPerMonth);
  if (reservation === 'limit') return { kind: 'fail', code: 'limit_calls' };
  // Closed meanwhile (a cancel): nothing is called, and `advanceRun` records nothing.
  if (reservation === 'closed') return { kind: 'done' };

  const idempotencyKey = callKey(ctx);
  const result = await callConnector(ctx.job.db, ctx.principal.actor, {
    connectionId: step.connectionId,
    operation: step.operation,
    input,
    declared: (step.outputs ?? []).map((o) => ({ name: o.name, pointer: o.pointer, type: o.type })),
    source: 'workflow',
    runId: ctx.run.id,
    stepRunId: ctx.stepRun.id,
    idempotencyKey,
    signal: ctx.job.signal,
    features: ctx.features,
  });
  if (!result.ok) {
    if (result.transient) throw new ConnectorCallTransientError(result.code);
    // Its answer to the key of an earlier try; a connection that is off is no answer of theirs.
    const repeat = idempotencyKey !== ctx.stepRun.id && result.status !== undefined;
    return {
      kind: 'fail',
      code: repeat ? 'repeat_refused' : 'connector_refused',
      detail: result.code,
      // The call was refused: the reserved call is given back.
      inCommit: (tx) => settleUsage(tx, ctx.stepRun.id, 'calls', 0),
    };
  }
  const output: JsonObject = { status: result.status };
  for (const [name, value] of Object.entries(result.output)) {
    if (name === 'status') continue;
    Object.defineProperty(output, name, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return {
    kind: 'done',
    output,
    ...(step.saveAs === undefined ? {} : { vars: { [step.saveAs]: output } }),
    async inCommit(tx) {
      // The call reserved in step 2 is kept (`calls` + 1 in all).
      await settleUsage(tx, ctx.stepRun.id, 'calls', 1);
    },
  };
});
