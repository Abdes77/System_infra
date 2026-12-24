STATUS: DONE

Series, target, month and the findings of a day, pure; every day case holds.

Verify: exit 0 in 1196 s (1561 test files)

Attempt 2. The code of attempt 1 was in the tree and passed its checks; its report was missing. Looking through it again I found one defect and mended it: two rows of one day in the **account's** figures made `findingsOf` throw a `TypeError` for `keep_course`, and for both waste rules when results are not measured, so one broken figure stopped the day. Such a day is now left out like a broken row; `monthSoFar` is null. Two new tests; then a new full run (the line above).

## Done when

- **`series.test.ts`, table-driven**: 48 tests passed. 9 and 10 leads in 90 days, a leap day, the turn of the year, an unread day in the middle, an object that began in the window, age 6 and 7, a paused group above an active ad, an open change on the campaign and on the object, `0.1`, `1.5312`, `149.7`, rows in another order.
- **`expect.findings` of every day case**: `findings.test.ts`, "every day case", runs all of `dayCases()`; where `COMPLETE` names the rules of a step the list is compared whole, else the parts the case names. The same cases with campaigns, groups and rows turned round give equal bytes.
- **A condition that throws, -1, a figure above the limit each stop only their subject**: `findings.test.ts`, A-16, A-20 (two rows), A-93; also a broken figure of the account and two rows of one day.
- **A limit of 0 is never `under`; one lead after 14 days of none is no finding**: `findings.test.ts`, "what is not judged".
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/series.test.ts packages/server/test/advertising/policies/findings.test.ts`: `Tests 181 passed (181)`, `tadp-checks tests: ok`
- `node tools/verify.mjs --only typecheck`: `ok in 23.0 s`; `--only lint`: `ok in 3.8 s`; `--only check`: `ok in 67.0 s`
- `node autobuild/steps/tadp-checks.mjs scope`: ok; `free`: ok; `frozen`: `613 cases compared`, ok; `attacks --step TADPS07b`: `asked for 6`, ok (A-16, A-17, A-18, A-19, A-20, A-93)
- `save TADPS07b`: the line `Verify:` above, run last, after the last code change.

`--only typecheck` does not cover the tests; `tsc` over the two test files with a temporary config (removed) gave no error.

## Readings taken (in `docs/DECISIONS.md`), for the reviewer to look at first

1. A broken row of the account, or a day with two rows, is left out of the target and of `resultsCount`, so the waste rules go on; `keep_course` is `bad_input` that day.
2. The ad group above an ad or a keyword must also be `minAgeDays` old. The brief names the object and its campaign only; the day cases read it this way.
3. `results_not_measured` is one refused row per rule for the account, `alarm: 'rule_note'` on Mondays. `move_budget` gives it too when every campaign is for visits. So there can be up to three such rows a day; `decideDay` (TADPS08b) must make one of them.
4. Leads without any spending give no cost per lead; the target is then `targetUsdCents`.

Rule 14: nothing generic to search for: rules of our own over `DayInput`. Used what is installed: `totals`, `waste`, `pacing`, `fatigue`, `anomaly` of `@erp/ads-signals` and `evaluate` of `@erp/records/expr`. No new package, no copied file.

Deviations: none from the interfaces. More is exported than section 4 of `TADP-types.md` lists: `addDays`, `monthSeries` and the type `Judged`.

Provides:
- `policies/series.ts`:
  - `addDays(day: string, days: number): string`, `ageDays(since: string, day: string): number`, `isMonday(day: string): boolean`
  - `figuresMissing(input: DayInput): boolean`
  - `seriesOf(id: string, days: readonly DayPoint[], input: DayInput, from = ''): Series`; `id` is looked up in the input for its `since`
  - `judgeable(input, level: 'campaign' | 'ad_group' | 'ad' | 'keyword', minAgeDays: number): Judged[]`, by id; `Judged` is `{ object, campaign, group }`, `group` null for a campaign; never under 7 days
  - `usdToMinor(cents: number, minorPerUsdCent: string): number`
  - `targetOf(input: DayInput, campaign: DayCampaign, rule: PolicyRule): number`, `resultsCount(input: DayInput, window: number): boolean`
  - `monthSeries(input: DayInput): { series: Series; from: string }`
  - `monthSoFar(input: DayInput): { spentMinor; dayOfMonth; daysInMonth } | null`
- `policies/findings.ts`: `findingsOf(input: DayInput, key: PolicyKey): { findings: Finding[]; refused: DayDecision[] }`. `findings` has those with `holds` false too. `findingsOf` does not ask `figuresMissing`: `decideDay` does that first. A rate that is no positive decimal throws `RangeError`.

Size: 948 lines in four new files (464 code, 484 tests), above the 770 aimed at.

Skipped: none.
