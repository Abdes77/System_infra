# TS7AS07 review

Reviewed: `git diff 9c30baf0..0d4a55af`, which covers targets.json, hosting.mjs, after-switch.mjs, the switch.mjs stages, tools/deploy/regions.mjs, the tests, fake-vercel.ts, the no-leak additions, `.env.example`, DECISIONS and HUMAN_TODO. I checked them against the brief and design 2.7 to 2.8.

## Problems found and fixed

1. **The command-line fallback made the operator's clone shallow (medium).** When the production commit was missing locally, `deployWithCli` ran `git -C <repo> fetch --depth 1 origin <sha>`. In a full clone this writes `.git/shallow` and cuts the operator's history at that commit. I reproduced this with two local repositories: `--is-shallow-repository` went from false to true, and `git log <sha>` showed only 1 commit.
   - Fix: `tools/standby/hosting.mjs` now fetches without `--depth`. I checked by hand that this works in both a full clone and a shallow clone, and that a full clone stays full.
   - Test: `hosting.test.ts`, "fetches a production commit the checkout lacks without making the clone shallow".
2. **A malformed `STANDBY_AFTER_SWITCH` was found only at stage 8 (low).** The value was found to be malformed only after the database had been opened and the hosting already pointed at the standby. The design and the brief say the hosting values are refused before stage 1.
   - Fix: `tools/standby/switch.mjs` now parses it with `parseAfterSwitch` right after `prepareHosting`, whenever there are targets.
   - Test: `hosting.test.ts`, "refuses a malformed STANDBY_AFTER_SWITCH before stage 1". It checks that no stage function runs and that no state file is written.

## Checked, no change needed

- `targets.json` matches design 2.8 exactly.
- `SWITCH_<TARGET>_<VARIABLE>` and the `TENANT_DATABASE_URL_*` expansion come from `loadDbEnv('migrator')`.
- A run is refused before stage 1 if any value is missing, and the refusal names every missing variable. It never prints a value.
- `--driver` overrides every target's driver. The command line refuses `--driver local`.
- Driver `manual` records the stage as `waiting`, and `--resume` goes on with `after`.
- The health stage's limit can be injected.
- `regions.mjs` checks the region against `^[a-z]{3}[0-9]$`, writes both files or neither, and keeps the formatting.
- The Vercel driver cleans every message of the token and the values. This is proven by echo tests against the stand-in in `no-leak.test.ts`. The CLI token is shown as `***`. The after-commands run without a shell, and their script names are checked.
- The after-commands get `CLIENT_PLATFORM_DATABASE_URL` and the other new settings, which `jobs:rebuild` (role `erp_client`) reads.
- TS7AS06 compatibility:
  - Old state files still pass the order check in `readState`.
  - `stagesFor` keeps its meaning.
  - Running without targets records the three stages as `skipped`.
  - The slow test is unchanged and passes.
- Reuse:
  - The cleaner, `waitFor`, the stage runner and the pinned CLI commands are all reused.
  - `runCommand` is not a duplicate: the one in `tools/accept/run.mjs` runs through `bash -c` and buffers its output, so it does not fit here.
- Nothing was copied, so `THIRD_PARTY.md` needs no row. The SDK was only read, and it is Apache-2.0.
- No UI was built.
- Accepted as recorded in DECISIONS, not changed:
  - The plan-only run also needs every `SWITCH_` value.
  - The KSB3 pause excludes the time an operator spends on the `manual` driver.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step.

## Commands run

- `pnpm test tools/standby/test tools/deploy`: 10 files and 196 tests passed.
- `pnpm verify`, run in the background with its output in `.tmp/verify.log`: `verify: ok in 825.0 s`, `EXIT 0`.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch.slow.test.ts`: 3 tests passed. `.tmp/standby` is empty afterwards.
- `node tools/checks/deploy-config.mjs` exits 0.
- `git diff --quiet -- apps/client/vercel.json apps/admin/vercel.json` exits 0.
- The step's changes under `docs` remove no line.
