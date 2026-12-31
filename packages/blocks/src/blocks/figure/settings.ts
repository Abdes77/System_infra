// The settings of the figure block: one number computed on the server by the totals call.
import { type Expr, parseExpr } from '@erp/records/expr';
import { z } from 'zod';

/** `title` and `x-label` of one setting: the catalog key is `records:<block>.settings.<key>`. */
export const label = (block: string, key: string, title: string, extra = {}) => ({
  title,
  'x-label': `records:${block}.settings.${key}`,
  ...extra,
});

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An expression of `@erp/records/expr`, checked by `parseExpr`. */
export const expr = z.custom<Expr>((value) => {
  try {
    parseExpr(value);
    return true;
  } catch {
    return false;
  }
}, 'not an expression');

export const MEASURE_FNS = ['count', 'sum', 'avg'] as const;

/** What is computed: a row count, or the sum or average of a number or money field. */
export const measureSettings = (block: string) =>
  z
    .object({
      fn: z.enum(MEASURE_FNS).meta(label(block, 'measureFn', 'Measure')),
      field: z
        .string()
        .min(1)
        .max(64)
        .optional()
        .meta(label(block, 'measureField', 'Field', { 'x-widget': 'field' })),
    })
    .refine((m) => m.fn === 'count' || m.field !== undefined, {
      message: 'sum and avg need a field',
      path: ['field'],
    })
    .default({ fn: 'count' })
    .meta(label(block, 'measure', 'Measure', { 'x-from-view': 'measures' }));

export const FIGURE_FORMATS = ['standard', 'compact'] as const;

/** A language map: language code to text. */
export const textMap = z.record(z.string(), z.string().max(200));

export const figureSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('figure', 'typeId', 'Record type', { 'x-widget': 'recordType' })),
  filter: expr.optional().meta(label('figure', 'filter', 'Filter', { 'x-widget': 'expression' })),
  measure: measureSettings('figure'),
  label: textMap.optional().meta(label('figure', 'label', 'Label')),
  format: z
    .enum(FIGURE_FORMATS)
    .default('standard')
    .meta(label('figure', 'format', 'Number format')),
  convertMoney: z
    .boolean()
    .optional()
    .meta(label('figure', 'convertMoney', 'Convert amounts to the base currency')),
  viewId: z
    .string()
    .regex(UUID)
    .optional()
    .meta(label('figure', 'viewId', 'Saved view', { 'x-widget': 'view' })),
});

export type FigureSettings = z.infer<typeof figureSettings>;
export type MeasureSettings = FigureSettings['measure'];
