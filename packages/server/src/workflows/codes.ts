// The codes a workflow run and a step run fail with (docs/design/part-08.md 2.36, 2.41, 2.42, 4.5):
// the run's `error_code` and the step run's. Every code has its text in the catalog namespace
// `workflows` (`errors.<code>`, packages/i18n/locales/en.json), shown in the run history. A step
// type's runner (`steps/<type>.ts`) fails only with a code of this list, so a later step that needs
// a new code adds it here and its text to the catalog.

export const RUN_ERROR_CODES = [
  /** The person a `trigger` run acts as is no longer a member of the tenant. */
  'principal_gone',
  /** The service role a `role` run acts as is no longer in the published configuration. */
  'role_gone',
  /** A formula of the run's definition no longer plans: a field or type is gone since it started. */
  'definition_stale',
  /** `workflows.core` or the feature key of the step's type is switched off. */
  'feature_off',
  /** The run did 200 steps. */
  'step_limit',
  /** The step failed with a transient error on each of its five attempts. */
  'retries_exhausted',
  /**
   * The run waited more than 24 hours because the account was not active, and came to a step that
   * sends (an email, a notification, a connector call), the one it was paused at or a later one:
   * it is not sent late by itself; a person retries the run or leaves it.
   */
  'account_waited',
  /** The principal may not do what the step asks. */
  'forbidden',
  /** A record the step needs does not exist or the principal cannot read it. */
  'not_found',
  /** A formula of the step raised an error while it was evaluated (a division by zero, …). */
  'invalid_formula',
  /** The record store refused a value the step computed (a required field empty, a bad option, …). */
  'invalid_value',
  /** No runner is defined for the step's type in this process. */
  'step_unknown',
  /** The step's output or the run's saved values grew over their size limit. */
  'too_large',
  /**
   * A notify or approval step reaches more than 200 people, or an email step more than 20
   * addresses.
   */
  'too_many_recipients',
  /** An address of an email step is not a valid email address. */
  'invalid_address',
  /** The tenant's workflows sent `workflows.emailsPerDay` emails today (UTC). */
  'limit_emails',
  /** An approval step finds nobody to ask: no approver it names is a member of the tenant. */
  'no_approvers',
  /** The tenant's workflows made `workflows.callsPerMonth` connector calls this month (UTC). */
  'limit_calls',
  /** The workspace holds as many records as its plan allows (`records.count`), for `createRecord`. */
  'limit_records',
  /**
   * The outside system or the call function refused a connector call for good (a 4xx answer, a
   * missing or switched-off connection, a refused input or host); the call's code is the detail.
   */
  'connector_refused',
  /**
   * The outside system refused the repeat of a call that it may have taken before (a retry sends the
   * key of the first call, `callKey` of ./steps/tries.ts): trying again sends the same key.
   */
  'repeat_refused',
  /** The model declined to answer an AI step's instruction. */
  'ai_declined',
  /** An AI step's answer broke its output rules (not an option, not a number, empty or cut off). */
  'ai_invalid_output',
  /** No model serves an AI step on the tenant's route (no AI set up, or none in the EU). */
  'ai_unavailable_route',
  /** The tenant used up its AI requests of the UTC day (`limits.aiRequests`, shared with chat). */
  'ai_daily_limit',
  /** The tenant used up its AI tokens of the UTC month (the quota `ai.tokens_month`). */
  'ai_monthly_limit',
  /** The model provider refused an AI step's request for what it is (a 4xx it would repeat). */
  'ai_request_refused',
] as const;

export type RunErrorCode = (typeof RUN_ERROR_CODES)[number];

const KNOWN: ReadonlySet<string> = new Set(RUN_ERROR_CODES);

/** True for a code of `RUN_ERROR_CODES`. */
export function isRunErrorCode(code: unknown): code is RunErrorCode {
  return typeof code === 'string' && KNOWN.has(code);
}

/** The six statuses of a run. */
export const RUN_STATUSES = [
  'running',
  'waiting',
  'paused',
  'done',
  'failed',
  'cancelled',
] as const;
/** The seven statuses of a step run. */
export const STEP_RUN_STATUSES = [
  'queued',
  'running',
  'waiting',
  'done',
  'failed',
  'skipped',
  'cancelled',
] as const;
