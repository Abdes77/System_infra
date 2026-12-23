# TS7CS04 · Review

Two problems found and repaired; two points noted and left.

Verify: exit 0 in 1586 s

## Problems

1. **Medium, repaired: `standby:check --registry` passed wrong logins of a closed standby** (`tools/standby/roles.mjs`, `loginProblem`).
   A closed standby answers FATAL `42501` to `erp_client` and `erp_admin` alike, and for every closed database of its server alike. So the URL of `erp_admin` stored as `client` was "ok", and so was the URL of another closed database on that server. The first would have given the client app the admin role after a switch. The report says a login as another role is refused, which held on an open side only.
   Now the user written in the URL must be `erp_<role>` before anything connects, and on a `42501` the database name in the URL must be that of the standby's own migrator credential. The host is not compared (a pooler has another one). A sealed text that is no URL is an item instead of ending the whole command. An open side is proven by its own id, as before.
   Test: `registry-commands.slow.test.ts`, "check: a closed standby proves a right password and shows a wrong one" (two more URLs). The `TS7CS04` line about the logins in `docs/DECISIONS.md` said such databases look alike; corrected. The matching point under `Deviations:` in the builder's report no longer holds.
2. **Low, repaired: `standby:cleanup --retire` took an id for a pair name** (`tools/standby/registry.mjs`, `loadRetirement`).
   `standby:status` prints the id (`c_1: no standby`), the pair is `c-1`. With `--retire c_1` the row was found, but the refusal for a pair of the environment, which looks for `c-1`, was passed by; only the later guard on `standby.state` stood in the way, and not when that role is `none`. Now such a name is refused with the list of names. That list also offered `main`, a pair of the environment that can never be retired; it is left out.
   Test: `registry-commands.slow.test.ts`, "cleanup --retire gives up a standby that streams ..." (`--retire c_1`).

The test for `main` in the list was red before its repair; the other new cases were written with their repair and not run against the old code.

## Noted, not changed

- The watcher reads its list again once an hour, as the brief says. After a switch and `standby:init --rebuild` within that hour it still holds the pair the old way round: it reports it as broken, writes `disabled` / `broken` to the row that says `streaming`, and withholds the heartbeat until the next reading or a restart. By reading the code it changes no data there: the sync refuses a side that is not this pair's standby, and the old side lost the right to beat. TS7CS14 should tell the operator to restart the watcher after a rebuild.
- `cleanOldPrimary` names `STANDBY_SOURCE_URLS` also for a registered pair (`sync.mjs`, not owned by this step); the builder reported it.

## Checked, nothing to change

- Without the two options each command loads `loadStandbyConfig` alone; `dropOldSlot` behaves as before without `givenUp`.
- The mapping of the states, the single statement of the watcher, and that it leaves `preparing`, `switched` and `retired` alone in the statement itself.
- The watcher: a failed write, a failed reading of the list, an empty list, connections of changed pairs, the heartbeat and `unprotected`.
- `--old-primary`: the sides change places for a registered `switched` pair only, and `cleanupDecision` still refuses the wrong way round.
- `--retire`: the row is locked for the run, `switched` is refused twice, the credentials go only after the primary is clean, a second run changes nothing, `provider_ref` stays.
- Printing: every command uses the cleaner of the loaded configuration; the logins' URLs are in it.
- The tests assert behaviour on real clusters; none was weakened. No stub, no copied file, no second implementation.

## Commands run

- The step's six test files with roles, registry (both) and no-leak (both): `ts7c tests: ok, 241 test(s) of 11 file(s) passed, none skipped`.
- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- One full `pnpm verify` after the last change: 1,573 test files and 59,947 tests passed, 26 files and 48 tests skipped.

Changed frozen files: none.
