// Settings of `print.barcode`: a Code 128 or QR code of a field, a formula or a fixed text
// (design part 10, section 4.2 and section 10.1: a QR code of a formula prints any text, for
// example an EPC payment string).
import { z } from 'zod';
import { chars, labeller, type PrintSettingsDef, parseWith, uuid } from './common.ts';
import { PRINT_FORMULA_MAX } from './value.ts';

const label = labeller('print.barcode');

export const PRINT_BARCODE_TEXT_MAX = 500;
export const PRINT_BARCODE_HEIGHT_MIN = 5;
export const PRINT_BARCODE_HEIGHT_MAX = 60;

export const barcodeSource = z.union([
  z.strictObject({
    fieldId: uuid().meta(label('source.fieldId', 'Field', { 'x-widget': 'field' })),
  }),
  z.strictObject({
    formula: z
      .string()
      .refine((f) => f.trim() !== '' && chars(f) <= PRINT_FORMULA_MAX, {
        message: `the formula is empty or longer than ${PRINT_FORMULA_MAX} characters`,
      })
      .meta(label('source.formula', 'Formula', { 'x-widget': 'formula' })),
  }),
  z.strictObject({
    text: z
      .string()
      .refine((t) => t !== '' && chars(t) <= PRINT_BARCODE_TEXT_MAX, {
        message: `the text is empty or longer than ${PRINT_BARCODE_TEXT_MAX} characters`,
      })
      .meta(label('source.text', 'Text')),
  }),
]);
export type BarcodeSource = z.output<typeof barcodeSource>;

export const barcodeSettings = z.object({
  format: z.enum(['code128', 'qr']).meta(label('format', 'Format')),
  source: barcodeSource.meta(label('source', 'Value')),
  heightMm: z
    .number()
    .min(PRINT_BARCODE_HEIGHT_MIN)
    .max(PRINT_BARCODE_HEIGHT_MAX)
    .optional()
    .meta(label('heightMm', 'Height (mm)')),
  showText: z.boolean().optional().meta(label('showText', 'Show the value under the code')),
});
export type BarcodeSettings = z.output<typeof barcodeSettings>;

export const barcodeSettingsDef = {
  type: 'print.barcode',
  version: 1,
  feature: 'print.templates',
  settings: barcodeSettings,
  migrate: parseWith(barcodeSettings),
} satisfies PrintSettingsDef<BarcodeSettings>;
