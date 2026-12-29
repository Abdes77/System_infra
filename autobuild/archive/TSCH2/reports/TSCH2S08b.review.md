# TSCH2S08b: review

Reviewer: Opus 5.6 (the plan holds opus/high for this review).

Verify: exit 0 in 1165 s

Test files: 1512 passed, 28 skipped (1540). Tests: 57897 passed, 50 skipped (57947). Run after my last change to code and tests, with nothing beside it. After it I ran `pnpm kpi:k1 --gate` and wrote only `autobuild/FINDINGS.md` (the time line) and this report.

## Independence: not kept

The brief asks the reviewer to form findings before opening `autobuild/reports/TSCH2S08b.md`. I did not: my first command printed that report together with the brief, before I had read the diff. So this review is not independent of the builder's account. To make up for it in part, I checked the builder's three "fails without it" claims by running them (below) instead of taking them over. The step's own review (section 12) is the builder's; this one covers only that step's diff.

## Problems found

1. **TSCH2-08b-2, medium (one booking could hold back every later booking's calendar event).** The brief hands this repair to the reviewer. Repaired in `writeEvents` (`packages/server/src/schedule/calendars/sync.ts`):
   - A failure that may pass on one hold no longer ends the run. The next hold is taken, and the first such failure is thrown at the end of the batch, so the queue still tries again.
   - After three such failures in a row the run stops at once (`MAX_FAILED_IN_A_ROW`). An event written, or a failure about one event, starts the count again.
   - A refused connection ends the run as before. If it follows a failure that may pass, its code is stored, the job is not failed, and the next scheduled run (300 s) tries again.
2. **The same defect through a timeout, low; found while repairing 1.** The gate's time limit for a call is 10 s and a run starts no further event after 8 s. With only the rule above, a booking whose call always times out would still have ended every run at that booking. Now, when the first call of a run used up its time and nothing was written yet, one more hold is taken. No time limit was changed.

New cases, `TSCH2-08b-2: …` in `packages/server/test/schedule/calendars.test.ts`, four for each vendor:

- The first of three always answers 503: the other two get their events, the job fails, a later run tries only the stuck one. After recovery there is one event per booking. The same for deletes.
- Two failures, a success, a failure, a success: all five are tried. Everything answers 503: exactly three calls.
- 503, 429, 500: the first is the one thrown. 503 then 401: two calls, `http_401` stored on the calendar, no hold marked.
- A first call that uses up the run's time: one more event is written in each run. The clock is moved forward in the test; no real 10 s wait.

All eight fail with the old `sync.ts`. Without the time rule its two cases fail, and without the reset of the count its two cases fail. No existing case was changed.

Also changed: the TSCH2-08b-2 line of `autobuild/FINDINGS.md` ("repaired"), a `TSCH2S08b:` line in `docs/DECISIONS.md`, and the paragraph on failures in `docs/ARCHITECTURE.md`.

## Checked in the builder's diff, no change needed

- **F-3732** (`busy.ts`): `updated_at` is set by the choice of a calendar and by the job's own writes, so a first read that keeps failing cannot push the 120 s forward; choosing again does, as intended. With `|| row.overdue` removed, both vendors' cases fail (`expected 16 to be +0`).
- **F-3731** (scopes): the four event operations are `events.*` and `list_calendars` is `calendarList.list`; no Microsoft operation reads the profile. The new scopes match that as far as I know the vendors' permission lists; I did not look them up. The live checks 12.TSCH2-1 and 12.TSCH2-2 are the proof.
- **The new swap case:** with `lockBeforeSwap` commented out and the case run alone, it fails (the booking is written). With the lock it passes.
- **Live tests:** `free_busy` does answer `event`, `id` and `own`, so the corrected keys are right. I could not run them (no token).
- **Findings and owed rows:** the entries of F-3731 and F-3732 say what the code does. `autobuild/plan.json` holds `fable` for TSCH2S08a and TSCH2S08b, so no TSCH2 row is owed. That compares the rows with the plan; which model really ran TSCH2S08b I cannot see from here.
- **Tests and copies:** no earlier test was weakened (two registration tests name the new scopes). No file was copied, so no `THIRD_PARTY.md` row is due. No frozen contract file changed.

Not repeated: the builder's spot-checks of attack cases 7 and 9, and the builder's reading of the eight points outside this diff. I read the judgement of the three restore gaps but did not check it against `book.ts`, `holds.ts` and `sweep.ts`.

## Commands

- `node tools/checks/findings.mjs --closed TSCH2S08b`, `--schema`, `--report`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule`: 20 files, 363 tests passed. The other paths of the "Done when" test command ran as part of the full verify, not on their own.
- `pnpm kpi:k1 --gate`: 0 leaks, 2564 cases, 0 failed.
- The gate's check of the `FABLE_OWED.md` rows: exit 0.

## Left open

- Three or more bookings that always fail and stand next to each other at the front of the order still hold back those after them, because the run stops after three in a row. This follows from the decided rule; ending it needs a count of attempts on the hold (a new column). Written in the TSCH2-08b-2 line.
- TSCH2-08b-3 and the builder's `For the chain session:` lines stand as written, except that TSCH2-08b-2 is no longer open.
