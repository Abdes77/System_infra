// The settings of the print button: the record type, the record, one template or all of the
// person's, and the button's text.
import { z } from 'zod';
import { labelOf, recordOperandSchema, UUID } from '../form/settings.ts';

const label = labelOf('printButton');

export const printButtonSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  recordId: recordOperandSchema(label).meta(
    label('recordId', 'Record id', { 'x-widget': 'operand' }),
  ),
  templatePageId: z
    .string()
    .regex(UUID)
    .optional()
    .meta(label('templatePageId', 'Print template', { 'x-widget': 'page' })),
  label: z
    .record(z.string().min(1).max(35), z.string().max(200))
    .optional()
    .meta(label('label', 'Button text')),
});
export type PrintButtonSettings = z.infer<typeof printButtonSettings>;
