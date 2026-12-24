// What the members of `meetings` do (TUI17, `../meetings.ts`), in a chunk of its own. Polling, ids
// and what is kept in memory are those of `../live/`; only the coming meetings are polled. The
// cache keys are not under `records`: the device copy never stores what is read here.
import {
  keyedType,
  type MeetingBookResult,
  type MeetingForm,
  type MeetingInput,
  type MeetingRefusal,
  type MeetingSlot,
  type MeetingsAccess,
  usePageScope,
} from '@erp/blocks';
import { addDays, fromLocal, localDate } from '@erp/formula/dates';
import type { RecordRow } from '@erp/records/model';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { markFresh } from '../cache.ts';
import { meetingsBookingKey, meetingsFreeKey, meetingsUpcomingKey, typeKey } from '../keys.ts';
import { type Attempt, asked, attemptFor, toRefusal } from '../live/attempts.ts';
import { memoryOf, useMemory } from '../live/memory.ts';
import { feedNames, QUIET, useFeedChange, useNewestPage } from '../live/newest-page.ts';
import type { MeetingsAccessInput, ScheduleApi } from '../meetings.ts';

type MeetingsMembers = Omit<MeetingsAccess, 'timeZoneOfMember' | 'mayCustomize'>;

/** The most rows `schedule.bookings.upcoming` gives; it has no cursor. */
export const MEETINGS_UPCOMING_LIMIT = 100;
/** The local days of one span of free times: the most `schedule.slots` gives at once. */
export const MEETINGS_SPAN_DAYS = 31;
/** After this many days in a row without a free time no further span is asked for. */
export const MEETINGS_ENDED_DAYS = 180;
/** How often `book` repeats by itself after no answer. */
export const MEETINGS_REPEATS = 2;
const REPEAT_MS = 500;

/** After one of these what the member saw as free is not: the free times are read again. */
const STALE_TIMES: ReadonlySet<string> = new Set([
  'schedule_slot_taken',
  'schedule_slot_unavailable',
  'schedule_day_full',
]);

/** The answer of one `schedule.slots`, with the first local day it was asked for. */
interface Span {
  day: string;
  timeZone: string;
  slots: MeetingSlot[];
}
/** The business's zone: undefined while it is asked, null when the call failed. */
interface Zone {
  timeZone: string | null | undefined;
}
const ZONE = 'meetings.zone';
const ATTEMPT = 'meetings.attempt';
const EMPTY_FORM: MeetingForm = {
  day: null,
  slotId: null,
  title: '',
  name: '',
  email: '',
  phone: '',
  location: '',
  notes: '',
};
const NO_ROWS: RecordRow[] = [];
const NO_SPANS: Span[] = [];

const gone = (error: MeetingRefusal | null): boolean =>
  error?.code === 'NOT_FOUND' || error?.code === 'FORBIDDEN';

/**
 * Local midnight, in the business's zone, of the day after the last one of `span`: the next span
 * starts there, so that it holds that whole day, whatever the time of day now.
 */
function nextFrom(span: Span): string | undefined {
  const day = addDays(span.day, MEETINGS_SPAN_DAYS);
  const from = typeof day === 'string' ? fromLocal(day, 0, 0, span.timeZone) : day;
  return typeof from === 'string' ? from : undefined;
}

/** The last day `span` covers. */
function lastDay(span: Span): string | null {
  const day = addDays(span.day, MEETINGS_SPAN_DAYS - 1);
  return typeof day === 'string' ? day : null;
}

function isEnded(spans: readonly Span[]): boolean {
  let empty = 0;
  for (let i = spans.length - 1; i >= 0 && spans[i]?.slots.length === 0; i -= 1) {
    empty += MEETINGS_SPAN_DAYS;
  }
  return empty >= MEETINGS_ENDED_DAYS;
}

/** The free times of every span, by start, none twice. */
function inTimeOrder(spans: readonly Span[]): MeetingSlot[] {
  const byId = new Map(spans.flatMap((span) => span.slots).map((slot) => [slot.id, slot]));
  return [...byId.values()].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

/** The booking type as the open page has it; undefined when the member may not see it. */
function useTypeId(): string | undefined {
  const { recordTypes } = usePageScope();
  return keyedType(recordTypes, 'schedule_booking', [], [])?.typeId;
}

export function createMeetingsMembers(
  input: MeetingsAccessInput & { schedule: ScheduleApi },
): MeetingsMembers {
  const { api, client, tenantId, userId, schedule } = input;
  const memory = memoryOf(client, tenantId, userId);

  // ---------- the business's zone ----------

  const noteZone = (timeZone: string): void => {
    if (memory.get<Zone>(ZONE)?.timeZone !== timeZone) memory.set<Zone>(ZONE, { timeZone });
  };
  /** Only `slots` names the zone, so it is asked once, for one day, and kept for the page's life. */
  const askZone = (): void => {
    memory.set<Zone>(ZONE, { timeZone: undefined });
    schedule.slots({ days: 1 }).then(
      (answer) => noteZone(answer.timeZone),
      () => {
        if (!memory.get<Zone>(ZONE)?.timeZone) memory.set<Zone>(ZONE, { timeZone: null });
      },
    );
  };
  function useZone(): Zone['timeZone'] {
    const zone = useMemory<Zone>(memory, ZONE);
    useEffect(() => {
      if (!memory.get<Zone>(ZONE)) askZone();
    }, [zone]);
    return zone?.timeZone;
  }

  // ---------- after a write ----------

  const rereadBookings = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: meetingsUpcomingKey(tenantId) }),
      client.invalidateQueries({ queryKey: meetingsBookingKey(tenantId) }),
    ]);
  /** Only a drawer that is open reads now; a closed one when it is opened. */
  const rereadFree = () => client.invalidateQueries({ queryKey: meetingsFreeKey(tenantId) });
  /** A booking was made or cancelled: also the calendar over the records shows it. */
  const changed = (typeId: string): void => {
    void rereadBookings();
    void rereadFree();
    markFresh(client, tenantId, typeId);
    void client.invalidateQueries({ queryKey: typeKey(tenantId, typeId) });
  };

  // ---------- the free times ----------

  const readSpan = async (from: string | null): Promise<Span> => {
    // Taken before the call: at midnight the next span may then overlap by a day, never skip one.
    const asOf = from ?? new Date().toISOString();
    const { timeZone, slots } = await asked(() =>
      schedule.slots({ days: MEETINGS_SPAN_DAYS, ...(from ? { from } : {}) }),
    );
    noteZone(timeZone);
    const day = localDate(asOf, timeZone);
    return { day: typeof day === 'string' ? day : '', timeZone, slots };
  };

  // The spans are one entry, read anew as a whole, and grown by one span behind it. An infinite
  // query would do the same, but its hook in this chunk costs the shell of the app 0.4 kB.
  const freeKey = meetingsFreeKey(tenantId);
  const moreKey = [...freeKey, 'more'];
  const loadedSpans = (): Span[] => client.getQueryData<Span[]>(freeKey) ?? NO_SPANS;
  /** As many spans as are loaded, also one grown meanwhile, and at least one; from now on. */
  const readSpans = async (): Promise<Span[]> => {
    const spans = [await readSpan(null)];
    for (let from = nextFrom(spans[0] as Span); from && spans.length < loadedSpans().length; ) {
      const span = await readSpan(from);
      spans.push(span);
      from = nextFrom(span);
    }
    return spans;
  };
  /** One span more, read once for all who ask at once; false when no further day exists. */
  const oneMore = {
    queryKey: moreKey,
    queryFn: async (): Promise<boolean> => {
      const before = loadedSpans();
      const last = before.at(-1);
      const from = last && nextFrom(last);
      if (!from) return false;
      const span = await readSpan(from);
      // Not when the spans were read anew meanwhile: the caller asks again.
      if (loadedSpans() === before) client.setQueryData<Span[]>(freeKey, [...before, span]);
      return true;
    },
  };
  const readMore = () => client.fetchQuery(oneMore);

  return {
    useUpcoming() {
      const typeId = useTypeId();
      const zone = useZone();
      const query = useNewestPage<RecordRow[]>({
        tenantId,
        queryKey: meetingsUpcomingKey(tenantId),
        read: async () => {
          const answer = await asked(() =>
            schedule.bookings.upcoming({ limit: MEETINGS_UPCOMING_LIMIT }),
          );
          return answer.rows as RecordRow[];
        },
        typeIds: [typeId],
      });
      const error = query.error as MeetingRefusal | null;
      const data = gone(error) ? undefined : query.data;
      // Not before the zone is known or has failed: the times would be shown in another first.
      const status = data && zone !== undefined ? 'success' : error && !data ? 'error' : 'pending';
      const rows = status === 'success' && data ? data : NO_ROWS;
      return {
        status,
        rows,
        timeZone: zone ?? null,
        atLimit: rows.length >= MEETINGS_UPCOMING_LIMIT,
        error,
        refetch: () => void query.refetch({ cancelRefetch: false }),
      };
    },

    useBooking(bookingId) {
      const typeId = useTypeId();
      const zone = useZone();
      const reads = bookingId !== null && typeId !== undefined;
      const query = useQuery<RecordRow | null>({
        queryKey: [...meetingsBookingKey(tenantId), bookingId],
        queryFn: () =>
          asked(
            () =>
              api.records.get({
                typeId: typeId as string,
                id: bookingId as string,
              }) as Promise<RecordRow | null>,
          ),
        enabled: reads,
        ...QUIET,
      });
      useFeedChange(
        tenantId,
        (answer) => reads && feedNames(answer, typeId, [bookingId]),
        () => void query.refetch(),
      );
      const error = query.error as MeetingRefusal | null;
      const data = reads && !gone(error) ? query.data : undefined;
      const status = !reads
        ? 'success'
        : data !== undefined && zone !== undefined
          ? 'success'
          : error && data === undefined
            ? 'error'
            : 'pending';
      return {
        status,
        row: status === 'success' ? (data ?? null) : null,
        timeZone: zone ?? null,
        error: reads ? error : null,
        refetch: () => {
          if (reads) void query.refetch({ cancelRefetch: false });
        },
      };
    },

    useFreeTimes(open) {
      const query = useQuery<Span[]>({
        queryKey: freeKey,
        queryFn: readSpans,
        enabled: open,
        ...QUIET,
      });
      // Never read by itself: it says whether a further span is being read, or why one was not.
      const more = useQuery({ ...oneMore, enabled: false, ...QUIET });
      const error = (query.error ?? more.error) as MeetingRefusal | null;
      const spans = (gone(error) ? undefined : query.data) ?? NO_SPANS;
      const slots = useMemo(() => inTimeOrder(spans), [spans]);
      const last = spans.at(-1);

      // What `showMonth` and `findNext` go by while they read span after span.
      const isOpen = useRef(open);
      isOpen.current = open;
      const isMounted = useRef(true);
      useEffect(() => {
        isMounted.current = true;
        return () => {
          isMounted.current = false;
        };
      }, []);
      const load = async (enough: (spans: readonly Span[]) => boolean): Promise<void> => {
        while (isOpen.current && isMounted.current) {
          const now = loadedSpans();
          if (now.length === 0) {
            if ((await query.refetch({ cancelRefetch: false })).isError) return;
          } else if (enough(now) || isEnded(now) || !(await readMore().catch(() => false))) {
            return;
          }
        }
      };

      return {
        status: gone(error) ? 'error' : query.data ? 'success' : query.status,
        timeZone: last?.timeZone ?? null,
        slots,
        error,
        spanEnd: last ? lastDay(last) : null,
        ended: isEnded(spans),
        loading: query.isFetching || more.isFetching,
        showMonth: (isoDay) =>
          void load((now) => {
            const end = now.at(-1);
            const day = end ? addDays(end.day, MEETINGS_SPAN_DAYS) : null;
            // The first day not loaded is in a later month.
            return typeof day !== 'string' || day.slice(0, 7) > isoDay.slice(0, 7);
          }),
        findNext: async () => {
          await load((now) => now.some((span) => span.slots.length > 0));
          return inTimeOrder(loadedSpans())[0] ?? null;
        },
        reread: () => client.resetQueries({ queryKey: freeKey }),
      };
    },

    useForm(key) {
      const name = `meetings.form.${key}`;
      const form = useMemory<MeetingForm>(memory, name) ?? EMPTY_FORM;
      const [patch, clear] = useMemo(
        () => [
          (next: Partial<MeetingForm>) =>
            memory.set<MeetingForm>(name, {
              ...(memory.get<MeetingForm>(name) ?? EMPTY_FORM),
              ...next,
            }),
          () => memory.set(name, undefined),
        ],
        [name],
      );
      return [form, patch, clear];
    },

    async book(booking): Promise<MeetingBookResult> {
      const attempt = attemptFor(memory.get<Attempt<MeetingInput>>(ATTEMPT), booking);
      // Kept before it is sent: a second press meanwhile sends the same id.
      memory.set(ATTEMPT, attempt);
      const answered = (): void => {
        if (memory.get<Attempt<MeetingInput>>(ATTEMPT)?.commandId === attempt.commandId) {
          memory.set(ATTEMPT, undefined);
        }
      };
      for (let repeats = 0; ; repeats += 1) {
        try {
          const row = (await schedule.book({
            ...attempt.input,
            commandId: attempt.commandId,
          })) as RecordRow;
          answered();
          changed(row.typeId);
          return { result: 'booked', row };
        } catch (error) {
          const refusal = toRefusal(error);
          if (!refusal.noAnswer) {
            answered();
            if (STALE_TIMES.has(refusal.refusal)) await rereadFree();
            return { result: 'refused', error: refusal };
          }
          if (repeats === MEETINGS_REPEATS) {
            // The member sees in the list whether it was booked.
            void rereadBookings();
            return { result: 'unknown' };
          }
          await new Promise((done) => setTimeout(done, REPEAT_MS * 2 ** repeats));
        }
      }
    },

    async cancel(bookingId) {
      try {
        const row = (await asked(() => schedule.cancel({ bookingId }))) as RecordRow;
        changed(row.typeId);
        return row;
      } catch (error) {
        const refusal = error as MeetingRefusal;
        if (refusal.code === 'NOT_FOUND') await rereadBookings();
        else if (refusal.noAnswer) void rereadBookings();
        throw refusal;
      }
    },
  };
}
