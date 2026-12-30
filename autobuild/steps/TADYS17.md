# TADYS17 · Documents

## Gate note

This step changes documents only. Its gate runs the document checks and `node tools/verify.mjs --only check`; it needs no
full `pnpm verify`. Should you run one all the same: first, with no test or server running, `su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test`.

## Outcome

Someone who was not here can run, extend and switch on advertising money. The page "Money" of the staff app is built (TADYS13c), so nothing is put off: `autobuild/UI_DEFERRED.md` gets no row, and the spec's "Screens for later" no longer holds. Each document gets its own added section and nothing other tracks wrote changes:

- `docs/ARCHITECTURE.md`, `## Advertising funds (track TADY)`: what is kept where, the way of a payment from `setBudget` to the ledger, the ledger's rules and signs in one table, the lock order, the
  two jobs, refunds and disputes, the port and what TADS and TADM must do with it (`docs/design/part-41.md` 14.8; events; `budgetInForce`; `setFundsAlarm`; **every day of every account is booked up to `lastDayOfStop` (the UTC day 14 hours after the stop), 0 included**, else a refund waits up to 35 days), what ends collection when the feature key is taken away (TADYS12b: 7 days, then the refund after 30), the page `/money` of the staff app and its files, where
  this track differs from the design (contract section 0), and where the line in the deletion goes when T11F merges, a deletion with many invoices in several calls (what counts as read, and for how long: take the number from `READ_DAYS`), `ads_funding.alarms` (one invoice and one cause is told of once) and that markers bind no currency.
  **The one seam of every charge**: `attemptCharge` in `attempt.ts`, its `mayTry` under the lock, and `pay` between `ensureInvoice` and `payInvoice`: there TADS's question `chargeRefusal` belongs once it is in main (board order 688); until then a retry can charge a tenant that TADS alone stopped, and managed charging stays closed in code. What this track does not build (orders 609, 618, 648, 688): the price with tax before paying, a budget with an agreed total, the open charge after a reload.
  **Lead finding's share** (contract section 17) in a part of its own: the kind `shared`, `BudgetSharePort` and who calls it, the lock order with `finder_shares` and what the port may not lock, `paidDays` with `paid_at`, the renewal's `need` with the example, `settle` before every refund and the deletion.
- `docs/HOWTO.md`: `## Work on advertising funds` (add a kind of ledger row, with 4107 as the example: migration, `schema/tenant.ts`, type, `isWellFormed`, and every query that names kinds, and the page's label; rows of 0 that only remember something (a new key goes into `MARKERS` of `ledger.ts`); add a currency; run the measures; drive the stand-in's clock and events).
- `docs/BUILD_REPORT.md`, last section `## Final build, track TADY`: what was built, steps with status, commands and results, KAD13, KAD15, KAD16, K1, K2, K4, K6 with verdicts, `Not verified:`.
- `docs/HUMAN_TODO.md`, inside `## Advertising (part 41): applications with the platforms`, after its last line: the lines TADY-1 to TADY-6 of the spec (none is there yet), each `- **TADY-<n>** ...`. 41-10, 41-11 and 41-12 already hold
  parts of TADY-1, 3, 4 and 5: name them and add only what is new (the procedure `advertisingFunds.fees.setPlan`; the twelve event names of Q41.513 in full; the tax code constant and its file; what a refund that waits
  looks like). TADY-2 says "before `advertising.funds` is switched on". TADY-6 gives the command `STRIPE_SECRET_KEY=sk_test_… pnpm test:live ads-funds`, what it proves, and what it needs: the local test database, Stripe Tax with a registration for Sweden in the test account, and more than 15 minutes; it takes only a key that begins with `sk_test_`. That key was given already (docs/ACCOUNTS.md), so the line is marked "Claude Code" and asks the owner for no key. What no Stripe page settled is listed with the same command.
  For a tenant that pays with money staff put in (`advertisingFunds.funds.adjust`): put it in **before** the budget is set; an unpaid *first* charge is not made anew by it, only a renewal is.
- `docs/BUILD_REPORT.md` also lists under `Not verified:` the gaps that stay (`Probed:` of autobuild/reports/TADYS15.md and the list "What I did not change" of its review), and as a question for the owner: lowering the budget and raising it again in one month charges the difference a second time and gives it back only through the next renewal.
- **After the merge of main (29 and 30 December).** Main is merged in twice, and an independent money review and a review of its repairs followed: read `autobuild/reports/MERGE29.md`, `MERGE29.review.md`, `MERGE29R.md` and `MERGE29R.review.md`. The documents describe the code as it is now, not as the step reports before them say: the deletion waits for the money in its phase `check`; `ads_funds`, `ads_charges`, `ads_refunds` are kept after a deletion (4172); the closing job settles in a closed workspace; a workspace that is restricted, shut or closed is never charged; the alarms go through `platform.ads_alarms` (4173) and the alerts `ads_funds_alarm` and `ads_funds_stranger`; spending is over 35 days after the stop at the latest (`lastDayOfStop`). Where a section written by the merge says it already, link to it and do not say it twice. Under `Not verified:` add: the fee is in no revenue figure; whole-tree run and measures after the merge are in the closing, not in this step; TADS must book every account, 0 included, to `lastDayOfStop`. The questions for the owner are C41-2 of `docs/OPEN_QUESTIONS.md` and the one above.
- A full verify runs beside this step on the same machine: start no test, no build and no database command; the gate runs `check` itself. Change files in `docs/` and `autobuild/reports/` only.
- `docs/DECISIONS.md`: `- TADYS17:` lines; the spec's "Decisions taken by default" that are not there yet, one line each.

## Read

- autobuild/SPEC.md: "What changes for people using the app", "Decisions taken by default", "Lines for docs/HUMAN_TODO.md"
- autobuild/steps/TADY-contract.md (section 17 for lead finding)
- autobuild/reports/TADYS16.md, TADYS13c.md (files and states of the page); the `Deviations:` and `Not confirmed:` lines of the other reports (`grep -A8`)
- packages/server/src/advertising/funds-port.ts, share-port.ts, funds/index.ts, funds/job.ts, funds/share.ts, funds/coverage.ts, funds/staff.ts, funds/deletion.ts
- docs/HUMAN_TODO.md: the section "Advertising (part 41)"
- docs/ARCHITECTURE.md: "Plans, trials and billing stages (track T06B)" and docs/BUILD_REPORT.md: "Final build, track T17P" (the shapes to follow)

## Owns

- The five documents above, added lines only. Under `autobuild/` this step changes nothing but its report.

## Do not change

Code, tests, tools, `autobuild/UI_DEFERRED.md`, every line already in these documents, `docs/REQUIREMENTS.md`, `docs/design/**`, `docs/contracts/**`.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Names in the documents exist in the code: check each with `grep` before writing it.

## Done when

- the gate's document checks pass: the sections exist, name what is listed above, and no line of another track was removed
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs` and `node tools/verify.mjs --only check` exit 0

## Out of scope

Any change of code; the archive and the message to the chain session (the orchestrator).

## Review

Open ten names from the new sections in the code; check that the twelve event names are complete and that nothing says a customer can owe us money.
