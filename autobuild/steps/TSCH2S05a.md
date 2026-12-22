# TSCH2S05a · A lead's bookings: lead_id on the hold, one future booking per lead under the lock

## Outcome

The schedule knows which lead a booking was made for, can list a lead's live future bookings,
and refuses a second future booking for the same lead even when two conversations of that lead
book at the same moment (`autobuild/SPEC.md` Q37.53, Q37.55, decision "never more than one future
booking per lead"). TSCH2S05b's AI tools build on this; nothing here knows about the inbox.

**Reuse first** (builder rule 15): extend `writeHold` (`packages/server/src/schedule/holds.ts`):
its lock on the tenant's `tenant.schedule_settings` row is the guard against every race on holds
(`docs/ARCHITECTURE.md` "The booking flow"); extend `bookSlot` and `upcomingBookings`
(`schedule/book.ts`; `calendarBusy` is a required input since TSCH2S04: your tests pass `[]`); read records through the store the caller gives. Write no second lock, no
second hold writer and no second booking function. The column `tenant.schedule_holds.lead_id`
exists (TSCH2S01).

What to build:

1. `HoldInput.leadId?: string | null` is written to `lead_id` on insert (a move keeps it).
   `HoldOptions.leadLimit?: { now: Date }`: when set and `hold.leadId` is given, `writeHold`,
   after taking the lock and before its overlap query, refuses with the new refusal
   `schedule_lead_booked` when another non-cancelled hold of the same tenant has the same
   `lead_id` and `ends_at > now` (the hold being written excluded). A refusal is answered, never
   thrown, as the existing two are. `HoldRefusal` gains the code.
2. `BookSlotInput.leadId?: string` (with `source: 'ai'` only; a manual booking has none): passed
   to `writeHold` with `leadLimit`. The refusal becomes `ValidationError` code
   `schedule_lead_booked` (path `slotId`). A repeated `commandId` still answers the first booking
   (the existing replay comes first).
3. `leadBookings({ db, store, bindings, leadId, now })` in `book.ts`: the bookings of the lead's
   live holds ending after `now`, read through `store` by the holds' booking ids (a record the
   store cannot read is left out; the ids are re-checked by the store, as `CLAUDE.md` asks of
   any copy of record data), by start time. It reads only the given tenant's rows.
4. `docs/HOWTO.md` "Book from code": one row in its refusal table for `schedule_lead_booked`
   and one sentence on `leadId` (added lines only).
5. A line at the end of `docs/DECISIONS.md`: `TSCH2S05a: reuse existing writeHold lock and bookSlot
   instead of port of the source's one-booking-per-conversation checks in server/bookings.ts; a
   second booking of a lead is refused (cancel first), the source's move of a meeting is not
   ported`.

Tests `packages/server/test/schedule/lead-bookings.test.ts` (on `schedule/support.ts`, one tenant
pair, fast):
- a booking with `leadId` stores it; `leadBookings` lists it; a cancelled or past one is not listed;
- a second booking of the same lead on another slot is `schedule_lead_booked` and writes nothing;
  after a cancel the lead books again;
- **concurrent**: 10 `bookSlot` calls of one lead on 10 different free slots, started together
  through `getTenantDb`'s pool: exactly one booking record and one live hold, every other call
  `schedule_lead_booked`; and two leads on one slot at once: one booking, the other
  `schedule_slot_taken`;
- manual bookings (no `leadId`) are unaffected by the rule; another lead and another tenant are
  unaffected;
- `leadBookings` with another tenant's lead id or a lead with only manual bookings answers none.

Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-05a-<n>`) and your report. Keep the
concurrency case small and fast (no sleeps).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `packages/server/src/schedule/holds.ts`, `book.ts`; `packages/server/test/schedule/support.ts`
- `packages/server/test/schedule/book.test.ts` lines 1–60 and its `KS2` case (the concurrency pattern)
- `docs/HOWTO.md` "Book from code"

## Owns

- `packages/server/src/schedule/holds.ts`, `book.ts` (the additions above)
- `packages/server/test/schedule/lead-bookings.test.ts` (new), `packages/server/test/schedule/support.ts` (additions)
- `docs/HOWTO.md` ("Book from code": added lines), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; TSCH's tests (`packages/server/test/schedule/{binding,records,settings,slots,book,sweep,calendly-*}.test.ts`, `packages/scheduling/test/{availability,dst}.test.ts`) and `calendars.test.ts`; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `e2e/**`.

## Interfaces

- Provides `leadId` on `bookSlot`, the refusal `schedule_lead_booked` and `leadBookings` to TSCH2S05b.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/server/test/procedures/schedule.test.ts` passes, the concurrent case of `lead-bookings.test.ts` among them
- `pnpm check:no-crm-code` passes
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS
  line and bounded cases, never a dropped one)

## Out of scope

- The AI tools and what counts as offered (TSCH2S05b); moving a meeting.

## For the reviewer

Check that the lead rule runs after the lock and before the write, in the same transaction, so
concurrent books of one lead cannot both pass; that the concurrency test really runs at once
through the pool; that `leadBookings` reads records only through the given store by ids it
re-checks; that manual and Calendly paths behave as before. A duplicate of existing code (a
second lock or hold writer beside `writeHold`) is a MUST finding: replace it with the existing
code.
