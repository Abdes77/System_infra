STATUS: DONE
# Merge of T12D (pull request 134, head 49bf3254) into TS7B
`6c0367db` merges it; the commit after it holds the K1 reading and this report. No migration, lockfile or package.json change comes with T12D.

## Conflicts
| File | Resolution |
| --- | --- |
| autobuild/FINDINGS.md, docs/{BUILD_REPORT,DECISIONS,KPI_LOG}.md | the added lines of both sides, this branch's first; the security line written again, unchanged |
| autobuild/kpi.json, docs/acceptance/k3-vs-base.json | the merged head's readings where both changed one (CHAIN.md rule 5); K1 measured again |
| docs/acceptance/suites.json | the merged head's entries (rule 8); `registry`, `hosting`, `standby`, `rehearse:standby` stay beside `access-delegation` |
| tools/accept/suites.json | the suites of both sides, 92. Together 16,300 s with extras, cap 16,200: `kpi:rollout` 60 s (TS7A's; T12D: 90), the extras `S096:…/blocks/test/chat` and `S098:…/blocks/test/print` 120 to 80 s. Measured now 21.1, 3.4, 1.4 s. Now core 12,365 s, all 16,190 s |
| tools/contract-frozen.json | `pnpm contract:record`; one `merge of:` line, docs/contracts/tenancy.md. `frozen.mjs --reviewed` passes |
| packages/server/src/procedures/signup.ts | both sides, see below |

`git diff 693c2800 -- autobuild/plan.json autobuild/state.json autobuild/steps` is empty.

## `signup.status` now
The region of the workspace is read first, from the platform (`placeOf`: `resolveWorkspace(host)`, the tenant compared).
| Founder of a provisioned signup | Workspace of this region | Workspace of another region (or the hostname names no such workspace) |
| --- | --- | --- |
| member | `provisionState` `done`: `provisioned` with a hand-off; `unfinished`: `paid`, resumed after 15 s; `closed`: `paid`, not resumed | `provisioned` with a hand-off and `signup=<id>`; its database is not opened, so also when it is unfinished |
| removed | `paid`, no host, no hand-off; not resumed when `done`; resumed only while `unfinished` | `paid`, no host, no hand-off; never resumed, its database is not opened |
| demoted | as a member; no role comes back | as a member; no role comes back |

Where the rules meet: T12D resumes an unfinished workspace, and only the workspace's own database says whether it is unfinished. For another region the answer that gives less was taken: not resumed.
A signup that has no tenant yet is provisioned as before, whatever its region; for `na` that opens the `na` database (the exception TS7BS12 builds). `na` is closed, so nobody has such a signup.

**For TS7BS12:**
1. `if (found.tenantId && !place.here) return waiting(...)` in signup.ts keeps `signup.status` from finishing an `na` workspace whose hosting failed after `provision_tenant` ("finished by `resumeProvision`"). Its "Owns" does not name signup.ts.
2. `ready()` asks `provisionState` only for this region. For another region a member founder is handed over before the configuration (now written last) exists. Asking it through `withCrossRegion` closes that, and makes the `getTenantDb` count of regions/handoff.test.ts (0 reads) 1.
3. `founderAtRedeem` does not ask for membership yet (a founder removed and invited again), as its brief says.

## Merged by git and read
- provision.ts is T12D's; this branch had not changed it. A repeated webhook or staff run gives nothing back in any region either; for `na` it opens that database.
- auth/instance.ts: T12D's new hook `beforeAcceptInvitation` reads the tenant database before the library accepts anything, but outside TS7A's `noting`: a lost connection there was the library's 500. **Repaired** (now 503, the invitation still works), with a test that fails without it.
- auth/{changes,left-roles,members}.ts, delegation.ts, procedures/{members,access}.ts: they run on a workspace's own host, behind the region guard. server-admin: only config/upgrade-check.ts, no database. packages/db: only `writeAuditEntry`. docs/contracts/tenancy.md: §6.3 (TS7B) and §7.3 (T12D) stand apart.
- T12D loops over no tenants: `region-sweeps` passes, nothing of TS7BS04's kind had to be done.

## Tests
- New in packages/server/test/regions/handoff.test.ts, for `na` and `ca`: a removed founder polls twice past the waiting time, stays out, 0 databases opened; a founder without a role is handed over, gets none, 0 opened.
- Changed there: the `eu` control counts 4 reads instead of 3 (T12D's `provisionState`). No other assertion of either side changed.
- T12D's founder.test.ts passes unchanged. Not covered by a case of its own: an unfinished workspace of another region.

## Commands
| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm install` / `contract:record` / `db:setup` / `db:migrate` (0 files) / `api:openapi` (unchanged) | 0 each | 2 or less for the first two, the others not timed |
| `vacuumdb --full --analyze -d erp_test`: 797 to 111 MB | 0 | 4 |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 46 / 3 / 61 |
| the named tests, packages/server/test/request-path and T12D's 52 changed test files: 150 files, 7654 passed | 0 | 126 |
| `pnpm test:contract` of api-contract, db, server, permissions: 26 files, 2495 passed | 0 | 36 |
| `pnpm kpi:k1 --gate`: 0 leaks, 2551 cases, procedures 227 of 227 | 0 | 164 |
| full `pnpm verify`, one run to its end: 66,289 passed, 48 skipped, 0 failed | 0 | 1218 |

Not checked: K2 to K7, the browser suites and `pnpm test:split` on the merged code. The change to the sign-in hook has had no independent review yet; the track's security review (TS7BS17) should look at it and at `signup.status`.
