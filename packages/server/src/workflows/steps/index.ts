// The runtime half of the step types (docs/design/part-08.md 2.30, 4.5): what a runner gets
// (`StepContext`), what it answers (`StepOutcome`) and the registry of runners, one per step type.
// A runner does the step's work with no transaction open; the step job (`jobs/workflows-step.ts`)
// records its outcome with `advanceRun` in one `ctx.commit`. Runner files come as
// `steps/<type>.ts`, each calling `defineStepRunner` once, and are listed below with one import
// line each (the fixed list); a test registers a runner of its own through `../testing.ts` only.
import type { JsonObject, TenantWriteTx } from '@erp/db';
import type { FValue } from '@erp/formula';
import type { JobContext } from '@erp/jobs';
import type { ExpectType, Step, WorkflowBody } from '@erp/workflow';
import type { RunErrorCode } from '../codes.ts';
import type { RunPrincipal } from '../principal.ts';
import type { RunRow, StepRunRow } from '../runs.ts';

// The runners of the step types, one import line each (T08ES04, T08ES06 to T08ES08 add theirs).

/** The purposes a workflow formula has: a condition (boolean) or a value. */
export type StepFormulaPurpose = 'condition' | 'value';

/** What a runner gets for one step run. */
export interface StepContext {
  job: JobContext;
  run: RunRow;
  stepRun: StepRunRow;
  step: Step;
  /** The body the run started from (its definition by hash), never the published one. */
  body: WorkflowBody;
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
  | { kind: 'fail'; code: RunErrorCode; detail?: string };

export type StepRunner = (ctx: StepContext) => Promise<StepOutcome>;

const runners = new Map<string, StepRunner>();

/**
 * The runners a test put in place of the defined ones, by type. Written only by `../testing.ts`
 * (never imported by product code); empty outside tests.
 */
export const testRunners = new Map<string, StepRunner>();

/** Defines the runner of step type `type`; a second definition of a type throws. */
export function defineStepRunner(type: string, run: StepRunner): void {
  if (typeof type !== 'string' || type === '') {
    throw new TypeError('defineStepRunner: the type is a non-empty string');
  }
  if (typeof run !== 'function') throw new TypeError('defineStepRunner: the runner is a function');
  if (runners.has(type)) throw new Error(`defineStepRunner: the type ${type} has a runner already`);
  runners.set(type, run);
}

/** The runner of step type `type`, or undefined when none is defined. */
export function runnerOf(type: string): StepRunner | undefined {
  return testRunners.get(type) ?? runners.get(type);
}

/** The step types that change something when they run: they wait while the tenant cannot write. */
export const WRITING_STEP_TYPES: ReadonlySet<string> = new Set([
  'createRecord',
  'updateRecord',
  'email',
  'notify',
  'approval',
  'callConnector',
]);
