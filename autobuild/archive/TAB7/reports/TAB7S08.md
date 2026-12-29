STATUS: DONE

The track is measured again as it stands, the documents say what is built, and one full `pnpm verify` passed on the final tree. No code, test, tool or configuration was changed.

Verify: exit 0 in 1723 s, 62621 tests passed, 0 failed

48 tests were skipped besides (26 skipped files). `.tmp/verify/vitest.json` is the result of this run; no `verify.mjs` ran after it.

KTB5: largest wrong share 14.49 % (the row "largest tenth pays 40 % less", sigma 1, limit 16 %: the limit of the method); target met in 166.3 s (under 300 s). Among equal versions the worst row is wrongly worse 3.32 %, limit 3.5 %.
KTB6: 0 of 100,000 histories broken (limit 0), target met in 20.4 s (under 60 s).

## Done when

1. `KTB_STEP=TAB7S08 node tools/kpi/experiment-rules.mjs --only KTB5 --gate`: exit 0, `KTB5: target met`. `--only KTB6 --gate`: exit 0, `KTB6: target met; 0 of 100,000 broken`. `--plant all --gate`: exit 0, `24 of 24 found`. `autobuild/kpi.json` has both; `docs/KPI_LOG.md` has one row each, step TAB7S08.
2. `docs/ARCHITECTURE.md`: the row in section 1, the line `experiment-rules -> ads-signals` and the point in section 2, the corrected sentence, and the section "Tests of everything: the arithmetic (track TAB7)" (77 lines) at the end. `git diff --numstat -- docs`: ARCHITECTURE 82 added, 1 removed (the one changed sentence); DECISIONS 34 added, 0 removed; KPI_LOG 2 added, 0 removed.
3. `docs/DECISIONS.md`: `grep -c '^- TAB7S08: \[S' docs/DECISIONS.md` gives 30 ([S1] to [S30]), plus four lines (KPI limits, no full verify in S01 to S06b, the 3.75 % exception, Review F and corrected cases).
4. `pnpm verify`: exit 0, the line above.

Copied files: none

Deploy: nothing. No variable, migration, job or start-up check; `git grep -n '@erp/experiment-rules' -- apps packages ':!packages/experiment-rules'` is empty.

For the chain session:
- TAB2: pass the required `watching` to `verdictOf`. While it is true, `challengers` is only the winner, `stages`, `uncut`, `guards[].stages` and `drawnCounts` hold only stages begun since the winner came into use, and `days` counts from then. Otherwise `challengers` leaves out dropped versions and `stages` is all of the test. Make a new verdict also after a drop, not only when totals changed. Give `forecast` its `hitShare`, `challengers`, and `share` and `unitsPerDay` of the two versions compared.
- TAB3: pass `dropped`, `off`, `offMs`, `applied` and `refusals` to `nextMove`, with a row for `a` for every code, also when `a` was never refused. Set `returnCode` only for a touch while `watching` or an undo by staff. Store waived codes with their currency (`price_floor:EUR`). Give every act of a kind at least one limit, because an act no limit names is refused, for the version in use too. Ship a new code together with its fact, because a missing fact refuses the version in use too. Settle what a `never` touch does while a test `waits` (its Q43.306 names only `running` and `watching`).
- The guard row without a limit (80/20, three guard goals all "more is better"): equal versions dropped in 3.70 % (share of 5 %) and 3.97 % (20 %) of 3,000 runs; design 5.6's 3.75 % needs that exception. KTB5 took 166.3 s, not over 300 s.
- For TSI3: compare harm of @erp/automations with leadOf of @erp/experiment-rules on 1,000 generated totals (same numbers, sign turned).
- `autobuild/FABLE_OWED.md`: no open line of this track; Review F ran on Fable.
- At closing run `git fetch --unshallow` before `node tools/checks/frozen.mjs --reviewed` (this clone is shallow; no frozen contract file changed in this track).

Deviations: none from the brief. Seen and not changed, because the brief names only one sentence: section 6i of `docs/ARCHITECTURE.md` (track TADN) still says of `@erp/ads-signals` "No app and no package uses it yet", which `packages/experiment-rules` now makes out of date for "package".

Rule 14: nothing was built, so nothing was searched or copied.

Skipped: none.
