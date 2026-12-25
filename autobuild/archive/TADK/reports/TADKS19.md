STATUS: DONE

Done when:
- `node autobuild/steps/tadk-checks.mjs verified` and `... docs`: "tadk verified: 63639 tests, none failed" and "tadk docs: documents ok", both run again after the last edit
- `pnpm check:licences`: "licences ok: 812 packages"; `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 53 frozen files match the manifest and are reviewed"; `node tools/checks/e2e-gate.mjs --reviewed`: "e2e-gate ok: 0 recorded exceptions are reviewed"
- the lines `Copied files: `, `Requirements: ` and `Deploy: nothing: ...`: below
- typecheck, lint and check: phases of the full `pnpm verify`, which ended with exit 0
- outside failures: no red test in this step's run; TADK-F1, TADK-F2 and TADK-F3 stand in autobuild/FINDINGS.md and in "Not verified" of the BUILD_REPORT section
- not run by this step (the gate does): both KAD1 commands with seed 19, the slow calendar test, `pnpm kpi:k6 --gate`, `pnpm accept:run --only check:selftest --strict`

Verify: exit 0
Verify time: 997 s
Rule 14: nothing generic is implemented (documents only), so nothing was searched for; no file was copied and no dependency added.
Settled details: (1) "the two constants" of Q41.134 are read as the two kinds of constants of `spend.ts` that hold what `CAPABILITIES` cannot; the HOWTO also names the simulator's rules and the proof's pages. (2) The package also got a row in the table of ARCHITECTURE section 1. (3) The replay script of "Read a failing KAD1 history" was run on two kept cases, one with its planted fault (property 1: "spent 5452 of 5429"), and without it (no violation); the `worker.ts` command was run with `--size 3`.
Copied files: none (THIRD_PARTY.md is unchanged since the start of the track)
Requirements: Q41.101 to Q41.134. Met: Q41.101, Q41.102, Q41.103 (where a vendor's page allows more than a number of the table can say, the rule of `spend.ts` holds it), Q41.104 to Q41.107, Q41.108 (with the extra reason `plan_end_day` and the problems `ends_before_start` and `no_campaign`, docs/DECISIONS.md), Q41.109 to Q41.113 (stricter than first written, as the spec now says), Q41.114 to Q41.123 (stricter rules of TADKS13A to TADKS18), Q41.125 to Q41.131 (Q41.129, 2 with the margin of 10 % on rates), Q41.133, Q41.134. Met with a limit: Q41.124 (`largestBudget` with `endDay` can be lower than the largest, never higher); Q41.132 (`guardChanges` about 0.5 ms; the package's tests read a median of 22.2 s in TADKS18, but 19 to 33 s on the same tree on 24 December, so the 30 s depend on the machine). Missing: nothing
Deploy: nothing: no app imports the package, no variable, no start-up check, no migration
Deviations:
- K6 has no reading of mine in the BUILD_REPORT table: the brief says not to run KPI commands. The row says that the gate measures it.
- The other readings in the BUILD_REPORT table (KAD1, planted faults, watchdog, independent proof, speed, time, slow test) are those of the reports of TADKS16B, TADKS17B and TADKS18, each named; `git log -1 -- packages/ads/src` is the review commit of TADKS18. `pnpm test packages/ads/` was run again here: 29 files, 4306 tests passed.
- After the full verify only its result and time were filled into docs/BUILD_REPORT.md.
Skipped: none (no account or key is involved; the yearly reading of the vendors' pages is docs/HUMAN_TODO.md, TADK-1)
Ready message: the points of autobuild/PLAN_REVIEW.md, "For the ready message", all of which still hold; "(corrected)" marks where the code came out otherwise; 23 to 25 are new.
1. Exports beside design 14.5: `itemAfter`, `largestBudget` (with an optional `endDay`), `largestMovableDaily`, `planVersionProblems`. `LiveObject.platform` is `AdsPlatform`.
2. TADS, TADA: budgets at Google are planned with `largestMovableDaily`, not `largestDaily`; with `largestDaily` the guard refuses every later move of the end day in a month of 30 or 31 days. With `moveBy: 3` it is 87 % of it (limit 60,000) and holds whatever was spent. (corrected) That holds for a campaign alone in its account, budget unchanged in that month, moved early enough on a day. Account limit only, not the total or the funds.
3. TADS: a running campaign whose move is refused: `largestBudget` with that `endDay`, then the cut, and the move on the same local day once the cut is confirmed.
4. TADS: `since` is written by `itemAfter` alone, kept with `endDayMoved` (a column), never set to null before its week and month are over.
5. `planChanges` pauses the campaigns of a dropped account itself. `account_unknown` comes only for a platform that is none of the six: stop it by hand and tell staff.
6. Caller of `planChanges`: run `planVersionProblems` against every saved version; pass over `dates` at the `startDay` of a running campaign; do not send a last day that is over, pause; at Google a nearer end day can be refused, then pause on the plan's last day.
7. TADS: (corrected) a new ad group in a running campaign gets the earliest of the plan's, the account's and the campaign's present end day; each later move must reach every ad group. A list of problems can be very long: cut it before showing it or giving it to an AI (TADA).
8. Bindings: TADB2: over 100 places and excluded places together do not fit one request. TADT2: amounts in HUF, IDR, TWD. TADF2: amounts that round to 0; an ad with a form and a phone. TADG2: negative keywords on Demand Gen. All: two keywords that differ only in capitals are refused inside one plan, but changing the capitals in a new version creates one and pauses the other.
9. TADZ (Amazon): (corrected) `checkPlan` accepts an ad with an empty `productIds` (the member itself is required) and a limit of age or gender; checked again in this step. The wire must refuse, or the rule be added.
10. Meta's figures of the last 28 days are read again each time.
11. Design: 14.5 should say `AdsPlatform`; "about 89 %" in section 11 point 21 holds for even spending only.
12. TADS: one malformed account makes the watchdog pause all accounts of the tenant and the guard refuse every raise. Check what is built (whole amounts in bounds, existing days, one row per item and day, one entry per id, IANA zone names, Microsoft's names translated); (corrected) an unknown platform counts as malformed too; alarm staff. Q41.116 has the list.
13. TADS: costless items only beside their campaign as an item of its own; `parentId` always filled in the live state.
14. TADS: a start whose create only waits, is suggested or was refused is `not_ours`: judge it again once the create was sent. A running managed campaign without an end day at Google cannot get its first one, only a pause.
15. TADS, TADP: month end with accounts in several zones: (corrected) a raise or start that can cost something in the older month, in an account still in it, is refused with `total_cap` and `worstCase` null (unless no account that left the month ever spent anything). It ends at that account's midnight: lower and pause nothing because of it, do not act on `largestBudget` in those hours. Closed managed accounts count; resuming after a safety pause waits too. The contract could lift the wait with `from` = first of the month before (chain session).
16. TADS: figures never read count as nothing known and every day since the start as still to come: read soon after a first start.
17. TADS: a connected account is read completely before anything is raised for the tenant (until then `no_figures`). An item stays with its rows until its last day is settled; a person's campaign seen first gets a row for every day since `from` on which it may have run.
18. People's campaigns without an end day (or one over 35 days ahead) count next month as the dearest month, so a raise beside them can be refused with `next_month_cap`. A verdict's `accountNextMinor` shows that figure, the exported `worstCase` the real next month.
19. TADS: over a limit a cut can be refused: while a campaign is in doubt (at Google for the rest of a month in which an end day was moved) no cut is small enough and `largestBudget` is 0. After a tenant lowers a limit try the cut and pause when refused; a pause is never refused.
20. TADS asks `watchSpend` once more before it sends a raise, with the raise in `inFlight`, and does not send it when an account gets `pause`. `days` hold the highest budget of all changes on their way, each worked or lost.
21. TADS: exchange rates carry the 10 % margin; beyond it only the watchdog holds the total. A change sent again after a lost answer is told to `itemAfter` once; a refused second attempt is read back after 60 s at the earliest.
22. `Deploy: nothing`; outside failures TADK-F1, TADK-F2, TADK-F3 (autobuild/FINDINGS.md).
23. TADS: `from` should reach back to the first day of the platform's week in which the month begins (Meta, LinkedIn); else raises can be refused and the watchdog say `near` in the first days of a month (nothing overspent; the comment on `GuardAccount.from` does not say it).
24. TADS: a change is sent at once and reaches the platform within 60 minutes of its verdict, else it is judged anew; a campaign whose budget was lowered while paused is started only after `since.day`; at LinkedIn neither budget nor end day is changed while the ad group is still to be made; end days are moved to earlier days first.
25. A cut in an account with broken data passes unjudged (Q41.116). 3,000 changes on one campaign take 2.9 s in `guardChanges`.
