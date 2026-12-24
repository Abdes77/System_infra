STATUS: DONE, with one gap: **the whole verify of merge 2 did not finish here.** GitHub's run of the pull request is its closing proof.

# TVSP2 · Merge of main

## Merge 1: main d156b873f (1,708 commits), merge commit 779b96ed3

The merged tree is green on its third whole cold `pnpm verify`. It takes 1,732.4 s, over the 1,000 s limit and the track's 850 s. No test of main and none of this track is lost.

### Readings

| What | Result | Log |
| --- | --- | --- |
| verify 1, cold, 779b96ed3 | red after 1,574.4 s: 1 failed, 83,892 passed | `.tmp/tvsp2/merge-verify-1.log` |
| verify 2, cold, 94205c289 | red after 1,486.2 s: 3 failed, 83,892 passed | `.tmp/tvsp2/merge-verify-2.log` |
| verify 3, cold, 65bc6cdea | **ok in 1,732.4 s**: 83,895 passed, 62 skipped, 0 failed | `.tmp/tvsp2/merge-verify-3.log` |
| `pnpm test:split`, once, 94205c289's parent | ok in 1,787 s: 84,079 passed, 55 skipped (limit 960 s missed) | `.tmp/tvsp2/merge-split.log` |
| `pnpm kpi:k1 --gate`, 491839d8d | 0 leaks, 3,376 cases; tables 123/123, procedures 293/293, jobs 65/65; 211 s | `.tmp/tvsp2/merge-k1.log` |
| `pnpm kpi:k2 --gate`, 491839d8d | 100 %, 19,594 of 19,594; 78 s | `.tmp/tvsp2/merge-k2.log` |
| shared projects in random order | `node` seeds 31, 33, `node-fresh` 31, `browser` 31 green; `node` seed 32: 1 failed, see Flakes | `.tmp/tvsp2/merge-shuffle-*.log` |

Verify 3 covered every phase: ensure, typecheck (78.9 s, turbo forced), lint (15.6 s), check (67.9 s), test (1,732.3 s). `clean-db.mjs` ran before each verify.

**Counts.** Main d156b873f, collected in a worktree of its own: 2,150 files, 83,895 tests. This tree: 2,156 files, 83,957 tests, every one of main's among them. The old baseline had 1,523 files and 57,623 tests; 1,190 of its names are gone, each gone in main too.

### Conflicts (28)

- `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md`: lines added on both sides -> both kept; the track's DECISIONS lines have a heading of their own now.
- `packages/server/src/middleware/rpc.ts`: main: `TENANT_MOVING`, `authorizeProcedure`; ours: `METAS` filled without the JSON Schemas -> main's file with that one change. `procedure-metas.test.ts` passes: same paths, order and metas.
- `packages/db/src/testing.ts`: main: `env` of `withConn`, reporting pools; ours: `openConn`, kept connections, `closeConnections` -> both; `withConn` takes `env`.
- `packages/db/test/isolation-probe.test.ts`: main ends the pools after each case; ours plants the defects in a copy -> both; our own `close()` in `probe()` is gone.
- `tools/db/global-setup.mjs`: main migrates three targets at once; ours holds the test databases first -> hold, then main's three migrations.
- `tools/db/lib.mjs`: main: `asPostgres`; ours: `settings` of `psql` -> `psql` with `settings` through `asPostgres`.
- `tools/db/global-setup.test.ts`, `tools/db/prune-test-tenants.test.ts`: imports of both.
- `tools/test/vitest-projects.test.ts`: main adds the security suite to the isolated ones; ours adds cases of the detector -> both.
- `packages/server/test/request-path/request-path.test.ts`: both repaired the 402 case -> main's file (slices). Our remembered sign-in is no longer used there.
- `packages/records/test/scope-index-review/implies.test.ts`: both check a rule once -> main's `evaluator`, the undo block stays. Our mock of `parseExpr` was needless with it, but git had kept it and this line first said it was gone; the review of merge 1 found it, and it is removed after merge 2.
- `apps/client/test/page-data-settings.test.tsx`: main ends a body that ran out of time; ours stops the clock -> both. The body is awaited before the clock goes back.
- `packages/server/test/inbox/support.ts`: main's channels and mail helpers; ours asks the template version once -> both.
- `packages/server/test/inbox/kpi.test.ts`, `inbox/reconcile.test.ts`, `ai-eval/eval.test.ts`, `background/cron-drain-default.test.ts`, `auth/signin-reset-timing.test.ts`, `auth/signin-second-factor.test.ts`, `limits/signin-before-limits.test.ts`, `request-path/route-limiter.test.ts` (all `packages/server/test`), `packages/server-admin/test/restore/swap.test.ts`: main's cases and our undo block met in the imports -> both.
- `packages/server/test/auth/signin-handoff.test.ts`, `auth/signin-switch-off.test.ts`, `device/open.test.ts`, `connectors/registry.test.ts`: main's new hook or constant beside our undo block -> both; our block comes first, so it runs last.

### Changes git could not see

- `packages/jobs/src/testing.ts`: `drainAsWorker` passes `tenantIds` to `queue.fetch` and `consumeDead`.
- `packages/server/test/ai-eval/builder.test.ts` (chain A's): main's version with our undo block; our remembered sign-in is out.
- `packages/server/test/inbox/ai/kpi.test.ts` and `model.test.ts`: they put `inboxModelHooks` back; the detector does not see hooks set by assignment.
- `tools/test/vitest-projects.test.ts`: a file with the environment `node` may name a page library in a text it checks (main's `packages/site/test/imports.test.ts`).
- `tools/db/global-setup.test.ts`: one `await`, for main's new lint rule.
- `vitest.config.ts`, CI: `tools/test/shards.test.ts` passes, so the three shards of `ci.yml` hold every file of every project, `node-fresh` too. `tools/kpi/k1.vitest.config.ts` takes its settings from our `node-isolated`; `k1-faults.test.ts` passes and compares the file lists.

### What the red runs showed, repaired by cause

1. `packages/ads-wire-meta/test/harden.test.ts`, "ordinary links pass unchanged": **a product bug.** `URL.canParse` of Node 22.24 answers false for a host with a letter such as `ü` once V8 has optimised the call (first at about call 4,300). `URL.parse(…) === null` now, with a case of 20,000 calls that failed before.
2. `packages/server/test/limits/status.test.ts`, two cases: the quotas come in the order their modules were loaded, which another file of the worker can change. The file starts with fresh modules; provoked before and after.
3. `packages/server/test/sso/entry.test.ts`, "the code is mailed only once the answer has been sent": **the test proved nothing.** `testApp().fetch` dropped the `{ outgoing }` it was given, so it passed only while rendering the mail took long enough (failed 1 in 14 and 1 in 19 runs under load, on main's code). `testApp().fetch` hands it on now: 40 of 40 under load. The product was right.

### Changed beyond main's own version, for the reviewer

- Product: `packages/ads-wire-meta/src/media.ts`, `packages/ads-wire-linkedin/src/ads.ts`; `packages/server/src/middleware/rpc.ts` (sensitive: the request path of sign-in and permissions).
- Test helpers in `src`: `packages/db/src/testing.ts`, `packages/jobs/src/testing.ts`, `packages/server/src/testing.ts`.
- Tests of sign-in or isolation: `isolation-probe.test.ts` and the `auth`, `limits`, `device` and `request-path` files above.
- Frozen: none in this merge. `sql-isolation.test.ts` stays as TVSP2S05d recorded it; `contract:record` had nothing to record. The isolation suite is main's, byte for byte.

### Checks changed

- `layout-frozen.mjs`: the reference moves to a merge of main only where git merges the two sides without a hand, or where the file has the hash named for a conflict (`global-setup.mjs`, `lib.mjs`). A changed layout file and a wrong hash were tried and refused.
- `guards.mjs`: an import line both sides changed is compared by the names that came and went. An added `contractToJson` import was tried and refused.
- `baseline-refresh.mjs`: **`--old HEAD` alone did not pass.** It named 5 tests as lost that main had only renamed (a longer title, or another `describe`), because it searches main's text. With the new `--main <report>` it compares with main's real list, and refuses a baseline that lacks any test of main.
- `TVSP2S08.md`, `TVSP2S09.md`: the CI shards, K1's repair, the renamed cases, the size of the suite.

### Flakes and findings, not repaired

- `packages/db/test/migrate/invalid-index.test.ts`, "written with names in capitals": 5 s timeout once (shuffled run, seed 32). Pull request 186 changes this file (`generated: 'skip'`).
- `calendars.test.ts:490` (the `5555` in a random id) did not show up in these runs.
- `URL.canParse` is still used in `packages/server/src/procedures/webhooks.ts`, `sso/connections.ts` and `sso/fetch.ts`: an address with such a host can be refused wrongly there.
- Cases near 5 s in verify 1: `network/harden` 4,986 ms, `import-schedules/leak` 4,949 ms, `assistant-files/readers` 4,940 ms, `permissions/harden-t12d` 4,861 ms, `intake-setup/edge` 4,852 ms. I did not check which have a limit of their own.

### Open points

1. `autobuild/checks/whole-verify.mjs` calls `autobuild/verify-split.mjs`, which main deleted. I did not bring it back: `autobuild/FINDINGS.md` says the permission system refused it as a gate change. With runs over 950 s the gate of TVSP2S08 fails there; main's `verify.mjs --only test --shard n/3` could take its place.
2. Two commands of TVSP2S08 in `autobuild/plan.json` name cases main has renamed (402, `ai-eval/builder`). The brief has the new names; `plan.json` is unchanged.
3. 224 of main's new files run in a process of their own. The undo block would move many to `node-fresh`; the gain is not measured.

### Not proven

- `test:split` and the first K1/K2 ran before the last two repairs. The isolation suite ran again in verify 3.
- `test:legacy`, the browser suite, the K1 self-test and GitHub's run were not done.

## Merge 2: main cc4631227, merge commit 79480a169

### Conflicts (10)

- `docs/DECISIONS.md`: both sides kept; main's lines come last, so main's record line of `sql-isolation.test.ts` is the valid one.
- `packages/db/test/contract/sql-isolation.test.ts` (frozen): main cuts the tables into cases of 20; ours checked six tables at once -> main's file. `tools/contract-frozen.json` holds main's hash; `contract:record` had nothing to record.
- `packages/server/src/testing.ts`: both let `testApp().fetch` hand on `env` -> main's text. Main found the same fault of `sso/entry.test.ts`.
- `packages/server/test/online/0301_record_links.test.ts`: main sets up in a hook and loads one step; ours loaded one step through a folder of its own -> main's file.
- `tools/db/global-setup.mjs` and its test: main rebuilds a grown test database, ours compacted it -> main's files, plus this track's delete of old rows (`deleteOldRows`) with its two cases.
- `tools/db/lib.mjs`: main's file. Our `settings` of `psql` and the lock `run` are gone.
- `tools/db/prune-test-tenants.test.ts`: main moves the cutoffs back (`SHIFT`), ours used a list of tenants (`among`) in the same case -> main's. `among` keeps its own case.
- `vitest.config.ts`: only the comment and reason of `sql-isolation` in `ALONE_FILES` -> main's words. `implies.test.ts` stays out of that list, as TVSP2S06 left it. Sequencer, `node-fresh` and undo blocks are unchanged.

### Dropped of ours, and what main has instead

- `SETUP_COMPACT`, `holdTestDatabases`, `compactGrownDatabases` and the 8 cases of "the cure of a grown test database" -> `tools/db/rebuild-grown.mjs` and `rebuild-grown.test.ts`.
- "ends what the work left open once, with the last teardown" -> main's "ends what the work left for the end once, at the last teardown".
- The four contexts of `sql-isolation`, one case each -> main's slices of the same contexts, and a case that proves the slices are every table.

### Checks changed

- `layout-frozen.mjs`: the hashes of `global-setup.mjs` and `lib.mjs` for this merge. A conflict outside the layout part of `vitest.config.ts` no longer needs a name; the layout part is still compared.
- `guards.mjs`: `sql-isolation.test.ts` and its hash must be the merged main's; TVSP2S05d's version no longer passes.
- `base.mjs`, `layout-frozen.mjs` (review of merge 1): a commit titled as a merge of main counts only when its second parent is on `origin/main`. A made-up one was refused by both in a throwaway clone.
- `baseline-refresh.mjs` (review of merge 1): `--main` refuses a report that lacks a test file of main, and lists names that are skipped now and were not in the old baseline.

### Readings of merge 2

| What | Result | Log |
| --- | --- | --- |
| `typecheck`, `lint`, `check` | ok each, on the final code | `.tmp/tvsp2/merge2-{typecheck,lint,check}.log` |
| The 57 test files that differ from verify 3's tree (main's and this track's) | 1,497 passed, 0 failed, 124 s, on a clean database | `.tmp/tvsp2/merge2-changed.log` |
| Whole verify | **stopped unfinished**, twice: once by me to fix `implies.test.ts`, once on the coordinator's order after 157 s; no failure up to then | `.tmp/tvsp2/merge2-verify-2.log` |

**Counts.** Main cc4631227, all collected in a worktree of its own: 2,162 files, 84,100 tests. The new baseline: 2,168 files, 84,153 tests (62 skipped), every one of main's among them, none newly skipped. 32 names of the last baseline are gone: 9 are this track's own of `global-setup.test.ts`, dropped as listed above, the others are gone in main too.

**The baseline is put together**, because no whole run ended: the results of verify 3 for 2,111 files and the fresh run for the 57 changed ones. The next whole green verify should be compared with it (`count.mjs --compare`).

**A limit of `baseline-refresh.mjs`, old and still there:** it prints "main's own change" for every name main does not have, so also for a test only this track had. The 9 above carry that label wrongly. Read the list, not only the last line.

### Not proven for merge 2

- The other 2,111 test files did not run on the merged tree, though main changed product code they use. They passed in verify 3, before this merge.
- K1, K2 and `test:split` were not run again. Main changed `tools/kpi/k1.mjs` and added `packages/server/test/isolation/whole.test.ts`, which is among the 57 files.
- Main's rebuild of a grown database beside this track's shared workers was seen only through its own tests and the setup of these runs.

### Open

1. The two open points on TVSP2S08 above (`whole-verify.mjs`, the names in `plan.json`).
2. `packages/server/src/auth/after-answer.ts` (main's) adds one process-wide listener each time its module is loaded anew, so `node-fresh` collects them. Found by the reviewer; sign-in code, left alone.
