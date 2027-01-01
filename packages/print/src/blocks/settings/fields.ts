// Settings of `print.fields`: 1 to 30 fields in 1 to 3 columns (design part 10, section 4.2).
import { z } from 'zod';
import { labeller, type PrintSettingsDef, parseWith } from './common.ts';
import { fieldPath } from './parts.ts';

const label = labeller('print.fields');

export const PRINT_FIELDS_MAX = 30;

export const fieldsSettings = z.object({
  fields: z
    .array(z.object(fieldPath(label, 'fields.')))
    .min(1)
    .max(PRINT_FIELDS_MAX)
    .meta(label('fields', 'Fields')),
  columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).meta(label('columns', 'Columns')),
});
export type FieldsSettings = z.output<typeof fieldsSettings>;

export const fieldsSettingsDef = {
  type: 'print.fields',
  version: 1,
  feature: 'print.templates',
  settings: fieldsSettings,
  migrate: parseWith(fieldsSettings),
} satisfies PrintSettingsDef<FieldsSettings>;
