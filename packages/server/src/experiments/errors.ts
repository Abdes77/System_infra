// The refusal of a test or of a kind of test. Callers tell them apart by `code`.
import type { Json } from '@erp/experiments';

/**
 * The codes of the engine: `invalid`, `unknown_kind`, `wrong_home`, `no_guard`, `subject_busy`,
 * `changed_since`, `wrong_state`, `no_apply`, `version_dropped`, `not_found`,
 * `too_many`, `staff_only`, `in_test`, `in_use_breaks`, `switched_off`, `limits_missing`,
 * `fact_missing`, `staff_first`, `no_winner`, `leads_differ`. A start, a stage or an apply that a limit
 * refuses has the code of that limit.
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
