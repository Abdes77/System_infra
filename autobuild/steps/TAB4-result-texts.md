# The sentences of a result: what is true, what is not (for TAB4S06a, TAB4S06b)

A study of the code of the tracks TAB1, TAB2 and TAB3, made on 24 December 2026 and checked again by the planner: `reading.ts`, `baseline.ts` and `verdict.ts` say what stands here, and the 16 inputs were run through the real `reportFrom` with the answers kept in `TAB4-result-cases.json`. Line numbers may have moved; the names count.

Short paths: `rules/` = `packages/experiment-rules/src/`, `server/` = `packages/server/src/experiments/`, `admin/` = `packages/server-admin/src/experiments/`. T2 and T3: the branches of TAB2 and TAB3. F1 to F16: the rules named in the comments of `reading.ts`. "Design" is docs/design/part-43.md; it was read for this page, do not open it.

Beside this page: `TAB4-result-catalog.json` (the catalogue) and `TAB4-result-cases.json` (16 cases with `input` and `expected`). "Section 7" below is that file. Section 5's proposed signature is replaced by the one in TAB4S06a.

**Whose wording this is.** docs/REQUIREMENTS.md section 17 and the OWNER lines of docs/DECISIONS.md fix no sentence of a result; the two quoted sentences are the spec's alone. So the true wording of the catalogue is used, and docs/DECISIONS.md records it.

## 1. What decides the design of the step

1. **`resultText(report, lang)` cannot be built with the report alone.** `TestReport` (`server/reading.ts:77-91`) has no name, versions, goal, currency, cap, baseline, forecast, outcome code, drop code, start, end, nor who put the winner into use. `ToldFigures` (`server/stored-figures.ts:70-77`) adds the currency and the totals, no more. Section 5 gives the input that is enough.
2. **Of a test whose winner came into use the report no longer holds the figures that decided.** While `watching`, and for ever after an end with `watch_from` set, only stages begun since then are read (`reading.ts:202-203`, `271-299`; F10 of `autobuild/steps/TAB2-figures.md`). For plan, price and offer (74 days and more until a result, 14 days of watch) `leads` is then `{}`, `verdict` is `too_early` and `winner` is null, although the outcome is `applied` (case 9). Read naively the text would say "too early to say" about a finished, applied test. The deciding figures can be worked out again from the stored totals, which are kept per stage.
3. **`no_better` does not mean "it did worse".** When the last challenger is dropped for any reason, a touched limit or a share set to 0, `challengers` is empty and `verdictOf` answers `no_better` with empty `leads` and `drop` (`rules/verdict.ts:101-103`, `reading.ts:299`; case 8). The reason stands only in `versions[].dropCode`.
4. **`waitingFor: 'units'` is the answer for everything it has no word for** (`reading.ts:419-430`): also when the second total speaks against the winner (case 4) and when more than 2 % of the results are missing (case 14). More visitors do not cure either. It is also answered for a draft and while a winner is watched.
5. The two sentences of the spec are partly untrue as written; section 4.

## 2. Every state and outcome, and what the report holds

### 2.1 Fields of `TestReport`

| Field | Type, unit | Null, empty, special |
| --- | --- | --- |
| `state` | `draft`, `running`, `waits`, `watching`, `ended` | |
| `outcome` | the eight of `packages/experiments/src/types.ts:59-67` | null while open |
| `verdict` | `too_early`, `winner`, `no_better`, `no_difference`, `undecided`, `broken` | Never null. Of an applied, returned or stopped-while-watched test it is the verdict **of the watch**. A stopped test can carry any of them |
| `winner` | version | **The verdict's, not the test's.** Null in every watched test unless the watch proves a lead again; null in `waits` when later results changed the verdict. The version that waits or is in use is `TestRow.winner` |
| `drop` | `{ key, goal }[]`; goal 0 is the winner goal, `i` the `i`-th goal with the role `guard` whose measure is not `rate` (`reading.ts:291-293`) | Only what the figures show **now**. A version dropped earlier is not in it. Always `[]` for `broken` |
| `leads[key].units` | whole number: units of `a` **and** `key` with a result, in stages where both have a share (`rules/lead.ts:141`) | not the units of the version |
| `leads[key].lead`, `low`, `high` | in the goal's own unit: a share is a part of 1, so a difference in **percentage points**; an amount is an average **per unit** in the platform's minor units, with fractions. Positive is better, also when `better` is `less` (`lead.ts:148`) | no key for: a dropped version, `broken`, measure `rate`, a version without a result (`reading.ts:341`) |
| `leads[key].enough` | 50 units each; share: 15 expected of the rarer outcome each; amount: 100 values above zero each (`lead.ts:112-121`) | when false, `low` and `high` do not hold |
| `leads[key].uncutLead` | as `lead`, of the second total | null: no amount, no `uncutBaseline`, or the two totals do not hold the same units (`lead.ts:151-159`). No range and no `enough` of its own |
| `leadsDiffer` | true: the two leads, each as a part of **its own** baseline, are more than `tolerance` apart (`verdict.ts:42-47`) | **Worked out for a named winner only.** False for every other verdict, however far apart the leads are |
| `settledUntil` | UTC day | null: measure not `amount`, results handed in, nothing measured yet, or units deleted (`reading.ts:351-364`). "Every unit counted up to this day has its result, or it was given up as missing" |
| `days` | days with fractions since the start; **of a watched test since the winner came into use** (`reading.ts:205-209`) | 0 for a draft. Time when testing was switched off is in it |
| `units` | per version: units whose result for the **winner goal** is in the totals, over **all** stages, also those of the watch (`reading.ts:447`) | not "how many saw the version": those still waiting and those missing are not in it |
| `missing` | per goal key: units given up 7 days after their time | 0 where results are handed in |
| `waitingFor` | `staff`, `results`, `days`, `units` | null: ended, or the verdict is not `too_early` |

Beside it, in the row (`server/row.ts:17-55`): `goals[]` (`baseline`, `capMinor`, `uncutCapMinor`, `uncutBaseline`, `currency`, `tolerance`, `afterHours`), `forecast` (`{ daysFor20, daysFor50, codes, at }` or null), `outcomeCode`, `versions[].droppedAt/dropCode`, `watchFrom`, `startedAt`, `endedAt`, `minDays`, `maxDays`.

### 2.2 States

| State | What the figures can say | What happened, or is asked |
| --- | --- | --- |
| `draft` | nothing; the report says `too_early`, `units` | "It has not started." Leave drafts out of `experiments.results` |
| `running`, `too_early` | any of: few results; lead not proven; proven, but before `minDays` (`days`); proven, but `uncutLead` below 0 or null; proven, but more than 2 % missing; intake over (`results`); a version just shown worse (`drop`) | nothing is decided |
| `running`, any other verdict | the tick has not acted yet: up to 5 minutes normally, longer while testing is switched off, or for good when a limit stops the winner at the apply (T3 `autobuild/steps/TAB3S10b.md`, "A winner that a limit stops at the apply") | say "not yet taken", never "will be put into use" |
| `waits` | `TestRow.winner` was named; the results of units drawn before still come in, so the verdict **can stop naming it** | staff decide; `declined` after 30 days, not counting time switched off (`rules/move.ts:123-125`) |
| `watching` | the figures of the watch alone; 90 % the winner, 10 % `a` (`server/moves.ts:72-73`) | who applied: `experiment_applies.by` |
| `ended` | stands still at `ended_at`; results that had not come by then never will, since only open tests are measured (F8) | 2.3 |

### 2.3 Outcomes and their codes

| Outcome | `outcomeCode` | True | Not true, or not known |
| --- | --- | --- | --- |
| `applied` | `watched` (`moves.ts:662`) | a challenger was put into use and was still in use at the end | "it won": staff may put any challenger of a running test into use, whatever the figures say (T3 `TAB3S10a.md`, `decide`; `rules/policy.ts` `applyRefusal`: staff are never refused). "It is in use": staff can undo it after the end and the outcome stays `applied` (`server/apply-fns.ts:325-344`, `move` null) |
| `returned` | `worse:<goal>`, `broken_split`, `by_staff`, or the code of a limit (`rules/move.ts:65-79`, `apply-fns.ts:128-141`) | version `a` came back at that moment | "it did worse", unless the code begins with `worse:` |
| `no_better` | `no_better` | no challenger is left | "all did worse": see 1.3 |
| `no_difference` | same | every challenger **still in the test** lies within ± `tolerance` × baseline | "the same"; "less than 10 % apart" without saying 10 % of what: of the baseline fixed at the start, not of what `a` made |
| `undecided` | same | the intake ended without an answer | "too few visitors": it can also be `uncutLead` below 0, over 2 % missing, or a true difference too small. "All results are in": where results are handed in, `complete` is only "intake is over" (`reading.ts:217-221`) |
| `broken` | same | the split was not the one asked for | any figure. `units` is still filled: do not show it as a result |
| `declined` | `not_decided`, `by_staff` (`moves.ts:595-601`) | `a` stayed | "a better version was turned down": T3 `TAB3S10a.md` ends a **running** test with `keep` as `declined` too; then `TestRow.winner` is null |
| `stopped` | `by_staff`, `feature_off`, `undo_blocked`, `changed_since` (`procedures/experiments.ts:54`, `admin/close.ts:37`, `moves.ts:689`, `watch-input.ts:258`) | who or what stopped it | "`a` stayed": for `undo_blocked` and `changed_since` something else is in use. A stop while watching takes the winner back first |
| any | any code of the form `STOP_CODE` (`moves.ts:76`) | a kind that watches itself (`watchedBy: 'kind'`) ends its tests with its own codes | the sentences on how sure it is: they hold for tests the engine watches |

There is no holdout group in this part. The nearest thing is the 10 % that keep `a` for the 14 days of the watch; those units count only in the figures of the watch.

## 3. What may be said, and what may not

**How sure.** The bound (`rules/lead.ts:13-21`) holds at every look at once, with the error `0.025 / challengers` on each side (`verdict.ts:69`), half of that while watching. So:

- True: "If no version were really better, a test like this would still name a winner in at most about 3 of 100 cases." (Nominal 2.5 %, one-sided, all challengers together; measured 0 to 1.9 %, design 5.2.)
- True: "a range like this is wrong in at most about 5 of 100 tests" (both sides; measured errors of the two sides together at most 4.1 %, design 5.2).
- True for "worse": at most about 4 of 100 (2.5 % and 1.25 % for the guard goals, design 5.6: 3.75 %).
- **Not true: "97.5 % sure that B is better", "95 % chance", any percentage of certainty.** The method gives no probability that B is better, and none is stored.
- Not true for one version against another: only challengers against `a` are compared. With several ahead the one with the largest lead is named (`verdict.ts:92`); "B is better than C" is not shown.
- **For amounts every such sentence needs "counted this way" (cut at the cap).** Design 5.2 measured versions that really earn 7 to 22 % *less* and are named the winner in 4.2 to 14.0 % of the tests. "If no version were really better, at most 3 of 100" would be untrue there.
- `uncutLead` has no range. "How sure" must not be said of it.
- `rate`: two-sided z 2.81 at every look, no lead, no range. In a quick simulation of this study (equal rates of 10 %, 100 tries a day and version, 2,000 tests; 600 for the last) the new version was wrongly named in 0.9 % (28 days, daily looks), 1.9 % (28 days, hourly), 2.5 % (90 days, daily), 3.6 % (90 days, hourly) and 3.7 % (365 days, daily). So "about 3 of 100" is said only when `maxDays` is at most 28.
- When `watchedBy` is `kind`, leave the sentences out: the engine's rule "no challenger larger than `a`" does not hold there, and design 5.2 names up to 15 % wrong winners at 90 %.

**Units.** "How many saw each version" (spec) is not in the report. `units` counts results, and a unit whose version was refused by a limit was given `a` but counts for the version it drew (design 5.1 line 7; F6). True: "Results counted: 200 people for version A". The unit is a person for plan, price and offer (`user:<id>`, TAB5 Q43.501), a company for texts (TAB6 Q43.602), a visitor for a site, a try for an advertisement. The spec's "signups" is not right for a price test: whoever is shown a quote is drawn, also when no signup follows. **The noun is nowhere in the data**; take it from the kind's family and `delivery`.

**The figure of each version** is `sum / n` of `figures` (stage by stage, to be added up), never in the report. With several stages of different shares, or uneven numbers, **the difference of the two figures is not the lead** (extra case 16: 22.3 % and 45.7 %, lead 30.0 points). The text must say so where the rounded numbers do not fit together. Do not work the lead out from the two figures.

**Days counted.** Revenue is counted over `afterHours`, not over the number in the key: `revenueGoal` sets `afterHours = (days + longestTrialDays) · 24` (`server/goals/revenue.ts:152-167`), and `measureRevenue` counts that whole time (`:82-93`). "Revenue of 60 days" is untrue for a test with a 14-day trial: it is 74. A payment for a longer period counts only for its days inside (`packages/server/src/billing/revenue-window.ts:64-99`), without tax, less refunds, turned into the goal's currency.

**Money.** Decimals from `currencyDigits` (`packages/money/src/currencies.ts:241`), not always 2: HUF and JPY 0, KWD 3. Node 22 `Intl.NumberFormat` agrees for the currencies tried (EUR, USD, HUF, JPY, ISK, KWD). A figure that is not zero must not be shown as 0: add decimals until something is seen.

**Percent.** `lead` as a percentage is a percentage **of `goal.baseline`**, `uncutLead` of `goal.uncutBaseline`: that is what `leadsDiffer` compares. Say "of the €26.00 expected at the start". It is not "42 % more than version A", and without earlier payers the baseline is an assumption from the seat price (`server/baseline.ts:93-115`), so not "usual". Baseline 0: leave the percentage out. For a share say "percentage points".

**Tie.** `lead` 0 is told as "level", never as "no difference": that is a verdict with a proven range.

**Zero or few units.** No unit: no figure, no lead, no money sentence. `enough` false: the lead may be told as what was seen, with "too few results to say whether that is more than chance", without the range.

**Forecast** (`rules/forecast.ts`, `server/baseline.ts:121-171`).
- `daysFor20` and `daysFor50` are days from the start until a **true** lead of 20 or 50 % of the baseline would be shown; at that day the chance is about one half. They include the wait for the results (`afterHours`).
- They use the number of units a day **before** the start (up to 180 days back), not the pace of the test. The spec's "not enough signups; at this pace it would take 14 months" therefore claims two things nobody worked out: this test's pace, and a time without saying for which difference. True: "At the start the forecast was about 14 months to show a difference of 20%."
- null means **either** more than 3,650 days, **or** no units a day, a baseline of 0, or values that are all equal; the report cannot tell which. A forecast that failed or took over 5 seconds is null as a whole (`start-forecast.ts:65-84`): then say nothing.
- "Longer than the test may run" is true only when `daysForX − afterHours/24 > maxDays`, because `maxDays` limits the intake and not the wait.
- `little_history`: fewer than 50 earlier values.

**Stopped or returned.** Figures of a stopped test are shown as what was seen; no winner is named from them. "Came back" is true at the moment of the end; what is in use today the report does not know.

## 4. The two sentences of the spec

> "This counts what companies pay up to {{cap}} each. It does not show what the largest companies do: a version can win here and still earn less from them. With all but the very largest amounts counted in full, the difference is {{uncutLead}}."

| Part | Verdict | Why |
| --- | --- | --- |
| "counts … up to {{cap}} each" | True: `Math.min(value, capMinor)` per unit (`reading.ts:171`) | **`{{cap}}` = `test.goals.find(role = 'winner').capMinor`, in `goal.currency`.** It is the cap over the whole counted time, not per month; without the time a reader takes it for a monthly bill |
| "what companies pay" | Not true for plan, price, offer | the unit is a person; two companies of one person are one amount. Not true for an amount that is no revenue (`isRevenueGoal`, `revenue.ts:178`) |
| "a version can win here and still earn less from them" | True | design 5.2, 4.2 to 14.0 % |
| "With all but the very largest amounts counted in full" | **Untrue in three cases** | (a) `uncutCapMinor` = `capMinor`: always so with 1 to 9 payers in the history (`server/baseline.ts:33-37, 57-58`: place `ceil(0.9·k)` = k), or when the 90th and 99th percentile are equal. Then `uncutLead` = `lead` and the sentence pretends a second check. (b) Without earlier payers the limits are 20 and 100 seats (`:102-110`), no percentile. (c) The limits come from the old version's history: a dearer version can have many amounts above both |
| "the difference is {{uncutLead}}" | True when it is not null and the right part of the test is read | **`{{uncutLead}}` = `leads[key].uncutLead`, `key` = `test.winner`, else each version with a lead; of a watched test from the figures before `watch_from`,** shown with its percentage of `goal.uncutBaseline` |

"Every result about money carries both leads" cannot hold: there is none for `broken`, for a test without results, for a dropped version, and after an apply only when the earlier stages are read.

> "The two figures do not agree, so nothing was changed. Look at the largest customers before you decide."

- **"so nothing was changed" is untrue in general.** In the mode *show staff first* nothing would have been changed anyway, so "so" is wrong; and staff may have put the version into use (`leadsDiffer` never stops staff), so `watching` and `applied` would read "nothing was changed" about a version in use. True in every mode: "so only staff can put version B into use" (`rules/policy.ts:272`, `leads_differ` for everybody but staff).
- "before you decide" is true only in `waits`. After `declined`, `stopped` or `applied` it is stale.
- "do not agree" is a comparison of percentages. Two amounts such as €11.00 and €26.00 agree (case 2: 42 % and 46 %); €10.20 and €1.20 do not. Without the percentages the reader sees the opposite.
- **When `uncutLead` is below zero this sentence never appears**: no winner is named and `leadsDiffer` is false. This, the strongest disagreement, needs a sentence of its own (`money.hidden`). Found by: `lead.enough && low > 0 && uncutLead < 0`.

## 5. What the text needs and the report lacks

| Needed for | Missing in `TestReport` | Where it is |
| --- | --- | --- |
| what was tested | name, version keys | `TestRow.name`, `.versions`. There is no name of a version for people, only `ref` and `content`: the text says A, B, C. **For tests of the AI the name must come from code, not from the model**, or a sentence written by the model gets in |
| the unit's noun | everything | kind: `family`, `delivery`; proposal: a table in `result-text.ts` |
| the figure of each | totals | `ToldFigures.figures` (`admin/report.ts:92`, `reportAndFigures`; tenant: `server/tenant-report.ts:87`) |
| cap, currency, baseline, days, tolerance, goal's name | all | `TestRow.goals` |
| the deciding figures of a watched test | `leads`, `verdict`, `winner` before the watch | `reportFrom` once more on the same reading with `state: 'waits'`, `watchFrom: null`, only the stages begun before `watch_from` and only the totals of those stages, `droppedAt` null where it is not before it, and `now` = `watch_from`. Results that came later for units of those stages are in it, so it can differ a little from what was decided on; the bound holds all the same. `reportFrom` is exported by `@erp/server/experiments` (`server/index.ts:121`); the `StoredFigures` are not handed out by `admin/report.ts` today |
| why a version is out | drop codes | `TestRow.versions[].dropCode` |
| what was done, by whom | `outcomeCode`, `by`, undone later | `TestRow`; `platform.experiment_applies` / tenant's (`by`, `undone_at`) |
| "14 months" | forecast | `TestRow.forecast` |
| over 2 % missing | `tooManyMissing` is in `Reading` (`reading.ts:66-75`), dropped by `reportFrom` | `missing[goal] > 0.02 · (Σ units + missing[goal])` |

Proposed signature (the spec's cannot work): `resultText(input: { test: TestRow; report: TestReport; decided: TestReport | null; figures: ToldFigures['figures']; apply: { by; undone } | null; unit }, lang): string[]`, one entry per sentence.

**The lookup.** `catalogText` (`packages/server/src/emails/text.ts`) leaves a placeholder without a value as it stands and knows no plural. The step needs a strict fill that throws, and the keys `one` / `other` with `Intl.PluralRules`.

**Other points for the brief**
- Spec: "the alert of TAB3 links to it". T3 `TAB3S10b.md` says the alert's text names the test by its id and never a procedure. So there is no link; the id is what joins them.
- Spec: "a result nobody reads for 30 days is closed (`declined`)": true only for a test in `waits`; reading it changes nothing.
- `experiments.results`: the spec does not say whether running tests are in it, or tenants' tests. The latter need the record of staff reading them (design 7.4).
- The spec's "how sure it is" has no field: it is a fixed sentence of the method, chosen by verdict and measure.

## 6. The catalogue

Rules for filling, tested in section 7:

- R0 The catalogue is TAB4-result-catalog.json.
- R1 Sentences in this order: tested, ran, (broken: only `why.broken` and the end), counted, missing, figure, lead, level or range, out, sure, money, why, forecast, done. Sentences are joined with one space.
- R2 Figures come from `decided` when `watchFrom` is set, else from `report`; which end is told comes from the row.
- R3 Versions are told in capitals. "ahead" and "behind" carry the sign, so a goal where less is better needs no other sentence; its name gets `goals.less`.
- R4 Shares and points one decimal, percentages of a baseline whole, money with the decimals of its currency; more decimals only when a value that is not 0 would read 0. Days are cut to whole days; a forecast above 90 days is told in months, `round(days / 30.4375)`.
- R5 `lead.notDifference` when the rounded lead is not the rounded difference of the two figures shown.
- R6 `money.*` only for a winner goal of measure `amount` with at least one result. `money.same` replaces the second figure when both caps are equal. `money.differ` only in `waits` with `leadsDiffer`.
- R7 `why.units` and the forecast only when neither `money.hidden` nor `why.missing` was said.
- R8 `sure.*` not when `watchedBy` is `kind`; for `rate` only with `maxDays` ≤ 28; `sure.winner*` only while the figures name the version told.
- R9 `out.*` from `drop` and `dropCode`: `worse:0`, `worse:<n>`, `shares`, else the code of a limit.

- R10 `counted.left`, straight after `counted.missing`, whenever the unit is `company` and the winner goal is revenue or `paid`: the rows of a deleted company lose its id (track TAB2, the comment at `measureRevenue`; order 494). Added by the planner after the study, with its sentence in case 9.

The 16 cases use 71 of the keys. Keys no case reaches, each to be shown by one more small test, else a missing key or placeholder is found only in use: `ran.watching`, `time.months.one`, `units.case.*`, `counted.noneOpen`, `goals.amount`, `money.limitOther`, `money.uncutPlain`, `money.none`, `why.results`, `forecast.none`, `out.shares`, `done.winner`, `done.waitsNoLonger`, `done.appliedStaff`, `done.watching`, `done.watchWorse`, `done.undone`, `done.returnedLimit`, `done.returnedSplit`, `done.returnedStaff`, `done.declinedStaff`, `done.stoppedStaffWatched`, `done.stoppedFeature`, `done.stoppedBlocked`, `done.stoppedChanged`, `done.stoppedOther`. Their sentences were read against the code but have no worked example.

