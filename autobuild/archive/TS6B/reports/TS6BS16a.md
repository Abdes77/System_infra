STATUS: DONE

Documents of track TS6B, added lines only: docs/ARCHITECTURE.md, HOWTO.md, RUNBOOK.md, THREAT_MODEL.md, HUMAN_TODO.md, BUILD_REPORT.md, DECISIONS.md and the comments of .env.example. `git diff --numstat` shows 0 removed lines in all of them. autobuild/state.json was modified before this step and was left alone. Nothing committed or pushed.

## Done when

- `node autobuild/steps/ts6b-checks.mjs docs`: "ts6b docs: ok, the lines of Q30.32 are there, no line was changed" (exit 0).
- `node tools/checks/report.mjs`: "report: ok" (exit 0).
- `node tools/verify.mjs --only check`: exit 0; "check ok: ... selftest", "verify: ok in 115.0 s".
- No added line holds a URL with a password, a key value or an AI model's name (searched over the added lines).

## F5:

Closed by docs/RUNBOOK.md: "## Create a dedicated database" (line 4043: command, what must hold before a tenant), "## A database holds a release back" (4084), "## Retire and remove a database" (4098). The headings named by packages/db/src/create.ts and tools/db/create.mjs now exist. No check was added that asks for every heading the code names (code is frozen for this step).

## For FINDINGS:

New lines, ids from TS6B-F33:

- (TS6B-F33, for TS6D) `purgeTenantBatch` (packages/db/src/purge.ts) always empties the database `platform.tenants.database_id` names (cached up to 60 s). A move that empties its source or an aborted target with it would delete live rows. Nothing calls it so today. Before Q30.57: a form that names the database and refuses the tenant's current one.
- (TS6B-F34, for TS6D) The phase of the generated tables reads each tenant's `database_id` once at its start; a tenant moved while it runs can have `ddl_pending` cleared at its old database. Read, not reproduced.
- (TS6B-F35, for TS6E) A `NEON_PROJECT_ID_<ID>` that names the wrong project is not noticed: neither lifecycle/branch.ts nor packages/db/src/snapshot.ts compares the snapshot's own id.
- (TS6B-F36, low, keeper) tools/neon-mock/test/server.slow.test.ts, "drops leftovers older than an hour ...", can fail when another file's stand-in makes its first project at the same time. Not seen since.
- (TS6B-F37, low; merge review N1) A dedicated registry database that is not written to is served without the role check; a query on the first connection of a sealed pool (packages/db/src/tenant-db.ts) would close it. Comments in role-safety.ts and registry-write.ts say "used" where the fact is "written to". (N2 of that review is TS6B-F32 (c).)
- (TS6B-F38, low) `worker_down` ends after 24 hours of silence though nobody runs the jobs; for kind `staff` nothing else reports it.
- (TS6B-F39, low) A region with only dedicated databases would never be ready after go-live: `queueDatabaseIds` asks shared ones only. By reading.
- (TS6B-F40, low) Nothing names a staff project that still has `DISPATCH_TENANT_DATABASE_URL_<ID>` after go-live.
- (TS6B-F41, low) In a fresh split run the first cases of packages/server-admin/test/jobs.test.ts can miss database `b` (registry list cached 60 s).
- (TS6B-F42, low) `automations.results`: a hanging database with many due tenants lets the hourly pass get through one tenant a minute; a job that failed for good holds back that tenant's pass up to a day; a tenant with a due total but without `automations.trials` gets an audit row each hour.
- (TS6B-F43, low) The role check opens one connection to every shared registry database at once, per new process and uncached health answer; the wait for the advisory lock of the roles' mark has no time limit.
- (TS6B-F44, low) The last line of `pnpm db:create` (tools/db/create.mjs) still says jobs and copy reach the database "only with track TS6C".
- (TS6B-F45, for TS6D, TS6E) A move or restore that fills a database tests `state = 'active'` and the removal marks in its own statement, or holds `erp:db-create:<id>`: a removal does not look at `hosting.tenants` again before it drops.
- (TS6B-F46, low, main's) "TUI02-F1: the role variables and links ..." (packages/server/test/procedures/builder-portal-roles.test.ts) met its 5 s limit once in a full verify.
- (TS6B-F47, low, other tracks') tools/money/default-entities.ts, tools/jobs/rebuild.ts, tools/files/move-logos.ts and tools/staff/owner.mjs repeat an unknown argument.
- (TS6B-F48, low) `set-credential` for the migrator of a database in use tells it by its own id only: the same id of another platform passes until the next gate.
- (TS6B-F49, medium, for TS7C; C18) After a switch with the `STANDBY_*` secrets removed and the migrator's URL unchanged, the release migrates and checks the fenced old primary.
- (TS6B-F50, low; C22) From the day `main` has a database of its own, the release and the gate look at the platform database in its place (ci.yml sets `MIGRATOR_TENANT_DATABASE_URL` from the platform's secret).
- (TS6B-F51, low, keeper; P5) A database that takes the connection and never answers holds `pnpm db:migrate`; `timeout-minutes` ends the release without naming it.

Closed (not filed before, or an added word on the old line):

- C12, C19, C21: closed by chain F's repairs 18 (docs/DECISIONS.md, with tests), in main.
- C17 (a), (b): closed by the same. C17 (c) with the open half of TS6B-F16's C3 sequence B: closed by this track, job `deploy` asks the gate again; rule "deploy looks at every database again before it runs a package outside the lockfile" (tools/checks/test/ci-workflow/ci-workflow.test.ts). What remains: a database opened from an older checkout between that look and the last deploy step.
- TS6C-L2-1: closed by TS6BS14d ("dispatch-own-ring: ..." in packages/db/test/registry/dispatch.test.ts, "only-workers: ..." in packages/server/test/isolation/dispatch-role.test.ts). TS6C-L2-4: repaired, as its own line says.
- TS7B-F3: closed by TS6BS09b (confirmed by the report of TS6BS13b). TS7B-F5, TS7B-F6: closed by TS6BS13b.
- TS6A-F1: closed by TS6BS06. TS6A-F2: closed by TS6BS08.
- TS6B-F3: closed by 1dfc31f3c. TS6B-F5: (a) closed by TS6BS14a, (b) by owner-lists.slow.test.ts; (c) to (e) stay. TS6B-F10: closed by TS6BS14a. F1, F2, F4 stay.
- TS6B-F19: repaired in main, 1aa30cc459 (shared-list.test.tsx waits for the router). TS6B-F20: 425d7aca5a (`jsonBody` reads any length). TS6B-F21: c3f58a67da (shared rule named `constructor`).
- TS6B-F6 to F8, F13, F14, F16 (its other half), F17, F22, F23, F26 to F30, F32 stay open; F15 stays open for its test alone. F18 and F31 say themselves they are repaired. TS6B-F24 holds what is left of the security review's F4.
- The security review's F1 to F4 were repaired with tests before this step; F6 is filed (F22, F23); F5 is closed here.
- docs/contracts/tenancy.md, note on 4.3, does not name the registry's databases yet (frozen; next change).

For the trunk: E3 (more than 1,000 Neon projects): the build makes one project per database and refuses with a sentence when Neon refuses; no real limit was read. The check stays owner work (docs/HUMAN_TODO.md, TS6B-1).

## Deviations:

- TS7B-F3 is named closed by TS6BS09b, as the report of TS6BS13b says, not by TS6BS13b.
- TS6B-F18 is not listed as open: its line says it was repaired on 31 December.
- The hardening list's proposed line about one bad database silencing alert rules is not filed: the loops now ask each database alone.
- P8 and P9 are not filed: the security review finds both repaired.
- The new BUILD_REPORT rows stand at the top of the table "Suites" (docs/DECISIONS.md).

## Not confirmed

- No command of the new chapters was run: they were read in the code. This includes the release workaround with a standby, the order for `pnpm portal:end-links` on a restored registry database, and `--host local --target dev`.
- The tests named as proof were not run by this step; suite readings are those of TS6BS15a.
- Nothing about a real Neon project, real host, GitHub run of the changed jobs or hosted database.
- The provider facts in HUMAN_TODO (RDS, Neon plan, key kinds) are taken from the briefs and reports.

## Skipped:

- Live check `pnpm test:live neon` (no key here): docs/HUMAN_TODO.md, TS6B-1.
