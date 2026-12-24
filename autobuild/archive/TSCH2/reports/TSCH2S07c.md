STATUS: DONE

Verify: exit 0 in 1452 s

1,512 test files passed, 28 skipped; 57,878 tests passed, 50 skipped. Nothing ran beside it. After it no code or test changed: only two lines in `autobuild/FINDINGS.md` and this report were written.

New test time: 21.7 s

That is the 13 added cases in the JSON report of the full run, over the budget of about 15 s. The file run alone takes 13.2 s for them. `autobuild/FINDINGS.md` has the line (TSCH2-07c-2); no case was dropped.

## Done when

- **Full verify:** the line above. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended `verify: ok`; the full run repeated them on the final code.
- **`pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule`:** 20 files, 349 tests passed. The gate's count of distinct `it('TSCH2 attack <n>:` titles is 25.
- **`pnpm kpi:k1 --gate`:** `K1: 0 leaks (2562 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 229 of 229; tenant jobs covered 50 of 50)`, exit 0.
- **`pnpm kpi:k2 --gate`:** `K2: 100% (13003 of 13003 matrix cases pass, 0 fail ...)`, exit 0.
- **`node tools/checks/findings.mjs --schema`:** `findings ok: ...`. `docs/DECISIONS.md` has its `- TSCH2S07c: ` line.

## What was built

- **One rule for a live booking** (`schedule/book.ts`, `callerBookings`): it reads the caller's holds that are not cancelled whatever their end, the newest 200, and decides by the record. `offerTimes`, `bookOffered`, `cancelBookings` and `liveBooking` all use it; `liveBooking` lost its own rule.
- **Past meetings no longer block.** `bookSlot` with a `caller` first gives that caller's confirmed holds of finished meetings their record's times, in the change of the new hold, after the settings row lock, through `writeHold`. The audit row names them in `moved`. `writeHold`, the sweep and the rules for a user are unchanged.
- **Attack cases 15 to 25**, 13 cases (22 is three) in `packages/server/test/isolation/schedule.test.ts`, in the existing world. All earlier cases are kept.
- **Documents:** the live rule in `docs/ARCHITECTURE.md`, one row in `docs/THREAT_MODEL.md` (it says that limiting tokens per person is the public endpoint's work, TWS2), one line in `docs/DECISIONS.md`.

## Holes found and repaired

1. **The decision's table** (case 22), as the brief describes it.
2. **A booking saved without its status or times** (case 24). The CRM template requires these fields, so there the store itself refuses. Where a tenant has made them optional, a user with a read-only status, start or end got a confirmed hold for a record without that field, and was told "booked". Now it is `FORBIDDEN`, the hold is released, and the record is cancelled where the user may do that. The same command sent again is no booking either.
3. **A search date far outside the calendar** (case 25), for example the year 12031, threw an unexpected error in `offerTimes`. It is now a `ValidationError`. Low severity.

No open finding, so no entry in `docs/security/findings.json` or `docs/HUMAN_TODO.md`.

## Do the cases fail without their guard

I broke 27 guarded lines one at a time and ran the case. 25 failed at once. Two survived: a cancelled record counted as live, and a hold cancelled between the read and the lock. I extended case 22 for both, and both then failed.

| Case | What was broken |
| --- | --- |
| 15 | the offer's kind and key not compared; the offer check removed |
| 16 | the caller's key not compared; `bookingId` not narrowing |
| 17 | the token's form not checked; the id's form not checked |
| 18 | a user given the system store; the hold not released after a refusal |
| 19 | the overlap refusal; the caller limit; the row lock |
| 20 | a visitor's `commandId` used |
| 21 | the caller's key in the audit row of a booking; of an offer |
| 22 | live by the hold's end; holds not following; only holds ending later read; cancelled counted as live; cancelled holds moved; the unreadable times' fallback; the "still the same hold" check |
| 23 | the system store used; the status not checked |
| 24 | the saved-as-held check, on booking and on a repeat; the record left confirmed |
| 25 | the bounds of `from` |

What this does not show, for the reviewer:

- I did not remove the tenant filters: row-level security lies beneath them.
- 16 (key not compared) and 20 failed at an earlier assertion than the one their title is about, because the broken line already stopped the case's own setup or call.
- 19 (row lock) failed because no call waited for the lock, not by a double booking.
- 23's reader guard in `render.ts` itself was not broken.
- After these runs I shortened cases 15, 16 and 24 (fewer fingerprints, cancels in parallel, one shared app). I did not repeat the breaks for them.

## What was tried beyond the list

- **Kept as case 25:** other spellings of an offered slot (`slot-` prefix, spaces, lower case, seconds), far dates, cancels and books of one visitor at once.
- **Kept inside 17, 18 and 22:** 43 characters of the hash as a token, an upper-case lead id, a user without any read right, a member cancelling while the visitor's call waits for the lock.
- **Tried, no hole, not kept:** seven hostile preferences of up to 200 characters (each answered in under 60 ms); a line break in the email or name, and a direction character or markup in the phone (each refused, no live hold left).
- **Seen, left as it is:** a name of only spaces, or only an invisible character, is accepted.

Rule 14: nothing generic was built, so nothing was searched for.

## Deviations

Deviations:

- **Case 18, a user with no read right on the booking type at all:** the module answers `FORBIDDEN`, `schedule.cancel` answers `NOT_FOUND`. The brief wants the same refusal, but `booking-callers.test.ts` of TSCH2S05a2 asserts `FORBIDDEN` and must pass unchanged. The answer is the same for a real and an unknown id, so it tells nothing; the case checks that. For a user who cannot read that one booking, or can read and not update it, both give the same refusal.
- **Case 24, the customer fields:** a booking whose customer fields were dropped stands, because its time and status are saved and dropping is the record store's rule (permissions.md 4.1). The answer shows no customer data that was not saved.
- **Case 24, optional fields:** these run on tenant C with a real store whose schema has `required: false`, not on a published configuration.
- **Case 22, two calls at once:** the refused call names the booking only if its record is written by then; otherwise it is `schedule_caller_booked` without a booking, as before this step.

Skipped: none.

For the chain session:

- `autobuild/FINDINGS.md`: TSCH2-07c-1 (the verify took 1,452 s) and TSCH2-07c-2 (the time of the new cases).
- The far-date error was found in the search code that `schedule.slots` also uses. I did not check whether that procedure's own input check stops such a date.
- `autobuild/state.json` was already changed when I started; I did not touch it.
