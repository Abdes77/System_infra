// Settings of `print.lines`: the rows of a line type that point at the printed record, as a table
// with 1 to 12 columns, sorted, with totals in the foot (design part 10, section 4.2).
import { z } from 'zod';
import {
  chars,
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from './common.ts';
import { alignSchema } from './parts.ts';
import { PRINT_FORMULA_MAX } from './value.ts';

const label = labeller('print.lines');

export const PRINT_LINES_COLUMNS_MAX = 12;
export const PRINT_LINES_ROWS_MAX = 1000;
export const PRINT_LINES_ROWS_DEFAULT = 500;
export const PRINT_LINES_SORT_MAX = 3;
/** The largest relative width of a column. */
export const PRINT_LINES_WIDTH_MAX = 100;

const formula = z.string().refine((f) => f.trim() !== '' && chars(f) <= PRINT_FORMULA_MAX, {
  message: `the formula is empty or longer than ${PRINT_FORMULA_MAX} characters`,
});

export const linesColumn = z
  .object({
    key: z
      .string()
      .regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/)
      .meta(label('columns.key', 'Column key')),
    label: localizedText().optional().meta(label('columns.label', 'Heading')),
    fieldId: uuid()
      .optional()
      .meta(label('columns.fieldId', 'Field', { 'x-widget': 'field' })),
    formula: formula
      .optional()
      .meta(label('columns.formula', 'Formula', { 'x-widget': 'formula' })),
    align: alignSchema.optional().meta(label('columns.align', 'Alignment')),
    width: z
      .number()
      .min(1)
      .max(PRINT_LINES_WIDTH_MAX)
      .optional()
      .meta(label('columns.width', 'Relative width')),
  })
  .refine((c) => (c.fieldId === undefined) !== (c.formula === undefined), {
    message: 'a column has exactly one of a field and a formula',
  });
export type LinesColumn = z.output<typeof linesColumn>;

export const linesSort = z.object({
  /** A custom field id or a system field name, as the list block's sort. */
  field: z
    .string()
    .min(1)
    .max(64)
    .meta(label('sort.field', 'Field', { 'x-widget': 'field' })),
  dir: z.enum(['asc', 'desc']).meta(label('sort.dir', 'Direction')),
});

export const linesTotal = z.object({
  columnKey: z.string().meta(label('totals.columnKey', 'Column')),
  label: localizedText().meta(label('totals.label', 'Label')),
});

export const linesSettings = z
  .object({
    typeId: uuid().meta(label('typeId', 'Line record type', { 'x-widget': 'recordType' })),
    refFieldId: uuid().meta(
      label('refFieldId', 'Reference to the printed record', { 'x-widget': 'field' }),
    ),
    columns: z
      .array(linesColumn)
      .min(1)
      .max(PRINT_LINES_COLUMNS_MAX)
      .refine((cols) => new Set(cols.map((c) => c.key)).size === cols.length, {
        message: 'two columns have the same key',
      })
      .meta(label('columns', 'Columns')),
    sort: z.array(linesSort).max(PRINT_LINES_SORT_MAX).optional().meta(label('sort', 'Sort')),
    totals: z
      .array(linesTotal)
      .max(PRINT_LINES_COLUMNS_MAX)
      .optional()
      .meta(label('totals', 'Totals')),
    maxRows: z
      .number()
      .int()
      .min(1)
      .max(PRINT_LINES_ROWS_MAX)
      .default(PRINT_LINES_ROWS_DEFAULT)
      .meta(label('maxRows', 'Most rows')),
  })
  .refine((s) => (s.totals ?? []).every((t) => s.columns.some((c) => c.key === t.columnKey)), {
    message: 'a total names a column that does not exist',
  });
export type LinesSettings = z.output<typeof linesSettings>;

export const linesSettingsDef = {
  type: 'print.lines',
  version: 1,
  feature: 'print.templates',
  settings: linesSettings,
  migrate: parseWith(linesSettings),
} satisfies PrintSettingsDef<LinesSettings>;
