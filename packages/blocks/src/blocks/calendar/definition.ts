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
  // The month in UTC is what a print reads. The screen reads the days it shows in the browser's zone
  // and the reader's first day of the week, so a prefetch (`env`) of the print's month would be a
  // read nothing uses.
  data: (settings, scope, recordTypes, _views, env) =>
    env ? [] : calendarNeeds(settings, scope, recordTypes),
  events: ['open', 'create'],
  lazyPrint: () => import('./print.ts'),
  component: () => import('./Component.tsx'),
});
