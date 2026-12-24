STATUS: DONE
# Merge of main (4f3f199b) into TS7B
`d46de8cb` merges it (603 commits of main; it held TS6A, TS7A and T12D already); `f7108673` holds the repairs; the commit after it is this report.
`git diff 8362c8b1 -- autobuild/plan.json autobuild/state.json autobuild/steps autobuild/SPEC.md` is empty.

## Conflicts in documents and generated files
| File | Resolution |
| --- | --- |
| FINDINGS, BUILD_REPORT, DECISIONS, KPI_LOG | the added lines of both sides, this branch's first; a line of ours that main holds already stands once (T12D's section stood twice) |
| RUNBOOK, THREAT_MODEL | both sides whole; in RUNBOOK main's sentences on T11B's index stand before the paragraph on `3112` |
| autobuild/kpi.json, docs/acceptance/suites.json | main's entries (CHAIN.md rules 5 and 8); KSB1 to KSB3 and five suites only this branch has stay; K1 measured again |
| tools/accept/suites.json | the suites of both sides, 97; main's shorter time limits. Core 12,585 of 12,600 s, all 16,195 of 16,200 s: 15 s and 5 s are free |
| docs/contracts/tenancy.md | §4.1 both paragraphs, §6.2 main's, §6.3 main's with this track's last sentence |
| tools/contract-frozen.json | `pnpm contract:record`; its one `merge of:` line is in DECISIONS unchanged |
| docs/DECISIONS.md, old record lines | the check refused two merge lines of this branch, because main's lines name the same parent and a hash can be a parent once. As the bundle on main did, both became change records (`fc09d362`: TS7BS03b; `1e2d8f6d`: TS7BS09); the merge line of `56d8b220` gave way to main's change record of the same hash. `frozen.mjs --reviewed` passes |

## Conflicts in code
| File | Resolution |
| --- | --- |
| api-contract errors.ts, contract.test.ts | main's `NETWORK_NOT_ALLOWED` added |
| db/src/tenant-db.ts | only the head comment conflicted; the rest was merged by git, see "Region rules" 1 |
| db/test/write-path/exports.test.ts, server/src/auth/index.ts | both sides' names |
| server/src/middleware/rpc.ts | main's `authorizeProcedure`; every check of ours is in it, `WrongRegionError` still leaves it for `onError` (404) |
| server/src/routes/handoff.ts | the network check of main first, then `handoffPolicy` with the features read once, then `founderAtRedeem` as TS7BS12 left it |
| service-unavailable-signin.test.ts | main's (a real staff member) |
| tools/checks/ci-workflow.mjs and its test | main's split into functions and its rules for generated-migrations.yml, with `checkNorthAmerica` and its cases |
| tools/db/lib.mjs, local-env.test.ts | the databases of both targets, `regions` and `moved` |

`signup.ts`, `provision.ts` and `procedures/tenants.ts` did not change: main brought nothing new to them.

## Region rules on main's new code
1. **Reporting copies (TS9A), a hole:** `{ copy: 'reporting' }` opened a client pool by the URL of an environment variable without the guard. Now `guardRegion` is asked before the variable is read, again after the wait for the copy's state, and before each statement on its pool; `reportingState` answers `error` without a connection. Used by `records.exportCsv`. Three new cases in packages/db/test/regions/guard.test.ts, and the read is one of its `WAYS`.
2. **Meta's webhook (TINB2):** the guard refused the database, but the route answered `503`, so Meta would have sent the whole body again and again, the parts of other tenants with it. The part of a tenant of another region is now dropped like that of an unknown account, with `region.misrouted`, and the answer is `200`, not the `404` of the other routes (DECISIONS).
3. **Website chat (TINB2):** three open routes; the guard already gives the `404`. No code changed.
4. **regions.test.ts, webhook case:** signed deliveries for Meta, the chat's session, its messages (POST and GET) added, and one case with a Meta body for tenants of both regions.
5. Looked at, nothing to do: the schedules `import_schedules.arm`, `.fire` and `ai.conversations.expire` run through the sweep that is regional already; main adds no cursor, no list of databases and no walk over tenants in client code (`region-sweeps ok: 591 files`); `GET /api/audit/export`, the network check and the OAuth routes stand behind the host stage; the record type moves run as the migrator, which is not guarded.
6. Open, in FINDINGS: TS7B-F2 (Meta knows one address per app: a tenant in `na` would get no message; before `na` opens) and TS7B-F3 (generated migrations reach only databases the environment names).

## Other repairs
1. An import circle: tenant-db.ts loads TS9A's reporting.ts, that role-safety.ts, that (TS7BS13) the regional lists, those tenant-db.ts. Constants stayed unset, the scratch template was not built. The check of one connection is now packages/db/src/role-check.ts; role-safety.ts exports it as before. exports.test.ts names the new file in place of the old one.
2. regions.test.ts and host-guard.test.ts register `afterAll(removeSupportStaff)`, which a test of T12G asks for.

## Commands
| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm install` / `contract:record` / `db:setup` / `db:migrate` (18 files; no applied migration had changed, so no database was made again) | 0 each | 2 or less for the first, the others not timed |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 52 / 5 / 86 |
| the named tests, with packages/server/test/inbox, the reporting tests and tools/db: 5,914 passed, 1 failed (the file name in exports.test.ts, repair 1) | 1 | 571 |
| packages/db/test/write-path after that repair | 0 | 8 |
| `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` | 0 | 22 |
| contract tests of api-contract, db, server, permissions: 2,409 passed | 0 | 50 |
| the same command with whole packages for paths, twice: stopped at my time limit, not a result; it showed repair 2 | 124 | 280, 560 |
| after repair 2: server tests support, regions, handoff, isolation/{regions,workspace}: 197 passed | 0 | 37 |
| `pnpm kpi:k1 --gate`: 0 leaks, 2,843 cases, procedures 251 of 251. Over 240 s, accepted by the task | 0 | 270 |
| `vacuumdb --full --analyze -d erp_test`: 1,064 to 175 MB, and before the full verify 550 to 238 MB | 0 | - |
| full `pnpm verify` on `f7108673`, one run to its end: 72,884 passed, 50 skipped, 0 failed (an earlier start was stopped after 6 s to shrink `erp_test`) | 0 | 2068 |

## Not checked
K2 to K7, KSB, the browser suites, `pnpm test:split` and the acceptance suites on the merged code. The two changed merge lines rest on the reviews of their clauses; nobody reviewed the merged files anew.
