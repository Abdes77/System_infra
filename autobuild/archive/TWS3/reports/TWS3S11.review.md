Changed outside autobuild/ and docs/: two test files of this step (packages/server/test/sites/consent/forget.test.ts, packages/server/test/sites/visits/keep.test.ts). No product code was changed.

No wrong behaviour was found in the code. Three claims of the step had no test that would notice them breaking; each has one now.

## Found and changed

1. **Medium, a test that did not prove its claim.** "An erasure, a withdrawal, a deleted record, a fold and the cleaning all at once" (forget.test.ts) ran the cleaning by today's clock over visitors made a moment before: it found nothing of theirs and locked nothing. Added: the same writers start while the cleaning, by a clock 401 days ahead, holds the same visitors. With the locks in the wrong order on purpose (outcomes before visitors) it fails with `deadlock detected`; the code as it is passes.
2. **Low, missing case.** Nothing failed when `agedVisitors` no longer deleted the page views of a visitor who goes by age. The case "is named nowhere but in the proofs" (keep.test.ts) now has a page view of a minute ago, and fails without that line.
3. **Low, missing case.** Nothing failed when the cleaning asked again at once for rows somebody else holds (`more = … && !done.passed`), which would spin until the slice is over. The case of the held visitor now also runs with a slice of one row, and by a clock at which the visitor is due too.

No frozen contract file was changed, by the step or by this review. None of the paths the builder was not allowed to change was touched. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Left as it is

- **Low, a very small gap in `eraseSitePerson`.** An outcome of the same record by yet another visitor that is committed after `forgetVisitorsOf` has read for the last time and before the line `outcomes` runs loses its visitor's id there, and that visitor stays with the visits, where no request can find him or her. Not fixed: recording an outcome takes no lock on the record, so it needs a decision of the caller. For T12I: see that no new outcome of the record can be written while the erasure runs.
- What the builder's report names under "Still possible" (a first page view that never arrived) is right and follows from Q45.310.
- The whole landing address of an outcome whose visitor went by age stays for the rest of its 30 days. Item 4 of the brief wants outcomes left as they are, and an erasure by the record still reaches it.

## Broken on purpose, and put back

Nine changes to keep.ts and erase.ts. Seven turned a case red at once: no marking before a visit is judged, visitors without script taken for lost, the address left at the visit of a visitor who is gone, visits without a visitor never deleted, no second look at a visit, no second look at a visitor, and the visitors forgotten after the list. The other two are points 2 and 3. The wrong lock order of point 1 was a tenth.

## Run

- `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/jobs packages/server/test/background`: before the changes 83 files, 1,532 passed; with them 83 files, 1,533 passed. After that one regular expression in forget.test.ts was rewritten for lint, and the two changed files were run again: 49 passed.
- `pnpm test packages/jobs`: 316 passed, 3 skipped.
- `node tools/checks/job-account.mjs`, `node tools/checks/automations-registered.mjs`: exit 0.
- `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0 on the final files. `--only check`: exit 0, run before that last rewrite.
- Not run, as the brief says: `pnpm verify` as a whole and the list "After the review". Also not run: the builder's further suites (automations, billing-stage, packages/db, apps/site, apps/worker) and his measurement with 300,000 visitors.

## Only read

- Every caller: nobody in the product calls `eraseSitePerson` or `forgetVisitorsOf` yet; `cleanVisits` is called by its job alone.
- The lock order of the cleaning against answers.ts, back.ts, fold.ts, outcome.ts, steps.ts, outcomes.ts and `insertBeacon`; the clock of the database against ours for consents; `tenant_id` in every statement; the texts en, sv and ar and clause 5.1 against the constants, through the test that compares them.

Verify: exit 0, code 8e9e013f8148e88c, 5930 s, 2027-01-01 19:12 UTC, 1 commands of the brief
