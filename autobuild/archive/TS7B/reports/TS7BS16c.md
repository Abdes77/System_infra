STATUS: DONE

The work of the earlier attempt was put back with the `git apply` line of the brief, compared with the brief item by item, and every command of "Done when" was run again. Changed in this attempt: two passages were wrapped again (docs/HOWTO.md "Add an open webhook route", item 2; the comment of `localDatabaseIds`), before any of the runs below. No behaviour changed.

Verify: exit 0 in 1816 s

## What the step holds

1. **Closed.** tools/regions/set.mjs: `OPENING_WAITS_FOR = ['TS6B', 'TS6C', 'TS7B-F2', 'TS7B-F3']`; `--open true` for a region beside `eu` is refused, exit 1, one line, before a connection, unless the platform URL names this machine. `--list`, `--open false`, `eu` and a local database work as before. The new cases of set.test.ts are one added block; no existing case changed.
2. **Fresh.** closed.test.ts and region-closed.test.ts: on a freshly migrated platform database with an accepting `na1` and a usable hosting project, the closed row alone refuses `na`. The last case of each opens `na` as the migrator, and the same process takes it.
3. **Guard over a reporting copy.** Nothing added. autobuild/reports/TS7B-merge-main-1.md names the repair and its three cases, in packages/db/test/regions/guard.test.ts, "the reporting copy of a database": "of another region is refused before a connection, though the environment names it"; "serves where its region is served, and what was kept of it serves nobody else"; "is refused again to what provisioning left behind while the copy was looked at". Together they cover the brief's case: `WrongRegionError`, no connection to `na1` or its copy, also with a state kept as usable from before.
4. **One bad credential.** `tenantDatabaseIds` has the option `onUnopened`, which only `localDatabaseIds` passes: a `SealError` leaves out that database with one line `regions.credential_unopened {"id":...,"role":...}`. Everything else that fails keeps the whole-list fallback and `regions.list_failed`.
5. **docs/HOWTO.md**: "Add an open webhook route" and "Loop over tenants or databases in client code". The names in both were looked up in the code.

## Done when

- **`pnpm verify` exits 0.** One full run in the background with nothing beside it, log in `.tmp/ts7b-verify.log`: `verify: ok in 1815.6 s`; `Test Files 1820 passed | 27 skipped (1847)`, `Tests 72904 passed | 50 skipped (72954)`. No test failed. The step adds no skip.
- **`pnpm test tools/regions/test/set.test.ts packages/server/test/regions/closed.test.ts packages/server-admin/test/tenants/region-closed.test.ts`**: exit 0, 3 files, 50 tests passed.
  - The last two fail when `na` starts open: with `update platform.regions set open = true where id = 'na'` run right after `regionScratch()` in both files, exit 1, `6 failed | 2 passed (8)`; the two that passed are the last cases, which open `na` themselves. Both files were then restored from a copy.
- **`pnpm test packages/db/test/regions packages/db/test/registry packages/db/test/hosting packages/db/test/role-safety`**: exit 0, 25 files, 304 tests passed.
- **`pnpm test packages/server/test/regions packages/server/test/signup packages/server-admin/test/tenants packages/jobs/test/region-loops.test.ts packages/jobs/test/region-databases.test.ts`**: exit 0, 27 files, 246 tests passed.
- **`pnpm test packages/server/test/isolation/regions.test.ts`**: exit 0, 18 tests passed; the step does not change the file.
- **`ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts tools/dev/test/regions-signup.slow.test.ts`**: exit 0, 2 files, 7 tests passed, both files unchanged.
- **`pnpm kpi:k1 --gate`**: exit 0 in 223 s. `K1: 0 leaks (2843 cases, 0 failed; tenant tables covered 106 of 106; tenant procedures covered 251 of 251; tenant jobs covered 54 of 54)`.
- **`pnpm kpi:k2 --gate`**: exit 0 in 90 s. `K2: 100% (19008 of 19008 matrix cases pass, 0 fail ...)`. The run updated autobuild/kpi.json.
- **`node tools/checks/region-sweeps.mjs`**: exit 0, `region-sweeps ok: 591 files`. **`node tools/checks/frozen.mjs --reviewed`**: exit 0, `frozen ok: 53 frozen files match the manifest and are reviewed`.
- **`git diff --numstat $(git merge-base HEAD origin/main) -- docs/HOWTO.md`**: `64 0`, no removed line. Run as `git diff --numstat origin/main`, which is the same commit (4f3f199ba is the merge base).

Changed assertion: one, as the brief says. database-loops.test.ts, "a credential of na1 that does not open ...", now expects exactly the line `regions.credential_unopened` that names `na1` and no other `regions.` line.

## Notes

Deviations:
- A **missing** `DATABASE_SECRET_KEYS` also keeps the whole-list fallback, although it ends in a `SealError`: with no key nothing can open, and the existing case of role-safety.test.ts ("a missing key ...") expects `regions.list_failed` (DECISIONS).
- The cases use `0.0.0.0:1` as the host "that fails at once" for `--open false`, `--list` and `eu`: it is none of the three names of this machine and is refused immediately, without a name lookup.
- "This machine" is also checked as the driver reads the URL, because a `host` in the query wins over the URL's own (DECISIONS).
- "Add a region" is left to TS7BS19.

Limits known and left:
- A tunnel from a local port to a hosted database looks like this machine, so the refusal does not see it (DECISIONS). A person with the migrator's URL can also change the row by hand; the refusal guards this repository's command only.
- The refusal points to docs/RUNBOOK.md, "Open the North American region". That section does not exist until TS7BS19 writes it.
- The other code in the repository that opens a region is `openRegion` of tools/db/regions-target.mjs, whose URLs are those of `localDbEnv` (`localhost`); it is unchanged.

Rule 14: no search, as the brief says. UI deferred: none.

Skipped: none

Flaky: none

For docs: RUNBOOK needs the section "Open the North American region" under exactly that heading (the refusal of `pnpm regions:set` names it); it says that `OPENING_WAITS_FOR` in tools/regions/set.mjs must be empty first, and who takes out which name (`TS6B`, `TS6C`, `TS7B-F2`, `TS7B-F3`). RUNBOOK also needs the log lines `regions.credential_unopened {"id","role"}` (that database alone is left out: seal its credential again) and `regions.list_failed` (whole list; the ids of the environment are used). ARCHITECTURE: the closed row of `platform.regions` is the only switch, no feature key; `localDatabaseIds` leaves out one database whose credential does not open. HOWTO: nothing more from this step.
For HUMAN_TODO: none
For THREAT_MODEL: a sealed credential that does not open costs its database alone and is logged by id and role, and the role check still refuses an unsafe role on every other database; `pnpm regions:set` refuses to open a region beside `eu` on a hosted platform database while `OPENING_WAITS_FOR` names anything; what remains is a tunnel through a local port, and the migrator's own SQL.
