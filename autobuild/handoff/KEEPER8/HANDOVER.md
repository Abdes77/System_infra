# Keeper's repairs 8: handover for a stranger

**State: 25 December 2026, 09:40 UTC. READY; the chain session opens the pull request.** Branch `claude/keeper-repairs-8-e`, begun at chain C's `claude/keeper-repairs-7-c` (a9ded14e9), main 9d38f8b31 and then 8a8fd3a7b merged in. Read `autobuild/handoff/KEEPER7/HANDOVER.md` for the six items of repairs 7; all are in this branch. Rulings K8R1 to K8R3: `docs/DECISIONS.md`. Findings K8-F1 to K8-F3: `autobuild/FINDINGS.md`.

## What is in it

| Item | Cause | Commit | Review |
| --- | --- | --- | --- |
| merge of main 9d38f8b31 | repairs 2 and 7 repaired the same two cases: joined | 570cec843 | accepted (joins; runtime with three findings, none a regression; record files) |
| late edits of repairs 7 | d42643fdf, 4b73d29c5 had no review | | accepted |
| a, `billing-policies.test.ts` (orders 813, 343, 360) | main holds the repair (3106a16e8). With a foreign plan added between the reads the old version is red at that assertion, main's green | none needed | |
| b, `readers.test.ts` (order 761) | the CSV parser took a stack for each uneven row | d23836a31 | accepted |
| d, `ai-map-request.test.ts`, `ai-map-limits.test.ts` (K7-F6, TLFK-F1) | the clock; counted now | dbbb03a20, d76eba940, and the commit after merge 7a41be623 | first refused in part (too little was counted), repaired, accepted at d76eba940; its two last points are repaired since, not read again |
| f, TWS9-X1 | mail events route, closed workspace, medium to low | the commit of that title | accepted on the strongest model, no point that blocks; the test then got one status more, not read again |

## Left, and why

- c, `reports/xlsx.test.ts` "stops a list at 10,000 rows" (5 s on GitHub, run 51733507904, first attempt): NO CAUSE SHOWN, unchanged. The case takes 0.4 to 0.5 s alone (building the 10,001 rows is one insert of 80 ms in the set-up), at most 1.1 s beside 12 busy processes and at most 1.1 s in 14 runs beside the files that ran beside it on GitHub. There its neighbours were not slow. The planner knows nothing of the new rows, so each of the 50 pages sorts all rows that are left (2 ms a page); with an `analyze` the case is about 15 percent faster, which does not explain 5 s. No state of the table's statistics gave a slow plan.
- e, time-outs seen in a whole verify: `assistant-files/procedures.test.ts`, `network/sessions.test.ts`, `sso/integration.test.ts`, `assistant/screens-hostile.test.ts`. Alone the longest case of each takes 2.8 s (84 calls in turn, 10 to 30 ms each), 0.5 s, 0.6 s and 8.4 s (limit 60 s). No slow set-up per case (a workspace takes 0.15 to 0.2 s). Six cases of one file at 5 s and one of 0.5 s at 30 s look like a stop of the worker or the database, not a slow test. A whole verify with the server's log of lock waits was green and showed waits only inside tests that make them. NO CAUSE SHOWN, unchanged.

## Checked at d4117b122

| Check | Result |
| --- | --- |
| K1 | 0 leaks, 3,956 cases, 0 failed; tables 133 of 133, procedures 316 of 316, jobs 69 of 69 |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | both ok |
| `pnpm verify` | exit 0 in 3,035 s: 2,622 files passed, 34 skipped; 114,155 tests passed, 63 skipped |
| `pnpm test:e2e` | exit 0: 212 passed |

An earlier whole verify at dbbb03a20, with the log of lock waits, was green too (114,138 tests).

## Not verified

- c and e have no cause shown: these time-outs can come back.
- The last small edits after the reviews (item d's two last points, one more status in the test of item f) were not read again; the whole verify ran on them.
- Main 0f415bde3 was joined AFTER the whole verify and the browser suites. Only four record files conflicted (both sides kept) and no code file was changed on both sides. On the joined tree (d2b7aa42c) typecheck, lint, check and the two gates are ok, K1 has 0 leaks in 3,982 cases, and the 15 test files this branch changes pass (500 tests). The whole suite and the browser suites did not run on it: they are the pull request's.
- The three request cases of item d have a limit of 60 s (5 s before) and the "12 columns of 100,000" case 60 s (30 s before), because counting takes four runs; the count is the bound (K8R3).
