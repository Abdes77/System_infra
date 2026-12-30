// The settings of the timeline block: the record whose comments, events and field changes it
// shows, which of the three it shows, whether people can write in it, and how many entries show
// at first and with each "Load more".
import { z } from 'zod';
import { textMap } from '../figure/settings.ts';
import { labelOf, recordOperandSchema, UUID } from '../form/settings.ts';

const label = labelOf('timeline');

export const timelineSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  recordId: recordOperandSchema(label).meta(
    label('recordId', 'Record id', { 'x-widget': 'operand' }),
  ),
  title: textMap.optional().meta(label('title', 'Title')),
  comments: z.boolean().default(true).meta(label('comments', 'Show comments')),
  changes: z.boolean().default(true).meta(label('changes', 'Show field changes')),
  events: z.boolean().default(true).meta(label('events', 'Show events')),
  compose: z.boolean().default(true).meta(label('compose', 'People can write comments')),
  pageSize: z.number().int().min(5).max(50).default(25).meta(label('pageSize', 'Entries shown')),
});

export type TimelineSettings = z.infer<typeof timelineSettings>;
