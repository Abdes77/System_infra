STATUS: DONE

# TS7CS04 · Every standby command over the registry: `--registry` and `--region`

## Done when

1. `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/registry-commands.test.ts:14 tools/standby/test/registry-commands.slow.test.ts:11 tools/standby/test/status.test.ts tools/standby/test/cleanup.test.ts tools/standby/test/watch.slow.test.ts tools/standby/test/setup.slow.test.ts`
   printed `ts7c tests: ok, 106 test(s) of 6 file(s) passed, none skipped`.
2. One full `pnpm verify` to its end (`TS7C-EXIT 0 after 1682 s`; 1,573 test files and 59,947 tests passed; 26 files and 48 tests skipped):

Verify: exit 0 in 1682 s

3. `docs/DECISIONS.md` has the lines `- TS7CS04: ...` for: the mapping of the states, the rows of environment pairs, the heartbeat and an unprotected database, `--retire`, a login proves a closed standby's credential, the watcher needing `DATABASE_SECRET_KEYS` with `--registry`.

Also run: `ts7c-checks.mjs ready early` and `static` (both ok), `node tools/checks/frozen.mjs` (`frozen ok: 53 frozen files match the manifest`), and, because `dropOldSlot`, the configuration and the connections changed: standby-seal, registry (both), no-leak (both), switch (both), switch-back, switch-lost-primary and roles tests (`ts7c tests: ok, 191 test(s) of 10 file(s) passed, none skipped`).

## What was built

- `tools/standby/registry.mjs`: `takeRegistryArgs(argv, usage, log)` (the two options, for every command, also those of TS7CS05a and TS7CS09b), `commandConfig(env, options)`, `loadRetirement`, `statusRow` (the mapping, pure), `recordStatuses` (watcher), `recordStreaming` (init). The configuration has `regions` now; the selection `logins: true` adds `pair.logins` (the standby's `client` and `admin`, each a URL or a reason).
- `packages/db/src/standby-registry.ts`: `recordStandbyStatus`, `retireStandby`.
- `roles.mjs`: `checkStandbyLogins(pair, clean)`. `cleanup.mjs`: the sides change places for a `switched` pair; `standbyRetire`. `switch.mjs`: `dropOldSlot` exported, with the option `givenUp`.
- Every command takes `load` (in place of `commandConfig`) for tests.
- Fixture for TS7CS09b: `addRegistryPair(pair, id)` and `onDatabase` in tools/standby/test/support.ts. The slow test takes about 12 s and also rebuilds the old side with `standby:init --registry --rebuild` after the switch made by hand.

Reused: `loadRegistryConfig` and its bounded reading of the platform's side, `loadStandbyConfig`, `cleaner`, `secretsOf`, `placeOf`, `cleanError`, `withDeadline`, `connectDb`, `saveStandby`, `listStandbyRows`, `openCredentials`, `cleanOldPrimary` with `cleanupDecision`, `dropOldSlot`, `assertSameDatabase`, `parseStandbyArgs`; in tests `startPair`, `migrate`, `addDatabase`, `setCredential`, `setDatabase`, `captureOutput`, `leaksOf`. Rule 14: no search, nothing generic in this step.

Deviations:
- New file `tools/standby/connect.mjs`: `connectDb`, `closeDb` and `withDeadline` moved there unchanged from `roles.mjs`, which still exports them. Without it `roles.mjs` and `registry.mjs` would import each other.
- `hosting.settings` may not be read by `erp_client` or `erp_admin`, so `checkStandbyLogins` learns the database's id from the refusal of `hosting.enter`, which names it. It also refuses a login as another role.
- A closed standby cannot say which database it is. Two closed databases on one server with the same role password look alike to `standby:check`; TS7CS09b's check of the opened side is what tells them apart.
- `commandConfig` takes `purpose`, `logins`, `emptyRegion` and the other options of `loadRegistryConfig` besides the three of the brief. `emptyRegion` is for the watcher only: its region may lose its last pair without the old list being kept.
- The error of an unreachable pair is `unreachable: <reason>`, not the bare word.
- The watcher adds no row. A pair of the environment that already streams gets its row by running `standby:init --registry` once, which changes nothing else.
- `--retire` also ends a sender that still reads the slot and drops the slots of a first copy that never finished; it does not check whether the standby itself was opened as a primary, because it need not answer.
- `standby:watch` accepts `--names` and ignores it, as in TS7A; its usage does not name it. Left as it is, also with `--registry`.
- `packages/db/test/registry/standby-seal.test.ts` gained three cases for the two new functions.
- `cleanOldPrimary` still names `STANDBY_SOURCE_URLS` when the two credentials of a registered pair reach different databases (the message is in `sync.mjs`, not owned here); `standby:init` and `--retire` name the registry credential.

Skipped: none (no live check in this step; no entry in `docs/HUMAN_TODO.md`).

Changed frozen files: none.
