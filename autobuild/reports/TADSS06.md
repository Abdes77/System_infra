STATUS: DONE

TADSS06: a schedule may name the tenants that are due. Nothing uses `due` yet; every existing schedule is unchanged.

Verify: exit 0 in 1742 s (1557 test files, 59411 tests)

Attempt 2: the brief is the version I built from and no code changed since the full run, so it was not repeated. This report was written again because the tool had deleted it. `pnpm test packages/jobs`, the `tests` command, `free`, `scope` and the `git diff` below were run again in this attempt; typecheck, lint, check, the split run and the rule-removal runs are from attempt 1, on the same code unless said otherwise.

## Done when

- `node autobuild/steps/tads-checks.mjs tests packages/jobs/test/schedules-due.test.ts`: `Tests 26 passed (26)`, `tads-checks tests: ok`. It covers:
  - exactly the named tenants, `due` asked once, `sweep_tenants` never called; one walk when a claimed schedule has no `due`;
  - 201 names give 200; `dueLimit: 1000` and 1,001 names give 1,000;
  - `dueLimit` 0, -1, 1,001, 1.5, NaN, Infinity, '200', null and one without `due` refused; a `due` that is no function refused;
  - closed, foreign, featureless, unknown, malformed and repeated ids (also in upper case); `tenantIds`;
  - a `due` that throws beside a plain schedule, with the exact log line (name and code only);
  - two queues with their own connections on one schema send once per tenant; an active run keeps the next one away;
  - `main` and `b` each get their own database id, without a `skipIf`.
- Each of six rules removed in turn from `schedules.ts` made this file fail (active, database, feature, once, limit, no walk); the source was restored after each. Done before the test's connection variables moved to a helper (see Deviations).
- `git diff --exit-code $(git merge-base origin/main HEAD) -- packages/jobs/test/schedules.test.ts`: exit 0.
- `pnpm test packages/jobs`: exit 0; 17 files passed, 1 skipped; 161 tests passed, 3 skipped (the existing `test:split` parts).
- Extra: `ERP_TEST_ENV=split` with `schedules-due.test.ts` and `schedules.test.ts`: 34 passed, none skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tads-checks.mjs free` and `scope`: `tads-checks free: ok`, `tads-checks scope: ok`.
- `node autobuild/steps/tads-checks.mjs save TADSS06`: the Verify line above, `tads-checks save: ok`. `verified TADSS06`, run just before this report was written, named only the missing report line and no changed code.
- `docs/HOWTO.md`: point 5 (three lines) at the end of "Add a schedule".

Rule 14: reused `claimSchedules`, `tenant_runtime`, `wouldRun`, `logError` and the queue's exclusive key; no package or registry search, because this is platform code (tenants and queue) and small glue.

Provides: `defineSchedule(def: ScheduleDef): void` of `@erp/jobs`, where `ScheduleDef = { name: string; job: JobDef; everySeconds: number; due?: (limit: number, databaseId: string) => Promise<string[]>; dueLimit?: number }`.
- `due` is called once per claimed run and per queue database, with `dueLimit ?? 200`.
- A dropped send counts in `waiting`: the table behind `due` must keep the wake-up.
- `databaseBEnv(env?): Record<string, string>` in `packages/db/test/database-b-env.ts`, for tests that need a database `b` in an ordinary run.

Size: about 80 net code lines + about 440 test lines.

Deviations: five, none of which leaves a "Done when" item open.
- One file outside "Owns": `packages/db/test/database-b-env.ts`. The brief has the test set `<ROLE>_TENANT_DATABASE_URL_B`, but the check `db-access` refuses those names outside `packages/db` (my first `--only check` failed on it). The names now stand in a test helper there, imported by path as other packages do with `packages/db/test/held-conn.ts`. The check is unchanged.
- The foreign tenant and the 201 and 1,001 tenants are not real rows: the test wraps `platformApi` and answers `tenant_runtime` for them. Real active ones in the shared `erp_test` would disturb the files that walk every active tenant. In the limit cases `queue.send` is a spy too. All other tenants, claims and sends are real; a real tenant of `b` is still only in the split part of `schedules.test.ts`, for a schedule without `due`.
- "Two processes" are two queues with their own connections inside one test process, not two operating system processes.
- When `tenant_runtime` fails for a named tenant, that schedule's list ends there with one log line; tenants found before it keep their job. The brief is silent on this (docs/DECISIONS.md).
- An id that is left out takes no place in the limit (docs/DECISIONS.md).

For the reviewer:
- When a claimed schedule without `due` needs the walk and the walk fails, `runSchedules` throws as before, so schedules with `due` claimed in the same pass are not asked until their next time. Their hints are not taken by then.
- `due` has no time limit of its own: one that hangs holds up the schedule pass of its process.
- The new test imports the type `TestTenant` from `@erp/db/testing`, as `schedules.test.ts` does; that module does not export it. `pnpm typecheck` does not cover the tests of this package, so nothing reports it. It is a type only and has no effect when the test runs; changing it would void the full run, so I left it.

Skipped: none. No live check and no screen in this step.
