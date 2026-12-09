# Spec of track T17E: purchase orders printed and e-mailed

Part 17 of `docs/plan/BUILD_ORDER.md`, work groups M4, F7 and F15 of `docs/plan/ROADMAP.md`: a placed
purchase order is printed from a template print page and e-mailed to the supplier from the tenant's own
domain. The design is `docs/design/part-17.md` (D26, sections 4.11, 5, 9, 10); part 10's design
(`docs/design/part-10.md` 10.1) and part 9's (`docs/design/part-09.md` 10.1) define the renderer and the
sender. Step ids are `T17ES01` to `T17ES07`. No migration, no online step. Branch `claude/final-build-t17e`.
Needs: T17O (placed orders, `sent_at`, the contract group, `purchasing.summary`), T10A (print templates,
`renderDocumentPdf`) and T09C (`sendEmail` from the tenant's domain).

Words: a *print page* is a page whose root block is `print.document` (part 10); *strict* rendering refuses to
print a field the person may not see; a *job* runs outside the request (part 2).

## Where the track starts

- From T17O: `rt_purchase_order` with `sent_at` (operational), `purchasingTypes`, the contract group composed
  per file, the hook member `purchasing`, `purchasing.summary`; `company.json`.
- From T10A: `renderDocumentPdf(db, { tenantId, userId, pageId, recordId, strict })`, `PrintStrictError`,
  `findTemplate(config, pageId, 'print.document')`, the print page format with `print.lines`.
- From T09C: `sendEmail({ to, subject, html, text, attachments, tenant: { id, audience: 'external', kind,
  ref }, idempotencyKey })`, `EmailSendError` (`transient`), its kinds (if a closed list, `purchase_order` is
  added there).
- From T02A: `defineJob`, `enqueueJob`, queue `pdf`, a K1 case per job. From T07A: `notify` and
  `defineNotificationKind`.
- The planner compares every name above with the merged code; where one differs, the merged name is used and
  the behaviour of the design stays.

## Requirements

- **Q17.81 Print page.** `templates/crm/objects/purchasing_print.json` (design 4.11), page id made once with
  `newId()`; `company.json` field `order_email` (email); the page renders a placed order with its lines in
  `print.preview`; the template sound and published by `pnpm seed:templates`.
- **Q17.82 Send.** `packages/server/src/purchasing/send.ts` with `sendOrder` and the procedure
  `purchasing.orders.send` in `purchasing-send.ts` (feature `purchasing.send`, "Placed purchase orders are
  e-mailed to the supplier", in no plan): action `post`, `not_placed`, recipient order (`to`, `order_email`,
  `billing_email`, `no_recipient`), one change with `claimCommand` that queues the job.
- **Q17.83 The job.** `purchasing.order.send` (queue `pdf`, feature `purchasing.send`), registered in
  `registerServerJobs()`: renders as the person with `strict: true`; sends with kind `purchase_order`, the PDF
  attached, the job's idempotency key; writes `sent_at` and the audit `purchasing.order.sent` after `sent`;
  a strict refusal or a permanent refusal notifies the person (kind `purchasing.send_failed`) and ends; a
  transient error throws.
- **Q17.84 Proof and client.** `packages/server/test/purchasing/send.test.ts` (a send, a repeated command, a
  repeated delivery: one e-mail, KS; no recipient; a hidden field; a transient error retried); the send function of the purchasing hook (the "Send" button in `purchasing.summary` with a recipient field is deferred to UI_DEFERRED.md, owner 9 December 2026); K1 case 15 and K2 case 9 of design section 5;
  reviewer item 7 (the job) examined by an agent that did not see the work.
- **Q17.85 Documents.** `docs/ARCHITECTURE.md` (sending orders), `docs/RUNBOOK.md` (an order that was not sent:
  the notification, the hidden field), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KS send once | a repeated `commandId` and a repeated job delivery send one e-mail | `pnpm test packages/server/test/purchasing/send.test.ts` |
| K1 isolation leaks | 0; the procedure and the job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

With `purchasing.send` on: a placed order has "Send", which e-mails its PDF to the supplier from the company's
own domain and records when it was sent. Tenants can change the print page like any print template.

## Frozen clauses changed

None.

## Out of scope

- Storing the PDF (an order is not a legal document); order confirmations from suppliers; Peppol orders.

## Decisions taken by default

- The PDF is made and sent by a job, as the person who asked, with strict printing (design D26).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T17ES04 (part) | "Send" button with a recipient field in the `purchasing.summary` block (itself deferred with T17O) | `purchasing.send` through the purchasing hook |

## Step outline

Tier and effort are suggestions. T17ES03 adds a job that reads tenant data and sends it out of the platform;
its review is by Fable at `high`, an agent that did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17ES01 | Print page | build | `purchasing_print.json`, `order_email`; a preview test. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, medium | Q17.81 |
| T17ES02 | Send procedure | build | `send.ts` `sendOrder`, `purchasing-send.ts`, `purchasing.send`, tests. Proven by `pnpm test packages/server/test/purchasing/send.test.ts` | opus, high | opus, high | Q17.82 |
| T17ES03 | The job | build | `purchasing.order.send` and its registration, the notification kind, K1 case 15, K2 case 9; tests (KS). Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.83, Q17.84 |
| T17ES04 | Hook function | build | The send function of the purchasing hook, catalog keys, tests. Proven by `pnpm test packages/blocks/test/purchasing` | sonnet, high | opus, medium | Q17.84 |
| T17ES05 | Integration and harden | integrate | An order placed and sent through the API with the stand-in sender and renderer; repairs. Proven by `pnpm verify` | opus, medium | opus, medium | all |
| T17ES06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; KS in the report | sonnet, medium | none | all |
| T17ES07 | Documents | docs | The lines of Q17.85. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.85 |

Order: T17ES01 and T17ES02 first; T17ES03 after T17ES02; T17ES04 after T17ES03; then T17ES05 to T17ES07 in
order.
