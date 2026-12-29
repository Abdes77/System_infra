// The report table (QU10.8): totals of one record type grouped by one or two fields, with a total
// row and calculated columns. The page draws the model that writes the PDF and the spreadsheet; that
// model is no part of the first load, so what the block reads stands in ./query.ts (`lazyData`).
import { tableSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { TableSettings } from './settings.ts';

export const reportTableBlock = defineBlock<TableSettings>({
  type: 'report.table',
  version: tableSettingsDef.version,
  feature: 'reports.pages',
  settings: tableSettingsDef.settings,
  migrate: tableSettingsDef.migrate,
  lazyData: () => import('./query.ts'),
  component: () => import('./Component.tsx'),
});
