// The settings of the list block. Each property carries the label of the generated settings form:
// `title` is the English text, `x-label` the catalog key the form shows in the user's language,
// and `x-widget` tells the form which editor to use where the schema type alone does not.
import { type Expr, parseExpr } from '@erp/records/expr';
import { z } from 'zod';

/** `title` and `x-label` of one setting: the catalog key is `records:list.settings.<key>`. */
const label = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  title,
  'x-label': `records:list.settings.${key}`,
  ...extra,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A custom field id or a system field name (records.md §2.5). */
const fieldRef = z.string().min(1).max(64);

/** An expression of `@erp/records/expr`, checked by `parseExpr`. */
const expr = z.custom<Expr>((value) => {
  try {
    parseExpr(value);
    return true;
  } catch {
    return false;
  }
}, 'not an expression');

export const LIST_TOTALS = ['count', 'sum', 'avg'] as const;

export const listColumn = z.object({
  field: fieldRef.meta(label('field', 'Field', { 'x-widget': 'field' })),
  total: z.enum(LIST_TOTALS).optional().meta(label('total', 'Total')),
});

export const listSort = z.object({
  field: fieldRef.meta(label('field', 'Field', { 'x-widget': 'field' })),
  dir: z.enum(['asc', 'desc']).meta(label('dir', 'Direction')),
});

/** `x-from-view` names the member of a view that takes the place of the setting. */
export const listSettings = z
  .object({
    typeId: z
      .string()
      .regex(UUID)
      .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
    columns: z
      .array(listColumn)
      .max(30)
      .refine((cols) => new Set(cols.map((c) => c.field)).size === cols.length, {
        message: 'a field is shown in two columns',
      })
      .default([])
      .meta(label('columns', 'Columns', { 'x-from-view': 'columns' })),
    filter: expr.optional().meta(label('filter', 'Filter', { 'x-widget': 'expression' })),
    sort: z
      .array(listSort)
      .max(3)
      .default([])
      .meta(label('sort', 'Sort', { 'x-from-view': 'sort' })),
    pageSize: z.number().int().min(1).max(200).default(25).meta(label('pageSize', 'Rows per page')),
    userFilter: z.boolean().default(true).meta(label('userFilter', 'Users may filter')),
    createLabel: z
      .record(z.string().min(1).max(35), z.string().max(200))
      .optional()
      .meta(label('createLabel', 'Text of the create button')),
    convertMoney: z
      .boolean()
      .optional()
      .meta(label('convertMoney', 'Convert amounts to the base currency')),
    viewId: z
      .string()
      .regex(UUID)
      .optional()
      .meta(label('viewId', 'Saved view', { 'x-widget': 'view' })),
  })
  .superRefine((s, ctx) => {
    if (s.viewId === undefined && s.columns.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['columns'],
        message: 'a list needs a column or a saved view',
      });
    }
  });

export type ListColumn = z.infer<typeof listColumn>;
export type ListSettings = z.infer<typeof listSettings>;
