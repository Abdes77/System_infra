// `intake.tables.*`: looking at what a collect found (docs/design/part-40-core.md section 4.3;
// autobuild/SPEC.md Q40.105). The answer holds values of the customer's source; only the person who
// made the project gets it.
import type { ColumnProfile } from '@erp/intake';
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { member } from './projects.ts';

/** The most rows of `intake.tables.get`. */
export const INTAKE_TABLE_ROWS_MAX = 20;

/** What a column holds. Its members are those of `@erp/intake`, which makes it; here its outer form. */
const columnProfileSchema = z.looseObject({
  index: z.number(),
  name: z.string(),
  filled: z.number(),
  distinct: z.number(),
  kind: z.string(),
  confidence: z.number(),
  examples: z.array(z.string()),
}) as unknown as z.ZodType<ColumnProfile>;

export const tables = {
  /**
   * A table found in the sources, by the `key` that `intake.projects.get` gives it: its columns, what
   * each of them holds (a guess from the first 1,000 rows, with at most 5 examples), and its first
   * `rows` rows (0 when it is left out), each with a cell for every column; a cell is cut after 500
   * characters. `NOT_FOUND` for an unknown table. `CONFLICT`: `object_staging` while it is read,
   * `object_stale` when its file was removed or could not be read to its end.
   */
  get: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        projectId: z.string(),
        object: z.string(),
        rows: z.number().int().min(0).max(INTAKE_TABLE_ROWS_MAX).optional(),
      }),
    )
    .output(
      z.object({
        columns: z.array(z.string()),
        profiles: z.array(columnProfileSchema),
        rows: z.array(z.array(z.string().nullable())),
      }),
    ),
};
