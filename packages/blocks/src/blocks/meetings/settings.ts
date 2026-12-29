// The settings of the block `meetings`: an optional heading, and an optional booking (a value or a
// page variable, as the record id of the block `detail`): with it the block shows that booking only.
import { z } from 'zod';
import { textMap } from '../figure/settings.ts';
import { recordOperandSchema } from '../form/settings.ts';

const label = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  title,
  'x-label': `meetings:settings.block.${key}`,
  ...extra,
});

export const meetingsSettings = z.strictObject({
  label: textMap.optional().meta(label('label', 'Label')),
  bookingId: recordOperandSchema(label)
    .optional()
    .meta(label('bookingId', 'Booking', { 'x-widget': 'operand' })),
});
export type MeetingsSettings = z.infer<typeof meetingsSettings>;
