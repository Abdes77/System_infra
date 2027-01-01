// The runtime half of the step types (docs/design/part-08.md 2.30, 4.5): what a runner gets
// (`StepContext`), what it answers (`StepOutcome`) and the registry of runners, one per step type.
// A runner does the step's work with no transaction open; the step job (`jobs/workflows-step.ts`)
// records its outcome with `advanceRun` in one `ctx.commit`. Runner files come as
// `steps/<type>.ts`, each calling `defineStepRunner` once, and are listed below with one import
// line each (the fixed list); a test registers a runner of its own through `../testing.ts` only.
import type { BillingState, JsonObject, TenantWriteTx } from '@erp/db';
import type { FValue } from '@erp/formula';
import type { JobContext } from '@erp/jobs';
import type { ExpectType, Step, WorkflowBody } from '@erp/workflow';
import type { RunErrorCode } from '../codes.ts';
import type { RunPrincipal } from '../principal.ts';
import type { EarlierTry, RunRow, StepRunRow } from '../runs.ts';

// The registry itself is `./registry.ts`, so a runner file defines its runner there without an
// import cycle through this file (which imports the runner files).
export { defineStepRunner, runnerOf, testRunners } from './registry.ts';

// The runners of the step types, one import line each (T08ES04, T08ES06 to T08ES08 add theirs).
import './ai.ts';
import './approval.ts';
import './callConnector.ts';
import './condition.ts';
import './createRecord.ts';
import './email.ts';
import './notify.ts';
import './updateRecord.ts';
import './wait.ts';

/** The purposes a workflow formula has: a condition (boolean) or a value. */
export type StepFormulaPurpose = 'condition' | 'value';

/** What a runner gets for one step run. */
export interface StepContext {
  /**
   * The job. Its `signal` ends with the job's time, and on the last attempt with the shorter time the
   * step job waits for the runner: a runner looks at it right before each effect
   * (`signal.throwIfAborted()`), so that a step recorded as failed does nothing more.
   */
  job: JobContext;
  run: RunRow;
  stepRun: StepRunRow;
  step: Step;
  /** The body the run started from (its definition by hash), never the published one. */
  body: WorkflowBody;
  /** The failed step runs a person's retry goes on from, oldest first (./tries.ts). */
  earlier: readonly EarlierTry[];
  principal: RunPrincipal;
  /**
   * The value of a formula of this step, planned against the current schema at the step's place
   * with the principal's hidden fields, evaluated against the principal's store, the run's `vars`
   * and `input`. Throws `RunFailure('definition_stale')` for a formula that no longer plans,
   * `RunFailure('not_found')` for a trigger record or saved record the principal cannot read and
   * `RunFailure('invalid_formula')` for an evaluation error.
   */
  evaluate(
    formula: string,
    purpose: StepFormulaPurpose,
    expect?: ExpectType,
  ): Promise<FValue | null>;
  /** The tenant's feature keys now. */
  features: readonly string[];
  /** The tenant's limits map now (`workflowLimitsOf` reads the workflow keys from it). */
  limits: Readonly<Record<string, number>>;
  /** The tenant's billing state now (`refuseAiCall`: AI use beyond the allowance may be billed). */
  billing: Pick<BillingState, 'state'>;
}

/**
 * Work that must share the step's commit (a notification of `notify`, an approval's rows): called
 * inside it, after the step run is recorded; what it returns is merged into the step's `output`.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: work that adds nothing to the output returns nothing
export type InCommit = (tx: TenantWriteTx) => Promise<JsonObject | void>;

/** What a runner answers. Throw for a transient error: the job is retried (2.42). */
export type StepOutcome =
  | {
      kind: 'done';
      branch?: 'then' | 'else' | 'approved' | 'rejected';
      output?: JsonObject;
      vars?: JsonObject;
      inCommit?: InCommit;
    }
  | { kind: 'wait'; until: Date }
  /** An approval waits for a decision. */
  | { kind: 'hold'; inCommit?: InCommit }
  /** `inCommit` records what the step did before it failed (its output is not kept). */
  | { kind: 'fail'; code: RunErrorCode; detail?: string; inCommit?: InCommit };

export type StepRunner = (ctx: StepContext) => Promise<StepOutcome>;

/**
 * The step types that change or spend something when they run: they wait while the tenant cannot
 * write (billing `restricted` or `shut`).
 */
export const WRITING_STEP_TYPES: ReadonlySet<string> = new Set([
  'createRecord',
  'updateRecord',
  'email',
  'notify',
  'approval',
  'callConnector',
  // Spends: a model call, as the knowledge extraction stops spending while the tenant cannot write.
  'ai',
]);
