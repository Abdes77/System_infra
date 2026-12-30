# Review of TS10BS06a

No error found in the code of the step; `packages/records/src/**` is unchanged by this review. One gap in the recording
of TS10BS05 was closed.

## Found

1. **Medium, fixed: the recording did not cover two of the five mappings on typed columns.** For the `table` type,
   `write-statements.json` held
   - the number fill only for a field in `extra`, so the typed-column branch of `numbering.ts` was not recorded;
   - the delete rule only for a `uuid` column, so the `jsonb` branch of `links.ts` (`JSON.stringify` of what is left of a
     `multiReference`) was not recorded;
   - neither of the two together with computed values, so the order "own columns, computed columns, JSON" was not
     recorded.

   A changed cast or parameter order there would not have shown in the recorded statements. Added two cases to
   `packages/records/test/store/write-statements.test.ts`, for all three variants: "delete rule on typed columns with
   save formulas" and "number fill of a typed column with save formulas".

   How they were recorded: with the four store files of `de1caf064` (before the step) put in place for the recording run
   only, then put back. So the new entries are the statements of the old code, and the new code passes against them. The
   JSON file only gained lines; every older entry is equal to what it was. As a trial, swapping own and computed columns
   in `numbering.ts` made the new case fail for `table`; the swap was undone.

2. **Note, no change:** `elementSets().valuesOf` and `rowValues` each build the map of the type's fields once per
   record; the old `updateComputed` built it once per call. Measured on a made-up type of 500 fields, 30 of them in the
   patch: about 40 ms for a page of 500 records (other tests were running at the time). Too little to change the interface
   of the brief.

3. **Note, no change:** `packages/records/src/move/sql.ts` still filters by `f.column` (`placedFields`), as the builder's
   report says. It copies rows between tables and maps no written value; a later step on placements has to look at it.

## Compared, old code against new

- `write.ts`: same rules in the same order (column name check before the long-text rule), same casts, same parameters.
- `links.ts`: the old rule was `reference` = `uuid`, anything else `jsonb`; the patch only ever holds `reference` and
  `multiReference`, whose kinds give the same casts.
- `numbering.ts`: the old cast was always `text`; the model allows `autoNumber` on `text` only.
- `computed.ts`: a computed write still refuses `jsonb` and `uuid` columns (fourth argument of `rowValues`, recorded in
  `docs/DECISIONS.md`); the order of `v` and the `null` for a missing value are the same.
- Column names are checked against the pattern on every path; values only become parameters. No tenant boundary, no
  permission and no frozen contract file is touched. Nothing was copied from elsewhere, so no `THIRD_PARTY.md` row.

## Run after the change

- The gate's test command of `plan.json` (`ts10b-tests.mjs`): exit 0, 3817 passed, 4 skipped as on main.
- `pnpm test:legacy`: exit 0, 6261 passed, 4 skipped.
- `pnpm test:contract packages/records packages/permissions/test/contract`: exit 0, 3670 passed, 4 skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The `grep` for `field.column` in the four files: nothing found. The `- TS10BS06a:` line is in `docs/DECISIONS.md`.
- The full `pnpm verify` was not run again: the brief asks a reviewer for the commands above instead.
