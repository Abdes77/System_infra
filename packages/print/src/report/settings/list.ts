// Settings of `report.list` (design part 10, 4.3): the rows of one record type in a table with
// 1 to 20 columns. `limit` is the screen's page size; a PDF holds at most 1,000 rows and a
// spreadsheet 10,000.
import { z } from 'zod';
import {
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from '../../blocks/settings/common.ts';
import { fieldRef, REPORT_FEATURE, rangeSchema, reportFilter } from './common.ts';

const label = labeller('report.list');

export const REPORT_LIST_COLUMNS_MAX = 20;
export const REPORT_LIST_SORT_MAX = 3;
export const REPORT_LIST_ROWS_MAX = 1000;
export const REPORT_LIST_ROWS_DEFAULT = 100;

export const listSort = z.object({
  field: fieldRef().meta(label('sort.field', 'Field', { 'x-widget': 'field' })),
  dir: z.enum(['asc', 'desc']).meta(label('sort.dir', 'Direction')),
});

export const listSettings = z.object({
  typeId: uuid().meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  filter: reportFilter()
    .optional()
    .meta(label('filter', 'Filter', { 'x-widget': 'expression' })),
  range: rangeSchema(label).optional().meta(label('range', 'Date range')),
  sort: z.array(listSort).max(REPORT_LIST_SORT_MAX).optional().meta(label('sort', 'Sort')),
  columns: z
    .array(fieldRef())
    .min(1)
    .max(REPORT_LIST_COLUMNS_MAX)
    .meta(label('columns', 'Columns', { 'x-widget': 'field' })),
  limit: z
    .number()
    .int()
    .min(1)
    .max(REPORT_LIST_ROWS_MAX)
    .default(REPORT_LIST_ROWS_DEFAULT)
    .meta(label('limit', 'Rows per page')),
  title: localizedText().optional().meta(label('title', 'Title')),
});
export type ListSettings = z.output<typeof listSettings>;

export const listSettingsDef = {
  type: 'report.list',
  version: 1,
  feature: REPORT_FEATURE,
  settings: listSettings,
  migrate: parseWith(listSettings),
} satisfies PrintSettingsDef<ListSettings>;
