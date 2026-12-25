# Spec of track TFIN14: paying out through a payment provider, as the sender of a settlement

Part 53 (`docs/design/part-53.md`; read D11, D29, section 3 (TFIN14), 3.1, 4.9 "Paying out" and 5; and `docs/design/part-49.md` D20, 4.4 and section 10 "Payouts"). An approved line of a settlement is paid through the provider at the press of a button, once, and only to an account that a second person has checked. This track carries the money; the payment in the books is always written by part 49. Needs: TFIN10 (providers, Swish, reading of unknown answers), TBUY3 (settlements, payees), TIP8 (the page; only step S04 uses it). Migrations 5372 and 5373. Feature key `payments.payouts`. Branch `claude/final-build-tfin14`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Part 49 (`packages/server/src/buying/ports/payout.ts`): `definePayoutSender({ key, send({ lineId, attempt, amount, currency }) })`, where `send` answers `{ state: 'ready' | 'waiting', issue? }` or refuses, `payeeForPayout(db, lineId)` (account, payee id, fingerprint, approved fingerprint, `blocked`, `approvedBy`), `payoutResult(c, { lineId, attempt, state, paidOn, reference, issue? })`, `issue` being the reason of a `failed`. A payee cannot be changed, only blocked and replaced; it has a fingerprint and is confirmed by a second person.
- TFIN10: `LocalPaymentProvider` with `payout` and `readOut`, the connector `swish`, the stand-in `demo`.

## Reuse

The provider, the instruction ids and the reading of lost answers of TFIN10; approval, payees and entries of part 49. Nothing new but one table, one job and one limit.

## Requirements

- **Q53.230 The sender.** `send` writes one row in `payment_payouts` for line and attempt, with the payee's id and the fingerprint as approved; the instruction id is made from line and attempt. A second call for the same attempt answers the first row.
- **Q53.231 Read again before the call.** Just before it calls the provider, the job asks `payeeForPayout`; blocked, replaced or another fingerprint: nothing is sent, the row ends as `failed` with `payee_changed`, and part 49 gets `failed`. **The bill cannot be paid a second way:** `send` of part 49 refuses when the bill has less open than its lines still need (`bill_paid_elsewhere`), `waiting` and `sending` block its `record`, and T17I refuses any other payment on the bill (`owned_bill`). Tests: the bank's file loaded first and the line recorded, then `send`: refused, nothing sent; `send` first, then the bank's line: no second payment, and TFIN11 says that a payout is on its way (with T17I's function here; the test with the real bank file is owned by **TFIN11S06**, the later of the two when it is, else by this track's S02: `tools/checks/pending-pairs.mjs` holds the line). No account number is stored, logged or put in an event here.
- **Q53.232 The limit.** A waiting payout is not sent while the account is not open (`account: 'waits'`): no money leaves a company whose access is shut; reading the result of one that was sent goes on. A daily sum per legal entity, in its time zone, set by an admin (default 0: everything waits). More than half of it in one payout waits for a second yes, by another person than `approvedBy` of the line (from `payeeForPayout`). When the sum is used up nothing is sent, second yes or not; it goes on the next day, or when the sum is raised, in the order of arrival.
- **Q53.237 A way out.** `invoicePayments.payouts.refuse` `{ id, reason }` (always; a fresh sign-in) ends a waiting payout as `failed` with `not_sent`, and part 49's line can be planned again. After 24 hours of waiting finance is told, with the reason.
- **Q53.238 Not in the United States.** For a legal entity whose country pack has the report `vendor_1099`, `send` refuses with `payout_reporting_rule`: the yearly totals of T17N leave out the method `card`, and who reports such a payout is not verified.
- **Q53.233 The books.** This track writes no supplier payment. The answer goes to `payoutResult` in the same change as our row: `paid`, `failed` or `unknown`. A test counts supplier payments: one per paid line, written by part 49.
- **Q53.234 Lost answers.** `unknown` ends only by `readOut(instructionId)`; a repeated send uses the same id. After 24 hours a person is told.
- **Q53.235 Who may, and the stop.** `invoicePayments.payouts.list` (read), `.approve`, `.refuse`, `.setLimit` (always; a fresh sign-in; no support session; the assistant only proposes). Stop for all: `payments.payouts`, and `supplier.<key>`; money on its way is still read.
- **Q53.236 Screens.** What waits and why, second yes or "do not send" with sum, receiver (four characters of the account) and reason; what is unknown; the daily sum, for admins. It is the page `sale_money_payouts` of the module `sale_money`, under `when` for the module `buying`.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). A new `payouts.send` waits; reading the result of one that was sent is `records`. Test: the account goes `restricted`, then `shut`, then open again; a payout sent before is recorded as paid while `shut`; a planned one leaves only when the account is open and its payee is read again.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KFN13 lost answers, two callers, a payee changed in between, kills at each point | per line and attempt sent at most once; 0 to a changed account; 0 above the limit; 2,000 runs | `pnpm test packages/server/test/payouts/send.test.ts` |
| Supplier payments written by this track | 0 | the same |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off and the daily sum is 0.

## Independent review

S06, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: money leaves the company).

## Frozen clauses changed

`packages/blocks/src/contract.ts`: one more member under `invoicePayments`, with a `- CONTRACT` line.

## Out of scope

Payments to accounts part 49 has not checked; paying ordinary supplier bills in bulk; payment files to a bank; a real contract (question C53-4).

## Decisions taken by default

- A track of its own, so that paying by link (TFIN10) does not wait for settlements.
- The payment stands on the provider's clearing account (method `card`) until the bank shows it.

## For the planner of the track

- United States: read the IRS instructions for Forms 1099-NEC and 1099-K on who reports a payout that a payment provider carries. Only then may Q53.238 be lifted, together with a rule in T17N for this kind of payment.

## What this track uses of part 48

The module `sale_money`, one page with the feature key `payments.payouts` (TIP8). Everything else comes through part 49. S01 to S03 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Payouts and the daily sum | `invoicePayments.payouts.*` | S04 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02; S03; S04; S05; S06; S07.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN14S01 | Table and key | build | 5372, factories, matrix, restore kind `keep`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.230, Q53.232 |
| TFIN14S02 | Sending | build | The sender, the job, the second look at the payee, `payoutResult`, lost answers. `send.test.ts`; the account rule | opus, high | opus, high | Q53.230, Q53.231, Q53.233, Q53.234 |
| TFIN14S03 | Limit, second person, stop | build | Procedures, rights, the stop. The same suite, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q53.232, Q53.235, Q53.237, Q53.238 |
| TFIN14S04 | Screen: payouts | build | Block `payments.payouts`, page in the module. One path in `e2e/payouts.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.236 |
| TFIN14S05 | Attack and failure cases | test | Cases 3, 7, 8, 11 of design section 5, KFN13. `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.230 to Q53.238 |
| TFIN14S06 | Independent review | review | Money sent twice, to the wrong account, above the limit, by one person alone; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN14S06` | opus, high | **fable, high** | all |
| TFIN14S07 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/RUNBOOK.md` (an unknown payout), `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` line checked | sonnet, medium | sonnet, medium | all |
