// `records`: the record store of records.md §6 over the API; each procedure is one store method.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import {
  exprSchema,
  fieldValueSchema,
  historyPageSchema,
  listQuerySchema,
  listResultSchema,
  recordRowSchema,
  sortSchema,
  totalsQuerySchema,
  totalsResultSchema,
  valuesPatchSchema,
} from '../schemas/records.ts';

const tenant = { feature: 'core', scope: 'tenant' } as const;
const csv = { feature: 'records.csv', scope: 'tenant' } as const;
const search = { feature: 'records.search', scope: 'tenant' } as const;
const history = { feature: 'records.history', scope: 'tenant' } as const;
const customize = { feature: 'builder', scope: 'tenant', grant: 'customize' } as const;

/** One row error of an import: `row` counts the header as row 1, `field` is a short key. */
const importErrorSchema = z.object({
  row: z.number().int(),
  field: z.string().nullable(),
  message: z.string(),
});
export const importStatusSchema = z.enum(['queued', 'running', 'done', 'failed', 'cancelled']);

export const records = {
  list: procedure({ ...tenant, effect: 'read', publicApi: true })
    .input(listQuerySchema)
    .output(listResultSchema),
  /** `null` when no readable record of the type has the id. */
  get: procedure({ ...tenant, effect: 'read', publicApi: true })
    .input(z.object({ typeId: z.string(), id: z.string() }))
    .output(recordRowSchema.nullable()),
  /**
   * `fresh: true` computes the total now, never from the totals memory (design part-06 2.6, 4.1);
   * it is no part of the query (`TotalsQuery` of `@erp/records`).
   */
  totals: procedure({ ...tenant, effect: 'read', publicApi: true })
    .input(totalsQuerySchema.extend({ fresh: z.boolean().optional() }))
    .output(totalsResultSchema),
  /** Record id to label, for the ids of existing records. */
  labels: procedure({ ...tenant, effect: 'read', publicApi: true })
    .input(z.object({ typeId: z.string(), ids: z.array(z.string()) }))
    .output(z.record(z.string(), z.string())),
  /**
   * For the records among `ids` (1 to 200) that the user may read: the values of the type's
   * fields computed on read, and of its stored (`job`) fields being recalculated (their stored
   * value with `stale: true`), all of them or those among `fieldIds` (at most 100), computed under
   * the user's permissions (docs/design/part-07.md 2.21, 4.7). An id the user may not read is
   * absent; a field hidden from the user is never answered. `partial`: something the user may not
   * see was left out of the inputs; `error`: the formula's evaluation error (the value is empty).
   */
  computed: procedure({ ...tenant, effect: 'read' })
    .input(
      z.object({
        typeId: z.string(),
        ids: z.array(z.string()).min(1).max(200),
        fieldIds: z.array(z.string()).max(100).optional(),
      }),
    )
    .output(
      z.record(
        z.string(),
        z.record(
          z.string(),
          z.object({
            value: fieldValueSchema.nullable(),
            partial: z.boolean(),
            error: z.string().optional(),
            stale: z.boolean().optional(),
          }),
        ),
      ),
    ),
  /**
   * `commandId` (on `create`, `update`, `remove`): a UUID the client makes per user action; the
   * same one sent again writes nothing and answers as the first call would now (records.md §6.14).
   */
  create: procedure({ ...tenant, effect: 'change', quota: 'records.count', publicApi: true })
    .input(
      z.object({
        typeId: z.string(),
        id: z.string().optional(),
        values: valuesPatchSchema,
        commandId: z.string().uuid().optional(),
      }),
    )
    .output(recordRowSchema),
  update: procedure({ ...tenant, effect: 'change', publicApi: true })
    .input(
      z.object({
        typeId: z.string(),
        id: z.string(),
        expectedVersion: z.number().int(),
        values: valuesPatchSchema,
        commandId: z.string().uuid().optional(),
      }),
    )
    .output(recordRowSchema),
  /** Soft delete. */
  remove: procedure({ ...tenant, effect: 'change', publicApi: true })
    .input(
      z.object({
        typeId: z.string(),
        id: z.string(),
        expectedVersion: z.number().int(),
        commandId: z.string().uuid().optional(),
      }),
    )
    .output(z.object({ id: z.string() })),
  /**
   * The records the user sees as CSV text: columns are the visible fields by short key, money as
   * `<key>` (minor units) and `<key>_currency`; a value that starts like a formula is quoted.
   * Read on the reporting copy when one is usable; `asOf` says up to when the data reaches.
   */
  exportCsv: procedure({ ...csv, effect: 'read' })
    .input(
      z.object({
        typeId: z.string(),
        filter: exprSchema.optional(),
        sort: z.array(sortSchema).optional(),
      }),
    )
    .output(
      z.object({
        csv: z.string(),
        rows: z.number().int(),
        truncated: z.boolean(),
        /** Up to when the data reaches (ISO instant): the earliest of its reads (design part 32). */
        asOf: z.string().optional(),
      }),
    ),
  /**
   * Creates or updates records from CSV text (at most 5,000 rows and 5 MB), each row through the
   * record store. `dryRun` validates without writing. `errors` holds the first 100 row errors:
   * `row` counts the header as row 1, `field` is a short key and `message` a reason code.
   * `notices` (absent when empty) names by short key each column the import did not take:
   * `computed`, the column of a computed field, whose value the store gives.
   */
  importCsv: procedure({ ...csv, effect: 'change' })
    .input(
      z.object({
        typeId: z.string(),
        mode: z.enum(['create', 'upsert']),
        dryRun: z.boolean(),
        csv: z.string(),
      }),
    )
    .output(
      z.object({
        dryRun: z.boolean(),
        rows: z.number().int(),
        created: z.number().int(),
        updated: z.number().int(),
        failed: z.number().int(),
        errors: z.array(importErrorSchema),
        notices: z.array(z.object({ field: z.string(), code: z.enum(['computed']) })).optional(),
      }),
    ),
  /**
   * Stores a CSV file for the job `records.import` (design part 6, 2.11) and answers at once.
   * The same refusals as `importCsv` (a role that may not write the type, `too_large`, a header
   * with a duplicate or unknown column: `VALIDATION` with path `csv.header.<column>`), and
   * `too_many_rows` above the tenant's `import.rows` (default 5,000). The quota `records.count`
   * is checked with the rows that would create a record.
   */
  importStart: procedure({ ...csv, effect: 'change', quota: 'records.count' })
    .input(z.object({ typeId: z.string(), mode: z.enum(['create', 'upsert']), csv: z.string() }))
    .output(z.object({ importId: z.string(), rows: z.number().int() })),
  /**
   * The progress of the caller's own import: `done` rows of `rows`, the counts, the first 100
   * row errors in the form of `importCsv`. Another user's import, or an unknown id, is `NOT_FOUND`.
   */
  importStatus: procedure({ ...csv, effect: 'read' })
    .input(z.object({ importId: z.string() }))
    .output(
      z.object({
        status: importStatusSchema,
        rows: z.number().int(),
        done: z.number().int(),
        created: z.number().int(),
        updated: z.number().int(),
        failed: z.number().int(),
        errors: z.array(importErrorSchema),
        finishedAt: z.string().nullable(),
      }),
    ),
  /**
   * Cancels the caller's own import that is not finished; its stored rows are deleted. A finished
   * import keeps its status. Another user's import, or an unknown id, is `NOT_FOUND`.
   */
  importCancel: procedure({ ...csv, effect: 'change' })
    .input(z.object({ importId: z.string() }))
    .output(z.object({ status: importStatusSchema })),
  /**
   * The records of every readable type (or of `typeIds`) whose indexed text fields (text, long
   * text, email, phone, URL) hold every word of `query`, each word as a prefix, best match first.
   * The rows come from the record store: only records the user may read, without hidden fields,
   * and a record that matches only through a hidden field is left out. At most 50 rows; `limit`
   * defaults to 50.
   */
  search: procedure({ ...search, effect: 'read', publicApi: true })
    .input(
      z.object({
        query: z.string().max(200),
        typeIds: z.array(z.string()).max(50).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
    )
    .output(z.object({ rows: z.array(recordRowSchema) })),
  /**
   * The versions of a record the user may read, newest first, each with only the fields the user
   * may see now; an update that changed only other fields is left out. `limit` 1 to 100 (default
   * 25); `nextCursor` is absent exactly when no further entry follows. A record the user may not
   * read, a deleted one included, is `NOT_FOUND`.
   */
  history: procedure({ ...history, effect: 'read' })
    .input(
      z.object({
        typeId: z.string(),
        id: z.string(),
        cursor: z.string().optional(),
        limit: z.number().int().optional(),
      }),
    )
    .output(historyPageSchema),
  /**
   * For the fields of the type that the published configuration marks `unique`: whether the
   * mark is enforced (design D10). `none`: no check has started; `building`: the job writes the
   * keys of the existing records and every save is checked; `active`: enforced; `failed`:
   * duplicates were found, nothing is enforced. `duplicates` counts them; `sample` holds only
   * ids of records the caller may read, never a value. An unknown type is `NOT_FOUND`.
   */
  uniqueStatus: procedure({ ...customize, effect: 'read' })
    .input(z.object({ typeId: z.string() }))
    .output(
      z.object({
        fields: z.array(
          z.object({
            fieldId: z.string(),
            state: z.enum(['none', 'building', 'active', 'failed']),
            duplicates: z.number().int(),
            sample: z.array(z.string()),
          }),
        ),
      }),
    ),
  /**
   * Asks for the check of a unique field again: the state becomes `building` (cursor, count and
   * sample cleared) and the job `records.unique.build` is queued. Deletes nothing itself. A field
   * the published configuration does not mark `unique` is `VALIDATION` at path `fieldId`.
   */
  uniqueRecheck: procedure({ ...customize, effect: 'change' })
    .input(z.object({ fieldId: z.string() }))
    .output(z.object({ state: z.literal('building') })),
};
