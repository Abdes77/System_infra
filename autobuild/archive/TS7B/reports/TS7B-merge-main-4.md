STATUS: DONE
# Merge of main (5067f0a7) into TS7B, the join with TS6C
`b57e42c3` merges it (52 pull requests, 43 conflicted files). Repairs: `1b60ff7d`, `50fed43e`, `87c34989`, `d1eb68b2`, `08921d00`, and the commit of this report. K1 stays over its 240 s, as on main alone. One check stays red until the independent review is written: `frozen.mjs --reviewed` asks for `autobuild/reports/TS7BmergeMain5.review.md` (see "Independent look").

## How TS6C and the regions were joined
1. **List of lanes.** `queueDatabases` (environment and registry, read again while a worker runs) stays TS6C's and now knows the region: for every role but `admin` only databases the deployment serves; a dispatch credential of another region is never opened; an unfit `APP_REGION` gives none and one log line. `localDispatchIds` remains for the health facts.
2. **Lanes, claims, notes.** Worker, drain and `startLane` take that list. `runSchedules` claims nothing in a queue of a database not served here. The note of live workers (`jobs.serves:<kind>`) has one cursor per region. `main` is opened first only outside a regional deployment. A list that fails while a worker runs opens and closes nothing.
3. **Walks.** `database_tenants` walks stay (per database); a walk that falls back on all tenants uses `sweepLocalTenants`. The admin role keeps every region: staff worker, `jobs:rebuild --staff`, purge, capacity, archive, alert rules.
4. **`OPENING_WAITS_FOR`** loses `TS6C`: tenant jobs, staff jobs and the nightly copy follow the registry (read in the code). Left: TS6B, TS7B-F2, F3, F4. Changed in set.mjs, its test, ARCHITECTURE, RUNBOOK, HUMAN_TODO, BUILD_REPORT and TS7B-JOIN.md.
5. **TS7D** (`packages/regions`) brings signed messages only, imported by nothing yet: nothing for databases or backups.

## Where main's code needed a region rule
| Place | What was done |
| --- | --- |
| jobs worker, drain, lane, schedules, serves note | as above |
| `POST /api/hooks/payments` (connected accounts) | an event of a tenant of another region is dropped (`ignored`, 200) before its database, the provider or a row; delivery in `DELIVERIES`, one new case |
| OAuth callback with `auth_code` | the code goes on to the tenant's own host without opening its database; one new case |
| `handoffPolicyFor` (main's J-3) | null for any workspace of another region: nothing of its policy is read |
| `tenants.delete`, `tenants.export`, their runners, automatic deletion, restore | refused with `other_region`, or left out (TS7B-F4) |
| cron jobs `billing-meter`, `door-clean`, `ads-managers` | `perDeployment: true`: platform rows and providers only |
| after-command `jobs:rebuild --staff` of a switch | once, for every region, on the admin project's new databases; only `jobs:rebuild` runs again for `na`; pinned by a case |
| tools/dev, rule on the tenants' secrets | the same proof for `stack.mjs`, `processes.mjs` and `regions-stack.mjs` |
| tools/db/regions-target.mjs | main replaced `withAdvisoryLock` by `withTryLock`; the regions stack could not start |
| CI job `deploy` | North American step after the admin app, only when the release may go live; `region-env` in "Build the client app" |

Looked at, no rule needed: pay page, portal procedures and access, SCIM, SSO and API keys (all behind the host stage); email events (the guard gives 404); `signin_invitations_close` and the saved network policy (own host only); auth/instance.ts read whole; `touch.ts` (platform only); the new tenant schedules (totals, intake, experiments, payments, voice: per tenant on their own queue); the new cursors; the backup's list (migrator and backup role, all regions). Named only: audit months archived to the EU ops store (TS7B-F4), the place catalogue in the EU bucket (TS7B-F8).
`provision_tenant`: 3111 is still its last creator and main changed no body since. No migration number collided. `region-sweeps ok: 1115 files`.

## The four red points of GitHub on 50fed43e
1. `static`: its only failure is `frozen.mjs --reviewed`, the missing review above. Cause: main's merge line and ours name the same parent, so ours (`acfed144`, 24 December) became a change record, as TS6C and TAB2 did. No review of ours covers that merged text, so none is claimed. **Not green until the reviewer writes the file.**
2. Core cap: repaired. `regions-messages` stood twice (my merge); eight limits came down to 1.5 times fresh measurements, this track's two first. `regions-guard` was not made faster: 39 s of cases, the rest module loading.
3. `secrets-env.test.ts`: repaired; it proves the same for both stacks.
4. `standby/test/regions.test.ts`: repaired, with a case for region, databases and key.

## K1, and the suites
K1 did **not** come under 200 s: 289 s here, 0 leaks in 4,565 cases. Main's code alone takes 328 s on the same machine, and main's last record is a stop at 240 s. This track adds `isolation/regions.test.ts`: 13 of 949 worker seconds (about 3 s of wall time), 0.8 s of it `twoRegions()`, made once. There was no repeated work worth removing, so nothing was changed in it. The limit is main's 240 s: the suite will be stopped here as on main; making K1 faster is its keeper's work.
Sums of the limits: core 12,594 of 12,600 s, all 15,849 of 16,200 s, the same as main's.

## Commands
| Command | Exit | Result |
| --- | --- | --- |
| install, `contract:record`, `db:setup`, `db:migrate` | 0 | 77 files applied to `erp_dev` |
| typecheck, lint, region-sweeps, `verify --only check` | 0 | after repairs of db-access, frozen and assistant-actions |
| the named tests, one run | 1 | 7,857 passed, 5 failed: points 2 and 4 above; both files pass since |
| lifecycle, restore, connectors, tenant-payments, export-delete | 0 | 2,160 passed |
| the two slow region tests | 1, then 0 | 7 passed after `withTryLock` |
| `check:selftest` | 0 | 21 s |
| the contract folders | 0 | 3,806 passed |
| `e2e-gate.mjs --reviewed` | 0 | |
| `frozen.mjs --reviewed` | 1 | the missing review, see above |
| `report.mjs` | 1 | `test:e2e` recorded as fail; the same line on main's own files |
| `kpi:k1 --gate` / `kpi:k2 --gate` / `K4_STEP=TS7BS18 kpi:k4 --gate` | 0 / 0 / 0 | 289 s / 96 s (limit 100 s) / 242 s, 0 of 5,114 failed |
| `rehearse:restore` (measured for its limit) | 1 | main's own fault, shown on main's code: TS7B-F9 |

## Independent look
1. `docs/contracts/tenancy.md` as merged on 24 December (`acfed144`) and now (`1e698245`), in TS7BmergeMain5.review.md.
2. `databaseRegion` in packages/db/src/registry.ts: the EU's deployment knows `main` as its own when the list cannot be read (TS6C opens it first); any other database is still refused then.
3. `queueDatabases` and `dispatchConfigured` in packages/db/src/queue.ts; `handoffPolicyFor`; the payments webhook and the OAuth callback; the refusals in packages/server-admin/src/lifecycle.
4. `jobs:rebuild --staff` stops the switch's stage `after` when a database of another region does not answer (as for any registry database since TS6C); `--resume` runs it again.

Not checked: full verify, the browser suites, `test:split`, and the acceptance suites not named here. `packages/jobs/test/sleep.test.ts` ran into its 5 s limit once beside other files and passed in every later run.
