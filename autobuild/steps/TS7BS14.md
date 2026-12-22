# TS7BS14 · The North American deployment in CI, and the switch-over that knows it (needs main with TS6A, TS7A, TS6B)

**Needs TS6A, TS7A and TS6B in `main`, and `main` merged into this branch.** First run
`ls packages/db/src/registry.ts packages/db/src/registry-write.ts tools/db/create.mjs tools/deploy/regions.mjs`: if one is missing,
write `STATUS: BLOCKED` with that reason and change nothing. Names below were read on those tracks' branches (TS6B: partly in
its plan only) before the merge; where the merged code differs, the code wins and the difference goes under "Deviations".

## Outcome

Once the owner has a second Vercel project, the job `deploy` deploys the tested commit to it with its functions in `iad1`; until then CI does what it does now (Q31.47; design 2.20). The disaster switch-over of track TS7A knows the new target: its one database variable (the EU platform database) moves too, its functions stay in North America, and
**while the project does not exist the switch-over works exactly as before.** Today `prepareHosting` refuses the whole switch when a target's variable is missing, and gives every target the standby's region.

## Read

- .github/workflows/ci.yml, job `deploy`; tools/checks/ci-workflow.mjs (job `deploy` part) and three of its fixtures; tools/checks/deploy-config.mjs lines 1 to 50; tools/deploy/regions.mjs lines 1 to 40
- tools/standby/targets.json; tools/standby/hosting.mjs lines 1 to 225, 270 to 420 and 525 to 580; where tools/standby/switch.mjs uses `prepareHosting` and `assertRegionMoves`; tools/standby/test/hosting.test.ts lines 1 to 120
- packages/db/src/regions.ts (`REGIONS.na.hostingRegion`); docs/HOWTO.md "Add a check"

## Owns

- .github/workflows/ci.yml (job `deploy` only); tools/checks/ci-workflow.mjs, fixtures `tools/checks/fixtures/ci-workflow/deploy-na-*`, tools/checks/test/ci-workflow/**
- tools/standby/targets.json, tools/standby/hosting.mjs, tools/standby/roles.mjs (`runCheck` or what `pnpm standby:check` calls) and, only as far as needed, switch.mjs; tools/standby/test/regions.test.ts (new); .env.example (comments, `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` if its neighbours are listed); docs/DECISIONS.md

## Do not change

- apps/*/vercel.json (they keep `fra1`), the existing cases of tools/standby/test/**, the jobs `verify`, `e2e` and `migrate`

## Interfaces

- Job `deploy`: `VERCEL_CLIENT_NA_PROJECT_ID: ${{ secrets.VERCEL_CLIENT_NA_PROJECT_ID }}` in its env; not among the secrets the gate asks for. A last step "Deploy the North American client app", `if: steps.gate.outputs.run == 'true' && env.VERCEL_CLIENT_NA_PROJECT_ID != ''`, env `VERCEL_PROJECT_ID` from that secret: `node tools/deploy/regions.mjs --region iad1`, then the same three pinned `vercel` commands. Last, because it rewrites the checkout and because its failure must not hold back the EU.
- `ci-workflow.mjs`: a workflow without the North American step stays valid. A step whose env takes `VERCEL_CLIENT_NA_PROJECT_ID` must run `node tools/deploy/regions.mjs --region iad1` before `vercel … build`, come after the EU client and admin steps, and carry that `if:`. Fixtures: without the rewrite, rewrite after the build, before the EU steps, without the `if:`, another region.
  The region it accepts is `REGIONS.na.hostingRegion`, read from the source and not written twice. `deploy-config.mjs` needs no change (it reads the committed files); say so if you find otherwise.
- `targets.json`: `{ "name": "client-na", "driver": "vercel", "project": "VERCEL_CLIENT_NA_PROJECT_ID", "region": "na", "hostingRegion": "iad1", "optional": true, "healthUrl": "https://na.<domain>/api/health", "variables": ["PLATFORM_DATABASE_URL"] }`.
- Never forgotten in a disaster: the variable lives with the operator, not only as a GitHub secret. `pnpm standby:check` fails with "VERCEL_CLIENT_NA_PROJECT_ID is not set, but region na is open or has tenants" when `platform.regions` or `platform.tenants` of the primary say so; the switch repeats a left-out target in its final summary ("client-na was not switched: …"), which is where the operator looks last. It does not stop the switch.
- `hosting.mjs`: `checkTargets` accepts and checks `region`, `hostingRegion` and `optional`. `prepareHosting`: an `optional` target whose `project` variable is empty is left out, with one log line naming it; as soon as that variable is set, every other value it needs is required like any target's, so a real North American project is not half-switched.
  A target with `hostingRegion` is deployed there, whatever STANDBY_HOSTING_REGION says, through the API and through the command line fallback; `assertRegionMoves` leaves it out. A target without it behaves as today.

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
- `pnpm test tools/standby/test/regions.test.ts`: without the variable the plan, the calls and the messages equal today's; with it but without `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` a refusal before stage 1 that names it; with both: `PLATFORM_DATABASE_URL` set, region `iad1`, no `TENANT_DATABASE_URL`, health of `na.<domain>`; the command line fallback uses `iad1`; no value in a message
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
