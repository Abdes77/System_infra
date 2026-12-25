STATUS: DONE

Generated account days from a seed, decided the same way in any order and within every bound under hostile rules. They found one defect in `budget.ts`, which is mended.

## Done when

All in `packages/server/test/advertising/policies/determinism.test.ts` unless named.

- **200 days, three other orders each, equal bytes; the seed is printed:** "200 generated days", 8 tests of 25 seeds, passed; the message of a failure is `seed <n>, order <k>`. Outside the suite the same test ran once over 8,000 seeds: passed.
- **Bounds on 1,000 days with hostile rule sets:** "1,000 generated days stay within every bound", 10 tests of 100 seeds, each day with `hostileRuleSet(seed)` and with rule set 1, the same bounds: passed. Outside the suite over 40,000 seeds (80,000 decisions): passed; the check that a fresh text is asked for no young ad and none of a person was added after that run. Six tests tamper with days and see that the check finds each bound broken.
- **The generator cannot become empty:** the test prints and asserts at least 3 of 200 days for every outcome `decideDay` can give, every rule but `move_between_platforms` (0, a job of its own: Q41.1320), every line of Q41.1316, 0 to 12 campaigns, all currencies and states. Rarest: a start 5, a cut below 5 % 6, Monday's move 7, more than 20 changes 7. The bytes of 50 days are pinned by a hash.
- **Nothing twice, every export used:** a scratch script listed the top-level names and exports of the pure half. Doubles were merged (see Deviations). Left: `instant` and `HOUR` in `pace-sums.ts` and, private, in `pace.ts`, and the name `scale` for two different private functions (`pace.ts`, `budget.ts`). `PaceState` and `soundRows` are no longer exported. Exports without a use in code yet are `PaceAnswer` (TADPS05c) and `PaceTooLarge` (`TADP-types.md`, for TADPS05d).
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/determinism.test.ts packages/server/test/advertising`: 17 files, 1155 passed, `tadp-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `tadp-checks.mjs scope`, `free`, `frozen` (613 cases compared): ok.
- `node autobuild/steps/tadp-checks.mjs save TADPS13a`:

Verify: exit 0 in 976 s (1567 test files)

## Defect found and mended

A campaign of ours whose status is active but whose end day is past counted as running in `planBudgets`. So the other campaigns were cut to pay for money nobody spends, and it got a new budget itself (seed 587 of an earlier form of the generator: 11 cuts of about 1 % in state `under`). Now the pace's item alone says which of ours run (Q41.1306). Test in `budget.test.ts`: "a campaign whose end day is past does not run: nobody pays for it, and it is not changed"; it fails without either half of the fix.

## Planted faults, all taken out again

- Found by the new test: raises without the locked sum, raises without the pace's step and gap, pauses without the last-ad check, 21 changes, no youngest age.
- Not found: leaving out only the sorting at the start of `decideDay`. The parts sort again themselves, so the result does not change. With the sorting of `judgeable` and of the subjects left out as well, the order test fails.

Rule 14: nothing searched; days, rules and bounds are this platform's own. Used what is there: `seeded` of `packages/ads-signals/test/random.ts` and `dayInput` of `cases/days.ts`.

Provides:
- `generate.ts` (no test runner; ran through `tsx`): `generatedDay(seed: number): DayInput`, `shuffled(input: DayInput, seed: number): DayInput`, `hostileRuleSet(seed: number): RuleSet`, `withRules(input: DayInput, set: RuleSet): DayInput`. 10,000 days took about 16 s to make and 30 s to decide once.
- `policies/decisions.ts` (new): `byText`, `rounded`, `rowOf(policyKey, subjectId, outcome, more?)`, `figuresFrom(vars, names?)`, `isLowering(row)`, `ruleOrder(row)`, `inOrder(a, b)`.
- `format.ts`: `SignalParams`, `RANGES`. `series.ts`: `soundTotals(id, days, input, window)`, `wasteParams(input, signal)`.

Deviations:
- `decisions.ts` is a new file, and eight files of earlier free steps changed to use the shared pieces. Behaviour is unchanged but for the defect above.
- `instant` and `HOUR` stay double: `pace.ts` is one text with TADA's spec and may be replaced by the one from `main`, so nothing may rely on a further export of it.
- `decide.test.ts` uses `shuffled` in place of its own reordering; attack A-38 still runs every case in five other orders.
- `budget.ts` and `pace-state.ts` were read by a Fable review: the reviewer of this step adds the line of contract section 2 to `autobuild/FABLE_OWED.md` if it does not run on Fable.
- Lines added at the end of `docs/DECISIONS.md` (3) and `autobuild/FINDINGS.md` (TADP-F6).

Plan changes needed:
- **TADPS07c, figure rows (TADP-F6, most important):** "28 days at keyword level" is too short for legal rules: `windowDays` goes to 90, `recent` + `before` to 74. A read day without a row counts as zeros, so a lead of day 40 would be missing and a good keyword could be paused. Read as many days as the longest window of the rules in force. The limit of 60,000 rows (Q41.1330) then needs a word for such tenants.
- **TADPS07c, end days:** `DayInput` has no end day. For ours the pace item says whether it runs. A person's campaign whose end day is past must be handed as `active: false`, and `pausedByCourse` must be false for one of ours whose end day is past, or `keep_course` holds room for a start that runs nothing.
- **TADPS07c, words and waits:** a campaign with `startWaits` has `openChange` true (only a waiting raise is excepted).
- **TADPS05b:** `paceState` answers `known: false` also when something is in flight for a campaign that is not listed. Its answer type is not exported: `ReturnType<typeof paceState>`.
- **TADPS05c:** `PaceQuestion.action` for an end day has `wasPast` and no `toDay`; `judgePace` throws `pace: wrong rule` for basis `policy` with `rule: null`.
- **TADPS05d:** `after` of `judgeLaunch` must hold every campaign of ours that runs in the account afterwards, also those of other plans; one left out is not counted in the sum.
- **TADPS10a:** figures that are missing give one row `_day` with outcome `figures_missing`: store nothing then. `bad_input` rows have no log line; the job writes it.
- **TADPS11b:** the sums are `TermSum` of `terms.ts` (`campaignId`, `termId`, `spendMinor`, `clicks`, `leads`). The reader also fills `terms.brands` from `facts.brands` of the plan version, which the brief does not name.
- **TADPS13b:** names match. `withRules` is there besides. A generated day holds the pace as `paceState` answers it, not the `PaceRows` behind it.

Size: `generate.ts` 533 lines, `determinism.test.ts` 451, `decisions.ts` 53; the other product files +80 and -132 lines.

Skipped: none.
