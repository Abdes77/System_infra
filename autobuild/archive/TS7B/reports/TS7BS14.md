STATUS: DONE

# TS7BS14 · The North American deployment in CI, and the switch-over that knows it

The five files of the first check are all there. Nothing was deployed and no secret was set.

Verify: exit 0 in 1283 s

## Done when

1. `pnpm verify`: one full run to its end, in the background with nothing beside it: `verify: ok in 1282.5 s`, exit 0; 1628 files and 66444 tests passed (.tmp/ts7b-verify.log). The code and tests did not change after it.
2. `pnpm test tools/standby/test/regions.test.ts`: 31 passed.
   - Without the variable (unset, empty, blank; disaster and planned) the calls, health requests, stages, commands and their environments equal those of a run whose list has no `client-na`. The messages are equal too, but for the two lines the brief asks for: "hosting client-na: left out of this switch, ..." and "client-na was not switched: ...", the last line of the report.
   - With it but without `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL`: refused before stage 1, naming it; no call, no state file.
   - With both: only `PLATFORM_DATABASE_URL` is set, region `iad1`, health of `na.<domain>`. The command line fallback rewrites to `iad1`, and the driver `manual` names `iad1`.
   - After-commands: `APP_REGION=eu` whatever the shell says; one more `jobs:rebuild` with `APP_REGION=na` only when `client-na` was switched; its failure is one line of the report and `health` still runs.
   - Every switch in the file has its output and state file searched for the password and the token.
   - `standby:check`: `na` closed and empty, open, closed with a tenant of `na` or of `ca`, each with and without the variable, against a scratch database.
3. `pnpm test tools/standby/test/hosting.test.ts tools/standby/test/switch.test.ts tools/standby/test/roles.test.ts`: 84 passed. `pnpm test tools/checks/test/ci-workflow`: 54 passed.
4. `node tools/checks/ci-workflow.mjs`: exit 0. `node tools/checks/deploy-config.mjs`: exit 0, and it needed no change. `pnpm check:selftest`: exit 0, "219 fixtures of 38 checks", the five `deploy-na-*` among them.
5. docs/DECISIONS.md: six lines `- TS7BS14: `, among them the optional target, its fixed region and the place of the step in the job.

Also run:
- The slow standby tests no-leak, order, switch and switch-back on real pairs of clusters: 17 passed.
- By hand on the local target `regions`: the real `jobs:rebuild` through `afterStage`, and the by-hand command the report prints. Both ended "ok region=na" with 0 tenants, so they prove that the environment connects, not that pointers are written there.

Flaky: none

## For the reviewer

- Can a switch stop or wait longer? With the variable empty: no. With it set, `client-na` is a target like the others: a refused call or a health check that never answers stops the switch, after the EU projects were redeployed. The error then says how to go on: empty `VERCEL_CLIENT_NA_PROJECT_ID` and use `--resume`. Both stages are tested.
- A stop in the stage `hosting` caused by `client-na` comes before the stage `after`, so the EU's `jobs:rebuild` and `feed:reset` wait for that `--resume`.
- `--resume` with a changed variable: set after the stage `hosting`, the target stays left out and nothing is asked for it; emptied after it, the switch ends and the report says its health was not checked.
- The extra `jobs:rebuild` is ended after 120 seconds. The limit ends `pnpm`; a child it started may go on, which is harmless (a pointer written twice does nothing).

Deviations:
- New file tools/standby/targets.mjs, not under "Owns": `readTargets` and `checkTargets` moved there from hosting.mjs, which still exports them. `standby:check` needs the list, and fence.test.ts refuses the import cycle that importing hosting.mjs from roles.mjs makes.
- Additions the brief does not name: the 120 second limit; the hint in the error of a failed optional target; the field `notSwitched` in the state file; the rule of `ci-workflow` that the job's env must hold the variable (without it the step's `if:` is false for ever); the option `pairItems` of `runCheck`, for tests.
- `ci-workflow.mjs` reads `REGIONS.na.hostingRegion` as text from packages/db/src/regions.ts: `engines` allows Node 22.12, which cannot import a `.ts` file without a flag.
- `standby:check` counts tenants of any status, and those of `ca`, which `na` serves. When the primary does not answer it does not add a second line about regions.

Skipped: none here. The live deployment and a live switch need the second Vercel project (docs/HUMAN_TODO.md, TS7BS19).

Reuse (rule 14): no search, as the brief says. Reused: `tools/deploy/regions.mjs`, `appRegionProblem`, `connectDb`, `runCommand`, `regionScratch`, `leaksOf`, the stand-in fake-vercel.ts.

UI deferred: none

For docs: RUNBOOK "Switch to the standby (lost region)": `client-na` is switched only when `VERCEL_CLIENT_NA_PROJECT_ID` is in the operator's shell, and then needs `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` (the pooled address of `erp_client` at the standby's platform database) and, for `jobs:rebuild` and `feed:reset` of `na`, `DATABASE_SECRET_KEYS`; its functions stay in `iad1`; the report's last lines name a target left out and the `jobs:rebuild` command to run by hand; when that project fails, empty the variable and run `--resume`. RUNBOOK "Set up the standby": `pnpm standby:check` also fails for a region in use whose variable or key is missing. ARCHITECTURE and RUNBOOK, CI: the last step of job `deploy`, "Deploy the North American client app", runs only with the secret `VERCEL_CLIENT_NA_PROJECT_ID`. ARCHITECTURE, standby: target fields `region`, `hostingRegion`, `optional`; file tools/standby/targets.mjs.
For HUMAN_TODO: after creating the North American Vercel project, set the GitHub secret `VERCEL_CLIENT_NA_PROJECT_ID`, and keep it with `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` and `DATABASE_SECRET_KEYS` where the operator keeps the switch-over's variables; check with `pnpm standby:check`.
For THREAT_MODEL: `DATABASE_SECRET_KEYS` is now needed in the operator's shell during a switch once `na` has tenants; it is passed to the after-commands only through the environment and is not printed by the switch. The error text of a third-party command is cleaned of the URLs and the Vercel token, but `DATABASE_SECRET_KEYS` is not among the values the standby's cleaner knows.
