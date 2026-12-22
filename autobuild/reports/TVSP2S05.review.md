No code or test changes needed. Two text changes, listed first.

## Found

1. Minor, wrong number. The `drain.test.ts` line in `docs/DECISIONS.md` and the matching `Repaired:` line in the builder's report say the replaced sleep was "(EXPIRE_SECONDS + 1) s = 4 s". That file's EXPIRE_SECONDS is 6, so the sleep was 7 s, which the times confirm (12.36 s -> 5.19 s). The code is right: it moves the job by `EXPIRE_SECONDS + 1`. Changed: a `- TVSP2S05 (review):` line at the end of `docs/DECISIONS.md`. The builder's report is left as it is.
2. Asked for by the brief: the TVSP2S04 row of `autobuild/FABLE_OWED.md` now says "withdrawn 22 December 2026: the file is main's version again". This is the only file under `autobuild/` I edited besides this report.
3. Not changed, for a later batch: `packages/jobs/test/run.test.ts` has the same cause ("sleep(2_500); // past the scratch expiry of 2 s", there since 8 December). `scratch.age` would remove about 2.5 s. The builder's "Not repaired" list does not name it.

Changed product files: none by this review. Against main the step's own are packages/jobs/src/worker.ts and packages/db/src/testing.ts; apps/client/server/index.ts is main's version again (the diff against 6befe96f is empty).
Changed sensitive files: none by this review. apps/client/server/index.ts is back at main's version, as above.

No frozen contract file changed. No third-party file was copied.

## Checked by reading, against merged main 6befe96f

- The seven repaired test files: main has not changed any of them since the build, so no new case falls outside a repair. Every assertion, case, round and timeout is still there. No work moved into a hook, and no `vi.waitFor` or `expect.poll` was added.
- `scratchQueue().age`: pg-boss 12.41.0 expires a job on `started_on + expire_seconds` and claims a queue by `COALESCE(monitor_claim_on, monitor_on)`. Those are the columns the helper moves, for one active job and its queue in the file's own scratch schema. If no active job matches it throws before the commit.
- `scheduleEveryMs`: the default is SCHEDULE_EVERY_MS, and only `schedules.test.ts` passes it. The "runs nothing more within the interval" pauses now hold several passes; before, they held none.
- `mail-socket.test.ts`: imapflow 2.12.2 clears its connection timer and arms the greeting timer in the same connect callback, so the timer that fires is the greeting one. On the fake clock the elapsed-time assertion can hardly fail by itself; a longer product timer would show as the case's own timeout instead.
- TVSP2S03's repairs: `evaluate` still validates through `parseExpr` of `expr/schema.ts` (`implies`), and `gatherReadinessFacts` still opens one queue per id of `dispatchDatabaseIds(env)` (`ready-route`). `request-path.test.ts` and `tools/tenant-restore/test/cli.test.ts` equal main's.
- `autobuild/checks/reworded.txt`, both confirmed as the same check. `worker.test.ts` holds the same rows in `killed` and compares the same states with `['active']`. `implies.test.ts` has the same condition and `toBe(true)`; only the failure text is made once per rule.

## Checked by running

- Each of the seven files alone (`.tmp/tvsp2/s05-review-<name>.json`): mail-socket 17/17 in 2.90 s, schedules 7/8 in 6.91 s (the split-only case skipped), drain 9/9 in 5.47 s, dead 3/3 in 0.33 s, queue-dead 2/2 in 0.14 s, queue 21/21 in 4.49 s, worker 7/7 in 25.98 s. `count.mjs --compare` names none of them.
- The "never greets" case 10 times in a row, on an otherwise idle machine: 10 passed.
- Mutation: with `age` made to move the job's start by 0 s, exactly the four expiry cases of dead, drain, queue-dead and queue fail. Restored, 35/35 pass. I did not mutate the `worker.test.ts` SIGKILL case: without `age` it would only be slower.
- `step-files.mjs TVSP2S05` with the four named files: ordinary mode 11 files, 139 passed and 1 skipped; split mode 140 passed.
- `sensitive-k.mjs --step TVSP2S05`: K1 0 leaks (2510 cases), K2 100% (13003 of 13003).
- guards, loosening, scripts, report-lines, typecheck and lint: exit 0. report-lines ran before this file existed.
- `pnpm check:deploy-build`: ok, 3 functions built and served.
- `node autobuild/checks/clean-db.mjs` ran last: erp_test rebuilt.

Not run: `node tools/verify.mjs --only check` as a whole, because it includes the selftest the brief leaves to the gate (only its deploy-build part was run); and, as the brief says, `pnpm verify`, the shards, `test:legacy` and `test:split`.
