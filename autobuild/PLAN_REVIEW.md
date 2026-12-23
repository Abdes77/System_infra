# Plan of track T18L: review, round 1 (23 December 2026)

Three independent critics read the plan (items 1 to 35, decisions by the coordinator); the critics of T18R and T18A added items 36 to 38. One line per item.

1. Done. Checked on `origin/claude/final-build-t15d` (ba64dca9b): the parts in `t18l-checks.mjs` are named by content (`documents.guards`, `documents.registry`, `documents.store`, `documents.system`, `documents.numbers`, `finance.periods`), mapped to T15DS01, S05, S06, S07, S08, S03 in `NEEDS.md`; `period_open` is gone everywhere.
2. Done. T18LS02 needs T14K and `documents.guards`, T18LS03 `documents.guards`; the table style comes from `rt_sample` in `0004_records.sql` and from 1510; restore kind `guard`.
3. Done. `NEEDS.md` "A missing need must never reach a builder": pause before the final gate, merge only while `current` is null, the merge recipe, nine pause points, how to swap two steps, conflict rules.
4. Done. T18LS20 and T18LS25 ask for `closed.T15D`, `closed.T14N`, `closed.T14F` (the archived runs).
5. Done. T18LS18 depends on T18LS14 and stands after it; the vocabulary proof (now in T18LS07a) is in T18LS20's `depends_on`.
6. Done. Order: S01, S05, S07a, S04a, S13, S12a, then S02 and S03 as soon as T15D's guards are merged.
7. Done. 1802 has `rt_ledger_entry_state` (`before insert`, app roles, whatever the setting; the owner passes); KL2 has insert as posted, insert as reversed, draft to reversed. Kept although T15D's own guard is planned to refuse the same.
8. Done. `packages/records/src/store/ledger-sums.ts`: `postedSums` and `balanceDifferences`, one SQL statement each; T18LS12b tests both while postings commit.
9. Done. New step T18LS04b (`systemReads` in `@erp/records/system`, over `systemReader`), with contract text and review. No SQL on `rt_ledger_*` in the server package; the one joining statement lives in the record store, with its sentences in permissions.md 5.2 and 6.1.
10. Done. T18LS07b calls `lockEntities`, then `lockedEntity`; tests for two entities of one pack at once and for a person creating the same number.
11. Done. T18LS09 counts the live lines through `systemReads` before `readChildren`; 1,000 and 1,001 lines are tested.
12. Done. T18LS08b also owns `packages/server-admin/src/procedures/tenant-config.ts`; a store without the hook answers `pack_required`.
13. Done. The reviewers of S09, S10 and S12b compare their sentence of permissions.md 6.1; T18LS21 makes the final comparison, with a `- CONTRACT` line if one changes.
14. Done. Measured: 28 roles equal; kinds differ for `bs.vat.output` only, and in order for two more. Keys are compared, kinds as sets; S08a is part of S07a, the four titles stay in the gate.
15. Done. T18LS04a owns all four copies of the pattern (`FieldForm.tsx` imports `OPTION_ID`, `SCOPE_ID` is widened with a test on three separate series); T14N's edit is named; the grep is in the gate.
16. Done. "While the migration is not final" is in S01 and S02, for builder and reviewer.
17. Done, with a deviation. The three lines are named. `ledger_balances` keeps `SELECT, INSERT, UPDATE` as in design 3.1, because the posting trigger runs with the caller's rights; the client still cannot write it: the guard also asks for `pg_trigger_depth() >= 2` (tried: a session's statement has depth 1, a write from inside a trigger 2).
18. Done. `pnpm install`, the exact signature of `chartPlan` with its two issue codes, the required field keys of the three types with `pack` and `entry_number`.
19. Done. T18LS05 owns the type line in `packages/api-contract/src/index.ts`; `accounts` and `autopostFrom` may be null; tested.
20. Done and tried. One log per run, run id, process and tree; the tree is read again at the end; `wait` answers 0 passed, 1 failed, 2 died, 3 still running.
21. Done and tried. One lock per machine, outside the worktrees, for `verify`, `beside`, `alone`, `kl`, `k6` and `e2e`. It refuses at once and names the holder instead of waiting; a lock whose holder died is taken over once nothing of that run is alive.
22. Done and tried. `kl KL1` to `kl KL4` with `KL_RUN=1`, one gate command each, judged by the line of that very run; small runs print `KL1 small:`; `KL_RUN=1` is in the KPI rows of the spec.
23. Done. T18LS21's gate runs all four; the line for T18A and later tracks is in `docs/DECISIONS.md`.
24. Done and tried. `k6 start` (median of three) and `k6 compare` (ceiling with `<=`; an over-bound navigation reading: median of three). 150 ms and 350 kB stay.
25. Done. K4 is in T18LS02's gate, K6 in T18LS16's with the repair text; T18LS25 measures both again.
26. Done and tried. `ensure` once, then typecheck, lint and check at the same time beside the tests; one after another beside `packages/db` and `packages/records`.
27. Not applied, by the coordinator's decision: no reading is kept for the review gate, both contract runs stay.
28. Done. Spec row and `docs/DECISIONS.md` line; T18LS25 has a line `Suite verify:`; `docs` asks for the verify row in the build report; the full verify after the last merge of `main` is a condition for "ready".
29. Done. T18LS14 reports `K1 seconds:` before and after; `K1 over its cap:` goes into the reports of T18LS25 and T18LS26. No limit raised.
30. Done. S05 and S13 opus high; S07a, S17, S18 sonnet medium.
31. Done. `FABLE_OWED.md` has lines for S01, S04b and S17 beside the nine others.
32. Checked: **no**. `.env.test` wins over the process environment (37 of 37 tests passed although all six variables named a database that does not exist). The track is built in sequence; `NEEDS.md` says why.
33. Done. S19 is part 1 of S23; the seed check, the tool check and the runbook grep stay.
34. Done. S20, S21 and S26 read `autobuild/reports/OPEN_POINTS.md`; S20 reads only requirements and KPIs of the spec. Splitting S21 not applied, by decision.
35. Done. The spec's frozen clauses, outline, order and Q18.29 follow the plan; the two wrong differences in `NEEDS.md` (now 19 and 22) are corrected.
36. Holds, taken. `reference` has no sort flag in `FIELD_TYPES`, and `list.ts:130` refuses it. `entry_number` in S02, S03, S04, S06, S07a, S09; the number is taken before the lines are written. No gap can come from it: the counter's row belongs to the same transaction; S09 tests a refusal after the number, KL3 the rest. Line in `docs/DECISIONS.md`.
37. Holds, taken. `totals.ts:597` only sets `truncated`. T18LS12b splits by at most 200 accounts (the limit of `in`), with `fresh: true` (the totals memory would repeat an old answer), and checks the parts against one ungrouped total; if they never agree it refuses. Tested with 1,050 accounts. Elsewhere: T18LS04b's text wrongly said that `totals` refuses, corrected; the count in S09 has no groups; T18LS21 searches for `truncated` once more.
38. Holds, taken. `reverseSystemEntry` has `extraLines` (T18LS10), both tests, not in the contract. Line in `docs/DECISIONS.md`.

## Warnings of `ab.mjs validate`

- "the last step should be kind accept": the documents step (T18LS26) follows the acceptance because it writes the measured values down, as the spec orders it; it changes no code.
- "milestone M1 has 6 steps but no integrate step": they are independent (tables nobody uses yet, a contract, pure rules); S07b and S14 join them, S20 integrates the track.
- "milestone M2 has 7 steps but no integrate step": S06 publishes registry, tables and template together, and S07b installs a chart through all of them.
- "milestone M3 has 6 steps but no integrate step": S11 loads posting, reversal and figures together, S14 joins them to the API, S20 integrates.
