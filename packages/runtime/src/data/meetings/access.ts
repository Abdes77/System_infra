// What the members of `meetings` do (TUI17, `../meetings.ts`), in a chunk of its own. Polling, ids
// and what is kept in memory are those of `../live/`; only the coming meetings are polled. The
// cache keys are not under `records`: the device copy never stores what is read here.
import {
  type KeyedType,
  keyedType,
  type MeetingBookResult,
  type MeetingForm,
  type MeetingInput,
  type MeetingSlot,
  type MeetingsAccess,
  usePageScope,
} from '@erp/blocks';
import { addDays, fromLocal, localDate } from '@erp/formula/dates';
import type { RecordRow } from '@erp/records/model';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { AHEAD, type AheadInput } from '../ahead.ts';
import { markFresh, type OwnCache } from '../cache.ts';
import { meetingsBookingKey, meetingsFreeKey, meetingsUpcomingKey, typeKey } from '../keys.ts';
import { type Attempt, asked, attemptFor, once, type Refusal, repeated } from '../live/attempts.ts';
import { askBeforeLeaving, FORM } from '../live/leaving.ts';
import { memoryOf, useMemory } from '../live/memory.ts';
import {
  feedNames,
  orForget,
  QUIET,
  takesAway,
  useFeedChange,
  useNewestPage,
} from '../live/newest-page.ts';
import type { ScheduleApi } from '../meetings.ts';
import { askFor } from '../own.ts';

type MeetingsMembers = Omit<MeetingsAccess, 'timeZoneOfMember' | 'mayCustomize'> & {
  /** Reads the coming meetings and the zone ahead of their drawing; never rejects. */
  readUpcoming(staleTime: number): Promise<void>;
};

/** The most rows `schedule.bookings.upcoming` gives; it has no cursor. */
const MEETINGS_UPCOMING_LIMIT = 100;
/** The local days of one span of free times: the most `schedule.slots` gives at once. */
const MEETINGS_SPAN_DAYS = 31;
/** After this many days in a row without a free time no further span is asked for. */
const MEETINGS_ENDED_DAYS = 180;

/** After one of these what the member saw as free is not: the free times are read again. */
const STALE_TIMES: ReadonlySet<string> = new Set([
  'schedule_slot_taken',
  'schedule_slot_unavailable',
  'schedule_day_full',
]);
const NOT_SET_UP: ReadonlySet<string> = new Set(['schedule_not_bound', 'schedule_binding_stale']);

/**
 * Whether a refusal of a repeat says that the call before booked nothing either. The server answers
 * these after it has looked for the `commandId`; every other one (not set up, `RATE_LIMITED`, a
 * session that ended, `NOT_FOUND` for a booking the member may not read) says nothing about it.
 */
const saysNotBooked = ({ code, refusal }: Refusal): boolean =>
  STALE_TIMES.has(refusal) ||
  code === 'FORBIDDEN' ||
  (code === 'VALIDATION' && !NOT_SET_UP.has(refusal));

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
/** The bookings that are under way or got no answer. */
const PRESSED = 'meetings.pressed';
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

/** For the free times: without a connection a read fails at once instead of waiting for one. */
const AT_ONCE = { networkMode: 'always', refetchOnReconnect: true, ...QUIET } as const;

export function createMeetingsMembers(
  input: AheadInput & { schedule: ScheduleApi; cache: OwnCache },
): MeetingsMembers {
  const { api, client, cache, tenantId, userId, schedule } = input;
  /** What a press asks for: for this member, and for nobody after them. */
  const ask = askFor(cache);
  const memory = memoryOf(client, tenantId, userId);

  /** As the hook drawn last found it: a write is no hook and cannot ask the page. */
  let type: KeyedType | null = null;
  /** The id of the booking type; undefined when the member may not see it. */
  const useTypeId = (): string | undefined => {
    const { recordTypes } = usePageScope();
    type = keyedType(recordTypes, 'schedule_booking', [], ['status']);
    return type?.typeId;
  };
  const isCancelled = (row: RecordRow): boolean =>
    row.values[type?.field('status') ?? ''] === 'cancelled';

  // ---------- the business's zone ----------

  const noteZone = (timeZone: string): void => {
    if (memory.get<Zone>(ZONE)?.timeZone !== timeZone) memory.set<Zone>(ZONE, { timeZone });
  };
  /**
   * Only `slots` names the zone, so it is asked once, for one day, and kept. After a failed call it
   * is asked again when a page of the meetings is opened next, not by the page that was told so.
   * All who ask at once get the one answer.
   */
  const askZone = (): Promise<void> => {
    memory.set<Zone>(ZONE, { timeZone: undefined });
    return once(client, `zone ${tenantId} ${userId}`, () =>
      schedule.slots({ days: 1 }).then(
        (answer) => noteZone(answer.timeZone),
        () => {
          if (!memory.get<Zone>(ZONE)?.timeZone) memory.set<Zone>(ZONE, { timeZone: null });
        },
      ),
    );
  };
  function useZone(): Zone['timeZone'] {
    const zone = useMemory<Zone>(memory, ZONE);
    useEffect(() => {
      if (memory.get<Zone>(ZONE)?.timeZone === null) void askZone();
    }, []);
    useEffect(() => {
      if (!memory.get<Zone>(ZONE)) void askZone();
    }, [zone]);
    return zone?.timeZone;
  }

  // ---------- after a write ----------

  const upcomingKey = meetingsUpcomingKey(tenantId, userId);
  const bookingKey = meetingsBookingKey(tenantId, userId);
  const freeKey = meetingsFreeKey(tenantId, userId);
  const readUpcoming = async (signal: AbortSignal): Promise<RecordRow[]> => {
    const answer = await orForget(client, [upcomingKey], signal, () =>
      asked(() => schedule.bookings.upcoming({ limit: MEETINGS_UPCOMING_LIMIT })),
    );
    return answer.rows as RecordRow[];
  };
  const rereadBookings = async () => {
    // A first read under way may know nothing of the write, and an invalidation leaves it alone.
    await client.cancelQueries({ queryKey: upcomingKey });
    await Promise.all([
      client.invalidateQueries({ queryKey: upcomingKey }),
      client.invalidateQueries({ queryKey: bookingKey }),
    ]);
  };
  /** Only a drawer that is open reads now; a closed one when it is opened. */
  const rereadFree = () => client.invalidateQueries({ queryKey: freeKey });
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
  const moreKey = [...freeKey, 'more'];
  const loadedSpans = (): Span[] => client.getQueryData<Span[]>(freeKey) ?? NO_SPANS;
  /** As many spans as are loaded, also one grown meanwhile, and at least one; from now on. */
  const readSpans = async (signal: AbortSignal): Promise<Span[]> => {
    const spans = [await readSpan(null)];
    let from = nextFrom(spans[0] as Span);
    while (from && spans.length < loadedSpans().length && !signal.aborted) {
      const span = await readSpan(from);
      spans.push(span);
      from = nextFrom(span);
    }
    return spans;
  };
  /** One span more, read once for all who ask at once; false when no further day exists. */
  const oneMore = {
    queryKey: moreKey,
    ...AT_ONCE,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<boolean> => {
      const before = loadedSpans();
      const last = before.at(-1);
      const from = last && nextFrom(last);
      if (!from) return false;
      const span = await orForget(client, [freeKey], signal, () => readSpan(from));
      // Not when the spans were read anew meanwhile: the caller asks again.
      if (loadedSpans() === before) client.setQueryData<Span[]>(freeKey, [...before, span]);
      return true;
    },
  };
  const readMore = () => client.fetchQuery(oneMore);

  // ---------- booking ----------

  const pressed = () => memory.get<Attempt<MeetingInput>[]>(PRESSED) ?? [];
  const setPressed = (attempts: Attempt<MeetingInput>[]): void =>
    memory.set(PRESSED, attempts.length > 0 ? attempts : undefined);
  const isKept = (commandId: string): boolean => pressed().some((a) => a.commandId === commandId);
  const forget = (commandId: string): void => {
    if (isKept(commandId)) setPressed(pressed().filter((a) => a.commandId !== commandId));
  };

  /** `earlier`: a press before this one got no answer. */
  const send = async (
    { commandId, input: meeting }: Attempt<MeetingInput>,
    earlier: boolean,
  ): Promise<MeetingBookResult> => {
    // Whether a call before may have booked.
    let unsure = earlier;
    for (let again = false; ; again = true) {
      try {
        const row = await repeated(
          () => ask(() => schedule.book({ ...meeting, commandId }) as Promise<RecordRow>),
          () => {
            unsure = true;
            // Signed out meanwhile: nothing of the member before is booked under the next one.
            return isKept(commandId);
          },
        );
        forget(commandId);
        changed(row.typeId);
        // Booked by the press before and cancelled since: this press is for a new one.
        if (earlier && isCancelled(row))
          return cache.mine() ? book(meeting) : { result: 'unknown' };
        return { result: 'booked', row };
      } catch (error) {
        const refusal = error as Refusal;
        // Given up for the member before: whether it was booked is not known here.
        if (!cache.mine()) return { result: 'unknown' };
        // The time may be taken by this very booking, stored by the call before while this one
        // looked: asked once more, the server finds it.
        const maybeOwn = unsure && refusal.refusal === 'schedule_slot_unavailable';
        if (maybeOwn && !again && isKept(commandId)) continue;
        if (refusal.noAnswer || (unsure && !saysNotBooked(refusal))) {
          // The member sees in the list whether it was booked.
          void rereadBookings();
          return { result: 'unknown' };
        }
        forget(commandId);
        if (STALE_TIMES.has(refusal.refusal)) await rereadFree();
        return { result: 'refused', error: refusal };
      }
    }
  };
  /** An unchanged input without an answer is the same booking, whatever was booked meanwhile. */
  const book = (meeting: MeetingInput): Promise<MeetingBookResult> => {
    const kept = pressed();
    const earlier = kept.find((a) => attemptFor(a, meeting) === a);
    const attempt = earlier ?? attemptFor(undefined, meeting);
    // Kept before it is sent: a second press meanwhile is the same one.
    if (!earlier) setPressed([...kept, attempt]);
    return once(client, `book ${attempt.commandId}`, () => send(attempt, earlier !== undefined));
  };

  return {
    async readUpcoming(staleTime) {
      const kept = memory.get<Zone>(ZONE);
      // Also one that a pointer asked for just before: the block draws nothing without it.
      const zone = kept && kept.timeZone !== undefined ? undefined : askZone();
      const read = client.prefetchQuery({
        queryKey: upcomingKey,
        queryFn: ({ signal }) => readUpcoming(signal),
        staleTime,
        ...AHEAD,
      });
      await zone;
      if (client.getQueryData(upcomingKey) === undefined) await read;
    },

    useUpcoming() {
      const typeId = useTypeId();
      const zone = useZone();
      const query = useNewestPage<RecordRow[]>({
        tenantId,
        queryKey: upcomingKey,
        read: readUpcoming,
        typeIds: [typeId],
      });
      const error = query.error as Refusal | null;
      const data = takesAway(error) ? undefined : query.data;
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
      const queryKey = [...bookingKey, bookingId];
      const query = useQuery<RecordRow | null>({
        queryKey,
        queryFn: ({ signal }) =>
          orForget(client, [queryKey], signal, () =>
            asked(
              () =>
                api.records.get({
                  typeId: typeId as string,
                  id: bookingId as string,
                }) as Promise<RecordRow | null>,
            ),
          ),
        enabled: reads,
        ...QUIET,
      });
      useFeedChange(
        tenantId,
        (answer) => reads && feedNames(answer, typeId, [bookingId]),
        () => void query.refetch(),
      );
      const error = query.error as Refusal | null;
      const data = reads && !takesAway(error) ? query.data : undefined;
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
        loading: query.isFetching,
        error: reads ? error : null,
        refetch: () => {
          if (reads) void query.refetch({ cancelRefetch: false });
        },
      };
    },

    useFreeTimes(open) {
      const query = useQuery<Span[]>({
        queryKey: freeKey,
        queryFn: ({ signal }) => orForget(client, [freeKey], signal, () => readSpans(signal)),
        enabled: open,
        ...AT_ONCE,
      });
      // Never read by itself: it says whether a further span is being read, or why one was not.
      const more = useQuery({ ...oneMore, enabled: false });
      // What went wrong with a further span is over when all were read anew since.
      const failed = more.errorUpdatedAt >= query.dataUpdatedAt ? more.error : null;
      const error = (query.error ?? failed) as Refusal | null;
      const data = takesAway(error) ? undefined : query.data;
      const spans = data ?? NO_SPANS;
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
        status: data ? 'success' : error ? 'error' : 'pending',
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
      const name = FORM + key;
      const form = useMemory<MeetingForm>(memory, name) ?? EMPTY_FORM;
      const [patch, clear] = useMemo(
        () => [
          (next: Partial<MeetingForm>) => {
            memory.set<MeetingForm>(name, {
              ...(memory.get<MeetingForm>(name) ?? EMPTY_FORM),
              ...next,
            });
            askBeforeLeaving(client);
          },
          () => memory.set(name, undefined),
        ],
        [name, memory],
      );
      return [form, patch, clear];
    },

    book,

    cancel: (bookingId) =>
      once(client, `cancel ${tenantId} ${userId} ${bookingId}`, async () => {
        try {
          const row = (await asked(() => ask(() => schedule.cancel({ bookingId })))) as RecordRow;
          changed(row.typeId);
          return row;
        } catch (error) {
          const refusal = error as Refusal;
          if (refusal.code === 'NOT_FOUND') await rereadBookings();
          // It may be cancelled, or somebody else changed it.
          else if (refusal.noAnswer || refusal.code === 'CONFLICT') {
            void rereadBookings();
            void rereadFree();
          }
          throw refusal;
        }
      }),
  };
}
