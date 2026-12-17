# TSCHS05 · Slots and booking (walking skeleton, KS2)

## Outcome

A member (with their own record rights) and the system (Calendly, later the AI) can list free
times and book one, and two people can never book overlapping times. This is the track's walking
skeleton: settings → free slots → book → the booking record → upcoming → cancel → the slot free
again, end to end against the real database. Design `docs/design/part-37.md` M3, 4;
`autobuild/SPEC.md` Q37.35; KPI KS2 (100 concurrent books of 10 slots: 10 bookings, 0 overlaps).

`packages/server/src/schedule/slots.ts`:
- `scheduleRulesOf(settings)` maps the values of `readScheduleSettings` (TSCHS04) onto the rules
  of `@erp/scheduling` (TSCHS01; no holidays, travel rule or arrival window).
- `scheduleSlots({ store, bindings, settings, now, from?, days? })` → free slots `{ id, startsAt,
  endsAt }[]` (ids from `slotIdOf`), computed on request, never stored. Busy spans are the
  bookings of the bound type with status `held` or `confirmed` that overlap the window, read
  through the given store (`list` with a JSON filter on the bound field ids, paged to the end of
  the window), so a member's free slots come from what their store returns (the spec's choice;
  the hold re-check below is what prevents double booking).

`packages/server/src/schedule/book.ts`, porting the rules of the source's
`packages/scheduling/src/server/bookings.ts` (slot re-check, hold, release) onto the platform:
- `bookSlot({ db, store, bindings, settings, actor, now, slotId, customer: { name, email?,
  phone? }, title, location?, notes?, commandId, source })`:
  1. The slot must still be offered (`findSlot` with the current rules and busy spans), else
     `ValidationError` code `schedule_slot_unavailable` (path `slotId`).
  2. The same `commandId` from the same user again answers the first booking and writes nothing
     (hold found by `(created_by, command_id)`).
  3. The booking id is made first (`newId()`). One `commitChange` (audit `schedule.book`): lock
     the tenant's `schedule_settings` row `for update`, count the day's non-cancelled holds
     against `maxPerDay` (`schedule_day_full`), insert the hold (`state 'held'`, `source`,
     `command_id`, `created_by`); the exclusion constraint's `23P01` becomes `CONFLICT` reason
     `schedule_slot_taken`.
  4. `store.create(typeId, { id: bookingId, values, commandId })` with status `confirmed` and
     `source`. If the store refuses (no create right, validation), the hold is set `cancelled`
     in its own change and the refusal is thrown unchanged.
  5. The hold becomes `confirmed`. Answers the booking record.
- `cancelBooking({ db, store, bindings, actor, bookingId, commandId? })`: the record through the
  store (unreadable is `NOT_FOUND`), its status set `cancelled` with its version, then the hold
  `cancelled` in one change (audit `schedule.cancel`); cancelling twice changes nothing.
- `upcomingBookings({ store, bindings, now, limit })`: not cancelled, `starts_at >= now`, by start.

Do not port the source's `server/facts.ts` and `server/event-text.ts` (TSCH2,
`docs/DECISIONS.md`), its persistence (records and `tenant.schedule_holds` replace it) or its
Inngest wiring. Each ported part keeps a header naming the source and gets a `THIRD_PARTY.md`
row. Reuse before port (builder rule 15): reuse what main has; each dropped piece gets a line
`TSCHS05: reuse existing <thing> instead of port` in `docs/DECISIONS.md`.

Tests (`packages/server/test/schedule/`, on `support.ts` of TSCHS04):
- `slots.test.ts`: slots follow the settings and the time zone; a confirmed booking blocks its
  span and buffers; a cancelled one does not; the window and `days` bound the answer.
- `book.test.ts`: the walking skeleton above; a repeated `commandId` books once; a slot taken
  meanwhile is `schedule_slot_taken`; a member whose role lacks create on the booking type gets
  the store's `ForbiddenError` and leaves no non-cancelled hold; `maxPerDay`; cancel and rebook;
  and the KS2 case, titled with `KS2`: 100 concurrent `bookSlot` calls on 10 slots of one
  tenant (separate connections, `Promise.all`) give exactly 10 booking records, 10 non-cancelled
  holds and no two overlapping, every other call `schedule_slot_taken` or
  `schedule_slot_unavailable`; the same span booked in two tenants succeeds in both.

## Read

- `autobuild/SPEC.md` Q37.35, "KPIs of this track"
- Source: `packages/scheduling/src/server/bookings.ts` lines 1–420 (the rules; skip calendars and Calendly links)
- `packages/server/src/schedule/{binding,settings,records}.ts` and `packages/server/test/schedule/support.ts` (TSCHS04); `packages/scheduling/src/index.ts` (TSCHS01)
- `packages/records/src/contract.ts` lines 395–430 (`CreateInput.id`, `commandId`); `packages/server/src/inbox/ingest.ts` lines 1–80 (ids first with `commandId`, as the inbox writes records)

## Owns

- `packages/server/src/schedule/slots.ts`, `book.ts` (new)
- `packages/server/test/schedule/slots.test.ts`, `book.test.ts` (new), `packages/server/test/schedule/support.ts` (additions)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- Every frozen file; the tests of TSCHS01 and TSCHS04; migrations; `e2e/**`.

## Interfaces

- Provides `scheduleSlots`, `bookSlot`, `cancelBooking`, `upcomingBookings`, `scheduleRulesOf` to
  TSCHS07 (Calendly), TSCHS08 (sweep), TSCHS09 (procedures) and TSCH2.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/schedule/slots.test.ts packages/server/test/schedule/book.test.ts packages/scheduling` passes, the KS2 case among them
- `pnpm check:no-crm-code` passes

## Out of scope

- Calendly (TSCHS06, TSCHS07); the sweep (TSCHS08); procedures and features (TSCHS09).

## For the reviewer

Check the order of the booking (ids first, hold in one change with the re-check, then the record,
release on refusal), that no path leaves a non-cancelled hold without a record except a crash
between steps (the sweep's job), that the KS2 test really runs concurrently on separate
connections and asserts no overlap, and that the member path uses the caller's store, never the
system store. A duplicate of existing code (a second slot or zone routine beside `@erp/scheduling`,
a second binding) is a MUST finding.
