# Review of TS6DS13c (briefs 13a, 13b, 13c)

No changes needed.

Independent review on 31 December 2026 (UTC), on a3418a64d0. Nothing outside this file was changed. No frozen contract file was changed by the step.
No fault was found that lets the command report a pass it did not earn. Finding 1 is something the readings do not say and should be known.

## Findings

1. **Medium, no fault of a verdict: in the window every tenant waits, and no reading says so.** While the window compares the rows, the API answers all requests
   late, also those of the tenant in the other database and `me.get`. Measured at 20,000 records with the normal load, every answer noted: median 12 to 15 ms
   outside, 300 to 630 ms for requests made during the comparison of 0.7 s.
   At 1,000,000 the same shows in the log of 13b, by reckoning and not measured: the load makes about 163 writes for the moving tenant in 27.2 s, but only 100 were
   refused and none failed. So about 60 were answered only after the switch, and requests were up to about 10 s late near its end. At 1,162 s the load was about 270
   answers behind its rate.
   The load gives up after 30 s, so all of these count as good, which is what KDB7 asks (0 failed). Probable cause, not proven: up to four tables are compared at once on both
   sides, without a throttle in the window, on the 4 CPUs that the API shares here. 13b's report does not mention it.
   For TS6DS15: print the slowest and the median answer of the other tenants inside the window beside KDB7, and let the closing report name it. A longer window on a
   slower machine could pass the 30 s; the gate would then be red, not green.
2. **Low: nothing asks for a least number of requests during the move or in the window.** KDB7 counts 5,000 from the start of the load, and `during` is shown, not judged
   (recorded in DECISIONS). At 20,000 records two refused writes and about 830 requests of the others fall into it. The full reading is not thin: 38,888 requests during the move,
   100 refused writes. `KDB_RATE` can lower the load and the reading does not name the rate. `during` goes by when a request was made, not answered.
3. **Low: a write answered 2xx without a version** would be in the ledger with `version: null`, and only its absence would be noticed, not a wrong value. The API always sends
   one: none of 7,954 stored writes in two runs lacked it.
4. **Low: `moves.json` keeps the earlier entry of a suite that a stopped run did not reach.** The exit code is not 0 and the entry has its old time, which the gate reads.
5. **Low: no test that a suite which needs longer than 5 s after SIGTERM gets its 60 s.** Read in the code; 13c tried a real cut-off.

## Can it report a pass it did not earn?

- **Rows left out.** All tables come from the engine's own list, which throws for a table without a policy. Left out is only what the target got since the switch, by key, on both sides; a row of
  a record also needs the ledger. The counts are printed per table. The hash covers every column that is copied. It is the engine's own function, so the reads by id are the independent part.
- **Tried for real**, a run at 20,000 whose rows I damaged after the switch: one version changed and one record deleted on the target, one configuration row deleted of a tenant that stays.
  KDB5 found exactly these (2 differing, 1 of the others), named the tables, `target missed`, exit 1.
- **The ledger.** Every create and update passes `witness`, also those before the load. A record that is not read back is an error; a failed read counts as lost, and for a refused write as there.
- **Refused writes.** Excused only: a write, of the moving tenant, `TENANT_MOVING`, under way in the window. The start and end come from the move's row. A write that was accepted in the window and
  lost would be found by its id.
- **The load dies or the API dies**: no reading. Tried: the API killed in the bulk copy gives exit 1, `the API ended (SIGKILL); no reading recorded`.
- **`accept:moves`.** Failed, cut off, stopped, missing script, missing path, no count and skipped tests each give no `pass` and exit 1; its tests assert the exit code and the entry.

## Does it leave anything behind?

- API killed in the bulk copy, and SIGTERM in the verification (which 13a had not tried): exit 1 and 143. The window was given up (`the tenant works on main`), the three databases were migrated again
  without a tenant, no process stayed, `autobuild/kpi.json` was untouched.
- After SIGKILL of the command itself nothing can put the databases back; the next `kpi:move` drops them. `accept:moves` refuses to overwrite the saved reading then and says what to do.
- `runCommand`: `accept:run` behaves as before. The default is still 5 s; new is only that the timer of the SIGKILL ends with the command, which got a SIGKILL to its group at its end already.

## The full reading

- **Real.** `KPI_LOG.md`, `kpi.json` and the run's own log agree. The numbers fit each other: 13,751 reads + 5,893 writes are exactly half of the 39,288 of two other tenants;
  3 x 5,893 writes + 30 made before the load - 100 refused are the 17,609 stored; 9,213,479 rows in 461.2 s are 19,978 a second.
- **Of this code.** Measured 14:34:38, after `13a built` (13:39:38). Since c2f01ddd71 `tools/kpi/move*`, `tools/perf/seed.ts`, `tools/db` and `packages/db/src/copy` are unchanged; in `packages/db/src` only
  comments changed. The API's change there (a log line for refused Stripe events, one retry less for automations in a move) is not in the measured path. No new full run is needed.
- "Repairs: none needed" is right: no change of the engine in the step. The estimate: 45 to 46 s against 27.2 s, a factor of 1.7, measured beside the run and said so.

## The other points of the briefs

- `tools/accept/suites.json` and `docs/acceptance/suites.json` were changed only by the merge of main. Limits: 3.5, 5.0 and 2.7 times the measured time.
- No file of the copy tests was changed by 13c, so no assertion and no table is lost. **Open, for the coordinator:** the times of the copy tests in a full verify, still marked so in 13c's table.
- `pnpm perf:seed --tenant` keeps its behaviour; it now says it when the K3 tenant is not there.

## Run by me

| Command | Exit |
| --- | --- |
| `pnpm kpi:move --gate --records 20000` | 0 (window 0.9 s) |
| the same with 300 requests a second, more than the API can answer | 0; 18,706 answers, 0 failed, 0 lost |
| the same with damaged rows; with a killed API; with SIGTERM in the verification | 1; 1; 143 |
| `pnpm test tools/kpi/test/move.test.ts tools/kpi/test/move-compare.test.ts tools/accept tools/perf/test` | 0, 164 tests |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, at the same time | 0, 0, 0 |
| `node tools/checks/kpi-log.mjs KDB5`, `KDB6`, `KDB7` | 0, 0, 0 |

Not run: the full size, 100,000 records, `pnpm accept:moves`, the copy tests, the tests of reviewed lists, a full verify. `autobuild/kpi.json` was saved before the runs and put back: the same SHA-256 (`13d1e563...`).
No process is left.

## The repair after GitHub's first run

Read on 31 December 2026 (UTC), uncommitted on a3418a64d0: seven files of `apps/admin`, `packages/blocks` and `packages/i18n`. **Verdict: right, no change needed.** Read only: I ran no test,
typecheck, lint or check on it; the coordinator runs them. I changed nothing, and the repair touches no code of this step, of the copy engine or of `kpi:move`, so the line at the top and the full reading stand.

- **`move_open` is true.** `requestRun` (`engine.ts`) refuses a preview and a start with it, `CONFLICT`, before it writes a run, so "Nothing was changed" holds. It covers a move that is not `done`, `aborted` or
  `failed`, and the two minutes after a switch. The swap ends a run with the same code before it replaces a row. The old copy stays seven days by default. The words are those of `explain.ts`, without its command line.
- **`moved_since` is true.** It ends a run only (the guards of the check, and the swap again), never a request, so it rightly has words under `restoreRun.why` alone. "Nothing was changed" is added there by
  `nothingChanged`, from what the run reports.
- **`TENANT_MOVING` in a CSV import counts as unknown: right.** `records.import` writes each row in a change of its own, and `rowErrors` throws this refusal on, so the rows before it are stored. Refused at the first row,
  nothing was written and the text ("it is not known whether rows were written") is only careful. It holds for the direct import only; the start of a job writes all or nothing and stays a clear answer.
- **No test is weakened.** The two lists of refusals got the code the server really gives, checked against `engine.ts` and `move-settle.ts`; `both.push('move_open')` adds a code that must have words, it exempts none.
  `moved_since` is found by the test itself from `explain.ts`. The import case has one code more; the rest of that diff is layout.

Low, no change asked for, and the command's own words have the first two as well:
1. A move that is only scheduled is open too, and the text says "is being moved".
2. After a move there and back the present database can hold rows of the earlier stay, so "holds nothing of it from before" is not exact. The advice stays right.
3. `--keep-days` of `db:move` can set another time than seven days.

## The full verify, run by GitHub

Verify: exit 0

Order 1031: every job green on the pushed head of the draft pull request 344, commit e71595a278, run 53007679513 of 31 December 2026 (17:22 to 18:18 UTC): static
(typecheck, lint, check), the eight test shards (3,844 test files passed, 175,052 tests, none failed), three browser jobs, second factor. It ran on that commit merged with main
833fdb67bb. Two runs before it were red, each repaired at its cause: run 52992295527 on one case (no staff text for two codes of this track, `baa2caeceb`), run
53006019008 on a type in `tools/perf/seed.ts`, which main began to check that hour (`e71595a278`, types only).
