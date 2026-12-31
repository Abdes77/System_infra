# TADKS17B · KAD1: the command and 100,000 histories

## Outcome

`node tools/kpi/ads-kernel.mjs --gate` plays 100,000 histories in at most 30 minutes and finds no month
over a limit and no moment with more spent than was received; `--plant all` shows that each planted
fault is found. This is the number the owner's money rests on.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 699 to 726 (Q41.130 to Q41.132), 748 to 757, 940 to 942
- packages/ads/test/kad1/worker.ts, checks.ts, plant.ts; autobuild/reports/TADKS17.md and its review
- tools/kpi/limits.mjs (the head comment, `parseArgs`, how children are started and stopped),
  tools/kpi/lib.mjs (`record`), `logRow` of tools/kpi/k3.mjs, tools/kpi/test/limits.test.ts

## Owns

- tools/kpi/ads-kernel.mjs, tools/kpi/test/ads-kernel.test.ts (new); autobuild/kpi.json and
  docs/KPI_LOG.md (written by the command); docs/DECISIONS.md (new lines at the end)
- packages/ads/test/kad1/** (stronger, never weaker) and packages/ads/src/** to mend

## Do not change

- every other tool, package.json scripts, any other package
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- Arguments, output and exit codes of Q41.131. Children: the worker, one per processor
  (`availableParallelism()`), chunks handed out as children finish, every child stopped at the end and
  on an error. The number of processors changes no result.
- **Raw counts.** The command also writes `.tmp/tadk/kad1-<seed>.json` with whole numbers, each the number
  of histories unless said: `seed`, `histories`, `seconds`, `processors`, `months`, `moments` (checked),
  `violations`, `overLimitAtEnd` (months), `heldTwoMonths` (a raise refused with `total_cap` because its month's total is
  not known), `raiseAllowed`, `raiseRefused`, `nearLimit` (an account month of
  95 % of its limit or more), `watchdogHistories`, `watchdogPaused`, `resumed` (after a safety pause),
  `crashes` (`before_claim`, `after_claim`, `after_sending`, `before_recording`, `after_recording`),
  `reasons` (every `GuardReason`), `platforms`, and `guardMedianMs` (a fraction). With `--plant`:
  `.tmp/tadk/planted-<seed>.json` with `seed` and `faults: { <name>: { histories, violations } }`. The gate
  works the shares out again from these files; `--gate` fails on the same rules, the watchdog in at least
  a quarter of the histories included, and also when the histories without the watchdog (`histories` less
  `watchdogHistories`) are fewer than 40 % (Q41.130); `detail` names their number.
- `record('KAD1', { value: <violations>, target, pass, detail })`; `pass` needs 0 violations and every
  share. `detail` contains the words `100000 histories` (digits without a separator), the seed, months
  and moments checked, the shares, the months above the limit in force at their end, the median time
  of `guardChanges` (Q41.132), the histories with the watchdog, paused and resumed, and the seconds taken. The row of docs/KPI_LOG.md has the step from
  `KL_STEP` (default `TADKS17B`): `| <day> | <step> | KAD1 | <reading> | <note> |`.
- `--plant` writes neither a reading nor a row.
- A smaller `--histories` writes no reading as KAD1 either, or one that does not pass: choose, and test it.
- The pure parts (arguments, division into chunks, adding up, verdict, row) are exported and tested in
  tools/kpi/test/ads-kernel.test.ts in under 2 s, without running the histories.
- **Exchange rates, first of all** (Q41.129, 2; docs/DECISIONS.md, "TADK plan (after TADKS17)"). `rates` in
  `test/kad1/state.ts` gives the guard the highest rate of all later months, which no server can know. It now gives, per
  currency, the highest rate of the months in which an account stands at that instant, plus 10 % (exact decimal arithmetic,
  rounded up, at most 12 digits), and reads no rate of a month in which no account stands yet. The generator draws the months' rates within
  45 per mille of the base in place of 30, so that a later rate can be up to 9.4 % higher: the margin is nearly used up. All shares and
  properties hold with it; `higher-rate-in-the-third-month.json` stays. A test shows that without the margin a case is violated
  (a kept history), and one that the stand-in never reads a rate of a month to come.
- **Counts**: add the workers' lines with `addCounts` and judge with `missedShares` of `packages/ads/test/kad1/shares.ts`. The
  extra faults (`MORE_FAULTS`) are not part of `--plant all`: `no_new_week` is found about once in 10,000 histories; each has its kept case.
- **Time**: the package's tests take 26 to 30 of the 30 s allowed, by the speed of the machine. A test you add there is cheap.
- A violation in the 100,000: shrink, keep as a case in `test/kad1/cases/`, mend, run again.

## Done when

- `node autobuild/steps/tadk-checks.mjs once kad1 TADKS17B 17` exits 0 (the command with seed 17, at most 30
  minutes) and `... kad1 TADKS17B 17` passes
- **then**, `... once planted 17` exits 0 and `... planted 17` passes. One after the other, in the background,
  never beside each other, `pnpm verify` or any test run: side by side KAD1 cannot keep its 30 minutes.
  A pass is stored under a hash of everything it ran, so the gate does not repeat it on the same tree;
  make every change to the package and to tools/kpi before you start them
- the same seed with 1 and with 4 children gives the same counts on 2,000 histories
- the median of `guardChanges` for the size of Q41.132 is at most 5 ms (`... speed 5` passes too, at a month end as well)
- `pnpm test tools/kpi/test/ads-kernel.test.ts` and `node autobuild/steps/tadk-checks.mjs time 30` pass; the
  report has the line `KAD1: ` with the whole reading
- typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- The reviewer's own histories (TADKS18).

**Fable owed**: independent review of the measurement and of every mended function: can the command say
"0" when something was not run?
