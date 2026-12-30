// The comparison of a report (QU10.10): one figure over the period the page's two variables give,
// beside the period before or a year before. What it reads stands in ./query.ts (`lazyData`).
import { compareSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { CompareSettings } from './settings.ts';

export const reportCompareBlock = defineBlock<CompareSettings>({
  type: 'report.compare',
  version: compareSettingsDef.version,
  feature: 'reports.pages',
  settings: compareSettingsDef.settings,
  migrate: compareSettingsDef.migrate,
  lazyData: () => import('./query.ts'),
  component: () => import('./Component.tsx'),
});
