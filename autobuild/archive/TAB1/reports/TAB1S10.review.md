# TAB1S10: review

Two faults in the measurement repaired, each with a test. No fault found in the engine; no product code, limit or cap changed.

## Found

1. **Medium, repaired: a failed drop of the database hid a broken measurement.** `dropDatabase()` was called bare in the `finally` of `main` (`tools/kpi/experiments.mjs`). With the server gone it threw there, so the promised `value: null, pass: false` was never written and the last good reading stayed in `autobuild/kpi.json`. Now `droppedAtEnd` says the failure, the readings are written, and the exit is 1, also in a run with a fault. Test: "goes on to its readings when the database cannot be dropped". Tried with a `psql` that stops answering during the run: null reading, exit 1.
2. **Medium, repaired: a row nobody asked for passed KTB 2.** `judge` counted every stored unit without an answer as "stored by a call that was cut off", also in histories without a kill. An engine that stored a unit a second time under another name passed. Now the harness keeps the units of the calls that were cut off, and any other row without an answer is `doubled`. Test: "finds a row under a name nobody asked for". The two existing cases for `judge` got the new input `cut`; what they expect is unchanged.
3. **Low, repaired: a comment.** After SIGKILL of the harness the child that counts the splits (`even`) lives on until it is done (12 to 16 s seen). It uses no database; the comment in `experiments-child.ts` said none outlives the harness.
4. **Low, not changed: the acceptance record of `frozen:reviewed` is not a reading of this step.** The brief of TAB1S13 notes that the suite failed here and the older pass was put back; the builder's report does not say so. It fails now too, because `autobuild/reports/TAB1S11.review.md` does not exist yet. TAB1S13 records it anew.
5. **Low, not changed: `splitFails` and `randomParts` repeat private functions of `packages/experiments/test/split-check.ts`.** `packages/**` is protected in this step, so they cannot be exported. A later step that may edit that file should export them and drop the copy.
6. **Low, for information: `kpi:rollout` has little room.** Its limit of 50 s is 1.5 times the 32.3 s measured now, but only 1.37 times the 36.6 s of 21 December. The core list has 5 s left, so it was not raised.

## Planted faults of this review

Put into the measurement's database by hand while a full KTB 2 run was going, in both homes:

- **Lost rows** (0.5 % of the new rows deleted at the commit, after a good answer): found, exit 1, 53 lost, 5 doubled, 35 with two versions, 83 histories broken; tenant histories are among them.
- **A second row under another name** (0.5 %): found after repair 2, exit 1, 206 doubled, 180 histories broken.

Their rows in `docs/KPI_LOG.md` and `autobuild/kpi.json` were taken out again.

## Checked

- **What a wrong engine would need to pass:** every acknowledged unit is compared with its row by version and stage; answers are what is stored, and a tenant's come after the commit. KTB 1 reads the test back from the database before it asks again, and a third of its units would move if drawn anew. Every split has at least 5,000 units and at least 500 parts of 10,000 per version, with the right critical value for its number of versions.
- **Kills:** a kill counts only when the call had begun and not ended; one between two calls is repeated. The few microseconds between the last `ACK` and `DONE` count as inside, which does not matter for calls of 2 to 8 ms.
- **Repeated units:** both processes ask for most units, about 25,000 of them at the same moment, and 30 % of the visitors are asked for again later.
- **Known limit, written in migration 4304:** a person noted while the visitor's row is not committed yet is drawn anew. The harness never asks in that order, and `docs/DECISIONS.md` says so.
- **Clean-up:** no database after a normal run, a fault run and SIGINT; the next run dropped the one a SIGKILL left.
- **Limits:** the sums are 12,595 and 16,180 s; every changed limit is at least 1.5 times the time recorded with it. Lowering more suites than the brief names follows "Room in the acceptance time budget" of `autobuild/CHAIN.md`.
- No secret, no copied file, no frozen contract file changed.

## Ran

- `node tools/kpi/experiments.mjs --only KTB1,KTB2 --gate`: exit 0 in 160.8 s, seed 787314518; KTB1 0 changed and 1 of 1,000 splits failing, KTB2 0 broken with a kill inside a call in 299 histories.
- `--only KTB2 --fault overwrite`: exit 0, 21 of 200 histories broken; `--fault early-ack`: exit 0, 193 of 200.
- `pnpm test tools/kpi/test/experiments.test.ts tools/accept`: 2 files, 80 tests passed.
- `pnpm accept:run --only kpi:k1,check:selftest,kpi:k1:selftest --strict`: exit 0 (216.1 s, 40.7 s, 1,027.7 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full `pnpm verify` was not run, as `autobuild/steps/TAB1-common.md` says for reviewers.
