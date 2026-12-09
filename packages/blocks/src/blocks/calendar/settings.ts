// The settings of the calendar block (docs/design/part-10.md section 4.4): up to three sources,
// each a record type shown by a date or date-time field, the first view, the first day of the
// week and whether entries may be moved. Each property carries the label of the generated
// settings form (`records:calendar.settings.<key>`); the field pickers offer only the field
// types in `x-field-types`.
import { z } from 'zod';
import { expr, textMap } from '../figure/settings.ts';
import { fieldRef, labelOf, UUID } from '../form/settings.ts';

const label = labelOf('calendar');

export const CALENDAR_VIEWS = ['month', 'week', 'agenda'] as const;
export const CALENDAR_WEEK_STARTS = ['locale', 'monday', 'sunday'] as const;
export const CALENDAR_MAX_SOURCES = 3;

/** A custom field id: system fields are not offered (the `UUID` pattern). */
const customField = z.string().regex(UUID);
const DATE_TYPES = ['date', 'dateTime'];

export const calendarSource = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  startFieldId: customField.meta(
    label('startFieldId', 'Start (date or date-time field)', {
      'x-widget': 'field',
      'x-field-types': DATE_TYPES,
    }),
  ),
  endFieldId: customField.optional().meta(
    label('endFieldId', 'End (date or date-time field)', {
      'x-widget': 'field',
      'x-field-types': DATE_TYPES,
    }),
  ),
  titleFieldId: fieldRef.optional().meta(label('titleFieldId', 'Title', { 'x-widget': 'field' })),
  colorFieldId: customField.optional().meta(
    label('colorFieldId', 'Colour (single choice field)', {
      'x-widget': 'field',
      'x-field-types': ['choice'],
    }),
  ),
  filter: expr.optional().meta(label('filter', 'Filter', { 'x-widget': 'expression' })),
});

export const calendarSettings = z.object({
  sources: z
    .array(calendarSource)
    .min(1)
    .max(CALENDAR_MAX_SOURCES)
    .meta(label('sources', 'Sources')),
  view: z.enum(CALENDAR_VIEWS).default('month').meta(label('view', 'View')),
  weekStart: z
    .enum(CALENDAR_WEEK_STARTS)
    .default('locale')
    .meta(label('weekStart', 'First day of the week')),
  allowMove: z.boolean().default(true).meta(label('allowMove', 'Entries may be moved')),
  label: textMap.optional().meta(label('label', 'Label')),
});

export type CalendarSource = z.infer<typeof calendarSource>;
export type CalendarSettings = z.infer<typeof calendarSettings>;
