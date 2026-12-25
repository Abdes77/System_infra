# Review of TIMPS1S09b · What a write became, and one end for every run

No changes needed.

No code, test or document was changed, so the whole `pnpm verify` was not run again (the brief's rule for a reviewer who changes no
code). No frozen contract file is in the diff, and no file was copied from elsewhere.

## Noted, for later steps

1. **Low: an import that expires while it writes (S10a, TIMPS).** `records.import.sweep` sets an import older than 7 days to `failed`; a slice
   at work then may still write, and `settleRun` waits only after a cancel. It needs a settle within that slice (4 s of work, 20 s at most),
   while nobody is told of such an end. The builder names it too. Waiting for every `failed` import would slow each load that fails normally.
2. **Low: `knownOf` (TIMPS) must cut or drop an owner of more than 254 characters.** The table refuses a longer `source_owner`, and then
   the whole batch of 1,000 rows fails, on every later call too.
3. **Low: speed on fresh staging.** 100,000 staged rows inserted just before, settled in slices: about 0.4 to 0.8 s a batch of 1,000 in the first
   three calls, about 0.1 s in the later ones; probably the planner's statistics, not looked into. The calls took 4.0 to 4.3 s, well under the runner's
   20 s. One local measurement with a temporary test, which is deleted again.
4. **A link that names another record or type stays (TIMPS).** The record just written is then in the ledger but in no link. As C4 and C11 have it, a
   linked row is written to the link's record, so this arises only if a plan sends an object to another type while its old links stand. The
   preview has to decide that case.

## Checked by reading

- **The race of the S09a review.** `importCancel` sets `finished_at` in the commit that sets `cancelled`; the job reads the status once a slice, and
  the runner's limit is 20 s. So 30 s after the cancel covers a slice begun just before it. The test runs the real job and cancels through the real
  procedure between two rows; the second row, written after the cancel, ends as `written`.
- **Two calls at once, and a row handed over again.** The history is read before the locks, but only for rows whose write is over. Under the project's
  lock the rows are compared again by state and `import_id`, so a row that moved on is left.
- **`writtenBy`.** Tenant, type, record and command id are all in the condition; removals are out; it is bounded to 1,000. It reads the same table as
  `commandIdOf`, which neither the record layout nor the log layout moves.
- **Staged rows.** Read and written only with both keys equal and the table `ready`. A row under the same key with new cells would still count; the
  preview settles before it sets keys (design 5.3), and the report says what later steps must keep to.
- **Links.** The version moves by one step only; a later version or another record is not overwritten; several passes of one row in one batch give one
  row to the upsert.
- **Runs without an import.** `runs.cancel` ends a run at once only when it is paused or its kind has no job, so nothing of it is writing then.
- **Privacy.** Audit entry and event hold ids, state and numbers. No procedure calls these functions.
- **Tests.** They assert exact rows, links and results. The cases of `intake-cases/settle.ts` each settle one real row in the same call, so an
  answer that refuses everything would fail them. The deviations in the builder's report are sound and stand in docs/DECISIONS.md where they are choices.

## What was run

| Command | Result |
| --- | --- |
| `pnpm test packages/records/test/written.test.ts packages/server/test/intake/settle.test.ts` | 2 files, 42 passed |
| `node autobuild/steps/timps1-gate.mjs cases 8` | ok, exit 0 |
| `pnpm test packages/records/test/history packages/records/test/commands` | 4 files, 58 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/timps1-gate.mjs fences`, `verify TIMPS1S09b` | ok; the builder's full run still counts |
