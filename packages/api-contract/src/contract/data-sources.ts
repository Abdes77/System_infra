// `dataSources`: rows of an outside system through a data source of the configuration
// (docs/design/part-09.md 2.40, 2.41 and 4.6). Any signed-in member who is given the data source
// (`config.resolved`, `dataSources`) may ask for its rows; there is no grant. The answer holds the
// rows and columns alone, never the connection, the operation or the input.
import { DATA_SOURCE_PARAMS_MAX } from '@erp/config';
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { resolvedDataSourceSchema } from '../schemas/config.ts';

/** The most characters a text among the params may have. */
export const DATA_SOURCE_PARAM_TEXT_MAX = 500;

/** The values of the params by name; an absent one and `null` are the same. */
export const dataSourceParamsSchema = z
  .record(
    z.string(),
    z.union([z.string().max(DATA_SOURCE_PARAM_TEXT_MAX), z.number(), z.boolean(), z.null()]),
  )
  .refine((params) => Object.keys(params).length <= DATA_SOURCE_PARAMS_MAX);

export const dataSourceRowsSchema = z.object({
  columns: resolvedDataSourceSchema.shape.columns,
  /** One list of cells per row, in the order of `columns`; at most 500 rows. */
  rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))),
  /** Whether the outside system answered more rows than these. */
  truncated: z.boolean(),
  /** When the outside system answered them. */
  fetchedAt: z.string(),
  /** Whether they come from memory (at most the data source's `cacheSeconds` old). */
  cached: z.boolean(),
});

export const dataSources = {
  /**
   * The rows of a data source. `NOT_FOUND`, always the same, for one that does not exist or that
   * the member is not given, and for a connector that is switched off. `VALIDATION` codes: at
   * `params.<name>` `invalid_param` (unknown, or not of its type) and `param_missing`; at
   * `dataSource` why there are no rows (`connection_missing`, `connection_disabled`,
   * `upstream_status`, `upstream_invalid`, `too_large`, `timeout`, ...). In a builder preview the
   * draft's rows need `config.edit.workflows` and `config.publish`.
   */
  rows: procedure({
    feature: 'datasources.core',
    scope: 'tenant',
    effect: 'read',
    quota: 'datasources.calls_month',
  })
    .input(z.strictObject({ dataSourceId: z.string(), params: dataSourceParamsSchema.default({}) }))
    .output(dataSourceRowsSchema),
};
