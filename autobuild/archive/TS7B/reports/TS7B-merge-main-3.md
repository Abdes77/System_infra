STATUS: DONE
# Third merge of main (70fff32f) into TS7B
`899284d9` merges it (539 commits of main since `9139aec1`), with the region rules on main's code and their cases; `a28b1fe1` repairs one region test; `1eebd462` holds K1, K2 and K4; the commit after it is this report.
`git diff 42cf304c -- autobuild/archive/TS7B autobuild/specs/TS7B-JOIN.md` shows this file only; autobuild/specs/TS7B/ stays deleted.

## Conflicts
| File | Resolution |
| --- | --- |
| FINDINGS, BUILD_REPORT, DECISIONS, KPI_LOG, RUNBOOK, THREAT_MODEL, ARCHITECTURE | the added lines of both sides; compared line by line: none is missing, none stands twice |
| autobuild/kpi.json | main's readings, then K1, K2 and K4 measured again |
| tools/accept/suites.json | the suites of both sides, 106. Core 12,600 of 12,600 s, all 16,120 of 16,200 s: within the caps, so no timeout was lowered; core has no second left |
| tools/contract-frozen.json | `pnpm contract:record`; one `merge of:` line (tenancy.md), in DECISIONS unchanged |
| docs/DECISIONS.md, one old record line | our merge line of `ed72bde0` became a change record (review TS7BS12), because main's bundle names `3551e7cf` as a parent too and a hash can be a parent once; as at the first merge |
| worker main.ts, routes/cron.ts, auth/signin-policy.ts, auth/handoff.ts | both sides (comments, imports; `runtimeFeatures` stays exported) |
| middleware/rpc.ts, portal/rpc.ts | main's shared `procedureErrors`; our refusal moved into it |
| procedures/tenants.ts, routes/handoff.ts | our `handoffPolicyFor` and `founderAtRedeem` with main's person (`mustUseSso`) in every `handoffRefusal` |

## Where main's code needed a region rule
1. `procedureErrors` (procedure-errors.ts): a database of another region is `NOT_FOUND`, not a reported 500. It now holds for the member, the portal and the public API.
2. Provider's answer of a company sign-on (routes/sso.ts): its `catch` turned `WrongRegionError` into `/login?error=sso_error`, which says there is a workspace. Now it is the `404` of an unknown host.
3. `handoffPolicyFor`: with `signin.sso` and without `signin.policy`, `policyOf` would have asked the other region's database for the connections. Now null: no early refusal in `tenants.handoff`, `workspaceMethods: null` in the sign-in options, the proof as it is in `signup.status`; the own region decides.
4. `founderAtRedeem` takes the person: a hand-off that carries `sso`, and a founder of whom the policy requires company sign-on, stay refused as at home.

Cases for them: regions.test.ts (company sign-on by every address; API key and SCIM token; both directions, with a control at home), handoff.test.ts (4), pool-guard.test.ts (3). With 1 to 3 taken out, four of the cases of the last two files failed.

## Looked at, nothing needed
- Company sign-on: start, callback, ACS, confirmation, metadata stand behind the host stage; the state cookie is bound to its host; there is no look-up by email domain at the platform address. Settings and domains (`signin.sso*`, `signin.domain*`): tenant procedures.
- API key: must name the tenant of the hostname, compared before anything is read; at another tenant's address 401 like an unknown one. SCIM (`/api/scim/v2`, a new way in the task did not name): host stage too.
- Open routes: no new one that is not a GET, so `DELIVERIES` has no new entry.
- Cron: the new pass over the queue `webhooks` uses `drainOnce`, which takes `localDispatchIds`. Handlers `sso.*` and `webhook.pause`: the event's tenant only.
- Jobs `webhooks.fanout`, `.deliver` (its claim), `.cleanup`, `sso.domains.recheck`, `api-keys` audit, `assistant.files.sweep`, `schedule.calendars.sync`, `.holds.sweep`: each runs for one tenant, on its own database's queue. None is of the deployment (`perDeployment`).
- Playbooks: the runner is staff code and touches no tenant; `knowledge_playbook_published` is platform data. Inbox senders, holds, offers: the tenant's handle only.
- Assistant files are uploads under `t/<tenant>/`; what is read from them is in the tenant's database. TS7B-F4 covers them, not extended.
- `region-sweeps ok: 717 files`; `withCrossRegion` in provision.ts only; the last file with `provision_tenant` is 3111.

## Commands
| Command | Exit | Seconds |
| --- | --- | --- |
| `pnpm install`, `contract:record`, `db:setup`, `db:migrate` (15 files; no applied migration had changed, no database made again) | 0 each | - |
| `verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 52 / 9 / 54 |
| `--only check` before the record line was appended (`frozen`, expected) | 1 | 54 |
| `frozen.mjs --reviewed` before the merge commit and the changed record line | 1 | - |
| the named tests and those of main's areas: 9,365 passed, 4 skipped, **2 failed** (below) | 1 | 770 |
| database-loops.test.ts after the repair: 6 passed | 0 | - |
| `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` | 0 | 18 |
| `pnpm check:selftest`: 212 fixtures of 39 checks | 0 | 15 |
| all contract folders, api-contract, api-contract-admin: 3,908 passed | 0 | 39 |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | 0, 0 | - |
| `node tools/checks/report.mjs` | **1** | - |
| `pnpm kpi:k1 --gate`: 0 leaks, 3,413 cases, tables 123, procedures 294, jobs 65, all covered | 0 | 203 |
| `pnpm kpi:k2 --gate`: 19,594 of 19,594 | 0 | 69 |
| `K4_STEP=TS7BS18 pnpm kpi:k4 --gate`: 0 failed of 5,102, 0 jobs lost or twice | 0 | 192 |
| full `pnpm verify` on `1eebd462`: 84,393 passed, 62 skipped, 0 failed | 0 | 2008 |
| `pnpm test:e2e`: 191 passed | 0 | 2085 |
| `prune-test-tenants.mjs --all` and `vacuumdb --full`, three times: `erp_test` 571 to 78 MB at first | 0 | 9 |

- The 2 failures (database-loops.test.ts, ours) counted one opened queue per call; main's pass over `webhooks` opens the same database's queue again. The test now asks for exactly two and runs a job of that queue in each region.
- `report.mjs` is main's: "suite kpi:k1 result should be pass". The first row for `kpi:k1` in BUILD_REPORT, added by TKNW2S10, says `fail`, suites.json says `pass`. On main's own files (`git archive 70fff32f`) it fails too, there also on `kpi:k1:selftest`. Not repaired.

## Not checked
K3, K5 to K7, KSB, `test:a11y`, `test:split`, the acceptance suites. Nobody reviewed this merge: points 1 to 4 touch sign-in and isolation and need an independent look. `main` has moved on to `cc463122`.
