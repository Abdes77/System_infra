# Review of TADKS19

No changes needed. In the code, that is: the step changes documents only, and this review corrects a few of its lines.

Checks: exit 0 (on the corrected tree: `tadk-checks.mjs docs` and `verified` (63,639 tests, none failed), `check:licences`, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `node tools/verify.mjs --only check`). No second full verify, as the brief says for a correction of documents.

## Found and corrected

1. **Medium: a reader of "Change a platform's spending rule" would have kept a wrong edit limit or smallest budget.** "When the page allows less, leave it" followed a list that included `edits` and `minDailyUsdCents`. The rule holds for `spend` and `figureDelayMinutes` (as the comment in `capabilities.ts` says); a stricter page for the other two is taken over. `docs/HOWTO.md`, step 2.
2. **Medium (money, for TADS): the promise of `largestMovableDaily` lacked a condition.** It holds only when the end day is moved once a month, on one of the days 1 to `moveBy` (the comment in `budget.ts`). `docs/ARCHITECTURE.md` named only "early enough on a day". Added, with "an end day planned 35 days ahead is then moved in time" for `moveBy: 3`.
3. **Low:** ARCHITECTURE said TikTok and LinkedIn publish no limit for the rest of the month or week; Amazon does not either (`AFTER_NEW_BUDGET`).
4. **Low: the HOWTO's KAD1 lines.** Step 6 now says that the KPI command writes `autobuild/kpi.json` and a row that names TADKS17B unless `KL_STEP` is set. The row in "Commands" now says that under 100,000 histories there is no reading, and names all that `--gate` fails on.
5. **Low: `docs/BUILD_REPORT.md` was behind the gate.** The K6 row said "the gate measures it" and "main's reading": now 80.3 ms and 319.71 kB at the start, 53.7 ms and 319.7 kB at the gate. The row "run by the gate" is now four rows with the results (KAD1 seed 19: 0 violations, 456 s; 11 of 11 planted faults; `check:selftest` 203 fixtures; K6 pass).

## For the track session (the builder's report is not mine to edit)

- Ready message, point 2: add the condition of item 2 above (end days are moved once a month, on the first days of it). `autobuild/PLAN_REVIEW.md` had this sentence and the report left it out.
- The K6 row of `docs/KPI_LOG.md` that the gate of this step wrote names step S081. It is the command's own row and was not edited.

## Checked

- Numbers of the BUILD_REPORT section against their sources: the full verify (`.tmp/tadk/verify.json`: 63,591 passed, 48 skipped, 0 failed), the KAD1 reading of seed 18 (`docs/KPI_LOG.md`), the planted faults of TADKS17B, the watchdog's 2,000 stories (review of TADKS16B), independent proof, speed and time (TADKS18), the 28 step titles against `autobuild/plan.json`, the three outside failures against `autobuild/FINDINGS.md`.
- The list of `confirmed: false` values in BUILD_REPORT and TADK-1 against `capabilities.ts`: the same. The entry 41-TADK-1 it names exists.
- ARCHITECTURE against the code: dearest months (30.4, 31, 35, 36.25, 33.5, 35, 62), case E4, 87 % (1,714 of 1,973), imports, exports, `account_unknown`, the end day of a new ad group.
- "Read a failing KAD1 history" followed as written: the replay script on a case with its planted fault (violation shown) and on one without (none), the `worker.ts` command, the independent proof with `--only`.
- DECISIONS: the six spec decisions against `autobuild/SPEC.md`; the settled details of the reports have their lines.
- No frozen contract file changed in the step or the track. `THIRD_PARTY.md` unchanged since the start of the track; nothing was copied.
