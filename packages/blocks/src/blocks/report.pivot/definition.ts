// The cross table of a report (QU10.10): one measure by the values of two fields, with totals and
// "Other". What it reads (./query.ts) comes with the component.
import { pivotSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { PivotSettings } from './settings.ts';

/** One chunk for both: the component brings its needs with it (`data`). */
const lazy = { component: () => import('./Component.tsx') };

export const reportPivotBlock = defineBlock<PivotSettings>({
  ...pivotSettingsDef,
  feature: 'reports.pages',
  ...lazy,
  lazyData: lazy.component,
});
