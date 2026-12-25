One unsteady test was repaired by its cause and three cases were added. No product code and no harness code changed, so the recorded reading of KTB4-tick (1,583.67 ms) still holds and was not taken again. The step changed no frozen contract file.

## Problems found

1. **An unsteady test of the step (medium, repaired).** `pace.test.ts`, "verdicts have their share in a tick that due units filled", failed in the first run of the gate and passed in the second.
   - Cause: a pass of verdicts reads every open test in `erp_test`, which all test files share. It moves its position on past tests of kinds its process does not know. When another file planted a test between this case's fourth and fifth, that test's id stood in the cursor instead of the fourth's. The product is right; the case took a shared table for its own.
   - Proof: with such a test planted there on purpose, the case failed every time with the message of the gate's log.
   - Repair: the six tests of the case get ids behind those of every other file. They lie just below the range `figures.test.ts` uses, because ids inside that range have no order between files and the two files would disturb each other. No assertion, limit or wait was changed.
   - Afterwards: the case passes with foreign tests planted after each of its six tests, and the gate's test command passed four times in a row (735 tests each).
   - The builder's report says `Flaky: none.`; this was one.
2. **Two gaps in the cases about isolation (low, filled)** in `walk.test.ts`: a set read that is wrong of everybody, and a position of an older pass written over a newer one. The code was right in both.

Isolation of the walk: no path was found that closes, purges or mends a tenant because of another tenant's answer.

- **Wrong or old set read:** it can only pass a tenant by until the next pass. Before each visit `tenant_runtime` is asked, and that answer decides.
- **An id from the index that is not the tenant's:** `closing` and `upkeep` take only the tenant's id from the index and read the tests from the tenant's own rows. `mend-index` compares with the tenant's own tests and deletes only the false index row.
- **My case for both:** the page says the opposite of the truth for both tenants, and an index row of one names a test of the other. The tenant with the feature keeps its two open tests and its old units through `closing`, `upkeep` and `mend-index`. Without the second question in `walk.ts` this case and the builder's own fail; the file was restored.
- **A cursor another worker wrote:** a stored position says that everybody up to it was visited in the pass it names. An older holder can only cause visits to be made again, or end a newer pass early, and then the next one is due at once. My case (two variants): a holder stands still in pass 1 while others end it and begin pass 2, then writes its position over theirs. Everybody is reached within two ticks.
- **A kill at each `await`:** the position is written only after the visits it covers. The builder's cases stop the walk in each of its statements on the platform's connection and in the question before a visit. A kill inside a visit leaves the same state, by reading: nothing was written for it.
- **Schemas:** no statement of the walk names a table of schema `tenant`, and no tenant's row goes anywhere but its own database.
- **Databases that did not answer** are kept by cursor and pass, in the process. That only passes tenants by until the next pass, as before.

## Also checked

- **Ticks and set:** all 60 ticks are in the number, and a set that is not full breaks the measurement (`mustReach`).
- **Vacuum:** it runs once, before the ticks, and stands in the detail and in `docs/DECISIONS.md`. The count found 0 heap fetches before it as well, so it did not flatter the reading.
- **Starving:** each step that waits gets its first unit of work in every tick that has budget. A daily walk reads its page before its share begins.
- **Verdicts:** the first pass took 8 ticks (rule: 10), with at most 330 s between two looks at a test.
- **`WeakMap` by `ctx`:** `runFleetTick` makes one new `ctx` for each tick and hands the same object to every step, for the cron route and for the worker.
- **The split:** `width_bucket(place - 1, sizes)` counts the sizes a unit is too late for, so `no > bucket` is the old `place <= size`. `sizesToKeep` answers rising sizes.
- **Rules:** nothing copied, no duplicate, no secret, no screen, no other file of TAB1.

## Noted, not changed

- The 1.4 s begin with the first question of a step. What runs before it (the lease, the cursor, the first read of due tests) is not in them, but it is in the measured tick.
- One answer that takes more than 5 s passes by all other tenants of that database for the rest of a daily pass. It was so before; with one shared tenant database it means a day without `upkeep` for the tenants not yet visited.

For the chain session: no exported name changed by the review. TAB3's software tests that read a cursor of the platform's verdicts need ids behind those of other files too.

## Commands run

- The gate's command for the experiments, fleet and database tests: 4 runs, 34 files and 735 tests passed each time.
- `tab2-checks.mjs named` with the 11 names: 23 tests passed, every name among them.
- `pnpm test:split` on `walk.test.ts`: 17 passed. The two isolation files of `packages/server`: 55 passed. `tools/kpi/test/experiments.test.ts`: 150 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `tab2-checks.mjs reading TAB2S11b KTB4-tick`, `verified TAB2S11b` and `tree`: exit 0. No `erp_experiments_kpi` was left.
- Not run: the full `pnpm verify` (`TAB2-common.md` leaves it to the next step's run), and KTB4-tick and KTB2-results, because no measured code changed.
