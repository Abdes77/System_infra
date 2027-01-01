# Review of TIMPSS02: Attack cases and matrix first

The cases are sound and fail today only for the missing procedure. Three of them let a wrong implementation pass, and one matrix check was narrower than its text. I tightened all four. No product code, frozen contract file or builder-protected file was changed.

## Problems found and repaired

1. **Medium. Case 6 did not catch a reference cell that is taken as a record id.** The only cell naming a record outside the file held the id of a *person*, in a field that takes a *firm*. Code that accepts any id of the right type would have passed, and the store does not check that a target exists (design 5.4). Two people now name firms that no row of the file has, one here and one in the other workspace. Both must become records without the reference.
2. **Medium. Case 2 did not forge an event for the run's own import.** Only other imports were named, some with `runId` of the run. Code that finds the load by `importId` alone and believes `status: 'done'` would have passed. The case now sends the three topics for the run's own import while that is still queued, and nothing may move.
3. **Low. Case 13 did not cover a reference hidden since the run.** Two people now point, through earlier links, at a firm that becomes unreadable and at one that is deleted. No id of either may stand in the answer, and both must have the same issue codes.
4. **Low. The matrix check "every write of the run" saw only writes the ledger names.** A record written beside the ledger went unseen. The load part now also compares the number of record versions in the workspace before and after.

Cases changed: `load:2`, `load:6`, `preview:13` and the load part of the matrix, for the reasons above. All are additions; no assertion was removed or loosened.

## The weakest three that remain

1. **Matrix preview, a colleague's record the role may read, with update on its own records only.** `foretold` accepts `update` or `forbidden`, so a wrong answer there passes. The brief asks for equality, but design C8 leaves a condition on a record to the load, where the matrix demands `forbidden`. Left as the builder recorded it in `docs/DECISIONS.md`.
2. **Case 18, "handed over and not begun".** By reading, a preview that never settles the ledger still passes, since none of those rows was written. The test only catches rows wrongly taken for written. The other two tests of case 18 catch the missing settling.
3. **Case 5, leaving while a batch waits.** T06C's own job refuses the writes, so the test proves the run's code (`no_access`) and its clean end, not a check by the load itself. The other test of case 5 does that: a second import would show.

## Checked

- **Inputs:** every call of `preview.start`, `preview.get`, `load.start`, `report.get` and `report.skipped` compared with `_common.md`. Names, reasons and codes agree.
- **Case 16, for which the builder planted no fault:** tried with a temporary test on `intake.projects.update`. No header and `live` alone give 200. The read-only preview, and both previews as other roles, give 403. Reading gives 200 in all five. So the refusal comes from the preview, not from a broken header or a missing right. The test file is removed.
- **Oracle:** read against design C4, 5.2 to 5.4, `_common.md` and `targetsFor`. It also passes against the real `records.create` and `records.update` on both storages (9.6 s and 7.9 s, limit 60 s).
- **Switch, listing tests, mounting, titles:** as the brief asks.

## Commands, on the final files

- `node autobuild/steps/timps-gate.mjs red`: `timps-gate red: ok`
- `pnpm test` of the two files without the switch: 2 files, 81 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok
- `node autobuild/steps/timps-gate.mjs owns TIMPSS02`: ok
- `tsc` with a throwaway config over the changed test files: no error in them; it reports errors in other, older files

The full verify was not run: the brief and `_common.md` forbid it to a reviewer.

## Not checked

- **The new assertions have not run against a working import.** All setup I added to cases 6 and 13 runs before today's 404, but what follows it was judged by reading only. The builder's stand-in was gone and I did not write another, so its planted faults were not repeated either.

## For later steps

- The line numbers under `Red:` in `TIMPSS02.md` were taken before these changes; those in `load.ts`, `preview.ts` and the matrix file have moved.
- TIMPSS12a must also remove `TIMPS_CASES` from `.env.example`. The gate's `switched` does not look there.
