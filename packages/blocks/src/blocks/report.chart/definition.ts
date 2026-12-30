// The chart of a report (QU10.11): one measure by the values of a field, in series by a second, with
// its figures as a table. What it reads (./query.ts) comes with the component.
import { chartSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { ChartSettings } from './settings.ts';

/** One chunk for both: the component brings its needs with it (`data`). */
const lazy = { component: () => import('./Component.tsx') };

export const reportChartBlock = defineBlock<ChartSettings>({
  ...chartSettingsDef,
  feature: 'reports.pages',
  ...lazy,
  lazyData: lazy.component,
});
