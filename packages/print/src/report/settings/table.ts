// Settings of `report.table` (design part 10, 4.3): totals of one record type grouped by one or
// two fields, 1 to 10 measures, up to five calculated columns (printed from T10BS03), a total row,
// a sort by the key or a measure, and at most 1,000 rows (100 by default).
import { z } from 'zod';
import {
  chars,
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from '../../blocks/settings/common.ts';
import { PRINT_FORMULA_MAX } from '../../blocks/settings/value.ts';
import {
  groupSchema,
  MEASURE_KEY_PATTERN,
  measureNeedsField,
  measureShape,
  REPORT_FEATURE,
  rangeSchema,
  reportFilter,
  SORT_BY_KEY,
} from './common.ts';

const label = labeller('report.table');

export const REPORT_TABLE_MEASURES_MAX = 10;
export const REPORT_TABLE_CALCULATED_MAX = 5;
export const REPORT_TABLE_ROWS_MAX = 1000;
export const REPORT_TABLE_ROWS_DEFAULT = 100;

const measureKey = (key: string, title: string) =>
  z
    .string()
    .regex(MEASURE_KEY_PATTERN)
    .refine((k) => k !== SORT_BY_KEY, { message: `"${SORT_BY_KEY}" names the group key` })
    .meta(label(key, title));

export const tableMeasure = z
  .object({
    key: measureKey('measures.key', 'Measure key'),
    ...measureShape(label, 'measures'),
    label: localizedText().optional().meta(label('measures.label', 'Heading')),
  })
  .refine(measureNeedsField, { message: 'sum and avg need a field', path: ['field'] });
export type TableMeasure = z.output<typeof tableMeasure>;

export const CALCULATED_FORMATS = ['number', 'money', 'percent'] as const;

export const tableCalculated = z.object({
  key: measureKey('calculated.key', 'Column key'),
  label: localizedText().meta(label('calculated.label', 'Heading')),
  formula: z
    .string()
    .refine((f) => f.trim() !== '' && chars(f) <= PRINT_FORMULA_MAX, {
      message: `the formula is empty or longer than ${PRINT_FORMULA_MAX} characters`,
    })
    .meta(label('calculated.formula', 'Formula', { 'x-widget': 'formula' })),
  format: z.enum(CALCULATED_FORMATS).meta(label('calculated.format', 'Format')),
});
export type TableCalculated = z.output<typeof tableCalculated>;

export const tableSettings = z
  .object({
    typeId: uuid().meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
    filter: reportFilter()
      .optional()
      .meta(label('filter', 'Filter', { 'x-widget': 'expression' })),
    range: rangeSchema(label).optional().meta(label('range', 'Date range')),
    groupBy: groupSchema(label, 'groupBy').meta(label('groupBy', 'Group by')),
    thenBy: groupSchema(label, 'thenBy').optional().meta(label('thenBy', 'Then group by')),
    measures: z
      .array(tableMeasure)
      .min(1)
      .max(REPORT_TABLE_MEASURES_MAX)
      .meta(label('measures', 'Measures')),
    calculated: z
      .array(tableCalculated)
      .max(REPORT_TABLE_CALCULATED_MAX)
      .optional()
      .meta(label('calculated', 'Calculated columns')),
    totalRow: z.boolean().optional().meta(label('totalRow', 'Total row')),
    sort: z
      .object({
        by: z.string().min(1).max(40).meta(label('sort.by', 'Sort by')),
        dir: z.enum(['asc', 'desc']).meta(label('sort.dir', 'Direction')),
      })
      .optional()
      .meta(label('sort', 'Sort')),
    limit: z
      .number()
      .int()
      .min(1)
      .max(REPORT_TABLE_ROWS_MAX)
      .default(REPORT_TABLE_ROWS_DEFAULT)
      .meta(label('limit', 'Most rows')),
    title: localizedText().optional().meta(label('title', 'Title')),
  })
  .refine(
    (s) => {
      const keys = [...s.measures, ...(s.calculated ?? [])].map((m) => m.key);
      return new Set(keys).size === keys.length;
    },
    { message: 'two measures or calculated columns have the same key' },
  )
  .refine(
    (s) =>
      s.sort === undefined ||
      s.sort.by === SORT_BY_KEY ||
      s.measures.some((m) => m.key === s.sort?.by) ||
      (s.calculated ?? []).some((c) => c.key === s.sort?.by),
    { message: 'the sort names no measure, calculated column or the key', path: ['sort', 'by'] },
  );
export type TableSettings = z.output<typeof tableSettings>;

export const tableSettingsDef = {
  type: 'report.table',
  version: 1,
  feature: REPORT_FEATURE,
  settings: tableSettings,
  migrate: parseWith(tableSettings),
} satisfies PrintSettingsDef<TableSettings>;
