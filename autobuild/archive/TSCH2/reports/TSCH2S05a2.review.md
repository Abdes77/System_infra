# Review of TSCH2S05a2

One problem found and fixed.

Verify: exit 0 in 1488 s

1,506 test files passed, 28 skipped; 57,744 tests passed, 50 skipped. The run was made after my last code change, with nothing beside it; only this report was written after it. It took longer than 1,000 s, as finding `TSCH2-05a2-1` already says.

New test time: 14.2 s (`booking-callers.test.ts`, 50 cases, in the full verify; budget about 15 s).

**Order of reading:** my first command printed the builder's report together with the brief, so I had seen it before I formed my own findings, against the brief. I checked its claims against the code and did not rely on them. The problem below is not in that report.

## Found and fixed

**Serious: a user who may not write the booking's status could still free its time.**

- **What happened:** the record store drops a field the caller may not write and does not refuse the save (`docs/contracts/permissions.md` 4.1). For a user whose role has the status read-only or hidden, `cancelBookings` answered `cancelled` while the record stayed `confirmed`. The hold was cancelled all the same, and a cancelled hold is what makes the calendar sync delete the event. I reproduced the answer, the record and the hold for both cases with a temporary test, since removed; I did not run the calendar sync for it.
- **Cause:** `cancelBooking` in `packages/server/src/schedule/book.ts`, so a member's `schedule.cancel` calls the same faulty code. It is older than this step.
- **Fix:** `cancelBooking` throws `ForbiddenError` when the saved record does not show `cancelled`, before it touches the hold.
- **Test:** `booking-callers.test.ts`, "a user who may not write or see the status cancels nothing: the booking and hold stay". `memberOf` in `support.ts` got the options `hidden` and `readonly`. `docs/DECISIONS.md` has a line.
- **What remains:** the store's own update still adds 1 to the record's version, as every save with only dropped fields does.

`book.ts` is outside "Owns". The fix is there because a check in `booking-callers.ts` would come after the hold was already cancelled.

## Checked, no change needed

- **Proof and store:** the proof is checked first for every call. Only `reachOf` chooses a store; a user gets their own store and actor, and no other kind reaches a user's.
- **Offers:** kind, key and tenant are matched together in every query on a caller's offers. The raw slot id is looked up, so another spelling that `parseSlotId` accepts is not an offer. Unknown and another caller's slot give the same answer.
- **`commandId`:** ignored for a lead and a visitor. A user's is looked up only among holds with their own `created_by`.
- **Cancel:** a lead or visitor reaches only `callerBookings`. For a user, a malformed or unknown id is `NotFoundError`.
- **Calls at once:** the tenant's lock decides. The wait for a record being written holds no transaction, ends after 100 looks 50 ms apart, and does not start for a hold older than 30 s.
- **Secrets:** the token is only hashed. Audit rows and events of `schedule.offer` hold kind and count. The test searches every tenant table, and all answers and errors.
- **Reuse:** no second booking path, slot search or token scheme. `THIRD_PARTY.md` has its row and both `reuse existing` lines are there.
- **Tests:** they cover the cases the brief lists, on the real database and store, and none was weakened.
- **Commands:** typecheck, lint and check pass (`check` includes imports, db-access and no-crm-code). `packages/server/test/schedule` with the schedule procedure and isolation tests: 17 files, 296 tests passed. Neither new source file imports from `inbox/`.

The step changed no frozen contract file.

## For later steps

- TSCH2S05b must handle `startsAt`, `endsAt` and `label` being null, and `schedule_caller_booked` without a `booking`.
- TWS2's rate limit matters: a visitor's repeated call can wait about 5 s while another call for the same slot is being written.
