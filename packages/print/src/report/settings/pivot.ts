// Settings of `report.pivot` (design part 10, 4.3): a cross table of one measure, rows by one
// field and columns by another, with row and column totals; columns past `maxColumns` add up in
// one column "Other".
import { z } from 'zod';
import { firstVersion, labeller } from '../../blocks/settings/common.ts';
import { groupSchema, REPORT_FEATURE, rangedOf, titleOf } from './common.ts';
import { singleMeasure } from './measure.ts';

const label = labeller('report.pivot');

export const REPORT_PIVOT_COLUMNS_MAX = 50;
export const REPORT_PIVOT_COLUMNS_DEFAULT = 20;

export const pivotSettings = z.object({
  ...rangedOf(label),
  rows: groupSchema(label, 'rows').meta(label('rows', 'Rows')),
  columns: groupSchema(label, 'columns').meta(label('columns', 'Columns')),
  measure: singleMeasure(label),
  rowTotals: z.boolean().optional().meta(label('rowTotals', 'Row totals')),
  columnTotals: z.boolean().optional().meta(label('columnTotals', 'Column totals')),
  maxColumns: z
    .number()
    .int()
    .min(1)
    .max(REPORT_PIVOT_COLUMNS_MAX)
    .default(REPORT_PIVOT_COLUMNS_DEFAULT)
    .meta(label('maxColumns', 'Most columns')),
  title: titleOf(label),
});
export type PivotSettings = z.output<typeof pivotSettings>;

export const pivotSettingsDef = firstVersion('report.pivot', REPORT_FEATURE, pivotSettings);
