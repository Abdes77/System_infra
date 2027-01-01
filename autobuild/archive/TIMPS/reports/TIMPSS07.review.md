# TIMPSS07 review: Settling a load

One problem found and fixed. No frozen contract file, no attack case and no file outside "Owns" was changed.

## Found and changed

1. **Low, correctness.** `knownOf` (`packages/server/src/intake/known.ts`) read the owner's rights through the shared caches, which keep roles and attributes for 30 seconds, while `prepareBatch` reads them past the caches (the review of S06 guards that). So for up to 30 seconds after a right was taken away, the hash could hold a value the hand-over had dropped, for example a reference to a record the person may not read any more. Once the right came back, the next preview would call that row `unchanged` and never write the value. It now uses caches of its own, as the hand-over does. New test in `settle-load.test.ts`: "is made with the rights of this moment, as the batch is, not with those a cache still has"; red without the change. The configuration of that test file got a second role for it.

## Faults planted

One at a time, each removed again. All but the last row of the brief's faults ran against `settle-load.test.ts` and `settle.test.ts` before my change; "the errors read before the history" ran against `settle-load.test.ts` after it.

The brief's, all red:

| Fault | A test that saw it |
| --- | --- |
| `rows_missing` taken for a line | 5, "`rows_missing` after 99 errors of rows …" |
| the wait for `failed` (with it `expired`) removed | 7, "TIMPS1-F5 … by its sweep" and "by the restore hook" |
| the wait only for a null code | 6, the same two among them |
| `open` turned to `refused` in a running load | 8, "250 refused rows of one batch …" |
| the version moved by more than one | 3, "`changed_during` …" |
| the hash set although pass 2 was refused | 2, "pass 2 refused: no hash …" |
| the hash over the cells handed over | 3, "is that of the row as a create …" |
| `knownOf` with the project's plan (the comparison left out) | 1, "is null once the plan changed …" |
| a colleague's write counted as the import's | 2, "not a colleague's …", a running load and `settleRun` |
| the errors read before the history | 2, both of "a row named `id_taken`" |

My own, red: no wait for a null code; C9 for any end; the hash set although pass 2 was dropped; the options not compared; a later preview ignored; the rule of version 1 left out; `settleImport` without the wait; a row handed over again not left alone; the link of another record moved; `settleEarlier` that does not ask what is left; `batch_import_id` not checked.

Two of mine stayed green:
- `select p.plan` in place of `r.plan` in `asItBegan`: no difference, because the same statement asks that the two are equal.
- `link.run_id === run.runId` left out for the hash of pass 2: I found no way to reach a difference, since pass 2 follows a written pass 1 of the same run. No test guards this condition.

## Checked by reading

- `settle.ts` and `known.ts` against the brief, C9, C11 and 5.4, and against `records-import.ts`, its sweep and the restore hook in `swap.ts`: how each ends an import and where its code stands in the list.
- `ownWrites` against `importMarkOf`: the same two questions of `@erp/records`. It is composed a second time, although the brief asks for one rule and no copy. I left it: `mark.ts` is not this step's file, and the tests hold the two side by side. The one difference, a write without any user counts here, is forced by `settle.test.ts`, as the report says.
- Every query names the workspace, all values are parameters; audit entries, events and issues hold ids, field keys, codes and numbers.
- The changes to `sweep.test.ts` and `restore/intake.test.ts` follow from the wait of F5 and from whose write counts; no assertion was weakened, one was added.

## What stays

- The gap the builder names is real and I did not close it: a value dropped at the hand-over that has become valid when the batch is settled is in the hash and not in the record. It lasts as long as one batch. To close it, the hash would have to be made at the hand-over and kept until then; that is for S08 or S13a to decide.
- The limit under `F5:` in the builder's report is described correctly.

## Commands

- `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts packages/server-admin/test/restore/intake.test.ts`, after the change: 114 files, 6207 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS07`: `timps-gate owns: ok`, run before this file was written.

## Not checked

- The full verify: not for a reviewer (`_common.md`); S05's run covers this step.
- The builder's time for settling 1,000 of 100,000 rows was not measured again. My change adds one read of roles, and of attributes where a rule needs them, a turn; S10 measures the whole.
