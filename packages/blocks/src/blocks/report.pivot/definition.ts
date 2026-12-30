// The cross table of a report (QU10.10): one measure by the values of two fields, with totals and
// "Other". What it reads stands in ./query.ts (`lazyData`).
import { pivotSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { PivotSettings } from './settings.ts';

export const reportPivotBlock = defineBlock<PivotSettings>({
  type: 'report.pivot',
  version: pivotSettingsDef.version,
  feature: 'reports.pages',
  settings: pivotSettingsDef.settings,
  migrate: pivotSettingsDef.migrate,
  lazyData: () => import('./query.ts'),
  component: () => import('./Component.tsx'),
});
