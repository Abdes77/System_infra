# TS7AS06 · The switch-over: database stages, state file and resume

## Outcome

One command points the platform's data at the standby (design 2.7): in a disaster it fences what is
left of the old primary, detaches the copy, moves the sequences past anything the old side could have
issued and opens the standby to the application roles; in planned mode it also waits for a final beat,
so no acknowledged write is lost. Every stage is recorded in a state file, so a run stopped half-way
resumes where it stopped. This step changes which roles may connect to which database (the fence and
the opening) and checks the application roles' safety: it gets an independent review. Stages 7 to 9
(hosting, after-commands, health) are TS7AS07's.

## Read

- `docs/design/part-31.md` sections 2.7, 2.9 (switch back, for context), 5.1
- `tools/standby/config.mjs`, `secrets.mjs`, `status.mjs` (`standbyStatus`, `dataUpTo`; TS7AS05), `sync.mjs`,
  `setup.mjs`, `pg-local.mjs`, `test/support.ts`
- `packages/db/src/role-safety.ts` and `packages/db/test/role-safety/assert-safe-db-role.test.ts`
- `tools/kpi/k3.mjs` (`logRow`, `stepTag`), `tools/backup/args.mjs` (`checkOptions`)

## Owns

- `tools/standby/switch.mjs` (new); `package.json` script `standby:switch`; `.gitignore`: the default
  state file `standby-switch.json`
- `packages/db/src/role-safety.ts`: the check of a named role exported (see Interfaces); nothing else
- `tools/standby/test/switch.test.ts` (fast), `switch.slow.test.ts`; additions to `no-leak.test.ts`
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/db/test/role-safety/**` (it must pass unchanged), `docs/contracts/**`, every migration.
- `tools/standby/setup.mjs`, `sync.mjs`, `status.mjs` (fix a defect only with a line under Deviations).

## Interfaces

- `pnpm standby:switch --disaster|--planned [--names a,b] [--confirm a,b] [--state <file>] [--resume]
  [--dry-run] [--driver <name>] [--log]`, and `runSwitch(options)` as a function (with
  `stopAfter` for tests). `runSwitch({ targets })` takes the hosting targets; only the command line reads
  `targets.json` (TS7AS07); the function's default is `[]`. With no targets, stages 7 to 9 are recorded
  `skipped`, and TS7AS07's refusal of missing `SWITCH_` values covers only the listed targets, so calls
  shaped like this step's tests keep working after TS7AS07. Without `--confirm` repeating exactly the
  names of the run (default: every pair) it prints the plan and changes nothing; `--dry-run` also runs
  the read-only preflight and changes nothing.
- Stages, ids in the state file: `preflight`, `fence`, `final-beat`, `detach`, `sequences`, `open`,
  then TS7AS07's `hosting`, `after`, `health` (not built here: the runner goes from `open` to
  `report`), then `report`. Per design 2.7:
  1. `preflight`: `erp_migrator` and `erp_replicator` reachable on the standby; `standby.state.role`
     is `standby`; the subscription exists. Planned: one `standby.beat()` on the primary (as
     `erp_replicator`, `requireSource`), wait with a deadline until the standby has that `seq`, then lag
     at most 5 s on every pair, else stop (nothing else beats during a switch). Disaster mode does not beat. Prints and
     records `dataUpTo` per pair.
  2. `fence` (as `erp_migrator` on the old primary): `revoke connect … from public`, `grant connect` to
     `erp_migrator`, `erp_replicator`, `erp_backup`, then `pg_terminate_backend` for every backend of
     `erp_client`, `erp_admin`, `erp_dispatch`, `erp_ops` (those that exist) on that database.
     Disaster: best effort, 10 s per pair, recorded `fenced` or `unreachable`. Planned: required.
  3. `final-beat` (planned only): one `standby.beat()` after the fence; wait (at most 120 s) until the
     standby has that `seq`.
  4. `detach` (on the standby as `erp_replicator`): `disable`, `set (slot_name = none)`, `drop
     subscription`; the slot on the lost primary is left for TS7AS09's cleanup.
  5. `sequences`: every sequence owned by a column set to the greater of its value and the column's
     maximum, plus `STANDBY_SEQUENCE_MARGIN`; an unowned one to its value plus 100,000. Read the maxima
     with a `BYPASSRLS` role (`erp_replicator`), never as `erp_migrator` (forced row security hides rows).
  6. `open`: `grant connect … to public`; `standby.state.role = 'primary'`; the safety checks of
     `assertSafeDbRole` for `erp_client` and `erp_admin` on that database.
  10. `report`: per pair the mode, `dataUpTo`, fence result, each stage's time, the total; in disaster
     mode the warning of design 2.7 "Lost data" (numbers issued after `dataUpTo` may be issued again).
     `--log` appends a `KSB2` (disaster) or `KSB3` (planned) row to `docs/KPI_LOG.md` with `logRow`.
- State file (`--state`, default `standby-switch.json` in the working folder): mode, names, each
  finished stage with its time and result, `dataUpTo`; never a URL or password. `--resume` continues
  after the last finished stage with the recorded mode and names; a state file of another mode or names
  is refused.
- Role safety, reused not copied: give the query of `role-safety.ts` the role to check as a parameter
  and export a function that checks a named role over a given connection (for example
  `unsafeRoleReason(sql, role, kind)`); `assertSafeDbRole` keeps its behaviour by passing
  `current_user`. Stage 6 calls it for both roles.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- Fast tests reach a refused address as `127.0.0.1:1`; an unresolvable host (`*.invalid`) only in
  `no-leak.slow.test.ts` if it can stall; inject `connect_timeout` of at most 2 s and short heartbeat
  limits. `no-leak.test.ts` stays under 20 s in all; report its duration from `.tmp/verify/vitest.json`.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: `assertSafeDbRole`'s check, `logRow`, `stepTag`, `checkOptions`, `standbyStatus`;
  DECISIONS lines `- TS7AS06: reuse existing <thing> instead of port (<why>)`. A duplicate is a MUST.
- Cluster tests are `*.slow.test.ts` (acceptance suite `standby`). Report each slow file's wall time and
  the seconds added to verify (about 800 s of 1,000 s; near it run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`). Never raise a limit or loosen a test.
- No credential value in the repository, the state file or any output. Stop every cluster.

## Tests

- `switch.test.ts` (fast, nothing reachable): without `--confirm`, or with other names, the plan is
  printed and no connection is opened (inject the connector); `--dry-run` runs only the read-only
  preflight (injected) and changes nothing; `--log` writes one `KSB2` or `KSB3` row to a temporary log;
  the state-file rules of `--resume`. Do not assert the exact list of stages: TS7AS07 inserts
  `hosting`, `after`, `health`.
- `switch.slow.test.ts`: (a) disaster: after `a.kill()` the fence reports `unreachable`, the standby
  opens, `erp_client` and `erp_admin` connect to it and pass the exported check, each owned sequence is
  above the copied maximum plus the margin; (b) planned: a writer records acknowledged ids; afterwards
  the old primary refuses `erp_client` and `erp_admin` (`42501` at connect), the final beat arrived, and
  no id acknowledged before the fence is missing on the new primary; (c) a run with `stopAfter: 'detach'`
  then `--resume` ends in the same state as an uninterrupted run (stages recorded once each).
- `no-leak.test.ts`: the switch's plan, refusals and state file with the marker password: no marker.

## For the reviewer (independent review: tenant isolation)

Read the fence, the order of the stages, the opening and the role checks end to end: no application
role can write to two primaries at once, the fence cannot be skipped in planned mode, the parameterised
`role-safety.ts` query is the same check as before, and nothing secret reaches the state file or output.
Orchestrator note: the spec gave this review to Fable; it runs on Opus at high, and the orchestrator
writes the line for TS7AS06 into `autobuild/FABLE_OWED.md`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test packages/db/test/role-safety` passes (the role-safety test unchanged).
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch.slow.test.ts` passes; nothing left under
  `.tmp/standby`.
- `pnpm standby:switch --planned` without `--confirm` and with `STANDBY_URLS` unset exits without
  changing anything, says why, and writes no state file.
- `docs/DECISIONS.md` has the reuse lines.

## Out of scope

Hosting targets, drivers, after-commands and health (TS7AS07); cleanup and switch back (TS7AS09).
