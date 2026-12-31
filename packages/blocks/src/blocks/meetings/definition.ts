// The coming meetings and the booking of a new one, or one booking (`bookingId`).
import { defineBlock } from '../../contract.ts';
import { type MeetingsSettings, meetingsSettings } from './settings.ts';

export const meetingsBlock = defineBlock<MeetingsSettings>({
  type: 'meetings',
  version: 1,
  feature: 'schedule.core',
  settings: meetingsSettings,
  migrate: (settings) => meetingsSettings.parse(settings),
  data: () => [],
  // With `bookingId` it shows that one booking.
  ahead: ({ bookingId }) => (bookingId ? [] : ['meetings.upcoming']),
  component: () => import('./Component.tsx'),
});
