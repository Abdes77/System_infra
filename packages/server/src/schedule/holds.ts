// The holds of the schedule (step TSCHS05; docs/design/part-37.md M3 and 4; autobuild/SPEC.md
// Q37.35 as changed by the plan review). This is the only code that inserts a non-cancelled row
// of `tenant.schedule_holds` or moves one: `bookSlot` (book.ts), the Calendly events (TSCHS07b)
// and the sweep (TSCHS08) all call `writeHold` inside their own `commitChange`.
//
// There is no exclusion constraint (docs/DECISIONS.md, "TSCH (plan, review round 1; changes
// Q37.35)"): the guard is the row lock on the tenant's `tenant.schedule_settings` row, taken
// first, and the overlap query after it, in the same transaction. Every writer takes the same
// lock, so two writers of one tenant run their check-and-write one after the other, and the
// second sees the first's hold (READ COMMITTED reads the committed row after the lock wait).
//
// A tenant restore's swap takes the same lock before it replaces any row (`lockBeforeSwap` in
// `@erp/db`'s restore manifest). A `writeHold` that waited for the swap finds the settings row it
// waited for deleted (the restored one is another row) and fails closed with
// `schedule_not_bound`; a retry then works on the restored rows.
//
// The overlap rule is the booking rule of the source (https://github.com/Abdes77/customer-support,
// branch claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// packages/scheduling/src/server/bookings.ts, `ownBusy` and the clash check of `book`): the
// buffered span of every other active hold, of any source, against the buffered span of the new
// one, both widened by `bufferedSpan` of `@erp/scheduling`.

import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { addDays, bufferedSpan, localMoment, startOfLocalDay } from '@erp/scheduling';
import { ScheduleBindingError } from './records.ts';
import type { ScheduleRules } from './settings.ts';

export type HoldState = 'held' | 'confirmed' | 'cancelled';
export type HoldSource = 'manual' | 'ai' | 'calendly';

/**
 * For whom the system books (TSCH2S05a). `key` is the lead's record id for `inbox_lead`, the
 * lower-case hex SHA-256 of the visitor's token for `website_visitor`; a key means nothing
 * without its kind, so the two are always matched together.
 */
export interface HoldCaller {
  kind: 'inbox_lead' | 'website_visitor';
  key: string;
  /**
   * Asked under the booking lock when the system books for them: whether the caller is nobody's any
   * more, as a lead that is part of another by now (`moveCallerHolds`). Plain reads only.
   */
  gone?: (tx: TenantWriteTx) => Promise<boolean>;
  /**
   * Set when nothing but a website chat says who the caller is: the keys of the contact details they
   * gave (`contactKeys`). They have the limits of `visitorLimit` then, and the hold keeps the keys.
   */
  visitorKeys?: readonly string[];
}

/**
 * How many meetings a day (UTC) the AI books in a tenant for leads only a website chat knows, all of
 * them together (TINB4S08f, docs/DECISIONS.md). Every chat session is a new lead, so the limit of one
 * meeting ahead per lead stops nobody who opens one after the other. Past it a person confirms.
 */
export const AI_VISITOR_MEETINGS_PER_DAY = 3;

/** A hold to insert, or, when a hold of `bookingId` exists, its new times and state (a move). */
export interface HoldInput {
  bookingId: string;
  typeId: string;
  startsAt: Date;
  endsAt: Date;
  /** Only live states: a hold is cancelled by its own writers, never through this function. */
  state: 'held' | 'confirmed';
  source: HoldSource;
  /** The Calendly invitee's URI (TSCHS07b). */
  externalId?: string | null;
  commandId?: string | null;
  /** The user who books; null for the system (Calendly, the AI). */
  createdBy?: string | null;
  /** For whom the system books; written on insert only, a move keeps the hold's own. */
  caller?: HoldCaller | null;
}

/** The rules a hold is checked by: the tenant's meeting rules and which checks run. */
export interface HoldOptions {
  rules: Pick<
    ScheduleRules,
    'timeZone' | 'bufferBeforeMinutes' | 'bufferAfterMinutes' | 'maxPerDay'
  >;
  /** Refuse a hold whose buffered span overlaps another live hold's (`schedule_slot_taken`). */
  refuseOverlap: boolean;
  /** Refuse a hold on a local day that has `maxPerDay` live holds (`schedule_day_full`). */
  dayLimit: boolean;
  /**
   * Refuse a hold with a `caller` that is gone (`schedule_caller_gone`), or has another live hold
   * ending after `now` (`schedule_caller_booked`), or whose `visitorKeys` meet a limit of the AI's
   * meetings for website visitors (`schedule_visitor_limit`).
   */
  callerLimit?: { now: Date };
}

export type HoldRefusal =
  | 'schedule_slot_taken'
  | 'schedule_day_full'
  | 'schedule_caller_booked'
  | 'schedule_caller_gone'
  | 'schedule_visitor_limit';
export type HoldResult = { written: true } | { refused: HoldRefusal };

const LOCK = `select bindings from tenant.schedule_settings
  where tenant_id = $1::uuid for update`;
const OWN = `select state from tenant.schedule_holds
  where tenant_id = $1::uuid and booking_id = $2::uuid for update`;
const CALLER_BOOKED = `select 1 from tenant.schedule_holds
  where tenant_id = $1::uuid and state <> 'cancelled' and booking_id <> $2::uuid
    and caller_kind = $3 and caller_key = $4 and ends_at > $5::timestamptz
  limit 1`;
// By the database's clock, which also wrote `created_at`. A hold cancelled since was made all the same.
// The holds of today by `schedule_holds_state_idx` (all states), those ahead by `schedule_holds_span_idx`.
const VISITOR_HOLDS = `select
  (select count(*)::int from tenant.schedule_holds
    where tenant_id = $1::uuid and state in ('held', 'confirmed', 'cancelled')
      and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
      and visitor_keys is not null and booking_id is distinct from $2::uuid) as made,
  exists (select 1 from tenant.schedule_holds
    where tenant_id = $1::uuid and state <> 'cancelled' and ends_at > now()
      and visitor_keys && $3::text[] and booking_id is distinct from $2::uuid) as ahead`;
// The existing hold's buffered span against the new hold's buffered span ($3, $4), buffers on
// both sides. The hold being moved is not another hold.
const OVERLAP = `select 1 from tenant.schedule_holds
  where tenant_id = $1::uuid and state <> 'cancelled' and booking_id <> $2::uuid
    and starts_at - make_interval(mins => $5::int) < $4::timestamptz
    and ends_at + make_interval(mins => $6::int) > $3::timestamptz
  limit 1`;
const DAY_COUNT = `select count(*)::int as n from tenant.schedule_holds
  where tenant_id = $1::uuid and state <> 'cancelled' and booking_id <> $2::uuid
    and starts_at >= $3::timestamptz and starts_at < $4::timestamptz`;
const INSERT = `insert into tenant.schedule_holds
  (tenant_id, booking_id, type_id, starts_at, ends_at, state, source, external_id, command_id,
   created_by, caller_kind, caller_key, visitor_keys)
  values ($1::uuid, $2::uuid, $3::uuid, $4::timestamptz, $5::timestamptz, $6, $7, $8, $9::uuid,
   $10::uuid, $11, $12, $13::text[])`;
const MOVE = `update tenant.schedule_holds
  set starts_at = $3::timestamptz, ends_at = $4::timestamptz, state = $5, updated_at = now()
  where tenant_id = $1::uuid and booking_id = $2::uuid`;

/**
 * Whether the AI books nothing more for a website visitor with these `keys`: the tenant's meetings for
 * such visitors of today (UTC) are used up, or somebody who gave one of the keys has one ahead, in
 * whatever session. Which of the two is never told: a key is only typed. Decisive only under the
 * booking lock (`writeHold`); `bookingId`: the hold that is being written, which does not count.
 */
export async function visitorLimit(
  tx: TenantReadTx | TenantWriteTx,
  keys: readonly string[],
  bookingId: string | null = null,
): Promise<boolean> {
  const [row] = await tx.query<{ made: number; ahead: boolean }>(VISITOR_HOLDS, [
    tx.tenantId,
    bookingId,
    [...keys],
  ]);
  return Number(row?.made ?? 0) >= AI_VISITOR_MEETINGS_PER_DAY || row?.ahead === true;
}

const validDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime());

/**
 * Inserts or moves one live hold inside the caller's `commitChange`, in this order, each a
 * statement of its own:
 * 1. locks the tenant's `tenant.schedule_settings` row `for update` (its version is never
 *    bumped); no row, or a row without a binding, throws `ScheduleBindingError`
 *    `schedule_not_bound`;
 * 2. with `callerLimit` and a `hold.caller`, refuses `schedule_caller_gone` when that caller says so,
 *    and `schedule_caller_booked` when another live hold of the same caller (kind and key) ends
 *    after `callerLimit.now`; and `schedule_visitor_limit` when the caller has `visitorKeys` and the
 *    AI's meetings for website visitors are at a limit (`visitorLimit`);
 * 3. with `refuseOverlap`, refuses (`schedule_slot_taken`) when any other live hold, of any
 *    source, has a buffered span overlapping the new buffered span;
 * 4. with `dayLimit` and a `maxPerDay`, refuses (`schedule_day_full`) when the local day of the
 *    start, in the rules' `timeZone`, already has `maxPerDay` other live holds;
 * 5. inserts the hold, or, when a hold of `bookingId` exists, sets its times and state.
 * A refusal is answered, never thrown, and nothing is written then.
 */
export async function writeHold(
  tx: TenantWriteTx,
  hold: HoldInput,
  options: HoldOptions,
): Promise<HoldResult> {
  if (!validDate(hold.startsAt) || !validDate(hold.endsAt) || hold.endsAt <= hold.startsAt) {
    throw new TypeError('writeHold: a hold needs valid times, its end after its start');
  }
  if (hold.state !== 'held' && hold.state !== 'confirmed') {
    throw new TypeError('writeHold: only a held or confirmed hold is written here');
  }
  const { rules } = options;
  const [settings] = await tx.query<{ bindings: unknown }>(LOCK, [tx.tenantId]);
  const bindings = settings?.bindings;
  if (
    !settings ||
    bindings === null ||
    typeof bindings !== 'object' ||
    Object.keys(bindings).length === 0
  ) {
    throw new ScheduleBindingError('schedule_not_bound');
  }
  const [own] = await tx.query<{ state: string }>(OWN, [tx.tenantId, hold.bookingId]);

  if (options.callerLimit && hold.caller) {
    if (await hold.caller.gone?.(tx)) return { refused: 'schedule_caller_gone' };
    const booked = await tx.query(CALLER_BOOKED, [
      tx.tenantId,
      hold.bookingId,
      hold.caller.kind,
      hold.caller.key,
      options.callerLimit.now.toISOString(),
    ]);
    if (booked.length > 0) return { refused: 'schedule_caller_booked' };
    const { visitorKeys } = hold.caller;
    if (visitorKeys && (await visitorLimit(tx, visitorKeys, hold.bookingId))) {
      return { refused: 'schedule_visitor_limit' };
    }
  }

  if (options.refuseOverlap) {
    const span = bufferedSpan(rules, hold.startsAt, hold.endsAt);
    const clash = await tx.query(OVERLAP, [
      tx.tenantId,
      hold.bookingId,
      new Date(span.start).toISOString(),
      new Date(span.end).toISOString(),
      rules.bufferBeforeMinutes,
      rules.bufferAfterMinutes,
    ]);
    if (clash.length > 0) return { refused: 'schedule_slot_taken' };
  }

  if (options.dayLimit && rules.maxPerDay !== null) {
    const date = localMoment(hold.startsAt, rules.timeZone).date;
    const [day] = await tx.query<{ n: number }>(DAY_COUNT, [
      tx.tenantId,
      hold.bookingId,
      startOfLocalDay(date, rules.timeZone).toISOString(),
      startOfLocalDay(addDays(date, 1), rules.timeZone).toISOString(),
    ]);
    if ((day?.n ?? 0) >= rules.maxPerDay) return { refused: 'schedule_day_full' };
  }

  if (own) {
    await tx.query(MOVE, [
      tx.tenantId,
      hold.bookingId,
      hold.startsAt.toISOString(),
      hold.endsAt.toISOString(),
      hold.state,
    ]);
  } else {
    await tx.query(INSERT, [
      tx.tenantId,
      hold.bookingId,
      hold.typeId,
      hold.startsAt.toISOString(),
      hold.endsAt.toISOString(),
      hold.state,
      hold.source,
      hold.externalId ?? null,
      hold.commandId ?? null,
      hold.createdBy ?? null,
      hold.caller?.kind ?? null,
      hold.caller?.key ?? null,
      hold.caller?.visitorKeys ? [...hold.caller.visitorKeys] : null,
    ]);
  }
  return { written: true };
}

/**
 * Gives every hold the system made for the caller `from` to `to`, of the same kind, inside the caller's
 * change: two callers turned out to be one person (the merge of two leads, `inbox/leads/merge.ts`).
 * No hold is changed otherwise or cancelled, so when both had a future booking, `to` has two, and
 * books no other while one of them is ahead. A cancelled hold moves too: `writeHold` may take it again.
 *
 * Under the booking lock, so a booking for `from` either is written before and moves, or finds that
 * `from` is gone (`HoldCaller.gone`), if the caller's change says that as well. The lock is taken first
 * of all locks, as a restore does: call it before the change locks a row of its own. Answers the
 * booking ids that moved.
 */
export async function moveCallerHolds(
  tx: TenantWriteTx,
  from: Pick<HoldCaller, 'kind' | 'key'>,
  to: string,
): Promise<string[]> {
  // Asked twice when there is no row: a restore replaces it, and this waited for the old one. A tenant
  // without a schedule has none, and no holds.
  const locked = await tx.query(LOCK, [tx.tenantId]);
  if (locked.length === 0) await tx.query(LOCK, [tx.tenantId]);
  const moved = await tx.query<{ id: string }>(
    `update tenant.schedule_holds set caller_key = $4
      where tenant_id = $1::uuid and caller_kind = $2 and caller_key = $3
      returning booking_id as id`,
    [tx.tenantId, from.kind, from.key, to],
  );
  return moved.map((row) => row.id).sort();
}

/** A hold as `holdOf` reads it. */
export type HoldRow = {
  bookingId: string;
  typeId: string;
  startsAt: Date;
  endsAt: Date;
  state: HoldState;
  source: HoldSource;
  commandId: string | null;
  createdBy: string | null;
};

/** The columns of `HoldRow`, for the schedule's own reads of its holds. */
export const HOLD_COLUMNS = `booking_id as "bookingId", type_id as "typeId", starts_at as "startsAt",
  ends_at as "endsAt", state, source, command_id as "commandId", created_by as "createdBy"`;

/** The hold of a booking, read and not locked; null without one. */
export async function holdOfBooking(tx: TenantReadTx, bookingId: string): Promise<HoldRow | null> {
  const [row] = await tx.query<HoldRow>(
    `select ${HOLD_COLUMNS} from tenant.schedule_holds
      where tenant_id = $1::uuid and booking_id = $2::uuid`,
    [tx.tenantId, bookingId],
  );
  return row ?? null;
}

/** Sets a hold's state outside `writeHold`: only ever to `cancelled` or from `held` to `confirmed`. */
export async function setHoldState(
  tx: TenantWriteTx,
  bookingId: string,
  state: 'cancelled' | 'confirmed',
): Promise<HoldRow | null> {
  const [row] = await tx.query<HoldRow>(
    `update tenant.schedule_holds set state = $3, updated_at = now()
      where tenant_id = $1::uuid and booking_id = $2::uuid
        and ${state === 'confirmed' ? `state = 'held'` : `state <> 'cancelled'`}
      returning ${HOLD_COLUMNS}`,
    [tx.tenantId, bookingId, state],
  );
  return row ?? null;
}
