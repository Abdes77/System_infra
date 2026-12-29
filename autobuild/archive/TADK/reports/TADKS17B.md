STATUS: DONE

Done when:
- KAD1 with seed 17: `node autobuild/steps/tadk-checks.mjs once kad1 TADKS17B 17`: exit 0, `kad1: passed in 568 s`; `... kad1 TADKS17B 17`: `0 violations in 100000 histories, 568 s` (1,800 s allowed)
- then the planted faults: `... once planted 17`: exit 0, `planted: passed in 41 s`; `... planted 17`: `11 planted faults found`. Histories needed: forget_in_flight 550, forget_open_days 38, no_next_month 2, no_total 2, no_funds 11, ignore_since 57, free_lowering 38, linkedin_as_tiktok 187, utc_days 317, half_rate 20, forget_left_month 181
- one and four children: `node tools/kpi/ads-kernel.mjs --histories 2000 --seed 23 --gate`, once with `taskset -c 0` and once on four processors: the two raw files differ only in `seconds` (94 and 29), `processors` (1 and 4) and `guardMedianMs`. `--plant forget_in_flight --seed 23` gave 614 histories both times. After that only a comment in plant.ts changed
- speed: `... speed 5`: `one month 0.50 ms, two months 0.51 ms`; in the KPI run 0.50 and 0.47 ms
- `pnpm test tools/kpi/test/ads-kernel.test.ts`: 70 passed, the tests themselves in about 0.6 s; `... time 30`: 4,251 tests, 24.4, 24.9, 22.8 s, median 24.4
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tadk-checks.mjs` `types`, `exports all`, `proof-imports`, `run spend item guard watch` (640), `kept spend item guard watch` (457 kept), `reviewed TADKS17B`, `mended TADKS17B` (2 named): exit 0 each
- exchange rates (Q41.129, 2): tests in `packages/ads/test/kad1/pipeline.test.ts`, "the rates the guard is given": the exact margin, one and two months, and 12 generated histories in which no rate of a month to come is read. Without the margin `cases/planted-no-rate-margin.json` passes the total (34,125.6 of 32,300), with it all seven properties hold
- a run that is stopped: SIGTERM after 10 s with four workers playing: none left, autobuild/kpi.json unchanged

Verify: exit 0
Verify time: 1144 s
KAD1: 0; 100000 histories, seed 17: 0 violations (0 without the watchdog); 940913 months and 55577020 moments checked; a raise allowed in 87439 (87.4 %), refused in 94320 (94.3 %), held back in two months in 17769 (17.8 %); an account month of 95 % of its limit in 8679 (8.7 %); rarest crash point before_recording 21649 (21.6 %), platform linkedin 28790 (28.8 %), reason not_lowering 933 (0.9 %); 5736 months above the limit in force at their end (no_raise 830, limit_lowered 4858, account_joined 48, not_explained 0); with the watchdog 50158 (50.2 %), paused in 24335 (24.3 %), resumed in 36718 (36.7 %); without the watchdog 49842 (49.8 %); guardChanges 0.50 ms at the median, 0.47 ms at a month end; 568 s on 4 processors
Rule 14: nothing searched: the command is glue of this repository around `worker.ts`. Reused: `record`, `kpiVerdict` and `isMain` of tools/kpi/lib.mjs, `logRow` of k3.mjs, `addCounts` and `missedShares` of shares.ts, `mix` of the simulator, and the way limits.mjs starts and stops children
Settled details: the lines `- TADKS17B:` of docs/DECISIONS.md. The main ones:
- Fewer than 100,000 histories: raw counts, no reading and no row. They go to the same `.tmp/tadk/kad1-<seed>.json`, so a small run with seed 17 would replace the file the gate reads; take another seed
- Can it say 0 when something was not run? Every worker line is compared with what was asked (chunk, seed, histories, each count, exit code, violations told). Anything missing gives value null and exit 1, also without `--gate`. 16 such answers are tested
- KAD1 passes only with at most 30 minutes and 5 ms as well
- `--plant` takes at most 20,000 histories, and names the first history that shows the fault whatever the number of processors
- Third extra fault `no_rate_margin`, not part of `--plant all`

Mended: packages/ads/src/item.ts: `itemAfter` threw for a budget sent again to an item whose `since` lies in the last week of the year 9999, and `guardChanges` and `largestBudget` with it, against Q41.116. Test in `guard.test.ts`
Mended: packages/ads/src/budget.ts: `fundedUntil` threw when every managed account stood in the year 9999 already. Test in `budget.test.ts`
(Both close the line "Found in an earlier step" of the TADKS17 time review. No money rule changed.)
Violations found: none in the 100,000, so nothing had to be shrunk and mended
Deviations: three:
- Three kept cases of planted faults had to change, because with the margin the guard is stricter and the planted fault no longer led to a violation. `planted-free-lowering.json` and `planted-forget-left-month.json` are the same histories with the total in the accounts' own currency. `planted-no-funds.json` is a new history, found and made smaller with that fault. Each shows its fault again and holds without it. For the reviewer to check
- Q41.129, 2 in the spec also names rates "already fixed" for a later month; the brief says only the months an account stands in, and that was built. The stand-in never has a rate of a later month, so the two do not differ here
- The comparison of 1 and 4 children used seed 23, not 17, so that it left the gate's file alone
Skipped: none
