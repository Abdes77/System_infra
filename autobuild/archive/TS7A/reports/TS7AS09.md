STATUS: DONE

# TS7AS09: cleanup of a returned old primary, the planned switch's own cleanup, switch back end to end

## Done when

- `pnpm verify` exits 0.
  Ran in the background, output in `.tmp/verify.log`: `verify: pnpm test ok in 853.4 s`, `verify: ok in 853.6 s`, `EXIT 0`
  (33761 passed, 30 skipped). The first run failed once on an unrelated, timing-dependent test
  (`packages/server/test/connectors/call.test.ts`, "takes an exclusive lock …", `40P01` deadlock). That file
  passed alone (22/22). After `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (deleted 30), the full verify
  rerun passed.
- `pnpm test tools/standby/test` passes: `Test Files 10 passed (10)`, `Tests 224 passed (224)`.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/switch-back.slow.test.ts tools/standby/test/switch.slow.test.ts tools/standby/test/setup.slow.test.ts`
  passes: `Test Files 3 passed (3)`, `Tests 13 passed (13)`, wall time 19 s. `ls .tmp/standby | wc -l` gives `0`.
  I also ran `sync.slow.test.ts` and `watch.slow.test.ts`: 9 passed in 22 s.
- `pnpm standby:cleanup` exists in `package.json`: `"standby:cleanup": "tsx tools/standby/cleanup.mjs"`.
- `docs/DECISIONS.md` has the role decision and the reuse lines: nine `TS7AS09:` lines at its end, including the
  role `standby` decision and `reuse existing fence of stage fence`, `reuse existing standby:init --rebuild`, and
  `reuse existing assertSameDatabase, …` lines.

Durations:
- `switch-back.slow.test.ts` takes about 11 s alone (8.7 s for its one case).
- The three slow files of "Done when" take 19 s together.
- Slow files are not part of `pnpm verify`, so they add 0 s to it.
- `no-leak.test.ts`: 69 tests, 0.18 s in total (sum of the test durations in `.tmp/verify/vitest.json`), well under 20 s.
- `cleanup.test.ts`: 28 tests, 0.01 s.

## What was built

- `tools/standby/switch.mjs`:
  - `cleanOldPrimary`: does the work, as follows.
    1. `assertSameDatabase` checks that the migrator URL and the replicator URL reach one database.
    2. The guard `cleanupDecision` runs.
    3. One transaction, which first re-reads the role, applies `fenceDatabase` (the fence of stage 2), drops
       the `erp_standby` publication and sets `standby.state.role = 'standby'`.
    4. `endApplicationBackends` ends the application roles' connections.
    5. The slot `erp_standby_<name>` of this database is dropped, after waiting with a deadline for a sender to
       release it.
  - `cleanupDecision` is a pure function: the pair's standby must have been opened as this pair's primary, and
    the database being cleaned must have become the primary before the standby did, or already be this pair's
    `standby`.
  - `describeCleanup` writes the one-line description of a cleanup.
  - Stage `open` in planned mode cleans the old primary right after the standby's transaction commits. The
    outcome is recorded as `oldPrimary` in that stage's result. No new stage was added; the stage list is unchanged.
  - The report and the plan now name the cleanup. For a disaster switch, or a failed cleanup, the report names
    `pnpm standby:cleanup --old-primary <name>`.
  - `DEFAULT_WAITS.slotMs` (30 s) is new.
- `tools/standby/cleanup.mjs`: `parseCleanupArgs`, `standbyCleanup`, `runCleanup` and the command
  `pnpm standby:cleanup --old-primary <name>`. Running it again changes nothing and says "nothing changed".
- Tests:
  - `tools/standby/test/cleanup.test.ts` (fast): argument checks; a name that is not a pair, no standby, or no
    source each refused with no connection opened (a spy connector proves it); every guard decision; a refused
    address; the report lines.
  - `tools/standby/test/switch-back.slow.test.ts`: every case of the brief. It also checks that:
    - a cleanup run with the variables already swapped is refused and the live primary stays open;
    - `standby:init` without `--rebuild` refuses the cleaned database (the guard is not weakened).
  - `tools/standby/test/no-leak.test.ts`: adds `standby:cleanup` cases with the marker password.

## Deviations

- **More inputs to `standbyCleanup`.** It takes `{ name, url, replicatorUrl, standbyUrl, log }`, not only
  `{ name, url, log }`.
  - `replicatorUrl`: `pg_drop_replication_slot` needs REPLICATION, and erp_migrator does not have it. The slot is
    therefore dropped as erp_replicator, through `STANDBY_SOURCE_URLS[name]`. This is the same address the
    planned switch's beat already uses, and it is proven to reach the same database by `assertSameDatabase`.
  - `standbyUrl`: the guard reads the pair's standby. This keeps the cleanup from fencing a live primary, either
    when no switch happened or when the variables were already swapped.
  - A pair with no source entry is refused before any connection.
- **Where the code lives.** The work is in `switch.mjs`, beside the fence it reuses. `cleanup.mjs` is the command
  and the `standbyCleanup` wrapper. Putting the work in `cleanup.mjs` would make the two modules import each other.
- **A failed cleanup in a planned switch.** It is recorded as `failed` and named in the report; the switch does
  not stop. The old primary is already fenced (checked just before), and stopping would keep the platform paused
  before the hosting stage.
- **Role after cleanup.** The role is set to `standby`, not `none`, as the brief's decision says. The guard in
  `setup.mjs` is unchanged, and `setup.mjs` was not edited.
- **No echo of a wrong name.** The refusal does not repeat a name that is not a pair, because a URL pasted there
  by mistake must not be printed.

## Skipped

None. Everything ran against local private clusters; no account or live check is involved. Nothing was added to
`docs/HUMAN_TODO.md`.

## Rule 14 / 15

Nothing generic was implemented (platform-specific standby tooling), so no package search was made. Nothing was
ported, and no copy was made.

## UI deferred

None: this step is command-line and library only.
