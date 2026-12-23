# Spec of track TRNT2: the billing engine

Part 55, rental and storage (`docs/design/part-55.md`; read "In plain language", D1 to D11, D27, sections 3.1, 4 (E1 to E3, E7), 5.1, 6, 9). Any agreement of a company with its customer
is billed by period: one draft invoice per agreement and period, never two, never none. The engine knows no unit, no rental and no storage. Needs: T15I (which brings T15D, T14F, T15K). Migrations 5500 to 5514.
Step ids `TRNT2S01` and on. Branch `claude/final-build-trnt2`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** The track is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2) is in `main` or in the lane. This track itself uses nothing of part 48: when the chain lifts the hold for it, it can be built with invoices alone.

## Where the track starts

- `packages/tax/src/calculate.ts` rounds half away from zero with `BigInt`; `packages/money/src/fiscal.ts` has `localDay(instant, timeZone)`; `tenant.legal_entities.time_zone`, `base_currency`.
- T15D: `packages/records/src/store/documents.ts` (`insertSystemRows`, `writeSystemColumns`, `lockDocument`, `readChildren`), `store/document-state.ts` (`documentStatus` → `draft`, `posted`, `reversed`, `null` when gone). They run inside the caller's `commitChange`, emit no events themselves, and only allow-listed files may import `@erp/records/system` (`packages/permissions/test/contract/system-importers.allow.json`).
- T15I: types on `rt_invoice` and `rt_invoice_line`; `computeInvoice` allows negative lines and answers `total_negative` below zero; a credit note takes only tax codes of its invoice; the tax point is `delivery_date`, else `issue_date`. A draft made by other code exists only as `createCreditDraft` in `invoicing/post.ts`.
- `packages/db/src/command-log.ts` (`claimCommand`, 14 days). `packages/server/src/jobs/` (one file per job, `registerServerJobs`), `defineSchedule({ name, job, everySeconds })`: runs per active tenant with the feature; missed runs are not made up. `limits/bulk.ts`: `SLICE_MS`.
- `packages/server/src/schedule/holds.ts` shows lock-then-check inside a change. No migration uses `btree_gist`.
- `packages/server/src/billing/` is the platform's own subscription billing: never touched, never confused; everything here is called `recurring`.
- `packages/stock` is the pattern of a pure package (`imports.test.ts`, no clock, `BigInt`).

## Reuse

Written new: `@erp/recurring` (four day functions, the rules, the sums). `rrule`, `date-fns` and `temporal-polyfill` were compared in the design (section 1). Everything else is called: T15I for tax and posting, T15D for rows, `@erp/money` for days and rates, `@erp/jobs`, `notify`.

## Requirements

- **Q55.1 Period rules.** `@erp/recurring`: `PeriodRule` as design D4 with a Zod schema in `packages/api-contract/src/schemas/recurring.ts`; `periodAt(rule, startsOn, from, endsBefore)`. Days are `YYYY-MM-DD`; ends are exclusive; the k-th date of `same_date` is counted from `startsOn` and falls on the month's last day when the day is missing. No clock time, no time zone in the package.
- **Q55.2 The numbers of the design.** Every row of design E1, E2, E3's extension and E7's rounding is a test case with exactly those days and amounts.
- **Q55.3 Sums.** `billPeriod`, `adjust`, `unused` as design 5.1. `amount × days / full days`, half away from zero, once per line; `per: 'day'` = amount × days; `once` in the period that holds `valid_from`; `quantity` up to 6 digits. `unused + used = billed` always. With `proration: 'none'` nothing is unused and nothing is adjusted for days.
- **Q55.4 Property test.** 20,000 generated agreements (all rules, starts on the 28th to the 31st, 1900 to 2100, changes, ends) equal a slow reference that walks day by day, written by the step's reviewer (KRS2).
- **Q55.5 Tables** `5500`, `5501`, `5502` as design 3.1 with the triggers `recurring_period_insert`, `recurring_pointer_guard` and the line guard; `revoke delete`; restore kinds.
- **Q55.6 One per period.** Tests as SQL of the app role: a second period with the same start, one that overlaps, one that leaves a hole, a moved `next_from`: each refused by the database.
- **Q55.7 Draft writer.** `packages/server/src/invoicing/draft.ts`, `createInvoiceDraftInChange` as design 5.1, for invoice and credit note; answers the events the change must emit (`record.created` for header and lines). If TFIN9 (part 53) already added it, use it and drop this item. Contract entries of design section 6.
- **Q55.8 One draft.** `draftNext(ctx, agreementId, today, mode)` as design 5.1, one `commitChange`, the lock order written at the top of the file. Header: customer, entity, currency, `issue_date` = today, `delivery_date` by D9, `order_reference` = reference. Line text: description, first and last day of the period in the language of the entity's setting. A line per billing line, then the charges.
- **Q55.9 The job** `recurring.draft`: hourly; today per legal entity; 50 due agreements at a time; one transaction per period; `{ again }` after `SLICE_MS`; a refusal writes `issue` and `retry_on` in a change of its own and goes on; one notification per tenant and local day (`dedupeKey`).
- **Q55.10 After downtime** (D8): each missed period, oldest first, its own draft. `create` with periods already past answers `past_periods { count }` without `confirmPast`.
- **Q55.11 Once, proven.** KRS1: `once.test.ts` with four connections, a kill between any two of the 8 statements groups (claim, agreement lock, charges lock, header, lines, period, charges, pointer), runs repeated, the clock moved over a gap of 40 days, 29 February, the end of a year and both changes of the clock.
- **Q55.12 Signed terms** `5503`: `terms.define`, `.draft`, `.offer`, `.sign`, `.current(source, day)` in `recurring/terms.ts`; the trigger; the hash over the canonical JSON. A test changes the standard terms and shows the signed ones and every calculation from them unchanged.
- **Q55.13 Agreements.** `createBillingAgreement`, `changeBillingLines`, `setBillingEnd` for other modules inside their change, and the procedures of design 5.1 on top. `changeRule` ends the agreement at `next_from` and makes a new one with `replaces_id`.
- **Q55.14 Change in the middle** (D6): lines end and begin at a day; for each billed period the change touches, one adjustment charge per line with `source_part` = the change's id and `for_period`; none for a period "to decide".
- **Q55.15 Charges.** `addCharge` once per source (`created: false` on repeat); taken by the next draft of the agreement, or, without an agreement, of any agreement of that customer, entity and currency; at most 200 per draft; another currency by `rateOn` at the draft's day, else `no_rate`; a sum that would bring the draft below zero leaves the largest minus charges out (`credit_left`). `waive` and `reopen` with a reason.
- **Q55.16 State of a period** (D7) read from the invoice at the time of asking; `periods.list { decide: true }`; `skip` with a reason; `link` to an invoice of the same customer or an outside number, only for the period that starts at `next_from`.
- **Q55.17 Making a bill again** `makeBill`: periods "to decide" and charges of one customer, entity and currency; locks the period rows and their old invoices; refuses `invoice_alive` when one is a draft or posted; recalculates with today's lines; waives pending adjustments of the period and takes off billed ones; keeps `earlier_invoice_ids`. Two calls at once: one draft. `moveBilled` (design 5.1) ties periods and charges to the invoice that TFIN9 made of several drafts, inside its transaction; a test shows that a combined period is "billed", not "to decide". If TFIN9 is merged, this track connects the two.
- **Q55.18 Settling** `settleBilling(c, { id, usedTo })`: unbilled periods up to the end, unused parts per invoice (used part times the ratio of the posted line to the engine's line when a person changed it), pending charges, periods to decide. `makeBill` with a settlement makes the closing invoice and the credit notes (D17) and sets `credited_from`, so a second settling credits only what is left.
- **Q55.19 Rights.** Source record readable (and updatable for a change), create on the invoice type; amounts only when the invoice's `total` is visible (design 6). `list` reads at most 200 rows, re-checks the sources with `getMany`, and pages without telling what was left out.
- **Q55.20 Events, audit.** The three events of design 5.1; audit rows with ids, days and counts, never amounts in the action's name.
- **Q55.21 Stop for all.** Part 49 uses the same stop (its migration `4904_module_stops.sql`): look first, and only connect when it exists. Else `5504` (platform), `platform_api.module_stopped`, `module_stop_set`, `moduleStopped(key)` cached 5 s (last known value for 5 minutes when unreadable, then stopped), staff `moduleStops.list`, `.set` with an audit row; key `recurring` stops the job and every changing procedure.
- **Q55.22 Settings** module `recurring`: `leadDays` default 0, `costProduct` (TRNT6), `notifyOnDrafts` default true.
- **Q55.23 Isolation**: inputs for every procedure and the job; design cases 1 to 4 and 6; permission matrix `part-55-recurring.test.ts`.
- **Q55.24 Documents**: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bill something by period"), `docs/RUNBOOK.md` (stopping, a tenant after downtime, a refused draft), `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` line on tax dates, `docs/DECISIONS.md`.

Q55.25 to Q55.29 are free.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KRS1 | 0 double, 0 missing, 0 drafts without a period | `pnpm test packages/server/test/recurring/once.test.ts` |
| KRS2 | 0 differences in 20,000 | `pnpm test packages/recurring/test` |
| KRS3 nothing due | ≤ 20 ms p95, 1 query per entity | `pnpm kpi:recurring --only KRS3 --gate` |
| KRS4 one draft | ≤ 100 ms p95 with 5,000 tenants, 100,000 agreements | `pnpm kpi:recurring --only KRS4 --gate` |
| KRS6 normal pages | 0 more requests, 0 kB | `pnpm kpi:k5`, `pnpm kpi:k6` |
| KRS9 off | 30 s one tenant, 10 s all | `pnpm test packages/server/test/recurring/stop.test.ts` |
| K1, K2, K4 | their gates | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release: key off. With `recurring.billing`: draft invoices appear in the invoice list, with one notification a day.

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1, 6.2 and `system-importers.allow.json` (`packages/server/src/invoicing/draft.ts`); `docs/contracts/tenancy.md` 1.4 (five tables) and 3 (the two functions of the stop); wording in design section 6. `- CONTRACT` lines, review report naming the files.

## Independent review

S13 on Fable, high: this code decides what customers are charged (section 13, point 2). It reads the triggers, `draftNext`, `makeBill`, `settleBilling`, the lock order, and what a role without amounts sees.

## Out of scope

Posting, sending, reminders, payments; supplier costs (TRNT6); joining drafts and jobs in one invoice (TFIN9); rent following an index; the assistant's rows when TAS8 is not merged (then TAS8's check asks for them).

## Decisions taken by default

- A deleted draft is not made again by itself; it waits on the list "to decide".
- Missed periods are not joined. Drafts are never rewritten.
- 1,000 lines is T15I's limit; an agreement has at most 100 live lines.

## Assumptions about part 48 used here

None.

## Assumptions about other parts

T15D, T15I as design section 11. If `insertSystemRows` does not take user columns of a draft invoice, extend it by that case with a test, as `documents.ts` says it does.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Billing of a record: rule, lines, coming periods with amounts, pause, end | `recurring.agreements.*`, `.preview` |
| Periods and their invoices; the list "to decide"; tie an old invoice | `recurring.periods.*`, `recurring.bill.make` |
| Charges waiting for the next draft | `recurring.charges.*` |
| Staff: stop a module for all, with a reason | `moduleStops.*` |

## Step outline

Models by `autobuild/COORDINATION.md` section 13; reviewers did not see the work.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT2S01 | Facts | check | What T15D and T15I really export, in `docs/DECISIONS.md` lines; the tax date of continuing services at the official Swedish and EU pages, with links; reuse table | opus, high | opus, high | D9, Q55.7 |
| TRNT2S02 | Periods | build | `packages/recurring`: days, rules. `pnpm test packages/recurring` | sonnet, medium | opus, high | Q55.1, Q55.2 |
| TRNT2S03 | Sums and the slow reference | build | `billPeriod`, `adjust`, `unused`; KRS2 | sonnet, medium | opus, high | Q55.2 to Q55.4 |
| TRNT2S04 | Tables | build | `5500` to `5503`, triggers, Drizzle, factories, restore, tests as the app role. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.5, Q55.6, Q55.12 |
| TRNT2S05 | The draft writer | build | `invoicing/draft.ts`, contract entries. `pnpm test packages/server/test/invoicing/draft.test.ts`, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q55.7 |
| TRNT2S06 | Agreements, lines, terms | build | server functions and procedures. `pnpm test packages/server/test/recurring/agreements.test.ts` | opus, high | opus, high | Q55.12, Q55.13, Q55.19, Q55.22 |
| TRNT2S07 | One draft and the job | build | `draftNext`, `recurring.draft`. `…/draft.test.ts` | opus, high | opus, high | Q55.8 to Q55.10 |
| TRNT2S08 | Charges and changes | build | `…/charges.test.ts`, `…/change.test.ts` | opus, high | opus, high | Q55.14, Q55.15 |
| TRNT2S09 | To decide, making again, settling | build | `…/make-bill.test.ts`, `…/settle.test.ts` | opus, high | opus, high | Q55.16 to Q55.18 |
| TRNT2S10 | Once, under fire | test | KRS1 | opus, high | opus, high | Q55.11 |
| TRNT2S11 | Stop for all, events, hooks | build | `5504`, staff procedures, `useRecurring`; KRS9 | opus, high | opus, high | Q55.20, Q55.21 |
| TRNT2S12 | Isolation, rights, speed | test | cases, matrix, `tools/kpi/recurring.mjs`; KRS3, KRS4 | opus, high | opus, high | Q55.19, Q55.23 |
| TRNT2S13 | Independent review | review | findings repaired, each with a case. `node tools/checks/findings.mjs --closed TRNT2S13` | opus, high | **fable, high** | all |
| TRNT2S14 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KPIs measured | sonnet, medium | sonnet, medium | Q55.24 |

Order: S01; S02, S03 and S04 beside each other; S05 after S01 and S04; S06 after S03, S04; S07 after S05, S06; S08; S09; S10; S11 after S07; S12; S13; S14.
