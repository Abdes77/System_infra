// Settings of `print.field`: one field of the printed record, or of a record reached through 1
// or 2 references (design part 10, section 4.2).
import { z } from 'zod';
import { labeller, localizedText, type PrintSettingsDef, parseWith } from './common.ts';
import { fieldPath } from './parts.ts';

const label = labeller('print.field');

export const fieldSettings = z.object({
  ...fieldPath(label),
  label: localizedText().optional().meta(label('label', 'Label')),
  showLabel: z.boolean().default(true).meta(label('showLabel', 'Show the label')),
});
export type FieldSettings = z.output<typeof fieldSettings>;

export const fieldSettingsDef = {
  type: 'print.field',
  version: 1,
  feature: 'print.templates',
  settings: fieldSettings,
  migrate: parseWith(fieldSettings),
} satisfies PrintSettingsDef<FieldSettings>;
