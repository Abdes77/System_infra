# TS7CS08 · The job workers and the files as targets of the switch-over

**Needs TS6A and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready early`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Track TS6B is not here yet: import nothing of it (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of the files it is moving or rewriting: `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`. The names below were read on 23 December 2026 in the finished code of TS6A (1d8fa6c3a) and TS7A (3e2d258fb).

## Outcome

`tools/standby/targets.json` lists what else runs next to the database, so a switch-over also moves the two job workers and points the apps at the replica of the files (Q31.34; design 2.14, decision 021 and 025). No value that is not there may stop a disaster switch: today neither a second worker host nor a replica bucket exists. A planned switch is the other way round: there a worker that is forgotten keeps running against the closed side, unseen.

## Read

- autobuild/steps/TS7C-common.md; tools/standby/hosting.mjs (header; `checkTargets`, `prepareHosting`, `manualDriver`, `hostingStage`, `healthStage`), targets.json, after-switch.mjs (`afterEnv`)
- tools/standby/test/hosting.test.ts lines 150 to 330 (how targets and values are tested); docs/RUNBOOK.md "Run the job workers"; packages/server/src/adapters/object-store.ts lines 1 to 20 and 218 to 230

## Owns

- tools/standby/switch.mjs, only the call of `prepareHosting`, the option `--no-workers`, `planLines`, `describe` and `reportOf`; tools/standby/hosting.mjs, tools/standby/targets.json, tools/standby/test/targets.test.ts (new), tools/standby/test/hosting.test.ts (added cases; its case "lists client and admin on the driver vercel" gets the two new targets and keeps every assertion on the first two), and the existing tests that run a planned switch over the committed list (no-leak.slow.test.ts for one): they get `--no-workers` and keep every assertion (`mode` missing in a direct call means: left out, not refused, so the calls of hosting.test.ts stay); docs/DECISIONS.md (new lines at the end)

## Interfaces

- A target may have `optionalVariables: string[][]`, groups of variables: a group whose `SWITCH_` values are all missing is left out with one line ("client: FILES_S3_BUCKET and FILES_S3_REGION keep their values: no SWITCH_CLIENT_FILES_S3_BUCKET is set"); a group with some but not all is refused before stage 1, naming the missing ones.
- A target may have `optional: true`: when none of its `SWITCH_<TARGET>_` values is set, a **disaster** switch leaves it out with one line ("worker: nothing is switched for it; when it runs, stop it and start it with the new settings by hand"). A **planned** switch refuses before stage 1, naming the target, unless `--no-workers` says that none runs. When some are set, the missing ones are refused in both modes.
- `prepareHosting(targets, env, { …, mode })` answers what it left out (`leftOut: [{ target, line }]`); the plan prints it, the stage `hosting` records it in the state file, and `reportOf` repeats it, also after a `--resume`.
- `healthUrl` may be missing for driver `manual` only; the health stage then records `none` for it with the line "look at Operations in the staff app: each worker seen less than 30 seconds ago", and `describe` prints that line for it, not "answered 200".
- `targets.json`, after `client` and `admin`:
  - `client`, `admin`: `optionalVariables: [["FILES_S3_BUCKET", "FILES_S3_REGION"]]`. The access key stays: the replica bucket is in the same AWS account (docs/HUMAN_TODO.md).
  - `worker` (`pnpm worker`) and `worker-staff` (`pnpm worker:staff`), both `manual`, `optional: true`, `region` `eu`, no `healthUrl`: `PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL`, `TENANT_DATABASE_URL_*`, `DISPATCH_TENANT_DATABASE_URL`, `DISPATCH_TENANT_DATABASE_URL_*`, and the optional group of the files. Two targets, not the one of design 2.14: the two programs use the same variable names with
    different roles (`erp_client`, `erp_admin`), so one set of values cannot serve both.
- `client` and `admin` stay first: the apps serve again before the switch waits for the operator at a manual target. A run whose only waiting targets are left out does not wait.
- `prepareHosting(targets, env, { region })`: with a serving region only its targets (field `region`); none is an empty list, no error (TS7CS09b uses it).
- `afterEnv` gives the after-commands the worker's values under their own prefix and never lets them replace a plain variable a target before it has set.
- The refusal of a value that connects as `erp_replicator`, `erp_migrator` or `erp_backup` holds for the new targets; `erp_dispatch` is right for `DISPATCH_*` and refused elsewhere.

## Tests (`targets.test.ts`, ordinary, no database)

The committed file passes `checkTargets` and holds the four targets in this order; each group rule (all, none, some); an optional target with none, some and all values; a manual target without `healthUrl` through `hostingStage` and `healthStage`; a `vercel` target without one is refused; the region filter; `afterEnv`; the role refusals; through `runSwitch` with injected stages: the report of a disaster switch without workers names both and the files, the same after a `--resume`; a planned one is refused, and goes on with `--no-workers`; the health line of a manual target; a switch of `client` and `admin` only, with exactly TS7A's variables, prepares the same as before; no value in any line.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/targets.test.ts:18 tools/standby/test/hosting.test.ts tools/standby/test/switch.test.ts tools/standby/test/no-leak.test.ts tools/standby/test/no-leak.slow.test.ts tools/rehearse/test/standby.test.ts` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS08: ...` for: values that may be missing and why (a disaster switch must not stop for a bucket that has no replica), a planned switch asks for them, two worker targets, no health address for a manual target

## Out of scope

The option `--region` and the credentials (TS7CS09b); making a second worker host or a replica bucket (docs/HUMAN_TODO.md, TS7CS14). Rule 14: no search.
