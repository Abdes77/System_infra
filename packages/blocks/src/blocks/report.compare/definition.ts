// The comparison of a report (QU10.10): one figure over the period the page's two variables give,
// beside the period before or a year before. What it reads (./query.ts) comes with the component.
import { compareSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { CompareSettings } from './settings.ts';

/** One chunk for both: the component brings its needs with it (`data`). */
const lazy = { component: () => import('./Component.tsx') };

export const reportCompareBlock = defineBlock<CompareSettings>({
  ...compareSettingsDef,
  feature: 'reports.pages',
  ...lazy,
  lazyData: lazy.component,
});
