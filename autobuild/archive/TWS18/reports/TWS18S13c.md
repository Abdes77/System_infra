STATUS: DONE

KWS9 (e): met; code asked for 1.019 (95 % interval 1.004 to 1.037), code entered 1.034 (1.017 to 1.054), at most 1.05 each; one counted run, 24 December 2026 23:58 UTC to 25 December 01:15 UTC, build machine with 4 cores

Verify: exit 0 in 1612 s

**How far this goes.** The rule (ratio at most 1.05, interval at most 0.03 to either side) was fixed by TWS18S13a and not touched. By it the run is met. The interval of "code entered" ends at 1.054, so a true value a little over 1.05 is not shut out. Both intervals lie wholly over 1: the door does cost the sign-in 2 to 3 hundredths. It is a reading of this machine, not of the hosted database.

## Done when

| Item | Result |
| --- | --- |
| `node tools/kpi/sites.mjs --only KWS9 --gate --parts abcd` | exit 0, `a trial, nothing recorded: passed`, 130 s. It ran before the SQL function got its final argument type; the counted run repeated (a) to (d) on the final code, all met |
| `tws18-checks tests tools/kpi/test/kws9.test.ts kws9.test.ts` | `tws18-checks tests: ok`, exit 0 (79 cases) |
| Line `KWS9 (e):`; autobuild/kpi.json agrees | above; `pass: true`, `value.load.verdict: "met"`, `askRatio` 1.0194, `enterRatio` 1.0340; `tws18-checks load: ok`, `tws18-checks kpi: ok`; one row in docs/KPI_LOG.md |
| `verify.mjs --only typecheck`, `lint`, `check` | each `verify: ok` |
| Door tests, `sites-door.test.ts`, `door-marks.test.ts` | `Test Files 12 passed (12)`, `Tests 212 passed (212)`; `tws18-checks kept: ok`, `scope: ok` |
| Full verify | `Verify: exit 0 in 1612 s`, 63,952 passed, 0 failed; nothing outside autobuild/ and docs/ changed since |
| docs/DECISIONS.md, points 1 to 4 | seven lines `- TWS18S13c:` and one contract record. All but the last line (the result) were written before the counted run |

## Point 1: the door's cost

A sending with a solved sum made four statements, each a transaction of its own. At 203 a second, five rounds of 15 s:

| Way | Database processor time a sending | Middle duration |
| --- | --- | --- |
| Four statements (before) | 0.87 ms | 1.5 ms |
| Four statements that touch nothing | 0.47 ms | 0.95 ms |
| Three counters in one call, then the use (now) | 0.62 ms | 1.2 ms |

- The question and its threshold (at least 1.03 with an interval wholly over 1, at three times the statements) were written down first.
- The trial, four statements against one call: code asked for 1.095 (1.063 to 1.129), code entered 1.103 (1.072 to 1.131). So the door was changed. The trial used a sketch of the function with the same counting.
- Platform migration 4579 adds `door_count_all`, granted to `erp_client` only. It counts the two lane counters and the site's counter in their old order and stops after the first that is over. The use of the ticket stays the last statement, by itself. The trust counters stay one by one, because a flood with solved sums does not reach them.
- No before-and-after run at real load was made: the 1.060 of TWS18S13a and the 1.034 here are two runs on two occasions, with overlapping intervals. That the change helps rests on the trial and the processor time.

## Point 2: the method

- The verdict compares with turns in which the door's process does its own work and asks no table, because on the host that process runs on another machine. The reason is in docs/DECISIONS.md.
- The other reading, over turns in which nothing at all is sent, comes from the same run: code asked for 1.032 (1.006 to 1.049), code entered 1.038 (1.013 to 1.062). It gates nothing and is kept in `value.load.idle`. Here both readings are under 1.05.

## Point 3: more turns

50 minutes of turns (was 32) and 7.5 minutes of idle turns. The intervals reached at most 0.020 to either side. The run took 4,615 s of its limit of 4,800 s, so only three minutes are to spare on this machine.

## All runs of (e) in this step

| UTC | Run | Code asked for | Code entered |
| --- | --- | --- | --- |
| 24 Dec, 21:51 | the trial, first start | broke before any sign-in: the trial's own loader was read in the wrong module format | |
| 21:53 to 22:24 | the trial of point 1, `--load-minutes 4` | 1.095 (1.063 to 1.129) | 1.103 (1.072 to 1.131) |
| 22:32 to 22:43 | the new door, `--load-minutes 1`, does it run; exit 0 | 1.010 (0.967 to 1.044) | 1.038 (0.999 to 1.073) |
| 23:58 to 01:15 | **counted run** | **1.019 (1.004 to 1.037)** | **1.034 (1.017 to 1.054)** |

The trial of point 1 ended with "missed: not every sending left its mark", as it must: both of its states wrote to the table. In the counted run the halves read 1.028 / 1.039 and 1.013 / 1.033.

## For the reviewer

- **State after a failure between the counters.** When the site's counter cannot be counted, the lane's are now not counted either; before, they stayed. A failure at the first counter always left that same state, the sending is refused either way, and `mayAsk` still counts it in memory. Tested in `table.test.ts` and `door-marks.test.ts`.
- **A small difference under concurrency.** Whether the site is known to be over is now looked up before the lane is counted, not after. A sending under way at that moment may add one more count to a site counter that is already over; its answer is the same.
- **Same decisions.** `table.test.ts` plays 25 sendings under four rules through both ways and compares answers and stored counts. No existing expectation was changed. The list of the door's functions in `door-marks.test.ts` got the new name.
- **Frozen contract changed:** `docs/contracts/tenancy.md`, section 3, one new row `door_count_all`; the record line names `autobuild/reports/TWS18S13c.review.md`. The review must list that path.
- docs/THREAT_MODEL.md has a new CF-8 row for the function.

## Deviations

- `autobuild/PLAN_REVIEW.md` in the patch of TWS18S13a was left out: rule 11 forbids a step to change the plan. Everything else of the patch was applied.
- *Not measured* no longer throws: it is recorded with `pass: false`, as point 4 asks. The test of TWS18S13a for the old behaviour was changed to match.
- Files beside those under "Owns", each needed by the new function: `packages/db/src/contract.ts`, `packages/db/src/schema/platform.ts` (a comment), `packages/db/test/client-role.extras.json`, `packages/db/test/door-marks.test.ts`, two isolation files, `docs/contracts/tenancy.md`, `docs/THREAT_MODEL.md`, `tools/contract-frozen.json`.
- The first full verify failed (1,446 s): the function first took three lists, and `definer-temp-types.test.ts` knows no lists of numbers. It takes one jsonb list now. The second failed at `frozen`, because the manifest was not rebuilt after that change. The third is the one above.
- 4579 had been applied to the local `erp_dev` and `erp_test` in its first form; there the function and its row in `meta.schema_migrations` were removed and the final file applied.

No line in docs/BUILD_REPORT.md or docs/HUMAN_TODO.md: the brief asks for them only when the verdict is not met. For TWS18S15: docs/BUILD_REPORT.md still says the track adds no grant and names only the older KWS9 readings, and its Deploy part has to name 4579.

The raw sign-in times of the counted run are in `.tmp/kws9-signins.json`, which git ignores and the next run of (e) overwrites.

Rule 14: no search; the function and the measurement are specific to this platform. Rule 16: no screen.

Skipped: none.
