// The report table (QU10.8): totals of one record type grouped by one or two fields, with a total
// row and calculated columns. The page draws the model that writes the PDF and the spreadsheet; that
// model is no part of the first load, so what the block reads (./query.ts) comes with the component.
import { tableSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { TableSettings } from './settings.ts';

/** One chunk for both: the component brings its needs with it (`data`). */
const lazy = { component: () => import('./Component.tsx') };

export const reportTableBlock = defineBlock<TableSettings>({
  ...tableSettingsDef,
  feature: 'reports.pages',
  ...lazy,
  lazyData: lazy.component,
});
