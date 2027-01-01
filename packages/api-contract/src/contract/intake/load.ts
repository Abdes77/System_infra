// `intake.load.*`: writing what a preview showed (docs/design/part-40-core.md sections 4.3 and 5.4;
// autobuild/SPEC.md Q40.135, Q40.145). The writing is a job; how far it is answers `intake.runs.get`,
// and what became of the rows `intake.report.get`.
import { z } from 'zod';
import { conflictDataSchema, ERRORS } from '../../errors.ts';
import { procedure } from '../../meta.ts';
import { member } from './projects.ts';

/** What stays behind and which tables change records: tables and columns by their keys. */
const settledShape = {
  updates: z.array(z.string()),
  unusedColumns: z.array(z.object({ object: z.string(), column: z.string() })),
  unusedTables: z.array(z.string()),
};
/**
 * What the person agrees to: the tables whose rows may change records, whether what the workspace does
 * not have yet is left out, and each column and table the plan leaves behind.
 */
export const intakeLoadConfirmSchema = z.object({ ...settledShape, leaveOut: z.boolean() });

/**
 * The `CONFLICT` of `load.start` alone. `missing` comes with `confirm_updates` and `confirm_columns`
 * only: what `confirm` does not name yet, in its own form. The names are those of the customer's source.
 */
export const intakeLoadConflictSchema = conflictDataSchema.extend({
  missing: z.object(settledShape).optional(),
});

export const load = {
  /**
   * Starts the import of what the preview showed; a preview is used once. The refusals in their order:
   * `FORBIDDEN` in a support session and from a preview of the configuration; `NOT_FOUND`; `CONFLICT`
   * `project_closed`, `project_removing`, `run_active`, `preview_outdated`, `imports_off` while the
   * workspace has no import of records; `VALIDATION` with every error of the plan against the rights
   * of now; `CONFLICT` `configuration_needed` without `leaveOut` where something new would be needed,
   * `confirm_updates`, `confirm_columns`; `QUOTA_EXCEEDED` for the new records.
   */
  start: procedure({ ...member, effect: 'change' })
    .errors({ CONFLICT: { ...ERRORS.CONFLICT, data: intakeLoadConflictSchema } })
    .input(
      z.object({
        projectId: z.string(),
        previewRunId: z.string(),
        confirm: intakeLoadConfirmSchema,
      }),
    )
    .output(z.object({ runId: z.string() })),
};
