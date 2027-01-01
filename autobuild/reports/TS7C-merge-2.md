# TS7C merge 2: independent review of the merge of main 20ffb9115 and its repairs

Model: Fable, a session that did not see the work
Head reviewed: 886bdce9ca4fd8712523472c394b621acac27177

Merges reviewed:
- `3f5f5046d0`: main `20ffb911521439d5efb350d7bc26b8cfb56ed7bd` into `898ac85fa7` (merge base `b97228fce`), read as `git show --remerge-diff`.
- The repairs `93b26dc004`, `1c1b09d731`, `718dcf8e10`, `9059f7f2d3` and the notes commit `886bdce9ca`, read as `git diff 3f5f5046d0 886bdce9ca`.
- The merger's notes (`autobuild/reports/TS7C-merge-2-notes.md`) were read after the code; what they claim was tested where a run could test it.

Verdict: the join may stand. M1 to M6 are repaired (see `Second look:`); M7 and M8, found at the second look, are open, concern a switch that fails closed and no isolation, and can be lines of the steps that store standby credentials. No order of events was found that gives a caller another tenant's or another region's rows, skips `hosting.enter`, skips the region guard for `client`, or runs work twice that a started transaction may have done.

Files:
- packages/db/src/migrate.ts: right
- packages/db/src/schema/platform.ts: right
- packages/db/src/index.ts: right
- packages/db/src/tenant-db.ts: right
- packages/db/test/write-path/exports.test.ts: right
- tools/checks/ci-workflow.mjs: right
- .github/workflows/ci.yml: right
- tools/standby/migrate.mjs: right
- docs/contracts/tenancy.md: right
- tools/accept/suites.json: right
- package.json: right
- packages/db/src/registry.ts: right
- packages/db/src/reporting.ts: right
- packages/db/src/connection-failure.ts: right
- packages/db/src/queue.ts: right
- packages/db/src/purge.ts: right
- packages/db/src/queue-figures.ts: right
- packages/db/src/seal.ts: right
- packages/db/src/standby-registry.ts: right
- packages/db/src/registry-write.ts: repaired: needed, see M8
- packages/db/src/hosts/database-roles.ts: right
- packages/db/src/hosts/roles.ts: right
- packages/jobs/src/lane.ts: right
- packages/jobs/src/worker.ts: right
- packages/jobs/src/rebuild.ts: right
- tools/jobs/rebuild.ts: right
- tools/standby/swap.mjs: right
- tools/standby/registry.mjs: repaired: needed, see M7
- tools/standby/switch.mjs: right
- tools/standby/secrets.mjs: right
- tools/standby/roles.mjs: right
- tools/standby/after-switch.mjs: right
- tools/standby/hosting.mjs: right
- tools/standby/targets.mjs: right
- tools/standby/targets.json: right
- tools/standby/connect.mjs: right
- tools/db/feed-reset.mjs: right
- tools/db/lib.mjs: right
- tools/db/prune-test-tenants.mjs: right
- tools/contract-frozen.json: right
- .env.example: right
- packages/server/src/middleware/rpc.ts: right
- docs/acceptance/suites.json: right
- packages/db/test/connection-failure.test.ts: right
- packages/db/test/reporting-fallback.test.ts: right
- packages/db/test/reporting-identity.test.ts: right
- packages/db/test/hosts/roles.test.ts: right
- packages/db/test/registry/pools.test.ts: right
- packages/db/test/registry/dispatch.test.ts: right
- packages/db/test/registry/standby-seal.test.ts: right
- packages/db/test/registry/fenced.slow.test.ts: right
- packages/db/test/registry/reporting-switched.slow.test.ts: right
- packages/jobs/test/registry-databases.test.ts: right
- packages/jobs/test/rebuild.test.ts: right
- tools/standby/test/hosting.test.ts: right
- tools/standby/test/regions.test.ts: right
- tools/standby/test/registry.test.ts: right
- tools/standby/test/switch-registry.test.ts: right
- tools/standby/test/switch-registry.slow.test.ts: right
- tools/standby/test/switch-many.slow.test.ts: right
- tools/standby/test/switch-region-lost.slow.test.ts: right
- tools/standby/test/targets.test.ts: right
- tools/standby/test/no-leak.test.ts: right

Findings:
M1 | medium | packages/db/src/queue.ts:235 (packages/db/test/queue-contract.test.ts:22-26) | Shown by a run. The repair `1c1b09d731` exports `refusedConnect` from queue.ts for the lane, and the contract comment at the top of the file (lines 7 to 191) does not name it. `pnpm test packages/db/test/queue-contract.test.ts` fails at this head: "names every exported value of the file", `expected [ 'refusedConnect' ] to deeply equal []`. The file is part of `pnpm verify`, which the merger did not run; of the 121 files of `packages/db/test/*.test.ts`, `role-safety`, `tenant` and `security` it is the only red one (2,428 of 2,429 tests pass). | repaired in packages/db/test/queue-contract.test.ts
M2 | medium | tools/standby/swap.mjs:173-200 and 227-260, tools/standby/roles.mjs:168-199, tools/standby/registry.mjs:207-262 | Shown from the code and by a run. Main's gate lets a credential into `platform.database_credentials` of a database in service only after `checkLogin` of registry-write.ts: `sslmode=verify-full` unless the host is this machine, no URL parameter but `sslmode`, `channel_binding` and `connect_timeout` (the driver lets `user` in the query win), `current_user` and `session_user` both `erp_<role>`, the login's attributes and memberships as its line says, and `assertSafeDbRoleAt` for `client` and `admin`. The swap is a second way into that table and applies none of it: `prove` asks the migrator for the database id, the replicator for the same database, and for `client` and `admin` only the user written before the `@`, `current_user` and the database id; `migrator` and `replicator` pass `direct()` (no pooler) and nothing else. Order of events: a standby credential without verified TLS, or with `user=` or `options=` in its query, stands in `platform.standby_credentials`; a switch, planned or disaster, moves it into the registry; every process then logs in with it, and the deleted `platform.database_checks` row stops nothing, because a database that is open goes on serving. Run: for `postgres://erp_client:***@db.example.test:5432/erp_b`, the same with `?sslmode=require`, with `&user=erp_migrator` and with `&options=-c role=erp_client`, `direct()` accepts all four and `credentialUrlProblem` refuses all four. Nothing stores a standby credential yet but tests (TS7CS07 will), so nothing reaches this today; the rule of TS6B is new in main and absent at the merge base. | repaired in tools/standby/test/switch-registry.slow.test.ts
M3 | medium | tools/standby/registry.mjs:247-258 and 329-333, packages/db/src/standby-registry.ts:351 and 430-433 | Shown from the code and the repairs' own tests. The repair refuses a planned switch, and fails `standby:check --registry`, when a `dispatch` credential does not open, "because afterwards no jobs would run there". A `dispatch` credential that the registry holds and the standby lacks ends the same way and is not refused: `queueProblems` finds no row at the standby and reports nothing, `SWAP_ROLES` does not hold `dispatch`, the swap replaces the registry's credentials by the standby's, and the queue of main (TS6C) opens no lane without that credential. Order: registry has `dispatch`, standby has none; check ok; planned switch; registry has no `dispatch`; the background work of every tenant of that database stops; the one sign is the line "no jobs run for ..." of the final report. `registry.test.ts` ("that opens is no login to prove") builds exactly this case and expects no item, and `standby-seal.test.ts` expects the four roles without `dispatch` in the registry after the swap. Availability, not isolation. | repaired in tools/standby/test/switch-registry.slow.test.ts
M4 | low | packages/jobs/src/lane.ts:519-531, packages/jobs/src/worker.ts:394-402 | Shown from the code; the notes say so too. A lane is opened anew only when its heartbeat was refused (28P01, or `42501` with severity `FATAL`). After a disaster switch the old side does not answer: the beat fails with a socket error, `refused()` stays false, the lane keeps its pg-boss on the old address for as long as the process lives, and `renewedCredential` of `openQueue` is never reached. No job of that database runs until the worker is started again by hand, while the API processes find the new side without a restart (TS7C-common 2.5). | repaired in packages/jobs/test/registry-databases.test.ts
M5 | low | packages/db/src/registry-write.ts:428-434, packages/db/src/hosts/database-roles.ts:23, 40 and 68-77 | Shown from the code. The gate is wider than a standby needs in one way: it accepts a `replicator` credential (BYPASSRLS, REPLICATION, `pg_read_all_data`, `pg_write_all_data`) and a migrator in `pg_signal_backend` for every registry database, with or without a row in `platform.database_standbys`; the comment at `REPLICATOR_ROLE` says its credential stands in the registry only for a database with a standby, and nothing holds that. `client`, `admin` and `dispatch` gain nothing: their lines have no `withStandby`, `find` matches `REPLICATOR_ROLE` for the role name `replicator` alone, the login must be `erp_replicator` itself, and `database_endpoint` answers a login its own row only (roles.test.ts proves the first two). | repaired in tools/standby/test/registry-commands.slow.test.ts
M6 | low | tools/standby/registry.mjs:331-332, packages/db/src/standby-registry.ts:411-413 and 459, tools/standby/switch.mjs (the plan) | Shown from the code; the notes say so too. A disaster switch from a shell without `DATABASE_DISPATCH_SECRET_KEYS` deletes both sealed `dispatch` credentials of each swapped database, the one of the new side among them, which cannot be had back; deleting is right, since either value left in a table would later lead the job workers to the wrong side. But `queueProblems` is skipped in a disaster, so the plan that `--confirm` answers says nothing of it, and the operator reads it only in the report at the end. The same report does not say that staff cannot open a closed database again until the gate has passed (`platform.database_checks` is gone after a swap). | repaired in tools/standby/test/switch-registry.test.ts
M7 | medium | tools/standby/registry.mjs:51, 245-262 and 391, tools/standby/switch.mjs:505-520, tools/standby/swap.mjs:183 and 208 | Shown from the code; the repairer names it as unsure. Availability in a disaster, not isolation. Since the repair of M2 a `dispatch` or `backup` credential of the standby that is there and wrong (no `sslmode=verify-full`, another role, a wrong password, a login the gate refuses) is an item of the read-only preflight, and in a disaster an item leaves the whole database out: it is not opened, and its tenants stay on the side that is gone. One that shows only by its login at the swap refuses the swap after the standby was opened, so the registry keeps naming the old side. A `dispatch` credential that is missing or does not open does not stop the same disaster, and no server process of the tenants logs in with either role, so the two cases that are less harmful cost more than the one that loses the queue. | open: in a disaster a `dispatch` or `backup` credential of the standby that fails the preflight or the gate is left behind like one that does not open (not moved, deleted, named in the plan and in the report with `withoutRole`), and the database is switched; `client`, `admin`, `migrator` and `replicator` keep stopping it. Tests: switch-registry.slow.test.ts, a disaster with a `backup` credential without `verify-full` and one with a `dispatch` credential of another role: the database is swapped, both tables lack that role, the plan and the report name it.
M8 | low | packages/db/src/registry-write.ts:577-622, tools/standby/swap.mjs:208, tools/standby/switch.mjs:505-520 | Shown from the code; the repairer names it as a limit. Whom a login really is shows only at the swap: the preflight judges the roles of a closed standby from `pg_roles` (`standbyRoleProblems`), and a `role` set for a login role (`alter role ... set role`, or `alter role ... in database ... set role`) is in `pg_db_role_setting`, which it does not read. Order: preflight ok; fence; the standby is opened; `requireStandbyLogins` finds `current_user` other than `session_user` and refuses; the registry is unchanged and right, but the old side of a planned switch is fenced and the new one is not in the registry, so every tenant of that database waits for a repair by hand. It fails closed: no such login reaches the registry. | open: `standbyRoleProblems` also refuses a login role that has `role` or `session_authorization` among its settings in `pg_db_role_setting` (for every database and for this one), so the check and the preflight name it before anything is fenced. Test: registry-commands.slow.test.ts or switch-registry.slow.test.ts, `alter role erp_client set role ...` at the standby: the check names it, a planned switch is refused with no state file.

Not checked:
- No full `pnpm verify`, no `pnpm lint`, no `pnpm check` and no typecheck of the whole repository: `tsc --noEmit` of `packages/db` and `packages/jobs` (both exit 0), `tools/checks/frozen.mjs --reviewed` (54 files, ok).
- Run by me, all at this head: the nine fast files of `packages/db/test` the join touches (163 tests), `fenced.slow.test.ts` and `reporting-switched.slow.test.ts` with `ERP_SLOW_TESTS=1` (30), twelve files of `packages/jobs/test`, `tools/standby/test` and `database-standbys.test.ts` (360), the 121 files named under M1. Not run: the slow files of `tools/standby/test` (private clusters), `packages/server`, `packages/server-admin`, the contract suites, `test:split`, `test:replica`, browser suites, the acceptance runs, anything live.
- `tools/standby/switch.mjs` (2,160 lines) and `hosting.mjs` were read where the resolution and the repairs changed them, not whole; `cleanup.mjs`, `setup.mjs`, `status.mjs`, `watch.mjs`, `config.mjs` not beyond what the findings needed.
- The gate with a real `erp_replicator` login (it needs that role on a private cluster); only `loginProblem`, its unit test and the callers were read. Whether `pnpm db:databases set` passes the gate again for a database in service after a swap, as the notes say.
- Main's own work (TS6B, TS6C, TS7B) was taken as given where this join does not touch it, the grants of `platform_api.database_endpoint` and the region trigger among it.
- `docs/DECISIONS.md` was not opened whole: the five lines of the repairs and the record line of `docs/contracts/tenancy.md` (sha256 0144e6a5...) only.
- Seen and left to the steps that own them, not judged as findings of this join: `pnpm db:migrate --all` without `STANDBY_URLS` migrates a registry primary before its sealed standby (TS7CS05a); `standby:migrate --all` refuses every registry database the environment does not name (main's interim); `pnpm db:create --remove` leaves the rows of `platform.standby_credentials` and the old side of a removed database (TS7CS07); `ensureDatabaseRoles` still refuses a migrator in `pg_signal_backend` (TS7CS06); the slow files of `packages/db/test/registry`, the new case of the region guard over a renewed credential among them, are run by the track's own gate only, and no suite of `tools/accept/suites.json` or of CI names them (TS7CS13).

Second look:
- Head read: 5bc5a8f4506424762e091918d7f107307771f88f; the repairs as `git diff 17b20d2913 5c080d02cf23ebfc2fa11e375841950eba7e6942` (commits `818a644c29`, `08f4d7ba33`, `cdf4e7a9f0`), the repairer's account (`autobuild/reports/TS7C-merge-2-repairs.md`) after the code. The lines under `Files:` say how each file stands at this head.
- M1 closed: `queue.ts` exports nothing new, the lane tells a refused login by `isDbUnavailable` and the code 42501; the contract test is green (run).
- M2 closed: one implementation in registry-write.ts (`requireStandbyUrls`, `requireStandbyLogins`, `standbyRoleProblems` on `credentialUrlProblem`, `checkLogin`, `assertSafeDbRoleAt`); the URL rule holds when a standby credential is sealed, at the preflight and in `prove`, and every credential that moves passes the gate of a database in use before `decide` answers `swap`; a refusal rolls the transaction back. Its limit is M8.
- M3 closed: `queueOf` names a `dispatch` credential the registry has and the standby lacks; the check fails and a planned switch is refused before anything changes.
- M4 closed: `lost()` is true after a refusal or after 30 s without an answer of the server; the first heartbeat lands before the lane counts as open, so a new lane is not lost at once, and one that cannot open is not closed again. Not tried against a server that drops packets (the repairer's limit).
- M5 closed, with the difference the repairer names: a `retired` row of `platform.database_standbys` still counts. Accepted: giving a standby up removes neither the replicator's credential from the registry nor the migrator from `pg_signal_backend`, so the stricter rule would shut such a database out of the gate for good; what is left is that a database that once had a standby may keep a replicator credential. `client`, `admin` and `dispatch` gain nothing either way.
- M6 closed: the plan of a disaster names each sealed `dispatch` credential it deletes and the gate with its command; the notes are in the state file and hold ids, roles and variable names only.
- New in isolation, a credential's path, the gate or the swap: nothing that widens them. The repairs only add refusals; `readLogin` with a named role is used for the catalog look alone, and `checkLogin` still asks the login itself for `current_user` and `session_user`. What they cost is availability: M7 and M8.
- Run at this head: the eight fast files of the repairs (191 tests pass), and with `ERP_SLOW_TESTS=1` `tools/standby/test/switch-registry.slow.test.ts` and `registry-commands.slow.test.ts` (26 pass). Not run: the full `pnpm verify`, which the repairer did not run either, and everything under `Not checked:`.
