// The export of a report page (QU10.12): the page as it is now as PDF or spreadsheet.
import { exportSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { ExportSettings } from './settings.ts';

export const reportExportBlock = defineBlock<ExportSettings>({
  type: 'report.export',
  version: exportSettingsDef.version,
  feature: 'reports.export',
  settings: exportSettingsDef.settings,
  migrate: exportSettingsDef.migrate,
  component: () => import('./Component.tsx'),
});
