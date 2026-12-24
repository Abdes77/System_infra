# TSCH2S05a · Bookings of a caller: who the system booked for on the hold, one future booking per caller under the lock

## Outcome

The schedule knows for whom the system made a booking (an inbox lead, a website visitor), can list that caller's live future
bookings, and refuses a second one for the same caller even when two calls of that caller book at the same moment
(`autobuild/SPEC.md` Q37.53, Q37.55, Q37.58, decision "never more than one future booking per lead"). TSCH2S05a2's module
builds on this; nothing here knows the inbox, a website or the assistant.

**Reuse first** (builder rule 15): extend `writeHold` (`packages/server/src/schedule/holds.ts`): its lock on the tenant's
`tenant.schedule_settings` row is the guard against every race on holds (`docs/ARCHITECTURE.md` "The booking flow"); extend
`bookSlot` and `upcomingBookings` (`schedule/book.ts`; `calendarBusy` is a required input since TSCH2S04: your tests pass
`[]`); read records through the store the caller gives. Write no second lock, no second hold writer and no second booking
function. The columns `caller_kind` and `caller_key` of `tenant.schedule_holds` exist (TSCH2S01), with their index.

What to build:

1. `HoldCaller = { kind: 'inbox_lead' | 'website_visitor'; key: string }` in `holds.ts` (`key`: the lead's id, or the hash of
   the visitor's token). `HoldInput.caller?: HoldCaller | null` is written to `caller_kind` and `caller_key` on insert (a move
   keeps them). `HoldOptions.callerLimit?: { now: Date }`: when set and `hold.caller` is given, `writeHold`, after taking the
   lock and before its overlap query, refuses with the new refusal `schedule_caller_booked` when another non-cancelled hold of
   the same tenant has the same kind and key and `ends_at > now` (the hold being written excluded). A refusal is answered,
   never thrown, as the existing two are. `HoldRefusal` gains the code.
2. `BookSlotInput.caller?: HoldCaller` (only when the system books, `actor.userId` null: with a user it is a `TypeError`):
   passed to `writeHold` with `callerLimit`. The refusal becomes `ValidationError` code `schedule_caller_booked` (path
   `slotId`). A repeated `commandId` still answers the first booking (the existing replay comes first). The audit detail of
   `schedule.book` gains the kind, never the key.
3. `callerBookings({ db, store, bindings, caller, now })` in `book.ts`: the bookings of the caller's live holds ending after
   `now`, read through `store` by the holds' booking ids, by start time. A record the store cannot read, or whose status is
   `cancelled`, is left out (the ids are re-checked by the store, as `CLAUDE.md` asks of any copy of record data). It reads
   only the given tenant's rows, and matches kind and key together.
4. `docs/HOWTO.md` "Book from code": one row in its refusal table for `schedule_caller_booked` and one sentence on `caller`
   (added lines only).
5. A line at the end of `docs/DECISIONS.md`: `TSCH2S05a: reuse existing writeHold lock and bookSlot instead of port of the
   source's one-booking-per-conversation checks in server/bookings.ts; a second booking of a caller is refused (cancel
   first), the source's move of a meeting is not ported`.

Tests `packages/server/test/schedule/caller-holds.test.ts` (on `schedule/support.ts`, one tenant pair, fast):
- a booking with a caller stores kind and key; `callerBookings` lists it; a cancelled or past one is not listed;
- a second booking of the same caller on another slot is `schedule_caller_booked` and writes nothing; after a cancel the
  caller books again;
- **concurrent**: 10 `bookSlot` calls of one caller on 10 different free slots, started together through `getTenantDb`'s
  pool: exactly one booking record and one live hold, every other call `schedule_caller_booked`; and two callers, a lead and a
  visitor, on one slot at once: one booking, the other `schedule_slot_taken`;
- bookings without a caller are unaffected by the rule; another caller and another tenant are unaffected;
- `callerBookings` with another tenant's key, or for a caller with only manual bookings, answers none; no audit row holds a key.

Flakes and timings near a limit: a line in `autobuild/FINDINGS.md` (id `TSCH2-05a-<n>`) and your report. Keep the
concurrency case small and fast (no sleeps).

## Read

- `autobuild/steps/TSCH2-common.md` (the full verify, what may run at the same time, ids, no merge of main)
- `packages/server/src/schedule/holds.ts`, `book.ts`; `packages/server/test/schedule/support.ts`
- `packages/server/test/schedule/book.test.ts` lines 1–60 and its `KS2` case (the concurrency pattern)
- `packages/db/migrations/tenant/3731_*.sql`; `docs/HOWTO.md` "Book from code"

## Owns

- `packages/server/src/schedule/holds.ts`, `book.ts` (the additions above)
- `packages/server/test/schedule/caller-holds.test.ts` (new), `packages/server/test/schedule/support.ts` (additions)
- `docs/HOWTO.md` ("Book from code": added lines), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; TSCH's tests (`packages/server/test/schedule/{binding,records,settings,slots,book,sweep,calendly-*}.test.ts`, `packages/scheduling/test/{availability,dst}.test.ts`) and `calendars.test.ts`; `packages/server/test/procedures/schedule.test.ts`, `isolation/{jobs,procedures}.test.ts`, `billing-stage/{read-only-display,unclassified}.test.ts`; migrations; `e2e/**`.

## Interfaces

- Provides `HoldCaller`, `caller` on `bookSlot`, the refusal `schedule_caller_booked` and `callerBookings` to TSCH2S05a2.

## Done when

- one full `pnpm verify` ran to its end with exit 0 after your last code change, in the background, and your report has the
  line `Verify: exit 0 in <s> s` (how: `autobuild/steps/TSCH2-common.md`; it may take over 1,000 s; a red test is never closed
  over). The gate reads that line and runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the
  commands below
- `pnpm test packages/server/test/schedule packages/server/test/procedures/schedule.test.ts` passes, the concurrent case of `caller-holds.test.ts` among them
- `pnpm check:no-crm-code` passes
- your report has `New test time: <n> s` (vitest JSON reporter, files you added; budget about 15 s; over it a FINDINGS
  line and bounded cases, never a dropped one)

## Out of scope

- What counts as offered, the visitor's token and the rules per caller (TSCH2S05a2); the AI tools (TSCH2S05b); moving a meeting.

## For the reviewer

Check that the caller rule runs after the lock and before the write, in the same transaction, so concurrent books of one
caller cannot both pass; that kind and key are always matched together; that the concurrency test really runs at once
through the pool; that `callerBookings` reads records only through the given store by ids it re-checks; that manual and
Calendly paths behave as before. A duplicate of existing code (a second lock or hold writer beside `writeHold`) is a MUST
finding: replace it with the existing code.

## From the review of TSCH2S01

- For kind `inbox_lead`, `caller_key` is the lead's record id in `schedule_holds` and the conversation's id in `schedule_offers`.
  The two keys are never compared with each other.
