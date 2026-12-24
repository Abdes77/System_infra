// Pure rules of the block `meetings` (TUI17, QU17.20): what a booking row says, the days of the
// list, the times of a meeting and the addresses that reach a customer. Days are those of the
// zone given, never the machine's.
import type { RecordRow } from '@erp/records/model';
import { dayInZone, inMillis, sameClock, timeInZone } from '../../meetings/zones.ts';

/** The fields a meeting is drawn without, where the member has them not. */
export const OPTIONAL_KEYS = [
  'customer_name',
  'customer_email',
  'customer_phone',
  'location',
  'notes',
  'assignee',
  'source',
] as const;

export type MeetingStatus = 'held' | 'confirmed' | 'cancelled';
export type MeetingOrigin = 'member' | 'ai' | 'calendly';

export interface Meeting {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: MeetingStatus | null;
  customer: string | null;
  email: string | null;
  phone: string | null;
  place: string | null;
  notes: string | null;
  origin: MeetingOrigin | null;
  /** Whose meeting it is: the assignee, else the owner. */
  personId: string | null;
}

const STATUSES: readonly string[] = ['held', 'confirmed', 'cancelled'];
const ORIGINS: Readonly<Record<string, MeetingOrigin>> = {
  manual: 'member',
  ai: 'ai',
  calendly: 'calendly',
};

/** `field` gives the id of a field key; a field the member may not see gives none. */
export function meetingOf(row: RecordRow, field: (key: string) => string | undefined): Meeting {
  const value = (key: string): string | null => {
    const id = field(key);
    const found = id === undefined ? undefined : row.values[id];
    return typeof found === 'string' && found !== '' ? found : null;
  };
  const status = value('status') ?? '';
  const source = value('source') ?? '';
  return {
    id: row.id,
    title: value('title') ?? '',
    startsAt: value('starts_at') ?? '',
    endsAt: value('ends_at') ?? '',
    status: STATUSES.includes(status) ? (status as MeetingStatus) : null,
    customer: value('customer_name'),
    email: value('customer_email'),
    phone: value('customer_phone'),
    place: value('location'),
    notes: value('notes'),
    origin: Object.hasOwn(ORIGINS, source) ? (ORIGINS[source] as MeetingOrigin) : null,
    // With the assignee hidden the owner could be taken for it: nobody is named then.
    personId: field('assignee') === undefined ? null : (value('assignee') ?? row.ownerId),
  };
}

export interface MeetingDay<T> {
  /** `YYYY-MM-DD` in the zone. */
  day: string;
  meetings: T[];
}

/** The meetings, which come by start, under the day each one starts on. */
export function groupByDay<T extends { startsAt: string }>(
  meetings: readonly T[],
  zone: string,
): MeetingDay<T>[] {
  const days: MeetingDay<T>[] = [];
  for (const meeting of meetings) {
    const day = dayInZone(meeting.startsAt, zone);
    const last = days.at(-1);
    if (last?.day === day) last.meetings.push(meeting);
    else days.push({ day, meetings: [meeting] });
  }
  return days;
}

type Span = Pick<Meeting, 'startsAt' | 'endsAt'>;

const DAY_MS = 86_400_000;
const at = (iso: string): number => Date.parse(inMillis(iso));

/** Whether the meeting has ended; false when its end cannot be read. */
export const isOver = ({ endsAt }: Pick<Meeting, 'endsAt'>, now: number = Date.now()): boolean =>
  at(endsAt) <= now;

/** The date of a day `YYYY-MM-DD`, short. */
const shortDate = (day: string, lang: string): string =>
  new Intl.DateTimeFormat(lang, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));

/** From and to, in the zone; the end with its date from 24 hours on, where a time misleads. */
export function timeRange({ startsAt, endsAt }: Span, zone: string, lang: string): string {
  const from = timeInZone(startsAt, zone, lang);
  const to = timeInZone(endsAt, zone, lang);
  if (to === '') return from;
  const isLong = at(endsAt) - at(startsAt) >= DAY_MS;
  return `${from} – ${isLong ? `${shortDate(dayInZone(endsAt, zone), lang)}, ` : ''}${to}`;
}

/**
 * The member's own from and to, with the date where the meeting starts on another day for them;
 * null where their clock shows the same as the zone's at both ends.
 */
export function ownTime(span: Span, zone: string, memberZone: string, lang: string): string | null {
  const same = (iso: string) => iso === '' || sameClock(zone, memberZone, iso);
  if (same(span.startsAt) && same(span.endsAt)) return null;
  const range = timeRange(span, memberZone, lang);
  const theirs = dayInZone(span.startsAt, memberZone);
  if (theirs === '' || theirs === dayInZone(span.startsAt, zone)) return range;
  return `${shortDate(theirs, lang)}, ${range}`;
}

/**
 * A `mailto:` of one address. What a customer typed is encoded, so it can add no subject, copy or
 * second address; null for what is no address.
 */
export function mailHref(email: string): string | null {
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) return null;
  return `mailto:${encodeURIComponent(email).replaceAll('%40', '@')}`;
}

/** A `tel:` of the digits and signs that are dialled; null without a digit. */
export function telHref(phone: string): string | null {
  const dialled = phone.replace(/[^\d+*#]/g, '');
  return /\d/.test(dialled) ? `tel:${dialled.replaceAll('#', '%23')}` : null;
}
