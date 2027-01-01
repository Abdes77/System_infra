// The refusal of a test or of a kind of test. Callers tell them apart by `code`.
import type { Json } from '@erp/experiments';

/**
 * The codes of the engine: `invalid`, `unknown_kind`, `wrong_home`, `no_guard`, `subject_busy`,
 * `changed_since`, `wrong_state`, `no_apply`, `version_dropped`, `not_found`,
 * `too_many`, `staff_only`, `in_test`, `in_use_breaks`, `switched_off`, `limits_missing`,
 * `fact_missing`, `staff_first`, `no_winner`, `leads_differ`; of a test that came from a proposal also
 * `proposal_declined`, `plan_not_by_staff`, `ai_off`, `no_forecast`. A start, a stage or an apply that
 * a limit refuses has the code of that limit.
 */
export class ExperimentError extends Error {
  readonly code: string;
  readonly issues?: readonly { path: string; code: string }[];
  readonly detail?: Json;

  constructor(
    code: string,
    more: {
      message?: string;
      issues?: readonly { path: string; code: string }[];
      detail?: Json;
    } = {},
  ) {
    super(more.message ?? code);
    this.name = 'ExperimentError';
    this.code = code;
    if (more.issues !== undefined) this.issues = more.issues;
    if (more.detail !== undefined) this.detail = more.detail;
  }
}

/** What a move is refused with when the test moved since it was read: the next tick looks again. */
const MOVED_ON: readonly string[] = ['changed_since', 'wrong_state', 'not_found'];

/** Whether a move of a tick lost to somebody else, who moved the test first. */
export const hasMovedOn = (error: unknown): boolean =>
  error instanceof ExperimentError && MOVED_ON.includes(error.code);

/** An apply is refused so when the figures or the mode changed since the watch read them. */
const DECIDED_ANEW: readonly string[] = ['no_winner', 'leads_differ', 'staff_first'];

/** Whether an apply of the watch was refused by figures or a mode that changed since: the next look decides anew. */
export const isDecidedAnew = (error: unknown): boolean =>
  error instanceof ExperimentError && DECIDED_ANEW.includes(error.code);
