// The settings of the detail block: one record, its fields in sections.
import { z } from 'zod';
import { labelOf, recordOperand, sectionsSchema, UUID } from '../form/settings.ts';

const label = labelOf('detail');

export const detailSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  recordId: recordOperand.meta(label('recordId', 'Record id')),
  sections: sectionsSchema(label),
});

export type DetailSettings = z.infer<typeof detailSettings>;
