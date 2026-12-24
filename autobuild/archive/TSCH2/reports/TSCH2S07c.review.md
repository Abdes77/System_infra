# Review of TSCH2S07c

Verify: exit 0 in 1380 s

1,512 test files passed, 28 skipped; 57,879 tests passed, 50 skipped. This was one full run after the last code change, with nothing beside it.

**This review was not blind.** The brief says to leave the builder's report closed until the findings are written down. My first command printed the brief and that report together, so I had read its claims before I judged the code. The findings below come from the code and from runs of my own.

## Problems found and repaired

1. **Medium-low, correctness: a booking that waited for a tenant restore no longer failed closed** (`packages/server/src/schedule/book.ts`, `followRecords`).
   - Cause: a restore deletes the `schedule_settings` row and inserts the restored one. A `writeHold` that waited finds no row and refuses (TSCH2S07b relies on this). The new `followRecords` takes the same lock first and ignored an empty answer, so the `writeHold` after it found the restored row and booked with rules, slots and times read before the restore.
   - When: only for a lead or visitor with a past meeting whose hold was still behind.
   - Repair: no row to lock is now `ScheduleBindingError` `schedule_not_bound`, answered as `schedule_unavailable`; sent again, the booking works.
   - Test: a new case `TSCH2 attack 22: a booking that waited while a restore replaced the settings row …`. It failed (`booked`) before the repair. It replaces the row as the swap does; it does not run a whole restore.
2. **Low, test: case 15 did not prove that an offer's kind is matched.** With the kind ignored in `isOffered` and the key still compared, the case passed. It now also has a lead whose conversation id is the user's id, and fails under that break.

The test helper `underLock` now hands its connection to `meanwhile`. No case was removed or loosened.

## Guards I broke, one at a time, each restored

Each of these made its case fail:

- **15:** key ignored; kind ignored (only since repair 2); both ignored; the offer check removed.
- **16:** key ignored; kind and key ignored; `bookingId` not narrowing; a cancel by the bare id. In the two whose output I read (key ignored, bare id) it failed because another caller's booking was cancelled.
- **18:** a user given the system store (the booking went through); the hold not released (it stayed `held`).
- **20:** a visitor's `commandId` used. As written, the case stops at the member's command, which the record store refuses itself. I ran it once with the lead's and the visitor's commands only: it failed on the lead's booking being answered as `repeated`, which is the attack in its title.
- **22:** live by the hold's end; past holds not following; only holds ending later read; a cancelled record counted as live; the "still the same hold" check removed; repair 1 removed.
- **24** (the builder shortened it after his own breaks): the saved-as-held check removed, on booking and on a repeat; the record not cancelled.

## Checked without a finding

- **The decision's table:** every row against `callerBookings`, `overHolds` and the lock's check, and against the cases of 22. There is one rule of what is live, and no second isolation world.
- **A role that hides the status, start or end:** the slot search refuses it before anything is written, so no record is left without its hold.
- **Documents:** the live rule in `docs/ARCHITECTURE.md`, the row in `docs/THREAT_MODEL.md` and the line in `docs/DECISIONS.md` match the code.
- **The builder's deviations:** I agree with them. The one on case 18 (`FORBIDDEN` where `schedule.cancel` says `NOT_FOUND`) is forced by a protected test, and the answer is the same for a real and an unknown id.

## Left open

- **Low, for the chain session:** `scheduleSlots` (`packages/server/src/schedule/slots.ts`) throws a plain `Error` for a `from` in the year 12031. This step bounded `from` in `offerTimes` only. The procedure `schedule.slots` takes any string and passes it on, so a signed-in user should get an internal error instead of the documented `invalid_date`. I ran the function, not the procedure. It is older code outside this step.
- **Very low:** a member who moves a record ahead again between the read in `overHolds` and the lock leaves its hold in the past while a second booking is made. The sweep has the same window. Not reproduced.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. `check` ran before a last two-line edit of a test; the full verify repeated it after.
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule`: 20 files, 350 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 2563 cases. `pnpm kpi:k2 --gate`: 100%, 13003 of 13003; it ran before that last test edit.
- `node tools/checks/findings.mjs --schema`: ok.
- An earlier run of the tests and of K1 was red: my first form of repair 2 listed a user's id as a secret for case 21. I corrected my case; case 21 is unchanged.

Frozen contract files changed by the step or by this review: none. Files copied from elsewhere: none.
