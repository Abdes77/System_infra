STATUS: DONE

# TLFCS05: migration 3900, which catalogue is in use

Verify: exit 0
1544 s (`pnpm verify`, `.tmp/tlfc/verify-TLFCS05.log`, ends `VERIFY-END exit 0 in 1544 s`). First and only full run. `Test Files 1585 passed | 26 skipped (1611)`, `Tests 62497 passed | 48 skipped (62545)`, none failed. The skipped ones are not of this step (live checks and the like). Typecheck came from the turbo cache of my own uncached run a few minutes earlier (56.2 s, exit 0), on the same files.

## Built

- `packages/db/migrations/platform/3900_finder_catalogues.sql`: the table, the unique index for one `active`, four definer functions, the grants.
- `packages/db/test/finder-catalogue.ts` (`holdFinderCatalogue`), `packages/db/test/platform/finder-catalogues.test.ts` (36 cases).
- Lines in `contract.ts`, `platform-api.ts`, `schema/platform.ts`, `client-role.extras.json`, the isolation inputs, `client-functions.test.ts`, `docs/THREAT_MODEL.md`; five lines in `docs/DECISIONS.md`.

It started from another agent's draft, which had never run against a database. I read the draft against the brief and ran everything myself. Nothing in the draft's code had to be changed: the migration was applied once, as it stood, and passed. Mine are the lines in `docs/DECISIONS.md` (taken from the draft's note, one put together from two points) and this report.

## Done when

`pnpm db:migrate --target test`: `applied platform/3900_finder_catalogues.sql to erp_test`. `pnpm test packages/db/test/platform/finder-catalogues.test.ts`: `Tests 36 passed (36)`. `pnpm test packages/db packages/server/test/isolation`: exit 0, `Test Files 155 passed (155)`, `Tests 5520 passed (5520)`.

- Every allowed and refused change of state has a case with its code: the `finder_catalogue_put` and `finder_catalogue_activate` groups. A refused call is also shown to leave the table untouched, in nearly every case by comparing the rows' physical positions and values.
- 20 activations of two releases at once: one wins, 19 answer `CATALOGUE_CHANGED`, exactly one is `active`. Two cases, 20 connections each: one release in use, and none in use.
- As `erp_client`: `active` answers; the other three and the table give 42501. As `erp_admin`: `put` and `clean` answer `NOT_ALLOWED`; insert, update, delete and truncate on the table give 42501.
- `clean`: active, the newest `old`, older `old`, `ready` and `importing` on both sides of the active one, `.9` against `.10`, none active, one marked before, an unknown one; a cleaned one cannot be activated, also when the switch waits for the marking to commit.
- Owner, `search_path`, executors and shadowing by a temporary table: the groups "who may do what" and "platform.finder_catalogues itself" (see deviation 4). `packages/db/test/security` passes, within the `packages/db` run.
- The isolation inputs and the surface list name `finder_catalogue_active`. All of `packages/server/test/isolation` passes, with `client-functions`, `platform-api`, `client-role` and `definer-temp-types`.
- `pnpm check:migrations`: `migrations ok: 147 migration files`. Biome on the 11 files: no fixes. `node tools/verify.mjs --only` for `typecheck`, `lint` and `check`: exit 0 each (56.5 s, 4.8 s, 104.8 s).
- Time, alone on the machine but for another agent's run: the slowest case takes 156 ms, so every hold of the lock is far below 1 s. The file took 1124 ms inside the full verify.

## Deviations:

1. `client-functions.test.ts`: one existing line changed, not only lines added. It pins the exact list of functions `erp_client` may not run, and the three writers now belong to it.
2. Three files outside "Owns": `packages/server/test/isolation-inputs/definer-functions.ts`, `isolation-inputs/types.ts` and `packages/server/test/isolation/definer-temp-types.test.ts`. That suite wants inputs for every definer function a role may run, and had no `bigint` argument, which `p_places` is. Entries were added; nothing was loosened.
3. `clean` keeps as the way back the newest `old` release that still has its files; the brief says the newest `old` one. The two differ only when the newest was cleaned; the brief's words would then give up the last release one can go back to.
4. Shadowing is tested in the owner's session, not with `withTempObjects` as `fx_rates` does: that helper may wait 30 s and needs a longer limit, which the track forbids. The functions' `search_path` is the same for every caller; for `erp_client`, case CF-1 of `client-functions.test.ts` plants temporary tables of every name.
5. `put` and `clean` refuse with `NOT_ALLOWED` before they take the lock, where the brief has each writer take it first. Nobody refused holds the lock or waits for it.
6. The table has one check more: a row cannot be `active` and cleaned.
7. The test helper also exports `savedRows` and `writeSavedRows`, so that putting back is tested in a rolled-back transaction. TLFCS06 adds its table to `TABLES`.

Reuse (rule 14): platform-specific work, so no package search. Reused: `withConn`, `pollUntil`, the pattern of migrations 0060 and 3600, the checks of `definer-rules.ts`.

## For the next steps

- TLFCS12: `put` with `ready` needs a number of places and answers `INVALID_CATALOGUE` for a release that is not `importing` (or `ready` with the same values).
- TLFCS06: `activate` answers `CATALOGUE_NOT_FOUND` before `CATALOGUE_CHANGED`.

## Not run by me

`pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` as commands of their own; the brief leaves k2 to the reviewer. This change touches permissions and needs the independent review.

Skipped: none. No live check belongs to this step and `docs/HUMAN_TODO.md` is unchanged.
