// The rows of `schedule` (packages/api-contract/src/contract/schedule.ts).
// Booking and cancelling take or give back a time with a customer.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, rowsGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type Schedule = TenantContract['schedule'];

defineRules('schedule', {
  'bookings.upcoming': {
    class: 'read',
    about: 'Lists the next meetings booked, by start time.',
    words: ['meetings', 'calendar', 'appointments'],
    grounds: groundsOf<Schedule['bookings']['upcoming']>((output) => rowsGrounds(output.rows)),
  },
  'settings.get': {
    class: 'read',
    about:
      'Shows the meeting hours and rules, whether scheduling is set up and whether Calendly is connected.',
    words: ['calendar', 'opening hours', 'availability'],
    grounds: 'none',
  },
  // The free times come from the bookings, which the output does not name.
  slots: {
    class: 'read',
    about: 'Lists the free times that can be booked. Use it before booking a meeting.',
    words: ['availability', 'calendar', 'appointment'],
    grounds: 'overflow',
  },
  book: {
    class: 'always',
    about: 'Books a free time for a customer. Take the time from the list of free times.',
    words: ['appointment', 'schedule', 'calendar'],
    repeat: 'command',
  },
  cancel: {
    class: 'always',
    about: 'Cancels a booking and frees its time again.',
    words: ['appointment', 'booking', 'calendar'],
    repeat: 'command',
  },
  // Every bind counts the version of the settings up.
  'settings.bind': {
    class: 'always',
    about: 'Connects scheduling to the published booking record type.',
    words: ['calendar', 'activate', 'setup'],
    repeat: 'once',
  },
  'settings.set': {
    class: 'always',
    about: 'Replaces the meeting hours and rules. Read the current settings first.',
    words: ['calendar', 'opening hours', 'availability'],
    repeat: 'safe',
  },
  // After a call that was cut off, a second one makes a second subscription at Calendly.
  'calendly.connect': {
    class: 'always',
    about: 'Connects Calendly to the workspace through a Calendly connection made before.',
    words: ['calendar', 'integration'],
    repeat: 'once',
  },
  'calendly.disconnect': {
    class: 'always',
    about: 'Disconnects Calendly; its bookings no longer arrive.',
    words: ['calendar', 'integration', 'remove'],
    repeat: 'safe',
  },
});
