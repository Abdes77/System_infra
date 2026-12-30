// `intake.preview.*`: what an import would do, before it does anything (docs/design/part-40-core.md
// sections 4.3 and 5.3; autobuild/SPEC.md Q40.133 and Q40.145). The judging is a job; how far it is
// answers `intake.runs.get`. The examples hold cells of the customer's source: only the person who made
// the project gets them.
import type { IntakeValue } from '@erp/intake';
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { intakePlanOutputSchema } from './plan.ts';
import { intakeCountsSchema, member } from './projects.ts';

/** The most examples of one `intake.preview.get`. */
export const INTAKE_PREVIEW_EXAMPLES = 20;

const count = z.number().int();
const outcomeSchema = z.enum(['create', 'update', 'unchanged', 'skip']);

export const intakePreviewExampleSchema = z.object({
  /** The key of the table. */
  object: z.string(),
  /** The number of the row in its table, from 1. */
  rowNo: count,
  outcome: outcomeSchema,
  /** The code of a skip. `record_gone` says as little as that: deleted, or not the person's to read. */
  reason: z.string().nullable(),
  /** `field` is the key of a field, or empty for the row as a whole. */
  issues: z.array(z.object({ field: z.string(), column: z.string().optional(), code: z.string() })),
  /**
   * By the key of a field what the row gives it, without what is not written. A reference is the key the
   * source has, never the id of a record. Long texts are cut after 500 characters, lists after 50.
   */
  values: z.record(z.string(), z.unknown() as unknown as z.ZodType<IntakeValue>),
  /** The keys of the fields an update would empty. */
  clears: z.array(z.string()),
});

export const intakePreviewOutputSchema = z.object({
  runId: z.string(),
  /** The version of the plan the run judged by. */
  planVersion: count,
  /** The plan, an option or the files changed since, or a load used it: start a new one. */
  outdated: z.boolean(),
  counts: intakeCountsSchema.pick({ objects: true }),
  /** `written` is null: nothing is written yet. */
  totals: intakeCountsSchema.shape.totals,
  /** Of the workspace's records. `limit` null: there is none. */
  quota: z.object({ create: count, used: z.number(), limit: z.number().nullable() }),
  /** Always: rights to single records and unique values are only known when a row is written. */
  mayStillRefuse: z.literal(true),
  /** How long the import takes, roughly; null when the preview is outdated. */
  estimatedSeconds: count.nullable(),
  /** What the plan of now names that does not exist yet. */
  needs: intakePlanOutputSchema.shape.needs,
  noHome: intakeCountsSchema.shape.noHome,
  /** Fields whose amounts the plan of now stores in a fixed currency that is not the workspace's. */
  foreignCurrencies: z.array(
    z.object({ object: z.string(), fieldKey: z.string(), currency: z.string() }),
  ),
  /** Columns with filled cells the plan of now leaves behind and nobody settled. */
  unusedColumns: z.array(z.object({ object: z.string(), column: z.string(), filled: count })),
  /** Tables with rows the plan of now leaves behind and nobody settled. */
  unusedTables: z.array(z.object({ object: z.string(), rows: count })),
  /** Judged with the rights of now, so one may say something else than the counts; none when outdated. */
  examples: z.array(intakePreviewExampleSchema).max(INTAKE_PREVIEW_EXAMPLES),
  nextCursor: z.string().nullable(),
});

const byProject = z.object({ projectId: z.string() });

export const preview = {
  /**
   * Starts a run that says of every staged row what an import would do. `CONFLICT`: `project_closed`,
   * `project_removing`, `run_active` while a run of the project is queued, running or paused, `version`
   * when the plan is not `planVersion` any more, `no_plan`, `nothing_staged` when no table can be
   * imported. `VALIDATION`: every issue of level `error` of the plan, held against the tables and the
   * rights of now.
   */
  start: procedure({ ...member, effect: 'change' })
    .input(byProject.extend({ planVersion: count.min(0) }))
    .output(z.object({ runId: z.string() })),
  /**
   * The newest preview that ended `done`, with examples by table and row. `object`, `outcome` and
   * `reason` choose among the examples, by what the run said of a row. No field the person cannot see
   * now is named anywhere. `CONFLICT` `no_preview` before the first. `VALIDATION` `invalid_cursor`.
   */
  get: procedure({ ...member, effect: 'read' })
    .input(
      byProject.extend({
        object: z.string().optional(),
        outcome: outcomeSchema.optional(),
        reason: z.string().optional(),
        cursor: z.string().optional(),
      }),
    )
    .output(intakePreviewOutputSchema),
};
