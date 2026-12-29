# Review of TIMPS1S09a · The import mark

No changes needed.

No code, test or document was changed, so the whole `pnpm verify` was not run again (the brief's rule for a reviewer who changes no
code). No frozen contract file is in the diff, and no file was copied from elsewhere.

## The two questions of the brief

**Can a member make a write of their own quiet?** Not today.

- An id of their own stands in no ledger. A ledger row's `command_id` counts only for its own type and record, never while `open` or
  `refused`, and only at the settled version. The command log refuses a used id, or answers with the first write.
- Nothing in the product writes `intake_writes` yet, and I found no procedure that answers a command id. The staff's workspace
  export does hold the ledger, as it holds every tenant table.
- `undo_command_id` is weaker (finding 1). No code writes such an id before TIMPS2.

**Can an imported write start a run?** Not through this code. The ledger row is committed before the write, an unsettled version counts,
and `isQuiet` stands before the only commit of the only noisy subscriber. One way remains that S09b or TIMPS has to close (finding 2).

## Found, for later steps

1. **Low now, medium once undo exists (TIMPS2): a known undo id can hide a write to that same record.** Two cases: undo never used the id
   (a row it kept, or one where it had nothing to write), or the command log forgot it after 14 days. Design C5 and case 8 promise the
   second for command ids in general. The step follows the brief's rule to the letter, so I left it. The builder's report says that
   closing it needs a new column; I think it does not:
   - when undo settles a row without having written, it sets `undo_command_id` back to null;
   - `importMarkOf` counts an undo id only at the first version of the record that holds it. That read belongs in `@erp/records`, which
     this step may not change. `writtenBy` of S09b is close, but leaves out deletes, which undo also makes.
   TIMPS2 needs an attack case for each.
2. **Medium, for S09b and TIMPS: a cancelled import may still write.** `records.import` looks at the import's status at the start of a
   slice and at its closing commit, not between rows, while the cancel in `procedures/csv.ts` sets `cancelled` at once. The job can
   go on writing rows until its slice ends. If `settleRun` takes "neither `queued` nor `running`" as "over" and settles in that time,
   a row written just after becomes `refused`: it is loud, has no link, and the next import creates it again. Settling should wait
   longer than one slice after `finished_at`, or look at `refused` rows again. Read in the code, not reproduced.

## Checked by reading

- `importMarkOf`: tenant, type and record in both halves of the `union all`; the state and version rule as the brief has it; `sets_off`
  comes from the run, not from the project of now.
- `runTrigger`: two lines added, none removed; a quiet event ends without a commit, as one with no match. A failing read throws, so the
  job is tried again and does not turn loud or quiet by mistake.
- Noise: the search for `onEvent('record.` gives `workflows.trigger`, `formula.recompute` and the links job, as reported. There is no
  `integrations/jobs.ts` and no webhook fan-out; the lines for TINT and T09E are in the step's report.
- `linkOf`: bounded to the workspace, ordered so that it always gives the same link, no owner address; no procedure calls it.
- Tests: they assert exact lists of runs and versions, count the statements on the ledger, and check the plan by index name and
  condition. The slow test also asserts that all 3,000 events were handled. `isolation/intake.test.ts` mounts `mark`.
- The DECISIONS lines and the KPI row match what was measured.

## What was run

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/mark.test.ts` | 12 passed; `runs=0 setsOff=12 byHand=10` |
| `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/mark.slow.test.ts` | 4 passed in 78 s; `runs=0 setsOff=1000 byHand=1000` |
| `node autobuild/steps/timps1-gate.mjs cases 8 9` | ok, exit 0 |
| `pnpm test packages/server/test/workflows` | 31 files, 321 passed, 2 skipped |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/timps1-gate.mjs fences`, `verify TIMPS1S09a` | ok; the builder's full run still counts |

`timps1-gate added TIMPS1S09a` now prints 0.0 s, since the new test file is already in `HEAD`; the builder's 3.7 s was not measured again.
