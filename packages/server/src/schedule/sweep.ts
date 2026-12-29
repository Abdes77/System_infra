// The schedule `schedule.holds.sweep` (step TSCHS08; docs/design/part-37.md 4; autobuild/SPEC.md
// Q37.37): the holds of `tenant.schedule_holds` stay true to the booking records without anyone
// watching. Reuse, not a port: the platform's queue and schedules run it (`jobs.ts`), as
// `inbox.sweep` runs the inbox's.
//
// One run reads, for the tenant it runs for, at most `SWEEP_BATCH` holds of the bound booking
// type, oldest first: every `held` hold, and every `confirmed` hold that ends in the future and
// was not looked at in the last `RECHECK_AFTER_SECONDS`. Their records are read only by the
// holds' booking ids (`getMany`, 200 ids a call) through the schedule's system store
// (`scheduleRecords`); nothing is listed. The rules:
//   1. `held` for more than 10 minutes and its record does not exist: deleted (the crash case of
//      `bookSlot`). A younger `held` hold without a record is not touched by anything. A `held`
//      hold's age is counted from its `updated_at`, the moment it became `held` (step TSCHS12): a
//      refused book sent again re-holds its old hold (`writeHold` moves it back to `held`), and
//      counted from `created_at` that hold would look abandoned while its record is being written.
//   2. `held` and its record exists and is not cancelled: `confirmed`.
//   3. `confirmed`, ends in the future, its record is `cancelled` (or gone, see below): `cancelled`.
//   4. `confirmed`, ends in the future, the record's `starts_at` or `ends_at` differ: the hold
//      takes the record's times through `writeHold` (the tenant's lock, the overlap query, the day
//      count, the hold itself excluded). A refusal (`schedule_slot_taken`, `schedule_day_full`) is
//      an answer, not an error: the move is skipped and counted.
//   5. A cancel Calendly sent for a meeting that has no record here (a cancelled `calendly` hold
//      without a command id, `calendly-events.ts`), older than `CANCEL_KEPT_DAYS`: deleted. It only
//      stops a `created` event that comes after its cancel, and Calendly sends again for a day.
// A `held` hold whose record is cancelled is left as it is (rule 2 does not apply, nothing else
// touches a `held` hold).
//
// Two things are this step's own (docs/DECISIONS.md, TSCHS08): a hold the run looked at and left
// as it is gets `updated_at` now (a `confirmed` hold with nothing to do, a skipped move), so the
// next run reads the holds after it and a tenant with more than `SWEEP_BATCH` live holds is
// walked through in turn, not stopped at its oldest 500; and rule 3 treats a missing record like
// rule 1 does: only a hold older than 10 minutes counts as one whose record is gone, because
// a Calendly delivery writes its `confirmed` hold before its record (TSCHS07b).
//
// All writes of the run are one `ctx.commit` (audit `schedule.holds.sweep`, counts and booking
// ids only). The commit takes the tenant's `schedule_settings` lock first, as `writeHold` does,
// and every statement re-checks the state it expects, so a hold that a book or a cancel changed
// meanwhile is left alone.
import type { JobContext, JobResult } from '@erp/jobs';
import { GET_MANY_IDS_MAX, type RecordRow } from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { readScheduleBinding, scheduleTypeIdsOf } from './binding.ts';
import { type HoldSource, writeHold } from './holds.ts';
import { ScheduleBindingError, scheduleRecords } from './records.ts';
import { readScheduleSettings } from './settings.ts';

export const SCHEDULE_HOLDS_SWEEP_JOB = 'schedule.holds.sweep';
/** How often the sweep runs for every tenant with `schedule.core`. */
export const SWEEP_EVERY_SECONDS = 600;
/** The most holds one run reads. */
export const SWEEP_BATCH = 500;
/** A `held` hold (or a `confirmed` one) without its record is the crash case after this age. */
export const HELD_AFTER_SECONDS = 600;
/** A `confirmed` hold the run looked at is read again after this age. */
export const RECHECK_AFTER_SECONDS = 300;
/** How long a cancel Calendly sent for a meeting without a record is remembered. */
export const CANCEL_KEPT_DAYS = 7;
/** The event of a run that acted: counts. */
export const SCHEDULE_HOLDS_SWEPT = 'schedule.holds.swept';
const AGAIN_AFTER_SECONDS = 1;

// The assistant asks before it saves a booking: this sweep polls the saved bookings and frees or
// moves their time, which `schedule.cancel` does with a question. The binding counts as stored,
// also while it is stale: bound again, the sweep acts on what was saved meanwhile.
registerRecordReaction('schedule', async (ctx, typeId) => {
  const { stored } = await readScheduleBinding(ctx.db, ctx.schema);
  return stored !== null && Object.values(scheduleTypeIdsOf(stored)).includes(typeId);
});

interface HoldCandidate {
  bookingId: string;
  startsAt: Date;
  endsAt: Date;
  state: 'held' | 'confirmed';
  source: HoldSource;
  /**
   * Older than `HELD_AFTER_SECONDS`: a `held` hold counted from the moment it became `held`, any
   * other from the moment it was made.
   */
  old: boolean;
}

/** What one run did, as ids. */
export interface HoldsSweepOutcome {
  deleted: string[];
  confirmed: string[];
  cancelled: string[];
  moved: string[];
  skipped: string[];
  /** How many holds were looked at and left as they are. */
  checked: number;
}

/** Rule 5: the condition of a remembered cancel that is past its days (`$DAYS`). */
const PAST_CANCEL = `state = 'cancelled' and source = 'calendly' and command_id is null
        and updated_at <= now() - make_interval(days => $DAYS::int)`;

interface Move {
  hold: HoldCandidate;
  startsAt: Date;
  endsAt: Date;
}

const time = (value: unknown): Date | null => {
  if (typeof value !== 'string') return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
};

/** The handler of the schedule `schedule.holds.sweep`. */
export async function sweepHolds(ctx: JobContext): Promise<JobResult> {
  let records: Awaited<ReturnType<typeof scheduleRecords>>;
  try {
    records = await scheduleRecords(ctx.tenantId);
  } catch (error) {
    if (error instanceof ScheduleBindingError) return undefined;
    throw error;
  }
  const { typeId, fields } = records.bindings.schedule_booking;

  const found = await ctx.db.read((tx) =>
    tx.query<{
      bookingId: string;
      startsAt: Date;
      endsAt: Date;
      state: 'held' | 'confirmed';
      source: HoldSource;
      old: boolean;
    }>(
      `select booking_id as "bookingId", starts_at as "startsAt", ends_at as "endsAt", state,
              source,
              (case when state = 'held' then updated_at else created_at end)
                <= now() - make_interval(secs => $3) as old
         from tenant.schedule_holds
        where tenant_id = $1::uuid and type_id = $2::uuid
          and (state = 'held'
               or (state = 'confirmed' and ends_at > now()
                   and updated_at <= now() - make_interval(secs => $4)))
        order by created_at, booking_id
        limit $5`,
      [ctx.tenantId, typeId, HELD_AFTER_SECONDS, RECHECK_AFTER_SECONDS, SWEEP_BATCH + 1],
    ),
  );
  const holds: HoldCandidate[] = found.slice(0, SWEEP_BATCH);
  const past = await ctx.db.read((tx) =>
    tx.query<{ booking_id: string }>(
      `select booking_id from tenant.schedule_holds
        where tenant_id = $1::uuid and ${PAST_CANCEL.replace('$DAYS', '$2')}
        order by updated_at, booking_id limit $3`,
      [tx.tenantId, CANCEL_KEPT_DAYS, SWEEP_BATCH + 1],
    ),
  );
  const forget = past.slice(0, SWEEP_BATCH).map((r) => r.booking_id);
  const more = found.length > SWEEP_BATCH || past.length > SWEEP_BATCH;
  if (holds.length === 0 && forget.length === 0) return undefined;

  // The records of the holds, by the holds' booking ids only.
  const byId = new Map<string, RecordRow>();
  for (let i = 0; i < holds.length; i += GET_MANY_IDS_MAX) {
    const ids = holds.slice(i, i + GET_MANY_IDS_MAX).map((h) => h.bookingId);
    for (const row of await records.store.getMany(typeId, ids)) byId.set(row.id, row);
  }

  const del: string[] = [];
  const confirm: string[] = [];
  const cancel: string[] = [];
  const moves: Move[] = [];
  const check: string[] = [];
  for (const hold of holds) {
    const record = byId.get(hold.bookingId);
    const cancelled = record !== undefined && record.values[fields.status] === 'cancelled';
    if (hold.state === 'held') {
      if (record === undefined) {
        if (hold.old) del.push(hold.bookingId);
      } else if (!cancelled) {
        confirm.push(hold.bookingId);
      }
      continue;
    }
    if (record === undefined ? hold.old : cancelled) {
      cancel.push(hold.bookingId);
      continue;
    }
    if (record === undefined) continue; // too young to be a hold whose record is gone
    const startsAt = time(record.values[fields.starts_at]);
    const endsAt = time(record.values[fields.ends_at]);
    if (
      startsAt !== null &&
      endsAt !== null &&
      endsAt > startsAt &&
      (startsAt.getTime() !== hold.startsAt.getTime() || endsAt.getTime() !== hold.endsAt.getTime())
    ) {
      moves.push({ hold, startsAt, endsAt });
    } else {
      check.push(hold.bookingId);
    }
  }

  const planned =
    del.length + confirm.length + cancel.length + moves.length + check.length + forget.length;
  if (planned === 0) return more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;

  const { rules } = await readScheduleSettings(ctx.db);
  await ctx.commit<HoldsSweepOutcome>({
    actor: ctx.actor,
    action: SCHEDULE_HOLDS_SWEEP_JOB,
    object: { kind: 'schedule_holds_sweep', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      // The lock every writer of a hold takes first (`writeHold`): the moves below and a
      // concurrent book then run one after the other.
      await tx.query(
        'select 1 from tenant.schedule_settings where tenant_id = $1::uuid for update',
        [tx.tenantId],
      );
      const ids = (rows: { booking_id: string }[]) => rows.map((r) => r.booking_id);
      const deleted = await tx.query<{ booking_id: string }>(
        `delete from tenant.schedule_holds
          where tenant_id = $1::uuid and booking_id = any($2::uuid[]) and state = 'held'
            and updated_at <= now() - make_interval(secs => $3)
          returning booking_id`,
        [tx.tenantId, del, HELD_AFTER_SECONDS],
      );
      const forgotten = await tx.query<{ booking_id: string }>(
        `delete from tenant.schedule_holds
          where tenant_id = $1::uuid and booking_id = any($2::uuid[])
            and ${PAST_CANCEL.replace('$DAYS', '$3')}
          returning booking_id`,
        [tx.tenantId, forget, CANCEL_KEPT_DAYS],
      );
      const confirmed = await tx.query<{ booking_id: string }>(
        `update tenant.schedule_holds set state = 'confirmed', updated_at = now()
          where tenant_id = $1::uuid and booking_id = any($2::uuid[]) and state = 'held'
          returning booking_id`,
        [tx.tenantId, confirm],
      );
      const cancelled = await tx.query<{ booking_id: string }>(
        `update tenant.schedule_holds set state = 'cancelled', updated_at = now()
          where tenant_id = $1::uuid and booking_id = any($2::uuid[]) and state = 'confirmed'
            and ends_at > now()
          returning booking_id`,
        [tx.tenantId, cancel],
      );
      const moved: string[] = [];
      const skipped: string[] = [];
      for (const { hold, startsAt, endsAt } of moves) {
        // Still the confirmed, future hold of the times the run read: not cancelled, not moved.
        const still = await tx.query(
          `select 1 from tenant.schedule_holds
            where tenant_id = $1::uuid and booking_id = $2::uuid and state = 'confirmed'
              and ends_at > now()
              and date_trunc('milliseconds', starts_at) = $3::timestamptz
              and date_trunc('milliseconds', ends_at) = $4::timestamptz
            for update`,
          [tx.tenantId, hold.bookingId, hold.startsAt.toISOString(), hold.endsAt.toISOString()],
        );
        if (still.length === 0) continue;
        const result = await writeHold(
          tx,
          {
            bookingId: hold.bookingId,
            typeId,
            startsAt,
            endsAt,
            state: 'confirmed',
            source: hold.source,
          },
          { rules, refuseOverlap: true, dayLimit: true },
        );
        if ('refused' in result) skipped.push(hold.bookingId);
        else moved.push(hold.bookingId);
      }
      // Looked at and left as it is: read again after the others.
      const checked = await tx.query<{ booking_id: string }>(
        `update tenant.schedule_holds set updated_at = now()
          where tenant_id = $1::uuid and booking_id = any($2::uuid[]) and state = 'confirmed'
          returning booking_id`,
        [tx.tenantId, [...check, ...skipped]],
      );
      return {
        deleted: [...ids(deleted), ...ids(forgotten)],
        confirmed: ids(confirmed),
        cancelled: ids(cancelled),
        moved,
        skipped,
        checked: ids(checked).filter((id) => check.includes(id)).length,
      };
    },
    audit: (done) => ({ ...done }),
    events: (done) => [
      {
        topic: SCHEDULE_HOLDS_SWEPT,
        payload: {
          deleted: done.deleted.length,
          confirmed: done.confirmed.length,
          cancelled: done.cancelled.length,
          moved: done.moved.length,
          skipped: done.skipped.length,
        },
      },
    ],
  });
  return more ? { again: { afterSeconds: AGAIN_AFTER_SECONDS } } : undefined;
}
