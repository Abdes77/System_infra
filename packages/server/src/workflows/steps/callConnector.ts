// The runner of `callConnector` (docs/design/part-08.md 2.30, 2.40, 2.42, 4.5 "Step runners"): an
// operation of one of the tenant's connections, called through T08A's one call function.
//   1. The limit: this UTC month's `calls` against `workflows.callsPerMonth` (`limit_calls`).
//   2. The input: each member a formula (purpose `value`) or a template (`render.ts`), both
//      worked out as the run's principal, never as the system.
//   3. With no transaction open, `callConnector` (`src/connectors/call.ts`) as the principal's
//      actor, `source: 'workflow'`, the run and step run ids, and the step run id as the
//      idempotency key: a job repeated after a crash between the call and its commit sends the
//      same key, so the outside system can tell the second call from a new one.
//   4. The outcome: `ok` → done with `output: { status, …declared }`, the same under
//      `vars[saveAs]`, and today's `calls` + 1 in the step's commit; a transient failure (a
//      timeout, a 5xx or 429) is thrown, so the job is retried with the same key; any other
//      failure fails `connector_refused` with the call's code as the detail (a code, never a
//      value). What the call returns holds no secret: the gate cleans what it injected, and
//      `callConnector` what the connector names (`cleanSecrets`).
import type { Json, JsonObject } from '@erp/db';
import type { FValue } from '@erp/formula';
import { plain } from '@erp/formula/eval';
import type { Step } from '@erp/workflow';
import { callConnector } from '../../connectors/call.ts';
import { workflowLimitsOf } from '../limits.ts';
import { renderTemplate } from '../render.ts';
import { addUsage, monthUsage } from '../usage.ts';
import type { StepContext, StepOutcome } from './index.ts';
import { defineStepRunner } from './registry.ts';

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

defineStepRunner('callConnector', async (ctx): Promise<StepOutcome> => {
  const step = ctx.step as CallConnectorStep;
  const limit = workflowLimitsOf(ctx.limits).callsPerMonth;
  const used = (await ctx.job.db.read((tx) => monthUsage(tx))).calls;
  if (used + 1 > limit) return { kind: 'fail', code: 'limit_calls' };

  const input = await inputOf(ctx, step);
  const result = await callConnector(ctx.job.db, ctx.principal.actor, {
    connectionId: step.connectionId,
    operation: step.operation,
    input,
    declared: (step.outputs ?? []).map((o) => ({ name: o.name, pointer: o.pointer, type: o.type })),
    source: 'workflow',
    runId: ctx.run.id,
    stepRunId: ctx.stepRun.id,
    idempotencyKey: ctx.stepRun.id,
    features: ctx.features,
  });
  if (!result.ok) {
    if (result.transient) throw new ConnectorCallTransientError(result.code);
    return { kind: 'fail', code: 'connector_refused', detail: result.code };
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
      await addUsage(tx, { calls: 1 });
    },
  };
});
