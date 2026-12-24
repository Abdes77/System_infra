# Review of TIMPDWS01

One small problem found and fixed. No product code, frozen contract file or forbidden file is changed.

## Found and changed

- **Minor, `IV-12` in `packages/server/test/csv/import-version.test.ts`:** both cases promised an id that is not readable, but only tried an id that names nothing. Each case now tries both, an unknown id and the id of a record that exists and the importer cannot read; the case without `dry` also checks that nothing was created and the record is unchanged. Both cases still fail today with `promise resolved "'created'" instead of rejecting`, so the line in the step's report stays true.

## Checked

- `node autobuild/steps/timpdw-checks.mjs version red`, run before and after the fix: ok. In the run before the fix I read each case's first failure message: the 19 red cases failed by their own assertion, the 10 controls passed.
- The cases can be met: with a change of S02's shape in a scratch copy, 29 of 29 passed.
- The cases catch wrong versions of S02. Nine faulty variants each made at least one matching case fail: unsafe whole numbers accepted, `version: null` taken as absent, no check on blank lines and mode `create`, no check in mode `create` only, no check for a missing id, a create instead of `not_found`, the same only with `dry`, a version capped at the record's present one, the version ignored. The copy is deleted.
- `IV-10`: 500 cases in 5 imports, 160 edits lost today, 12.0 s for the case. Its oracle agrees with the store on every case once the version is passed on.
- The report's line numbers for S02 match the two files. The branch loop gives the same result: 132 branches, 31 without a merge base, the same four with a change. I did not look at the open pull requests again.
- T09F has moved since the step's report, to 6b5a0cbf10b328c9bff08d8410b1e5487e2c98af, and is still not in main. Its change of the two import files is the same as at 82fc9a38 (`parseCsv` only).
- `untouched` and `report TIMPDWS01`: ok. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0. `tsc` on the two test files, which the package's typecheck does not read: no error in them.

A full `pnpm verify` was not run: it cannot pass after this step, because the red cases fail on purpose.
