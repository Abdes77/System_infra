// @erp/print/blocks/settings: the settings halves of the print blocks (design part 10, section
// 4.2; decision K6 of T10AS02). A screen definition imports these, never the printing code: this
// entry reaches no writer (`html`, `svg`, `xlsx`, `email`), no `@erp/formula`, no
// `qrcode-generator` and no `fflate` (packages/print/test/blocks/settings-entry.test.ts).

import { barcodeSettingsDef } from './barcode.ts';
import { columnsSettingsDef } from './columns.ts';
import type { PrintSettingsDef } from './common.ts';
import { dividerSettingsDef } from './divider.ts';
import { documentSettingsDef } from './document.ts';
import { emailSettingsDef } from './email.ts';
import { fieldSettingsDef } from './field.ts';
import { fieldsSettingsDef } from './fields.ts';
import { imageSettingsDef } from './image.ts';
import { linesSettingsDef } from './lines.ts';
import { pageBreakSettingsDef } from './pageBreak.ts';
import { pageNumberSettingsDef } from './pageNumber.ts';
import { spacerSettingsDef } from './spacer.ts';
import { textSettingsDef } from './text.ts';
import { totalsSettingsDef } from './totals.ts';
import { valueSettingsDef } from './value.ts';

export * from './barcode.ts';
export * from './columns.ts';
export type { PrintSettingsDef } from './common.ts';
export * from './divider.ts';
export * from './document.ts';
export * from './email.ts';
export * from './field.ts';
export * from './fields.ts';
export * from './image.ts';
export * from './lines.ts';
export * from './pageBreak.ts';
export * from './pageNumber.ts';
export * from './segments.ts';
export * from './spacer.ts';
export * from './text.ts';
export * from './totals.ts';
export * from './value.ts';

/** The settings half of every print block of this entry, in the order of design 4.2. */
export const printBlockSettings: readonly PrintSettingsDef<any>[] = [
  documentSettingsDef,
  textSettingsDef,
  fieldSettingsDef,
  valueSettingsDef,
  fieldsSettingsDef,
  linesSettingsDef,
  totalsSettingsDef,
  imageSettingsDef,
  barcodeSettingsDef,
  columnsSettingsDef,
  dividerSettingsDef,
  spacerSettingsDef,
  pageBreakSettingsDef,
  pageNumberSettingsDef,
  emailSettingsDef,
];
