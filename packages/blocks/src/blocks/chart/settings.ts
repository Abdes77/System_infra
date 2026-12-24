// The settings of the chart block: groups and one measure computed on the server, drawn as bars,
// a line or a pie.
import { z } from 'zod';
import { expr, label, measureSettings, textMap, UUID } from '../figure/settings.ts';

export const CHART_KINDS = ['bar', 'line', 'pie'] as const;
export const PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;

export const chartSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('chart', 'typeId', 'Record type', { 'x-widget': 'recordType' })),
  filter: expr.optional().meta(label('chart', 'filter', 'Filter', { 'x-widget': 'expression' })),
  groupBy: z
    .object({
      field: z
        .string()
        .min(1)
        .max(64)
        .meta(label('chart', 'groupField', 'Group by', { 'x-widget': 'field' })),
      period: z
        .enum(PERIODS)
        .optional()
        .meta(label('chart', 'period', 'Period')),
    })
    .meta(label('chart', 'groupBy', 'Group by')),
  measure: measureSettings('chart'),
  kind: z
    .enum(CHART_KINDS)
    .default('bar')
    .meta(label('chart', 'kind', 'Chart kind')),
  label: textMap.optional().meta(label('chart', 'label', 'Label')),
  convertMoney: z
    .boolean()
    .optional()
    .meta(label('chart', 'convertMoney', 'Convert amounts to the base currency')),
});

export type ChartSettings = z.infer<typeof chartSettings>;
