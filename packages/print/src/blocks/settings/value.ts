// Settings of `print.value`: one formula on the printed record (design part 10, decision 2.16).
import { z } from 'zod';
import {
  chars,
  labeller,
  localizedText,
  PRINT_FORMULA_MAX,
  type PrintSettingsDef,
  parseWith,
} from './common.ts';

export { PRINT_FORMULA_MAX };

const label = labeller('print.value');

export const valueSettings = z.object({
  formula: z
    .string()
    .refine((f) => f.trim() !== '' && chars(f) <= PRINT_FORMULA_MAX, {
      message: `the formula is empty or longer than ${PRINT_FORMULA_MAX} characters`,
    })
    .meta(label('formula', 'Formula', { 'x-widget': 'formula' })),
  label: localizedText().optional().meta(label('label', 'Label')),
});
export type ValueSettings = z.output<typeof valueSettings>;

export const valueSettingsDef = {
  type: 'print.value',
  version: 1,
  feature: 'print.templates',
  settings: valueSettings,
  migrate: parseWith(valueSettings),
} satisfies PrintSettingsDef<ValueSettings>;
