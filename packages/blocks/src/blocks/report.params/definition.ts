// The parameter bar of a report page (QU10.9): each item sets one or two variables of the page, and
// every block that reads them follows.
import { paramsSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { ParamsSettings } from './settings.ts';

export const reportParamsBlock = defineBlock<ParamsSettings>({
  type: 'report.params',
  version: paramsSettingsDef.version,
  feature: 'reports.pages',
  settings: paramsSettingsDef.settings,
  migrate: paramsSettingsDef.migrate,
  component: () => import('./Component.tsx'),
});
