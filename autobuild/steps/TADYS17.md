# TADYS17 · Documents

## Gate note

This step changes documents only. Its gate runs the document checks and `node tools/verify.mjs --only check`; it needs no
full `pnpm verify`.

## Outcome

Someone who was not here can run, extend and switch on advertising money. Each document gets its own added section and nothing other tracks wrote changes:

- `docs/ARCHITECTURE.md`, `## Advertising funds (track TADY)`: what is kept where, the way of a payment from `setBudget` to the ledger, the ledger's rules and signs in one table, the lock order, the
  two jobs, refunds and disputes, the port and what TADS and TADM must do with it (`docs/design/part-41.md` 14.8; events; `budgetInForce`; `setFundsAlarm`; **every day of every account is booked up to the UTC day of the stop, 0 included**, else a refund waits up to 35 days), where
  this track differs from the design (contract section 0), and where the line in the deletion goes when T11F merges.
  **Lead finding's share** (contract section 17) in a part of its own: the kind `shared`, `BudgetSharePort` and who calls it, the lock order with `finder_shares` and what the port may not lock, `paidThrough` and `monthMedia`, the renewal's `need` with the example, `settle` before every refund and the deletion.
- `docs/HOWTO.md`: `## Work on advertising funds` (add a kind of ledger row, with 4107 as the example: migration, `schema/tenant.ts`, type, `isWellFormed`, and every query that names kinds; add a currency; run the measures; drive the stand-in's clock and events).
- `docs/BUILD_REPORT.md`, last section `## Final build, track TADY`: what was built, steps with status, commands and results, KAD13, KAD15, KAD16, K1, K2, K4, K6 with verdicts, `Not verified:`.
- `docs/HUMAN_TODO.md`, inside `## Advertising (part 41): applications with the platforms`, after its last line: the lines TADY-1 to TADY-6 of the spec, each `- **TADY-<n>** ...`. 41-10, 41-11 and 41-12 already hold
  parts of TADY-1, 3, 4 and 5: name them and add only what is new (the procedure `advertisingFunds.fees.setPlan`; the twelve event names of Q41.513 in full; the tax code constant and its file; what a refund that waits
  looks like). TADY-2 says "before `advertising.funds` is switched on". TADY-6 gives `pnpm test:live ads-funds` and what it proves. What no Stripe page settled is listed with the same command.
  For a tenant that pays with money staff put in (`advertisingFunds.funds.adjust`): put it in **before** the budget is set; an unpaid *first* charge is not made anew by it, only a renewal is.
- `autobuild/UI_DEFERRED.md`: at the end `### Track TADY (advertising money), added by TADYS17` with the row of "Screens for later".
- `docs/DECISIONS.md`: `- TADYS17:` lines; the spec's "Decisions taken by default" that are not there yet, one line each.

## Read

- autobuild/SPEC.md: "What changes for people using the app", "Decisions taken by default", "Screens for later", "Lines for docs/HUMAN_TODO.md"
- autobuild/steps/TADY-contract.md (section 17 for lead finding)
- autobuild/reports/TADYS16.md; the `Deviations:` and `Not confirmed:` lines of the other reports (`grep -A8`)
- packages/server/src/advertising/funds-port.ts, share-port.ts, funds/index.ts, funds/job.ts, funds/share.ts, funds/coverage.ts
- docs/HUMAN_TODO.md: the section "Advertising (part 41)"
- docs/ARCHITECTURE.md: "Plans, trials and billing stages (track T06B)" and docs/BUILD_REPORT.md: "Final build, track T17P" (the shapes to follow)
- the last section of autobuild/UI_DEFERRED.md

## Owns

- The six documents above, added lines only. `autobuild/UI_DEFERRED.md` is named here on purpose: it is the one file under `autobuild/` besides your report that this step may change.

## Do not change

Code, tests, tools, every line already in these documents, `docs/REQUIREMENTS.md`, `docs/design/**`, `docs/contracts/**`.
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
