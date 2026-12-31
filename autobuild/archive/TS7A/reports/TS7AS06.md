STATUS: DONE

# TS7AS06: the switch-over's database stages, state file and resume

Built `tools/standby/switch.mjs` (`pnpm standby:switch`, `runSwitch(options)`). It has these stages: `preflight`, `fence`, `final-beat` (planned mode only), `detach`, `sequences`, `open`, `report`. Each finished stage is written to a state file. `--resume` continues after the last finished stage. The script is in `package.json`, and `standby-switch.json` is in `.gitignore`.

`packages/db/src/role-safety.ts` now gives its query the role as a parameter: `coalesce($1::name, current_user)`, with `r.rolname` in the three privilege functions. It exports `unsafeRoleReason(sql, role, kind)`. `assertSafeDbRole` passes null, so it still checks `current_user`. The `open` stage calls the check for `erp_client` and `erp_admin`.

## Done when

1. **`pnpm verify` exits 0.** I ran it in the background with its output in `.tmp/verify.log`:
   `Test Files  935 passed | 17 skipped (952)`, `Tests  33665 passed | 30 skipped (33695)`, `verify: ok in 955.8 s`, `EXIT 0`.
   - The run took 955.8 s, against the usual ~800 s and the 1,000 s limit. Following the track rule, I then ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` ("deleted 32, failed 0").
   - This step's fast files add almost nothing to verify (from `.tmp/verify/vitest.json`, summed case durations):
     - `switch.test.ts`: 0.04 s for 28 cases.
     - `no-leak.test.ts`: 0.10 s for all 57 cases, well under 20 s.
     - `role-safety`: 0.18 s.
   - So the jump to 955.8 s is not this step's tests; it is most likely load on the machine.
2. **`pnpm test tools/standby/test packages/db/test/role-safety` passes,** with the role-safety test unchanged: `Test Files  9 passed (9)`, `Tests  168 passed (168)`.
3. **`ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch.slow.test.ts` passes:** `Tests  3 passed (3)`, duration 12.84 s (`real 0m13.685s`).
   - Each case runs on its own migrated pair: (a) disaster 2.1 s, (b) planned 2.3 s, (c) stop after `detach`, then resume, 2.0 s.
   - Afterwards `ls -A .tmp/standby | wc -l` gives `0`.
   - Slow files are not collected by verify, so this file adds 0 s to it.
4. **`pnpm standby:switch --planned` with no `--confirm` and `STANDBY_URLS` unset:** `env -u STANDBY_URLS pnpm -s standby:switch --planned` prints `standby:switch refused: no standby is configured (STANDBY_URLS is empty)` and exits 1. `ls standby-switch.json` gives "No such file or directory".
   - The fast test "refuses without a standby (STANDBY_URLS unset) and writes nothing" checks the same thing with an injected connector: no connection is opened and no file is written.
5. **`docs/DECISIONS.md` has the reuse lines:** `- TS7AS06: reuse existing assertSafeDbRole check instead of port …`, which also covers `logRow`, `stepTag`, `checkOptions`, `standbyStatus` and the other helpers. Seven more TS7AS06 lines record the choices listed below.

**What the tests cover:**
- `switch.test.ts` (fast, nothing reachable):
  - The plan is printed with no connection opened when `--confirm` is missing or names other pairs.
  - `--dry-run` runs only the read-only preflight (`ctx.readOnly`) and writes no state file.
  - `--log` writes exactly one KSB3 or KSB2 row to a temporary `docs/KPI_LOG.md`.
  - The resume rules: another mode, other names, a missing file, a new run over an existing file, a damaged file, stages out of order, a finished switch, and a resume after a failed stage.
  - Sequence arithmetic, the report and the pause.
- `switch.slow.test.ts` covers cases (a), (b) and (c) of the brief.
  - In (b), the writer's acknowledged ids are all present on the new primary.
  - The old primary refuses `erp_client` and `erp_admin` with `42501`.
  - The final beat's `seq` reached the standby.
  - (c) ends in exactly the same state as (b).
- `no-leak.test.ts`: the plan, the refusals, the stops, a state file (with a disaster fence that reached nothing) and the report, all with the marker password. No marker and no `postgres://` appears.

## Deviations

- **Fence code:** `setup.mjs` is frozen, and its fence sits inside the private `fenceAndEmpty`, which also empties the tables. So `switch.mjs` exports `fenceDatabase(tx, label)` with the same statements, plus `erp_ops`. A later step can make `setup.mjs` call it. This is recorded in DECISIONS.
- **Stricter than the brief:**
  - The planned preflight runs `checkPairRoles`, so the fence cannot fail half-way for a missing `pg_signal_backend`.
  - Both modes refuse a standby whose first copy has not finished.
  - `open` is one transaction (grant, role `primary`, role checks), so an unsafe role rolls the opening back. It also refuses while a subscription exists.
  - In planned mode, `open` first re-checks on the old primary that no application role can connect.
- **Exit codes:** with no `--confirm`, or a `--confirm` that names other pairs, the command exits 1 rather than 0. `--dry-run` skips the preflight beat, because a beat is a write.
- **Hosting:** `runSwitch` refuses a non-empty `targets` list in this version. With no targets it goes straight from `open` to `report`; TS7AS07 adds `hosting`, `after` and `health` to `stagesFor`.
- **Index export:** I did not add `unsafeRoleReason` to `packages/db/src/index.ts`, which is outside this step's paths. `switch.mjs` imports it from `role-safety.ts` directly.

## Skipped

None. Everything runs locally on private clusters, and no account is needed.

## Reuse (rule 14 and 15)

No package search: this step is platform glue around PostgreSQL catalogs. Reused existing code instead of writing new: `assertSafeDbRole`'s query, `logRow`, `stepTag`, `checkOptions` (through `parseStandbyArgs`), `standbyStatus`, `selectPairs`, `requireSource`, `assertSameDatabase`, `subscriptionExists`, `subscriptionName`, `checkPairRoles`, `waitFor`, `standbyCleaner`, `cleanError`, `FENCE_ALLOWED` and `APPLICATION_ROLES`.

## UI deferred

None. This step builds no screen.
