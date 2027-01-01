// The settings of the timeline block: the record whose comments, events and field changes it
// shows, which of the three it shows, whether people can write in it, how many entries show at
// first and with each "Load more", the related records it also shows and its buttons to add one.
import { z } from 'zod';
import { textMap } from '../figure/settings.ts';
import { labelOf, recordOperandSchema, UUID } from '../form/settings.ts';

const label = labelOf('timeline');

export const TIMELINE_MAX_RELATED = 5;
export const TIMELINE_MAX_ADD = 5;

const recordType = (key: string) =>
  z
    .string()
    .regex(UUID)
    .meta(label(key, 'Record type', { 'x-widget': 'recordType' }));

/** A custom field id: system fields are not offered (the `UUID` pattern). */
const customField = z.string().regex(UUID);

/** Records of another type that point at the record, shown at their date. */
export const relatedSource = z.object({
  typeId: recordType('relatedTypeId'),
  fieldId: customField.meta(
    label('relatedFieldId', 'Field that points at the record', {
      'x-widget': 'field',
      'x-field-types': ['reference'],
    }),
  ),
  dateFieldId: customField.meta(
    label('relatedDateFieldId', 'Date (date or date-time field)', {
      'x-widget': 'field',
      'x-field-types': ['date', 'dateTime'],
    }),
  ),
  titleFieldId: customField
    .optional()
    .meta(label('relatedTitleFieldId', 'Title', { 'x-widget': 'field' })),
});

/** A button that asks the page to add a record of a type. */
export const addButton = z.object({
  label: textMap.meta(label('addLabel', 'Button label')),
  typeId: recordType('addTypeId'),
  value: z.string().max(200).optional().meta(label('addValue', 'Value given to the action')),
});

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
  related: z
    .array(relatedSource)
    .max(TIMELINE_MAX_RELATED)
    .optional()
    .meta(label('related', 'Related records')),
  add: z.array(addButton).max(TIMELINE_MAX_ADD).optional().meta(label('add', 'Add buttons')),
});

export type TimelineSettings = z.infer<typeof timelineSettings>;
export type RelatedSource = z.infer<typeof relatedSource>;
export type AddButton = z.infer<typeof addButton>;
