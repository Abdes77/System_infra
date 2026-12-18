// @erp/print/report/settings: the settings halves of the report blocks (design part 10, 4.3), as
// `@erp/print/blocks/settings` holds those of the print blocks. A screen definition imports these,
// never the printing code: this entry reaches no writer (`html`, `svg`, `xlsx`, `email`), not the
// formula package and not the zip library (packages/print/test/report/settings-entry.test.ts).
import type { PrintSettingsDef } from '../../blocks/settings/common.ts';
import { chartSettingsDef } from './chart.ts';
import { compareSettingsDef } from './compare.ts';
import { exportSettingsDef } from './export.ts';
import { listSettingsDef } from './list.ts';
import { paramsSettingsDef } from './params.ts';
import { pivotSettingsDef } from './pivot.ts';
import { tableSettingsDef } from './table.ts';

export type { PrintSettingsDef } from '../../blocks/settings/common.ts';
export * from './chart.ts';
export * from './common.ts';
export * from './compare.ts';
export * from './export.ts';
export * from './list.ts';
export * from './measure.ts';
export * from './params.ts';
export * from './pivot.ts';
export * from './table.ts';

/** The settings half of every report block of this entry, in the order of design 4.3. */
export const reportBlockSettings: readonly PrintSettingsDef<any>[] = [
  paramsSettingsDef,
  tableSettingsDef,
  pivotSettingsDef,
  chartSettingsDef,
  compareSettingsDef,
  listSettingsDef,
  exportSettingsDef,
];
