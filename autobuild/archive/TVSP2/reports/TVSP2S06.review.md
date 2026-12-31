# TVSP2S06 · Review

Two leaks of shared state between files found and fixed. No test was lost, weakened or left in no project. No later file was seen failing because of either leak.

## Fixed

1. **Medium: a shared file left the sign-in instance built for another address.**
   `packages/server/test/tenant-domain/deploy-mode.test.ts` (moved to `node` by this step) and `packages/server/test/auth/deploy-mode-session.test.ts` (shared before it) stub `APP_DOMAIN` and `AUTH_SECRET` in a loop. The new reason "stubs what a module keeps" only saw a literal `vi.stubEnv('APP_DOMAIN', …)`.
   - Shown with a temporary test run after each of them in one worker: the process's client instance had the fallback address `https://erp-….vercel.app` instead of `https://app.erp.test`. The passkey host and the sign-in error page are fixed at the same moment.
   - The pattern in `vitest.config.ts` now also finds a stub by a computed name in a file that lists one of those variables. It moves five files, which got the block for fresh modules: the two above, `packages/server/test/portal/host.test.ts`, and `deploy-mode-review.test.ts` of `server` and of `server-admin`.
   - `node` has 743 files now, `node-fresh` 228; `node-isolated` is unchanged. New assertions are in `tools/test/vitest-projects.test.ts`.
2. **Low: the job error reporter stayed set.**
   `packages/server-admin/test/cron/cron.test.ts` and `parts.test.ts` (both moved by this step) call the staff cron route, which registers the staff jobs and their reporter. Their hook called `resetJobs()`, which leaves the reporter. They now also call `configureJobs({})`, and a new case in `vitest-projects.test.ts` checks this for every shared file that calls that route.

`docs/DECISIONS.md` has one `- TVSP2S06: (review)` line for both.

Changed product files: none
Changed sensitive files: vitest.config.ts, packages/server/test/auth/deploy-mode-session.test.ts
Changed frozen contract files: none, by the step or by this review.

## Checked

- **Isolation.** The isolation and permission suites are all still in `node-isolated`. `workersFor`, the lanes, the sequencer and the global setup are not touched by this review.
- **Edits to test files.** Over all changed test files except those of `tools/test`, `tools/db` and `kpi.test.ts` (read separately), the removed lines are imports, comments and one renamed variable. No assertion is removed.
- **Seams.** I read the source of nearly every entry of `MODULE_STATE_SEAMS`; each does what the list says. `registerSender` was not found by my search and is not checked.
- **Mocks.** Vitest 5.1.2 clears the mock registry after every file, also with `isolate: false`.
- **What files leave behind**, by a temporary setup file that compared globals, built-in prototypes, `process.env`, working directory, listeners, page and storage around each file:
  - all 302 `browser` files, all 223 `node-fresh` files, and 293 `node` files (nearly all those moved by this step or with an undo of their own, and those that use the app or jobs);
  - for the `node` files also jobs, schedules, reporter, database role, clocks, step runners and the sign-in address;
  - only library helpers on `globalThis` remained once item 2 was fixed. The other `node` files were not looked at this way.
- **Global setup.** Read only: the shared and exclusive lock, the refusals, the time limits and the closing of connections are as the brief asks. No setup or vitest process was left after my runs.

## Runs after the fixes

- The four unit test files with `global-setup.test.ts` and `close-connections.test.ts`: 126 passed.
- Each of the 8 changed test files alone: passed; `count.mjs --compare` names no loss in them. The command itself ends in FAILED, because the reports hold only these 8 files and every other baseline file counts as missing.
- The same 8 files with the split databases: 224 passed.
- `node-fresh` shuffled, seed 21: 2,988 passed, 3 skipped.
- `typecheck`, `lint`, `check` and `pnpm test:collect packages apps tools`: ok.
- `guards`, `loosening` (flags 0 -> 0) and `scripts`: ok. `s06-report` failed only because `deploy-mode-session.test.ts` was not named; it is named above, and I did not run it again.
- Not run, as the brief says: `pnpm verify`, the test phase, the shards, `test:split`, the self-test, the harness. So the times in the builder's report are from before these fixes.
- `clean-db.mjs` ran last.

## Findings, not changed

1. **The detector does not search product code** (its design). A route or function that sets module state, as in item 2, is not seen, and a new test file is shared by default. TVSP2S08 should say so in `docs/HOWTO.md`.
2. **Fresh modules do not undo state on `globalThis`**: the log flag (`setLogFlagClock`, `useTestLogFlag`) and the tenant work wait (`setTenantWorkWaitMs`). Every file that uses them today puts them back itself, but the detector would accept a fresh file that does not.
3. **`closeConnections` works once per load of its module.** It stops listening at the first call, so connections opened later stay for their 20 s. Only its own test calls it twice.
4. **`docs/ARCHITECTURE.md` and `docs/HOWTO.md` still describe the old projects** (TVSP2S08).
5. **The first lever's three parts were not measured apart**, which the builder's report says itself. KVSP1 is missed by 10 s (860 s against 850 s).
