# Spec of track T15S: issuing and sending invoices

Part 15 of `docs/plan/BUILD_ORDER.md`, the issuing half of work group M2 (and the stored PDFs of
L2) of `docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D10, D17 to D19, sections
3.4, 4.7, 5, 6, 8, 9, 10 "Issuing"); it holds the exact names and this spec points at them.
Step ids are `T15SS01` to `T15SS16`. Migrations: tenant `1530_invoicing_deliveries.sql`,
`1531_einvoice_senders.sql`. No online step. Branch `claude/final-build-t15s`. Needs: T15I
(invoices), T10A (print templates and server PDFs), T09C (e-mail from the tenant's domain), T15X
(`@erp/einvoice`); T15V comes through T15I.

Re-cut of 9 December 2026 (country packs; `docs/design/part-15.md` section "Country packs re-cut (9
December 2026)", R9): the legal mentions printed on an invoice, the date and number formats, and whether
an e-invoice is made and Peppol offered come from the entity's country pack (through T15I, which brings
T14K). The Swedish pack names Peppol BIS Billing 3.0 (T15X) and the Swedish mentions; the US pack names
no e-invoice format, so a US invoice is a PDF/A-3 without embedded XML and is sent by e-mail only.

Words: the *render* is the one stored PDF/A-3 of a posted invoice with its *e-invoice* (UBL XML)
embedded; a *delivery* is one attempt to send it by e-mail or Peppol; a *sender* is a legal
entity registered with the Peppol access point.

## Where the track starts

- From T15I: the invoicing types and template, `postInvoice`, the event `invoicing.document.posted`,
  the operational columns `render_state` and `delivery_state`, the invoicing settings
  (`print_page_id`, `email_page_id`, `sender_id`, `peppol_id`, accounts), the `invoicing` group and
  hook member, the page `invoicing_pages.json`, the K1 and K2 files.
- From T15D: `storeDocumentFile`, `documentRenders`, `renderDownloadAllowed`, `readChildren`,
  `writeSystemColumns`, the registry helpers.
- From T10A: `renderDocumentPdf` (`strict`, `pdfa`, `embeds`), `PrintStrictError`,
  `renderEmailTemplate`, `listTemplates`, the print blocks (`print.document`, `print.lines`,
  totals, image), queue `pdf` (`docs/design/part-10.md` 10.1).
- From T09C: `sendEmail` with `tenant: { id, audience: 'external', kind: 'invoice', ref, senderId }`,
  attachments, the result statuses, `EmailSendError.transient`, `onEvent('email.status')`,
  `emailMessage` (`docs/design/part-09.md` 10.1).
- From T15X: `EInvoice`, `toUbl`, `checkInvoice`, `parseParticipantId`; from T15V:
  `einvoiceAdapter()`, `EInvoiceError`.
- From T07A: `notify` and `defineNotificationKind`; from T12D: action `export` and
  `store.allows`; from T03: `signDownload`; from T02A: `defineJob`, `onEvent`, `defineSchedule`.
- The planner compares these names with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q15.80 Tables.** `1530` and `1531` as design 3.4; Drizzle, factories, extras; tenancy.md §1.4
  with a record line.
- **Q15.81 Print and e-mail templates.** `templates/crm/objects/invoicing_print.json` (the legal
  print template and the e-mail template of design 4.7; the title follows `kind`; exemption texts
  and payment details printed); the template stays sound and `print.preview` lists no strict problem for the `admin` and `finance` roles.
- **Q15.82 The e-invoice model.** `packages/server/src/invoicing/einvoice-model.ts`
  `buildEInvoice` (design 4.7), with the `usedFieldIds` complete; permissions.md §6.1, §6.2 and the
  allow list with this importer and a record line; every sample of T15X's golden set reproduced
  from records.
- **Q15.83 Render job.** `invoicing.render` (design D17, 4.7): UBL and its rule issues stored as
  `einvoice`, the PDF/A-3 with the UBL embedded stored as `pdf`, each once; `render_state`; strict
  refusal marks `failed` and notifies the poster (kind `invoicing.render_failed`); a stored file is
  never replaced; `invoicing.documents.render` retries under the admin's permissions when no `pdf`
  is stored.
- **Q15.84 Files and download.** `invoicing.documents.files` and `.download` (design 4.7, D10): read,
  action `export`, every used field visible; a signed link of five minutes.
- **Q15.85 Sending.** `invoicing.documents.send`, job `invoicing.send` and
  `tenant.invoicing_deliveries` (design D19, 4.7): e-mail with the PDF and the XML from the sender
  of the settings; `held` and `limited` shown; Peppol only with `invoicing.peppol`, a registered
  sender, no rule error and a reachable receiver; `delivery_state` follows.
- **Q15.86 Status.** Job `invoicing.delivery.email` on `email.status` (only its own message ids);
  schedule `invoicing.peppol.poll` every 300 s, at once without a pending delivery, at most 50 per
  run.
- **Q15.87 Peppol senders and lookup.** `invoicing.peppol.senders.list`, `.register`,
  `invoicing.peppol.lookup`; feature key `invoicing.peppol`, in no plan (the section on the invoicing settings page is deferred to UI_DEFERRED.md, owner 9 December 2026).
- **Q15.88 Block.** Hook members added to `invoicing` (files, render state, deliveries, send by
  e-mail or Peppol). The block `invoicing.delivery` (registered, lazily loaded, in
  `docs/BLOCKS.md`) and its node on the "Invoice" page are deferred to UI_DEFERRED.md (owner, 9
  December 2026).
- **Q15.89 Isolation and permissions.** K1 cases 12 and 13 (a case per job) and K2 case 7 of design
  section 5; reviewer item 7 examined by an agent that did not see the work.
- **Q15.91 Pack rules in issuing.** The render reads the entity's pack (`entityPack`, the version
  applied at posting time is the pack's current one: the render runs right after posting and its file
  is stored once): `legalMentions(pack, facts)` with the invoice's facts (categories and determination
  reasons of its lines, kind, buyer business and EU membership, foreign currency) printed through the
  print template's data member `legalMentions` and listed in `usedFieldIds`; dates and amounts formatted
  with the pack's `locale`; the e-invoice built and embedded only when the pack names a format
  (`einvoice.default`), else the PDF/A-3 alone and `render.einvoice: 'none'`; `invoicing.documents.send`
  with channel `peppol` for such an entity is `VALIDATION` `no_einvoice_format`; a required seller field
  of the pack that is empty is a strict refusal of the render naming the field.
- **Q15.90 Documents.** `docs/ARCHITECTURE.md` (issuing and sending), `docs/BLOCKS.md`,
  `docs/RUNBOOK.md` (a failed render, a Peppol delivery that failed, PDF/A not confirmed by the
  stand-in), `docs/HUMAN_TODO.md` (nothing new beyond T15V's lines unless the builder found a gap),
  `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KS1 one stored file | 100 %: one `pdf` and one `einvoice` per posted invoice after any number of renders and retries | `pnpm test packages/server/test/invoicing/render.test.ts` |
| KS2 e-invoice from records | the six golden samples of T15X equal when built from records | `pnpm test packages/server/test/invoicing/einvoice-model.test.ts` |
| K1 isolation leaks | 0; two tables, every new procedure and the four jobs covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

After the CRM upgrade with this track: a few seconds after posting, the invoice shows its PDF and
XML; "Send by e-mail" sends both from the company's own address; with `invoicing.peppol` and the
company registered as a sender, "Send by Peppol" delivers to buyers on the network, and the status
follows on the invoice.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`invoicing_deliveries`) | T15SS01 |
| `docs/contracts/permissions.md` | §6.1, §6.2 and `system-importers.allow.json` | T15SS03 |

Each with a `- CONTRACT` line and the review report of its step naming the file.

## Out of scope

- Receiving e-invoices; national formats other than Peppol BIS; reminders (T15W).
- Regenerating a stored file; bulk printing of many invoices in one file.
- The Peppol access-point contract (the owner, design section 8).

## Decisions taken by default

- One stored PDF/A-3 with the UBL inside, rendered once as the poster (design D17).
- Storecove behind the adapter; e-mail and Peppol as two channels of one send (design D18, D19).
- Peppol status by polling every five minutes (design D19).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T15SS08 (part), T15SS09 | Block `invoicing.delivery` (files, render state, deliveries, send by e-mail or Peppol), registered, lazy, `docs/BLOCKS.md`, its node on the "Invoice" page; the Peppol section of the invoicing settings page | `invoicing.documents.files`, `invoicing.documents.render`, `invoicing.documents.send`, `invoicing.peppol.senders.list`, `.register`, `invoicing.peppol.lookup` |
| old T15SS11 | `e2e/invoicing-send.spec.ts` (post, see both files, download the PDF, send by e-mail to the stand-in, register a fixture sender, send by Peppol, see delivered); the block in the accessibility scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T15SS10 → T15SS09, T15SS12 → T15SS10, T15SS13 → T15SS11, T15SS14 → T15SS12, T15SS15 → T15SS13, T15SS16 → T15SS14, T15SS17 → T15SS15; removed: T15SS09, T15SS11.

## Step outline

Tier and effort are suggestions. T15SS01, T15SS03, T15SS04, T15SS06 and T15SS10 read records as
the system or decide who may download and send; their review is by Fable at `high`, an agent that
did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15SS01 | Tables | build | `1530`, `1531`, Drizzle, factories, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate`, `pnpm test packages/db` | opus, high | fable, high | Q15.80 |
| T15SS02 | Templates | build | `invoicing_print.json` (print and e-mail), the strict-problem test for `admin` and `finance`. Proven by the template test, `pnpm seed:templates` | sonnet, high | opus, high | Q15.81 |
| T15SS03 | E-invoice model | build | `einvoice-model.ts`, permissions.md §6.1/§6.2 and the allow list with a record line, `einvoice-model.test.ts` (KS2). Proven by the test, `pnpm test:contract` | opus, high | fable, high | Q15.82 |
| T15SS04 | Render job | build | `invoicing.render`, `invoicing.documents.render`, the notification kind, `render.test.ts` (KS1, strict refusal, retry, embedded file). Proven by the test | opus, high | fable, high | Q15.83 |
| T15SS05 | Pack rules in issuing | build | The pack read in the render, `legalMentions` in the print data and `usedFieldIds`, locale formats, the no-format path, the Peppol refusal; `render-pack.test.ts` (Swedish reverse charge and F-tax mentions, a US invoice without XML, an empty required field). Proven by `pnpm test packages/server/test/invoicing/render-pack.test.ts` | opus, high | opus, high | Q15.91 |
| T15SS06 | Files and download | build | The two procedures and tests (the used-field rule, `export`). Proven by `pnpm test packages/server/test/invoicing/files.test.ts` | opus, high | fable, high | Q15.84 |
| T15SS07 | E-mail sending | build | `invoicing.documents.send` (`email`), job `invoicing.send`, deliveries, `invoicing.delivery.email`, tests. Proven by `pnpm test packages/server/test/invoicing/send.test.ts` | opus, high | opus, high | Q15.85, Q15.86 |
| T15SS08 | Peppol | build | Senders, lookup, the `peppol` channel, the poll, the feature key, tests with the fixture. Proven by `pnpm test packages/server/test/invoicing/peppol.test.ts` | opus, high | opus, high | Q15.85 to Q15.87 |
| T15SS09 | Hook members | build | The `invoicing` hook members for files, render state, deliveries and sending; tests. Proven by `pnpm test packages/blocks/test/invoicing` | sonnet, high | opus, medium | Q15.87, Q15.88 |
| T15SS10 | Isolation and matrix | test | K1 cases 12 and 13, K2 case 7. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q15.89 |
| T15SS11 | Integration | integrate | Post, render, send through both channels with T15I's flow; repairs. Proven by `pnpm verify` | opus, high | opus, high | all |
| T15SS12 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q15.80 to Q15.89 |
| T15SS13 | Samples for the owner | build | `pnpm print:samples` (T10A's tool) gains a posted invoice and credit note; their PDFs written where T10A writes samples. Proven by running it | sonnet, medium | sonnet, medium | Q15.81 |
| T15SS14 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the two migrations; result in the report | sonnet, medium | none | Q15.80 |
| T15SS15 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; KS1, KS2 in the report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T15SS16 | Documents | docs | The lines of Q15.90. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.90 |

Order: T15SS01 and T15SS02 first; T15SS03 after T15SS01; T15SS04 after T15SS02 and T15SS03;
T15SS05 after T15SS04; T15SS06 after T15SS05; T15SS07 after T15SS06; T15SS08 after T15SS07; T15SS09 after T15SS08; T15SS10 after T15SS08; then T15SS11 to T15SS16 in
order.
