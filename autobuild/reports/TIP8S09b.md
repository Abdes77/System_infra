STATUS: DONE

The first attempt built this step; its one whole verify was red because of the clock (below). In this attempt I read every hunk of `git diff` and every new file against the brief, found nothing to correct, and ran all checks again. No code changed in this attempt.

Verify: exit 0
Verify time: 4090.2 s

## Done when

**The tests pass with the counts above.** One vitest run over `packages/server/test/industry`, `packages/server/test/jobs`, `packages/server-admin/test/layers` and `packages/server-admin/test/overrides` (the gate's four folders), and beside them `packages/server/test/isolation/industry-changes.test.ts`, `packages/server-admin/test/tenant-access` and `packages/server-admin/test/lifecycle/archive.test.ts`: exit 0, 450 tests, all passed.

| label | wanted | passed |
|---|---|---|
| `kill:` | 9 | 18 |
| `account:` | 7 | 7 |
| `staff:` | 3 | 3 |
| `override:` | 3 | 4 |

The slowest case of the two new files took 1.13 s. `packages/server/test/jobs/accounts.test.ts` is in that run, and `git diff --exit-code` on it exits 0.

**The job has its isolation input and `pnpm kpi:k1 --gate` passes.** The input is `packages/server/test/isolation-jobs/industry.ts`. Exit 0: `K1: 0 leaks (4999 cases, 0 failed; tenant tables covered 168 of 168; tenant procedures covered 369 of 369; tenant jobs covered 86 of 86)`. `node tools/checks/job-account.mjs`: exit 0, `job-account ok: 76 jobs in 3600 files`.

**`pnpm typecheck`, `pnpm lint`, `pnpm check`**, side by side after `node tools/db/ensure.mjs`: each exit 0.

**`pnpm verify` exits 0.** Run detached and alone, 1 January 2027, 00:08 to 01:17 UTC. Last lines of `.tmp/tip8s09b-verify.log`: `verify: ok in 4090.2 s`, `TIP8S09b verify exit 0`. `Test Files 3896 passed | 42 skipped (3938)`, `Tests 176351 passed | 92 skipped (176443)`. The former run had the same 42 and 92 skipped. No file outside `autobuild/` and `docs/` changed after it.

The whole runs of this step, two of the three allowed:

| run | when (UTC) | result |
|---|---|---|
| 1 | 31 December 2026, from 22:34 | exit 1: 3 cases of `packages/server-admin/test/lifecycle/archive.test.ts` red |
| 2 | 1 January 2027, from 00:08 | exit 0 |

That file failed alone too at 23:44 on 31 December and passed alone, unchanged, at 00:00 on 1 January. See TIP8-F09b-1.

## What was built

- `packages/server/src/industry/finish.ts`: the job. A `written` row goes on with `carryOn`, in every stage of the account. A `planned` one is the whole command again through `installLayers`, or ends `undone` (`forbidden`, `stale_base`, `account_not_open`, `too_late`, or the code of the refusal). A `planned` repair is left alone.
- `packages/server-admin/src/config/layers.ts`: `staffInstallLayers`. Its answer is that of `installLayers` with `overrides: { feature, given, code? }[]`.

## Deviations:

- **The job is asked for twice per command**, with the row and with the version. With one event, a repair that stopped as `planned` and stopped again after the later look had written its version would stay `written` for good.
- **`changes.ts` and `roles.ts` changed too**, which "Owns" does not name. The row is written in `changes.ts`, so its event has to be as well, and only that file reads the table. In `roles.ts` one line refuses a role in the name of staff outside the staff API.
- **A crashed command of staff is not fully carried out by the job.** A job cannot ask whether the staff member still has the right. `planned` ends `undone` with `forbidden`; `written` gives the admins' roles and names the asked ones as refused. Staff who send the command again before the job runs get all of it.
- **With overrides, `plans.write` is demanded as well.** It is the right of `overrides.setFeature`; without it the staff door would be a way round that right.
- The job gives no overrides: staff send the command again. The column `overrides` of `tenant.industry_changes` stays empty; the reason and the command stand in the row of `platform.staff_audit`.
- `install.ts` exports `runningOf` and `refusedFor` beside `carryOn`, and `InstallOptions` has a `signal`, so that a run that is cut off stops before the next person.
- Differences between the brief and the design: design 4.2 puts the job into `install.ts`, the brief into `finish.ts`; design section 5 has `installLayers` refuse an override of a `market.` key, the brief the staff file, and `installLayers` takes no overrides. The brief holds in both.

The choices are the `TIP8S09b` lines in `docs/DECISIONS.md`.

## Skipped:

None. No step needed an account, a key or a network.

Rule 14: nothing generic, no search.

## For the chain session:

- TIP8-F09b-1: `packages/server-admin/test/lifecycle/archive.test.ts` fails in the last hour of every month (UTC), for every track. It takes its start time as `NOW` and runs the hourly part again at `NOW` plus one hour, which then lies in the next month, where one more old month is due. A fixed `NOW` away from the end of a month would repair it, or a second tick less than an hour later. It belongs to part 11; the file is not touched here.
- TIP8-F09b-2, for TIP8S19, the line for `docs/RUNBOOK.md`: "After a closed workspace is opened again, run `pnpm jobs:rebuild --tenant <id>`. An install that had stopped after its version then gets its missing roles; one that had not written its version ends `undone` with `too_late`, or with `account_not_open` when the account does not pay, and has to be asked for again."
- TIP8-F09b-3, for TIP8S17: please look at the staff case above and at `plans.write`.
- `autobuild/kpi.json` was changed by `pnpm kpi:k1`. `autobuild/state.json` and the brief were changed by the orchestrator, not by this step.
- This step changes who gets which rights. `CLAUDE.md` asks for an independent review before it ships; none has been done here.
