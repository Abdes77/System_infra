# Spec of track TFIN13: what other modules do to invoices, drafts and payments inside their own change

Part 53 (`docs/design/part-53.md`; read D20a, D26, section 3 (TFIN13), 4.0 and 5). Parts 49, 53, 54 and 55 pay, credit, check and remove invoices in the same transaction as their own rows. This track gives them one set of functions, so that nobody writes a second way. Needs: T15I (invoices, credit notes, payments), T15Q (`createDraftInChange`, which stays there). Migrations 5335 to 5338. No feature key of its own: the functions stand behind `invoicing.core`. Branch `claude/final-build-tfin13`. By its content this track can start as soon as T15I and T15Q are in.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- T15I (`packages/server/src/invoicing/`): `postInvoice`, `creditInvoice` (copies every line into a draft a person may edit; no member names the credited line), `recordPayment`, `voidPayment`; table `tenant.invoicing_payments` with its period guard.
- T15Q: `createDraftInChange(c, …)` in the shape of design 4.0 (Q15.104, step T15QS04).
- T15U, if it is merged (it is no need): an invoice whose tax provider is silent answers `waiting_tax_provider`; the job `invoicing.taxRetry` posts it later.
- `document_line_guard` (T15D) lets a line change its parent while both parents are drafts.
- Waiting for these functions: TBUY3 and TBUY4 (part 49), TFIN5, TFIN6, TFIN9, TFIN10, TFIN11, TWRK2 (part 54), TRNT2 (part 55).

## Reuse

The checks and writes of T15I, cut in two: the inner half works in an open change, the procedure opens the change and calls it. No package fits. New: one extension list, one link table, two columns, one check.

## Requirements

- **Q53.210 Payments inside a change.** `recordPaymentInChange` and `voidPaymentInChange` with the inputs and answers of design 4.0. `recordPayment` and `voidPayment` call them; every test of T15I passes unchanged. Lock order: invoice, then payment.
- **Q53.211 The origin of a payment.** `origin_kind`, `origin_id` on `tenant.invoicing_payments` (5335), with `reverses_id`: both or none, never changed, refused by a trigger. `voidPaymentInChange` without the same origin, and `invoicing.payments.void`, answer `linked_payment`. The answer names the kind, so that the page can say where to go.
- **Q53.212 Credit under a linked payment.** `definePaymentOrigin({ kind, onCredit })`: with `refuse`, a credit note that would bring the invoice under its payments of that kind answers `linked_payment` at posting; with `allow` it goes on, because a refund follows. An unknown kind is refused at start.
- **Q53.213 Credit notes inside a change.** `creditInvoiceInChange` drafts a credit note with all lines or chosen ones (quantity, price, text); tax code, category, supply and product come from the credited line. `creditInvoice` calls it with `'all'`. More than what is left of the invoice is refused at posting as today.
- **Q53.214 The link of a credit line.** `tenant.invoice_credit_lines` (5336) is written for every credit note, by hand or by code; `creditedLines(db, id)` reads it; a line a person adds has none; a credited line belongs to the credited invoice (checked in the database). `closesCredited` is true only when every line of the invoice is credited in full through its links, lines of an advance too.
- **Q53.215 Extensions of posting.** `definePostingExtension` with `check` and `apply`, `PostingDocument` as design 4.0, the fixed order `recurring`, `sources`, `advances`, `consignment`, `margin`, `sales` (the last is part 52's TSAL10, which only compares and takes no lock). All checks run before the number is taken; any issue refuses, for credit notes too; all `apply` run in the transaction of the document; an error in one leaves nothing. They run with features off, and in the delayed completion of T15U: if T15U is in `main`, its tests run here; if not, a pretended late completion calls the same function, and T15U runs `extensions.test.ts` when it comes.
- **Q53.216 Owners of a draft.** `defineDraftSource` with `owns`, `moved`, `removed`; `owns` answers by where a line stands **now**, so a draft emptied by combining has no owner and can be removed in the same change (part 52's source `sales` relies on it: a test with a pretended one); `removeDraftInChange` refuses `not_draft` and `draft_owned`. **One owner for a test that waits for a neighbour**: such a test is written now as a skipped test named `pending:<track>`, and `tools/checks/pending-pairs.mjs`, with a self-test, fails `pnpm check` when that track is in `main` and the test is still skipped; the spec of the later track names the step that makes it run. `tools/checks/draft-sources.mjs`, with a self-test, finds tenant tables that name an invoice and are neither registered nor listed with a reason.
- **Q53.217 Drafts.** A test holds every member of `createDraftInChange` that design 4.0 lists: customer or `buyer_*`, days, references, note, owner, org unit, attachments, discount, own fields, line ids in order. T15Q builds this shape itself (Q15.104, step T15QS04); only if the merged function lacks a member, this step adds it, with T15Q's tests unchanged. A private person: `customer` empty, name, address and country required (`buyer_incomplete`), taxed as a consumer.
- **Q53.218 Rights.** Every function works with the store of the change: a person needs `pay` for payments, `post` for credit notes, `update` for removing a draft; a job uses the system store and is named in the audit row. No function opens a change of its own.
- **Q53.219 Undoing in a locked month.** `reverseLinkedPayment` and `undoDayOf` as design 4.0: a void while the payment's day is open; else a counter-payment with the same origin, method and currency and the opposite amount on `on` or the first open day after it, allowed although the open amount is not negative; `way: 'counter'` on request, for pairs. Once per payment (`reverses_id`, unique). `onCredit` counts both together. The ledger entry, the mirror of the first one, is TFIN6's (Q53.118), so this track needs no T18A. Until it is registered (`setCounterPaymentLedger`), a counter-payment in a legal entity with the key `ledger.autopost` on answers `counter_not_booked`; a void works. Test: the payments of the December and January example of design 4.0 and what is open after each; a foreign currency; December unchanged; the refusal with a pretended key.
- **Q53.220 A refund on its way.** `holdRefundInChange`, `releaseRefundInChange`, `tenant.invoice_refund_holds` (5337): while a hold stands, no payment, void, counter-payment or refund of another origin may use the sum (`refund_on_its_way`).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| T15I, T15Q, and T15U if merged, unchanged | all their tests pass without an edit | `pnpm test packages/server/test/invoicing` |
| 2,000 random mixes of payment, void, counter-payment, hold, credit and removal by two callers, over locked months, killed at each write | open amount = total less payments less credits; 0 linked payments undone by others; 0 half changes; a locked month never changes; every bill can be credited in the end (KFN15) | `pnpm test packages/server/test/invoicing/in-change.test.ts` |
| Posting without a registered line | one indexed read per extension and no statement more, counted in `pnpm test packages/server/test/invoicing/extensions.test.ts`; the time, at most 5 ms slower at p95 with all six extensions, is measured by the acceptance suite | `node tools/kpi/finance.mjs --only posting` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release. Later, a payment that another record made cannot be voided on the invoice; the message says where to do it.

## Independent review

S08, on **Fable at high effort** (`COORDINATION.md` section 13, point 2: these functions record and undo payments for four parts).

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1: adds `packages/server/src/invoicing/payments.ts` and `credit.ts` where T15I did not list them. `docs/contracts/tenancy.md` 1.4: `invoice_credit_lines`. Each with a `- CONTRACT` line and the review of its step.

## Out of scope

Creating a draft (T15Q); the supplier side, `recordSupplierPaymentInChange` and `voidSupplierPaymentInChange` with `origin`, and the counter-payment for bills (T17I, Q17.96, step T17IS25; nobody else writes them); the ledger entry of a counter-payment (TFIN6 and T17L); any rule of tax, advances, billing or consignment: those are the extensions of their tracks.

## Decisions taken by default

- The order of the extensions is a list in one file, not a number each one chooses; a new key is one line with its reason.
- A payment has at most one origin.
- The link of a credit line is a table of its own, not a field of the invoice line, so that no import, form or person can change it.

## For the planner of the track

- T15I's period guard on payments is said to refuse a void in a locked month (`docs/design/part-15.md` 4.6; plan, not built when this was written). If the built form differs, only Q53.219's choice of the way changes.

## What this track uses of part 48

Nothing. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

None. The refusals appear on the page of an invoice (TUI12), with texts from the catalog.

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02; S03; S04 and S05 beside each other; S06 after S02; S07; S08; S09.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN13S01 | Tables | build | 5335 to 5337, triggers, factories, matrix, restore kinds. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q53.211, Q53.214 |
| TFIN13S02 | Payments inside a change | build | `payments.ts` cut in two, origin, `definePaymentOrigin`. `pnpm test packages/server/test/invoicing`; the check `pending-pairs` with its self-test | opus, high | opus, high | Q53.210, Q53.211, Q53.212, Q53.218 |
| TFIN13S03 | Credit notes inside a change | build | `creditInvoiceInChange`, links for every credit note, the check of linked payments at posting. The same suite | opus, high | opus, high | Q53.212, Q53.213, Q53.214 |
| TFIN13S04 | Extensions of posting | build | `posting-extensions.ts`, called by the one function that completes a posting, at once or late. `extensions.test.ts` | opus, high | opus, high | Q53.215 |
| TFIN13S05 | Drafts and their owners | build | `draft-sources.ts`, `removeDraftInChange`, the test over `createDraftInChange`, the check. The same suite, `pnpm check:selftest` | opus, high | opus, high | Q53.216, Q53.217 |
| TFIN13S06 | Undoing in a locked month, refunds on their way | build | `reverseLinkedPayment`, `undoDayOf`, the two hold functions, `setCounterPaymentLedger`. `in-change.test.ts` with the December and January example | opus, high | opus, high | Q53.219, Q53.220 |
| TFIN13S07 | Two at once, kills, foreign tenants | test | `in-change.test.ts`, attack cases 3, 7, 9, 11 of design section 5. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q53.210 to Q53.220 |
| TFIN13S08 | Independent review | review | A payment undone by the wrong module, a credit past a linked payment, a half change, a way round a check; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN13S08` | opus, high | **fable, high** | all |
| TFIN13S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Pay, credit or check an invoice from another module", "Tell invoicing that your module owns a draft"), `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |
