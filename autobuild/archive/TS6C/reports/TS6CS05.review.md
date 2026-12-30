# Review of TS6CS05

No code or test was changed. The step's code is right. Its `Plan changes needed:` misses one difference that touches three briefs
(finding 1). A reviewer edits neither briefs nor the builder's report, so the corrections stand here and **the orchestrator has to apply
them together with the builder's list, before TS6CS08 starts**.

## Found

1. **Medium, a gap in `Plan changes needed:` (not repaired in the briefs).** The report says `TS6CS08: none` and names only `feed-expire` for TS6CS09a.
   TS6CS02 moved the lane out of `worker.ts` into a new file, `packages/jobs/src/lane.ts`, which no later brief names. `names` cannot show it,
   since it holds no name of that file. What the briefs ask for happens there: `openQueue` is called in `startLane` (so `oneTenant` goes there),
   and so do the heartbeat, the dispatch and schedule loops, `runJob` (so `withoutTouch` goes there) and the close.
   Also, `runSchedules` (`packages/jobs/src/schedules.ts`) returns the counts `{ claimed, sent, waiting }`, not which schedules it claimed. TS6CS09a wants
   "the time of its last real claim, from what `runSchedules` got back", per schedule, so that file has to change too. Corrections:
   - **TS6CS08**, Read. Old: "packages/jobs/src/worker.ts, packages/jobs/src/drain.ts;". New: "packages/jobs/src/{worker,lane,drain}.ts;".
   - **TS6CS08**, Owns. Old: "packages/jobs/src/{worker,drain,index}.ts". New: "packages/jobs/src/{worker,lane,drain,index}.ts".
   - **TS6CS09a**, Read. Old: "packages/jobs/src/{sleep,worker,schedules}.ts;". New: "packages/jobs/src/{sleep,worker,lane,schedules}.ts;".
   - **TS6CS09a**, Owns. Old: "packages/jobs/src/{sleep,worker,index}.ts". New: "packages/jobs/src/{sleep,worker,lane,schedules,index}.ts (schedules.ts:
     `runSchedules` also answers the names it claimed; nothing else)".
   - **TS6CS09b**, Read. Old: "packages/jobs/src/{sleep,worker,drain,dispatch,dead}.ts;". New: "packages/jobs/src/{sleep,worker,lane,drain,dispatch,dead}.ts;".
   - **TS6CS09b**, Owns. Old: "packages/jobs/src/{sleep,worker,drain,dispatch,index}.ts". New: "packages/jobs/src/{sleep,worker,lane,drain,dispatch,index}.ts".
2. **Minor, left as it is.** The `beforeAll` of `lanes-multi.test.ts` drops scratch queue schemas older than 15 minutes with a copy of the SQL of
   `pruneScratchQueues` (`tools/db/global-setup.mjs`), without that function's advisory lock. The common file calls a second implementation a finding to
   fix. The right repair is to let `pruneScratchQueues` also cover `erp_multi_a` and `erp_multi_b` and to delete the block in the test. That function
   belongs to another track, the brief freezes such code, and the exception given for this file was for the `logs` line only, so I did not
   widen it. Taking the block out of the test alone would let killed runs pile up schemas. Harmless as it stands: one file does it, in the two `multi` databases.

## Checked

Commands I ran on the reviewed code:

| Command | Result |
| --- | --- |
| `ts6c-checks.mjs merged`, `names` | exit 0; every name was found |
| `ts6c-checks.mjs cases` for TS6CS01, 02, 03, 04, 05 | all ok; 0.3, 11.5, 0.6, 0.5 and 0.4 s |
| `ts6c-checks.mjs report TS6CS05` | ok |
| `pnpm db:migrate --target multi`, twice | exit 0, 0 files applied (already migrated) |
| `node tools/checks/frozen.mjs` | exit 0, 53 files |
| `tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| vitest on packages/jobs/test, packages/db/test/hosting, packages/db/test/registry, tools/db | 41 files passed, 1 skipped; 440 tests passed, 3 skipped |

Not run: the full `pnpm verify` (the common file forbids it to reviewers) and `pnpm kpi:k1 --gate` (the gate's; `autobuild/state.json` lists it as flaky for this step).
The `logs` repair was not tried on databases made from empty; I read it, and the TS6A tests it is for pass here.

- **The new test proves its sentence.** With one line of `lane.ts` broken by hand (every lane opens `main`) the worker case fails; the line was put back.
  The database name comes from inside the committed transaction, and the count is taken after `stop()`, so a second run would show.
  After the green runs and after the failed one no schema, schedule, worker row, plan or tenant of the file was left in the `multi` databases.
- **`worker-lanes.test.ts`:** only the set-up changed (the copy's own database id); no assertion changed.
- **`global-setup.mjs`:** follows `LOGS_TEST_FLAG` as the other test databases do, and runs after the migration of `multi`.
- **Names of the later briefs that `names` does not hold,** against the code: `mayAsk`, `mayWaitDue`, `decideSleep`, `wakeReason`, `wakingSchedules`, `liveWorker`,
  `QUEUE_SETTINGS.perTenant` (2, 1, 1, 1), `ChildConfig`, `rebuildPointers`, `TENANT_BAD_RULE`, `tsImport`, the suites of TS6CS14, and the line ranges given for
  queue.test.ts, cron.ts, app.ts, jobs.test.ts, restore.mjs, aws-files.test.ts, online.ts and `3002`. All are right but for finding 1.
- **The builder's corrections** I checked against the code hold: `routedTransaction` and `onDatabase`; credentials one at a time; the one `dispatch` case in
  registry.test.ts and none in grants.test.ts; `job_cursor_set` overwrites; `feed-expire` over the registry every 10 minutes; suite sums 12,275 and 16,180 s;
  findings TS6A-F5 and F6; the HOWTO and ARCHITECTURE 20.8 sentences; `3020` and `3023` to `3029` free in every branch of origin.
- **Security and scope:** no product code, migration, key, address, copied file or dependency in the diff.

Changed frozen contract files: none.
