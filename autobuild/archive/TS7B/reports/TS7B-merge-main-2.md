STATUS: DONE
# Second merge of main (9139aec1) into TS7B
`7e65b584` merges it (353 commits of main since `4f3f199b`); `650ddc00` holds K1 measured again and one line of DECISIONS; the commit after it is this report.
`git diff 4ee1f6e7 -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/steps autobuild/specs/TS7B-JOIN.md` is empty.

## Conflicts
| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/DECISIONS.md | the added lines of both sides, this branch's first; no line of either side is missing, none stands twice; no finding id changed |
| autobuild/kpi.json | main's entries (CHAIN.md rule 5); KSB1 to KSB3, which only this branch has, stay; K1 measured again |
| tools/contract-frozen.json | `pnpm contract:record`: "nothing to record". Main changed configuration.md, records.md and field-types.test.ts, this branch tenancy.md, no file on both sides, so there is no `merge of:` line to append |
| tools/checks/ci-workflow.mjs | main's check whole (each workflow byte for byte as its copy in tools/checks/ci-workflow/), with this track's `checkNorthAmerica` beside it |
| tools/checks/test/ci-workflow/ci-workflow.test.ts | main's tests whole; the literal of `ci.yml` has this track's lines of job `deploy`; this track's cases follow the check |

Git merged `.github/workflows/ci.yml` itself: main's jobs and, in job `deploy` only, this track's variable, the comparison of the EU's client project and the North American step. The copy tools/checks/ci-workflow/ci.yml got the same lines.

## CI: what differs from the task's text
Main no longer has rules by pattern in `ci-workflow.mjs`; it compares bytes and holds every key in a literal of the test.
- This track's rules stay in `ci-workflow.mjs` and are asked of the live file, so they also hold when the file, its copy and the literal change together.
- The seven fixtures hold main's new `ci.yml` with their one change; no `expect.txt` changed. A fixture that differs from the copy also gets main's line "differs from ...", which no such fixture can avoid. The test asks for that line once and for exactly one line beside it, the one of `expect.txt`.
- Two cases of ours asked for exit 0 on a changed `ci.yml` (no North American step; the project taken from the job's env). Main's check refuses every change, so they now ask that no region rule is broken.

## Region rules on main's new code
No place needed a change. The code main brought outside tests was searched for pools, database lists, sweeps, routes, schedules, outgoing calls and `platformApi`, and the changed files of server, db and the apps were read:
1. Client pools: none new. `packages/db/src` changed in `readChanges` (its order) and in a test helper only. `withCrossRegion` is called by `packages/server/src/provision.ts` only.
2. Loops, schedules, cursors, jobs of the deployment: none new; `region-sweeps ok: 615 files`.
3. Open routes, procedures, migrations: none new, so `DELIVERIES` has no new entry and nothing replaces `platform_api.provision_tenant`.
4. `packages/server/src/kept-files` (no caller yet) writes or reads its row through the tenant's handle before it touches the object store, so the guard refuses first. Its files lie under `t/<tenant>/` as the others: TS7B-F4 covers them too.
5. `money/entity-names.ts` reads the tenant's database before it asks the platform for the workspace's name.
6. The tax provider (Stripe, no caller yet) opens no database; its start-up check refuses only wrong settings, in every region alike. `fetchLink` goes through the outgoing-call gate.
7. The new `afterAnswer` of the sign-in: the host stage refuses a tenant of another region before the sign-in handler; the work kept back asks only the platform database.
8. `signup.status`, hand-off and `founderAtRedeem`: main changed none of their files.
In the eight code files both sides changed, this branch's lines are the same as before the merge.

## Commands
| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm install`, `pnpm contract:record`, `pnpm db:setup`, `pnpm db:migrate` (one file, `3114` to `erp_dev`; no applied migration had changed, no database made again) | 0 each | - |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 51 / 8 / 52 |
| the named tests: 5,243 passed, 3 skipped (packages/jobs, they run only in `pnpm test:split`) | 0 | 365 |
| `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` | 0 | 25 |
| `pnpm check:selftest`: 203 fixtures of 38 checks | 0 | 16 |
| contract folders of packages/db and packages/server: 1,578 passed | 0 | 41 |
| packages/api-contract has no contract folder; its tests, with the contract folders of records and permissions: 1,895 passed | 0 | - |
| `node tools/checks/frozen.mjs --reviewed` | 0 | - |
| `pnpm kpi:k1 --gate`: 0 leaks, 3,053 cases, procedures 251 of 251; under 240 s | 0 | 183 |
| `vacuumdb --full --analyze -d erp_test`: 608 to 224 MB before the tests | 0 | - |
| full `pnpm verify` on `650ddc00`, first run: 79,294 passed, 51 skipped, **2 failed** (below) | 1 | 1862 |
| the two files alone, with the rest of server-admin/test/plans: 63 passed | 0 | 27 |
| `prune-test-tenants.mjs --all` (2,971 closed test tenants deleted), `vacuumdb --full`: `erp_test` 552 to 79 MB | 0 | 64 for the first |
| full `pnpm verify` on `650ddc00`, second run: 79,296 passed, 51 skipped, 0 failed | 0 | 2002 |

The two failures of the first run are main's: the two test files, `prune-test-tenants.mjs` and the staff server's `plans` folder are byte for byte main's (the first also uses `tools/db/lib.mjs`, where this branch adds the names of its three test databases), and main's FINDINGS name both. Not repaired, no limit raised.
- `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ...", over its 120 s: it deletes every closed test tenant, and my earlier runs had left about 3,000 (T15J, TADT-F1, TS6A-F8, TIMPFB-F1).
- `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has ...": its list of plans held one that another test file (tools/seed/platform.test.ts) made meanwhile (TADF-04b-1, TS7A-F2).

## Time limits of the acceptance suites
Core 12,585 of 12,600 s, all 16,195 of 16,200 s (tools/accept/run.mjs); main changed neither the suites nor the caps.

## Not checked
K2 to K7, KSB, the browser suites and the acceptance suites on the merged code. No review by a second agent of this merge.
