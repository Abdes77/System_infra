# Review of TIMPS1S03 · The attack cases first, for the part without packages

One problem found and repaired. No frozen contract file was changed by the step or by this review.

## Found and changed

1. **Case 10, the size of a source file was not tested by itself (medium).** The brief asks that "the wrong hash and size" leave
   no source `uploaded`. The case "a source with other bytes than announced" had one file with another hash and one with another
   size *and* another hash. So `intake.files.complete` could leave out the comparison of sizes and every case would still pass. The size is
   what counts against `storage.bytes`: a person could announce 1 byte with the true hash and store 25 MB. The step's report calls
   the size "not separable" from the hash; it is separable, by announcing the true hash with a wrong size.
   - `packages/server/test/isolation/intake-cases/uploads.ts`: `started` takes the size to announce, and the case has a third
     file, "more bytes than announced", with the announced hash and one byte more than announced.
   - Proved in a scratch copy (deleted) with a throwaway `files.start` and `files.complete`: with both comparisons the case passes;
     with the hash alone it fails at the new file, and only there.
   - The sentence "The size alone is not separable" in `autobuild/reports/TIMPS1S03.md` is thereby out of date. In that report I changed only
     the lines `Verify:` and `Added to verify:` and the remark on the seconds below them.

## Checked, nothing to change

- For each case, whether it would pass without the check it names, by reading. For case 16 also by running, in the same copy, for
  `intake.files.start`: a guard that knows only the read-only preview fails at "a preview as other roles", no guard fails at the first header,
  `readOnlyPreview` passes. The builder's other trials (mark, collect, ownership) I did not repeat.
- The cases against the briefs of S04, S05, S06a and S09a, since the files are protected from then on: shapes of answers, refusal codes, states
  after each call. No contradiction found.
- Each case makes the owner's valid call or the import's quiet write first; none has its set-up in a `beforeAll` that needs unbuilt code.
- The world: rows in all nine tables, bytes, size and hash true, the five ids documented and in `ownIds`; `seedIntake` deletes only what
  belongs to the ids it is given.
- Scope: no product code, no file of another track, no other isolation test; the five deviations of the report are harmless.

## For a later track, not changed

`every-procedure.ts` asks `NOT_FOUND` when a colleague names a run of the owner beside a project of their own. Section 5.4 of the design lets
`intake.load.start` answer `CONFLICT` `preview_outdated` there. If the entry of TIMPS passes `intakeRunId` as `previewRunId`, that part of case 1
fails for it; the step that builds `load.start` has to settle which of the two is right.

## Run after the change

- `pnpm verify`: exit 0 in 1,528 s; copied to `.tmp/timps1-verify-TIMPS1S03.json`; `timps1-gate verify TIMPS1S03`: ok.
- `pnpm test` of `intake.test.ts` and `tables.test.ts`: 2 files, 424 tests passed.
- `timps1-gate red`: ok. `timps1-gate fences`: ok.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 2,544 cases.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `Added to verify: 0.7 s` is read from the copy for `intake.test.ts`: `timps1-gate added` prints 0.0 s now, because the file is already committed.
