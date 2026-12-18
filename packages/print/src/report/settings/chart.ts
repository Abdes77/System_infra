// Settings of `report.chart` (design part 10, 4.3): one measure grouped by a field, optionally in
// series by a second, drawn as a bar, stacked bar, line or pie chart.
import { z } from 'zod';
import {
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from '../../blocks/settings/common.ts';
import { groupSchema, REPORT_FEATURE, rangeSchema, reportFilter } from './common.ts';
import { singleMeasure } from './measure.ts';

const label = labeller('report.chart');

export const REPORT_CHART_KINDS = ['bar', 'stackedBar', 'line', 'pie'] as const;
export const REPORT_CHART_HEIGHT_MIN = 160;
export const REPORT_CHART_HEIGHT_MAX = 600;
export const REPORT_CHART_HEIGHT_DEFAULT = 320;

export const chartSettings = z.object({
  typeId: uuid().meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  filter: reportFilter()
    .optional()
    .meta(label('filter', 'Filter', { 'x-widget': 'expression' })),
  range: rangeSchema(label).optional().meta(label('range', 'Date range')),
  groupBy: groupSchema(label, 'groupBy').meta(label('groupBy', 'Group by')),
  seriesBy: groupSchema(label, 'seriesBy').optional().meta(label('seriesBy', 'Series by')),
  measure: singleMeasure(label),
  kind: z.enum(REPORT_CHART_KINDS).meta(label('kind', 'Chart type')),
  title: localizedText().optional().meta(label('title', 'Title')),
  heightPx: z
    .number()
    .int()
    .min(REPORT_CHART_HEIGHT_MIN)
    .max(REPORT_CHART_HEIGHT_MAX)
    .optional()
    .meta(label('heightPx', 'Height (pixels)')),
});
export type ChartSettings = z.output<typeof chartSettings>;

export const chartSettingsDef = {
  type: 'report.chart',
  version: 1,
  feature: REPORT_FEATURE,
  settings: chartSettings,
  migrate: parseWith(chartSettings),
} satisfies PrintSettingsDef<ChartSettings>;
