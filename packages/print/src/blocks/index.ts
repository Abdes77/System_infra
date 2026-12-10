// @erp/print/blocks: the pure halves of the print blocks (design part 10, section 4.2). Each
// block is a settings half (`./settings/`, the entry `@erp/print/blocks/settings`) and a printing
// half here that adds `needs` and `print`.
import type { PrintDef, PrintRegistry } from '../walk.ts';
import { printBarcode } from './barcode.ts';
import { printColumns } from './columns.ts';
import { printDivider } from './divider.ts';
import { printDocument } from './document.ts';
import { emailDocument } from './email.ts';
import { printField } from './field.ts';
import { printFields } from './fields.ts';
import { printImage } from './image.ts';
import { printLines } from './lines.ts';
import { printPageBreak } from './pageBreak.ts';
import { printPageNumber } from './pageNumber.ts';
import { printSpacer } from './spacer.ts';
import { printText } from './text.ts';
import { printTotals } from './totals.ts';
import { printValue } from './value.ts';

export { printBarcode } from './barcode.ts';
export { printColumns } from './columns.ts';
export {
  type FieldPath,
  fieldNode,
  PRINT_TYPE_KEY,
  pickText,
  printedRecord,
  recordNeed,
  recordNeeds,
  resolveField,
} from './common.ts';
export { printDivider } from './divider.ts';
export { documentParts, printDocument } from './document.ts';
export { emailDocument, emailParts, emailScope } from './email.ts';
export { printField } from './field.ts';
export { printFields } from './fields.ts';
export { imageRef, printImage } from './image.ts';
export { linesNeed, printLines } from './lines.ts';
export { printPageBreak } from './pageBreak.ts';
export { printPageNumber } from './pageNumber.ts';
export { TEXT_SEGMENTS_MAX, type TextSegment, textSegments } from './settings/segments.ts';
export { printSpacer } from './spacer.ts';
export { printText } from './text.ts';
export { printTotals } from './totals.ts';
export { printValue } from './value.ts';

/** Every print definition of this entry, in the order of design 4.2. */
export const printBlockDefs: readonly PrintDef<any>[] = [
  printDocument,
  printText,
  printField,
  printValue,
  printFields,
  printLines,
  printTotals,
  printImage,
  printBarcode,
  printColumns,
  printDivider,
  printSpacer,
  printPageBreak,
  printPageNumber,
  emailDocument,
];

/** Registers every print definition of this entry. */
export function registerPrintBlocks(registry: PrintRegistry): void {
  for (const def of printBlockDefs) registry.register(def);
}
