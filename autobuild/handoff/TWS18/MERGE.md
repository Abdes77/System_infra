# TWS18, closing: the merge of main (brief for its builder)

A merge of `origin/main` 25691b4a5 into `claude/final-build-tws18-e` is in progress in the working tree (`git merge --no-commit` was run; the files under autobuild/ are settled). You resolve the rest, repair what it breaks, prove it and **do not commit, push or abort**: the session that started you does the commit.

## Rules
- autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding", 1 to 10, and CLAUDE.md. Keep both sides. Nothing of main is lost, nothing of the track is lost. No test, check or limit is weakened, raised or skipped.
- pnpm-lock.yaml: main's side, then `pnpm install`. tools/contract-frozen.json: main's side, then `pnpm contract:record` and the record lines in docs/DECISIONS.md the check asks for (docs/HOWTO.md, "How to change a frozen contract"). docs/BUILD_REPORT.md's security line: `node tools/checks/findings.mjs --report --write`. docs/KPI_LOG.md: both sides, by date. autobuild/kpi.json is done: main's readings and our KWS9.
- Main moved far since our base. Read main's version of each conflicting file first, then carry our change into it (`git diff ff1486ad0 HEAD -- <file>` shows ours).

## To carry and to check
1. K1 is stricter in main: a table that names a tenant (tenant_id, organization_id, reference_id) must be in the fingerprint of packages/server/test/isolation/whole.ts. `platform.door_marks` has its keys hashed: see what the check says; never an exemption that is not true.
2. `pnpm check` has `json-types`: every `postgres(` call needs the shared JSON types; our tests, tools/kpi/sites/kws9* and scratch connections too.
3. No `URL.canParse` in our code. Lint refuses `if (!kept()) fresh();` in packages/site/src/client/ticket.ts: `void fresh();`.
4. fast-check is 5.x in main: every `fc.assert` of an async property is awaited.
5. docs/contracts/tenancy.md: clause 1.7 disagrees with the three `door_*` rows about `erp_admin`; the rows are right (`erp_client` only). Correct the clause's words, with its record line. It is a frozen contract: say exactly what changed in your report.
6. docs/RUNBOOK.md gets the lines of TWS18-F11 (the door's table over 1 GB: the alarm and what to do) and TWS18-F13 (a process that still answers `DoorUnavailable` after the database is back is started again). Their text stands in docs/DECISIONS.md under TWS18S14b.
7. Keep the signature of `countDoor` and the type `WindowRule`: TWS9 uses them.
8. `door-clean` (packages/server/src/cron.ts) must run in every billing stage: it belongs to no tenant. If main's cron or job runner now skips restricted accounts or asks each entry for a value, give it the one that always runs; if main has no such form yet, change nothing.
9. packages/db/test/door-marks.test.ts, "cancels the query and gives its connection back, for more calls than the pool has", once took 5,010 ms in a full run (335 to 1,067 ms otherwise) and hit its 5 s limit. Find why it can take that long beside other tests and repair the cause in the test's own way of working (waiting on what it needs, not on time). The 5 s limit and what the case proves stay. If no cause can be shown, say so and change nothing.
10. The restore manifest and every new check of main that now asks something of our files: satisfy it by adding what it asks for.

## Prove it
Never two vitest runs side by side; no browser suite and no KPI (they run after you). Local database first: `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; `erp_test` may hold an older schema.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `pnpm test` of: packages/server/test/sites, packages/server/test/images, packages/server/test/isolation/{sites-door,client-functions,platform-api}.test.ts, packages/db/test/door-marks.test.ts, packages/db/test/client-role*, packages/site, tools/kpi/test/kws9.test.ts
- one full `pnpm verify` to its end, exit 0, its time and counts in the report. A red test that is not the track's and not in a file the merge conflicted in: run that file once more alone, name it, change nothing. Known reds of main: totals-tenant-parallel, billing-stage/states, resolved-cache set-up, export-delete, cross-cutting sign-in 11 and 12, knowledge/profile line 153, prune-test-tenants at 120 s, isolation/{experiments,schedule,lifecycle}, assistant-files/readers, restore/import-schedules A10, ads-text hardening.
- `node tools/checks/frozen.mjs --reviewed` will ask for an independent review of the frozen change: that comes after you; say what it prints.

## Report
autobuild/archive/TWS18/reports/MERGE.md: first line `STATUS: DONE` or `STATUS: BLOCKED`; each conflicting file with what was kept from each side; what was repaired beyond the conflicts; the ten points above, each with its answer; the frozen files changed, by full path; the commands with exit code, time and counts; the line `Verify: exit <n> in <s> s`.
