STATUS: DONE

# TS7AS07: hosting targets, drivers vercel/manual/local, after-switch, health stages, tools/deploy/regions.mjs

## Done when

- `pnpm verify` exits 0. I ran it once at the end, in the background, with its output in `.tmp/verify.log`:
  `verify: pnpm test ok in 945.9 s` / `verify: ok in 946.0 s` / `EXIT 0`.
- `pnpm test tools/standby/test tools/deploy` passes: `Test Files 10 passed (10)`, `Tests 194 passed (194)`, about 4 s.
- `node tools/checks/deploy-config.mjs` prints `deploy-config ok: both vercel.json files and their builds are complete` and exits 0.
  `git diff --quiet -- apps/client/vercel.json apps/admin/vercel.json` exits 0. The committed files still say `fra1`.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch.slow.test.ts` passes without any change to it: `Test Files 1 passed (1)`, `Tests 3 passed (3)`, 16.3 s. The log is `.tmp/switch-slow-ts7as07.log`. `.tmp/standby` is empty afterwards (`ls -A .tmp/standby | wc -l` gives 0).
- `git diff --numstat HEAD -- docs` gives `9 0 docs/DECISIONS.md` and `14 0 docs/HUMAN_TODO.md`, so no line was removed.
- `docs/HUMAN_TODO.md` has the Vercel line of design section 8 as item `9.TS7A-1 (from TS7AS07)`, with the calls that were not checked named. `docs/DECISIONS.md` has the vendor-check line, the fetch-instead-of-SDK line, three `reuse existing … instead of port` lines (the cleaner, the stage runner, the pinned CLI) and four lines on choices made.

## What was built

- `tools/standby/targets.json`: the targets `client` and `admin`, exactly as in design 2.8.
- `tools/standby/hosting.mjs`:
  - `readTargets` and `checkTargets`.
  - `prepareHosting`. It expands `TENANT_DATABASE_URL_*` from `loadDbEnv('migrator')` and replaces `<domain>` with `APP_DOMAIN`. It reads each value from `SWITCH_<TARGET>_<VARIABLE>`. `--driver` overrides every target's driver.
  - Refusals before stage 1, all naming variables and never values: every missing variable named at once, a bad region, a bad driver, and `local` without a caller.
  - The drivers `vercel`, `manual` and `local`, plus `runCommand`, `hostingStage` and `healthStage`.
- The `vercel` driver uses plain fetch with an injectable base URL. For each target it:
  1. upserts each variable for production;
  2. sets the project's function region;
  3. redeploys the newest ready production deployment;
  4. waits until that deployment is READY.

  If the new deployment's `regions` are not the standby's region, the driver cancels it and falls back to the pinned CLI. The fallback runs from a `git worktree` checkout of the production commit, rewritten by `tools/deploy/regions.mjs`, and the worktree is always removed afterwards. Every message is cleaned of the token and the values, and the token shows as `--token=***`.
- `tools/standby/after-switch.mjs`:
  - `STANDBY_AFTER_SWITCH` is comma separated. The default is `jobs:rebuild,feed:reset -- --all`.
  - Each entry runs as `pnpm <script> <args>`, without a shell, and only when `package.json` has the script.
  - The commands run with the new values, set both as `<TARGET>_<VARIABLE>` and as the plain name.
  - A failing command stops the stage.
- `tools/standby/switch.mjs`:
  - New stages `hosting`, `after` and `health` between `open` and `report`.
  - With `targets: []` (the default) they are recorded with `status: 'skipped'`.
  - With the `manual` driver the stage is recorded as `waiting` and the run exits 1; `--resume` then continues.
  - The plan and the report show the hosting stages.
  - The old refusal of any targets is replaced by `prepareHosting`, which runs before stage 1.
  - The command line reads `targets.json` into `runSwitch({ targets })`. From the command line, `--driver local` is refused with "the driver local needs a caller".
- `tools/deploy/regions.mjs` (`tools/deploy` is new):
  - Rewrites only the top-level `regions` list of both vercel.json files under `--root`, keeping their formatting.
  - Both files are prepared before either is written, so a refusal changes neither.
  - A region that does not match `^[a-z]{3}[0-9]$`, or a bad option, exits 2. A missing or unreadable file exits 1.
- Tests:
  - `tools/standby/test/hosting.test.ts` (24 tests) with `tools/standby/test/fake-vercel.ts`, a local HTTP stand-in that records each call and can echo the request in an error.
  - `tools/deploy/test/regions.test.ts` (8 tests).
  - Four new cases in `no-leak.test.ts`: a 401 and a 500 from Vercel with the marker echoed, the CLI fallback, and the manual/local drivers plus the missing-value refusal.
  - Stages 7 to 9 run from a state file whose stages 1 to 6 are recorded as done. The database stage functions and the connector refuse, so no database is used.

Time added to `pnpm test`: hosting.test.ts 1.6 s, which includes one `pnpm exec tsx` subprocess for the command-line refusal; regions.test.ts 0.2 s; the no-leak additions about 0.1 s. That is about 2 s of test time in parallel workers. This verify run took 946 s in total. No limit was raised and no test was loosened.

## Rule 14 search

- **Searched:** I unpacked `@vercel/sdk@1.28.78` (Apache-2.0) into a scratch folder with `npm pack` and read only the per-operation `funcs/` and `models/` files for project variables, project update and deployments.
- **Confirmed there:** the paths, the fields, and that the deployment body has no `regions` field.
- **Not used:**
  - The SDK itself: it is about 6,600 files for six calls, and raw fetch keeps the stand-in and the cleaning simple. No dependency was added.
  - The `vercel` CLI package: not unpacked, because the SDK answered the questions.
- **Copied:** nothing, so `THIRD_PARTY.md` has no new row.

## Deviations

- `stagesFor(mode)` keeps TS7AS06's meaning: the database stages plus `report`. A test in `switch.test.ts` builds the per-pair calls it expects from it. The whole stage order, which the state file, `--resume` and the plan use, is the new `switchStages(mode)`.
- The TS7AS06 test "refuses hosting targets, which this version does not switch" is unchanged and still passes: its target `{ name: 'client', driver: 'local' }` has no variables, so `checkTargets` refuses it with "the hosting targets are refused: …". Its title is now out of date; I did not edit it because the brief lists TS7AS06's tests under "Do not change".
- The platform pause of a planned switch (KSB3) now runs from the fence to the end of `hosting`, and the report says "(fence to hosting)". Until the hosting points at the standby, the platform is still served against the fenced primary. This matches the constant's own comment "stages 2 to 7". The KSB3 row's format is unchanged.
- The `vercel` driver also sets the project's function region (`PATCH /v9/projects/{id}` with `resourceConfig.functionDefaultRegions`), because the deployment request has no region field. That setting stays after the switch. TS7AS09 (switch back) has to set it back, and the runbook of a switch has to pause the deploy job of main. Both are recorded in DECISIONS.
- When a target waits under the `manual` driver, `runSwitch` exits 1 ("stopped"), as its exit-code contract already said for a stop.
- `.env.example` gained `STANDBY_HOSTING_REGION` and `STANDBY_AFTER_SWITCH`, with comments naming `SWITCH_<TARGET>_<VARIABLE>` and the Vercel secrets (rule 8). That file is outside "Owns".
- The HUMAN_TODO item is numbered `9.TS7A-1`, following the existing `12.T07C-1` pattern, so it cannot collide with numbered items that parallel tracks add.
- No UI was built and nothing goes into `autobuild/UI_DEFERRED.md`.

## Skipped

- The live check of the Vercel calls against a staging project: `docs/HUMAN_TODO.md` item `9.TS7A-1`, "Confirm `pnpm standby:switch --planned --driver vercel` against a staging project once …". Nothing reached Vercel; every Vercel call in the tests goes to `fake-vercel.ts`.
