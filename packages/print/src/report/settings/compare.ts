// Settings of `report.compare` (design part 10, 4.3): one measure over the range the page's two
// variables give and over the earlier range (the period before, or a year before), with the
// change between them.
import { z } from 'zod';
import {
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from '../../blocks/settings/common.ts';
import { fieldRef, REPORT_FEATURE, reportFilter, varName } from './common.ts';
import { singleMeasure } from './measure.ts';

const label = labeller('report.compare');

export const REPORT_COMPARE_WITH = ['previousPeriod', 'previousYear'] as const;
export const REPORT_COMPARE_FORMATS = ['standard', 'compact'] as const;

export const compareSettings = z.object({
  typeId: uuid().meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  filter: reportFilter()
    .optional()
    .meta(label('filter', 'Filter', { 'x-widget': 'expression' })),
  dateFieldId: fieldRef().meta(label('dateFieldId', 'Date field', { 'x-widget': 'field' })),
  fromVar: varName().meta(label('fromVar', 'From variable', { 'x-widget': 'variable' })),
  toVar: varName().meta(label('toVar', 'To variable', { 'x-widget': 'variable' })),
  measure: singleMeasure(label),
  compareWith: z.enum(REPORT_COMPARE_WITH).meta(label('compareWith', 'Compare with')),
  label: localizedText().optional().meta(label('label', 'Label')),
  format: z.enum(REPORT_COMPARE_FORMATS).optional().meta(label('format', 'Number format')),
});
export type CompareSettings = z.output<typeof compareSettings>;

export const compareSettingsDef = {
  type: 'report.compare',
  version: 1,
  feature: REPORT_FEATURE,
  settings: compareSettings,
  migrate: parseWith(compareSettings),
} satisfies PrintSettingsDef<CompareSettings>;
