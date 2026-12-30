# TADMS25a · Invoices: what differs, and the alarm; what a week and an account can cost (TADMS18e)

- Mark: second free half (contract section 6, point 29). It uses TADK and TADH, which are in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- **One step in two parts** (contract section 1), closed with one report, one full run and one gate. What the part TADMS18e is stands in its
  own brief, `autobuild/steps/TADMS18e.md`: outcome, reading, rules, "Done when" and review hold as written there, but the checks of the
  plan, `scope`, `save` and the report carry the id TADMS25a. The rest of this brief is the part TADMS25a.
- Requirements: Q41.1240, Q41.1262, Q41.1260, Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240 Q41.1262
  Q41.1260 Q41.1202`.
- Beside: wave 4 (contract section 6, point 29)

## Outcome

A platform's monthly line is compared with what we counted so that a country fee we expected is not called a mistake, a
difference is never hidden behind such a fee or behind tax, and every difference reaches a person as an alarm the same day.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.16
  6.29 6.30 7.invoice-rules 8`
- `docs/DECISIONS.md`, the line "Chain E (25 December 2026, fees and tax on top of an advertising budget)"
- `ads_invoice_lines` in `packages/db/migrations/platform/4123_ads_daily_look.sql` (its columns stand since TADMS05d)
- `packages/server/src/advertising/managed/tasks.ts`; `packages/server-admin/src/fleet/{ads-task-rules,alert-rules}.ts`,
  `packages/server-admin/src/fleet/locales/en.json`, `packages/server-admin/test/fleet/{ads-task-rules,alert-rules}.test.ts`

## Owns

- `packages/server/src/advertising/managed/invoice-rules.ts`, `packages/server/test/advertising/managed/invoice-rules.test.ts`
- `packages/server/src/advertising/managed/tasks.ts` (the row `invoice_mismatch`),
  `packages/server/test/advertising/managed/tasks.test.ts`
- `packages/server-admin/src/fleet/{ads-task-rules,alert-rules}.ts`, `packages/server-admin/src/fleet/locales/en.json`,
  `packages/server-admin/test/fleet/{ads-task-rules,alert-rules}.test.ts`,
  `packages/server-admin/test/lifecycle/alert-rules.test.ts` (the count of units, 15 today)
- `packages/server/test/advertising/managed/attacks/lying-platform.json` (added cases with this step's id)
- part TADMS18e: `packages/server/src/advertising/managed/deposit-need.ts`,
  `packages/server/test/advertising/managed/deposit-need.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `judgeInvoice` (contract section 7), pure, whole minor units, `BigInt` inside, a fraction or an unsafe number throws.
  `invoicedMinor` is everything before tax, the fee included; `surchargeMinor` is what the invoice itself names as a country
  fee, null when it names none.
- **Three things, never added together:** media (`invoicedMinor` less the fee), the fee, the tax. Only media is compared with
  `counted`. Fee and tax are `ourCostMinor`: they are our cost, are never spending of the customer and never go to `bookSpend`
  (contract section 6, point 30). The file exports no single sum of media and cost.
- **A named fee**: media is exact. The fee is held against what was expected: any fee where none was expected, above the highest
  or below the lowest expected, or while nothing is known of what to expect, is a difference of its own (`surcharge_unexpected`,
  `surcharge_unknown`).
- **No fee is named**: what is invoiced above `counted` may be the expected fee, from its lowest to its highest amount.
  `unexplainedMinor` is the **largest** difference that range leaves open, with its sign: the distance to the end that is
  farther away. So neither a fee that is there nor one that is missing hides anything: expected exactly 5.00 and invoiced what
  we counted is -5.00, and an expectation from 0 to 5.00 leaves up to 5.00 open (`surcharge_unsure`: staff look for the fee on
  the invoice and enter it).
- **The tolerance is 1 % of the smaller of the two amounts compared** (as `funds.compare` of TADY; the review of 30 December), rounded against us; media is held
  against the ledger too, not only each against `counted`, and is never widened by the fee, by tax or
  by an unknown expectation. Another currency, nothing counted, or figures that are not complete: never `ok`, whatever the
  amounts.
- **The alarm**: `invoice_mismatch` gets the external id as `subject`, so that two accounts are two tasks, and the month
  (`YYYY-MM`) in its `params`, else staff see the account and not which month, and an alert rule `ads_invoice_mismatch`,
  critical, beside `ads_deposit_unclear` and built like it (one alert for each open task, ids only). It is an alert rule for
  staff, no new alarm code of the advertising server. The sentence of the task itself is written by TADMS26a, which has the
  texts in this wave.
- **What we booked is compared as well.** `ledger`: the amount in the customer's ledger for the month. It differs from `counted`
  by more than 1 %: `ledger`, never `ok`, though the invoice fits: 100.00 invoiced and counted, 90.00 booked leaves the customer
  10.00 to spend twice. No ledger known: `not_booked`.
- **Tax is compared too.** `knownTaxBp` is the rate of the account's last line that staff accepted. Another
  rate, by more than 1 % of the invoiced amount, or tax on a line of an account whose rate nobody has accepted yet:
  `tax_unusual`, once, until staff accept the line.

## Done when

- everything under "Done when" of the brief TADMS18e
- `invoice-rules.test.ts`: 100.00 counted, invoiced 105.00: with a named fee of 5.00 and 5.00 expected `ok`; without a name and
  5.00 expected `ok`; with nothing expected a difference; 104.00 with 5.00 expected: -1.00; 108.00 with 5.00 expected: 3.00
  **not hidden**; at 1 % and one unit above it; expected from 2.00 to 5.00 and no name: `surcharge_unsure`, and `ok` once the
  fee is named; a known tax rate beside each of them changes nothing but `ourCostMinor`; 40.00 of tax where 19.00 is usual:
  `tax_unusual`
- `a difference never hides behind an expected fee`: 5,000 seeded lines: for every planted difference above 1 % of media the
  verdict is not `ok`; for every line made of media, a fee that is named or exactly expected, and tax alone it is
- zero invoiced and money counted, money invoiced and nothing counted, a currency without decimals, another currency, incomplete
  figures
- `the ledger that differs raises the alarm`: 90.00, 99.00 and 98.99 booked against 100.00; the alert fires once for each open
  task, for a line without a tenant too, and ends with the task
- `attacks --step TADMS25a` passes with at least three new cases: a fee that covers a wrong line, tax typed as media, one
  mismatch that hides the next account's
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/invoice-rules.test.ts packages/server/test/advertising/managed/tasks.test.ts
  packages/server-admin/test/fleet/ads-task-rules.test.ts packages/server-admin/test/fleet/alert-rules.test.ts
  packages/server-admin/test/lifecycle/alert-rules.test.ts packages/server/test/advertising/managed/deposit-need.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS25a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS25a` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS25a --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS25a` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Reading what was counted and booked, storing a line, putting and ending the task (TADMS25b); the procedures and the real
  ledger (track TADM2). The table of country rates (TADS). Booking anything.

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Hide 3 % of a month from the rule: behind a
fee, behind tax, in the currency, in a missing figure, spread over two accounts. Then read the alert as the person who gets it.
A reviewer does not run the full `pnpm verify` (contract section 1).
