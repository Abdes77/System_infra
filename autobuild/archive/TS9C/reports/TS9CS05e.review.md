# Review of TS9CS05e: Repairs of the Fable review of TS9CS05c

No fault found in the product code. One untested behaviour, now tested. One wrong statement in the builder's report, corrected in
`docs/DECISIONS.md`; it hides a consequence that a later step should weigh.

## Found and changed

1. **A refusal of the work limit outside the store had no test (low, tests).** The names of companies are read without the store. When the
   copy says "still being prepared" and that read is then refused by the limit, the brief wants no second build. With that check taken out of
   `firstWhole` for a trial, the 12 `copy-cap`, `copy-late-refusal`, `copy-refused-late` and `one-now` cases stayed green. Added one
   `copy-cap-other:` case to `packages/server/test/reports/export-reporting.test.ts`; with the check taken out it fails (two builds
   instead of one). The source was restored.
2. **"Tried again up to the job's last attempt" is wrong (medium, not repaired).** The builder's report says so under `Deviations:`. The
   job runner queues a run that ended with `TenantBusyError` again without using an attempt (`packages/jobs/src/run.ts`), so no last attempt
   comes. An export that is really too large, and whose build on the copy is refused in every run, used to fail at once with
   `report_too_large`; now it runs again and again until the daily `print.outputs.cleanup` fails the row, once it is over an hour old.
   The behaviour is what Interface 1 of the brief asks for, and `packages/server/src/jobs` is frozen for this step, so the code is unchanged.
   Written in `docs/DECISIONS.md` as an accepted limit. Found by reading; not reproduced. A bound on these runs is a decision for a later step.

Product code and frozen contract files: unchanged by this review.

## Checked, by reading unless a trial is named

- **A build that met `TenantBusyError` and still gives the file:** none found. The store's reads are remembered by `noticing`, also where the
  loader swallows the error (`get`, lists, labels, formulas). Names of companies pass the error on. Images swallow it, but the report
  registry has no block that asks for one. Reads before the builds (output row, access) pass it on. Trials: without the check after the
  second build a "list only" `copy-cap:` case fails; without the copy's refusal at the end the new `copy-cap:` case fails.
- **Tried again although the other build gave its document:** no; both documents are looked at before a refusal is thrown.
- **An error of the copy's build alone:** changed only where that build met the work limit; other errors stay the export's.
- **`now`, `own.tenantId`, the comment of `giveUp`, the threat model row and the four DECISIONS lines:** match the code and the brief.
- **`copy-late-refusal:`** became stricter. Its stopped clock is restored in `finally` and does not hide a passed deadline of the refusal.

## Runs after the change

- The five test paths of "Done when": 39 files passed, 2 skipped; 403 tests passed, 2 skipped; 107 s.
- `node tools/checks/frozen.mjs`: ok, 54 files. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- Not run: `pnpm test:replica` (only a test file and one document line changed) and the full `pnpm verify` (the brief leaves it to the next step).
