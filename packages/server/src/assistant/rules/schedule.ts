// The rows of `schedule` (packages/api-contract/src/contract/schedule.ts).
// Booking and cancelling take or give back a time with a customer.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, rowsGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';
import type { CardOf, CardRow } from './types.ts';

type Schedule = TenantContract['schedule'];

const DAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
const isHours = (value: unknown): value is { open: string; close: string } => {
  const { open, close, ...more } = (value ?? {}) as Record<string, unknown>;
  return typeof open === 'string' && typeof close === 'string' && Object.keys(more).length === 0;
};

/** One row per day with its opening hours; whatever else is in the rules follows by its name. */
const hoursCard: CardOf = async (_ctx, input, tools) => {
  const { weekly, maxPerDay } =
    (input as { rules?: { weekly?: Record<string, unknown>; maxPerDay?: unknown } }).rules ?? {};
  const rows: CardRow[] = [];
  const used: string[] = [];
  for (const day of DAYS) {
    const hours = weekly?.[day];
    if (!Array.isArray(hours) || !hours.every(isHours)) continue;
    const value = hours.map(({ open, close }) => `${open}–${close}`);
    rows.push({ labelKey: `assistant:card.${day}`, value });
    used.push(`rules.weekly.${day}`);
  }
  if (maxPerDay === null) {
    rows.push({ labelKey: 'assistant:card.maxPerDay', value: tools.own('unlimited') });
    used.push('rules.maxPerDay');
  }
  return { rows, used };
};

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
    ids: { slotId: 'slot' },
  },
  cancel: {
    class: 'always',
    about: 'Cancels a booking and frees its time again.',
    words: ['appointment', 'booking', 'calendar'],
    repeat: 'command',
    ids: { bookingId: 'booking' },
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
    card: hoursCard,
  },
  'calendars.disconnect': {
    class: 'always',
    about: 'Disconnects the Google or Microsoft calendar; its busy times no longer count.',
    words: ['outlook', 'gmail', 'integration', 'remove'],
    repeat: 'safe',
  },
  // It calls Google or Microsoft, which writes: the record of the call, and a new token at times.
  'calendars.list': {
    class: 'always',
    about: 'Shows the connected Google or Microsoft calendar and asks it for its calendars.',
    words: ['outlook', 'gmail', 'integration', 'busy'],
    repeat: 'once',
  },
  'calendars.choose': {
    class: 'never',
    why: 'It takes the id a calendar has outside, which a person can judge only in the list of names.',
  },
  'calendars.connect': {
    class: 'never',
    why: 'It gives a sign-in link that works by itself.',
    page: '/settings/connections',
  },
  // After a call that was cut off, a second one makes a second subscription at Calendly.
  'calendly.connect': {
    class: 'always',
    about: 'Connects Calendly to the workspace through a Calendly connection made before.',
    words: ['calendar', 'integration'],
    repeat: 'once',
    ids: { connectionId: 'connection' },
  },
  'calendly.disconnect': {
    class: 'always',
    about: 'Disconnects Calendly; its bookings no longer arrive.',
    words: ['calendar', 'integration', 'remove'],
    repeat: 'safe',
  },
});
