// The settings of the detail block: one record, its fields in sections.
import { z } from 'zod';
import { labelOf, recordOperandSchema, sectionsSchema, UUID } from '../form/settings.ts';

const label = labelOf('detail');

export const detailSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  recordId: recordOperandSchema(label).meta(
    label('recordId', 'Record id', { 'x-widget': 'operand' }),
  ),
  sections: sectionsSchema(label),
  showPdf: z.boolean().optional().meta(label('showPdf', 'Show PDF button')),
  showDelete: z.boolean().optional().meta(label('showDelete', 'Show delete button')),
});

export type DetailSettings = z.infer<typeof detailSettings>;
