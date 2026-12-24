# Spec of track TWRK2: ready-made jobs, estimates and billing

Part 54 (`docs/design/part-54.md`, sections 4.1 to 4.3, 6.2, 6.3). Rates and ready-made jobs, an estimate the customer answers line by line, and one draft invoice from finished work that never holds unpriced work and is never made twice (build report 13.03, 13.04).

Step ids are `TWRK2S01` and so on; requirement ids `Q54.<n>`. Migrations 5410 to 5419. Feature keys `work.estimates`, `work.billing`. Branch `claude/final-build-twrk2`.
Needs: TWRK1 and T15I in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TWRK1: types `work_order`, `work_line` with the system columns `approval` (`none`, `asked`, `approved`, `declined`), `estimate`, `invoice`, `invoice_line`; `bill_state`; the guard; `defineOrderCheck`; the system store.
- T15I: types on `rt_invoice` and `rt_invoice_line` (`unit_price` is required); `invoicing.documents.fromQuote` makes a draft inside a change through the caller's store; event `invoicing.document.posted`. Asked of T15I: `createDraftInChange(c, { customerId, legalEntityId, currency, lines }): Promise<{ id; lineIds }>`. If it is not there, S07 takes the body of `fromQuote` out into that function without changing what it does.
- `packages/tax`: `lineNet`, `calculateDocument`. `packages/money`. No tax rate is typed.
- PDF: `renderDocumentPdf` (`packages/server/src/print/render.ts`), queue `pdf`.
- TFIN6 (chain C) will make one invoice for several jobs with `billableWork` and `claimBilling` of this track.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); `store.allows(type, action, id)`; lock; look again; write through the system store of `packages/server/src/work/system.ts` (the only file that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/work.ts`. Migrations are additive and use this track's numbers only.
- Every procedure names its feature key, has a K1 and a K2 case and a row with its class in `packages/server/src/assistant/rules/work.ts` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours (parts 15 to 18, 48, 50, 52) are called only through `packages/server/src/work/ports.ts`, which has a stand-in for each.
- Neutral words in code. Words of one trade only in a pack. Built-in text from the catalog; labels are language maps. No new screen: a line in `autobuild/UI_DEFERRED.md` instead.
- Events and logs carry ids and states, never text, names or prices. A job may be killed at any point and may run twice.
- A missing variable switches the feature off and says so; it never stops an app.
- Lists that several tracks add to get one line, in the order of the key.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, the KPIs below, K1 and K2 with the current `main` merged in.

## Requirements

- **Q54.201 Rates.** Record type `work_rate`: name, amount per hour, currency, branch, valid from. A line of kind `work` may name one; price and quantity in hours are filled in and can be changed.
- **Q54.202 Ready-made jobs.** Types `work_job` (name, words, order types, classes of unit, minutes, fixed price or by rate) and `work_job_line`. `work.jobs.apply({ orderId, jobId, commandId })` adds its lines at the end; each keeps `origin_line`. A job from a pack has no prices: its lines are unpriced until the company sets them.
- **Q54.203 Sending an estimate.** `work.estimates.send({ orderId, lineIds, validUntil, commandId })`: refuse `unpriced_work` with positions; next version; earlier open one becomes `replaced`; lines become `asked`; row in `rt_work_estimate` with the total from `calculateDocument`; PDF by the job `work.estimate_pdf`; the file and its SHA-256 are written once. The order moves to `waiting_approval` if it is in progress.
- **Q54.204 Answering.** `answerEstimate(c, { estimateId, approve, decline, by, how })` names every line of the version exactly once; one answer; `estimate_answered`, `estimate_not_open`, `lines_do_not_match` otherwise. Staff use `work.estimates.answer`; TWRK7 uses the same function for the link. Above `signatureAbove` only `how: signature` counts.
- **Q54.205 Changing afterwards.** `.withdraw` frees the lines of an open version. `work.lines.reopen` takes back an approval; the line then needs a new answer if the setting asks for one. An open version past its date counts as `expired` when read; no job is needed.
- **Q54.206 What can be billed.** `billableWork(c, orderIds)`: billable lines without an invoice, not `asked`, not `declined`; orders locked in the order of their ids. Refusals `unpriced_work`, `approval_needed` (over `approvalAbove` and no answer), `internal_order`, `nothing_to_bill`.
- **Q54.207 Billing once.** `claimBilling(c, { orderIds, lineIds, invoice })` writes `invoice` and `invoice_line` under the lock and refuses `line_billed`. `work.billing.create` makes the draft with the caller's own store and claims in the same change; it needs the right `bill` and the right to create invoices.
- **Q54.208 When the invoice changes.** Draft deleted: lines free, `bill_state` anew. Posted: `part` or `billed`; all billed and `done` → `closed`. Fully credited: lines free, back to `done`. The state is always worked out from the invoices as they are, so events may come late, twice or in another order.
- **Q54.209 Closed without an invoice.** `work.billing.skip({ orderId, reason })` sets `not_billed` and closes; the reason is in the audit row.

## Questions answered

- **Q54.210 Do totals come from the computed fields?** No. Estimate and invoice calculate afresh with `packages/tax`. The computed totals are for lists.
- **Q54.211 Is worked time billed by itself?** No. TWRK8 shows worked beside planned minutes; the service desk changes the quantity.
- **Q54.212 May a person who cannot create invoices bill?** No. Both rights are needed.
- **Q54.213 How is a private person invoiced?** As T15I decides (A15-3). The order's `customer` has the same target as the invoice's.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KWRK1 (bill) | 1,000 rounds of 8 callers billing, deleting the draft, posting and claiming for TFIN6's function: every line on at most one living invoice, 0 invoices without marked lines | `node tools/kpi/work.mjs --only KWRK1 --gate` |
| KWRK3 | new procedures added: 0 hidden values, 0 system columns written | `--only KWRK3` |
| KWRK9 | PDF and state jobs killed after each write and run twice: one file, right state | `--only KWRK9` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `work.estimates` or `work.billing` is on.

## Independent review

**Fable, high** (code that moves money): billing twice, billing an internal order, a line changed between answer and invoice, rounding against `packages/tax`, late and repeated invoice events.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/work/{jobs-ready,estimates,billing}.ts`, migrations 5410 to 5419, types `work_rate`, `work_job`, `work_job_line`, `work_estimate`.

## Out of scope

The link for the customer and signatures (TWRK7), deposits and one invoice for several jobs (TFIN6), screens.

## Decisions taken by default

- Zero is a price; empty is not.
- Work may start before an answer; a setting forbids it.
- No limit above which an answer is needed, until the company sets one.
- A partial credit note changes nothing on the order.

## Screens for later

*Ready-made jobs and rates*; *estimate*: choose lines, send, see the answer; *billing*: what will be billed, what stops it. Procedures: `work.jobs.*`, `work.estimates.*`, `work.lines.reopen`, `work.billing.*`.

## Early starts

S01 to S05 need only TWRK1: nothing in them touches an invoice. S06 to S08 need T15I.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TWRK2S01 | Rates and ready-made jobs | types, `work.jobs.apply` | same command twice; 500-line limit; a pack job arrives unpriced | sonnet, medium | opus, high | Q54.201, Q54.202 |
| TWRK2S02 | Estimate table | 5410, type, rows only by the system | a person cannot create or change a row | opus, high | opus, high | Q54.203 |
| TWRK2S03 | Prices, pure | unpriced, totals, what needs an answer | against `calculateDocument` on 1,000 random orders; zero price passes | sonnet, medium | opus, high | Q54.203, Q54.206 |
| TWRK2S04 | Sending | `.send`, `.withdraw`, PDF job and template | two sends at once; killed job; file written once; lines locked while open | opus, high | opus, high | Q54.203, Q54.205 |
| TWRK2S05 | Answering | `answerEstimate`, `.answer`, `work.lines.reopen` | missing, foreign and double lines; second answer; expired; above the signature limit | opus, high | opus, high | Q54.204, Q54.205 |
| TWRK2S06 | What can be billed | `billableWork`, `.preview` | each refusal; declined and asked lines left out | opus, high | opus, high | Q54.206 |
| TWRK2S07 | Billing | `claimBilling`, `.create`, port `createDraftInChange` | two windows at once; error after the draft leaves nothing; missing right on invoices | opus, high | fable, high | Q54.207 |
| TWRK2S08 | Invoice events | `work.billing_sync` | deleted draft, posted, credited, partial credit; late, twice, reversed order | opus, high | opus, high | Q54.208 |
| TWRK2S09 | Without an invoice | `.skip` | reason required; not possible when a line has an invoice | sonnet, medium | opus, high | Q54.209 |
| TWRK2S10 | Measuring | KWRK1, KWRK3, KWRK9 in `tools/kpi/work.mjs`; K1 and K2 cases; time of K1 | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TWRK2S11 | Independent review | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired | opus, high | fable, high | all |
| TWRK2S12 | Acceptance and documents | ARCHITECTURE, UI_DEFERRED, HOWTO where a pattern is new, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/work/` | sonnet, medium | opus, high | all |

## Acceptance of the track

1. An estimate with one unpriced line cannot be sent or billed; the answer names the line (13.04).
2. The customer accepts two of three lines; the invoice holds two.
3. A draft invoice is deleted: the order is still there and can be billed again (13.03). A posted one: the order is closed.
4. Two people press "bill" at once: one invoice.
5. All KPIs of this page pass; `pnpm verify` exits 0.

## Deploy

Deploy: migration 5410 runs; no variable is needed; nothing changes until `work.estimates` or `work.billing` is on.
