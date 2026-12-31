# Spec of track TRNT6: costs passed on to a customer

Part 55, rental and storage (`docs/design/part-55.md`; read D10, D28, sections 3.3, 4 (E7), 5.3, 5.7, 6, 7). A line of a supplier's bill is marked as payable by a customer, or as not; a marked one is on that customer's next draft invoice once, with its tax and account.
Needs: TRNT2 (which brings the module `billing`), T17I, and for the screen TIP8 and TIP14. Migrations 5530 to 5539. Step ids `TRNT6S01` and on. Branch `claude/final-build-trnt6`. It works for any company, with or without units.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code. Only the screen S06 uses part 48.

## Where the track starts

- TRNT2: `addCharge` (once per source), charges are taken by the next draft of the agreement or of the customer; `recurring.bill.make` for a customer without an agreement.
- T17I: `purchase_invoice`, `purchase_invoice_line` (`net_amount`, `tax_code`, `tax_category`, `purchase_kind`, `product_id`; money tagged `financial`), posted by `purchasing.invoices.post`; a credit note's line has `credited_line_id`; event `purchasing.invoice.posted { typeId, id, kind, legalEntityId }`. The supplier's paper is the attachment `scan`.
- `@erp/country-packs`: `taxCodesOn(pack, day, appliesTo)`, `findTaxCode`, `rateOn`. T18A gives a product a revenue account.

## Reuse

Everything is called; new is one table, two procedures, one event handler.

## Requirements

- **Q55.50 The decision.** `5530`; `recurring.recharge.decide` as design 5.3: up to 200 lines in one change, all or none; line of a posted bill (`bill_not_posted`), readable by the caller; `billable: true` needs a customer (or an agreement of that customer) and writes the charge in the same change; the row is locked, the key refuses a line twice; the charge's `source_part` is the decision's `version`. A changed decision is possible while the charge is pending or "to decide" (design D7: its draft was deleted or its invoice credited in full): the old charge is waived and a new one written; else `already_billed`. A customer is a company or a contact; an agreement of another legal entity than the bill's: `other_entity`.
- **Q55.51 Not billable stays out.** A line with `billable: false`, or undecided, is on no draft, preview or customer document: a test goes through draft, preview, print, export.
- **Q55.52 Amount.** Cost net plus the markup, rounded half away from zero (E7: 198.00; 110.63), or an amount the person gives. Quantity 1 and the bill line's description, which the person can change.
- **Q55.53 Tax kept.** The sales code with the same category and rate class on the charge's day; none, or a purchase kind that has no sales twin: `tax_code_required`. Never a typed rate. A test with the Swedish pack: 25 %, 12 %, 6 %, an import, a reverse charge.
- **Q55.54 Account kept.** The product given, else the bill line's product, else the setting `recurring.costProduct`; without one the default of T18A holds and the answer says so.
- **Q55.55 Seen by whom.** Cost, markup and supplier only for a caller who may read `net_amount` of the line; never in the charge, the draft, an event or the audit detail. The link to the supplier's bill only for a caller who can read it.
- **Q55.56 Together.** Charges of one customer, with and without agreements, are on the next draft together; `recurring.bill.make` makes one at once.
- **Q55.57 The supplier's credit.** On a posted purchase credit note: pending charge → `cost_credited` and not billed until decided again (then with a new charge); billed → one notification to the person who decided. The handler can run twice.
- **Q55.58 The list.** `recurring.recharge.candidates`: lines of posted bills without a decision, by bill or customer, newest first, paged, through the caller's store.
- **Q55.59 Isolation, documents.** Inputs, cases 1, 2, 10; matrix; `docs/ARCHITECTURE.md`, `docs/HUMAN_TODO.md` (accountant: when a cost is passed on as own supply and when as an outlay in the customer's name), `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| 100 lines decided by 4 callers at once, each call sent twice | 100 charges, 0 double | `pnpm test packages/server/test/recurring/recharge.test.ts` |
| Cost seen by a role without it, over every way out | 0 | `pnpm test packages/server/test/recurring/recharge-hidden.test.ts` |
| KRS6, KRS9 (key `recurring`), K1, K2, K4 | their gates | `pnpm kpi:k5`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release (`recurring.recharge` is off).

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (one table).

## Independent review

S08 on Fable, high: what customers are charged, and a cost that must stay hidden.

## Out of scope

Splitting a line over customers; sending the supplier's paper to the customer (it shows the purchase price); costs of a unit (TIP3, TBUY5); outlays in the customer's name as their own tax kind, until an accountant confirmed the rule.

## Decisions taken by default

- Only posted bills. Undecided is not the same as "not billable".
- A cost is passed on as the company's own supply with the matching sales tax code.

## What this track uses of part 48

The module's layer (TIP8) and `registerRecordPanel` (TIP14), for S06 alone.

## Screens

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- The screen of Q55.58: block `recurring.recharge` on the page `billing_costs_to_pass_on` ("Costs to pass on") with its menu line, in the module `billing` (`objects/costs_to_pass_on.json`, feature key `recurring.recharge`, table `recurring_recharges`), and registered as a panel on `supplier_bill` (design 5.7), whose page T17I owns. Both work in a company with neither units nor rental (`composeStack(['billing'])`). Per line billable or not, customer, markup with the resulting amount, tax when a person must choose, product; several lines at once; a filter by bill and customer; who may not see costs sees neither the page nor the panel. Browser path: added to `e2e/recurring.spec.ts` (one line decided, it stands on the next draft).

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT6S01 | Neighbours compared | check | T17I's merged names; how the official Swedish page treats passed-on costs, with links | opus, high | opus, high | Q55.53, Q55.59 |
| TRNT6S02 | Table | build | `5530`, factory, grants. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.50 |
| TRNT6S03 | Amount, tax, account | build | `recurring/recharge-tax.ts` (pure over the pack), tests | sonnet, medium | opus, high | Q55.52 to Q55.54 |
| TRNT6S04 | Deciding and listing | build | procedures; `recharge.test.ts` | opus, high | opus, high | Q55.50, Q55.51, Q55.56, Q55.58 |
| TRNT6S05 | The supplier's credit | build | handler, notification. `recharge-credit.test.ts` | sonnet, medium | opus, high | Q55.57 |
| TRNT6S06 | Screen: costs to pass on | build | block, page in the module `billing`, panel; `pnpm check`; `pnpm test packages/blocks/test/recurring.recharge`, `pnpm test:e2e e2e/recurring.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.58 |
| TRNT6S07 | Hidden costs, isolation | test | `recharge-hidden.test.ts`, cases, matrix | opus, high | opus, high | Q55.55, Q55.59 |
| TRNT6S08 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT6S08` | opus, high | **fable, high** | all |
| TRNT6S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q55.59 |

Order: as numbered; S03 beside S02.
