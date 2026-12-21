// Pieces shared by the settings of the report blocks (design part 10, 4.3): the field of a
// grouping, the block's own filter, the date range of 2.23, a measure and the initial periods of
// `report.params`. Settings only: nothing here prints, and nothing here may import more than
// `zod` and `@erp/config` (packages/print/test/report/settings-entry.test.ts).
import { NAME_PATTERN } from '@erp/config';
import { z } from 'zod';
import type { labeller } from '../../blocks/settings/common.ts';

/** Every report block names this feature key, except `report.export` (`reports.export`). */
export const REPORT_FEATURE = 'reports.pages';

type Label = ReturnType<typeof labeller>;

/** A custom field id or a system field name (`createdAt`), as the list block's sort. */
export const fieldRef = () => z.string().min(1).max(64);

/** A page variable's name, as configuration.md declares it. */
export const varName = () => z.string().regex(NAME_PATTERN);

/** A key of a measure or a calculated column: a name a formula can use. */
export const MEASURE_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

/** The value of `sort.by` that sorts by the group key (then `key2`); no measure may be named so. */
export const SORT_BY_KEY = 'key';

/** The periods a date or date-time grouping may use (records.md §6.7). */
export const REPORT_GROUP_PERIODS = ['day', 'week', 'month', 'quarter', 'year'] as const;

/**
 * The block's own filter: an expression of `@erp/records/expr` (`{ v: 1, root }`). Only its shape
 * is checked here (this entry may not load the parser); the store checks the rest and refuses an
 * expression it cannot run, which prints the block empty.
 */
export type ReportFilter = { v: 1; root: Record<string, unknown> };
export const reportFilter = () =>
  z.custom<ReportFilter>(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      (value as { v?: unknown }).v === 1 &&
      typeof (value as { root?: unknown }).root === 'object' &&
      (value as { root?: unknown }).root !== null &&
      !Array.isArray((value as { root?: unknown }).root),
    'not an expression',
  );

/** A grouping: a field, and a period for a date or date-time field. */
export const groupSchema = (label: Label, key: string) =>
  z.object({
    field: fieldRef().meta(label(`${key}.field`, 'Field', { 'x-widget': 'field' })),
    period: z
      .enum(REPORT_GROUP_PERIODS)
      .optional()
      .meta(label(`${key}.period`, 'Period')),
  });
export type ReportGroup = z.output<ReturnType<typeof groupSchema>>;

/**
 * The shared setting `range` (design part 10, 2.23): a date or date-time field and the two page
 * variables (dates, both inclusive) that bound it.
 */
export const rangeSchema = (label: Label) =>
  z.object({
    fieldId: fieldRef().meta(label('range.fieldId', 'Date field', { 'x-widget': 'field' })),
    fromVar: varName().meta(label('range.fromVar', 'From variable', { 'x-widget': 'variable' })),
    toVar: varName().meta(label('range.toVar', 'To variable', { 'x-widget': 'variable' })),
  });
export type ReportRange = z.output<ReturnType<typeof rangeSchema>>;

export const MEASURE_FNS = ['count', 'sum', 'avg'] as const;

/** One measure as block `figure` has it: a count, or the sum or average of a field. */
export const measureShape = (label: Label, key: string) => ({
  fn: z.enum(MEASURE_FNS).meta(label(`${key}.fn`, 'Measure')),
  field: fieldRef()
    .optional()
    .meta(label(`${key}.field`, 'Field', { 'x-widget': 'field' })),
});
export const measureNeedsField = (m: { fn: string; field?: string | undefined }) =>
  m.fn === 'count' || m.field !== undefined;

/** The seven initial periods of a period parameter, and `none`. */
export const REPORT_PERIODS = [
  'thisMonth',
  'lastMonth',
  'thisQuarter',
  'lastQuarter',
  'thisYear',
  'lastYear',
  'last12Months',
  'none',
] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];
