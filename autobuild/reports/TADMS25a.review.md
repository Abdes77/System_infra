# TADMS18e · review

Reviewed in lane 1 on commit `48d67df3de`, uncommitted, by an agent that did not see the work. One fault of the rule was
found and repaired, one hole in the tests was closed, three tests were added. No `save` and no full `pnpm verify` were run.

Final files (sha256): `packages/server/src/advertising/managed/deposit-need.ts` `3117c31e…` (133 lines; the builder's was
`cd98e71d…`), `packages/server/test/advertising/managed/deposit-need.test.ts` `2b4efc05…` (703 lines, 39 tests; the
builder's had 36). The hashes and counts in the builder's report are those of before this review.

Changed after the full run: nothing. The review was made in the lane before it.

## Problems found

1. **`needOf` threw where it must answer null (low; repaired).** For a clock whose day in the account's zone lies after
   the year 9999 (`9999-12-31T23:30:00Z` in Kiritimati, `+010000-01-01T00:00:00Z` anywhere) `localDay` threw a
   `RangeError` out of `needOf`, while `costOf` and the guard answer "unknown" for the same input. A real clock never
   gives such an instant, so nothing could be sent wrongly; the rule of the file is "whatever cannot be known answers
   null". Repair: `lastOfWeek` reads no instant from `Date.UTC(9999, 0, 2)` on, the first instant that no text the guard
   reads can mean (a day up to 9998 with any offset). Test: `a clock or a zone that cannot be read` now has three such
   clocks in three zones, and the last instant the guard does read (`9998-12-31T23:59:59-12:00`, Saturday 2 January 9999
   in Kiritimati) with its need by hand, 1,250 + 7,000. Before the repair the test failed with the `RangeError`; the
   two planted faults "no end of the clock" and "the clock ends a day early" are caught by it.
2. **No test held the settled day to the account's own platform and reading (medium, tests only; closed).** My planted
   fault "the first open day is that of the first account of the input" passed all 36 tests of the builder: every test
   with two accounts had them on one platform, read at one instant. Added `a day is settled by the platform and the
   reading of its own account, whichever comes first` (TikTok and Google in one input, both orders, figures by hand:
   8,650 / 8,750 and 14,000 / 14,100). The fault is caught now.

Added besides, with no fault behind them:
- `a Friday night in Amsterdam, with an end day moved and a campaign made in flight`: the week I worked out on paper
  (below), need and cost.
- property `a campaign without an end day needs what one that ends far away needs`, 400 seeded inputs on all six
  platforms with changes in flight: it holds the brief's sentence "a campaign without an end day is cut too" beyond the
  one case by hand.

Nothing else was changed. The rule file has no cost formula of its own, as the builder says: every figure is the
guard's `worstCase`, and I found no place where it differs from what `packages/ads` promises.

## One week with a change in flight, on paper

TikTok (a day 1.25 budgets, a week from Sunday 7, settled after 48 hours), zone Europe/Amsterdam, now Friday 15 January
2027 23:30 there (22:30 UTC), figures read at 21:00: open from Wednesday the 13th, the 7 days are the 15th to the 21st.
Campaign c: 1,000 a day since the 10th, end day the 18th; read 1,000, 1,200, 1,100 on the 10th to 12th (settled, 3,300)
and 900, 1,250, 400 on the 13th to 15th (2,550). In flight: the end day of c to 10 February; a campaign n of 600 a day
to 1 March, and its start.

- c, week of the 10th: by the day 4 x 1,250 = 5,000 for the 13th to 16th; by the week 7,000 − 3,300 = 3,700; so 3,700.
  The 17th to 21st: 5 x 1,250 = 6,250 (the week would allow 7,000).
- n: the 15th and 16th 2 x 750 = 1,500; the 17th to 21st 5 x 750 = 3,750.
- need = 3,700 + 6,250 + 1,500 + 3,750 − 2,550 = **12,650**.
- cost with 70 spent before: c 3,700 + 3 x 7,000 + 5,000 (7 to 10 February), n 1,500 + 6 x 4,200 + 1,500;
  70 + 3,300 + 29,700 + 28,200 = **61,270**.

The code answers 12,650 and 61,270. The case is in the test file.

## The builder's three points

**1. A running campaign without an end day in a managed account: a known need, no known cost.** Measured: need 8,750,
cost null, `worstCase` null, and the guard refuses a raise there with `no_end_day`.
- Can too much be sent? Not more than `month` and `free` allow, at most 7 days at a time. The account is prepaid, it
  cannot spend more than was put in, and I1 (Q41.1240) does not contain the account's own cost, so I1 holds. What does
  happen: the money the tenant paid goes on, week by week, to a campaign for which the guard has no figure, while the
  guard refuses every raise of that tenant.
- Can a customer be left without money for spending the guard allowed? No; that is what the cut prevents. With null the
  other campaigns of that account, which the guard did allow, would run dry within the week.
- I leave the rule as the brief has it. **TADMS18c must say** that a known `needOf` is no sign that the guard has
  figures for the account, must have this state among its tests, and must decide in words: money goes in (the brief of
  18e), or `costOf` is asked for null as well and nothing goes in. The same campaign in a managed account **without**
  deposits makes `costOf` null and so `free` 0 for the whole tenant; that difference belongs in 18c's brief too.

**2. A settled day that still lowers the need through the platform's week or month.** By hand and measured: three
settled days of 1,250 in the present week leave 7,000 − 3,750 = 3,250 for Wednesday to Saturday, of which 2,800 are
read: 450 for the rest of this week, 6,250 for the five days of the next, need 6,700.
- Can too much be sent? No, it only lowers.
- Can a customer be left without money for spending the guard allowed? Not for spending the guard allowed: the guard's
  own `worstCase` holds the same limit, so it allowed no more. If TikTok passed its week limit without a change of
  budget, the money for the days of the next week is in the account already and the job runs daily and after each
  applied change (Q41.1241), so the gap is filled at the next run. After a change of budget the kernel counts the day
  rule alone at TikTok, and then no settled day lowers anything. The month limit only concerns Google, Microsoft and
  Amazon, which get no deposits.
- The words "figures of a settled day do not lower the need" of the brief hold for what this step takes off; the
  builder's deviation says so correctly. **No brief has to change.** TADMS19b must keep the daily run; a state "the week
  limit is reached on Friday" would be a good case of its tests.

**3. A change in flight under the wrong account.** Measured with accounts a and b: a raise of a's campaign to 4,000
standing under b leaves a's need at 8,750 (right: 35,000) and b's unchanged; a create with its start standing under b
makes b's need 17,500 (right: 8,750) and leaves a's unchanged.
- Can too much be sent? To the wrong account at most the 7 days of the foreign campaign, inside `month` and `free`; I1
  holds, and the rules for money back take it out again.
- Can a customer be left without money for spending the guard allowed? Yes, the right account, until the change is
  confirmed and the campaign is listed; then the next run sees it. The guard reads the same input the same way, so its
  verdict is wrong in the same manner: this is a fault of the input, not of this rule, and it cannot be repaired here.
- **TADMS18c must say**: the input of TADS is used unchanged and the account of a change in flight is the account of
  that change's own row; its test "a change in flight" has two accounts and asserts that only the owner's need grows.

## A campaign that can spend on day three and is not in the need

Inside what the kernel counts as running or in flight I found none. Tried: an end day that is over and moved in flight; a
paused campaign with its start in flight; a create with its start; a campaign with a lifetime budget only; figures of a
campaign that is no longer listed; a raise that works tomorrow; a clock put back over midnight; a month's and a week's
turn inside the 7 days; 400 seeded inputs for each property. Three exist outside it, all for TADMS18c to know:
- **A start in flight named by its plan key, for a campaign the input lists under its own id.** Measured: need 0, where
  the same start named by the id gives 8,750. The kernel counts such a start for the campaign `<account id>/<plan key>`
  only. Whether TADS's builder gives the id once the campaign is listed I could not read: TADS is not in `main`.
- A campaign that is made and not started, or paused: it counts 0 until its start is in flight (the builder's test
  `made(FAR)`), so money follows at the run after `advertising.change.applied`, not before.
- A change under the wrong account, point 3.

## What TADMS18c must know

1. `needOf` is known for a managed account with a running campaign without an end day, `costOf` is null for it
   (point 1). Decide and test it.
2. A start in flight of a campaign that is already listed must carry the campaign's id as `items` has it; a test with
   TADS's builder: create done, start in flight, the need is that of the running campaign.
3. A change in flight counts only for the account its row names (point 3); test with two accounts.
4. The need is "what can still come, less what was read on open days". It is right against a balance that was read
   **not before the figures** (`figuresReadAt`). Q41.1241 reads the balance at most 10 minutes before the claim, so at
   most 10 minutes of spending can be taken off twice; a balance kept longer than the figures would make the amount too
   low by all that was spent between.
5. `needOf` and `costOf` each work out every account of the input, so asking both for each of n accounts costs n x n
   accounts. Fine for a handful; `moneyFacts` should not call them in a loop over many tenants inside one transaction
   without measuring.
6. Both answer null, never 0, when the guard cannot read the account (also: `from` after the first of the month, one id
   twice, a clock outside 1970 to 9998). `costOf` throws only for a `bookedMinor` that is no safe whole number.

## Planted faults

20 of my own, none of the builder's 38, each in a copy of the rule with a copy of the final test beside it below
`.tmp/rv/m/`; the real file was only read (its sha256 was the same before and after), the copies are deleted, and a
search of the real file for the planted texts finds nothing. The unchanged control passes. On the builder's 36 tests
14 of the first 15 were caught and one missed (problem 2); on the final files all 20 are caught:

| Fault | Caught by |
| --- | --- |
| every end day becomes the 7th, earlier ones too | 11 tests, first `an end day that is over` |
| a paused campaign keeps its end day | 2 properties |
| only a campaign without an end day is cut | 14 tests |
| the first open day is that of the first account | the new test of problem 2 (missed before) |
| what was read on open days counts for listed campaigns only | 4 tests |
| the day `from` counts as before it | 3 tests, the 300 inputs first |
| the 7 days begin at the reading, not at now | 4 tests |
| the next day begins in UTC | 2 tests |
| the figures of the first account that has any | 6 tests |
| cost: what was read on open days twice | 9 tests |
| an account that is not there needs 0 | 1 test |
| the 7 days in the zone of the first account | 1 test |
| a campaign without an end day in a managed account: unknown | 3 tests |
| an end day moved in flight is cut only when it had one before | 1 property |
| a campaign without an end day runs a day longer | 3 tests |
| a change in flight of another account counts for this one | 3 tests |
| never read: settled as if read now | 2 tests |
| no end of the clock | 1 test (problem 1) |
| the clock ends a day early | 1 test (problem 1) |
| other platforms settle a day later | 5 tests |

## Followed into `packages/ads`

- `worstCase` (`funds.ts`) → `accountCosts` → `accountCost`, `readAccount`, `itemCost`, `openPart`, `bound` and its three
  branches (`spend.ts`): `untilEndMinor` is, per campaign and per week or month, the higher of what was read on its open
  days and the most they can cost, so it is never below what `needOf` takes off, and the floor at 0 never works.
- `firstOpen` of `spend.ts` against `firstOpenDay` here: the same day in a comparison of my own with the kernel's
  `accountCost`, 532,494 inputs around 14,013 changes of a clock near midnight in all 418 zones from 1975 to 2035, and
  40,000 random instants from 1972 to 2037 on all six platforms; no difference. On the final file the smaller form ran
  again (clock changes that cross midnight, 4,000 random instants), no difference.
- `statesOf` and `allItems`: a change in flight is matched by its account id and the item's id; a create counts as a
  paused campaign; `create_ad_group` has an end day that the kernel does not read, so leaving it uncut changes nothing.
- `isTimeZone` is the same function in the kernel's calendar and here, so no zone is read by one and refused by the other.

Rule 7: nothing is copied; both files are own code, no row for `THIRD_PARTY.md` is due. No frozen contract file changed.

## Not as it should have been, in this review

- My first run of the tests waited 47 minutes behind a full run of another lane and was stopped by the time limit of the
  background call before it ran; I started it again.
- My first comparison of the zones ran 438 s, far over the minute a script of mine may take: I had counted every change
  of a clock within two hours of midnight. Its own limit of 120 s marked it failed although every comparison had agreed;
  the smaller form took 47 s and 94 s.

Lines for docs/DECISIONS.md:
- TADMS18e review: `needOf` answers null, and no longer throws, for a clock after the year 9998, which the guard does not read either; the bound in `lastOfWeek` is the first instant that no text the guard reads can mean.
- TADMS18e review: a campaign without an end day in a managed account keeps its known need of 7 days, as the brief says; whether money goes in while the guard has no figures for that account is decided in TADMS18c.

Lines for autobuild/FINDINGS.md:
- TADMS18e review (low, repaired): `needOf` threw a `RangeError` for a clock whose day in the account's zone is after the year 9999; it answers null now, with a test.
- TADMS18e review (medium, tests, repaired): no test held the first open day to the account's own platform and reading; a planted fault passed all 36 tests. One test added.
- TADMS18e review (note, medium, for TADMS18c): a start in flight that names its campaign by plan key counts for nothing once the input lists that campaign under its own id (need 0, by id 8,750); test with TADS's builder that such a start carries the id.
- TADMS18e review (note, low, for TADMS18c): the need is right against a balance read not before the figures; and a change in flight counts only for the account its row names (under the wrong one: need 8,750 where 35,000 is right).

Ran:
- `lane.sh run 1 node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-need.test.ts`: on the builder's files exit 0, 36 passed; on the final files exit 0, `Tests 39 passed (39)`, `tadm-checks tests: ok`
- `lane.sh run 1 node autobuild/steps/tadm-checks.mjs needs tadk`, `apart` (63 files read), `contract` (5 copies), `scope TADMS18e`, `report TADMS18e 'Rule 14:' 'Provides:'`: exit 0 each, on the final files
- `flock /var/tmp/tadm-lanes/lock/phases lane.sh run 1 autobuild/steps/phases.sh`: typecheck, lint, check exit 0 each, twice, the second time on the final files
- `pnpm exec vitest run packages/server/test/advertising/managed/deposit-need.test.ts -t "a clock or a zone"` before the repair: 1 failed, `RangeError: year 10000 is outside 0001 to 9999`; after it the whole file: 39 passed
- `pnpm exec biome check --write` on the two files: no fixes applied
- planted faults (`python3 .tmp/rv/faults.py`, three times): 14 of 15 caught on the builder's tests, 18 of 18 after the new tests, 20 of 20 on the final files; control passes each time
- scratch tests below `.tmp/rv/` (deleted): the zones against the kernel (see above), my week on paper, and the probes whose figures stand in this report
- not run: `save`, a full `pnpm verify`, `verified` (it needs the full run, which is the orchestrator's)

Read:
- `autobuild/steps/TADMS18e.md`, `autobuild/steps/TADM-contract.md` parts 1, 2, 3, 4, 6.29, 7 (deposit-need, deposit-amount), 8; `autobuild/steps/TADMS18c.md`, `autobuild/steps/TADMS19b.md`; Q41.1240 and Q41.1241 in `autobuild/specs/TADM/SPEC.md`; the step's entry in `autobuild/plan.json`
- `autobuild/reports/TADMS18e.md`
- `packages/server/src/advertising/managed/deposit-need.ts`, `packages/server/test/advertising/managed/deposit-need.test.ts` (whole)
- `packages/ads/src/funds.ts`, `spend.ts`, `change.ts`, `item.ts`, `calendar.ts` (whole); `guard.ts` (types, `named`, `isOn`, `openLedger`, `worstCaseOf`, `guardChanges`); `capabilities.ts` (the spend rules); `index.ts`, `model.ts` (`AccountOrigin`)
- `packages/money/src/fiscal.ts` (`isTimeZone`, `localDay`, `dayText`), `packages/formula/src/values/dates.ts` (`addDays`, `fromLocal`), `packages/server/src/advertising/managed/deposit-amount.ts` (`big`, `max`), `look-times.ts` (`HOUR_MS`)
- `autobuild/steps/tadm-checks.mjs` (`tests`, `apart`, `needs`, `scope`, `contract`, `report`, `verified`), `autobuild/steps/lane.sh`, `autobuild/steps/phases.sh`, `vitest.config.ts` (what it includes)

# TADMS25a · review

Reviewed in lane 3 (`/var/tmp/tadm-lanes/3`), uncommitted, by an agent that did not see the work. The builder's five test files passed
as they were (149 tests). Two faults about money were found in `judgeInvoice` and mended, each with tests; four planted faults that no
test of the builder caught got a test. `tasks.ts`, `ads-task-rules.ts` and the alert's text are unchanged. No frozen contract file
changed. Nothing was copied from elsewhere (rule 7): no row for `THIRD_PARTY.md`.

Changed after the full run: nothing. The review was made in the lane before it.

## Problems found

1. **MUST, money: an invoice 2 % above what the customer was booked was `ok`** (mended, `invoice-rules.ts`).
   The rule compared media with what was counted and the ledger with what was counted, each by 1 %, and never media with the ledger.
   101.00 invoiced, 100.00 counted, 99.00 booked: every comparison fitted, and we paid 2.00 more than the customer was booked. With
   1 % more of tax beside it that is the 3 % of the brief's section "Review": 101.00 before tax, 20.20 of tax where 19 % is usual,
   99.00 booked was `ok`. Q41.1262 asks that each line is compared with the ledger by the rule of `funds.compare`, and TADM2's
   Q41.1291 that the media and the ledger are held together.
   - Now a third comparison: media against the ledger, by 1 % of the invoice's media (the rule of `funds.compare`), made where the
     line itself fits the figures. Reason `ledger`. With a ledger that equals the figures it never says more than `more` and `less`
     do, so no reason is named twice and the text of `ledger` stays true.
   - Behind an expected range the same 2 % was still hidden (101.00 invoiced, a fee from 0 to 1.00 expected, 99.00 booked): found by a
     second reading of the rule in plain numbers, run against `judgeInvoice` over 2,136,960 lines. Where only some fee of the range
     sets media and ledger apart, the line is `surcharge_unsure`: the fee has to be named before it can fit.
   - Tests: `an invoice above the figures and a ledger below them do not add up to 2 %` (at 1 % of the invoice and one unit above, both
     ways, beside a fee and tax, with a range: every fee, some fee, none), and the seeded
     `no line fits that 1 % of the invoice or 1 % of the count calls wrong` (3,000 lines; `ok` exactly when the three comparisons fit,
     548 fit and 2,452 do not).
2. **SHOULD, money (small), the brief: the tolerance was 1 % of what was counted, on both sides** (mended; not named under the
   builder's "Deviations"). The brief says 1 % of media, as `funds.compare`. 99.00 invoiced against 100.00 counted was `ok`, and
   `funds.compare` calls that line wrong (1.00 is more than 1 % of 99.00); the brief's "104.00 with 5.00 expected: -1.00" stands in its
   list of differences and was `ok` too. Now the two may lie 1 % of the **smaller** of them apart, rounded down: where the media is
   less, 1 % of the media; where it is more, 1 % of what was counted, as the builder had it. Nothing that fitted on the side that costs
   us money fits more easily now, and no line fits that either reading of "1 % of media" calls a difference.
   - Three assertions of the builder changed, each to the stricter answer: `1.00 less than with the fee` (104.00 with 5.00 expected)
     and 99.00 against 100.00 are `less` now, with new rows at 0.99 below that still fit; in M5-19 the named fees that make the third
     line good are 2.00 to 3.99 (was 4.00). One row more: a range whose lowest end lies below 1 % of its own media is unsure.
3. **SHOULD, honest tests: four of 64 faults planted in the builder's code passed every test** (tests added; no code changed):
   - a month with a text before it (`Bakery 2027-02`) was taken as `month` of a task once the pattern lost its start: row
     `a name before a month` in `tasks.test.ts`;
   - an accepted rate of 0 treated as no rate, and so the 1 % of tax beside a rate of 0, had no test: one line in
     `another rate than the accepted one is unusual`;
   - a tolerance on an amount below 0 (1 % of 100.00 taken back): one assertion in `money invoiced and nothing counted`;
   - the alert's title emptied (it is the subject of the mail): three assertions in `have a text of their own`.
   One fault in the code of point 1 passed too (a ledger above the line with some fee of a range): the last block of the new test.
4. **Notes for other steps** (nothing to mend here; the lines stand below): TADY's alarm of the same name; one task for each account
   and not for each month; where `knownTaxBp` comes from; the edge at which this rule is stricter than `funds.compare`; many mails at
   once.

## The builder's choices, judged

Asked of each: can a line that costs us money be `ok`, and can the alarm end or repeat wrongly?

- **Nothing known of the fee is never `ok`**, with a name (even 0: `surcharge_unknown`) or without (`surcharge_unsure`): kept. It
  costs nothing. Its price is an alarm that no entry can end: while `expected` is null for an account, staff can only end the task by
  hand. So `expectedOf` must answer 0 and 0 wherever no fee can be (see the lines for TADM2).
- **0 counted, 0 invoiced, 0 booked is `ok`**; `not_counted` is `counted: null`: kept. Any amount invoiced against 0 counted is `more`.
- **Tax off by less than one minor unit is rounding**: kept and tested at 0.03; a whole unit off is planted and caught.
- **`unexplainedMinor` null beside `currency`**: kept. `brokenInvoice` of `packages/api-contract-admin/src/advertising/managed.ts`
  (TADMS26a) refuses a number there.
- **`mediaMinor` of an unnamed fee when exactly one amount was expected**: kept. For a line that is `less` because that fee is missing,
  `ourCostMinor` then holds a fee we may not have paid; the line is not `ok`, so staff see it.
- **As far one way as the other: the end above 0**: kept, planted both ways.
- **`RangeError`** for a fee above the line, an amount below 0, a turned range: kept; the caller checks first.
- **1 % of what was counted**: changed, point 2.
- The alarm itself: one alert for each open task by the task's id, critical, ids only, also without a tenant; it ends with the task;
  a task put again while open raises `count` and sends no second mail. All shown by tests against the database and by ten planted
  faults. It cannot end or repeat wrongly by this step's code; whether it ends too early is decided by who ends the task (TADMS25b).

**The alert, read as the person who gets it.** The mail says what is wrong, why it matters (we may pay for advertising nobody paid
for, or a customer may spend twice), the task to open, what to look for (the line as entered, a country fee, tax), that fee and tax
are never booked to the customer, and that nothing was corrected by itself. It names neither account nor month, as the rule of ids
only asks; the task does (`subject`, `params.month`; TADMS26b shows both). It does not say what ends it: the task's own text does
(TADMS26a). `docs/RUNBOOK.md` has no entry for it yet (the builder's line for TADMS33).

## What TADMS25b must know

- `judgeInvoice` is `ok` only when: `counted` is there, complete and in the line's currency; `ledger` is there and in the line's
  currency; `expected` is known (0 and 0 where no fee can be); the fee, when named, lies within what was expected; media, counted and
  ledger fit each other in all three pairs; and the tax fits `knownTaxBp` (null: the tax must be 0).
- **Three comparisons**, none widening another: media and counted, 1 % of the smaller; ledger and counted, 1 % of counted; media and
  ledger, 1 % of the media (reason `ledger`, or `surcharge_unsure` while a range leaves it open). The stand-in ledger needs cases
  where counted and booked differ by less than 1 % and the invoice lies on the other side.
- It **throws** `RangeError` for a fraction or an unsafe number, an invoiced amount, fee, tax, expected fee or rate below 0, a fee
  above the invoiced amount and a lowest expected fee above the highest. Check before the call and answer for that line; one bad
  line must not fail the other 499. `counted.minor` and `ledger.minor` may be below 0.
- `knownTaxBp` is a whole number of basis points of `invoicedMinor` (fee included). Round it; a line of 0 invoiced has no rate.
  **Take it from lines that staff accepted, not from lines that were `ok`**: see the line for `autobuild/FINDINGS.md`.
- `why` has its reasons in a fixed order (currency, not_counted or incomplete, more, less, the fee, ledger or not_booked,
  tax_unusual). With `currency` in it `unexplainedMinor` is null; store `counted_minor` and `ledger_minor` as null then too.
  `mediaMinor` is null while the fee is not certain, and `ourCostMinor` is then the tax alone: sums leave such lines out and say so.
- **The task**: `putAdsTask({ code: 'invoice_mismatch', subject: externalId, params: { month }, tenantId or null, … })`. `month` is
  not enforced by `tasks.ts`: always give it, never `params: null` for a new task. A subject that is not 1 to 30 digits throws.
  One task for each account, not for each month: end it only when no line of that account, in any month, is still not `ok`, and
  keep in `month` a month that is not. Never end it and put it again in one comparison: that is a second critical mail for nothing.
  While it is open, a second month that does not fit sends no mail.
- A line compared before the month is settled is `incomplete` and stays so: nothing here compares it again.
- The alert needs nothing from 25b: it follows the open tasks of code `invoice_mismatch` within 300 s.

## Lines for docs/DECISIONS.md:

- TADMS25a review: the media of an invoice line and what was counted may lie 1 % of the smaller of the two apart, rounded down (built: 1 % of what was counted). 99.00 invoiced against 100.00 counted is `less`, as it is wrong by the rule of `funds.compare` that Q41.1262 names (1 % of the invoice); 101.00 against 100.00 fits and 101.01 does not, as built. No line fits that either reading of "1 % of media" calls a difference.
- TADMS25a review: `judgeInvoice` compares the media with the ledger too, by 1 % of the invoice's media, where the line itself fits the figures (reason `ledger`; `surcharge_unsure` while only some fee of an expected range sets the two apart). Before, 101.00 invoiced, 100.00 counted and 99.00 booked fitted, each by its own 1 %, and we paid 2 % more than the customer was booked.

## Lines for autobuild/FINDINGS.md:

- TADMS25a review (open, money; for TADM2, Q41.1295, and the chain session): TADY's alarm code `invoice_mismatch` (a customer's Stripe invoice that does not fit its charge) has the name of this task, which since TADMS25a is about a platform's invoice, wants the platform's account id as subject and raises the alert `ads_invoice_mismatch`. Put as this task by `connectAdsTasks()` it is refused for want of a subject, and because a listener never fails its caller nobody hears of it; with a subject, staff read the wrong text and get the wrong critical mail. It needs a task code and a text of its own; the name is the chain session's to give (contract section 6, point 29).
- TADMS25a review (open, money; for TADMS25b): the builder's finding on the month holds (one task for each account: a March that fits must not end the alarm of a February that does not). Besides: while the task is open, a second month of the account that does not fit raises `count`, replaces `month` and sends no mail; and a task ended and put again in one comparison sends a second critical mail. End only when no line of the account is still not `ok`, never end and put again, and keep in `month` a month that is not `ok`.
- TADMS25a review (open, money, low; for TADMS25b and TADM2): the builder's finding on `knownTaxBp` holds, and it is wider than a creep: a line that is `ok` without tax gives the rate 0, and beside a rate of 0 a tax of up to 1 % of the invoice fits, so tax passes on an account whose rate nobody ever accepted, and a point more each month after it. Take the rate from accepted lines only; null until then.
- TADMS25a review (open, low; for TADM2, Q41.1291): `judgeInvoice` never fits a line that `funds.compare` calls wrong, and is stricter than it by at most one unit in ten thousand where the invoice is above the ledger (101.01 against 100.00 is `more` here and right there). The test over 500 lines holds the two together as "never `ok` where the other says wrong, and the same but at that edge", unless the chain session decides for 1 % of the invoice on both sides.
- TADMS25a review (open, low; for TADM2): one critical mail for each task. A month put in with the same mistake in every line, or `expectedOf` null for a whole platform, opens up to 500 tasks and as many mails within five minutes; and while `expected` is null no line of that account can be `ok`, with a named fee or without. `expectedOf` answers 0 and 0 wherever no fee can be, and null only where nothing is known.

## Ran:

All through `/home/user/System_infra/autobuild/steps/lane.sh run 3`, on 30 December 2026. A full run of lane 6 held the machine for
the first 45 minutes; the commands waited for it.

- The builder's work as it was: `node autobuild/steps/tadm-checks.mjs tests` with the five files of the plan: exit 0, 149 passed.
- On the final files: the same command: exit 0, 5 files, 155 passed (the two seeded tests take 359 ms and 44 ms).
- On the final files: `node autobuild/steps/tadm-checks.mjs needs tadh`, `apart` (67 files read), `contract` (5 copies),
  `attacks --step TADMS25a` (asked for 3), `scope TADMS25a`: each exit 0.
- On the final files: `flock /var/tmp/tadm-lanes/lock/phases … lane.sh run 3 autobuild/steps/phases.sh`: typecheck exit 0, lint exit
  0, check exit 0. `pnpm exec biome check` on the four files I changed: exit 0.
- Not run, as the rules say: `save`, a full `pnpm verify`.
- **Planted faults**, one at a time by `.tmp/review/plant.mjs`, each with a run of the test file concerned, the file put back after
  each: 49 in `invoice-rules.ts` (44 in what the builder wrote and what I changed of it, then all 49 again on the final file), 10 in
  `tasks.ts`, 8 in `ads-task-rules.ts`, 2 in the alert's text. Not caught at first: the five of points 3; after the added tests all
  69 are caught. Among them: 1 % of the larger amount, of the count alone and of the media alone; more judged with the lowest fee
  and less with the highest; a range open only when both ends are off; the nearer end called unexplained; media and ledger not
  compared, one way only, with the fee in the base; the ledger against 1 % of itself; tax within 2 %, a whole unit off, measured on
  the media, without an accepted rate; a fee above the highest or below the lowest taken; a named 0 read as no name; one currency
  checked only; incomplete or missing figures taken; our cost without the tax or the fee; 1 % rounded up; `ok` beside
  `surcharge_unsure`; a month 00, with text before or after it, as any text, as a count; the task without the account, by our own
  id, without a month, not for staff to end; the alert as a warning, of another task, out of the list, one for all tasks, for ended
  tasks, without the tasks that have no tenant, with the account in it, once an hour, without the task's id, without a title.
  **None is left**: after the last run `sha256sum -c` gives `OK` for the four source files against the sums taken before the first
  plant (`tasks.ts`, `ads-task-rules.ts` and `locales/en.json` have the builder's sums; `invoice-rules.ts` is `5266241613a09ecb…`).
- **A second reading of the rule** in plain numbers (`.tmp/review/hide.mts`), against `judgeInvoice` over 2,136,960 lines around
  100.00 (every pairing of 7 expectations, 8 named fees, 10 ledgers, 3 taxes, 3 rates, 4 kinds of count, 2 currencies): the first run
  found the range of point 1; the last one finds nothing, and the most that media lies above the ledger in a line that fits is 1.00
  of 100.00. The same script hides 3 % of a month in 19 ways (in the media, behind an expected fee, a fee named too high, a range,
  an unknown fee, the tax with and without a rate, a third each in media, tax and ledger, half in media and half in the ledger, the
  ledger alone, each currency, a currency written small, no count, an incomplete count, no ledger, no expectation): none is `ok`.
  Two ways stay open by the brief's own rule and cannot be closed here: a fee that staff name though the invoice does not, within
  what was expected; and too much media that is exactly as large as an expected fee the invoice does not name.

## Read:

- `autobuild/steps/TADMS25a.md`; `autobuild/steps/TADM-contract.md` parts 1 to 5, 6.16, 6.29, 6.30, 7 (`invoice-rules`), 8;
  Q41.1262, Q41.1260, Q41.1202; `docs/DECISIONS.md`, the line of chain E on fees and tax; `autobuild/reports/TADMS25a.md`;
  `autobuild/reports/TADMS20d.review.md` (the form of a review).
- The work: `git status --short`, `git diff HEAD`, and in full `invoice-rules.ts`, `invoice-rules.test.ts`, `tasks.ts`,
  `ads-task-rules.ts`, the three cases M5-19 to M5-21.
- Followed to its readers: `big`, `num`, `abs`, `max`, `min` of `managed/deposit-amount.ts`; every place that names
  `invoice_mismatch` or reads a task's subject or params: `managed/links.ts`, `managed/locales/en.json` (the task's text and the
  texts of the eleven reasons), `packages/server-admin/src/advertising/views.ts` (`accountOf`),
  `packages/api-contract-admin/src/advertising/managed.ts` (`invoiceShape`, `brokenInvoice`, `INVOICE_WHY`),
  `packages/server-admin/src/fleet/text.ts` (`alertText`), the tests `ads-task-rules.test.ts`, `alert-rules.test.ts` (both folders),
  `tasks.test.ts`; `docs/RUNBOOK.md` for the alerts' entries.
- For what follows: `autobuild/steps/TADMS25b.md`, `TADMS25.md`, `TADMS26b.md` (the member `month`); `autobuild/specs/TADM2/SPEC.md`
  Q41.1290 to Q41.1296; `autobuild/specs/TADY/SPEC.md` Q41.512 and `funds.compare`; on the branch `origin/claude/final-build-tady-c`,
  reading only, the comparison of the ledger in `packages/server/src/advertising/funds/staff.ts` (its 1 % is of the invoice) and the
  alarm codes of `funds/alarm.ts`. Nothing of TADY or TADS is named, imported or copied in the code (`apart` passes).
- `autobuild/steps/tadm-checks.mjs` (`tests`, `apart`, `scope`, `verified`), `autobuild/steps/lane.sh`, `autobuild/steps/phases.sh`.
