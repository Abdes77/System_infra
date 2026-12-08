// The calendar block: records of up to three record types by a date or date-time field, in a
// month, week or agenda view. A click on an entry emits `open`, a click on an empty day `create`.
// The shell loads this file: it imports the settings and the pure query helpers only.
import { defineBlock } from '../../contract.ts';
import { calendarNeeds } from './query.ts';
import { type CalendarSettings, calendarSettings } from './settings.ts';

export const calendarBlock = defineBlock<CalendarSettings>({
  type: 'calendar',
  version: 1,
  feature: 'calendar.view',
  settings: calendarSettings,
  migrate: (settings) => calendarSettings.parse(settings),
  data: calendarNeeds,
  events: ['open', 'create'],
  component: () => import('./Component.tsx'),
});
