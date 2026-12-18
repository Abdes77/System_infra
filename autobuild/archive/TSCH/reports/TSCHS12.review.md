# TSCHS12 review

Scope: the repairs in TSCHS12's own diff (57cc409..f7bf773): `packages/server/src/schedule/sweep.ts`, its tests in `packages/server/test/schedule/sweep.test.ts`, finding F-33 (`docs/security/findings.json`, `findings.lock.json`, the regenerated `docs/BUILD_REPORT.md` lines), one `docs/DECISIONS.md` line and one `autobuild/FABLE_OWED.md` row. The step changed no frozen contract file, copied nothing (no `THIRD_PARTY.md` row needed) and touched no UI.

## What I checked

- The sweep repair is correct. A `held` hold's age now comes from `updated_at`, both in the read and in the re-checked `delete` under the settings lock. `updated_at` changes for a `held` hold only through `writeHold`'s `MOVE` (and is set on insert): the sweep's recheck mark and `setHoldState` never leave a hold `held` with a fresh `updated_at`. So a crashed hold still ages out, and confirmed holds keep `created_at` as before.
- Both new F-33 tests fail without the repair. I put the TSCHS11 `sweep.ts` back and saw `expected [] to deeply equal [[id,'confirmed']]` and `expected undefined to be 'held'`, then restored the repair. No earlier test was changed or loosened.
- The F-33 entry: severity low is fair, `closedBy` is the file that holds the id, and the lock has the same step.
- The FABLE_OWED row matches the brief exactly.

## Problems found

1. **F-33 was closed only halfway (medium as a claim, low as a race). Repaired.**
   - The finding says "the record is never left without the hold that keeps its time". That was false for the other replay path. A book that crashed after its hold (the hold stays `held` and has no record) and is sent again more than 10 minutes later was finished by `replay` straight away, without taking the hold again. A sweep run between that replay and the record write still deleted the hold, so the record was written with its time free.
   - New test in `packages/server/test/schedule/sweep.test.ts`: "F-33: a half-done book sent again after 10 minutes keeps its hold when the sweep runs before its record". It failed before the fix with `expected [] to deeply equal [[id,'confirmed']]`.
   - Fix in `packages/server/src/schedule/book.ts`, `replay`: a `held` hold is taken again through `hold()` → `writeHold` (under the lock, which moves `updated_at`; it re-inserts the hold if the sweep had already deleted it) before `finish`. This is what the refused-book replay already did.
   - I extended F-33's `fix` text (in `findings.json` and `findings.lock.json`) and its `test` text to cover this path, then ran `findings.mjs --report --write`. That left `docs/BUILD_REPORT.md` unchanged.
   - New line in `docs/DECISIONS.md`. Side effect: a Calendly hold written over that time since then makes the replay answer `CONFLICT` instead of double-booking.
2. **Flaky assertion in the step's own F-33 test (low). Repaired.**
   - `expect(runs).toBe(1)` counted every `schedule.holds.sweep` that `runJobsUntilIdle` returned. In a run of the whole `test/schedule` folder it once returned another tenant's sweep job as well (a `skipped` run of a different tenant id, which I saw in the log), so `runs` was 2.
   - Both F-33 book-race tests now count only the test tenant's runs, which is still exactly 1. This is tighter, not looser.

## Commands run (after the changes)

- `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/permissions/test/matrix/part-37.test.ts packages/server/test/procedures/schedule.test.ts`: 13 files, 209 tests passed. The `test/schedule` folder alone passed twice more: 130 of 130 each time.
- `pnpm verify`: `verify: ok in 628.8 s` (906 files passed, 18 skipped).
- `node tools/checks/findings.mjs --closed TSCHS12`, `--schema`, `--report`: all exit 0.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1573 cases, 0 failed; ...)`, exit 0.

## For the chain session

- `runJobsUntilIdle({ tenantIds })` (`packages/jobs/src/testing.ts`) can return a job of a tenant outside `tenantIds` from the shared scratch queue. Tests that count runs by job name alone can flake. Not repaired here (outside this track).
