# TADPS07c · [after TADS] From the rows to an account day
Mark: after TADS. It needs of TADS `figuresOf`, `mirrorOf`, the plans, the journal and the rates of `ads_months`, and
`CAPABILITIES` of `@erp/ads`.

Requirements: Q41.1314, Q41.1316, Q41.1330. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1314 Q41.1316 Q41.1330`

## Outcome

One account and one day become a `DayInput`, read in one moment, with at most twelve queries, and never with a row of another
tenant or account.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1314 to Q41.1318, Q41.1330
- autobuild/steps/TADP-types.md sections 3 and 5
- packages/server/src/advertising/policies/{day,series,pace-rows,rules}.ts,
  packages/server/test/advertising/policies/cases/days.ts
- packages/server/src/advertising/index.ts (`figuresOf`, `mirrorOf`), packages/server/src/advertising/limits/ (rates; read only),
  packages/server/src/advertising/sync/figures.ts
- docs/DECISIONS.md "TADP: names that differ from the spec"; packages/ads/src/capabilities.ts

## Owns

- packages/server/src/advertising/policies/read.ts, packages/server/test/advertising/policies/read.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Files of TADS. `day.ts` but for an added member.
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **This wins over what stands below and in the spec** (TADPS13a.md, "Plan changes needed"), and read TADPS13a.review.md, "For TADPS07c":
  - Figure rows are read for as many days as the **longest window of the rules in force** (`windowDays` up to 90, `recent` + `before` up
    to 74), not 28: a read day without a row counts as zeros, so a lead of day 40 would be missing and a good keyword paused (TADP-F6).
  - The bound of 60,000 rows (Q41.1330) stays. A level that would pass it is not read in part: its rules judge nothing that day
    (counted in `_day`, alarm `rule_note` once a week). With rule set 1 the large account of KAD6c (2,000 keywords, 28 days) fits. One
    line in docs/DECISIONS.md; tests for a lead on day 40 with a window of 90, and for a level over the bound.
  - `DayInput` has no end day: a person's campaign whose end day is past is handed as `active: false`; `pausedByCourse` is false for one
    of ours whose end day is past, or `keep_course` holds room for a start that runs nothing.
  - A campaign with `startWaits` has `openChange` true; only a waiting raise is excepted.
- `readDay(db, { accountId, now }): Promise<{ input: DayInput; decided: boolean } | null>`: null for an account that is closed,
  stopped or not connected; `decided` when the `_day` row exists. `day` is the local day of `now`; `settledThrough` comes from
  `settleHours`; `rules` from `rulesOfDay`.
- `fullDailyMinor` by `fullDaily`; `smallestMinor` from `minDailyUsdCents` by campaign kind, converted, rounded up;
  `minorPerUsdCent` as exact decimal text from the rate and the digits of the currency (`currencyDigits` of `@erp/money`); no
  rate: figures missing. A budget that is unknown or for a lifetime is `dailyMinor: null`, never 0.
- The account's rows where the platform has the level `account` (TikTok), else the sum of its campaigns (Q41.1314, 5).
- `openChange`: any change of the object that is not finished, but a raise waiting for `pace`. `startWaits`: a start waiting for
  `pace`. `pausedByCourse`: the last finished change is a pause with basis `policy`, key `keep_course`.
- `terms` stays null here; TADPS11b fills it.
- Fractions of leads are kept as TADS stores them (4 digits). Figure rows: 28 days at keyword level in pages, at most 60,000; 90
  days at account level.

## Done when

- `readDay` gives `pace.items` every campaign of ours, so that `planBudgets` never meets one without an item (TADPS09.review.md); a test
- `readDay` hands an object with an unfinished pause (sent, unknown or waiting to be sent) as `active: false`; else the last ad can be
  paused a day later (TADP-F3 of autobuild/FINDINGS.md, TADPS08a.review.md); a test over two days with the pause still in flight
- US cents of a stored rule that are not whole do not stop the day: `usdToMinor` throws `RangeError` for them (TADPS07b.review.md); a test
- ten of the day cases written as rows give the same `DayInput` as `dayInput` builds, and `decideDay` the same decisions
- the statements of one account day are counted in a test: at most twelve, each with an index that begins with `tenant_id` (read
  from the plan)
- accounts in Kiritimati, Pago Pago and `UTC` around midnight and the 1st; currencies with 0, 2 and 3 digits
- another account of the tenant and another tenant with the same external ids change no byte
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/read.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS07c` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS07c` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Storing (TADPS10a).

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
