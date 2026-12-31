// Settings of `report.compare` (design part 10, 4.3): one measure over the range the page's two
// variables give and over the earlier range (the period before, or a year before), with the
// change between them.
import { z } from 'zod';
import { firstVersion, labeller, localizedText } from '../../blocks/settings/common.ts';
import { fieldRef, periodVars, REPORT_FEATURE, recordsOf } from './common.ts';
import { singleMeasure } from './measure.ts';

const label = labeller('report.compare');

export const REPORT_COMPARE_WITH = ['previousPeriod', 'previousYear'] as const;
export const REPORT_COMPARE_FORMATS = ['standard', 'compact'] as const;

export const compareSettings = z.object({
  ...recordsOf(label),
  dateFieldId: fieldRef().meta(label('dateFieldId', 'Date field', { 'x-widget': 'field' })),
  ...periodVars(label),
  measure: singleMeasure(label),
  compareWith: z.enum(REPORT_COMPARE_WITH).meta(label('compareWith', 'Compare with')),
  label: localizedText().optional().meta(label('label', 'Label')),
  format: z.enum(REPORT_COMPARE_FORMATS).optional().meta(label('format', 'Number format')),
});
export type CompareSettings = z.output<typeof compareSettings>;

export const compareSettingsDef = firstVersion('report.compare', REPORT_FEATURE, compareSettings);
