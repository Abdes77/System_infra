STATUS: DONE

This step holds two small ones of one package, built and reviewed apart and closed with one full run (order 1031, point 2): TADMS18e, TADMS25a.

# Part TADMS18e

Built in lane 1 on commit `48d67df3de`, uncommitted. No `save` and no full `pnpm verify`, as the lane's rule says: they are the orchestrator's.

## What is built

- `packages/server/src/advertising/managed/deposit-need.ts` (new, 130 lines): `needOf` and `costOf`. Both ask the guard's own `worstCase`; the file has no cost
  formula. `needOf` asks it for a copy in which every end day of that account, also in `inFlight`, is cut to the 7th day in the account's zone.
  `firstOpenDay` is the one place that says which day is settled.
- `packages/server/test/advertising/managed/deposit-need.test.ts` (new, 621 lines, 36 tests).

Final files, the same before and after the runs below: `cd98e71d…` (rule), `5b8d3aaa…` (test), sha256.

## Done when

All commands ran through `lane.sh run 1` on 30 December 2026 on the final files.

| Command | Result |
| --- | --- |
| `node autobuild/steps/tadm-checks.mjs needs tadk` | exit 0, `tadm-checks needs: ok` |
| `node autobuild/steps/tadm-checks.mjs apart` | exit 0, `apart: 63 files read`, ok |
| `node autobuild/steps/tadm-checks.mjs contract` | exit 0, `contract: 5 copies`, ok |
| `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/deposit-need.test.ts` | exit 0, `Tests 36 passed (36)`, the slowest test 0.8 s |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (by `phases.sh`, under the lock) | exit 0 each |
| `node autobuild/steps/tadm-checks.mjs scope TADMS18e` | exit 0, `tadm-checks scope: ok` |

Where each item is tested, all in `deposit-need.test.ts`:
- Month's turn: `the turn of a month inside the 7 days`. End day on the 6th, 7th and 8th day: `an end day %s` (also over, today, missing). Budget raised, end
  day moved, campaign made: the block `what is in flight`. Paused: `a paused campaign costs what may still be reported, ...`. Kiritimati and Pago Pago:
  `two accounts at one instant, each in the days of its zone`.
- Figures of today and of a settled day: the block `what was read` (to the millisecond, New York, a reading of after now, no reading, a day before `from`).
  Unknown budget and account that is not there: the block `one unknown figure makes the answer unknown`.
- 300 seeded inputs against `fundsNeededMinor` of `guardChanges`: `the cost of an account alone in its input is the funds the guard needs`; more than 200 of
  them must be known.
- Properties, 400 seeded inputs each: need never above the cost without what was spent; equal to it when all ends within the 7 days; a later end day never lowers
  either; the input is the same afterwards. Every input of the file is also deeply frozen.
- Attack cases: the block `another account` (foreign campaigns, figures and changes; ids swapped in flight; the start of one account's campaign under the
  other's id), `a figure of 10^15 anywhere`, `a sum beyond the safe integers ...`, `a text that is no day is not cut into one`.

One week on paper (TikTok, a day 1.25 budgets, a week 7, budget 1,000, Wednesday 13 January, figures read at 12:00, so open from the 11th): this week the 11th to the
16th at most 7,500, by the week 7,000 less the 900 of the settled 10th = 6,100; the 17th to the 19th 3,750; less the 2,100 read since the 11th: need 7,750.
With a raise to 2,000 in flight only the day limits hold: 7 x 2,500 = 17,500.

Planted faults: 38 different ones, each in a copy of the rule with a copy of the test beside it below `.tmp/`, so the real file was never changed (its sha256 was compared).
All 38 were caught, the unchanged control passed; the copies are deleted. They cover the length of the week and its zone, each kind of cut, the cut of the wrong
account, `inFlight` left out, the settled day (hours, zone, reading after now, never read, clock put back), what is taken off the need, each part of the cost,
`bookedMinor`, unknown as 0, and the sum beyond the safe integers.

Rule 14: not a generic step. Used: `worstCase` and `CAPABILITIES` of `@erp/ads`; `localDay`, `isTimeZone` of `@erp/money`; `addDays`, `fromLocal` of `@erp/formula/dates`; `big`, `max` of `deposit-amount.ts`; `HOUR_MS` of `look-times.ts`. Nothing copied, no new package.

Deviations:
- "Figures of a settled day do not lower the need" holds as far as this step takes figures off. A settled day of the present platform week or month can still lower
  `untilEndMinor` itself, because the guard counts the platform's limit for that week or month (900 of the 10th in the example above). That is the kernel's rule and right.
- A managed account with a running campaign without an end day has a known need (the brief: such a campaign is cut too), while its `costOf` is null, because `worstCase`
  is null for it. "Null when `worstCase` is null" is therefore read as: of the cut input. No money follows from it when the cost of that account enters `freeMinor`; see "For the next steps".
- `costOf` answers null, and does not throw, when the sum passes the safe integers, as `fundsNeeded` of the guard says unknown. A `bookedMinor` that is no safe whole number throws, as in `deposit-amount.ts`.
- The property "need never above cost" is tested on managed accounts, the only ones whose deposits this track makes.

Also changed: none

Provides: `packages/server/src/advertising/managed/deposit-need.ts`: `needOf(input: Omit<GuardInput, 'changes' | 'approved'>, accountId: string): number | null`; `costOf(input: Omit<GuardInput, 'changes' | 'approved'>, accountId: string, bookedMinor: number): number | null`

For the next steps:
- TADMS18c: a running campaign without an end day in an account **with** deposits of its own list does not make `needOf` null, and `cost(b)` is only asked of accounts without
  deposits. If nothing shall be sent to such an account, ask `costOf` for null as well.
- `inFlight` is matched by `accountId` and object id together: a change under the wrong account's id counts for neither, so the builder of the input must give the account that owns the campaign.

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS18e: `needOf` cuts a campaign without an end day to the 7th day too, so a managed account with one has a known need and an unknown cost; `costOf` answers null for a sum beyond the safe integers and throws for a `bookedMinor` that is no safe whole number.
- TADMS18e: the first day that is not settled is worked out in `firstOpenDay` of `deposit-need.ts` as the guard does it, a clock put back over midnight included; 300 seeded inputs and one such night hold it to `fundsNeededMinor` and to the figure by hand.

Lines for autobuild/FINDINGS.md:
- TADMS18e (note, low; for TADMS18c): `needOf` is known for a managed account whose running campaign has no end day, although the guard has no cost for it; decide there whether money goes in.

# Part TADMS25a

Built in lane 3 on the reviewed TADMS18d and TADMS20d, uncommitted. No `save` and no full `pnpm verify`, as the lane's rule says: they are the orchestrator's.

## What is built

- `packages/server/src/advertising/managed/invoice-rules.ts` (new): `judgeInvoice`, pure, with the types of contract section 7.
- `packages/server/src/advertising/managed/tasks.ts`: `invoice_mismatch` has the external id as subject and the param `month`, a new closed form (`YYYY-MM`).
- `packages/server-admin/src/fleet/ads-task-rules.ts`: the alert rule `ads_invoice_mismatch`, critical, one alert for each open task, ids only; its text is in `locales/en.json`.
  `alert-rules.ts` needed no change: it spreads `ADS_TASK_RULES`.
- Attack cases M5-19, M5-20 and M5-21.

## Done when

All commands ran as `lane.sh run 3 <command>` on 30 December 2026 on the final files.

| Command | Result |
| --- | --- |
| `node autobuild/steps/tadm-checks.mjs tests` with the five files of the plan | exit 0, 5 files, `Tests 149 passed (149)` |
| `node autobuild/steps/tadm-checks.mjs needs tadh` | exit 0 |
| `node autobuild/steps/tadm-checks.mjs apart` | exit 0, `apart: 67 files read` |
| `node autobuild/steps/tadm-checks.mjs contract` | exit 0, `contract: 5 copies` |
| `node autobuild/steps/tadm-checks.mjs attacks --step TADMS25a` | exit 0, `asked for 3` |
| `autobuild/steps/phases.sh` (typecheck, lint, check) under the lock `phases` | each exit 0 |
| `node autobuild/steps/tadm-checks.mjs scope TADMS25a` | exit 0 (on a draft of this report, with the same code files) |

Where each item is tested (`invoice-rules.test.ts` unless another file is named):

- **The amounts of the brief**: the table in `media and the fee`, 31 lines. For each one a known rate of tax changes nothing but `ourCostMinor`. 40.00 of tax where 19.00
  is usual: `another rate than the accepted one is unusual`. 104.00 with 5.00 expected is -1.00, which is exactly 1 %, so it is `ok`; 103.99 is `less`.
- **`a difference never hides behind an expected fee`**: 5,000 seeded lines. Each is `ok` as it is, and not `ok` with a difference planted in the media (fee named, exactly
  expected, within a range, or unknown), moved into the fee, put on the tax, or in the ledger. In a range, `unexplainedMinor` is never smaller than what was planted.
- **Zero invoiced, nothing counted, no decimals, another currency, incomplete figures**: a test for each in `media and the fee`.
- **`the ledger that differs raises the alarm`**: 90.00, 99.00 and 98.99 booked. The alert fires once for each open task, for one without a tenant too, and ends with the task:
  `packages/server-admin/test/fleet/ads-task-rules.test.ts`. Two accounts of one customer are two alerts and two mails.
- **Attack cases**: M5-19 and M5-20 here, M5-21 in `tasks.test.ts`.

## Planted faults

55 different faults, one at a time, each with a run of the test file concerned: 47 in `invoice-rules.ts`, 4 in `tasks.ts`, 3 in `ads-task-rules.ts`, 1 in the alert's text.
53 were caught at once. Two were not: amounts of two currencies compared with each other, for the line and for the ledger. In both the verdict was already not `ok`
(`currency`), but it would have named a false difference beside it. Two assertions were added, and both faults are caught now.
None is left: after the last run the four source files have the sha256 they had before the first.

Rule 14: nothing generic is built here, so nothing was searched. Used what exists: `big`, `num`, `abs` and `max` of `deposit-amount.ts`, the task list, the alert engine (`defineAlertRule`), `fast-check` (installed). Nothing copied, no package added.

Deviations: choices where the brief leaves room
- **Nothing known of the fee is never `ok`**, also when the invoice equals what we counted: a fee in it would hide media that is missing. Without a name: `surcharge_unsure`, `unexplainedMinor` null. With a name, even 0: `surcharge_unknown`.
- **0 counted, 0 invoiced, 0 booked, all complete is `ok`.** I read "nothing counted" as `counted: null` (`not_counted`), as the text of that code does.
- **Tax that differs by less than one minor unit is no other rate**, although that may be more than 1 % of a tiny line: of 0.03 the tax can only be 0.00 or 0.01. Else such a line would raise the alarm for good.
- With `currency` in `why`, `unexplainedMinor` is null, also when only the ledger has the other currency: the shape of TADMS26a refuses a number there. `more` and `less` are still named when line and count can be compared.
- `mediaMinor` of an unnamed fee is known when exactly one amount was expected; `ourCostMinor` then holds that fee, else the tax alone.
- As far one way as the other (a range): the positive end, what we may have paid too much.
- A fee above the invoiced amount, an amount below 0 (but `counted` and `ledger`) and a lowest expected fee above the highest throw a `RangeError`.
- At the start I ran `tadm-checks.mjs part` and `req` (they only print text) without `lane.sh`, while a full run of lane 7 was going. Everything else went through it.

Also changed: none

Provides: packages/server/src/advertising/managed/invoice-rules.ts (`judgeInvoice(input: InvoiceInput): InvoiceVerdict`, types `InvoiceInput`, `InvoiceVerdict`, `InvoiceWhy`), packages/server/src/advertising/managed/tasks.ts (`invoice_mismatch` with subject = external id and params `{ month }`; `TaskParamKind` has `'month'`), packages/server-admin/src/fleet/ads-task-rules.ts (`ADS_INVOICE_MISMATCH_RULE`)

Skipped: none. The full `pnpm verify` and the line for it are the orchestrator's.

Lines for docs/DECISIONS.md:
- TADMS25a: a line of an invoice is never `ok` while nothing is known of the country fee to expect, also when it equals what was counted: a fee in it would hide media that is missing (`surcharge_unsure` without a name, `surcharge_unknown` with one, even 0).
- TADMS25a: a month with 0 counted, 0 invoiced and 0 booked, all complete, fits; `not_counted` means that the figures are not known.
- TADMS25a: tax that differs from the accepted rate by less than one minor unit is rounding, no other rate.
- TADMS25a: `unexplainedMinor` is null whenever `currency` is among the reasons, as the shape `invoiceRow` of TADMS26a asks.
- TADMS25a: a task has a new form of param, `month` (`YYYY-MM`), used by `invoice_mismatch` alone; its subject is the platform's id of the account, which Q41.1202 left empty.

Lines for autobuild/FINDINGS.md:
- TADMS25a (open, money; for TADMS25b): the task `invoice_mismatch` is one for each account, not for each month. "A line that fits ends the task" would let a March that fits end the alarm of a February that does not. End it only when no compared line of that account, in any month, is still not `ok`, and leave in `month` one that is not.
- TADMS25a (open, money, low; for TADMS25b and TADM2): the brief takes `knownTaxBp` from the last line that was `ok` or that staff accepted. Taken from the last `ok` line, the rate may creep by up to 1 % of the invoice each month and nobody is asked. Take it from the last line that staff accepted, as contract section 7 says.
- TADMS25a (open, low; for TADMS33): `docs/RUNBOOK.md` explains each alert; `ads_invoice_mismatch` has no entry there yet.

Verify: exit 0 in 2844 s (2571 test files, 113556 tests)
