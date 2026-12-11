// @erp/print/report/settings: the settings halves of the report blocks (design part 10, 4.3), as
// `@erp/print/blocks/settings` holds those of the print blocks. A screen definition imports these,
// never the printing code: this entry reaches no writer (`html`, `svg`, `xlsx`, `email`), not the
// formula package and not the zip library (packages/print/test/report/settings-entry.test.ts).
import type { PrintSettingsDef } from '../../blocks/settings/common.ts';
import { tableSettingsDef } from './table.ts';

export type { PrintSettingsDef } from '../../blocks/settings/common.ts';
export * from './common.ts';
export * from './table.ts';

/** The settings half of every report block of this entry, in the order of design 4.3. */
export const reportBlockSettings: readonly PrintSettingsDef<any>[] = [tableSettingsDef];
