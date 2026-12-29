# Spec of track TWRK2: ready-made jobs, estimates and billing

Part 54 (`docs/design/part-54.md`, sections 4.1 to 4.4, 5.2, 5.3, 6.2, 6.3, 16 (screens 5 to 7)). Rates and ready-made jobs, an estimate the customer answers line by line, and one draft invoice from finished work that never holds unpriced work and is never made twice (build report 13.03, 13.04).

Step ids are `TWRK2S01` and so on; requirement ids `Q54.<n>`. Migrations 5410 to 5419. Feature keys `work.estimates`, `work.billing`. Branch `claude/final-build-twrk2`.
Needs: TWRK1, T15I, T15Q (its step T15QS04) and TFIN13 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK1: types `work_order`, `work_line` with the system columns `approval`, `estimate`, `invoice`, `invoice_line`; `bill_state`; the guard; `defineOrderCheck`; `defineOrderFollower`; the system store.
- T15Q: `createDraftInChange(c, { legalEntityId, currency, customerId | null, buyer?, lines, … })` answers `{ id, lineIds, events }` (A15-54-1). T15I: types on `rt_invoice` and `rt_invoice_line`; event `invoicing.document.posted`.
- TFIN13 (part 53): `defineDraftSource({ key, owns, moved, removed })`, `removeDraftInChange`, `creditedLines`; its check `tools/checks/draft-sources.mjs` fails when a column names an invoice and its table is not registered. TFIN9: `defineBillingSource({ typeKey, read, claim, release })`, shape `BillableItem` (part 53, 4.8). If TFIN9 is not in `main`, the registration waits and TFIN9 adds the line.
- `packages/tax`: `lineNet`, `calculateDocument`. `packages/money`. No tax rate is typed. PDF: `renderDocumentPdf` (`packages/server/src/print/render.ts`), queue `pdf`.
- TPREP2 (part 50): `setJobOpener` takes our `openJobForStep` (design 5.2).

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- **Locks, always in this order:** person (time only), orders by id, their lines, stock balances, identifiers, units, the rest. Nothing of part 15 or 50 is called while a unit is locked.
- What follows from an order goes through `work_follow` (design 4.4): `wantFollow` in the change, the work in the follower, which reads the order as it is. Wanting takes no lock on an order; what is called from an invoice's or a unit's change wants and does nothing else. No job of ours carries the work itself in its payload.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its lines in the erasers of design 4.5 in the same step, with a marked value in KWRK15.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Neutral words in code, data and keys (check `neutral-words`). An industry's word only in its pack. Keys of the module's objects begin with `work_`. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q54.201 Rates.** Record type `work_rate`: name, amount per hour, currency, branch, valid from. A line of kind `work` may name one; price and quantity in hours are filled in and can be changed.
- **Q54.202 Ready-made jobs.** Types `work_job` (name, words, order types, classes of unit, minutes, fixed price or by rate) and `work_job_line`. `work.jobs.apply({ orderId, jobId, commandId })` adds its lines at the end; each keeps `origin_line`. A job from a pack has no prices: its lines are unpriced until the company sets them.
- **Q54.203 Sending an estimate.** `work.estimates.send({ orderId, lineIds, validUntil, commandId })`: refuse `unpriced_work` with positions; next version; earlier open one becomes `replaced`; lines become `asked`; row in `rt_work_estimate` with the total from `calculateDocument`; PDF by the job `work.estimate_pdf`; the file (field with the tag `price`) and its SHA-256 are written once. The order moves to `waiting_approval` if it is in progress.
- **Q54.204 Answering.** `answerEstimate(tx, actor, { estimateId, approve, decline, by, how })`, in a file that imports nothing of `auth/`, `billing/` or `procedures/`, locks the order, names every line of the version exactly once; one answer; `estimate_answered`, `estimate_not_open`, `lines_do_not_match` otherwise. Staff use `work.estimates.answer`; TWRK7 uses the same function for the link. Above `signatureAbove` only `how: signature` counts.
- **Q54.205 Changing afterwards.** `.withdraw` frees the lines of an open version. `work.lines.reopen` takes back an approval; the line then needs a new answer if the setting asks for one. An open version past its date counts as `expired` when read; no job is needed. Each end of a version wants the follower `links`.
- **Q54.206 What can be billed.** `billableWork(ctx, orderIds)` in the shape `BillableItem`: billable lines without an invoice, not `asked`, not `declined`. Refusals `unpriced_work`, `approval_needed` (over `approvalAbove` and no answer), `internal_order`, `no_customer`, `buyer_incomplete`, `prices_hidden`, `nothing_to_bill`, and from TWRK4 `parts_held`; to be accepted by the person (`accept: codes`): `part_not_taken`, `part_quantity_differs` (TWRK4), `hours_not_billed` (TWRK8). Those of later tracks come from checks they register with `defineBillingCheck`; one that refuses always runs, one that only asks runs while its feature is on.
- **Q54.207 Billing once.** `claimBilling(c, { invoiceId, items: { sourceId, part, lines: { sourceLineId, invoiceLineId }[] }[] })` locks the orders in the order of their ids, settles them (Q54.208), raises `bill_count`, writes `invoice` and `invoice_line` and refuses `already_billed` with the invoice's id. `work.billing.create` makes the draft with the caller's own store and claims in the same change; it needs the right `bill` and the right to create invoices. Every line carries `supply`; a line with more taken than given back goes over as goods without `productId`; **a part line nobody took keeps `productId`** (port `partsTaken`, which answers none until TWRK4 registers it; it reads rows, not the feature; design 6.6), **and a line with `left_with` goes without it**, with or without TWRK4. With TFIN5 in `main`, `setLineUnit` with `role: 'other'`.
- **Q54.208 When the invoice changes.** `defineDraftSource({ key: 'work', owns, moved, removed })` and `release(c, …)` lock no order and change no line: they want the follower `billing`, whether the feature is on or not. `settle(order)` (design 6.3) works from the invoices as they are: reads lines, invoice lines and invoices in **one** statement, frees lines whose invoice line is gone, follows a moved one, frees an order credited in full (over all its posted credit notes), leaves `not_billed` alone, writes the posted invoice line into `left_with` when it frees a part line that had a product there, without looking for a stock move, and never empties it (design 6.6), counts an invoice as credited in full only when at least one posted credit line points at one of its lines (one per invoice, not per line), sets `bill_state`, `billed_on`, `billed_minutes`, `billed_net`, closes or reopens. The follower, `work.billing.create` and `claimBilling` run it under the order's lock; `preview` in memory.
- **Q54.209 Closed without an invoice.** `work.billing.skip({ orderId, reason })` sets `not_billed` and closes; `reason` is a code from a list (design 6.1), never free text, since audit is kept; it is in the audit row.
- **Q54.214 A job for a step.** `openJobForStep(c, { workTemplateId, subject, step, key })` as design 5.2: internal, once per key, `null` when it cannot be made.
- **Q54.215 For part 57.** `billedTimeTotals(ctx, { from, to, by, orgUnitId? })` from the stored figures, by `billed_on`; `by: 'user'` shares the minutes by the approved time on the order, asked through `work/ports.ts`; without TWRK8 it answers `not_available`, and the closing step of the later track connects them. In the form of TFIG3's Q57.63: with the store and policy given, no second check inside (design 5.3).
- **Q54.216 Screens.** Ready-made jobs and rates, the estimate, billing one order (screens 5 to 7).

## Questions answered

- **Q54.210 Do totals come from the computed fields?** No. Estimate and invoice calculate afresh with `packages/tax`. The computed totals are for lists.
- **Q54.211 Is worked time billed by itself?** No. TWRK8 shows worked beside planned minutes; the service desk changes the quantity.
- **Q54.212 May a person who cannot create invoices bill?** No. Both rights are needed.
- **Q54.213 How is a private person invoiced?** With `customerId: null` and `buyer` from the contact's record, as the caller may read it. The invoice has no link to the person.

## KPIs of this track

All with `node tools/kpi/work.mjs --only <KPI> --gate`.

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK1 (bill) | 1,000 rounds of 8 callers billing, deleting the draft, putting drafts together, posting, crediting and claiming for TFIN9's function: every line on at most one living invoice, 0 invoices without marked lines, 0 deadlocks with postings and credit notes that hold a unit of the order | `--only KWRK1` |
| KWRK3 | new procedures added: 0 hidden values, 0 system columns written | `--only KWRK3` |
| KWRK9 | PDF job and follower killed after each write and run twice: one file, right state | `--only KWRK9` |
| KWRK11 | invoices posted and credited while `work.billing` is off: every state right within the hour after it is on; an order billed the ordinary way and credited in full can be billed again | `--only KWRK11` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.estimates` or `work.billing` is on.

## Independent review

**Fable, high** (code that moves money): billing twice, billing an internal order, a line changed between answer and invoice, rounding against `packages/tax`, late and repeated invoice events, a credited invoice, a private buyer's data shown to someone who may not read the person.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{jobs-ready,estimates,billing,step-job}.ts`, migrations 5410 to 5419, types `work_rate`, `work_job`, `work_job_line`, `work_estimate` (new).

## Out of scope

The link for the customer and signatures (TWRK7), deposits (TFIN6), one invoice for several jobs (TFIN9).

## Decisions taken by default

- Zero is a price; empty is not.
- Work may start before an answer; a setting forbids it.
- No limit above which an answer is needed, until the company sets one.
- A partial credit frees nothing on the order.
- An account set on one product is not used for parts of a job until T16I can leave lines out.

## Early starts

S01 to S06 need TWRK1 only. S08 needs T15I and T15Q, S09 TFIN13.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK2S01 | Rates and ready-made jobs | types, column `rate` mapped, `work.jobs.apply` | same command twice; 500-line limit; a pack job arrives unpriced | sonnet, medium | opus, high | Q54.201, Q54.202 |
| TWRK2S02 | A job for a step | `openJobForStep` | same key twice and at once; unknown template; subject that is no unit; no legal entity | opus, high | opus, high | Q54.214 |
| TWRK2S03 | Prices, pure | unpriced, totals, what needs an answer | against `calculateDocument` on 1,000 random orders; zero price passes | sonnet, medium | opus, high | Q54.203, Q54.206 |
| TWRK2S04 | Estimate table | 5410, type, rows only by the system, eraser line | a person cannot create or change a row | opus, high | opus, high | Q54.203 |
| TWRK2S05 | Sending | `.send`, `.withdraw`, PDF job and template | two sends at once; killed job; file written once; lines locked while open | opus, high | opus, high | Q54.203, Q54.205 |
| TWRK2S06 | Answering | `answerEstimate`, `.answer`, `work.lines.reopen` | missing, foreign and double lines; second answer; expired; above the signature limit | opus, high | opus, high | Q54.204, Q54.205 |
| TWRK2S07 | What can be billed | `billableWork`, `.preview`, column `product` mapped | each refusal; declined and asked lines left out; company, person, neither | opus, high | opus, high | Q54.206 |
| TWRK2S08 | Billing | `claimBilling`, `.create` | two windows at once; error after the draft leaves nothing; missing right on invoices; a part line with no taken row keeps its product, with the port empty and with `work.parts` off; goods and services to a business in another EU country | opus, high | fable, high | Q54.207 |
| TWRK2S09a | Settling | `settle`, pure on what one statement reads, and its writing; `left_with` | every row of the table in design 6.3; two part credits that make the whole; billed in part while in progress, then credited; `.skip`, then a wish; drafts put together between two reads; credited in full before T16I's job ran, with the move as a draft, and with TWRK4's port empty: billed again without product, the stock moves once, also when the draft is posted last; a warranty order with only lines at 0.00, posted: stays `closed`; a line at 0.00 beside others, the others credited in full: free again | opus, high | fable, high | Q54.208 |
| TWRK2S09b | Settling: who asks for it | `defineDraftSource`, `defineBillingSource`, `release`, `work.on_records` | deleted, line taken out, put together, credited whole and in part, each twice and at once with `create`; feature off; a credit note posted while the order moves; **this step owns `pending:TWRK2` of TFIN9** (its Q53.124, the check `pending-pairs` of TFIN13): the combined invoice with the real source `work` runs instead of the skipped test | opus, high | fable, high | Q54.208 |
| TWRK2S10 | The follower `billing` | states, figures, `.skip`, `billedTimeTotals` | billed while in progress, then finished; events late, twice, reversed; reason required; minutes and net against a second calculation | opus, high | opus, high | Q54.208, Q54.209, Q54.215 |
| TWRK2S11 | Screen: ready-made jobs and rates | screen 5 of design section 16 | component tests of every state; `e2e/work-jobs.spec.ts` (new); a job without prices | opus, high | opus, high | Q54.216 |
| TWRK2S12 | Screen: estimate | screen 6 of design section 16 | component tests of every state; `e2e/work-estimate.spec.ts` (new); an unpriced line stops the button | opus, high | opus, high | Q54.216 |
| TWRK2S13 | Screen: billing one order | screen 7 of design section 16 | component tests of every state; `e2e/work-billing.spec.ts` (new); bill, delete the draft, bill again | opus, high | opus, high | Q54.216 |
| TWRK2S14 | Measuring | KWRK1, KWRK3, KWRK9, KWRK11 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK2S15 | Acceptance and documents | ARCHITECTURE, HOWTO where a pattern is new, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |
| TWRK2S16 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Carried into the steps

From the reading of the design on 24 December 2026; the step named does it and tests it.

- S05: the PDF job stores its file with the record locked, only at the version it read and where no row `record` stands (design 6.11); test: an erasure while it runs.
- S04: an estimate keeps its order from being removed (`order` with `onDelete: block`).
- S09b: the system's move from `closed` to `done` after a full credit leaves `finished_at`, sends no `work.order.finished` and wants no reminder.
- S08: `claimBilling` asks again, under its lock, for the action `bill`, and every refusal of Q54.206; it compares `part` (the number of the bill, `items[].part`) with `bill_count`, else `already_billed`; what TFIN9 checked before does not count.
- S08: T16I is no need of this track. Its case (stock moves once) runs against T16I when it is in `main`, else against a stand-in that takes lines with a product; the closing step of whichever is later runs the real one.

## Acceptance of the track

1. An estimate with one unpriced line cannot be sent or billed; the answer names the line (13.04).
2. The customer accepts two of three lines; the invoice holds two.
3. A draft invoice is deleted: the order is still there and can be billed again (13.03). A posted one: the order is closed. Credited in full: it can be billed again.
4. Two people press "bill" at once: one invoice.
5. A private person is invoiced without a company record.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migration 5410 runs; no variable is needed; nothing changes until `work.estimates` or `work.billing` is on.
