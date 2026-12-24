STATUS: DONE

Verify: exit 0 in 1498 s

1,506 test files passed, 28 skipped; 57,743 tests passed, 50 skipped. The run was made after the last code change, with nothing beside it (`.tmp/tsch2-verify.log`). After it only the timing line in `autobuild/FINDINGS.md` and this report were written.

New test time: 14.9 s

(vitest JSON reporter, `booking-callers.test.ts`, 49 cases, in a run of `packages/server/test/schedule`; 14.1 s in the full verify. Budget about 15 s, so it is close to it: single-file runs varied from 9 to 13 s.)

## Done when

- **Full verify:** the line above; it includes typecheck, lint and check.
- **`pnpm test packages/server/test/schedule`:** `Test Files 15 passed (15)`, `Tests 259 passed (259)`, the `TSCH2-KS5` cases for `inbox_lead`, `website_visitor` and `user` among them.
- **No import of `inbox/`:** the gate's grep over `booking-callers.ts` and `offers.ts` finds nothing.
- **Checks:** `imports ok: 3620 files`, `db-access ok: 3646 files outside packages/db`, `no-crm-code ok: 1436 files`.
- **Decision lines:** both `TSCH2S05a2: reuse existing ...` lines are in `docs/DECISIONS.md` (the gate's count gives 2).
- **New test time:** the line above.
- Nothing changed in `packages/api-contract`, `packages/config`, or `procedures`, `inbox` and `portal` of `packages/server/src`.

## What was built

- `packages/server/src/schedule/booking-callers.ts`: `offerTimes`, `bookOffered`, `cancelBookings`, `newVisitorToken`. One function checks the proof of each kind, one chooses the store (a user's own; the schedule's system store for a lead and a visitor).
- `packages/server/src/schedule/offers.ts`: `keepOffers` and `isOffered` on `tenant.schedule_offers`, kind and key always matched together.
- `packages/server/test/schedule/booking-callers.test.ts`, and `offersOf` and a `userId` option of `memberOf` in `support.ts`.
- `THIRD_PARTY.md`: one row. `docs/DECISIONS.md`: the two reuse lines and six decisions.

## For the reviewer to know

- **Two calls of one lead or visitor at once on one slot.** The second call can be refused while the first has its hold but not yet its record. The module then looks for the record every 50 ms, for at most 5 s, with no transaction open and only for a hold younger than 30 s. With the wait switched off, the case "5 calls of one inbox_lead on one slot" failed.
- **A booking that stopped half way** (a hold without a record) blocks its lead or visitor with `schedule_caller_booked` and no `booking` until the sweep removes the hold.
- **`repeated` for a user** is true only when the first call was finished. Two calls with the same new `commandId` at once answer the same booking, and both can say `repeated: false`.
- **A user who sends another caller's `commandId`** gets the record store's own `key_reused` error and the hold is released. The error does say that the id is in use; it says nothing about the booking.
- **After a member cancels only the record**, `offerTimes` still offers times to that lead or visitor, and `bookOffered` refuses until the sweep. The brief accepts this for booking; the offer behaves so because `callerBookings` no longer lists the booking.

## Searched (rule 14, 15)

Nothing generic was written, so no package search was made. Reused: the pieces the brief lists. Ported from the owner's repository: only the rules of `offerTimes` and of the caller's own booking in `book` and `cancel`.

## Deviations:

- `holdOfCommand` of `schedule/book.ts` is now exported (one word), so a user's `repeated` needs no second copy of that query. The file is outside "Owns".
- `startsAt`, `endsAt` and `label` of a booking can be null, when the caller's store does not give the times. TSCH2S05b must handle null.
- A user's `commandId` whose booking was cancelled since answers `schedule_slot_unavailable`, not the old booking.
- `days` is at most 31, as in `schedule.slots`. Text with U+0000 or half a surrogate pair is refused.
- The case "a user whose store cannot read the booking" is tested twice: without the read right (`ForbiddenError`) and with a store wrapper whose `get` finds nothing (`NotFoundError`).

## Flakes and timings

- No test failed in the full run. It took longer than 1,000 s: finding `TSCH2-05a2-1` in `autobuild/FINDINGS.md`.

## Skipped:

None. No live check belongs to this step, and no screen was left out: the brief asks for none.
