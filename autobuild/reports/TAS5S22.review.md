# Review of TAS5S22

No wrong behaviour found in the source files; none of them is changed. Three tests added for two clauses of the brief that nothing proved.

Verify: exit 0 in 3271 s

`Test Files 2639 passed | 34 skipped (2673)`, `Tests 114550 passed | 63 skipped (114613)`: the builder's count and the three tests of this review.

## Found and changed

1. **Minor, missing test.** "`cut`, `mayExport` and `makeScreenCopy` get the same reduced features": with the features of the row handed on in place of the
   reduced ones, all 57 tests of `send.test.ts` still passed. Added to `packages/server/test/share/send.test.ts`: `cuts the screen by the features ...
   leaves`, for a trial's offer and for a read-only policy. Both are red with that change. They look at what `cut` gets; `makeScreenCopy` gets the
   same variable, read in the code and not tested on its own.
2. **Minor, missing test.** "Rules for all types count for each of them" (`exportsLess`): without `?? all` all 29 tests of `copy.test.ts` still passed.
   Added to `packages/server/test/share/copy.test.ts`: `counts a rule for all types for each type of the screen`. Red without `?? all`.

The source was changed for these tries only and put back.

## Found and left as it is

- **Minor.** The time for the PDF counts from the start of the run. If the question at the start takes most of the 13 s but not all, a copy can still end for
  good as `too_large`. The builder's check catches only a question that took all of it. `COPY_MS` is fixed by the brief.
- **Minor.** If the platform database cannot be read on the last attempt, and the question at the start is what failed, `end` cannot read the features either. It
  throws, the share stays `queued`, and the daily job ends it (`timeout`) and tells the sender. Without the features nobody can say whether the sender may
  be told, so ending it there would be worse. The brief's `check_failed` does not hold in that one case.
- **Minor, no test.** The formula check on the label field of a referenced type (`exportsLess`) can be taken out without a red test. The code reads right.

## Checked

- `send.ts` and `store.ts` against the brief: order of question, signal, time and claim; when a run fails and when it comes again; no endless `again`; a running
  lease at the end of a share; `TenantBusyError`; `endShare` has one caller in `src` and it passes the raw features.
- The question reads anew: roles and attributes with caches of its own, membership from the sign-in library, the published version from the database each time.
- `copy.ts` against the record store: link rules go one step, as `exportsLess` does; a formula is hidden only when its type may not be exported at all; every
  setting of `SCREEN_REFS` that names a field holds its id as a value.
- No address, title or note in an error text or a log line. No protected or frozen path is changed by the step or by this review. `expire.test.ts` is outside
  "Owns"; the one feature in its set-up is needed.
- No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: 16 files, 446 tests passed. This is the joint command the builder's
  report says was not run again. It ran before the three tests were added; `copy.test.ts` and `send.test.ts` then passed with them (89), and all files in the
  full verify.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`: `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- Not repeated: the builder's try with `LEASE_MS` at 10,000 (`Mutation: red`).
