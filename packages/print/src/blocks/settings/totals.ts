// Settings of `print.totals`: 1 to 12 labelled values of the printed record, fields or formulas,
// as key-value rows (design part 10, section 4.2).
import { z } from 'zod';
import {
  chars,
  labeller,
  localizedText,
  type PrintSettingsDef,
  parseWith,
  uuid,
} from './common.ts';
import { PRINT_FORMULA_MAX } from './value.ts';

const label = labeller('print.totals');

export const PRINT_TOTALS_ROWS_MAX = 12;

export const totalsRow = z
  .object({
    label: localizedText().optional().meta(label('rows.label', 'Label')),
    fieldId: uuid()
      .optional()
      .meta(label('rows.fieldId', 'Field', { 'x-widget': 'field' })),
    formula: z
      .string()
      .refine((f) => f.trim() !== '' && chars(f) <= PRINT_FORMULA_MAX, {
        message: `the formula is empty or longer than ${PRINT_FORMULA_MAX} characters`,
      })
      .optional()
      .meta(label('rows.formula', 'Formula', { 'x-widget': 'formula' })),
    strong: z.boolean().optional().meta(label('rows.strong', 'Bold')),
  })
  .refine((r) => (r.fieldId === undefined) !== (r.formula === undefined), {
    message: 'a row has exactly one of a field and a formula',
  });
export type TotalsRow = z.output<typeof totalsRow>;

export const totalsSettings = z.object({
  rows: z.array(totalsRow).min(1).max(PRINT_TOTALS_ROWS_MAX).meta(label('rows', 'Rows')),
  align: z.enum(['start', 'end']).default('end').meta(label('align', 'Alignment')),
});
export type TotalsSettings = z.output<typeof totalsSettings>;

export const totalsSettingsDef = {
  type: 'print.totals',
  version: 1,
  feature: 'print.templates',
  settings: totalsSettings,
  migrate: parseWith(totalsSettings),
} satisfies PrintSettingsDef<TotalsSettings>;
