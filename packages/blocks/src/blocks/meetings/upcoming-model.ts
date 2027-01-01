// Pure rules of the block `meetings` (TUI17, QU17.20): what a booking row says, the days of the
// list, the times of a meeting and the addresses that reach a customer. Days are those of the
// zone given, never the machine's.
import type { RecordRow } from '@erp/records/model';
import { dayInZone, inMillis } from '../../meetings/zones.ts';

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

type MeetingStatus = 'held' | 'confirmed' | 'cancelled';
type MeetingOrigin = 'member' | 'ai' | 'calendly';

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

interface MeetingDay<T> {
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

/** Whether the meeting has ended; false when its end cannot be read. */
export const isOver = ({ endsAt }: Pick<Meeting, 'endsAt'>, now: number = Date.now()): boolean =>
  Date.parse(inMillis(endsAt)) <= now;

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
