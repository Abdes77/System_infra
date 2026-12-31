# TS7AS07 · Hosting targets, drivers, after-commands and health

## Outcome

After the database stages, the switch-over points every hosting project at the standby and redeploys
it in the hosting region next to it, with no DNS change (design 2.8), runs the commands that rebuild
disposable state (stage 8) and waits until each target answers its health check (stage 9). Targets are
data (`targets.json`), so later tracks add theirs. The Vercel driver is proven only against a local
stand-in of its REST calls; nothing reaches Vercel.

## Read

- `docs/design/part-31.md` sections 2.7 (stages 7 to 9), 2.8, 8 (the Vercel line)
- `tools/standby/switch.mjs` (the stage runner, the state file, `runSwitch` options),
  `tools/standby/config.mjs`, `secrets.mjs`
- `apps/client/vercel.json`, `apps/admin/vercel.json` (both `"regions": ["fra1"]`),
  `tools/checks/deploy-config.mjs` (unchanged by this step)
- `.github/workflows/ci.yml` job `deploy` (how the repository deploys with `vercel@68.9.0` today)
- `packages/db/src/env.ts` (`loadDbEnv`: the tenant database ids behind `TENANT_DATABASE_URL_*`)

## Owns

- `tools/standby/targets.json`, `hosting.mjs`, `after-switch.mjs` (new); `tools/standby/switch.mjs`:
  stages `hosting`, `after`, `health`, the refusal before stage 1, and the command line reading
  `targets.json` into `runSwitch({ targets })` (the function's default stays `[]`: with no targets the
  three stages are recorded `skipped`, so TS7AS06's tests run unchanged)
- `tools/deploy/regions.mjs` (new; `tools/deploy` does not exist in main) and
  `tools/deploy/test/regions.test.ts`
- `tools/standby/test/hosting.test.ts`, `tools/standby/test/fake-vercel.ts` (fast); additions to
  `no-leak.test.ts`
- `docs/HUMAN_TODO.md`: the one line named below; `docs/DECISIONS.md`: new lines at its end

## Do not change

- `apps/*/vercel.json` and `tools/checks/deploy-config.mjs` (the committed files keep `fra1`).
- The database stages of `switch.mjs` and the tests of TS7AS06 (fix a defect only with a line under
  Deviations); `.github/**`.

## Interfaces

- `targets.json` exactly as design 2.8 (`client`, `admin`; driver `vercel`; `project` names the
  variable holding the project id; `healthUrl` with `<domain>` replaced from `APP_DOMAIN`; `variables`
  with the wildcard `TENANT_DATABASE_URL_*`, which expands to the tenant ids of the environment).
- New values come from `SWITCH_<TARGET>_<VARIABLE>` (target and variable upper case); a listed
  variable without a value stops the run before stage 1 with the names of all missing variables (never
  a value). `STANDBY_HOSTING_REGION` (three letters and a digit) is required for driver `vercel`.
- Drivers (`hosting.mjs`), each `{ apply(target, variables, { region, log }) }`:
  - `vercel`: Vercel's REST API with `VERCEL_TOKEN` and `VERCEL_ORG_ID`: set each variable for the
    production target, then a production deployment of the commit now in production with the functions
    in `STANDBY_HOSTING_REGION`; if one deployment's region cannot be chosen by the API, the fallback of
    design 2.8 (the command line from a temporary checkout whose `vercel.json` files carry the region via
    `tools/deploy/regions.mjs`). Base URL injectable (the stand-in). Errors cleaned of the token and values.
  - `manual`: prints the variable names to set (never values) and the redeploy to make, records the
    stage as waiting and stops; `--resume` goes on once the operator has done it.
  - `local`: calls the function the caller passes with the new variables (tests and the rehearsal,
    which restart the in-process API there). From the command line, `--driver local` is refused with a
    message saying it needs a caller.
  - `--driver <name>` replaces every target's driver for the run.
- `after-switch.mjs`: `STANDBY_AFTER_SWITCH` (default `jobs:rebuild`, `feed:reset -- --all`): each
  runs as `pnpm <script> <args>` with the new database settings, only when `package.json` has the script
  (`jobs:rebuild` exists in main, `feed:reset` does not yet); a failing one stops the stage.
- Stage `health`: each `healthUrl` answers 200 within 10 minutes (the limit injectable for tests).
- `tools/deploy/regions.mjs --region <r> [--root <dir>]`: rewrites only `regions` in
  `apps/client/vercel.json` and `apps/admin/vercel.json` under the root (default the repository),
  keeping the rest and the file's formatting; a region not matching `^[a-z]{3}[0-9]$` exits 2.

## Vendor check (builder rule 14)

Vercel's documentation is not reachable from this machine (npm and GitHub only). Check the REST paths
and fields against the source of an npm package: first `@vercel/sdk` (`npm pack` into a scratch folder;
read only its per-operation model files for project variables and deployments), else the `vercel` CLI
the workflow pins (`npm pack vercel@68.9.0`): never read the whole bundle, grep the unpacked package for
`/v10/projects`, `/env`, `/v13/deployments`, `regions` and read only the matching lines. Use the SDK
itself only if its licence is allowed and it fits, else plain `fetch`. Write what you checked, and what you
could not, into DECISIONS, and add to `docs/HUMAN_TODO.md` design section 8's line: "Confirm `pnpm
standby:switch --planned --driver vercel` against a staging project once (`docs/RUNBOOK.md`, 'Timed
rehearsal of the switch-over'), and write the time into `docs/KPI_LOG.md`; then twice a year." with the
unchecked calls named.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Reuse before port: DECISIONS lines `- TS7AS07: reuse existing <thing> instead of port (<why>)`
  (the cleaner, the stage runner, the pinned CLI). A duplicate is a MUST finding for the reviewer.
- Fast tests only; report the seconds they add to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.
- No deploy, no call to Vercel, no credential value in the repository (the stand-in takes any token).
- Stop every local server the tests start.

## Tests

- `hosting.test.ts` with `fake-vercel.ts` (a local HTTP stand-in recording calls): the variables set
  for production on both projects, then one deployment each in the region; a 401 or 500 stops the stage
  with a clean message; a missing `SWITCH_` value refuses before stage 1; `manual` stops and `--resume`
  continues; `local` receives the variables; after-commands run only existing scripts; the health stage
  passes on 200 and fails after its limit. Stages 7 to 9 run from a state file whose stages 1 to 6 are
  recorded as done (no database needed).
- `tools/deploy/test/regions.test.ts`: on a temporary copy, `lhr1` rewrites both files and nothing else;
  `LHR1` and `lhr` are refused.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test tools/deploy` passes.
- `node tools/checks/deploy-config.mjs` exits 0 and `git diff --quiet -- apps/client/vercel.json apps/admin/vercel.json`.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch.slow.test.ts` passes unchanged (a call shaped
  like TS7AS06's, without targets, keeps working); nothing left under `.tmp/standby`.
- `git diff --numstat HEAD -- docs` shows no removed line.
- `docs/HUMAN_TODO.md` has the Vercel line; `docs/DECISIONS.md` the vendor check and reuse lines.

## Out of scope

Cleanup and switch back (TS7AS09); targets `worker` and `client-na` (TS7C, TS7B).
