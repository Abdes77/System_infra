STATUS: DONE

# TSCHS05 · Slots and booking (walking skeleton, KS2)

Built `packages/server/src/schedule/holds.ts` (`writeHold`: lock, then overlap query, then day count, then insert or move), `slots.ts` (`scheduleRulesOf`, `scheduleSlots`, plus `scheduleSearch` and `busyBookings`, which `book.ts` uses) and `book.ts` (`bookSlot`, `cancelBooking`, `upcomingBookings`, `ScheduleSlotTakenError` with code `CONFLICT` and reason `schedule_slot_taken`). `@erp/scheduling` now exports `bufferedSpan`, which the engine's `free`, the server's busy spans and the overlap query all use.

## Done when

- `pnpm verify` exits 0. I ran it in the background because it takes longer than one shell call (821 s on this machine). Log tail:
  `verify: pnpm test ok in 820.8 s` / `verify: ok in 821.0 s` / exit 0; `Tests 32570 passed | 30 skipped (32600)`.
- `pnpm test packages/server/test/schedule/slots.test.ts packages/server/test/schedule/book.test.ts packages/scheduling` passes, and the KS2 case is among them:
  `Test Files 4 passed (4)`, `Tests 46 passed (46)`. That is 4 slot tests, 14 booking tests (`KS2: 100 concurrent books of 10 slots give 10 bookings and no overlap` among them) and the 28 tests of the scheduling package.
  To check that the race tests really depend on the lock, I removed `for update` from the lock statement for one run. KS2 then failed, with 11 and 13 bookings in two runs, and so did the one-sided-buffer race (2 bookings). I then restored the lock.
- `pnpm check:no-crm-code` passes: `no-crm-code ok: 960 files`.

## What the tests cover (brief, "Tests")

- `slots.test.ts`
  - Slots follow the settings and the zone (New York, across the 9 March 2031 change to daylight saving time; Berlin with other lengths and the lead time).
  - A confirmed or held booking blocks its span and its buffers (after and before); a cancelled booking does not.
  - `days` bounds the answer, counted from the local date of `from`; `days: 0` is refused.
- `book.test.ts`
  - The walking skeleton: settings, slots, book with a member's own store, the record's values, the hold `confirmed`, upcoming, the slot gone, cancel, the slot free again, a second cancel writing nothing (same version, same audit rows), cancel of an unknown booking giving `NOT_FOUND`, then a rebook. The settings version is unchanged by the lock.
  - A repeated `commandId` books once, both for a member and for `scheduleRecords` with `created_by` null.
  - A half-done `held` hold is finished with the same ids. A `cancelled` hold answers the store's `ForbiddenError` again.
  - A slot taken meanwhile, and a Calendly hold written after the slots were read, both give `schedule_slot_taken`.
  - One-sided buffers (after 15, before 0): two slots that collide only through the buffer, booked at once, give one booking. The touching spans on either side are accepted, and the buffer-only collisions are refused by `writeHold` itself.
  - `schedule_not_bound`, both with no row and with rules saved but no binding.
  - A move excludes its own row, is refused onto another hold's buffered span, and is refused by `maxPerDay`.
  - `maxPerDay` counts the local day, Calendly holds included (21:00 EDT counts for that local day).
  - A member without create gets the store's `ForbiddenError` and leaves no live hold.
  - A slot that is not offered gives `schedule_slot_unavailable`.
  - The same span books in two tenants.
  - KS2: 100 `bookSlot` calls through `getTenantDb`'s pool give 10 records and 10 live holds, no two overlapping, and every other call ends in `schedule_slot_taken` or `schedule_slot_unavailable`.

## Deviations

- **Command lookup before the slot check.** `bookSlot` looks up the command's hold before it re-checks the slot; the brief lists the slot check first. A booked slot is no longer offered, so in the brief's order a repeat would answer `schedule_slot_unavailable` instead of the first booking. A concurrent call with the same command that is refused (`schedule_slot_taken`, or the unique index) also looks the command up again. Recorded in `docs/DECISIONS.md`.
- **A `cancelled` hold without a record.** The app roles may only insert into `tenant.audit_log`, so the refusal code stored on the release audit row (`schedule.release`, detail `refused`) cannot be read back. A repeat therefore runs the command again on the same ids: the hold is taken again under the lock (a move of its own row, with the checks), then the store's create runs with the same input. That answers the store's refusal for the same input, and the hold is released again. If the store now accepts, the booking finishes. Recorded in `docs/DECISIONS.md`.
- **Which errors release the hold.** Only store refusals release it: `ForbiddenError`, `ValidationError`, `NotFoundError` and `ScheduleTypeNotBoundError`. Any other error during the record write leaves the hold `held`; the same command finishes it, and otherwise the sweep (TSCHS08) removes it. Recorded.
- **`writeHold` also covers rules saved but never bound.** It answers `schedule_not_bound` when the settings row exists with `bindings` `{}` (fail closed), not only when the row is missing. Recorded.
- **`packages/scheduling/src/slots.ts` and `index.ts` changed.** They are outside "Owns": I exported `bufferedSpan` there, as the brief asks ("export it there if it is not exported"). No test of `packages/scheduling/test` was changed.
- **Hold writes outside `writeHold`.** `setHoldState` in `holds.ts` sets `held` to `confirmed`, or any live state to `cancelled`. It never inserts a hold and never moves one, so every insert or move of a live hold still goes through `writeHold`.

## Skipped

- None. No account or key was needed.

## Rule 14 and rule 15 (reuse and port)

- No search for outside code: this step is platform-specific booking logic. The availability engine is the existing `@erp/scheduling` (TSCHS01).
- Ported from the owner's repository (commit 5e75fe36…, `packages/scheduling/src/server/bookings.ts`): the booking rules. These are the slot re-check at booking, the clash check of the buffered spans under a lock, `ownBusy` and `perDay` for the busy spans and the day count, the repeat-safe booking, and cancel. Each ported file has a header naming the source and a `THIRD_PARTY.md` row: `holds.ts`, `slots.ts`, `book.ts`, and the `slots.ts` row of `@erp/scheduling` updated.
- Reused instead of ported, each with a `TSCHS05: reuse existing … instead of port` line in `docs/DECISIONS.md`:
  - `@erp/scheduling` instead of the source's slot reading;
  - the record store, `commitChange` and the command log instead of the `bookings` table, the advisory lock and the `heldAt`/`moveHold` bookkeeping.
- Not ported, as the brief says: `server/facts.ts`, `server/event-text.ts`, the persistence, and the job wiring.

## UI deferred

- None: this step had no screen.
