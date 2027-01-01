// `intake.report.*`: what an import made of its rows (docs/design/part-40-core.md sections 4.3 and 5.5;
// autobuild/SPEC.md Q40.140). Only the person who made the project gets it: the file of skipped rows
// holds the cells of the customer's source.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { intakeRunSchema, member } from './projects.ts';

/** The most rows of one `intake.report.skipped`. */
export const INTAKE_SKIPPED_ROWS = 5_000;

const byRun = z.object({ projectId: z.string(), runId: z.string() });

export const report = {
  /**
   * The run with its `counts`: for each table `rows = created + updated + unchanged + skipped`, the
   * reasons of the skipped, `totals` with the sums of the source beside those read back from the
   * records, and `noHome` as it was at the start. What it names is decided with the rights of now.
   */
  get: procedure({ ...member, effect: 'read' })
    .input(byRun)
    .output(intakeRunSchema),
  /**
   * The rows that became no record, as a CSV file to correct and send again: the columns of the source
   * and `erp_import_problem` with the codes. A page is a whole file of one table; `nextCursor` leads to
   * the next page or table. `CONFLICT` `rows_gone` once a later run has the rows, or for a run that is
   * no load. `VALIDATION` `invalid_cursor`.
   */
  skipped: procedure({ ...member, effect: 'read' })
    .input(byRun.extend({ cursor: z.string().optional() }))
    .output(
      z.object({
        csv: z.string(),
        /** The rows of this page, without the header. */
        rows: z.number().int().max(INTAKE_SKIPPED_ROWS),
        nextCursor: z.string().nullable(),
      }),
    ),
};
