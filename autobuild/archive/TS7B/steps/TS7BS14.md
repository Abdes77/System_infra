# TS7BS14 · The North American deployment in CI, and the switch-over that knows it

**Needs tracks TS6A and TS7A, both merged into this branch** (97c0c027 and 3e2d258f), and TS7BS08 done. First run
`ls tools/deploy/regions.mjs tools/standby/targets.json tools/standby/hosting.mjs tools/standby/after-switch.mjs tools/standby/test/fake-vercel.ts`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were compared with the merged code on 23 December 2026 (autobuild/reports/TS7B-name-check.md); where the code differs all the same, the code wins and the difference goes under "Deviations".
**Track TS6B is not in this branch and this step does not wait for it.** Its step TS6BS08 changes the job `migrate`, the part of ci-workflow.mjs on that job, every fixture of ci-workflow (each holds a whole ci.yml) and `pnpm standby:migrate --all`: touch none of these; keep your changes to ci-workflow.mjs and its test in one block of their own on job `deploy`, and make no more fixtures than are named here. TS7BS16b joins the two.

## Outcome

Once the owner has a second Vercel project, the job `deploy` deploys the tested commit to it with its functions in `iad1`; until then CI does what it does now (Q31.47; design 2.20). The disaster switch-over of track TS7A knows the new target: its one database variable (the EU platform database) moves too, its functions stay in North America, and
**while the project does not exist the switch-over works exactly as before.** Today `prepareHosting` refuses the whole switch when a target's variable is missing, and gives every target the standby's region.

## Read

- .github/workflows/ci.yml, job `deploy`; tools/checks/ci-workflow.mjs (job `deploy` part) and three of its fixtures; tools/checks/deploy-config.mjs lines 1 to 50; tools/deploy/regions.mjs lines 1 to 40
- tools/standby/targets.json; tools/standby/hosting.mjs lines 1 to 225, 270 to 420 and 525 to 580; where tools/standby/switch.mjs uses `prepareHosting`, `assertRegionMoves` and `afterStage`, and its `reportOf`; tools/standby/after-switch.mjs (whole); tools/jobs/rebuild.ts (header); tools/standby/test/hosting.test.ts lines 1 to 120
- packages/db/src/regions.ts (`REGIONS.na.hostingRegion`); docs/HOWTO.md "Add a check"

## Owns

- .github/workflows/ci.yml (job `deploy` only); tools/checks/ci-workflow.mjs, fixtures `tools/checks/fixtures/ci-workflow/deploy-na-*`, tools/checks/test/ci-workflow/**
- tools/standby/targets.json, tools/standby/hosting.mjs, tools/standby/after-switch.mjs, tools/standby/roles.mjs (`runCheck` or what `pnpm standby:check` calls) and, only as far as needed, switch.mjs; tools/standby/test/regions.test.ts (new), tools/standby/test/hosting.test.ts (the one case named below); .env.example (comments, `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` if its neighbours are listed); docs/DECISIONS.md

## Do not change

- apps/*/vercel.json (they keep `fra1`), the existing cases of tools/standby/test/**, with one exception: in hosting.test.ts "lists client and admin on the driver vercel, as design 2.8" expects exactly those two names; it then expects `client`, `admin`, `client-na`, and its loop keeps every assertion for the first two; the jobs `verify`, `e2e` and `migrate`

## Interfaces

- Job `deploy`: `VERCEL_CLIENT_NA_PROJECT_ID: ${{ secrets.VERCEL_CLIENT_NA_PROJECT_ID }}` in its env; not among the secrets the gate asks for. A last step "Deploy the North American client app", `if: steps.gate.outputs.run == 'true' && env.VERCEL_CLIENT_NA_PROJECT_ID != ''`, env `VERCEL_PROJECT_ID` from that secret: `node tools/deploy/regions.mjs --region iad1`, then the same three pinned `vercel` commands. Last, because it rewrites the checkout and because its failure must not hold back the EU.
- `ci-workflow.mjs`: a workflow without the North American step stays valid. A step whose env takes `VERCEL_CLIENT_NA_PROJECT_ID` must run `node tools/deploy/regions.mjs --region iad1` before `vercel … build`, come after the EU client and admin steps, and carry that `if:`. Fixtures: without the rewrite, rewrite after the build, before the EU steps, without the `if:`, another region.
  The region it accepts is `REGIONS.na.hostingRegion`, read from the source and not written twice. `deploy-config.mjs` needs no change (it reads the committed files); say so if you find otherwise.
- `targets.json`: `{ "name": "client-na", "driver": "vercel", "project": "VERCEL_CLIENT_NA_PROJECT_ID", "region": "na", "hostingRegion": "iad1", "optional": true, "healthUrl": "https://na.<domain>/api/health", "variables": ["PLATFORM_DATABASE_URL"] }`.
- Never forgotten in a disaster: the variable lives with the operator, not only as a GitHub secret. `pnpm standby:check` fails with "VERCEL_CLIENT_NA_PROJECT_ID is not set, but region na is open or has tenants" when `platform.regions` or `platform.tenants` of the primary say so; the switch repeats a left-out target in its final summary ("client-na was not switched: …"), which is where the operator looks last. It does not stop the switch.
- `hosting.mjs`: `checkTargets` accepts and checks `region`, `hostingRegion` and `optional`. `prepareHosting`: an `optional` target whose `project` variable is empty is left out, with one log line naming it; as soon as that variable is set, every other value it needs is required like any target's, so a real North American project is not half-switched.
  A target with `hostingRegion` is deployed there, whatever STANDBY_HOSTING_REGION says, through the API and through the command line fallback; `assertRegionMoves` leaves it out. A target without it behaves as today.
- **The after-commands, per region.** `pnpm jobs:rebuild` visits only the tenants of the region its `APP_REGION` names (TS7BS04), so today it takes whatever the operator's shell says. `afterEnv` sets `APP_REGION` to the `region` of the target the plain variables come from (`client`, first in the file: `eu`; `prepareHosting` passes `region` on; targets that name none, as the rehearsal's and some tests', change nothing). When a target of another region was switched, `afterStage` runs `jobs:rebuild` once more for each such region, last: `APP_REGION=<region>`, that target's `PLATFORM_DATABASE_URL`, and no `TENANT_DATABASE_URL`, `CLIENT_TENANT_DATABASE_URL` or `_<ID>` form of them.
  A failure of this extra run is one line in the report of the switch with the command to run by hand, never a stop: the job pointers live in the tenant databases, which this switch did not move there. `feed:reset -- --all` goes over all regions as the migrator and is not repeated; it reaches a database only the registry knows with `DATABASE_SECRET_KEYS` in the operator's shell and stops the stage without it, so `standby:check` also fails, naming that variable, when region `na` has tenants and it is not set.

## Rules

- New lines at the end of docs/DECISIONS.md start `- TS7BS14: ` (choices the brief left open, and what it names); never open that file whole
  (2 MB: `tail -n 20`). Shared documents get added lines only.
- No screen, no feature key, no browser test, no hosted change, no paid resource. A missing or empty variable never stops an app
  from starting. No log line, error or answer holds a URL with a password, a key or a sealed value.
- The report ends with three lines, each filled or `none`: `For docs:` (what ARCHITECTURE, HOWTO or RUNBOOK must say, with exact names), `For HUMAN_TODO:`, `For THREAT_MODEL:`. TS7BS19 collects them.
- Send long output to `.tmp/` and show its last 15 lines. A test runs beside the whole suite: own tenants, own ids, no wall-clock sleep.
- Nothing is deployed and no secret is set. Vercel's calls run against TS7A's stand-in (tools/standby/test/fake-vercel.ts).

## Done when

- `pnpm verify` exits 0: one full run to its end by the builder (15 to 30 minutes: start it in the background with its output in
  `.tmp/ts7b-verify.log` and nothing else beside it, wait for it), and the report has a line `Verify: exit 0 in <seconds> s`. A failing
  test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify again
- `pnpm test tools/standby/test/regions.test.ts`: without the variable the plan, the calls and the messages equal today's; with it but without `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` a refusal before stage 1 that names it; with both: `PLATFORM_DATABASE_URL` set, region `iad1`, no `TENANT_DATABASE_URL`, health of `na.<domain>`; the command line fallback uses `iad1`; no value in a message; the after-commands: `APP_REGION=eu` for the EU run whatever the shell says, one more `jobs:rebuild` with `APP_REGION=na` only when `client-na` was switched, and its failure ends in the report while the stage `health` still runs
- the same file: `standby:check` with `na` closed and empty, open, closed with a tenant, each with and without the variable; the summary names a left-out target
- `pnpm test tools/standby/test/hosting.test.ts tools/standby/test/switch.test.ts tools/standby/test/roles.test.ts` and `pnpm test tools/checks/test/ci-workflow` pass
- `node tools/checks/ci-workflow.mjs`, `node tools/checks/deploy-config.mjs` and `pnpm check:selftest` exit 0
- docs/DECISIONS.md: the optional target, its fixed region, the place of the step in the job

## Out of scope

Creating the project (docs/HUMAN_TODO.md, TS7BS19); a staff or portal project in North America; standbys of North American databases (TS7C). Rule 14: no search.

## For the reviewer

- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:*` command (the gate runs those right after you); instead `node tools/verify.mjs --only typecheck`,
  `--only lint` and `--only check`. A second implementation of something the repository has is a finding you must fix.
- A switch-over happens under pressure: can this change make one stop, wait longer, or move the North American functions, in any mix of set and missing variables?
