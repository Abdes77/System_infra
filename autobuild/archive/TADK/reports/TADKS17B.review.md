# Review of TADKS17B

Verdict: the step holds. No violation, no money rule wrong. One gap in the measurement and two gaps in the tests, all closed. `packages/ads/src` is unchanged by this review.

Verify: exit 0
Verify time: 1247 s
KAD1: 0; 100000 histories, seed 17: 0 violations; 940913 months, 55577020 moments, 233114 guard calls asked again; 505 s on 4 processors; guardChanges 0.56 ms, 0.53 ms at a month end. Every count that the build's raw file and mine both hold is the same as in the build's reading; only seconds and milliseconds differ.

## Found and changed

1. **Medium: the command could say "0" of a property nobody looked at.** Property 6 (Q41.129: the same verdicts in another order) is compared in 1 of 20 guard calls. The workers count these (`asked`), but `problemsOf` of tools/kpi/ads-kernel.mjs did not look at the number and the reading did not show it. With `asked` at 0 KAD1 passed. Now more such calls than histories are needed, and `detail` names the number. The real run had 233,114, so the build's reading was true. Tests in tools/kpi/test/ads-kernel.test.ts; line in docs/DECISIONS.md.
2. **Low: no test saw a stand-in that reads the rate of the older of two months only.** I planted it in `rates` of packages/ads/test/kad1/state.ts and all 233 tests of `test/kad1` passed: in the one example the older month was also the dearer one. The test now plays both ways round.
3. **Low: no test saw the generator's rates go back from 45 to 30 per mille.** That would quietly take the strain off the 10 % margin; all tests passed with it. A test now asks that a later rate in the 600 drawn histories is more than 8.5 % and less than 10 % higher.

Because the command changed, both heavy proofs were run again. docs/KPI_LOG.md therefore has two rows `TADKS17B | KAD1`, the build's and mine; autobuild/kpi.json has mine.

## The question of the brief: can the command say "0" when something was not run?

- Missing, repeated, foreign or short chunks, wrong exit codes, untold violations and a killed worker all break the measurement (value null, exit 1). Read in `readJob`, `addUp`, `runJobs` and `startWorker`; `mix` is one-to-one for a fixed seed, so no two chunks share histories.
- A history that throws, or that has no moment, counts as a violation (`checkHistory`).
- The one hole was `asked` (point 1).
- Not a hole, for the reader: the command does not look at the workers' `events`. Among them is `unexpected_difference` (the stand-in and the platform disagree), which `pnpm test` asserts for 500 histories. It never occurred in 18,000 histories of my own seed.

## The lines `Mended:` and the changed cases, checked

- packages/ads/src/item.ts and budget.ts: 31,104 combinations near the year 9999 through `guardChanges` and `watchSpend`, and the states behind them through `largestBudget` and `fundedUntil`. The old code threw in three places (288, 72 and 54 times), the new code nowhere. With the old files put back the two new tests fail.
- The three replaced planted cases: the old files no longer show their fault with the margin (played with old and new code), so the change was needed. The new ones show the fault with old and new code and hold without it.
- Deviation on Q41.129, 2 (no rate "already fixed" for a later month): right, the brief says so and it is the harder test for the margin.

## Worked out by hand

1. 0.92592593 x 1.1 = 1.018518523; 149.25373134 x 1.1 = 164.179104474; 0.123456789012 x 1.1 = 0.1358024679132, rounded up to 0.135802467914: as `withMargin`.
2. The widest later rate: 1.045 / 0.955 = 1.0942, under 1.10.
3. `planted-no-rate-margin`: 28,920 x 1.18 = 34,125.6 of 32,300, a violation; with the margin 28,920 x 1.188 = 34,356.96 is refused beforehand.
4. Totals of the converted cases: 10,732 x 1.08 = 11,590.56, 7,389 x 1.08 = 7,980.12, 2,216 x 1.08 = 2,393.28: 11,590, 7,980 and 2,393 as in the files.
5. 31 December 9999 is a Friday; a week from Sunday the 26th would end on 1 January 10000, one day too far: cut to the 31st. A December of 31 days ends on the 31st and was never too long.
6. `fundedUntil`: noon UTC on 31 December 9998 is 1 January 9999 on Kiritimati; 35 days on is 5 February.
7. Without the watchdog: 100,000 - 50,158 = 49,842, 49.8 %.

Ran:
- `tadk-checks.mjs once kad1 TADKS17B 17`: exit 0, 505 s; `kad1 TADKS17B 17`: 0 violations in 100000 histories
- `once planted 17`: exit 0, 41 s; `planted 17`: 11 planted faults found, the same numbers of histories as the build
- `speed 5`: 0.50 and 0.49 ms; `time 30`: 4,253 tests, median 21.5 s; `proof-imports`, `types`, `exports all`, `run` (640), `kept` (457), `mended`, `reviewed`: exit 0 each
- `pnpm verify`: exit 0, typecheck, lint, check and 63,538 tests (48 skipped)
- 18,000 histories of seed 9001 straight through `worker.ts`: 0 violations
- the command with 650 histories of seed 24 on one and on four processors: raw files equal but for seconds, processors and milliseconds; no reading written. A fault not found in 300 histories: exit 1. A wrong argument: exit 2. SIGTERM with four workers playing: exit 1, no worker left, no raw file, kpi.json unchanged
- `guardChanges` with managed accounts, a conversion, late figures and changes in flight: 0.54 to 0.61 ms, so the plain input of the measurement hides no slow path
- planted faults of my own, all taken out again: only the older month's rate (unseen before, now one test fails); rates within 30 per mille (unseen before, now one fails); `asked` not judged (now one fails); the old item.ts and budget.ts (two fail)

Read:
- autobuild/steps/TADKS17B.md, TADK-common.md, tadk-checks.mjs (the parts used here); autobuild/SPEC.md Q41.116, Q41.126 to Q41.134
- tools/kpi/ads-kernel.mjs, lib.mjs, `logRow` of k3.mjs, tools/kpi/test/ads-kernel.test.ts
- packages/ads/test/kad1: worker.ts, checks.ts, shares.ts, plant.ts, speed.ts, state.ts, generated.ts, kad1.test.ts; the changed parts of history.ts, pipeline.test.ts and checks.test.ts; the four new or changed cases
- packages/ads/src: the changes in item.ts and budget.ts, `fundedUntil`, the days of calendar.ts, `mix`

No frozen contract file changed. Nothing was copied from elsewhere, so THIRD_PARTY.md needs no row.
