// Booking and cancelling a meeting (step TSCHS05; docs/design/part-37.md M3 and 4;
// autobuild/SPEC.md Q37.35). The booking rules are ported from
// https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/scheduling/src/server/bookings.ts (`book`,
// `cancel`): the slot is checked again at booking time, the hold is written under the tenant's
// lock after checking every other active hold (buffers included), and a repeated call never
// books twice. Changes: the platform's record store holds the booking (a record of the bound
// type, ids made first, `commandId`) instead of the source's `bookings` table; the hold is a row
// of `tenant.schedule_holds` written by `writeHold` (holds.ts) in a `commitChange` instead of an
// advisory lock; no conversation, lead, calendar or Calendly link (TSCH2, TSCHS07b); a cancelled
// meeting gives its time back at once.
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
  type ExprNode,
  GET_MANY_IDS_MAX,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  RecordTypeMovingError,
  type ValuesPatch,
} from '@erp/records';
import { findSlot, type Interval, parseSlotId } from '@erp/scheduling';
import type { ScheduleBindings } from './binding.ts';
import {
  HOLD_COLUMNS,
  type HoldCaller,
  type HoldInput,
  type HoldRefusal,
  type HoldRow,
  setHoldState,
  writeHold,
} from './holds.ts';
import { ScheduleBindingError, ScheduleTypeNotBoundError } from './records.ts';
import type { ScheduleSettings } from './settings.ts';
import { BUSY_STATUSES, bookingSpan, scheduleSearch } from './slots.ts';

/** The slot was free when offered but another hold took its time meanwhile: the API's `CONFLICT`. */
export class ScheduleSlotTakenError extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'schedule_slot_taken';
  constructor() {
    super('schedule_slot_taken: another booking holds this time');
    this.name = 'ScheduleSlotTakenError';
  }
}

export interface BookingCustomer {
  name: string;
  email?: string;
  phone?: string;
}

export interface BookSlotInput {
  db: TenantDb;
  /** The caller's store: a member's own store, or the schedule's system store. */
  store: RecordStore;
  bindings: ScheduleBindings;
  settings: Pick<ScheduleSettings, 'rules'>;
  actor: Actor;
  now: Date;
  /** The busy spans of the outside calendar (`readCalendarBusy`): never booked. */
  calendarBusy: readonly Interval[];
  slotId: string;
  customer: BookingCustomer;
  title: string;
  location?: string;
  notes?: string;
  /** Made by the client per booking action; the same id again answers the first booking. */
  commandId: string;
  source: 'manual' | 'ai';
  /**
   * For whom the system books: at most one live future booking per caller; a hold of theirs whose
   * meeting is over by its record is no such booking. Only when the system books (`actor.userId`
   * null); with a user it is a `TypeError`.
   */
  caller?: HoldCaller;
}

const unavailable = () =>
  new ValidationError([{ path: 'slotId', code: 'schedule_slot_unavailable' }]);
/** The error of a hold that `writeHold` refused. */
const refusalError = (code: HoldRefusal): Error =>
  code === 'schedule_slot_taken'
    ? new ScheduleSlotTakenError()
    : new ValidationError([{ path: 'slotId', code }]);
const isCallerBooked = (error: unknown): boolean =>
  error instanceof ValidationError && error.issues[0]?.code === 'schedule_caller_booked';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The store refused the record write: the hold is released and the refusal thrown unchanged. */
const isRefusal = (error: unknown): boolean =>
  error instanceof ForbiddenError ||
  error instanceof ValidationError ||
  error instanceof NotFoundError ||
  error instanceof ScheduleTypeNotBoundError;

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505';

/** The hold a command of this user (or of the system: `created_by` null) wrote, if any. */
export async function holdOfCommand(
  db: TenantDb,
  createdBy: string | null,
  commandId: string,
): Promise<HoldRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<HoldRow>(
      `select ${HOLD_COLUMNS} from tenant.schedule_holds
        where tenant_id = $1::uuid and created_by is not distinct from $2::uuid
          and command_id = $3::uuid`,
      [tx.tenantId, createdBy, commandId],
    ),
  );
  return row ?? null;
}

/** The values of the booking record. */
function bookingValues(input: BookSlotInput, startsAt: Date, endsAt: Date): ValuesPatch {
  const f = input.bindings.schedule_booking.fields;
  const values: ValuesPatch = {
    [f.title]: input.title,
    [f.starts_at]: startsAt.toISOString(),
    [f.ends_at]: endsAt.toISOString(),
    [f.status]: 'confirmed',
    [f.customer_name]: input.customer.name,
    [f.source]: input.source,
  };
  if (input.customer.email !== undefined) values[f.customer_email] = input.customer.email;
  if (input.customer.phone !== undefined) values[f.customer_phone] = input.customer.phone;
  if (input.location !== undefined) values[f.location] = input.location;
  if (input.notes !== undefined) values[f.notes] = input.notes;
  return values;
}

/** Sets a hold's state in its own change (audit `action`), when it is not that state already. */
async function changeHold(
  db: TenantDb,
  actor: Actor,
  action: 'schedule.confirm' | 'schedule.release' | 'schedule.cancel',
  bookingId: string,
  state: 'confirmed' | 'cancelled',
  detail: Record<string, string> = {},
): Promise<void> {
  await commitChange(db, {
    actor,
    action,
    object: { kind: 'schedule_booking', id: bookingId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => setHoldState(tx, bookingId, state),
    audit: (hold) => ({ state, changed: hold !== null, ...detail }),
    events: () => [{ topic: action, payload: { bookingId, state } }],
  });
}

/**
 * Whether the record a create answered says what the hold holds: confirmed, at the hold's times.
 * The store drops, and does not refuse, a field its caller may not write or see (permissions.md
 * §4.1); a required one it refuses. A record changed since it was made is not judged.
 */
function savedAsHeld(bindings: ScheduleBindings, record: RecordRow, hold: HoldRow): boolean {
  if (record.version > 1) return true;
  const span = bookingSpan(record, bindings);
  return (
    record.values[bindings.schedule_booking.fields.status] === 'confirmed' &&
    span?.start.getTime() === hold.startsAt.getTime() &&
    span.end.getTime() === hold.endsAt.getTime()
  );
}

/**
 * The record of a booking refused after it was written: when it says `confirmed` without its times,
 * it is cancelled, where the caller may do that, so that no list shows it as a booking.
 */
async function cancelRecord(input: BookSlotInput, record: RecordRow): Promise<void> {
  const { typeId, fields } = input.bindings.schedule_booking;
  if (record.values[fields.status] !== 'confirmed') return;
  try {
    await input.store.update(typeId, record.id, {
      expectedVersion: record.version,
      values: { [fields.status]: 'cancelled' },
    });
  } catch (error) {
    // Changed by someone else at the same moment: it is theirs to decide.
    if (!isRefusal(error) && !(error instanceof ConflictError)) throw error;
  }
}

/**
 * Writes the booking record of a live hold with the hold's ids and times, then confirms the hold.
 * A store refusal releases the hold (its own change, audit `schedule.release` with the refusal's
 * code) and is thrown unchanged; so does a save without the status or the times, as a
 * `ForbiddenError`. So does, for a `caller`, a type that is being moved (`RECORD_TYPE_MOVING`,
 * nothing written): a caller's command is made anew at each try (`bookOffered`), and the hold of the
 * first would refuse the next as `schedule_caller_booked`. Any other error leaves the hold `held`:
 * the same command again finishes it, else the sweep (TSCHS08) releases it.
 */
async function finish(input: BookSlotInput, hold: HoldRow): Promise<RecordRow> {
  const typeId = input.bindings.schedule_booking.typeId;
  let record: RecordRow;
  try {
    record = await input.store.create(typeId, {
      id: hold.bookingId,
      values: bookingValues(input, hold.startsAt, hold.endsAt),
      commandId: input.commandId,
    });
  } catch (error) {
    if (isRefusal(error) || (input.caller && error instanceof RecordTypeMovingError)) {
      const code = String((error as { code?: unknown }).code ?? 'refused');
      await changeHold(input.db, input.actor, 'schedule.release', hold.bookingId, 'cancelled', {
        refused: code,
      });
    }
    throw error;
  }
  if (!savedAsHeld(input.bindings, record, hold)) {
    const error = new ForbiddenError();
    await changeHold(input.db, input.actor, 'schedule.release', hold.bookingId, 'cancelled', {
      refused: error.code,
    });
    await cancelRecord(input, record);
    throw error;
  }
  await changeHold(input.db, input.actor, 'schedule.confirm', hold.bookingId, 'confirmed');
  return record;
}

/**
 * Holds a span under the lock in one change (audit `schedule.book`); a refusal is thrown. With a
 * `caller` that caller's holds of meetings that are over follow their records first, in the same
 * change (`followRecords`; the audit names them as `moved`).
 */
async function hold(
  input: BookSlotInput,
  bookingId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<HoldRow> {
  const typeId = input.bindings.schedule_booking.typeId;
  const row: HoldInput & HoldRow = {
    bookingId,
    typeId,
    startsAt,
    endsAt,
    state: 'held',
    source: input.source,
    commandId: input.commandId,
    createdBy: input.actor.userId,
    caller: input.caller ?? null,
  };
  const { rules } = input.settings;
  const over = input.caller ? await overHolds(input, input.caller) : [];
  await commitChange(input.db, {
    actor: input.actor,
    action: 'schedule.book',
    object: { kind: 'schedule_booking', id: bookingId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const moved = await followRecords(tx, over, rules);
      const result = await writeHold(tx, row, {
        rules,
        refuseOverlap: true,
        dayLimit: true,
        callerLimit: { now: input.now },
      });
      if ('refused' in result) throw refusalError(result.refused);
      return moved;
    },
    audit: (moved) => ({
      typeId,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      source: input.source,
      // The kind only: a key names a lead or a visitor.
      ...(input.caller ? { callerKind: input.caller.kind } : {}),
      ...(moved.length > 0 ? { moved } : {}),
    }),
    events: () => [{ topic: 'schedule.book', payload: { bookingId, typeId } }],
  });
  return row;
}

/**
 * The same command again: the first booking, written nothing. A `held` hold without its record
 * (a book that stopped half way) is taken again under the lock (`writeHold`, which moves its
 * `updated_at`, so the sweep does not take it for abandoned while its record is written; F-33,
 * review of TSCHS12) and finished with the same ids. A `cancelled` hold whose record
 * is readable is the first booking, cancelled since. A `cancelled` hold without a record was
 * refused by the store: the same command runs again on the same ids (the hold taken again under
 * the lock, then the store's create with the same input), so the answer is the store's refusal
 * for the same input, and the hold is released again.
 */
async function replay(input: BookSlotInput, first: HoldRow): Promise<RecordRow> {
  const typeId = input.bindings.schedule_booking.typeId;
  if (first.state === 'held') {
    return finish(input, await hold(input, first.bookingId, first.startsAt, first.endsAt));
  }
  const record = await input.store.get(typeId, first.bookingId);
  if (record) {
    // Refused when it was made: the store had dropped its status or its times.
    if (first.state === 'cancelled' && !savedAsHeld(input.bindings, record, first)) {
      throw new ForbiddenError();
    }
    return record;
  }
  if (first.state === 'confirmed') throw new NotFoundError();
  return finish(input, await hold(input, first.bookingId, first.startsAt, first.endsAt));
}

/**
 * Books the slot `slotId` for the caller: the slot must still be offered, the hold is written
 * under the tenant's lock (`writeHold`, overlap and day limit checked), then the booking record
 * is created through `store` (status `confirmed`) with the booking id made first, then the hold
 * is confirmed. Answers the booking record. Refusals: `ValidationError` `schedule_slot_unavailable`,
 * `schedule_day_full` or, with a `caller` that has a live future booking, `schedule_caller_booked`
 * (path `slotId`), `ScheduleSlotTakenError` (`CONFLICT` `schedule_slot_taken`), or the store's own
 * refusal (the hold released).
 */
export async function bookSlot(input: BookSlotInput): Promise<RecordRow> {
  if (typeof input.commandId !== 'string' || !UUID.test(input.commandId)) {
    throw new ValidationError([{ path: 'commandId', code: 'invalid_format' }]);
  }
  const createdBy = input.actor.userId;
  if (input.caller && createdBy !== null) {
    throw new TypeError('bookSlot: only the system books for a caller');
  }
  // The command first: a booked slot is no longer offered, and the repeat answers the first.
  const first = await holdOfCommand(input.db, createdBy, input.commandId);
  if (first) return replay(input, first);

  const start = typeof input.slotId === 'string' ? parseSlotId(input.slotId) : null;
  if (start === null) throw unavailable();
  const slot = findSlot(await scheduleSearch(input), start);
  if (slot === null) throw unavailable();

  const bookingId = newId();
  let held: HoldRow;
  try {
    held = await hold(input, bookingId, new Date(slot.start), new Date(slot.end));
  } catch (error) {
    // The same command running at the same time: its hold was written first (with a caller, that
    // hold is the caller's live booking).
    if (
      error instanceof ScheduleSlotTakenError ||
      isCallerBooked(error) ||
      isUniqueViolation(error)
    ) {
      const again = await holdOfCommand(input.db, createdBy, input.commandId);
      if (again) return replay(input, again);
    }
    throw error;
  }
  return finish(input, held);
}

export interface CancelBookingInput {
  db: TenantDb;
  store: RecordStore;
  bindings: ScheduleBindings;
  actor: Actor;
  bookingId: string;
  commandId?: string;
}

/**
 * Cancels a booking: the record, read through `store` (unreadable is `NotFoundError`), gets the
 * status `cancelled` with its version, then its hold is `cancelled` in one change (audit
 * `schedule.cancel`), which gives the time back. A booking cancelled before changes nothing. A
 * store that may not write the status, or hides it, is a `ForbiddenError`: the hold stays.
 */
export async function cancelBooking(input: CancelBookingInput): Promise<RecordRow> {
  const b = input.bindings.schedule_booking;
  const record = await input.store.get(b.typeId, input.bookingId);
  if (!record) throw new NotFoundError();
  let saved = record;
  if (record.values[b.fields.status] !== 'cancelled') {
    saved = await input.store.update(b.typeId, input.bookingId, {
      expectedVersion: record.version,
      values: { [b.fields.status]: 'cancelled' },
      ...(input.commandId !== undefined ? { commandId: input.commandId } : {}),
    });
    // The store drops, and does not refuse, a field its caller may not write (permissions.md §4.1).
    if (saved.values[b.fields.status] !== 'cancelled') throw new ForbiddenError();
  }
  const live = await input.db.read((tx) =>
    tx.query(
      `select 1 from tenant.schedule_holds
        where tenant_id = $1::uuid and booking_id = $2::uuid and state <> 'cancelled'`,
      [tx.tenantId, input.bookingId],
    ),
  );
  if (live.length > 0) {
    await changeHold(input.db, input.actor, 'schedule.cancel', input.bookingId, 'cancelled');
  }
  return saved;
}

/** The next bookings that are not cancelled, from `now` on, by start; read through `store`. */
export async function upcomingBookings(input: {
  store: RecordStore;
  bindings: ScheduleBindings;
  now: Date;
  limit: number;
}): Promise<RecordRow[]> {
  const b = input.bindings.schedule_booking;
  const f = b.fields;
  const limit = Math.min(Math.max(1, Math.trunc(input.limit) || 1), 200);
  const filter: ExprNode = {
    op: 'and',
    args: [
      {
        op: 'in',
        left: { field: f.status },
        right: BUSY_STATUSES.map((status) => ({ value: status })),
      },
      { op: 'gte', left: { field: f.starts_at }, right: { value: input.now.toISOString() } },
    ],
  };
  const page = await input.store.list({
    typeId: b.typeId,
    filter: { v: 1, root: filter },
    sort: [{ field: f.starts_at, dir: 'asc' }],
    limit,
  });
  return page.rows;
}

interface CallerInput {
  db: TenantDb;
  store: RecordStore;
  bindings: ScheduleBindings;
  now: Date;
}

/** A hold of a caller that is not cancelled, with what its record says now. */
interface CallerHold {
  hold: HoldRow;
  /** Null when `store` cannot read it: not written yet, or gone. */
  record: RecordRow | null;
  cancelled: boolean;
  /** The record's times; null when they cannot be read. */
  span: { start: Date; end: Date } | null;
}

/**
 * The holds of `caller` that are not cancelled, whatever their end, newest first: this tenant's,
 * kind and key matched together, at most `GET_MANY_IDS_MAX`. The records come from `store`, which
 * re-checks the ids.
 */
async function callerHolds(
  input: Omit<CallerInput, 'now'>,
  caller: HoldCaller,
): Promise<CallerHold[]> {
  const { typeId, fields } = input.bindings.schedule_booking;
  const holds = await input.db.read((tx) =>
    tx.query<HoldRow>(
      `select ${HOLD_COLUMNS} from tenant.schedule_holds
        where tenant_id = $1::uuid and state <> 'cancelled'
          and caller_kind = $2 and caller_key = $3
        order by created_at desc, booking_id desc
        limit $4`,
      [tx.tenantId, caller.kind, caller.key, GET_MANY_IDS_MAX],
    ),
  );
  if (holds.length === 0) return [];
  const records = await input.store.getMany(
    typeId,
    holds.map((h) => h.bookingId),
  );
  const byId = new Map(records.map((record) => [record.id, record]));
  return holds.map((hold) => {
    const record = byId.get(hold.bookingId) ?? null;
    return {
      hold,
      record,
      cancelled: record?.values[fields.status] === 'cancelled',
      span: record && bookingSpan(record, input.bindings),
    };
  });
}

/**
 * The bookings the system made for `caller` that are live at `now`, by start time. Live is decided
 * by the record, not by the hold, which follows its record only with the next sweep: the record can
 * be read, is not cancelled and ends after `now`. Where its times cannot be read, the hold's count.
 */
export async function callerBookings(
  input: CallerInput & { caller: HoldCaller },
): Promise<RecordRow[]> {
  const live: { record: RecordRow; start: number }[] = [];
  for (const { hold, record, cancelled, span } of await callerHolds(input, input.caller)) {
    const { start, end } = span ?? { start: hold.startsAt, end: hold.endsAt };
    if (record && !cancelled && end > input.now) live.push({ record, start: start.getTime() });
  }
  live.sort((x, y) => x.start - y.start || (x.record.id < y.record.id ? -1 : 1));
  return live.map(({ record }) => record);
}

/** A confirmed hold that ends in the future, and the times of its record, which is over. */
interface OverHold {
  hold: HoldRow;
  startsAt: Date;
  endsAt: Date;
}

/** The holds of `caller` that would stop their next booking for a meeting that is over. */
async function overHolds(input: CallerInput, caller: HoldCaller): Promise<OverHold[]> {
  return (await callerHolds(input, caller)).flatMap(({ hold, cancelled, span }) =>
    hold.state === 'confirmed' &&
    hold.endsAt > input.now &&
    !cancelled &&
    span !== null &&
    span.end <= input.now
      ? [{ hold, startsAt: span.start, endsAt: span.end }]
      : [],
  );
}

/**
 * Gives each hold its record's times, as `schedule.holds.sweep` would, inside the caller's change:
 * under the booking lock, and only while it is the confirmed hold of the times that were read. A
 * past time blocks nothing, so no overlap or day is checked. Answers the booking ids that moved;
 * without a settings row to lock it is a `ScheduleBindingError`, as in `writeHold`.
 */
async function followRecords(
  tx: TenantWriteTx,
  over: readonly OverHold[],
  rules: BookSlotInput['settings']['rules'],
): Promise<string[]> {
  if (over.length === 0) return [];
  const locked = await tx.query(
    'select 1 from tenant.schedule_settings where tenant_id = $1::uuid for update',
    [tx.tenantId],
  );
  // A restore replaced the row while this waited. `writeHold` would find the restored one, whose
  // lock it then gets, and go on with what was read before (holds.ts).
  if (locked.length === 0) throw new ScheduleBindingError('schedule_not_bound');
  const moved: string[] = [];
  for (const { hold, startsAt, endsAt } of over) {
    const { bookingId, typeId, source } = hold;
    const still = await tx.query(
      `select 1 from tenant.schedule_holds
        where tenant_id = $1::uuid and booking_id = $2::uuid and state = 'confirmed'
          and date_trunc('milliseconds', starts_at) = $3::timestamptz
          and date_trunc('milliseconds', ends_at) = $4::timestamptz
        for update`,
      [tx.tenantId, bookingId, hold.startsAt.toISOString(), hold.endsAt.toISOString()],
    );
    if (still.length === 0) continue;
    await writeHold(
      tx,
      { bookingId, typeId, startsAt, endsAt, state: 'confirmed', source },
      { rules, refuseOverlap: false, dayLimit: false },
    );
    moved.push(bookingId);
  }
  return moved;
}
