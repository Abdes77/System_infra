# TS7CS08 · Review

One problem found and repaired; four points noted and left.

Verify: exit 0 in 1533 s

## Problems

1. **Medium, repaired: after a switch the apps kept the old address of the job queue, and nothing said so** (`tools/standby/targets.json`, `tools/standby/hosting.mjs`).
   The client and the admin project both hold `DISPATCH_TENANT_DATABASE_URL` (`docs/HUMAN_TODO.md` 5.6), which neither TS7A's targets nor the brief list for them. Left at the old side:
   - the scheduled call that stands in for a missing worker runs no job after a switch without workers, the case this step makes possible (no invitation emails);
   - Operations reads the workers and queues through that same address (`packages/server-admin/src/procedures/jobs.ts`), so this step's health line, "look at Operations ...", sent the operator to a page that shows the old queue.

   Now `client` and `admin` have a second optional group, `DISPATCH_TENANT_DATABASE_URL` with `DISPATCH_TENANT_DATABASE_URL_*`. With its values it is switched; without any, the plan, the state file and the report name it; with some, the run is refused. A group may therefore hold a `<NAME>_*` after its first name. With exactly TS7A's variables the prepared targets are the same as before.
   This goes beyond the list in the brief; `docs/DECISIONS.md` has the line `- TS7CS08 (review): ...`.
   Test: `targets.test.ts`, "the queue address of an app moves with it, for every tenant database, or is named" (new), one more malformed group, and the expected left-out lines of the plan and the report now include the new group. Read from the code and tested on the prepared values; not tried on a real host.

## Noted, not changed

- **For TS7CS14 (documents):** name `SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL`, `SWITCH_ADMIN_DISPATCH_TENANT_DATABASE_URL` and their `_<ID>` forms beside the worker values: without them Operations shows the old queue.
- **For TS7CS14:** `--driver vercel` replaces the driver of every target, so with worker values set it is refused (`the target "worker" of the driver vercel names no project`; tried). The staging command in `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md` 9.TS7A-1 and 9.TS7A-2 uses it: with workers leave the option out (Vercel is the default of both apps), without workers add `--no-workers`.
- `--no-workers` must be given again with `--resume`, while the printed advice says only "run again with --resume". The refusal names the option; the builder recorded it.
- When the worker values are gone from the shell at a `--resume` after the stage `hosting`, the plan says that nothing is switched for the worker although the state file has it, and the health stage gives it no line. The report still names the worker from the state file.

## Checked, nothing to change

- All, none and some values of a group and of an optional target, in both modes; `worker` and `worker-staff` do not take each other's values.
- A planned run refuses before stage 1 and before a state file exists; the left-out lines come from the state file after a `--resume`.
- A missing `healthUrl` is accepted for the driver `manual` only, also when `--driver vercel` replaces it.
- The role refusals, `erp_dispatch` included, for encoded names and a `user` in the query.
- `afterEnv` needed no change: the first target's plain value stays, each worker has its own prefix.
- The new values are covered by the cleaner and by `withoutSecrets` (`SWITCH_*`).
- The changed existing tests only gained `--no-workers`; the committed-list case keeps its assertions on the first two targets. No stub, no copied file, no second implementation.

## Commands run

- The step's six test files, `no-leak.slow.test.ts` included: `ts7c tests: ok, 196 test(s) of 6 file(s) passed, none skipped` (before a last re-wrap of one comment).
- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- One full `pnpm verify` after the last change: 1,574 test files and 59,966 tests passed, 26 files and 48 tests skipped.

Changed frozen files: none.
