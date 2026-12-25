// The settings of the block `datasource.table`: which data source, the values of its parameters,
// which columns, and how many rows a page of the table has.
import { z } from 'zod';

/**
 * The id of a data source, or an empty text: the builder stores a new block before its source is
 * picked, and the block then says that it is not set up.
 */
const SOURCE_ID = /^$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `title` and `x-label` of one setting: the catalog key is `datasources:table.settings.<key>`. */
const label = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  title,
  'x-label': `datasources:table.settings.${key}`,
  ...extra,
});

/** A value or a variable of the page: outside rows have no record whose `field` could be read. */
export const paramOperand = z.union([
  z.strictObject({
    value: z
      .union([z.string(), z.number(), z.boolean(), z.null()])
      .meta(label('paramValue', 'Value')),
  }),
  z.strictObject({ var: z.string().min(1).max(100).meta(label('paramVar', 'Page variable')) }),
]);
export type ParamOperand = z.infer<typeof paramOperand>;

export const PAGE_SIZES = [10, 25, 50] as const;

export const datasourceTableSettings = z.object({
  dataSourceId: z
    .string()
    .regex(SOURCE_ID)
    .meta(label('dataSourceId', 'Data source', { 'x-widget': 'dataSource' })),
  params: z
    .record(z.string().min(1).max(64), paramOperand)
    .default({})
    .meta(label('params', 'Parameters', { 'x-widget': 'dataSource' })),
  columns: z
    .array(z.string().min(1).max(64))
    .max(50)
    .refine((keys) => new Set(keys).size === keys.length, 'a column is shown twice')
    .optional()
    .meta(label('columns', 'Columns', { 'x-widget': 'dataSource' })),
  pageSize: z.literal(PAGE_SIZES).default(25).meta(label('pageSize', 'Rows per page')),
  title: z
    .record(z.string().min(1).max(35), z.string().max(200))
    .optional()
    .meta(label('title', 'Title')),
});

export type DatasourceTableSettings = z.infer<typeof datasourceTableSettings>;
