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

## Merge of 7215d8ee and the last repairs
Commits: `046aeee3` (repairs), `88cb73c4` (main 7215d8ee), `010a9292` (test of F1), `0dddf9dc` (main 3e7bada1), `ad04a901` (F9).
- **F1, F3** (fifth review): one case in `region-databases.test.ts`, one count in `export-delete.test.ts`; each red with its rule taken out, the rule put back. GitHub's `static` was red once: the case of F1 named a connection variable (`db-access`); it now proves its precondition by the admin's own list.
- **F2**: `jobs:rebuild --staff` goes on past a database another region serves that fails, for whatever reason, names it in one line (id, region, error code, no message), does the rest and exits 75; the stage `after` takes 75 of that one command as a line of its report with the command to run again, and goes on to `feed:reset`. Any other code, a failure of the EU's own database first of all, stops the stage. In packages/jobs only a hook `visit` came (10 lines); an EU-only switch makes the same calls in the same order. Cases: `tools/standby/test/regions.test.ts` and the command itself on two regions in `tools/jobs/test/rebuild.test.ts`.
- **Conflicts**: both sides in the documents; `kpi.json` and `suites.json`: main's entry where both had measured, the only new one where one side had.
- **Main's new code** (reports on the reporting copy, `reporting.status`, document intake): no region rule was missing. Exports read through `getTenantDb(..., { copy: 'reporting' })` and `reportingState`, both behind `guardRegion`; intake opens nothing of its own and nothing calls it yet; `region-sweeps ok: 1125 files`. Named only: `reporting.status` calls the copy of a database of `na` `error` (TS7B-F10, low).
- **TS7B-F9** is repaired on main (3e7bada1): `pnpm rehearse:restore` exits 0 here.

Verify: exit 0 `pnpm verify` on ad04a901e, nothing beside it: 6,459.8 s, 144,090 passed, 0 failed, 86 skipped (3,234 files passed, 39 skipped).

Not 0 on the way: `--only check` once (`db-access`, above); `rehearse:restore` once, on the code before main's repair; `git merge -F -` once (it does not read a message from standard input). One call to edit files through a shell script was refused because the safety check could not read it; it deleted nothing, and the edits were made with the Edit tool.

## Merge of 6e466b92 (TWS9-F1, platform migration 4534)
Commits `a2106c72`, `95f0ba6a`. A closed workspace now settles its payments until its deletion begins.
- **Walk over closed tenants** (`packages/jobs/src/schedules.ts`): `settling_tenants` gets the id of the queue's own database, after `servesDatabase` said the deployment serves it; it has no fallback on a sweep, and each tenant's database is looked at again. `sweepLocalTenants` keeps to active tenants. Its user `jobs:rebuild` therefore passes a closed tenant by, as on main; the daily comparison picks an overdue refund up.
- **Events** (`tenant-payments/events.ts`): `databaseElsewhere` first, then main's `takesEvents`.
- **Staff**: `payments.refunds.open` and `.cancel` are allowed for a tenant of another region: its own database and the one platform account, no file store. A deletion there stays refused (`other_region`), so nothing waits for refunds and a closed tenant of `na` goes on settling until TS7B-F4 is repaired.
- **Tests**: a closed tenant that settles gets its schedule from its own region's deployment only (`region-loops.test.ts`); its event is worked off there and reaches nothing elsewhere (`isolation/regions.test.ts`). Both red with the region rule taken out. The case of F3 settles its planted refund before the EU's deletion, which now waits for one.
- **Contract**: `docs/contracts/tenancy.md` joined unchanged from both sides (`14235770`), merge line at the end. The line of `1e698245` became a change record with its existing review, because a merge line of main names the same parent.
- Exit 0: `db:setup`, `db:migrate` (4534), typecheck, lint, `--only check`, `frozen --reviewed`, `e2e-gate --reviewed`, `report.mjs`. Not 0 first: `frozen` and so `--only check` (the merge line), the named tests (1 of 2,358 failed: the case of F3; the file passes since, 39). No full verify on this head: GitHub's.
- **Independent look**: `runSchedules` and `workOff` as joined; the decision to allow `payments.refunds.*` for another region; the joined contract text.

## Merge of 217c2c8a (bundle 10: TAS5, TIMPVH)
Commit `e5b46005`, and the repair after it: one row in `docs/BUILD_REPORT.md`.
- **No region rule was missing**, so no test was added and no code of ours changed. No `DELIVERIES` entry: main brings no open route. `region-sweeps ok: 1146 files`.
- **OAuth callback** (`connectors/oauth/callback.ts`, joined by git, read whole): hop 1 still asks `servedElsewhere` before any read; main's second box (connection, connector, account hosts) is opened in hop 2 only, which runs on the tenant's own host behind the host stage and refuses a state of another tenant.
- **Own hosts and clients** (TIMPVH): host, client and tokens come from the connection's row through the caller's `TenantDb`. No host or client id names a tenant. `isOwnHost` asks the platform and so refuses the workspaces of every region. The refresh job is per tenant.
- **Shared screens** (TAS5): a link is a path on the tenant's own host; `screens.share*` are tenant procedures, so the two cases "every procedure on the address of a tenant of the other region is 404" send them too. The list, taking back and the opening use the request's `t.db`. The app host gives no `next` path to a share.
- **Jobs**: `screens.share.send` (from the outbox) and `screens.share.expire` (daily, `defineSchedule`) work on `ctx.db`; claims and leases are rows of the tenant's database. Beside it they read platform rows only (runtime, billing, member, workspace name, link host). No loop, cursor, cron job or pool of their own.
- **Read as joined, both sides whole**: `auth/index.ts`, `adapters/index.ts`, `matrix.test.ts`, `client-role.extras.json`, `tools/accept/suites.json` (limits 12,594 and 15,849 s, unchanged; `minPassed` of `test:a11y` 46 from main).
- **Documents**: both sides kept; in `kpi.json` and `docs/acceptance/suites.json` main's entry where both had measured. `contract:record` had nothing to record: no contract file changed on both sides.
- **K2**: main's own reading is a stop at 100 s, and `report.mjs` was red on main's files too, as its row said `pass`. The new row says `fail`; not measured again here.
- **Tests**, all exit 0: regions, registry, isolation, jobs 5,370; connectors, share, domains, portal, export-delete, connector-types, accept tools 2,013; billing-stage, email, notifications, shell, print, intake, assistant, i18n, three of `packages/db`, shared screens of the client 8,394.
- Exit 0: install, `contract:record`, `db:setup`, `db:migrate` (4640), typecheck, lint, `--only check`, `e2e-gate --reviewed`. Not 0 first: `frozen --reviewed` while the merge was open (it looks for main's merge line in the commits; 0 after the commit) and `report.mjs` (above). No full verify, KPI or browser suite.
- **Independent look**: `callback.ts` as joined.

## Merge of 261b64f3 (pull request 196, TVSP2: the test suite)
Commit `95ad8532`, and after it the test files of this track and the count baseline.
- **Product files main brings**: `packages/config/src/format/document.ts` and `server/tenant-store.ts` (`keepParsed`, reviewed on main). The rest is tests, test helpers, `vitest.config.ts` and tools. No product code of ours changed; no region rule is touched.
- **Conflicts**: `docs/DECISIONS.md`, `docs/KPI_LOG.md`: both sides. `tools/db/local-env.test.ts`, `tools/jobs/test/rebuild.test.ts`: the cases of both, with main's undo block.
- **Our 61 test files** (33 new, 28 changed): 25 got the undo block (fresh modules, stubs and spies undone, connections closed) and `local-env.test.ts` one line in main's; they run in `node-fresh` now. 27 needed nothing (11 shared, 16 fresh with main's block). 8 stay in a process of their own: `touch.test.ts` writes a global, four are of the isolation suite, `request-path.test.ts` is on main's list, two are slow tests. No case, assertion or limit changed.
- **Count baseline**: main's, with the entries of the 506 files run here put in, as no whole run fitted: 3,318 files, 145,460 tests (main 3,287 and 144,907), 86 skipped as on main. No title of main is lost; 98 of the isolation suite moved between `procedures.test.ts` and `procedures-2.test.ts`, which halve the list of procedures (ours adds one).
- **Runs of the folders together**: main's order 472 files, 12,277 passed, 1 failed (`rebuild-grown.test.ts`, main's own, 5 of 5 alone; TS7B-F13); shuffled with 34 more files, seed 7196: 505 files, 12,776 passed, 0 failed; 111 of them (all 25) in one single worker, seed 31: 1716 passed, 0 failed.
- Exit 0: install, `contract:record` (nothing to record), `db:setup`, `db:migrate`, typecheck, lint, `--only check`, `frozen --reviewed`, `e2e-gate --reviewed`, `report.mjs`, tools/test with tools/accept/test (281 passed).
- **Not run**: full `pnpm verify` (it could not end before the push; GitHub's run counts), KPIs, browser suites, the slow tests.
