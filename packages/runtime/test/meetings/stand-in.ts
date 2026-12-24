// A schedule in memory behind the client shape of `RuntimeApi` (TUI17), for the tests of the data
// layer and of the blocks: free times in a business's zone, bookings with the ids of
// `templates/crm`, and a known `commandId` that answers the first booking. It answers as the server
// does (`packages/server/src/schedule/{slots,book}.ts`, `procedures/schedule.ts`): the span a read
// covers, the codes of a refusal, what a cancel gives back. The levers make it lose answers, refuse,
// or change under the member's hands. `mountMeetings` draws the hooks without a block.
import { type MeetingsAccess, type PageScope, useMeetings } from '@erp/blocks';
import { addDays, fromLocal, localDate, localParts } from '@erp/formula/dates';
import type { FieldValue, RecordRow } from '@erp/records/model';
import { focusManager, type QueryClient } from '@tanstack/react-query';
import { act, createElement, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createFeedAnswers, type FeedAnswer } from '../../src/data/feed.ts';
// The layer is a chunk of its own: loaded here, so that no test waits for the transform.
import '../../src/data/meetings/access.ts';
import {
  createRuntimeQueryClient,
  type RuntimeApi,
  RuntimeDataProvider,
  type RuntimeExtension,
} from '../../src/index.ts';
import { deferred, FakeApiError, flush, meOf } from '../data/helpers.tsx';
import { type Access, fieldIdOf, templateRecordTypes, typeIdOf } from '../mount-block.tsx';

export const TENANT = 't1';
/** The signed-in member of `meOf`, and a colleague. */
export const MEMBER = 'u1';
export const COLLEAGUE = 'u2';
export const BOOKING_TYPE = typeIdOf('schedule_booking');
export const ALL_FEATURES = ['core', 'schedule.core'] as const;
const MINUTES = 30;
/** The most local days `slots` answers at once. */
const DAYS_MAX = 31;

/** The id of a field of the booking type. */
export const bookingField = (key: string): string => fieldIdOf('schedule_booking', key);

/** The procedures of the stand-in, as the levers and the counter name them. */
export type Procedure =
  | 'records.get'
  | 'schedule.slots'
  | 'schedule.book'
  | 'schedule.cancel'
  | 'schedule.bookings.upcoming';

/** An answer of the change feed that names these changes. */
export const feedAnswer = (over: Partial<FeedAnswer> = {}): FeedAnswer => ({
  cursor: 'c',
  reset: false,
  all: false,
  types: [],
  subjects: [],
  permissionsVersion: 1,
  configVersion: 1,
  pollSeconds: 15,
  ...over,
});
/** One type of a feed answer, with the ids of its changed rows. */
export const changed = (typeId: string, ...ids: string[]): FeedAnswer['types'][number] => ({
  typeId,
  ids,
  partial: false,
});

export interface StandInOptions {
  /** The features `me` answers; `ALL_FEATURES` by default. With `changes.feed` the feed runs. */
  features?: readonly string[];
  grants?: Record<string, boolean>;
  /** The business's zone; `UTC` by default. */
  timeZone?: string;
  /** The local times of day (`HH:mm`) offered every day. */
  times?: readonly string[];
  /** The last bookable day, counted from today; -1: none. */
  maxDaysAhead?: number;
}

interface BookInput {
  slotId: string;
  title: string;
  customer: { name: string; email?: string; phone?: string };
  location?: string;
  notes?: string;
  commandId: string;
}

export interface NewBooking {
  startsAt: string;
  title?: string;
  status?: 'held' | 'confirmed' | 'cancelled';
  source?: 'manual' | 'ai' | 'calendly';
  owner?: string | null;
  /** Further values by field key. */
  values?: Readonly<Record<string, FieldValue>>;
}

const refuse = (code: string, data?: unknown): never => {
  throw new FakeApiError(code, data);
};
const invalid = (path: string, code: string): never =>
  refuse('VALIDATION', { issues: [{ path, code }] });
const iso = (at: number): string => new Date(at).toISOString();
const text = (value: string | { error: unknown }): string => {
  if (typeof value !== 'string') throw new Error('the stand-in was given a bad date or zone');
  return value;
};

export function createStandIn(options: StandInOptions = {}) {
  const features = [...(options.features ?? ALL_FEATURES)];
  const me = { version: 1, user: MEMBER, grants: options.grants ?? {} };
  let timeZone = options.timeZone ?? 'UTC';
  const times = options.times ?? ['09:00', '10:00', '15:00'];
  const maxDaysAhead = options.maxDaysAhead ?? 400;
  const bookings = new Map<string, RecordRow>();
  /** The booking a `commandId` made: the first attempt, for ever. */
  const commands = new Map<string, string>();
  /** Local days (inclusive) on which nothing is offered. */
  const closed: { from: string; to: string }[] = [];
  const hidden = new Set<string>();
  const calls: { procedure: Procedure; input: unknown; at: number }[] = [];
  /** The rights the server decides by. */
  const rights = { book: true, cancel: true };
  let bound = true;
  let race = false;

  let last = 0;
  const id = (): string => `0190a2c4-0000-7000-8000-d0${(++last).toString(16).padStart(10, '0')}`;

  // ---------- bookings ----------

  const value = (row: RecordRow, key: string): string =>
    String(row.values[bookingField(key)] ?? '');
  const isBusy = (row: RecordRow): boolean => value(row, 'status') !== 'cancelled';
  const add = (booking: NewBooking): RecordRow => {
    const now = iso(Date.now());
    const values: Record<string, FieldValue> = {
      [bookingField('title')]: booking.title ?? 'Meeting',
      [bookingField('starts_at')]: booking.startsAt,
      [bookingField('ends_at')]: iso(Date.parse(booking.startsAt) + MINUTES * 60_000),
      [bookingField('status')]: booking.status ?? 'confirmed',
      [bookingField('source')]: booking.source ?? 'manual',
    };
    for (const [key, given] of Object.entries(booking.values ?? {})) {
      values[bookingField(key)] = given;
    }
    const owner = booking.owner === undefined ? MEMBER : booking.owner;
    const row: RecordRow = {
      id: id(),
      typeId: BOOKING_TYPE,
      ownerId: owner,
      createdAt: now,
      createdBy: owner,
      updatedAt: now,
      updatedBy: owner,
      version: 1,
      values,
    };
    bookings.set(row.id, row);
    return row;
  };

  // ---------- free times ----------

  /** The offered times from `from` on, of `days` local days, as the server counts them. */
  const offered = (from: number, days: number) => {
    const first = text(localDate(iso(from), timeZone));
    const lastBookable = text(
      addDays(text(localDate(iso(Date.now()), timeZone)), Math.max(maxDaysAhead, 0)),
    );
    const slots: { id: string; startsAt: string; endsAt: string }[] = [];
    if (maxDaysAhead < 0) return slots;
    for (let n = 0; n < days; n += 1) {
      const day = text(addDays(first, n));
      if (day > lastBookable) break;
      if (closed.some((c) => day >= c.from && day <= c.to)) continue;
      for (const time of times) {
        const [hour, minute] = time.split(':').map(Number) as [number, number];
        const startsAt = text(fromLocal(day, hour, minute, timeZone));
        const start = Date.parse(startsAt);
        // A time the clocks skip that day is not offered.
        const local = localParts(startsAt, timeZone);
        if ('error' in local || local.hour !== hour || local.minute !== minute) continue;
        const end = start + MINUTES * 60_000;
        if (start < from || start < Date.now()) continue;
        const busy = [...bookings.values()].some(
          (b) =>
            isBusy(b) &&
            Date.parse(value(b, 'starts_at')) < end &&
            Date.parse(value(b, 'ends_at')) > start,
        );
        if (!busy) slots.push({ id: `slot-${startsAt}`, startsAt, endsAt: iso(end) });
      }
    }
    return slots;
  };

  // ---------- the levers of an answer ----------

  type Lever =
    | { do: 'lose' }
    | { do: 'fail' }
    | { do: 'refuse'; code: string; data: unknown }
    | { do: 'hold'; until: Promise<void> };
  const levers = new Map<Procedure, Lever[]>();
  const pull = (procedure: Procedure, lever: Lever): void =>
    void levers.set(procedure, [...(levers.get(procedure) ?? []), lever]);

  /** A procedure of the client: counted, and under its next lever. */
  const procedure =
    <I, O>(name: Procedure, run: (input: I) => O) =>
    async (input: I): Promise<O> => {
      calls.push({ procedure: name, input: structuredClone(input), at: Date.now() });
      const [lever, ...rest] = levers.get(name) ?? [];
      levers.set(name, rest);
      if (lever?.do === 'refuse') return refuse(lever.code, lever.data);
      if (lever?.do === 'hold') await lever.until;
      const answer = structuredClone(run(input));
      // The effect stands; only its answer is gone.
      if (lever?.do === 'lose') throw new TypeError('Failed to fetch');
      if (lever?.do === 'fail') return refuse('INTERNAL_SERVER_ERROR');
      return answer;
    };
  const boundOnly = (): void => {
    if (!bound) invalid('schedule', 'schedule_not_bound');
  };

  // ---------- the procedures ----------

  const slots = (input: { from?: string; days?: number }) => {
    boundOnly();
    const from = input.from === undefined ? Date.now() : Date.parse(input.from);
    if (Number.isNaN(from)) return invalid('from', 'invalid_date');
    const days = input.days ?? maxDaysAhead + 1;
    if (input.days !== undefined && (days < 1 || days > DAYS_MAX)) {
      return invalid('days', 'too_big');
    }
    return { timeZone, slots: offered(from, days) };
  };

  const book = (input: BookInput): RecordRow => {
    boundOnly();
    const first = commands.get(input.commandId);
    // Through the caller's rights, as it is now: also cancelled since.
    if (first !== undefined) return readable(first) ?? refuse('NOT_FOUND');
    const start = input.slotId.slice('slot-'.length);
    // Only the day of the time is looked at.
    const free =
      !Number.isNaN(Date.parse(start)) &&
      offered(Date.parse(start), 1).some((s) => s.id === input.slotId);
    if (!free) return invalid('slotId', 'schedule_slot_unavailable');
    if (race) {
      race = false;
      add({ startsAt: start, owner: COLLEAGUE });
      return refuse('CONFLICT', { reason: 'schedule_slot_taken' });
    }
    if (!rights.book) return refuse('FORBIDDEN');
    if (input.title.trim() === '') return invalid(bookingField('title'), 'required');
    if (input.customer.name.trim() === '')
      return invalid(bookingField('customer_name'), 'required');
    const { email, phone } = input.customer;
    const row = add({
      startsAt: start,
      title: input.title,
      values: {
        customer_name: input.customer.name,
        ...(email === undefined ? {} : { customer_email: email }),
        ...(phone === undefined ? {} : { customer_phone: phone }),
        ...(input.location === undefined ? {} : { location: input.location }),
        ...(input.notes === undefined ? {} : { notes: input.notes }),
      },
    });
    commands.set(input.commandId, row.id);
    return row;
  };

  const readable = (bookingId: string): RecordRow | null =>
    hidden.has(bookingId) ? null : (bookings.get(bookingId) ?? null);

  const cancel = (input: { bookingId: string }): RecordRow => {
    boundOnly();
    const row = readable(input.bookingId) ?? refuse('NOT_FOUND');
    if (value(row, 'status') === 'cancelled') return row;
    if (!rights.cancel) return refuse('FORBIDDEN');
    const next = {
      ...row,
      version: row.version + 1,
      updatedAt: iso(Date.now()),
      values: { ...row.values, [bookingField('status')]: 'cancelled' },
    };
    bookings.set(row.id, next);
    return next;
  };

  const upcoming = (input: { limit?: number }) => {
    boundOnly();
    const rows = [...bookings.values()]
      .filter((b) => !hidden.has(b.id) && isBusy(b))
      .filter((b) => Date.parse(value(b, 'starts_at')) >= Date.now())
      .sort((a, b) => Date.parse(value(a, 'starts_at')) - Date.parse(value(b, 'starts_at')))
      .slice(0, Math.min(input.limit ?? 20, 100));
    return { rows };
  };

  const api = {
    me: {
      get: async () => ({
        ...meOf({ user: me.user }),
        features,
        grants: me.grants,
        permissionsVersion: me.version,
      }),
    },
    records: {
      get: procedure('records.get', (input: { typeId: string; id: string }) =>
        input.typeId === BOOKING_TYPE ? readable(input.id) : null,
      ),
      list: async () => ({
        rows: [...bookings.values()].filter((b) => !hidden.has(b.id)),
        nextCursor: null,
      }),
      totals: async () => ({ groups: [], truncated: false }),
      labels: async () => ({}),
    },
    people: {
      list: async (input: { ids?: string[]; query?: string }) => ({
        people: [
          { id: MEMBER, name: 'A' },
          { id: COLLEAGUE, name: 'Bea' },
        ].filter((p) =>
          input.ids
            ? input.ids.includes(p.id)
            : p.name.toLowerCase().startsWith((input.query ?? '').toLowerCase()),
        ),
      }),
    },
    // The feed of the provider finds nothing; a change comes by the lever `feed`.
    changes: { since: async () => feedAnswer({ permissionsVersion: me.version }) },
    schedule: {
      slots: procedure('schedule.slots', slots),
      book: procedure('schedule.book', book),
      cancel: procedure('schedule.cancel', cancel),
      bookings: { upcoming: procedure('schedule.bookings.upcoming', upcoming) },
    },
  };

  const feeds = new WeakMap<QueryClient, ReturnType<typeof createFeedAnswers>>();

  return {
    api: api as unknown as RuntimeApi,
    features,
    calls,
    rights,
    /** Calls of `procedure`, or of all, since the last `forget`. */
    count: (name?: Procedure): number =>
      name ? calls.filter((c) => c.procedure === name).length : calls.length,
    /** The calls by procedure. */
    counts: (): Partial<Record<Procedure, number>> => {
      const found: Partial<Record<Procedure, number>> = {};
      for (const c of calls) found[c.procedure] = (found[c.procedure] ?? 0) + 1;
      return found;
    },
    /** The inputs of the calls of `procedure`. */
    inputs: <T = Record<string, unknown>>(name: Procedure): T[] =>
      calls.filter((c) => c.procedure === name).map((c) => c.input as T),
    forget: (): void => void calls.splice(0),

    // What is there.
    add,
    /** `n` confirmed meetings, an hour apart, from tomorrow on. */
    addMany(n: number): void {
      for (let k = 0; k < n; k += 1) {
        add({ startsAt: iso(Date.now() + (24 + k) * 3_600_000), title: `Meeting ${k}` });
      }
    },
    booking: (bookingId: string) => bookings.get(bookingId),
    bookings: () => [...bookings.values()],

    // The levers of an answer.
    /** The next call takes effect and its answer never comes. */
    loseNext: (name: Procedure): void => pull(name, { do: 'lose' }),
    /** The next call takes effect and is answered 500. */
    failNext: (name: Procedure): void => pull(name, { do: 'fail' }),
    /** The next call is refused, without effect. */
    refuseNext: (name: Procedure, code: string, data?: unknown): void =>
      pull(name, { do: 'refuse', code, data }),
    /** The same for a `VALIDATION` with one issue. */
    invalidNext: (name: Procedure, path: string, code: string): void =>
      pull(name, { do: 'refuse', code: 'VALIDATION', data: { issues: [{ path, code }] } }),
    /** The next call is answered when the function given back is called. */
    holdNext(name: Procedure): () => void {
      const gate = deferred<void>();
      pull(name, { do: 'hold', until: gate.promise });
      return () => gate.resolve();
    },

    // What others do.
    /** A colleague books the time: it is not offered any more (`schedule_slot_unavailable`). */
    takeSlot(slotId: string): void {
      add({ startsAt: slotId.slice('slot-'.length), owner: COLLEAGUE });
    },
    /** A colleague books the time while the next `book` runs: `schedule_slot_taken`. */
    takeDuringNextBook(): void {
      race = true;
    },
    /** Nothing is offered from day `from` to day `to` (`YYYY-MM-DD`, both included). */
    closeDays(from: string, to: string): void {
      closed.push({ from, to });
    },
    setZone(zone: string): void {
      timeZone = zone;
    },
    /** The member may not read the booking any more. */
    hide(bookingId: string): void {
      hidden.add(bookingId);
    },
    /** The schedule is not set up: every call answers `schedule_not_bound`. */
    unbind(value = true): void {
      bound = !value;
    },
    /** The member's rights changed: `me` answers another `permissionsVersion`. */
    newRights(): void {
      me.version += 1;
    },

    /** Another member is signed in, with the same `permissionsVersion`: `me` names them next. */
    signIn(userId: string): void {
      me.user = userId;
    },

    /**
     * An answer of the change feed arrives in `client`, as the provider's own feed applies one.
     * Without `over` it names nothing.
     */
    feed(client: QueryClient, over: Partial<FeedAnswer> = {}): void {
      let answers = feeds.get(client);
      if (!answers) {
        answers = createFeedAnswers({ client, tenantId: TENANT, onVersions() {} });
        feeds.set(client, answers);
      }
      answers.handle(feedAnswer({ permissionsVersion: me.version, ...over }));
    },
  };
}
export type StandIn = ReturnType<typeof createStandIn>;

// ---------- the hooks without a block ----------

export interface MountedMeetings<R> {
  client: QueryClient;
  /** What the hooks gave in the last render. */
  now(): R;
  /** Draws the component again, after what a hook is given has changed. */
  redraw(): Promise<void>;
  unmount(): Promise<void>;
}

/** The hooks of `useMeetings()` in a component of a page. Fake timers must be on. */
export async function mountMeetings<R>(
  standIn: StandIn,
  use: (meetings: MeetingsAccess) => R,
  options: { access?: Access; client?: QueryClient } = {},
): Promise<MountedMeetings<R>> {
  const page: PageScope = {
    pageId: 'page',
    scope: { user: { id: null }, now: '', page: {}, vars: {} },
    recordTypes: templateRecordTypes(options.access),
    setVariable() {},
  };
  const extension: RuntimeExtension = { usePageScope: () => page };
  let last: { value: R } | undefined;
  function Probe(_: { turn: number }) {
    const meetings = useMeetings();
    if (!meetings) throw new Error('the runtime offers no meetings');
    last = { value: use(meetings) };
    return null;
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const client = options.client ?? createRuntimeQueryClient();
  let turn = 0;
  const draw = () =>
    act(async () => {
      root.render(
        createElement(RuntimeDataProvider, {
          api: standIn.api,
          queryClient: client,
          extension,
          children: createElement(Suspense, {
            children: createElement(Probe, { turn: turn++ }),
          }),
        }),
      );
    });
  await draw();
  for (let i = 0; i < 200 && !last; i += 1) await flush();
  if (!last) throw new Error('the meetings were not drawn');
  await flush();
  await flush();
  return {
    client,
    now: () => (last as { value: R }).value,
    redraw: async () => {
      await draw();
      await flush();
    },
    unmount: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

/** The tab is hidden, or back on the screen. */
export const setVisible = (visible: boolean): Promise<void> =>
  act(async () => focusManager.setFocused(visible));
