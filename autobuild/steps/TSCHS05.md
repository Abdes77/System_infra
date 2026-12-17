# TSCHS05 · Slots and booking (walking skeleton, KS2)

## Outcome

A member (with their own record rights) and the system (Calendly, later the AI) can list free
times and book one, and no two bookings can ever overlap, buffers included. This is the track's
walking skeleton, end to end against the real database: settings → free slots → book → the
booking record → upcoming → cancel → the slot free again. Design `docs/design/part-37.md` M3, 4;
`autobuild/SPEC.md` Q37.35; KPI KS2 (100 concurrent books of 10 slots: 10 bookings, 0 overlaps).
There is no database exclusion constraint (`docs/DECISIONS.md`, "TSCH (plan, review round 1): no
exclusion constraint…"): the guard is the lock and the overlap query below, and every hold
writer must use it.

`packages/server/src/schedule/holds.ts` is the only code that inserts a non-cancelled hold or
moves one, used by `book.ts`, by TSCHS07b's Calendly events and by TSCHS08's sweep.
`writeHold(tx, hold, { rules, refuseOverlap })` runs inside the caller's `commitChange` and, in
order:
1. locks the tenant's `tenant.schedule_settings` row with `select … for update` (the row exists
   once the schedule is bound; the version is never bumped here);
2. queries `tenant.schedule_holds` for any non-cancelled hold of any source (Calendly included)
   overlapping `[starts_at − bufferBefore, ends_at + bufferAfter)` → `schedule_slot_taken` when
   `refuseOverlap`;
3. counts the non-cancelled holds (Calendly included) whose start falls on the same local day in
   the settings' `timeZone` against `maxPerDay` → `schedule_day_full`;
4. inserts the hold, or updates its times.
Calendly calls it with `refuseOverlap: false` and no day limit: the meeting already happened at
Calendly. It still takes the lock.

`packages/server/src/schedule/slots.ts`:
- `scheduleRulesOf(settings)` maps `readScheduleSettings` (TSCHS04b) onto the rules of
  `@erp/scheduling` (TSCHS01), with no holidays, travel rule or arrival window.
- `scheduleSlots({ store, bindings, settings, now, from?, days? })` → `{ id, startsAt, endsAt }[]`
  (ids from `slotIdOf`), computed on request, never stored. The busy spans are the bookings of the
  bound type with status `held` or `confirmed` in the window, read through the given store (`list`
  with a JSON filter on the bound field ids, paged to the end of the window).

`packages/server/src/schedule/book.ts`, porting the booking rules of the source's
`packages/scheduling/src/server/bookings.ts` onto the platform:
- `bookSlot({ db, store, bindings, settings, actor, now, slotId, customer: { name, email?, phone?
  }, title, location?, notes?, commandId, source })`:
  1. The slot must still be offered (`findSlot`), else `ValidationError` `schedule_slot_unavailable`
     (path `slotId`).
  2. The same `commandId` again answers the first booking and writes nothing. The hold is found
     by `(created_by, command_id)` with `created_by is not distinct from $1`, so the system
     (`created_by` null) is covered.
  3. The booking id is made first (`newId()`). One `commitChange` (audit `schedule.book`) calls
     `writeHold(… state 'held', refuseOverlap: true)`.
  4. `store.create(typeId, { id: bookingId, values, commandId })` with status `confirmed` and
     `source`. If the store refuses (no create right, validation), the hold is set `cancelled` in
     its own change and the refusal is thrown unchanged.
  5. The hold becomes `confirmed`. Answers the booking record.
- `cancelBooking({ db, store, bindings, actor, bookingId, commandId? })`: the record through the
  store (unreadable is `NOT_FOUND`), its status set `cancelled` with its version, then the hold
  `cancelled` in one change (audit `schedule.cancel`). A second cancel changes nothing.
- `upcomingBookings({ store, bindings, now, limit })`: not cancelled, `starts_at >= now`, ordered
  by start.

Do not port the source's `server/facts.ts`, `server/event-text.ts`, its persistence or its job
wiring (`docs/DECISIONS.md`). Ported parts keep a header naming the source and get
`THIRD_PARTY.md` rows. Reuse before port (builder rule 15): anything you drop because main has it
gets a line `TSCHS05: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

Tests (`packages/server/test/schedule/`, on `support.ts`):
- `slots.test.ts`:
  - slots follow the settings and the time zone;
  - a confirmed booking blocks its span and buffers, and a cancelled one does not;
  - `days` bounds the answer.
- `book.test.ts`:
  - the walking skeleton;
  - a repeated `commandId` books once, through a member's store and through
    `scheduleRecords` (system, `created_by` null);
  - a slot taken meanwhile gives `schedule_slot_taken`;
  - a Calendly hold written (with `writeHold`) between `scheduleSlots` and `bookSlot` makes the
    member's book `schedule_slot_taken`;
  - two adjacent slots that collide only through the buffers, booked concurrently, give one
    booking;
  - `maxPerDay` on the local day, Calendly holds counted;
  - a member whose role lacks create gets the store's `ForbiddenError` and leaves no
    non-cancelled hold;
  - cancel, then rebook;
  - the same span booked in two tenants succeeds in both;
  - the KS2 case, titled with `KS2`: 100 concurrent `bookSlot` calls on 10 slots of one tenant
    (separate connections, `Promise.all`). They give exactly 10 booking records and 10
    non-cancelled holds, no two overlapping; every other call answers `schedule_slot_taken` or
    `schedule_slot_unavailable`.

## Read

- `autobuild/SPEC.md` Q37.35, "KPIs of this track"; `docs/DECISIONS.md` lines starting `- TSCH (plan`
- `packages/db/migrations/tenant/3721_schedule_holds.sql` (TSCHS03a); `packages/db/src/write-path.ts` lines 1–80 (how a change runs, what a throw does)
- Source: `packages/scheduling/src/server/bookings.ts` lines 1–420 (the rules; skip calendars and Calendly links)
- `packages/server/src/schedule/{binding,records,settings}.ts`, `packages/server/test/schedule/support.ts`; `packages/scheduling/src/index.ts`
- `packages/records/src/contract.ts` lines 395–430 (`CreateInput.id`, `commandId`)

## Owns

- `packages/server/src/schedule/holds.ts`, `slots.ts`, `book.ts` (new)
- `packages/server/test/schedule/slots.test.ts`, `book.test.ts` (new), `packages/server/test/schedule/support.ts` (additions)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; `packages/scheduling/test/**`; the tests of TSCHS04a and TSCHS04b; migrations; `e2e/**`.

## Interfaces

- Provides `writeHold`, `scheduleSlots`, `bookSlot`, `cancelBooking`, `upcomingBookings` and
  `scheduleRulesOf` to TSCHS07b, TSCHS08, TSCHS09 and TSCH2.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/slots.test.ts packages/server/test/schedule/book.test.ts packages/scheduling` passes, the KS2 case among them
- `pnpm check:no-crm-code` passes

## Out of scope

- Calendly (TSCHS06, TSCHS07a, TSCHS07b); the sweep (TSCHS08); procedures and features (TSCHS09).

## For the reviewer

Check that:

- every insert or move of a non-cancelled hold goes through `writeHold`, which takes the lock
  before the overlap query in the same transaction;
- the overlap query covers the buffers and every source;
- a refused record write releases the hold;
- the concurrency tests really run on separate connections at once and assert no overlap;
- the member path uses the caller's store, never the system store.

A duplicate of existing code is a MUST finding: a second slot or zone routine beside
`@erp/scheduling`, or a second binding.
