# Spec of track TRNT2: the billing engine

Part 55, rental and storage (`docs/design/part-55.md`; read "In plain language", D1 to D11, D27, D28, sections 3.1, 4 (E1 to E3, E7), 5.1, 5.7, 6, 7, 9). Any agreement of a company with its customer
is billed by period: one draft invoice per agreement and period, never two, never none. The engine knows no unit, no rental and no storage. Needs: TFIN13 (which brings T15Q, T15I, T15D, T14F, T15K) and TBUY6 (the stop for all); of part 48 TIP1, TIP8 and TIP14, for the two screens. Migrations 5500 to 5514.
Step ids `TRNT2S01` and on. Branch `claude/final-build-trnt2`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code. Steps S01 to S12 use nothing of part 48 and need invoices alone; the screens S13 and S14 use TIP1, TIP8 and TIP14.

## Where the track starts

- `packages/tax/src/calculate.ts` rounds half away from zero with `BigInt`; `packages/money/src/fiscal.ts` has `localDay(instant, timeZone)`; `tenant.legal_entities.time_zone`, `base_currency`.
- T15D: `packages/records/src/store/documents.ts` (`insertSystemRows`, `writeSystemColumns`, `lockDocument`, `readChildren`), `store/document-state.ts` (`documentStatus` → `draft`, `posted`, `reversed`, `null` when gone). They run inside the caller's `commitChange`, emit no events themselves, and only allow-listed files may import `@erp/records/system` (`packages/permissions/test/contract/system-importers.allow.json`).
- T15I: types on `rt_invoice` and `rt_invoice_line`; `computeInvoice` allows negative lines and answers `total_negative` below zero; a credit note takes only tax codes of its invoice; `creditAmounts` (`invoicing/amounts.ts`) refuses `credit_exceeds` per tax rate and in total; the tax point is `delivery_date`, else `issue_date`. A buyer without a company record has an empty `customer` and `buyer_*` fields. `creditInvoice` is in `invoicing/credit.ts`.
- T15Q: `createDraftInChange(c, …)`, the body of `invoicing.documents.fromQuote`. Its shape, and those of TFIN13 (`removeDraftInChange`, `creditInvoiceInChange` with chosen lines, `creditedLines`, `defineDraftSource`, `definePostingExtension`), are in `docs/design/part-53.md` 4.0. TBUY6: `moduleStopped(key)`.
- `packages/db/src/command-log.ts` (`claimCommand`, 14 days). `packages/server/src/jobs/` (one file per job, `registerServerJobs`), `defineSchedule({ name, job, everySeconds })`: runs per active tenant with the feature; missed runs are not made up. `limits/bulk.ts`: `SLICE_MS`.
- `packages/server/src/schedule/holds.ts` shows lock-then-check inside a change. No migration uses `btree_gist`.
- `packages/server/src/billing/` is the platform's own subscription billing: never touched, never confused; everything here is called `recurring`.
- `packages/stock` is the pattern of a pure package (`imports.test.ts`, no clock, `BigInt`).

## Reuse

Written new: `@erp/recurring` (four day functions, the rules, the sums). `rrule`, `date-fns` and `temporal-polyfill` were compared in the design (section 1). Everything else is called: T15I for tax and posting, T15Q and TFIN13 for drafts and credits inside our change, `@erp/money` for days and rates, `@erp/jobs`, `notify`.

## Requirements

- **Q55.1 Period rules.** `@erp/recurring`: `PeriodRule` as design D4 with a Zod schema in `packages/api-contract/src/schemas/recurring.ts`; `periodAt(rule, startsOn, from, endsBefore)`. Days are `YYYY-MM-DD`; ends are exclusive; the k-th date of `same_date` is counted from `startsOn` and falls on the month's last day when the day is missing. No clock time, no time zone in the package.
- **Q55.2 The numbers of the design.** Every row of design E1, E2 (every case: first adjustment on a draft, still waiting, its draft deleted, waived; the end inside a billed month), E3 (extension, the returns after 6, 8 and 9 days) E6's discount and credits made by hand (in part, and in full: 620.00 again, or 200.00 on the final bill), E7's rounding, and D5's 152.39, is a test case with exactly those days and amounts.
- **Q55.3 Sums.** `billPeriod` and `difference` as design 5.1 and D5: the unit price is prorated and rounded once, half away from zero, the net is quantity × that price; `per: 'day'` has the quantity `days × quantity`; `once` in the period that holds `valid_from`; `quantity` up to 6 digits. `difference` works per period and tax code (with its supply): stands is brought to the nearest amount between `should - given` and `should + kept`; products only divide the lines; `given` holds credits by people only on invoices that are still live (one that people alone credited in full gives nothing, D6); a discount on the period's own line changes "should" in the same ratio. `placeCredit` finds the invoices of a credit (own, those with its adjustments, others newest first; never more than the room). A line with `none` is billed in full in every period it holds for a day; ending and replacing one inside a period: `not_at_period_start`.
- **Q55.4 Property test.** 20,000 generated agreements (all rules, starts on the 28th to the 31st, 1900 to 2100, one to three changes in one period with one of them back to the first price, ends) equal a slow reference that walks day by day, written by the step's reviewer (KRS2).
  **Histories** (KRS12): 20,000 random ones in memory for both kinds of rent (changes also into the past, deleted drafts, discounts, credits by hand with and without the line, waivers, skips, combined drafts, final bills deleted in part, undone, made again), judged by T15I's `creditAmounts` and the slow reference: without gifts exactly what the terms cost, with them the nearest amount of D6 for every period. A period whose invoice people alone credited in full and that is billed or settled again is compared with what the terms cost, not with the rule. Each old fault (a full credit by hand counted as given; a deleted adjustment counted; earlier credits left out; a waiver forgotten; `make` refused; the used part by days for a rent by cover) is put back once and must be found.
- **Q55.5 Tables** `5500`, `5501`, `5502` as design 3.1 with the triggers `recurring_period_insert`, `recurring_pointer_guard` and the line guard (`valid_to` set or brought forward, never later), `settled_by`, `waived_as`, `closes`, `check_at` and the `source_part` table; `revoke delete`; restore kinds.
- **Q55.6 One per period.** Tests as SQL of the app role: a second period with the same start, one that overlaps, one that leaves a hole, a moved `next_from`: each refused by the database.
- **Q55.7 Drafts and what guards them.** `recurring/ports/invoicing.ts` over `createDraftInChange` and `creditInvoiceInChange`, with stand-ins; the draft source `recurring` (`owns`, `moved` = `moveBilled`: line ids stay, so periods and charges get the new invoice; a test shows a combined period as "billed"); the posting extension `recurring` (Q55.25). `tools/checks/draft-sources.mjs` (TFIN13) must pass when it exists.
- **Q55.8 One draft.** `draftNext(ctx, agreementId, upTo, mode)` as design 5.1, one `commitChange`, the lock order written at the top of the file. Header: customer, or for a contact the `buyer_*` fields read on that day (name, address or country missing: issue `buyer_incomplete`, no draft); entity, currency, `issue_date` = today, `delivery_date` by D9, `order_reference` = reference, owner and org unit of the agreement. Line text: description, first and last day of the period in the language of the entity's setting. A line per billing line, then the charges. The draft's `net_total` equals the period's `net` plus its charges.
- **Q55.9 The job** `recurring.draft`: hourly; today per legal entity; 50 due agreements at a time; one transaction per period; `{ again }` after `SLICE_MS`; a refusal writes `issue` and `retry_on` in a change of its own and goes on; one notification per tenant and local day (`dedupeKey`).
- **Q55.10 After downtime** (D8): each missed period, oldest first, its own draft. More than 45 days past its draft day: none is made, issue `past_periods`, one notification with the number; `recurring.run` with `confirmPast` makes them. `create` and `resume` with such periods answer `past_periods { count }` without `confirmPast`. `recurring.run` twice on one day makes nothing the second time; it makes only what is due by `upTo`.
- **Q55.11 Once, proven.** KRS1: `once.test.ts` with four connections, a kill between any two of the 8 statements groups (claim, agreement lock, charges lock, header, lines, period, charges, pointer), runs repeated, the clock moved over a gap of 40 days, 29 February, the end of a year and both changes of the clock.
- **Q55.12 Signed terms** `5503`: `terms.define`, `.draft`, `.offer`, `.sign` (with who agreed and how: `electronic`, `paper`, `spoken`), `.current(source, day)` in `recurring/terms.ts`; the trigger; the hash over the canonical JSON. A test changes the standard terms and shows the signed ones and every calculation from them unchanged.
- **Q55.13 Agreements.** `createBillingAgreement`, `changeBillingLines`, `setBillingEnd` for other modules inside their change, and the procedures of design 5.1 on top. `changeRule` ends the agreement at `next_from` and makes a new one with `replaces_id`.
- **Q55.14 Change in the middle** (D6): lines end and begin at a day; for each billed period the change touches, first its adjustments that wait or are "to decide" are waived (`replaced`), then the rule of D6 gives the new ones, per tax code. "Stands" is read from the live papers each time (rows, line amounts now, credit notes of ours and of people through `creditedLines`). `source_part` = `<change id>:<attempt>:<period_from>:<line number>`; two lines over two periods in one change are tested. None for a period "to decide"; a linked or skipped one is left alone and named in the answer. `setBillingEnd` inside a billed period does the same.
- **Q55.15 Charges.** `addCharge` once per source (`created: false` on repeat); taken by the next draft of the agreement, or, without an agreement, of any agreement of that customer, entity and currency; at most 200 per draft; another currency by `rateOn` at the draft's day, else `no_rate`; a sum that would bring the draft below zero leaves the largest minus charges out (`credit_left`). A pending charge waits, a charge whose invoice is gone or reversed is "to decide" like a period (D7). `waive` with a reason (`waived_as: 'person'`: D6 counts it as given or kept back); `reopen` only for `other`.
- **Q55.16 To decide** (D7), for periods and charges, read from the invoice at the time of asking; rows with `settled_by` are never on it, but a settlement with a paper that is gone is, once, with its record. An invoice credited in full with a credit note of the engine among the credits is not "to decide". The handler `recurring.invoice.changed` (`record.deleted` of an invoice, `invoicing.document.posted` of a credit note) sets `check_at`; `periods.list` and `charges.list` `{ decide: true }` read only hinted rows, check each again and clear a hint that is no longer true. A draft made of charges alone and deleted: its charges are on the list and on the next draft once. `skip` with a reason, which also waives the period's open adjustments (`skipped`); `link` to an invoice of the same customer or an outside number, only for the period that starts at `next_from`.
- **Q55.17 Making a bill again** `makeBill` with `periods` and `charges` of one customer, entity and currency: locks the rows and their old invoices; refuses `invoice_alive` when one is still live (D6), `settled` when `settled_by` is set; waives the period's adjustments that wait or are "to decide" (`replaced`) and bills the correction of D6; after a full credit by hand the whole period is billed again (E6: 620.00); a result of zero or less makes the period `nothing_to_bill` and a minus an adjustment; keeps `earlier_invoice_ids`. Two calls at once: one draft.
- **Q55.18 Settling** `settleBilling` and `makeBill { settle }` (design D6, D17, 5.1): the used part by days or as `used` says; every period of the agreement, unbilled and "to decide" ones too, those a person linked or skipped only listed; adjustments that wait or are "to decide" waived first; plus to the closing invoice, minus to credit notes placed by `placeCredit`, never on the closing invoice; what finds no room is a minus line there, the rest `credit_left`. Other charges of the agreement that wait or are "to decide" go on the closing invoice. A line a person changed keeps its ratio (E6: 378.00); `open_draft` for a draft of the agreement or a draft credit note on its invoices. A period that people credited in full by hand is billed again for its used part (E6: 200.00), unless it was skipped before. The answer of `settleBilling` names earlier credits by hand and the periods taken from "to decide". All touched rows get `settled_by`. An unbilled period is stored as billed by the closing invoice.
  **Called again with the same id** it makes only the papers that are gone (deleted, or a closing invoice credited in full): their rows are waived (`replaced`), the rule runs again for their periods and codes and only in the direction of that paper; the charges come from the caller again. `settlementState` says `gone` until then. Tests: credit note posted and closing invoice deleted (N1), one of two credit notes deleted, a person's credit in between.
  `voidSettlement` waives the settlement's charges (`void`), lets the others wait again, puts the end back, clears `settled_by`; `credit_posted`, `document_open`.
- **Q55.19 Rights.** Source record readable (and updatable for a change), create on the invoice type; `periods.skip`, `periods.link` and `charges.waive` also need the action `bill` on the source record's type (a source type without it: `post` on the invoice type), refused `FORBIDDEN` before anything is read; matrix rows for the three with a role that may update the source and create invoices but has no `bill`: refused, the period still due and drafted by the next run; amounts only when `net_total`, `tax_total`, `total` and the line's `net_amount` are visible (design 6). `list` reads at most 200 rows, re-checks the sources with `getMany`, and pages without telling what was left out. A role that sees only its own or its branch's invoices finds the drafts of its agreements.
- **Q55.20 Events, audit.** The three events of design 5.1; audit rows with ids, days and counts, never amounts in the action's name.
- **Q55.21 Stop for all**: `moduleStopped('recurring')` of TBUY6 in the job and in every changing procedure.
- **Q55.22 Settings** module `recurring`: `leadDays` default 0, `costProduct` (TRNT6), `notifyOnDrafts` default true.
- **Q55.23 Isolation**: inputs for every procedure and the job; design cases 1 to 4 and 6; permission matrix `part-55-recurring.test.ts`.
- **Q55.24 Documents**: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bill something by period"), `docs/RUNBOOK.md` (stopping, a tenant after downtime, a refused draft), `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` line on tax dates, `docs/DECISIONS.md`.

- **Q55.25 Tax to confirm** (D9a): `addCharge { taxOpen: true }`; the draft's line has no tax code; `charges.confirmTax { id, taxCode }` (a code of the pack on that day) writes the line, then who and when; the posting extension refuses `tax_to_confirm` for a line of such a charge without that confirmation or with another code, whatever way it is posted (page, run, workflow, assistant). The issue is shown to staff and is no text of the line.

- **Q55.28 The last paper** (D8a): an agreement with `closes: 'engine'`, no next period and something waiting gets one last draft from the job; below zero, its adjustments become a credit note (`placeCredit`; E2: 420.00) and the rest a draft. While a draft of the agreement is open it waits. Agreements with `closes: 'source'` are left alone.

Q55.29 is free.
- **An account that does not pay** (the one rule of TBUY6's Q49.99; design 49, 4.6). `recurring.draft` waits: no draft, no period and no notification for an account that is not open; afterwards the periods that fell due are drafted as Q55.9 says, past ones only as `confirmPast` allows. Test: the account goes `restricted`, then `shut`, then open again; two periods fall due meanwhile: 0 rows written until open, then each once.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KRS1 | 0 double, 0 missing, 0 drafts without a period | `pnpm test packages/server/test/recurring/once.test.ts` |
| KRS2 | 0 differences in 20,000 | `pnpm test packages/recurring/test` |
| KRS12 histories | 0 differences in 20,000 in memory and 200 on the database | `pnpm test packages/server/test/recurring/history.test.ts` |
| KRS3 nothing due | ≤ 20 ms p95, 1 query per entity | `pnpm kpi:recurring --only KRS3 --gate` |
| KRS4 one draft | ≤ 100 ms p95 with 5,000 tenants, 100,000 agreements | `pnpm kpi:recurring --only KRS4 --gate` |
| KRS11 the list "to decide" | ≤ 150 ms p95 with 60,000 periods, 500 hinted | `pnpm kpi:recurring --only KRS11 --gate` |
| KRS6 normal pages | 0 more requests, 0 kB | `pnpm kpi:k5`, `pnpm kpi:k6` |
| KRS9 off | 30 s one tenant, 10 s all | `pnpm test packages/server/test/recurring/stop.test.ts` |
| K1, K2, K4 | their gates | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: key off. With `recurring.billing`: the overview page (in a company that has the module `billing`), billing on the customer's page, drafts in the invoice list, one notification a day.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (five tables); `packages/blocks/src/contract.ts` (optional member `recurring`); wording in design section 6. `- CONTRACT` lines, review report naming the files.

## Independent review

S15 on Fable, high: this code decides what customers are charged (section 13, point 2). It reads the triggers, `draftNext`, `makeBill`, `settleBilling`, the lock order, and what a role without amounts sees, the posting check.

## Out of scope

Posting, sending, reminders, payments; supplier costs (TRNT6); joining drafts and jobs in one invoice (TFIN9); rent following an index; the assistant's rows when TAS8 is not merged (then TAS8's check asks for them).

## Decisions taken by default

- A deleted draft is not made again by itself; it waits on the list "to decide".
- Missed periods are not joined. Drafts are never rewritten.
- 1,000 lines is T15I's limit; an agreement has at most 100 live lines.

## What this track uses of part 48

The engine: nothing. The screens: a module's layer and `composeStack` (TIP8), `registerRecordPanel` and the block `module_panels` on the customer's pages (TIP14), the module list of the three packs (TIP1). No unit, no section, no word of a pack.

## Assumptions about other parts

T15I, T15Q, TFIN13 and TBUY6 as design sections 5.1 and 11; S01 compares the fields of `createDraftInChange` with `docs/design/part-53.md` 4.0. A field T15Q left out is added by TFIN13 (its Q53.217).

## For the planner of the track

- S09 was the heaviest step and is cut in three (S09a to S09c). If its plan does not fit one session, cut it: first "to decide" and making again, then settling and making a lost paper; the pure half (`difference`, `placeCredit`, histories in memory) is already in S03.
- A person's credit line without a link (added by hand) is counted by a fixed order (period's lines, adjustments, charges). The preview names it. If companies often credit that way, let the person say on the preview what it was for.
- A discount a person gave on a period's line also holds for a later rise of the price in that period. An accountant or the first company may want the rise in full: one line in `difference`.

## Screens

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- **Q55.26 Billing of a record**: block `recurring.billing`, setting "record" (operand), for any record type; registered as a panel on `customer` and `person` (design 5.7), so any company has it on the customer's page; the pages of a rental and a storage agreement place it as a node. Shows rule, lines, the next 6 periods with amounts, billed periods with invoice and state, waiting charges. Drawers: start, change with its effect shown first ("+100.00 on the next draft"), pause, end, tie an old invoice. Past periods are asked about with their number.
- **Q55.27 Billing overview**: block `recurring.overview` on the page `billing_repeating_invoices` ("Repeating invoices") with its menu line, in the module `billing`: `templates/modules/billing/objects/repeating_invoices.json`, feature key `recurring.billing`. If TFIN6 or TFIN9 has not made it yet, this track makes `module.json` (rank 45, `requires` empty, no types, no roles); `billing` goes into the three packs where it is missing. In both cases it adds its key and, under `tables`, `recurring_agreements` and `recurring_charges`. It works for a company with neither units nor rental: tested with `composeStack(['billing'])` alone and with the pack `services`. A period to decide whose record cannot be opened is named by its reference, without a link. Tabs: due now (choose, "make drafts", what was made and what failed with its reason), to decide (bill again, skip with a reason; a final bill whose paper is gone, with a link to its record), waiting (charges, tax to confirm with the choice of a code). Counts on the tabs. Browser path: start a billing on a customer, make the draft, delete it, bill it again.

## Step outline

Models by `autobuild/COORDINATION.md` section 13; reviewers did not see the work.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT2S01 | Facts | check | What T15D, T15I, T15Q, TFIN13 and TBUY6 really export, in `docs/DECISIONS.md` lines; the tax date of continuing services, also for a period caught up late, at the official Swedish and EU pages, with links; reuse table | opus, high | opus, high | D9, Q55.7 |
| TRNT2S02 | Periods | build | `packages/recurring`: days, rules. `pnpm test packages/recurring` | sonnet, medium | opus, high | Q55.1, Q55.2 |
| TRNT2S03 | Sums, the one rule, the slow reference | build | `billPeriod`, `difference`, `placeCredit`; KRS2; KRS12 in memory | sonnet, medium | opus, high | Q55.2 to Q55.4 |
| TRNT2S04 | Tables | build | `5500` to `5503`, triggers, Drizzle, factories, restore, tests as the app role. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.5, Q55.6, Q55.12 |
| TRNT2S05 | Port to invoicing, draft source, posting check | build | `ports/invoicing.ts`, `draft-source.ts`, `posting.ts`. `pnpm test packages/server/test/recurring/invoicing.test.ts`; the pair test with TFIN9's combined invoice (TFIN9's `pending:TRNT2`) is owned by the later of the two tracks, here when TFIN9 is in `main` | opus, high | opus, high | Q55.7, the check of Q55.25 |
| TRNT2S06 | Agreements, lines, terms | build | server functions and procedures. `…/recurring/agreements.test.ts` | opus, high | opus, high | Q55.12, Q55.13, Q55.19, Q55.22 |
| TRNT2S07 | One draft and the job | build | `draftNext`, `recurring.draft`. `…/draft.test.ts`; the account rule | opus, high | opus, high | Q55.8 to Q55.10 |
| TRNT2S08a | Charges | build | Charges with `confirmTax`, `waive` (with the action `bill`). `…/charges.test.ts` | opus, high | opus, high | Q55.15, Q55.25 |
| TRNT2S08b | Change in the middle | build | `…/change.test.ts` | opus, high | opus, high | Q55.14 |
| TRNT2S08c | The last paper | build | `…/last-paper.test.ts` | opus, high | opus, high | Q55.28 |
| TRNT2S09a | To decide | build | The list "to decide" with its handler, `skip`, `link` (with the action `bill`). `…/decide.test.ts` | opus, high | opus, high | Q55.16 |
| TRNT2S09b | Making a bill again | build | `makeBill`. `…/make-bill.test.ts` | opus, high | opus, high | Q55.17 |
| TRNT2S09c | Settling | build | `settleBilling`, called again, `voidSettlement`. `…/settle.test.ts` | opus, high | opus, high | Q55.18 |
| TRNT2S10 | Once, under fire; histories | test | KRS1; KRS12 on the database | opus, high | opus, high | Q55.4, Q55.11 |
| TRNT2S11 | Stop, events, hook | build | `useRecurring`; KRS9 | sonnet, medium | opus, high | Q55.20, Q55.21 |
| TRNT2S12 | Isolation, rights, speed | test | cases, matrix, `tools/kpi/recurring.mjs`; KRS3, KRS4, KRS11 | opus, high | opus, high | Q55.19, Q55.23 |
| TRNT2S13 | Screen: billing of a record | build | block `recurring.billing`, its panel, absent for who cannot read invoices. `pnpm test packages/blocks/test/recurring.billing`, `pnpm test:a11y` | opus, high | opus, high | Q55.26 |
| TRNT2S14 | Screen: billing overview, module `billing` | build | `module.json`, line in the packs, block `recurring.overview`, page, menu line; the two stacks without units or rental; `pnpm check`; `pnpm test:e2e e2e/recurring.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.27 |
| TRNT2S15 | Independent review | review | findings repaired, each with a case. `node tools/checks/findings.mjs --closed TRNT2S15` | opus, high | **fable, high** | all |
| TRNT2S16 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KPIs measured | sonnet, medium | sonnet, medium | Q55.24 |

Order: S01; S02, S03 and S04 beside each other; S05 after S01 and S04; S06 after S03, S04; S07 after S05, S06; S08; S09; S10; S11 after S07; S12; S13, S14 after S11; S15; S16. A step with letters (S09a, S09b, S09c) is built in that order wherever the step without the letter is named.
