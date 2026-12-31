# Design of part 15: invoicing

Part 15 of `docs/plan/BUILD_ORDER.md`, work groups L2 (documents with financial-grade guarantees)
and M2 (invoicing) of `docs/plan/ROADMAP.md`. Requirement ids are `Q15.<n>`. Migrations and
online steps use the numbers `1500` to `1599`. The part is cut into nine tracks; each has its
own spec under `autobuild/specs/<track id>/SPEC.md`.

| Track | What it builds | Needs | Steps | Numbers | Spec |
| --- | --- | --- | ---: | --- | --- |
| T15T | The package `@erp/tax`: EU countries, VAT-number shapes, tax categories, starter tax codes, the VAT rules, exact document calculation | none | 8 | none | `autobuild/archive/T15T/SPEC.md` |
| T15X | The package `@erp/einvoice`: the EN 16931 model, the Peppol BIS Billing 3.0 UBL writer, the rule checker, Swedish OCR references | none | 9 | none | `autobuild/archive/T15X/SPEC.md` |
| T15V | Two outside services behind adapters with stand-ins: the EU's VIES VAT-number check and a Peppol access point | none | 9 | none | `autobuild/archive/T15V/SPEC.md` |
| T15K | Tax setup in a workspace: tax codes with dated rates, registrations, starter sets, VAT-number checks, the Tax settings page | T14E, T15T, T15V | 13 | tenant `1500` to `1502` | `autobuild/archive/T15K/SPEC.md` |
| T15D | Document foundations (L2): the registry of typed tables, database guards, the three invoice tables, system writes, numbers taken at posting, period locks, stored document files | T14N | 19 | tenant `1510` to `1513` | `autobuild/archive/T15D/SPEC.md` |
| T15I | Invoices (M2): template content, draft totals, posting, credit notes, payments, the invoice blocks and settings | T15D, T15K, T12D | 21 | tenant `1520`, `1521` | `autobuild/archive/T15I/SPEC.md` |
| T15S | Issuing and sending: the invoice print template, the stored PDF/A-3 with its e-invoice, e-mail from the tenant's domain, Peppol delivery | T15I, T10A, T09C, T15X | 17 | tenant `1530`, `1531` | `autobuild/specs/T15S/SPEC.md` |
| T15W | Invoices in workflows: the step `invoicing.post`, an approval workflow and an overdue reminder in the template | T15I, T08E | 6 | none | `autobuild/specs/T15W/SPEC.md` |
| T15Q | A quote becomes an invoice | T15I, T10D | 5 | none | `autobuild/specs/T15Q/SPEC.md` |

Words used below. A **document** is a record whose type lives in a typed table registered as a
document table; it is a **draft** until it is **posted**, after which it never changes except in
a few named "operational" columns (what was paid, what was credited, whether its file was made).
A **credit note** is a document that cancels all or part of a posted invoice. A **typed table**
is a tenant table created by a migration that holds the records of one record type in columns
instead of one JSON object (records.md §1.5). A **system column** is a column of a typed table
that only platform code writes; a person's save never sets it. A **tax code** is a tenant's
named tax treatment (`S25`: standard rate 25 %) with dated rates. A **tax category** is one of
the letters of the EU standard list UNCL5305 that every EN 16931 invoice uses (`S` standard, `Z`
zero, `E` exempt, `AE` reverse charge, `K` intra-EU supply of goods, `G` export, `O` outside the
scope of VAT). **EN 16931** is the EU's common semantic model of an invoice; **UBL** is the XML
syntax Peppol uses to carry it; **Peppol BIS Billing 3.0** is Peppol's profile of EN 16931 in
UBL; **Peppol** is the network that carries e-invoices between **access points**; a **participant
id** is `<scheme>:<id>` (Swedish organisation numbers use scheme `0007`). **VIES** is the
European Commission's service that says whether an EU VAT number is registered. A **period
lock** says "nothing dated on or before this day may be posted in this area for this entity".

## 1. What this part delivers

A tenant's admin switches invoicing on, sets up tax codes (a Swedish starter set is one click),
and staff apply the template upgrade that brings the types Invoice, Invoice line, Tax line and
Product, their pages and roles. People write draft invoices with lines; amounts and VAT are shown
as they type. Posting an invoice checks it, decides the tax of every line under the EU VAT rules
(domestic, intra-EU reverse charge and intra-EU supply of goods after a VIES check, exports),
takes the next number of a gap-free series per legal entity and fiscal year, converts the totals
into the entity's base currency with the rate of the day, copies the seller's details onto it,
and makes it unchangeable: the database itself refuses any later change, any deletion and any
posting into a locked period. A posted invoice is corrected only by a credit note. Payments are
recorded against posted invoices. On posting, the invoice's PDF is rendered once from the
tenant's print template as PDF/A-3 with its EN 16931 e-invoice embedded, and both files are
stored for good. The invoice is sent by e-mail from the tenant's own domain or, when the buyer
has a Peppol id, through a Peppol access point. Admins lock periods per entity. Workflows can
post invoices and ship with an approval workflow and an overdue reminder. A quote of the CRM
becomes a draft invoice with one click. Everything visible is behind feature keys that start
off; template content reaches a tenant only when staff apply the upgrade.

What stays out:

- US and Canadian sales tax through a tax service: `docs/REQUIREMENTS.md` section 7 and C4 put
  Sweden and the EU format first and other countries "as customers need them"; the tax
  interface (`determineTax`, section 4.1) is where that adapter will plug in (section 11).
- One-stop-shop returns, VAT returns, SAF-T or any filing: decision 024 keeps filing out of scope;
  part 18 prepares figures.
- Receiving e-invoices from suppliers (part 17 may add it on the same access point adapter).
- Document-level allowances and charges, prepaid amounts, rounding lines, invoices in more than
  one currency per line, recurring invoices (a workflow can create drafts), dunning fees.
- The general ledger, chart of accounts, revenue accounts per product (part 18).
- Stock, warehouses, deliveries (part 16); purchase invoices (part 17).
- Converting a posted document's numbers or files ever again: nothing posted is regenerated.
- A fiscal calendar other than twelve months from the entity's start month (part 14, D11).
- Webhooks for invoice events (`invoice.posted`, T09E's registry, `docs/design/part-09.md` 2.22):
  a later small change, section 11.

## 2. Design decisions

### Tracks

**D1. Nine tracks.** The work splits by what each piece needs.

- T15T and T15X are pure code with no workspace import and no tenant data. They need nothing
  and start today.
- T15V is two adapters and their stand-ins under `packages/server/src/adapters/`, with live
  tests. It reads and writes no tenant table and imports no unmerged code, so it starts today.
  The table of VAT checks and the procedure that calls VIES are T15K's, because a check
  normalizes the number with `@erp/tax` and records who asked in a tenant table.
- T15K needs T14E (tax registrations and the seller's country belong to a legal entity), T15T
  (codes, shapes, starter sets) and T15V (the VIES adapter). It edits no file of the document
  tracks except the shared lines named below, so it runs beside T15D.
- T15D is the guarantee "a posted document never changes" (L2). It extends the record store
  (registry, system columns, system writes) and T07D's numbering (numbers at posting), so it
  needs T14N, which brings T07D, T14F (the `legalEntity` field), T14E and T03 (history, files,
  repeat-safe commands).
- T15I is the invoicing module on top. It needs T15D, T15K (tax codes, VAT checks) and T12D
  (named actions: a separate right to post and to record payments, D12).
- T15S needs T15I plus the three things it sends with: T10A (print templates and the PDF render),
  T09C (e-mail from the tenant's domain), T15X (the e-invoice). T15V comes through T15K.
- T15W needs T15I and T08E (step runners). T15Q needs T15I and T10D (the quote type).

Rejected: one track of 30 steps (the draft in `autobuild/tracks.json`): it would wait for T08E,
T10A and T09C before building anything and then run about a hundred steps in a row. Rejected:
L2 and M2 as two tracks only: the libraries and the adapters need nothing and would wait behind
T14N for no reason, and workflows and quotes would hold the module behind T08E and T10D.

Files where two tracks of this part add lines (a later track adds to what an earlier one merged;
T15T, T15X and T15V, the only ones that can run at the same time with each other, share only the
two check files, where each adds its own line):

| File | Tracks | What each adds |
| --- | --- | --- |
| `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` | T15T, T15X | the packages `tax`, `einvoice` and their allowed importers |
| `packages/server/src/adapters/index.ts`, `.env.example` | T15V | two adapters, their variables |
| `packages/config/src/features.ts` | T15K, T15D, T15I, T15S, T15W | `finance.tax`; `finance.periods`; `invoicing.core`; `invoicing.peppol`; `invoicing.workflows` |
| `packages/api-contract/src/contract/finance.ts`, `schemas/finance.ts`, `packages/server/src/procedures/finance.ts` | T15K and T15D (they may run at the same time: whichever merges first creates the files, the other adds its lines) | `finance.tax.*`, `finance.vat.*`; `finance.periods.*` |
| `packages/api-contract/src/contract/invoicing.ts`, `schemas/invoicing.ts`, `packages/server/src/procedures/invoicing.ts` | T15I creates; T15S, T15Q add | procedures |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T15K or T15D, T15I | the groups `finance`, `invoicing` |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `client-role.extras.json` | T15K, T15D, T15I, T15S | their tables |
| `packages/server/test/isolation-inputs/finance.ts`, `isolation/part-15.test.ts`, `packages/permissions/test/matrix/part-15.test.ts` | T15K, T15D, T15I, T15S, T15W, T15Q | their cases of section 5 |
| `templates/crm/objects/roles.json`, `company.json` | T15I (T15S, T15Q one node each) | rules for the new types; the company's invoicing fields |
| `templates/crm/objects/invoicing_pages.json` | T15I creates; T15S, T15Q add one block node each | pages |
| `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` | T15I creates `invoicing`; T15S adds members | optional hook members |
| `apps/client/src/router.tsx`, `views/shell.tsx`, `views/settings/invoicing.tsx` | T15K, T15D, T15I; T15S adds a section to the invoicing page | routes, menu lines |
| `packages/i18n/locales/*` | all but T15T, T15X, T15V | namespaces `tax`, `finance`, `invoicing` |
| `registerServerJobs()` | T15I, T15S | jobs |
| `permissions.md` §6.1, `system-importers.allow.json` | T15I, T15S | importers of `@erp/records/system` |

Files shared with tracks of other parts, where a merge keeps both sides: `packages/records/src/store/write.ts`,
`get.ts`, `numbers.ts`, `model/schema.ts`, `contract.ts` (T02B, T03, T07D, T12C, T12D, T14F,
T14N); `templates/crm/objects/roles.json`, `company.json`, `pages.json` (T10D);
`packages/config/src/format/schema.ts` (T03, T04, T07D, T14F); `tools/checks/egress-allow.json`
(T08A, T10P, T14R); `docs/contracts/*.md` (record lines of many tracks).

### Documents (L2)

**D2. Documents are records in typed tables.** `docs/plan/DATA_MODEL.md` 6.3 and decision 007
plan "system record types": typed tables created by migrations, with the custom-field mixin
`extra` and the document mixin. Invoices are records of types whose `storage` is `table`, so
every part of the platform that knows records works on them unchanged: lists, forms, filters,
totals, permissions and field rules, history (T03), print templates (T10A takes a record type),
workflows (T08E triggers on record events), the AI layer, CSV export. Fields a tenant adds go to
`extra`. Rejected: tables of their own with their own procedures and screens (every builder
feature rebuilt for one module, and print templates and workflows would not reach them);
invoices in the shared `tenant.records` table (the database could not guard a posted row's
columns, and money columns would be JSON).

**D3. A registry of typed tables, enforced by the schema check.** Today a record type may name
any table matching a name pattern (`packages/records/src/model/schema.ts`), and `tableOf` reads
from it; nothing ties a table to its columns. A tenant admin could point a new type at an invoice
table and write rows past the module's rules. The registry `TYPED_TABLES`
(`packages/records/src/model/typed-tables.ts`, one file per module under `typed-tables/`) declares
each typed table, its columns with their kinds, which columns are system or operational, whether
its rows are made only by the system, and whether it is a document table or a line table of one.
`schemaIssues` refuses a type on an unregistered table, a second type on the same table, a
column the table does not declare or of another kind, and (for tables marked `mapAll`) a declared
column that no live field maps. Because `stackIssues` runs `schemaIssues` (configuration.md
§4.2) and no version is written with an issue (§4.5), a tenant can neither publish a type on an
invoice table nor tombstone a system field of the template's invoice type. `rt_sample` is
registered as it is, so the frozen sample schema stays sound. Rejected: an allow-list of table
names only (column kinds would still be unchecked); a check in the server's publish path only
(templates are published by staff through another path; the schema check covers both).

**D4. System columns are dropped from a person's save; system-row tables refuse a person's
write.** As T07D drops sent values of computed fields (`dropComputed`), the store drops values
sent for fields mapped to system columns (`dropSystem`) on `create` and `update`, for every
caller, the system policy included. A type on a table with `rows: 'system'` (the tax lines)
refuses `create`, `update` and `remove` from the store with `ForbiddenError`; only the system
writes of D7 make its rows. Rejected: marking the fields read-only in roles (a tenant edits
roles); refusing instead of dropping (a form that sends the whole record would fail).

**D5. The database guards posted documents.** Decision 024: "enforced by the database, not only
by the application". Three trigger functions (3.2): `tenant_fn.document_guard` on a document
table, `tenant_fn.document_line_guard` on its line tables, `tenant_fn.period_guard` on plain
tables of dated money (payments). A posted or reversed row keeps every column except its
operational columns and the bookkeeping columns `version`, `updated_at`, `updated_by`; the only
status changes are draft to posted and posted to reversed; no row is deleted by an app role; a
line or tax row changes only while its document is a draft (the line trigger takes a share lock
on the document row, so a line write and a posting of the same document wait for each other);
posting into a locked period is refused. System columns change only while the transaction-local
setting `erp.document_write` is `on`, which only `writeSystemColumns` and `insertSystemRows`
(4.4) set and reset around their own statements. This setting is a guard against mistakes in
platform code, not against code that runs SQL as the client role (any role may set a setting);
`docs/THREAT_MODEL.md` gets that line. Rejected: application checks only (decision 024);
`security definer` posting functions in SQL (the tax rules and numbering are TypeScript, and two
implementations would drift).

**D6. Three typed tables for invoices, created by T15D.** `tenant.rt_invoice` (header, a document
table), `tenant.rt_invoice_line` (lines, user rows, line table of the invoice) and
`tenant.rt_invoice_tax` (one row per tax category and rate, system rows, line table of the
invoice). They are created by T15D, not T15I, because the guards are proven on real tables and
because their columns are the document mixin that parts 17 and 18 copy. Credit notes live in
`rt_invoice` with `kind = 'credit_note'`: one series, one list, one print template with a title
that follows the kind. Rejected: a table per kind (two series and two guards for one legal
object; Swedish and EU rules allow one series for both, VAT Directive art. 226(2) and 219).

**D7. System writes go through the record store's system module.** "Record data only through the
record store" (`CLAUDE.md`). `packages/records/src/store/documents.ts` adds `lockDocument`,
`readChildren`, `writeSystemColumns`, `insertSystemRows`, `replaceSystemRows` and
`takePostingNumber`, exported from `@erp/records/system` only (as T07D's `writeComputed`). Each
writes through the given transaction with the history row of T03 and the index entries of T01B
and the search index, so a posted invoice has a history entry naming the poster and every value
written. The posting and payment code that imports them is listed in permissions.md §6.1 (T15I,
T15S). Rejected: SQL in the server module (it would bypass history and indexes and the rule).

**D8. Numbers are taken at posting, from T07D's counters, gap-free.** Part 14 (section 10) left
"numbers taken at posting and the promise of no gaps" to this part on T07D's
`record_counter_scopes`. `autoNumber` gains `at?: 'create' | 'post'` (default `create`). A field
with `at: 'post'` gets no value on create, is skipped by T03's fill job, and is filled by
`takePostingNumber` inside the posting transaction through T07D's `nextPatternNumber`, which holds
the counter row lock until commit. A refused or failed posting rolls the counter back with
everything else; a posted document is never deleted (D5); drafts have no number. So a series has
no gap. `money.numbering.setNext` (T14N) refuses to raise the counter of an `at: 'post'` field in a
scope that already issued a number (`VALIDATION`, path `next`, `gap_free`); raising before the
first posting (to continue an older system) stays allowed. A unique index on
`(tenant_id, legal_entity_id, number)` is the last guard. Rejected: a second counter table
(part 14, D11); taking the number at create (a deleted draft would leave a gap).

**D9. Period locks are a date per entity and area.** Decision 024 asks for "fiscal periods per
legal entity; a locked period rejects any posting dated inside it, per ledger area".
`tenant.period_locks (legal_entity_id, area)` holds `locked_through`, the last locked day. Areas
are open text (`sales` here; `purchases`, `inventory`, `ledger` for parts 16 to 18; `all` locks
every area), so later parts add no migration. Fiscal periods are the twelve months of the
entity's fiscal year (`fiscalYearOf` of `@erp/money`), computed, not stored; `locked_through` must
be the last day of one. Locking moves forward; reopening moves back with a reason, both audited.
Rejected: a `fiscal_period` table with a state per period (twelve rows per entity and year to
create, keep and backfill, for the same answer); the `fiscal_calendar` of DATA_MODEL (only
twelve-month years exist, part 14).

**D10. Stored files of posted documents.** `tenant.document_renders` holds, per document and
kind (`pdf`, `einvoice`), the file id, size, SHA-256 and the field ids the file shows. It is
insert-only for the app roles, and its unique key `(tenant_id, document_id, kind)` makes the first
file the only one. Bytes go through T03's `storeFile` with kind `document`; the file row is never
deleted by the app. `storeDocumentFile` (4.4) is the one writer. A download needs read access to
the document, its `export` action (T12D) and every field the file shows (`used_field_ids`), so a
file never shows a person more than the record would (the `CLAUDE.md` rule on copies of record
data). Rejected: regenerating a PDF on demand (decision 024: "never regenerated").

### Tax (L2 and M2)

**D11. The tax rules are code; the rates are tenant data.** Decision 024 decides to build EU VAT
rules and let tenants keep rates. `@erp/tax` holds the rules (`determineTax`) and the arithmetic
(`calculateDocument`) as pure, browser-safe functions, so the draft screen and the posting give
the same figures. Tenants keep `tenant.tax_codes` with dated `tenant.tax_rates` (a rate change,
like a temporary cut, is a new row from a day), and `tenant.tax_registrations` for registrations
outside the entity's home country (VAT in another state, or the EU one-stop shop, OSS). The
`tax_rule` table of DATA_MODEL is not built: the rules are few and stable (decision 024). A
"North American provider" later implements the same `determineTax` contract through an adapter
(section 10). Rejected: rules as data (a rule language for six rules).

The rules, per line, in order (4.1 has the exact function):
1. A line whose tax code is not category `S` (the person chose zero, exempt, reverse charge,
   export or outside scope) keeps it; `AE` and `K` still need a buyer VAT number checked valid.
2. Buyer in the seller's country, or no buyer country: the line's code (domestic VAT).
3. Both in the EU, different countries, buyer with a VAT number: the number must have a valid
   VIES check; goods get `K` (intra-EU supply), services get `AE` (reverse charge).
4. Both in the EU, buyer without a VAT number (a consumer). Goods, and a service marked as taxed at
   the customer (`servicePlace: 'customer'`): the seller's code, or, when the entity holds an `oss`
   registration, the buyer country's code of the same rate class. Any other service: always the
   seller's code, because a general service to a consumer is taxed where the supplier is (the few with
   a place of their own, such as a hotel night or an event, cannot be expressed yet: TOSS-F5). For
   goods the buyer's country stands for the place where the transport ends, and the seller's for the
   place where it starts: the invoice knows no other. Example: a
   Swedish company with an `oss` registration and a consumer in Germany: consulting has the 25 % of
   Sweden, an online service or a parcel the 19 % of Germany.
   (Corrected 24 December 2026; before, every service went to the one-stop shop. The sources are in
   `docs/DECISIONS.md`, "Repair of T15T".) Three warnings ask a person to confirm an answer of this
   rule: `rate_class_from_other_country` (the code was found by rate class in the buyer's country; the
   product may have another rate there: Swedish food at 6 % finds Finland's 10 %, where food has
   13.5 %); `local_registration_not_used` (the entity has a `vat` registration in the buyer's
   country, which the rules do not read); `no_oss_registration` (a service marked as taxed at the
   customer got the seller's VAT, because the entity has no `oss` registration). In a
   `domestic` answer the last two are left out when the entity is registered in the buyer's country
   and the line has a code of that country.
5. Buyer outside the EU: goods get `G` (export); services to a business get `O`; services to a
   consumer keep the seller's code.

**D12. Posting and payments are named actions.** T12D gives `TypeRule.actions` and
`store.allows(typeId, action, recordId?)`. This part uses the keys `post` (post, credit, send)
and `pay` (record and void payments) on the invoice type. An absent key never allows, so only
roles that hold it can post; the template's roles `admin` and a new role `finance` hold both,
`sales` holds neither. Rejected: posting with the `update` right (a sales person who edits drafts
would issue legal documents); a new grant key (T04 pins grants in frozen fixtures; part 12 2.14).

**D13. VIES answers are kept per tenant.** A check is evidence for the seller: VIES returns a
request identifier tied to the requester's VAT number. `tenant.tax_vat_checks` stores each valid
or invalid answer with who asked; "VIES unavailable" is never stored. Posting needs a valid check
not older than 30 days, and calls VIES itself (before its transaction) when there is none; when
VIES is unavailable, a valid check up to 365 days old is accepted, otherwise posting is refused
(`vat_check_unavailable`). Rejected: a platform-wide cache (it would mix requesters and their
evidence); blocking every posting while one member state's service is down.

**D14. Exact arithmetic, EN 16931 rounding.** Amounts are minor units (records.md §2.2). A line's
net is `quantity × unit price × (1 − discount %)`, rounded half away from zero to minor units; a
quantity has at most six decimals and a discount at most four. VAT is computed per tax category
and rate on the sum of its lines' nets (EN 16931 rule BR-CO-17), rounded half away from zero. All
in `BigInt`. Base-currency amounts use `convertAmount` of `@erp/money` with the document's rate:
each tax row's taxable and tax amount, each line's net; the lines' base nets of one tax row are
then adjusted on the largest line so that they add up to that row's taxable base amount, so part
18 posts balanced entries. Rejected: tax per line (EN 16931 sums per category; per-line rounding
differs by cents).

**D15. The draft's figures are kept by a job; the posting recomputes everything.** The job
`invoicing.recalc` (on `record.*` events of the invoice and line types) writes, for a draft, the
lines' nets, categories and rates, the tax rows and the header's three totals, through the system
writes, and writes only what changed (so its own events end the loop). The line editor block
computes lines in the browser with `@erp/tax`, and the summary block asks `invoicing.documents.calculate`,
so a person never waits for the job. The posting reads nothing the job wrote: it computes from
the lines it locked. Rejected: T07D computed fields for amounts (a second rounding implementation
in formulas, and tax needs codes and VIES state that formulas cannot read).

**D16. The buyer's details are copied at posting through the poster's own store.** A posted
invoice must keep the buyer's name, address, VAT number and Peppol id as issued. They are user
fields of the invoice (`buyer_*`); empty ones are filled at posting from the customer record read
with the poster's store, so a field the poster may not see is not copied (and posting refuses
when a field the rules need, such as the VAT number for reverse charge, stays empty). The
seller's details are system fields copied from the legal entity and the invoicing settings.
Rejected: copying with the system store (it would show a person data their role hides, the
`CLAUDE.md` rule on copies); a JSON snapshot column (not a field, so not governed by field rules).

### Issuing and sending (M2)

**D17. One stored PDF/A-3 with the e-invoice inside, made once, after posting.** The job
`invoicing.render` (queue `pdf`) starts on `invoicing.document.posted`, builds the EN 16931
model, writes UBL, checks it with `checkInvoice`, and calls T10A's `renderDocumentPdf` as the
poster with `strict: true`, `pdfa: 'PDF/A-3b'` and the UBL as an embedded file. Both files are
stored with `storeDocumentFile`. A strict refusal (the poster may not see a field of the
template) marks the render `failed` and notifies the poster; an admin retries with
`invoicing.documents.render`, under their own permissions; the first stored file is the legal
one. The stand-in renderer does not confirm PDF/A (`pdfa: false`); the render row records it.
Rejected: rendering inside the posting (the renderer is outside the transaction, decision 021).

**D18. Peppol through one access point, chosen now: Storecove, behind an adapter.** Decision 024
asks to choose the provider when this work starts. The platform builds UBL itself (T15X), so the
provider only carries a finished document: any access point that accepts Peppol BIS UBL can
replace it behind `EInvoiceAdapter`. Storecove is chosen as the first adapter because it accepts
a raw UBL document, registers senders (the tenant's entities) under one platform account, offers
participant lookup and serves Sweden and the EU (to be confirmed by the owner with the contract,
`docs/HUMAN_TODO.md`). Rejected: Invopop (its own document format would make our UBL secondary;
a monthly floor of about €500 read on 5 December 2026); a certified access point of our own
(certification and operation for one person).

**D19. E-mail and Peppol are channels of one send.** `invoicing.documents.send` queues
`invoicing.send` for `email` (T09C's `sendEmail` with the PDF and the XML attached, kind `invoice`,
from the sender the settings name) or `peppol` (the adapter, only when the e-invoice has no rule
error and the buyer's participant id is reachable). Each attempt is a row of
`tenant.invoicing_deliveries`; e-mail status comes from T09C's `email.status` event, Peppol status
from a poll every five minutes while a delivery is pending. Rejected: Peppol webhooks (an
inbound route with its own secret for a status a poll gets).

**D20. Invoicing content lives in the CRM template.** A tenant pins one template (`PINS_MAX`,
configuration.md §3.1), and `docs/HOWTO.md` adds record types to `templates/crm`. The invoicing
types, pages, navigation and role rules are new files of that template (`invoice.json`,
`invoice_line.json`, `invoice_tax.json`, `product.json`, `invoicing_pages.json`) plus lines in
`roles.json` and fields in `company.json`. Pages carry `feature: 'invoicing.core'`, so nothing
shows before the key is on. Rejected: a second template layer (a frozen format rule and the
upgrade logic would change for one module); copying objects into the tenant's own document (no
upgrades afterwards).

**D21. Products are a plain record type that part 16 extends.** Invoices need something to
invoice; decision 024 puts products in a module. `product` (shared `records` table) holds name,
code, description, unit price, unit, default tax code and `kind` (goods or service, which the VAT
rules need). Part 16 adds stock fields to this same type. Rejected: a typed product table (no
guarantee needs it); waiting for part 16.

Where the code differs from what the plan documents assumed: `numbering_scheme` and
`sequence_counter` are T07D's counters with `at: 'post'` (D8); `fiscal_calendar`, `fiscal_period`
are computed and `period_lock` is a date (D9); `tax_rule` is code (D11); `document_render` is
`tenant.document_renders` (D10); the document mixin's `status` takes `draft`, `posted`, `reversed`
(decision 024's "cancelled" is a deleted draft, which has no number).

## 3. Data

All migrations are additive. Tenant tables start their primary key with `tenant_id`, call
`select tenant_fn.protect('tenant.<name>')` in the creating migration, have no foreign key, get a
Drizzle description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and their grant line in `packages/db/test/client-role.extras.json`.
No online step: no existing row changes. Existing tenants get the tables empty; nothing is
visible until a key is on and the template upgrade is applied.

### 3.1 T15K: tax tables

**`1500_tax_codes.sql`**: `tenant.tax_codes`

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | `id` from `newId()` |
| `code` | `text not null` | check `^[A-Z0-9_]{1,12}$`; unique `(tenant_id, code)` |
| `name` | `jsonb not null` | language map, check object |
| `country` | `text not null` | check `^[A-Z]{2}$` (the tax country) |
| `category` | `text not null` | check in `('S','Z','E','AE','K','G','O','L','M')` |
| `rate_class` | `text not null` | check in `('standard','reduced','reduced2','super_reduced','parking','zero','none')` |
| `applies_to` | `text not null default 'both'` | check in `('sales','purchases','both')` |
| `exemption_code` | `text` | check `^VATEX-[A-Z0-9-]{1,40}$`; required by code for `E`, `AE`, `K`, `G`, `O` |
| `exemption_text` | `jsonb not null default '{}'` | language map printed on the invoice |
| `archived_at` | `timestamptz` | |
| `version` | `integer not null default 1` | |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

`tenant.tax_rates`: `tenant_id`, `tax_code_id uuid not null`, `valid_from date not null`,
`rate numeric(7,4) not null` (check between 0 and 100), `created_by uuid`, `created_at`. Primary
key `(tenant_id, tax_code_id, valid_from)`. Grants: `revoke delete on tenant.tax_codes` (archived,
never deleted); `tax_rates` default grants.

**`1501_tax_registrations.sql`**: `tenant.tax_registrations`: `tenant_id`, `id`, `legal_entity_id
uuid not null`, `country text not null` (check `^[A-Z]{2}$`), `scheme text not null` (check in
`('vat','oss')`), `vat_number text not null default ''`, `valid_from date not null`, `valid_to
date`, `version`, `created_at`, `updated_at`. Primary key `(tenant_id, id)`; unique
`(tenant_id, legal_entity_id, country, scheme)`. Default grants.

**`1502_tax_vat_checks.sql`**: `tenant.tax_vat_checks`: `tenant_id`, `id`, `country text not null`,
`number text not null` (without the country prefix), `status text not null` (check in
`('valid','invalid')`), `name text not null default ''`, `address text not null default ''`,
`request_identifier text not null default ''`, `requester text not null default ''`, `source text
not null` (check in `('vies','fixture')`), `checked_at timestamptz not null`, `checked_by uuid`.
Primary key `(tenant_id, id)`; index `(tenant_id, country, number, checked_at desc)`. Grants:
`SELECT, INSERT` only.

### 3.2 T15D: functions, locks, invoice tables, renders

**`1510_documents_guards.sql`** (functions in schema `tenant_fn`, `language plpgsql`, `set
search_path = pg_catalog, tenant`, not `security definer`; errors `raise exception '<CODE>'`):

- `tenant_fn.period_open(p_entity uuid, p_area text, p_day date) returns boolean` (`stable`): false
  when a row of `tenant.period_locks` for the current tenant, `p_entity` and area `p_area` or
  `all` has `locked_through >= p_day`.
- `tenant_fn.document_guard()` (trigger, `before insert or update or delete`, for each row).
  Arguments: area, date column, entity column, system columns (comma list), operational columns
  (comma list). Rules: DELETE by `erp_client` or `erp_admin` (`current_user`): `DOCUMENT_DELETE`.
  INSERT: `status` must be `draft` and every system column at its default unless
  `current_setting('erp.document_write', true) = 'on'` (`DOCUMENT_SYSTEM_COLUMN`). UPDATE from
  `draft`: to `draft`, a changed system column needs the setting; to `posted`, the setting, a
  non-null number, `posted_at`, entity and date, `deleted_at` null, and `period_open(entity, area,
  date)` (`PERIOD_LOCKED`); any other status `DOCUMENT_TRANSITION`. UPDATE from `posted` or
  `reversed`: the row as JSON minus the operational and bookkeeping columns must be unchanged
  (`DOCUMENT_POSTED`); operational changes need the setting; the status may go from `posted` to
  `reversed` only (`DOCUMENT_TRANSITION`).
- `tenant_fn.document_line_guard()` (trigger, `before insert or update or delete`). Arguments:
  parent table, parent column, system columns. It reads the parent row(s) (old and new parent
  id) with `for share` under the tenant's row security; a missing parent `DOCUMENT_PARENT`; a
  parent not in `draft` `DOCUMENT_POSTED`; a changed system column without the setting
  `DOCUMENT_SYSTEM_COLUMN`; DELETE by an app role `DOCUMENT_DELETE`.
- `tenant_fn.period_guard()` (trigger, `before insert or update`). Arguments: area, date column,
  entity column. The new row's (and on update the old row's) date must be in an open period
  (`PERIOD_LOCKED`).

**`1511_period_locks.sql`**: `tenant.period_locks`: `tenant_id`, `legal_entity_id uuid not null`,
`area text not null` (check `^[a-z][a-z_]{0,19}$`), `locked_through date not null`, `reason text not
null default ''` (the last reopening's reason), `version integer not null default 1`, `updated_at`,
`updated_by uuid`. Primary key `(tenant_id, legal_entity_id, area)`. Grants: `SELECT, INSERT,
UPDATE`.

**`1512_invoicing_tables.sql`**: three typed tables. Each starts with the ten system columns of
records.md §1.1 in the same order (`tenant_id` … `deleted_at`), ends with `extra jsonb not null
default '{}'`, has the two indexes of records.md §1.3, the checks `version >= 1` and `extra`
object, a money pair check per money column, `revoke delete … from erp_client, erp_admin`, and
its trigger. "Sys" marks a system column, "op" an operational one (also system).

`tenant.rt_invoice` (document table; trigger `document_guard('sales', 'issue_date',
'legal_entity_id', <sys>, <op>)`):

| Column | SQL | Field key, type | |
| --- | --- | --- | --- |
| `kind` | `text not null default 'invoice'`, check in `('invoice','credit_note')` | `kind`, choice | sys |
| `status` | `text not null default 'draft'`, check in `('draft','posted','reversed')` | `status`, choice | op |
| `number` | `text` | `number`, text, `autoNumber` at post | sys |
| `legal_entity_id` | `uuid` | `legal_entity`, legalEntity, required | |
| `customer_id` | `uuid` | `customer`, reference to `company`, indexed | |
| `credits_id` | `uuid` | `credits`, reference to `invoice`, indexed | sys |
| `issue_date`, `delivery_date`, `due_date` | `date` | date | |
| `currency` | `text`, check `^[A-Z]{3}$` | text | |
| `buyer_reference`, `order_reference` | `text` | text | |
| `note` | `text` | longText | |
| `buyer_name`, `buyer_vat_number`, `buyer_registration_number`, `buyer_country`, `buyer_peppol_id` | `text` | text | |
| `buyer_address` | `text` | longText | |
| `buyer_email` | `text` | email | |
| `seller_name`, `seller_vat_number`, `seller_registration_number`, `seller_country`, `seller_peppol_id`, `payment_account`, `payment_reference` | `text` | text | sys |
| `seller_address` | `text` | longText | sys |
| `exchange_rate` | `numeric(24,12)` | number | sys |
| `net_total`, `tax_total`, `total`, `net_total_base`, `tax_total_base`, `total_base` | `bigint` + `_currency text` | money | sys |
| `paid_amount`, `credited_amount`, `open_amount` | `bigint` + `_currency text` | money | op |
| `payment_state` | `text`, check in `('open','partial','paid')` | choice | op |
| `render_state` | `text`, check in `('pending','done','failed')` | choice | op |
| `delivery_state` | `text`, check in `('sending','sent','delivered','failed')` | choice | op |
| `posted_at` | `timestamptz` | dateTime | sys |
| `posted_by` | `uuid` | user | sys |

Further indexes: unique `rt_invoice_number_key on (tenant_id, legal_entity_id, number) where
number is not null`; `rt_invoice_credits_idx on (tenant_id, credits_id) where credits_id is not
null`; `rt_invoice_open_idx on (tenant_id, legal_entity_id, due_date) where status = 'posted' and
deleted_at is null`.

`tenant.rt_invoice_line` (line table; trigger `document_line_guard('rt_invoice', 'invoice_id',
<sys>)`): `invoice_id uuid` (`invoice`, reference, required, indexed), `position numeric`
(number), `product_id uuid` (`product`, reference to `product`), `description text` (text,
required), `quantity numeric` (number, required), `unit text` (choice: `C62` piece, `HUR` hour,
`DAY` day, `MON` month, `KGM` kilogram, `MTR` metre, `LTR` litre, `KWH` kilowatt hour),
`unit_price bigint` + `_currency` (money, required), `discount_percent numeric` (number),
`tax_code text` (text), `supply text` (choice `goods`, `services`; default `services`); sys:
`net_amount`, `net_base` (money), `tax_category text` (text), `tax_rate numeric(7,4)` (number).
Index `rt_invoice_line_parent_idx on (tenant_id, invoice_id) where deleted_at is null`.

`tenant.rt_invoice_tax` (line table, system rows; trigger `document_line_guard('rt_invoice',
'invoice_id', <all columns>)`): `invoice_id uuid` (reference, indexed), `tax_code text`,
`category text`, `rate numeric(7,4)` (number), `taxable`, `tax`, `taxable_base`, `tax_base`
(money), `exemption_code text`, `exemption_text text` (longText). Index on `(tenant_id,
invoice_id) where deleted_at is null`.

**`1513_document_renders.sql`**: `tenant.document_renders`: `tenant_id`, `id`, `type_id uuid not
null`, `document_id uuid not null`, `kind text not null` (check `^[a-z][a-z0-9_]{0,19}$`),
`file_id uuid not null` (a `tenant.file_objects` row of kind `document`), `content_type text not
null`, `bytes bigint not null`, `sha256 text not null`, `pdfa boolean`, `used_field_ids uuid[] not
null default '{}'`, `issues jsonb not null default '[]'`, `rendered_by uuid`, `created_at`.
Primary key `(tenant_id, id)`; unique `(tenant_id, document_id, kind)`. Grants: `SELECT, INSERT`.

### 3.3 T15I: payments and settings

**`1520_invoicing_payments.sql`**: `tenant.invoicing_payments`: `tenant_id`, `id`, `document_id uuid
not null`, `legal_entity_id uuid not null`, `paid_on date not null`, `amount bigint not null`
(minor units; negative for a refund; check `<> 0`), `currency text not null` (check
`^[A-Z]{3}$`), `method text not null` (check in `('bank','card','cash','other')`), `reference text
not null default ''`, `note text not null default ''`, `voided_at timestamptz`, `voided_by uuid`,
`void_reason text not null default ''`, `created_by uuid`, `created_at`. Primary key
`(tenant_id, id)`; index `(tenant_id, document_id)`. Grants `SELECT, INSERT, UPDATE`; a trigger
refuses an update that changes anything but the three `void*` columns, or un-voids
(`PAYMENT_CHANGE`); trigger `period_guard('sales', 'paid_on', 'legal_entity_id')`.

**`1521_invoicing_settings.sql`**: `tenant.invoicing_settings`: `tenant_id`, `legal_entity_id`,
`payment_terms_days smallint not null default 30` (0 to 365), `accounts jsonb not null default
'[]'` (array of `{ kind: 'iban' | 'bankgiro' | 'plusgiro', account, bic? }`, at most 3), `ocr boolean
not null default false`, `peppol_id text not null default ''`, `print_page_id uuid`,
`email_page_id uuid`, `sender_id text not null default ''`, `footer jsonb not null default '{}'`,
`version`, `updated_at`, `updated_by`. Primary key `(tenant_id, legal_entity_id)`. Default grants.

### 3.4 T15S: deliveries and senders

**`1530_invoicing_deliveries.sql`**: `tenant.invoicing_deliveries`: `tenant_id`, `id`, `document_id
uuid not null`, `channel text not null` (check in `('email','peppol')`), `recipient text not null`,
`status text not null` (check in `('queued','sent','delivered','failed','held')`), `provider_id
text not null default ''`, `message_id text not null default ''`, `detail text not null default
''`, `requested_by uuid`, `created_at`, `updated_at`. Primary key `(tenant_id, id)`; index
`(tenant_id, document_id)`; partial index `(tenant_id, updated_at) where status in
('queued','sent') and channel = 'peppol'`. Default grants minus `DELETE`.

**`1531_einvoice_senders.sql`**: `tenant.einvoice_senders`: `tenant_id`, `legal_entity_id`,
`provider text not null` (check in `('storecove','fixture')`), `provider_ref text not null`,
`peppol_id text not null`, `state text not null` (check in `('active','failed')`), `detail text
not null default ''`, `created_at`, `updated_at`. Primary key `(tenant_id, legal_entity_id,
provider)`. Default grants.

### 3.5 Existing tenants

Nothing is converted. Existing records, numbers, files and configuration keep their form. The
registry check (D3) applies to every stack; a stored configuration with a `table` type on an
unregistered table (none exists: the builder never offered `table` storage and the CRM template
has none) would only stop the next publish until fixed; T15D's acceptance step proves with
`tools/documents/typed-check.mjs` that no tenant of the local seed has one. Tenants without the
keys see nothing new.

## 4. Server, API and client

### 4.1 T15T: `@erp/tax`

`packages/tax`, entry `src/index.ts`, no dependency, `"sideEffects": false`, browser-safe. The
layout check and dependency rules list it, allowed as a target for `server`, `blocks`, `runtime`
and `builder`.

| File | Exports |
| --- | --- |
| `countries.ts` | `EU_COUNTRIES` (27 ISO codes); `isEuCountry(code)`; `vatPrefixOf(country)` (`GR` → `EL`); `countryOfVatPrefix(prefix)` |
| `vat-number.ts` | `normalizeVatNumber(text, country?)`: `{ ok: true, country, number, full } \| { ok: false, code: 'invalid_format' \| 'unknown_country' }` (spaces, dots, hyphens removed, upper case, prefix split); `vatNumberShapeOk(country, number)`: one regular expression per EU state and `XI`; `swedishOrgNumberOk(text)` (ten digits, Luhn) |
| `categories.ts` | `TAX_CATEGORIES` (`S Z E AE K G O L M`); `EXEMPTION_CODES` (`VATEX-EU-AE`, `VATEX-EU-IC`, `VATEX-EU-G`, `VATEX-EU-O`, `VATEX-EU-79-C`, `VATEX-EU-132`…); `categoryNeedsExemption(category)` |
| `starter.ts` | `starterCodes(country)`: `StarterCode[]` (`{ code, name: LanguageMap, category, rateClass, exemptionCode?, exemptionText?, rates: { validFrom, rate }[] }`). Sweden: `S25`, `S12`, `S6`, `Z`, `E`, `AE`, `K`, `G`, `O` with Swedish and English names and the legal texts ("Omvänd betalningsskyldighet" / "Reverse charge"); every other EU state: its standard-rate code `S<rate>` and `AE`, `K`, `G`, `O`. `STARTER_CHECKED_ON` is the day the rates were read |
| `determine.ts` | `determineTax(input: DetermineInput): DetermineResult` (D11, below) |
| `calculate.ts` | `calculateDocument(lines: CalcLine[]): Calculation`; `lineNet(line): number`; `toDecimalString(n: number, maxDigits: number): string \| null` |

```ts
interface TaxCodeInfo { id: string; code: string; category: TaxCategory; rateClass: RateClass; country: string;
  rate: string; exemptionCode?: string; exemptionText?: LanguageMap }
interface DetermineInput {
  seller: { country: string; registrations: { country: string; scheme: 'vat' | 'oss' }[] };
  buyer: { country: string | null; vatNumber: string | null; vatValid: boolean | null };
  supply: 'goods' | 'services';
  servicePlace?: 'supplier' | 'customer';                // services only, rule 4; absent: 'supplier'
  chosen: TaxCodeInfo;                                   // the line's code (or the product's)
  find(country: string, by: { category: TaxCategory } | { rateClass: RateClass }): TaxCodeInfo | null;
}
type DetermineResult =
  | { ok: true; code: TaxCodeInfo; reason: 'chosen' | 'domestic' | 'intra_eu_goods' | 'reverse_charge' | 'oss' | 'export' | 'outside_scope';
      warnings?: ('rate_class_from_other_country' | 'local_registration_not_used'
        | 'no_oss_registration')[] }                                                         // rule 4; never empty
  | { ok: false; issue: 'buyer_vat_required' | 'vat_number_unchecked' | 'vat_number_invalid' | 'no_code_for_country' | 'no_code_for_category' };
interface CalcLine { quantity: number; unitPrice: number; discountPercent?: number | null; category: TaxCategory; rate: string }
interface Calculation { lines: { net: number }[]; breakdown: { category: TaxCategory; rate: string; taxable: number; tax: number }[];
  netTotal: number; taxTotal: number; total: number }
```

`calculateDocument` throws `TaxCalcError` with `code` `too_precise` (a quantity with more than six
decimals, a discount with more than four, a rate with more than four), `out_of_range` (a result
that is not a safe integer, a discount outside 0 to 100) or `empty`. Breakdown rows are ordered
by category, then rate. All money in minor units of one currency; the caller makes sure of it.

### 4.2 T15X: `@erp/einvoice`

`packages/einvoice`, no dependency, `"sideEffects": false`, server only (allowed target for
`server`).

| File | Exports |
| --- | --- |
| `model.ts` | `EInvoice` (the EN 16931 subset below), `Party`, `Line`, `TaxRow`, `PaymentMeans` |
| `ubl.ts` | `toUbl(doc: EInvoice): string` (UTF-8 XML, `Invoice` for type code 380, `CreditNote` for 381) |
| `rules.ts` | `checkInvoice(doc): RuleIssue[]` (`{ rule: string; path: string; message: string; severity: 'error' \| 'warning' }`) |
| `participant.ts` | `parseParticipantId(text)`: `{ scheme, id } \| null` (scheme four digits from a list including `0007`, `0088`, `0192`, `9955`, `0208`); `participantOf(country, registrationNumber, vatNumber)`: the usual id for Sweden (`0007:` + organisation number) and Norway, Denmark, Belgium |
| `ocr.ts` | `swedishOcr(digits: string): string` (Luhn check digit; length digit when asked); `ocrOk(text)` |
| `xml.ts` | `escapeXml`, a small writer that emits elements in a fixed order |

`EInvoice` carries: `typeCode` (380, 381), `number` (BT-1), `issueDate` (BT-2), `dueDate`
(BT-9), `deliveryDate` (BT-72), `currency` (BT-5), `taxCurrency` (BT-6, when it differs) and
`taxTotalInTaxCurrency` (BT-111), `buyerReference` (BT-10), `orderReference` (BT-13),
`preceding` (`{ number, issueDate }`, BG-3), `note` (BT-22), `seller` and `buyer` (`Party`: name,
VAT id, legal registration id and scheme, address lines, city, postal code, country, endpoint id
and scheme, e-mail), `paymentMeans` (code 30 or 58, account id, BIC, Swedish bankgiro or plusgiro,
payment id BT-83), `paymentTerms` (text), `lines` (id, quantity, unit code, net amount, item name,
description, price, discount as an allowance, VAT category and rate), `taxRows` (BG-23:
category, rate, taxable, tax, exemption reason code and text), totals (BT-106 to BT-115), and
`digits` (the currency's minor digits; amounts are minor units and written with exactly that many
decimals). Header: `CustomizationID`
`urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0`, `ProfileID`
`urn:fdc:peppol.eu:2017:poacc:billing:01:1.0`. The element order and the identifiers are written
from memory: the builder checks them against the Peppol BIS Billing 3.0 documentation when it can
be reached, and otherwise keeps them and adds the line of section 8.

`checkInvoice` implements, by rule id, the core rules this platform can break: BR-01 to BR-16
(mandatory items), BR-CO-10 to BR-CO-17 and BR-CO-25 (sums and due date or terms), BR-S-01 to
BR-S-10, BR-Z, BR-E, BR-AE, BR-IC, BR-G and BR-O (category rules: rates, required VAT ids,
exemption reasons), PEPPOL-EN16931-R001 to R010 and R053 (business process, buyer reference or
order reference, endpoint ids), and the Swedish rules for a Swedish seller (organisation number
and VAT number shapes). It is not the official Schematron, which needs an XSLT 2 processor at run
time (section 8).

### 4.3 T15V: adapters

**`packages/server/src/adapters/vies.ts`**:

```ts
interface ViesQuery { country: string; number: string; requester?: { country: string; number: string } }
interface ViesAnswer { status: 'valid' | 'invalid' | 'unavailable'; name?: string; address?: string;
  requestIdentifier?: string; checkedAt: string; detail?: string }
interface ViesAdapter { source: 'vies' | 'fixture'; check(q: ViesQuery): Promise<ViesAnswer> }
export function viesAdapter(env?: Record<string, string | undefined>): ViesAdapter | null;
```

`VIES_SOURCE`: `vies` (the default when `NODE_ENV` is `production`), `fixture` (otherwise), `off`.
The live source posts JSON to `VIES_URL` (default
`https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number`) with `countryCode`,
`vatNumber`, `requesterMemberStateCode`, `requesterNumber` and reads `valid`, `name`, `address`,
`requestIdentifier`; a member-state error, a timeout (8 s) or a 5xx is `unavailable`. Written from
memory: the builder checks the request and answer against the Commission's VIES technical page
when reachable, otherwise keeps the fixture default and adds the line of section 8. The fixture:
numbers starting with `000` are `unavailable`; numbers whose last digit is even are `valid` with
name `Fixture <country> <number>`; others `invalid`; `requestIdentifier` `FIX-<number>`.

**`packages/server/src/adapters/einvoice.ts`**:

```ts
interface SenderInput { tenantId: string; legalEntityId: string; name: string; country: string; vatNumber: string;
  registrationNumber: string; peppolId: string; address: { line1?: string; postalCode?: string; city?: string } }
interface EInvoiceAdapter {
  provider: 'storecove' | 'fixture';
  registerSender(s: SenderInput): Promise<{ providerRef: string }>;
  lookup(participantId: string): Promise<{ reachable: boolean; documentTypes: ('invoice' | 'credit_note')[] }>;
  send(m: { providerRef: string; receiverId: string; documentType: 'invoice' | 'credit_note'; ubl: Uint8Array;
    idempotencyKey: string }): Promise<{ providerId: string }>;
  status(providerId: string): Promise<{ state: 'pending' | 'delivered' | 'failed'; detail?: string; at?: string }>;
}
export class EInvoiceError extends Error { code: string; transient: boolean }
export function einvoiceAdapter(env?: Record<string, string | undefined>): EInvoiceAdapter | null;
```

`EINVOICE_SOURCE`: `storecove`, `fixture` (default everywhere until the owner has an account),
`off`. `STORECOVE_URL`, `STORECOVE_API_KEY` (a secret; never logged). Timeout 15 s; responses at
most 1 MB; the adapter never follows a redirect to another host. The fixture keeps state in the
process: participant ids ending in `0` are unreachable; `send` returns `FIXSEND-<n>`; `status` is
`pending` on the first call and `delivered` from the second; a receiver ending in `9` fails with
`receiver_rejected`. Storecove's paths and fields are written from memory; the builder checks
them against Storecove's API documentation when reachable, otherwise keeps the fixture default
and adds the lines of section 8. Live tests `packages/server/test/live/vies.live.test.ts` and
`einvoice.live.test.ts` (`pnpm test:live vies`, `pnpm test:live einvoice`). When T08A has merged,
both files join `tools/checks/egress-allow.json` (rule 10 of `autobuild/CHAIN.md`).

### 4.4 T15D: the record store and the server

**Registry** `packages/records/src/model/typed-tables.ts`, exported from `@erp/records/model`:

```ts
type ColumnKind = 'text' | 'numeric' | 'money' | 'date' | 'timestamptz' | 'boolean' | 'jsonb' | 'uuid';
interface TypedColumnDef { kind: ColumnKind; system?: boolean; operational?: boolean } // money: amount column; `<c>_currency` implied
interface TypedTableDef {
  table: string;
  columns: Readonly<Record<string, TypedColumnDef>>;
  rows?: 'user' | 'system';                                        // default 'user'
  mapAll?: boolean;
  document?: { area: string; dateColumn: string; entityColumn: string };  // a document table: column `status`
  parent?: { table: string; column: string };                     // a line table of a document table
}
export const TYPED_TABLES: readonly TypedTableDef[];               // from typed-tables/sample.ts, typed-tables/invoicing.ts
export function typedTable(name: string): TypedTableDef | null;
export function columnKindOf(fieldType: FieldType): ColumnKind | null; // records.md §2.1 "Kind"
export function isSystemField(type: RecordTypeDef, field: FieldDef): boolean;
export function documentTypeOf(schema: SchemaView, table: string): RecordTypeDef | null;
export function fieldOfColumn(type: RecordTypeDef, column: string): FieldDef | null;
```

The three invoice tables are registered with `mapAll: true`. `schemaIssues` gains the rules of D3
with the existing codes `invalid_storage` (at the type) and `invalid_column` (at the field, or at
the type for an unmapped column of a `mapAll` table).

**Store changes** (`packages/records/src/store/write.ts`, in T07D's order): `create` and `update`
call `dropSystem(type, values)` right after `dropComputed`; on a type of a `rows: 'system'` table
the three writes throw `ForbiddenError` before anything else; on a document table, `update` of a
row whose `status` is not `draft` throws `ValidationError` `{ path: <first field>, code:
'document_posted' }` and `remove` `{ path: 'id', code: 'document_posted' }`; on a line table, a
write whose parent document is not a draft throws the same. The database errors of 3.2 are
mapped by the store to `ValidationError` (`document_posted`, `period_locked`, `system_column`,
`document_parent`) so a race the store did not see is still a clean refusal.

**System writes** `packages/records/src/store/documents.ts`, exported from `@erp/records/system`:

```ts
interface SystemCtx { tx: TenantWriteTx; schema: SchemaView; actor: Actor; now?: () => Date }
lockDocument(c: SystemCtx, typeId: string, id: string): Promise<RecordRow & { status: string } | null>; // select … for update
readChildren(c: SystemCtx, childTypeId: string, parentFieldId: string, parentId: string, limit?: number): Promise<RecordRow[]>; // default and max 1,000, by position then id
writeSystemColumns(c: SystemCtx, typeId: string, id: string, values: Record<string, FieldValue | null>,
  opts?: { expectedVersion?: number }): Promise<RecordRow>;          // version + 1, history row, index entries
insertSystemRows(c: SystemCtx, typeId: string, rows: { values: Record<string, FieldValue | null> }[]): Promise<string[]>;
replaceSystemRows(c: SystemCtx, typeId: string, parentFieldId: string, parentId: string,
  rows: { key: string; values: Record<string, FieldValue | null> }[]): Promise<{ changed: boolean }>; // soft-deletes rows whose key is gone
takePostingNumber(c: SystemCtx, typeId: string, row: RecordRow): Promise<{ fieldId: string; value: string }>;
```

`values` are keyed by field id and in stored form; a key that is not a field of the type, or (for
`writeSystemColumns` on a draft) not a system field, throws `InvalidChangeError`. Each sets
`erp.document_write` to `on` before its statements and back to `off` after them. History rows
carry the actor and request id of the change. `takePostingNumber` finds the field with
`autoNumber.at === 'post'` and calls T07D's `nextPatternNumber(tx, field, row)`; no such field:
`InvalidChangeError`.

**Numbers at posting.** `autoNumber` (configuration and `FieldDef`) gains `at?: 'create' | 'post'`.
`at: 'post'` is allowed only on a system field of a document table (else `invalid_setting`).
`create` skips such a field; T03's `records.number.fill` skips it; T14N's `raiseCounter` gains the
`gap_free` rule of D8.

**Server** `packages/server/src/finance/`:

- `periods.ts`: `fiscalPeriodOf(startMonth, day)`: `{ label: 'FY2027-P03', start, end }`;
  `periodLocks(db)`; `assertPeriodOpen(tx, entityId, area, day, path)` (throws `ValidationError`
  `{ path, code: 'period_locked' }`); `lockPeriod(ctx, input)`, `reopenPeriod(ctx, input)`
  (one `commitChange` each: actions `finance.period.lock`, `finance.period.reopen`, object
  `{ kind: 'period_lock', id: '<entity id>:<area>' }`, events `finance.period.locked`,
  `finance.period.reopened` `{ legalEntityId, area, through }`). Lock: `through` is the last day
  of a fiscal period of the entity (`not_period_end`), later than the stored one (`not_later`),
  not after today (`in_future`). Reopen: earlier than the stored one (`not_earlier`), `reason`
  1 to 500 characters.
- `renders.ts`: `storeDocumentFile(db, actor, input: { typeId, documentId, kind, contentType,
  fileName, bytes: Uint8Array, pdfa?: boolean | null, usedFieldIds: string[], issues?: Json }):
  Promise<DocumentRender>` (no render of that kind yet, else `CONFLICT` reason `already_rendered`;
  bytes through `storeFile` with kind `document`, then one `commitChange` inserting the render
  row, action `finance.document.render`, event `finance.document.rendered` `{ typeId, documentId,
  kind }`); `documentRenders(db, documentId)`; `renderDownloadAllowed(store, type, documentId,
  render)` (D10).

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `finance.periods.list` | `finance.periods` | member, read | `{ legalEntityId? }` | `{ locks: { legalEntityId, area, lockedThrough, reason, version }[]; areas: string[] }` |
| `finance.periods.lock` | `finance.periods` | admin, change | `{ legalEntityId, area, through, expectedVersion? }` | the lock |
| `finance.periods.reopen` | `finance.periods` | admin, change | `{ legalEntityId, area, through, reason, expectedVersion }` | the lock |

"Admin" is `grant: 'customize'`. Page `apps/client/src/views/settings/periods.tsx` at
`/settings/periods`: per entity, the fiscal periods of the current and previous year, locked
ones marked, "Lock through" and "Reopen" with a reason.

### 4.5 T15K: tax setup

`packages/server/src/finance/tax.ts`: code, rate and registration changes, each one `commitChange`
(actions `finance.tax.code.create|update|archive`, `finance.tax.rate.set|remove`,
`finance.tax.registration.create|update|remove`, events `finance.tax.changed` `{ kind, id }`);
`taxCodesAt(db, day)`: the live codes with the rate valid on `day`; `installStarter(ctx, country)`
adds the starter codes whose `code` is free, in one change, and returns what it added.
`packages/server/src/finance/vat.ts`: `checkVatNumber(ctx, input: { vatNumber, requester?:
{ legalEntityId }, maxAgeDays?: number }): Promise<VatCheck>`: normalizes with `@erp/tax`
(`VALIDATION` `invalid_format`), returns the newest stored check younger than `maxAgeDays`
(default 1), else calls `viesAdapter()` outside any transaction (at most
`ctx.limits['finance.vatChecksPerDay'] ?? 200` calls per tenant per UTC day, counted in
`tax_vat_checks`; beyond: `VALIDATION` `too_many`) and stores a `valid` or `invalid` answer;
`unavailable` is returned unstored. `VatCheck = { status: 'valid' | 'invalid' | 'unavailable';
country; number; name; address; requestIdentifier; checkedAt; source }`.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `finance.tax.codes.list` | `finance.tax` | member, read | `{ day?, includeArchived? }` | `{ codes: (TaxCode & { rate: string \| null })[] }` |
| `finance.tax.codes.create` | `finance.tax` | admin, change | `{ code, name, country, category, rateClass, appliesTo?, exemptionCode?, exemptionText?, rate, validFrom }` | `TaxCode` |
| `finance.tax.codes.update` | `finance.tax` | admin, change | `{ id, expectedVersion, patch }` (not `code`, not `category` once a rate exists) | `TaxCode` |
| `finance.tax.codes.setArchived` | `finance.tax` | admin, change | `{ id, archived }` | `TaxCode` |
| `finance.tax.rates.list`, `.set`, `.remove` | `finance.tax` | admin | `{ taxCodeId }`; `{ taxCodeId, validFrom, rate }`; `{ taxCodeId, validFrom }` | rates |
| `finance.tax.starter` | `finance.tax` | admin, read | `{ country }` | the starter codes, marked when a code is taken |
| `finance.tax.installStarter` | `finance.tax` | admin, change | `{ country }` | `{ added: string[] }` |
| `finance.tax.registrations.list`, `.create`, `.update`, `.remove` | `finance.tax` | admin | as the columns of 3.1 | registrations |
| `finance.vat.check` | `finance.tax` | member, change | `{ vatNumber, legalEntityId? }` | `VatCheck` |
| `finance.vat.history` | `finance.tax` | admin, read | `{ vatNumber }` | `{ checks: VatCheck[] }` (newest 50) |

Rules: codes, names and texts as the columns; `exemptionCode` present for `E`, `AE`, `K`, `G`, `O`
(`exemption_required`); the rate 0 for every category but `S` and `L` (`rate_category`); a
registration's entity exists and is not archived (`unknown_entity`); its VAT number passes
`normalizeVatNumber` for its country. Page `apps/client/src/views/settings/tax.tsx` at
`/settings/tax`: codes with their current rate, rate history per code, "Add the starter set for
<country>", registrations per entity, and a "Check a VAT number" box.

### 4.6 T15I: invoices

**Template content** (`templates/crm/objects/`, ids made once with `newId()` and kept):

- `invoice.json`: type `invoice` (`storage: 'table'`, `table: 'rt_invoice'`, label `number`) and its
  fields of 3.2 with their columns; `number` with `autoNumber: { pattern: 'INV-{FY}-{seq:6}',
  perFieldId: <legal_entity>, dateFieldId: <issue_date>, at: 'post' }`; `issue_date` with
  `defaultValue: { formula: 'TODAY()' }`; `due_date` without a default (posting fills an empty one
  from the customer's `payment_terms_days`, else the entity's settings).
- `invoice_line.json`, `invoice_tax.json`: types `invoice_line` and `invoice_tax` on their tables.
- `product.json`: type `product` (`json`): `name` text required, `code` text unique, `description`
  longText, `unit_price` money, `unit` choice (the units of 3.2), `tax_code` text, `kind` choice
  (`goods`, `service`), `active` boolean.
- `company.json` gains `vat_number`, `registration_number`, `country` (text, a rule checks two
  capital letters), `billing_address` longText, `billing_email` email, `peppol_id` text,
  `payment_terms_days` number.
- `invoicing_pages.json`: pages "Invoices" (list: number, customer, issue date, due date, total,
  open amount, status, payment state; filters by status, payment state, overdue), "Invoice"
  (header form, `invoicing.lines`, `invoicing.summary`, `invoicing.payments`, `timeline` when the
  block exists), "Products" (list) and "Product" (drawer); navigation section "Invoicing"; every
  page `feature: 'invoicing.core'`.
- `roles.json`: `admin` all four actions and `actions: { post, pay }` on the invoice type; `sales`
  read, create and update drafts of invoices and lines (`when` `status = 'draft'` for update and
  delete), read products; `viewer` read; a new role `finance` (`grants: {}`) with everything on
  the invoicing types, `post` and `pay`.

**Server** `packages/server/src/invoicing/`:

- `context.ts`: `invoicingTypes(schema)`: `{ invoice, line, tax, product } | null` (by table, D3;
  `null` answers `NOT_FOUND` with reason `invoicing_not_installed`).
- `calculate.ts`: `calculateInvoice(ctx, id)`: through the caller's store: the invoice and its
  lines; tax codes at the tax point (`delivery_date` or `issue_date`); the newest VIES check of
  the buyer; `determineTax` and `calculateDocument`; result `{ lines: { id, net, category, rate,
  issue? }[]; breakdown; netTotal; taxTotal; total; currency; issues: { path, code }[] }`. Refused
  (`FORBIDDEN`) when the caller may not see `net_total`, `tax_total`, `total` or a line's
  `net_amount`.
- `recalc.ts` and job `invoicing.recalc` (queue `interactive`, `onEvent('record.*')`, feature
  `invoicing.core`): returns at once unless the event's type is the invoice or line type; finds the
  invoice; returns unless it is a draft; computes as `calculateInvoice` with the system store and
  no VIES call; writes the changed line columns, the tax rows (`replaceSystemRows`, key
  `<category>:<rate>`) and the header totals in one `commitChange` (action `invoicing.recalc`,
  request id `invoicing.recalc:<delivery id>`); writes nothing when nothing changed. Lines with an
  issue get no tax columns.
- `post.ts`: `postInvoice(ctx, { id, expectedVersion, commandId, exchangeRate? })`, D11 to D16:
  1. Types; `ctx.store.get` (else `NOT_FOUND`); `ctx.store.allows(type, 'post', id)` (else
     `FORBIDDEN`).
  2. Before the transaction: the entity (`getEntity`; archived: `archived_entity`), the settings,
     the tax codes, the customer through `ctx.store` (D16), the buyer's VAT check through
     `checkVatNumber(…, { maxAgeDays: 30 })` when a rule needs it (D13), and, when the currency
     differs from the entity's base, the rate from `rateSourceFor(tenantId).rateOn({ from, to,
     day: issue_date })` (none and no `exchangeRate` sent: `no_rate`).
  3. One `commitChange`, action `invoicing.document.post`, object `{ kind: 'record', id }`:
     `claimCommand`; `lockDocument` (not `draft`: `not_draft`; version: `CONFLICT`);
     `readChildren` of lines (none: `no_lines`); checks (issue date, customer or buyer name,
     currency in `CURRENCY_CODES`, every line in the document currency `currency_mix`, a known
     tax code at the tax point `unknown_tax_code`, quantity not zero; for a credit note: the
     credited invoice posted, same entity, currency and customer, credit total at most its
     `total − credited_amount`, `credit_exceeds`); `determineTax` per line (issues become
     `VALIDATION` at the line's path); `calculateDocument`; base amounts (D14);
     `assertPeriodOpen(tx, entity, 'sales', issue_date)`; `lockEntityCurrency`;
     `takePostingNumber`; the OCR reference when the settings ask; line system columns; tax rows;
     the header (status `posted`, number, `posted_at`, `posted_by`, seller and payment fields,
     rate, totals, `paid_amount` 0, `credited_amount` 0, `open_amount` = `total`, `payment_state`
     `open`, `due_date` from terms when empty, empty `buyer_*` filled); for a credit note the
     credited invoice's `credited_amount`, `open_amount`, `payment_state`, and `status` `reversed`
     when fully credited; `completeCommand`. Events: `invoicing.document.posted` `{ typeId, id,
     kind, legalEntityId }`, `record.updated` for each header written.
  4. Returns `ctx.store.get(type, id)`.
- `credit.ts`: `creditInvoice(ctx, { id, commandId })`: the invoice posted and readable, `post`
  allowed; through `ctx.store` creates a draft credit note (kind set by a system write in the same
  change: `credits`, customer, entity, currency, buyer fields, every line copied with its
  quantity); returns its id.
- `payments.ts`: `recordPayment(ctx, input)`, `voidPayment(ctx, input)`: `pay` allowed on the
  invoice; posted; same currency; `amount` not zero; the open amount after it not below zero for an
  invoice whose open amount was positive (`overpayment`), a negative amount only while the open
  amount is negative (a refund); one `commitChange` (action `invoicing.payment.record|void`): the
  payment row (period guard) and `writeSystemColumns` of `paid_amount`, `open_amount`,
  `payment_state`. Events `invoicing.payment.recorded|voided` `{ id, documentId }`. Void needs a
  reason and an open period for the payment's date.
- `settings.ts`: get and set per entity; `print_page_id` and `email_page_id` must name pages of the
  published configuration (T15S checks their root block when it exists).

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `invoicing.documents.calculate` | `invoicing.core` | member, read | `{ id }` | the calculation |
| `invoicing.documents.post` | `invoicing.core` | action `post`, change | `{ id, expectedVersion, commandId, exchangeRate? }` | `RecordRow` |
| `invoicing.documents.credit` | `invoicing.core` | action `post`, change | `{ id, commandId }` | `{ id }` |
| `invoicing.payments.list` | `invoicing.core` | member, read | `{ documentId }` | `{ payments: Payment[] }` (needs `paid_amount` visible) |
| `invoicing.payments.record` | `invoicing.core` | action `pay`, change | `{ documentId, paidOn, amount, method, reference?, note?, commandId }` | `Payment` |
| `invoicing.payments.void` | `invoicing.core` | action `pay`, change | `{ id, reason }` | `Payment` |
| `invoicing.settings.get` | `invoicing.core` | member, read | `{ legalEntityId }` | `InvoicingSettings` |
| `invoicing.settings.set` | `invoicing.core` | admin, change | `{ legalEntityId, expectedVersion?, patch }` | `InvoicingSettings` |

**Client.** `BlockHooks` (`packages/blocks/src/hooks.ts`) gains the optional member `invoicing`
(`calculate`, `post`, `credit`, `payments`, `recordPayment`, `voidPayment`, `taxCodes`, `settings`),
filled by the runtime's provider through the procedures above and `finance.tax.codes.list`. Blocks
(each with feature `invoicing.core`, lazily loaded):

> **Overruled on 25 December 2026** (order 935 of the board, `docs/REQUIREMENTS.md` section 4.2): the blocks named for this module below, their "settings: none" and the new member of `BlockHooks` are not built. `docs/design/part-60.md`, section 11, says what is built instead: the general blocks `lines`, `summary` and `list` on the views and operations this module registers.

- `invoicing.lines` (settings: none; the page's record is the invoice): an editable table of the
  lines through the record hooks (add, change, reorder by `position`, remove), product picker that
  fills description, price, unit, tax code and supply; a tax-code select; each line's net computed
  in the browser with `lineNet`; read-only for a posted document.
- `invoicing.summary`: totals and the tax breakdown from `calculate` (drafts) or the stored fields
  (posted); the issues the posting would raise; buttons "Post" (with a confirmation naming the
  number series and the period), "Create credit note", shown with the action.
- `invoicing.payments`: the payments, "Record payment" (amount defaults to the open amount),
  "Void".

Page `apps/client/src/views/settings/invoicing.tsx` at `/settings/invoicing`: per entity the
settings of 3.3.

### 4.7 T15S: issuing and sending

- Template: `invoicing_print.json` (the print template page: root `print.document`, `typeId`
  invoice, `legal: true`, the logo, seller and buyer fields, `print.lines` over `invoice_line` and
  over `invoice_tax`, totals, payment details, exemption texts, the footer; and the e-mail
  template page) and one node `invoicing.delivery` on the "Invoice" page.
- `packages/server/src/invoicing/einvoice-model.ts`: `buildEInvoice(c: SystemCtx, types, id):
  Promise<{ doc: EInvoice; usedFieldIds: string[] }>` (system reads of the posted document, its
  lines and tax rows; the entity; the credited invoice's number and date).
- Job `invoicing.render` (queue `pdf`, `onEvent('invoicing.document.posted')`): `render_state`
  `pending`; UBL with `toUbl`, issues with `checkInvoice`; `renderDocumentPdf({ userId: posted_by,
  pageId: settings.print_page_id ?? the first legal template of the type, recordId, strict: true,
  pdfa: 'PDF/A-3b', embeds: [{ name: '<number>.xml', contentType: 'application/xml', bytes }] })`;
  `storeDocumentFile` twice (`einvoice` first, then `pdf`), each skipped when already stored;
  `render_state` `done`. `PrintStrictError`: `render_state` `failed`, notification kind
  `invoicing.render_failed` to the poster. A pending send continues after `done`.
- Job `invoicing.send` (queue `interactive`): payload `{ deliveryId }`. `email`: the stored PDF and
  XML, subject and body from `renderEmailTemplate` as the requester, `sendEmail` with `tenant:
  { id, audience: 'external', kind: 'invoice', ref: { kind: 'invoice', id }, senderId }` and the
  job's idempotency key; status from the result (`held` and `limited` shown to the requester).
  `peppol`: the sender row of the entity (`not_registered`), no rule error in the stored e-invoice
  (`einvoice_invalid`), `send`, status `sent`. `delivery_state` on the invoice follows.
- Job `invoicing.delivery.email` (`onEvent('email.status')`, `kind = 'invoice'`): updates the
  delivery with that `message_id`. Job `invoicing.peppol.poll`
  (`defineSchedule`, every 300 s): returns at once without a pending Peppol delivery; otherwise asks
  `status` for at most 50 of them.

| Procedure | Feature | Who, effect | Input | Output |
| --- | --- | --- | --- | --- |
| `invoicing.documents.files` | `invoicing.core` | member, read | `{ id }` | `{ files: { kind, bytes, sha256, pdfa, createdAt, allowed }[]; renderState }` |
| `invoicing.documents.download` | `invoicing.core` | action `export`, read | `{ id, kind }` | `{ url }` (signed, 5 minutes) |
| `invoicing.documents.render` | `invoicing.core` | admin, change | `{ id }` | `{ queued: boolean }` (only when no `pdf` is stored) |
| `invoicing.documents.send` | `invoicing.core` | action `post`, change | `{ id, channel: 'email' \| 'peppol', to?: string[], commandId }` | `Delivery` |
| `invoicing.deliveries.list` | `invoicing.core` | member, read | `{ documentId }` | `{ deliveries: Delivery[] }` |
| `invoicing.peppol.lookup` | `invoicing.peppol` | member, read | `{ participantId }` | `{ reachable, documentTypes }` |
| `invoicing.peppol.senders.list` | `invoicing.peppol` | admin, read | none | senders |
| `invoicing.peppol.senders.register` | `invoicing.peppol` | admin, change | `{ legalEntityId }` | sender |

`peppol` sends need the feature `invoicing.peppol`. Block `invoicing.delivery`: files with
download, render state, deliveries, "Send by e-mail" (to the buyer's e-mail, editable), "Send by
Peppol" (when the buyer's participant id is reachable). The invoicing settings page gains a
section to register each entity as a Peppol sender.

### 4.8 T15W: workflows

Step type `invoicing.post` (`packages/workflow/src/steps/invoicing-post.ts`, line in the index;
schema `{ type: 'invoicing.post'; target: { kind: 'trigger' } | { kind: 'var'; name } }`; feature
`invoicing.workflows`; refs the invoice type) and its runner
(`packages/server/src/workflows/steps/invoicing-post.ts`): calls `postInvoice` with the run
principal's store and actor and the step run's command id; a refusal is `fail` with the
refusal's code; a transient error throws. Form in the workflow editor
(`packages/builder/src/workflows/steps/invoicing-post.tsx`). Template `invoicing_workflows.json`
(both `enabled: false`): "Approve and post" (button trigger on the invoice; approval by the role
`finance`; on approval `invoicing.post`), "Overdue reminder" (record trigger on invoice `updated`
when `status = 'posted' and old.status = 'draft'`; wait until `due_date + 3`; condition
`open_amount > 0`; e-mail to `buyer_email`).

### 4.9 T15Q: quote to invoice

`invoicing.documents.fromQuote` (`invoicing.core`, member, change; input `{ quoteId, commandId }`;
output `{ id }`): reads the quote and its lines through the caller's store (`NOT_FOUND` when not
readable), creates through the caller's store a draft invoice (customer from the quote's company,
entity default, currency of the lines) and one line per quote line (`product` and `description`
joined as description, quantity, unit price, discount), in one change with `claimCommand`. Button
"Create invoice" on the quote page (T10D's) with feature `invoicing.core`.

### 4.10 Staff-only code

None. Staff switch the keys and the limit `finance.vatChecksPerDay` with the existing override
tools; template upgrades use the existing Upgrades screen.

## 5. Isolation, sign-in and permissions

Sign-in does not change. No grant key changes. New: twelve tenant tables (three typed); four
trigger functions; system writes to record tables from server code; named actions `post` and
`pay`; files copied from record data (PDF, XML); two adapters calling outside services; jobs on
record events.

**K1 cases** (inputs in `packages/server/test/isolation-inputs/finance.ts`, cases in
`packages/server/test/isolation/part-15.test.ts`; A attacks, B is the victim):

| # | Track | Case |
| ---: | --- | --- |
| 1 | T15K | The three tax tables have row factories (the table-driven suite proves A cannot read, insert, update or delete B's rows) |
| 2 | T15K | `finance.tax.codes.update`, `setArchived`, `rates.*`, `registrations.*` in A with B's ids: `NOT_FOUND`; B unchanged |
| 3 | T15K | B checked a number valid; `finance.vat.check` in A for the same number calls the adapter again (no answer from B's row); `finance.vat.history` in A lists none of B's checks |
| 4 | T15D | Row factories for `period_locks`, `document_renders` and the three typed tables |
| 5 | T15D | As the client role in A: a line naming B's invoice id is refused `DOCUMENT_PARENT`; `period_open` ignores B's locks; `writeSystemColumns` in A with B's id finds nothing |
| 6 | T15D | `finance.periods.lock` and `reopen` in A with B's entity: `NOT_FOUND` |
| 7 | T15D | `storeDocumentFile` in A writes under A's prefix; a render row of B is invisible in A |
| 8 | T15I | `invoicing.documents.post`, `credit`, `calculate`, `payments.*`, `settings.*` in A with B's ids: `NOT_FOUND`, the same answer as for a random id; B unchanged |
| 9 | T15I | A credit note in A whose `credits` names B's invoice is refused at posting; A's invoice whose customer is B's company id gets no buyer field filled |
| 10 | T15I | Job `invoicing.recalc` run with A's event never reads or writes B's rows (`tenant job invoicing.recalc`) |
| 11 | T15I | Counters: A and B with the same pattern; postings in A do not advance B's series |
| 12 | T15S | Jobs `invoicing.render`, `invoicing.send`, `invoicing.delivery.email`, `invoicing.peppol.poll`, each with A's payload naming B's ids: nothing of B read, sent or written |
| 13 | T15S | `invoicing.documents.files`, `download`, `send`, `deliveries.list`, `peppol.senders.*` in A with B's ids: `NOT_FOUND` |
| 14 | T15W | The step `invoicing.post` in A whose target id is B's invoice: the run step fails `not_found`; B unchanged |
| 15 | T15Q | `fromQuote` in A with B's quote id: `NOT_FOUND` |

**K2 cases** (`packages/permissions/test/matrix/part-15.test.ts`):

1. (T15K, T15D) Every admin procedure without `customize`: `FORBIDDEN`; every procedure with its
   feature off: `NOT_FOUND`.
2. (T15D) A person's `records.update` with values for system fields of an invoice: those values
   are ignored; `records.create` or `update` on `invoice_tax`: `FORBIDDEN`; `records.update` or
   `remove` of a posted invoice or its line: `VALIDATION` `document_posted`; the same as the
   system policy.
3. (T15D) A tenant draft that adds a type on `rt_invoice`, maps a field to an undeclared column,
   or tombstones the template's `status` field: `invalid_storage` or `invalid_column`, publish
   refused.
4. (T15I) `post` and `credit` without the action `post`: `FORBIDDEN`; with it but without read of
   the invoice: `NOT_FOUND`; `payments.record` and `void` without `pay`: `FORBIDDEN`.
5. (T15I) A role whose rule hides the company's `vat_number`: posting for such a customer leaves
   `buyer_vat_number` empty and, where reverse charge applies, is refused `buyer_vat_required`.
6. (T15I) `calculate` and `payments.list` for a role that cannot see `total` or `paid_amount`:
   `FORBIDDEN`; a row rule that hides an invoice: `NOT_FOUND`.
7. (T15S) `download` without `export`, or with a field of `used_field_ids` hidden: `FORBIDDEN`;
   `files` marks such files `allowed: false`; `send` without the action `post`: `FORBIDDEN`;
   `peppol.senders.register` without `customize`: `FORBIDDEN`.
8. (T15W) A workflow running as a role without `post`: the step fails `forbidden`.
9. (T15Q) `fromQuote` without create on `invoice` or without read of the quote: `FORBIDDEN` or
   `NOT_FOUND`.

**What the independent reviewer must examine** (an agent that did not see the work; Fable at
`high`, `docs/REQUIREMENTS.md` section 12):

1. (T15K) The three migrations; `vat.ts` (every tenant read through `getTenantDb`, the outside call
   outside any transaction, the daily cap, no cache across tenants); the procedures' grants.
2. (T15D) `1510` and `1512`: every refusal of the guards against a statement that tries it, the
   `current_user` test for deletes, that the setting is reset, the row-security reads of the
   parent; `1511`, `1513` grants and factories.
3. (T15D) The registry rule in `schemaIssues` and `dropSystem`: no path lets a person's write set
   a system column or write a system-row table; the error mapping.
4. (T15D) `documents.ts`: writes only inside the given tenant transaction; history and index rows;
   `takePostingNumber` holds the counter lock to commit.
5. (T15D) `periods.ts`, `renders.ts`: forward-only locks, reopen audited; downloads checked as D10.
6. (T15I) `post.ts`, `credit.ts`, `payments.ts`, `recalc.ts`: the action checks, the poster's
   store for buyer data, every write a system write inside one change, the job's type filter;
   the permissions.md §6.1 additions.
7. (T15S) `einvoice-model.ts` (system read, used field ids complete), the render and send jobs,
   `download`, the delivery listener matching only its own message ids.
8. (T15W, T15Q) The step runner and `fromQuote`: only the run's or the caller's store.
9. Every changed frozen clause of section 6 against the code.

## 6. Frozen contract clauses changed

Each change is made by the step that needs it, which runs `pnpm contract:record` and appends its
`- CONTRACT` line to `docs/DECISIONS.md`; its review report names the file;
`node tools/checks/frozen.mjs --reviewed` passes at the track's end.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T15K | `docs/contracts/tenancy.md` | §1.4 | `tax_vat_checks`: `SELECT, INSERT` only; `tax_codes`: no `DELETE`. | D13, D11 |
| T15D | `docs/contracts/records.md` | §1.5 | "A `table` type names a table of `TYPED_TABLES`; the registry declares each table's columns and kinds, its system and operational columns, whether its rows are made by the system, and whether it is a document or line table. Typed tables are created by migrations only." | D3 |
| T15D | | §3.1 | `autoNumber` may have `at: 'create' \| 'post'`. | D8 |
| T15D | | §3.2 | `invalid_storage` also for an unregistered table or a second type on one table; `invalid_column` also for an undeclared column, a kind that differs, or an unmapped column of a `mapAll` table; `invalid_setting` for `at: 'post'` outside a system field of a document table. | D3, D8 |
| T15D | | §6.8, §6.9, §6.10 | Values for system fields are dropped; a system-row type refuses the three writes with `ForbiddenError`; a write to a document that is not a draft, or to a line of one, is `document_posted`; a field with `at: 'post'` gets no value on create; the database refusals `period_locked`, `system_column`, `document_parent` appear as `ValidationError`. | D4, D5, D8 |
| T15D | `docs/contracts/configuration.md` | §2.3 | The `field` body's `autoNumber` may have `at`. | D8 |
| T15D | `docs/contracts/tenancy.md` | §1.4 | The three typed tables: no `DELETE`; `document_renders`: `SELECT, INSERT`; `period_locks`: `SELECT, INSERT, UPDATE`. | D5, D10 |
| T15I | `docs/contracts/permissions.md` | §6.1, §6.2 | Three more importers of `@erp/records/system`: `packages/server/src/invoicing/post.ts`, `recalc.ts`, `payments.ts`; `system-importers.allow.json` with them. | D7 |
| T15I | `docs/contracts/tenancy.md` | §1.4 | `invoicing_payments`: `SELECT, INSERT, UPDATE`. | 3.3 |
| T15S | `docs/contracts/permissions.md` | §6.1, §6.2 | One more importer: `packages/server/src/invoicing/einvoice-model.ts`. | D7, D17 |
| T15S | `docs/contracts/tenancy.md` | §1.4 | `invoicing_deliveries`: no `DELETE`. | 3.4 |

`packages/records/test/contract/storage-layout.test.ts` pins §3.2 with the sample schema, which
stays sound (D3). If a frozen case uses a table name other than `rt_sample` and expects no issue,
the step changes that case under the owner's standing consent with its own record line and
review, and says so in its report; no other frozen test is expected to change. Not changed:
`expr-cases.json`, `store-cases.json`, `field-types.test.ts` (no new field type).

## 7. What people using the app notice

At each release: nothing. The migrations add empty tables; no key is on; no template object
arrives before staff apply the upgrade; the registry rule passes every existing configuration.

With the keys on and the upgrade applied: an "Invoicing" section with Invoices and Products;
Settings gains Tax, Periods and Invoicing. A company record has invoicing fields. A posted
invoice cannot be edited or deleted; the screen says so and offers a credit note. Numbers appear
only at posting. Posting into a locked month is refused with the month named. With T15S, the PDF
and its XML appear a few seconds after posting, and the invoice can be sent by e-mail or Peppol.

Kept small by: no stored data changed; no interruption; blocks and settings pages lazily loaded
(K6); the recalc job returns at once for other types; posting runs one transaction per invoice.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

Stand-ins: the VIES fixture (`VIES_SOURCE=fixture`, the default outside production); the
e-invoice fixture (`EINVOICE_SOURCE=fixture`, the default everywhere until an account exists);
T10A's stand-in renderer (no PDF/A confirmation); T09C's e-mail stand-in; T03's object store
stand-in.

Lines (each marked with its track, written by that track's documents step):

- T15V, section 5 (environment): "`VIES_SOURCE` (`vies` in production by default, `fixture`,
  `off`), `VIES_URL`; `EINVOICE_SOURCE` (`fixture` until the account below exists, then
  `storecove`), `STORECOVE_URL`, `STORECOVE_API_KEY` (secret)."
- T15V, section 9 (live checks): "Run `VIES_SOURCE=vies pnpm test:live vies` from the hosting
  region." and "With the account: `EINVOICE_SOURCE=storecove pnpm test:live einvoice` (sandbox)."
  Plus, when the builder could not reach the vendors' pages: "The VIES request and Storecove's
  paths and fields in `packages/server/src/adapters/vies.ts` and `einvoice.ts` were written from
  memory; confirm them with the live checks."
- T15V, section 1 (owner decisions): "Open an account with a Peppol access point (planned:
  Storecove), sign its contract and data-processing agreement, compare its price with
  `docs/plan/COSTS.md`, and put the API key in the hosting secrets. Until then invoices are sent
  by e-mail only."
- T15T, section 9: "Compare the starter rates in `packages/tax/src/starter.ts` (read on
  `STARTER_CHECKED_ON`) with Skatteverket and the European Commission's VAT rates table; add a
  dated rate where a change applies."
- T15X, section 9: "Validate the sample files `docs/samples/einvoice/*.xml` (made by `pnpm
  einvoice:samples`) once with an official Peppol BIS Billing 3.0 validator; report any rule it
  finds." And, when the builder could not reach the pages: "Re-check the e-invoicing mandate
  dates of decision 024 (C4) and the Peppol BIS identifiers in `packages/einvoice/src/ubl.ts`."
- T15D, section 12 (before the first paying customer): "Turn on write-once retention (S3 Object
  Lock, compliance mode, 10 years) for the prefix `documents/` of the file bucket, or keep
  document files in a bucket of their own with it."
- T15I, section 1: "Decide which plans get `finance.tax`, `finance.periods`, `invoicing.core`
  (and `invoicing.peppol`, `invoicing.workflows`), then apply the CRM upgrade that carries
  invoicing."
- T15I, section 1: "Have a Swedish accountant read one posted sample invoice of each kind
  (domestic, reverse charge, export, credit note) for the legal mentions (F-skatt text,
  organisation number, VAT numbers)."

## 9. Tests and measurements

| Track | Suite | Proves |
| --- | --- | --- |
| T15T | `packages/tax/test/` | VAT-number shapes for every state (valid and invalid samples); `determineTax` on a table of at least 60 cases (every rule and issue); `calculateDocument` on at least 150 fixed cases (0, 2 and 3 digit currencies through amounts, exact halves, discounts, many rates, credit totals) and 5,000 generated cases against a slow reference in decimal strings (KT1); `starterCodes` complete for the 27 states |
| T15X | `packages/einvoice/test/` | golden UBL files for six samples (domestic, reverse charge, intra-EU goods, export, credit note, foreign currency); every rule of `checkInvoice` caught by a planted fault in at least 40 mutations (KX1); OCR and participant ids |
| T15V | `packages/server/test/adapters/vies.test.ts`, `einvoice.test.ts` | fixtures; the live sources against a local HTTP stand-in (timeouts, 5xx, member-state errors, redirects, size limit, the key never logged) |
| T15K | `packages/server/test/finance/tax.test.ts`, `vat.test.ts`, `e2e/finance-tax.spec.ts` | every procedure, rule and audit row; starter install twice; the VAT check's cache, cap and `unavailable`; the page and its accessibility scan |
| T15D | `packages/db/test/documents/guards.test.ts` | as the client role, every column of the three tables against a posted row, every transition, deletes, lines of posted documents, the period lock, the setting (KD1: 100 % refused) |
| T15D | `packages/records/test/documents/` | registry rule; `dropSystem`; system rows; `documents.ts`; numbers at posting with 200 parallel postings in one scope of which 20 fail, giving 180 consecutive numbers (KD2); both storage settings for the rest of the store |
| T15D | `packages/server/test/finance/periods.test.ts`, `renders.test.ts`, `e2e/finance-periods.spec.ts` | locks and reopen; one render per kind; download rule |
| T15I | `packages/server/test/invoicing/` | calculate, recalc, post (every refusal; domestic, reverse charge with VIES fixture, export, OSS, foreign currency with base amounts that balance), credit, payments, settings; `post-latency.test.ts` (KI1); `gap-free.test.ts` through the procedure (KD2 again); a template upgrade test on a CRM tenant |
| T15I | `packages/blocks/test/invoicing/`, `e2e/invoicing.spec.ts` | the blocks; write an invoice with three lines, post, see the number, record a payment, credit it; the pages in the accessibility scan |
| T15S | `packages/server/test/invoicing/render.test.ts`, `send.test.ts`, `e2e/invoicing-send.spec.ts` | render once, strict refusal and retry, UBL embedded, rule errors block Peppol, e-mail with attachments, statuses, poll; download rule |
| T15W | `packages/server/test/workflows/invoicing-post.test.ts`, `e2e/invoicing-workflow.spec.ts` | the step, the two template workflows |
| T15Q | `packages/server/test/invoicing/from-quote.test.ts`, `e2e/invoicing-quote.spec.ts` | the copy, permissions |
| all | `isolation/part-15.test.ts`, `matrix/part-15.test.ts` | section 5 |

KPIs of the part: K1 0 leaks, every new table, procedure and job covered (T15K, T15D, T15I,
T15S, T15W, T15Q). K2 100 % (same tracks). K3 not worse than `main` (T15D touches the store's write
path only). K4 0 failed requests (T15K, T15D, T15I, T15S add migrations). K5 unchanged. K6 not
worse (blocks and pages lazy). Part KPIs: KT1 tax arithmetic 100 % of fixed and generated cases;
KX1 e-invoice 100 % of golden files equal and of planted faults caught; KD1 posted rows 100 % of
attack statements refused; KD2 0 gaps and 0 duplicates in 200 parallel postings with failures;
KI1 posting an invoice of 50 lines p95 at most 800 ms on the build machine (100 runs).

Each spec names its acceptance commands; the common form is
`pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`
with the suites that apply to the track.

## 10. Interfaces other parts rely on

Stable from the merge of the named track.

**Typed and document tables (T15D), for parts 16, 17 and 18.**

- A new typed table: a migration in the part's block with the ten system columns of records.md
  §1.1, `extra`, the two indexes of §1.3, `tenant_fn.protect`, `revoke delete`, and for a document
  table the trigger `tenant_fn.document_guard('<area>', '<date column>', '<entity column>',
  '<system columns>', '<operational columns>')` (with the columns `status`, `number`, `posted_at`,
  `posted_by` as in `rt_invoice`); a line table `tenant_fn.document_line_guard('<document table>',
  '<parent column>', '<system columns>')`; a plain table of dated money
  `tenant_fn.period_guard('<area>', '<date column>', '<entity column>')`. Plus a file
  `packages/records/src/model/typed-tables/<module>.ts` and one line in `typed-tables.ts`, a row
  factory and an extras line.
- A record type on it in the template, every declared column mapped when `mapAll`.
- System writes from `@erp/records/system`: `lockDocument`, `readChildren`, `writeSystemColumns`,
  `insertSystemRows`, `replaceSystemRows`, `takePostingNumber` (4.4), from a file the part adds to
  permissions.md §6.1. Registry helpers from `@erp/records/model`: `typedTable`, `documentTypeOf`,
  `fieldOfColumn`, `isSystemField`.
- A posting is one `commitChange`: `claimCommand`, `lockDocument`, checks, `assertPeriodOpen`,
  `lockEntityCurrency`, `takePostingNumber`, system writes, `completeCommand`.
- Period locks: `tenant.period_locks`; areas `sales` (this part), `purchases` (17), `inventory`
  (16), `ledger` (18), `all`; `assertPeriodOpen(tx, entityId, area, day, path)` and
  `fiscalPeriodOf` from `packages/server/src/finance/periods.ts`; `finance.periods.*` list any
  area found plus the four. Part 18 locks `ledger` and may lock `all` at year end.
- Stored files: `storeDocumentFile`, `documentRenders`, `renderDownloadAllowed`; kinds are free
  text (`pdf`, `einvoice` here).
- Numbers: `autoNumber.at: 'post'` on a system text field; `INV-{FY}-{seq:6}` is the invoice
  pattern.

**Tax (T15T, T15K), for parts 17 and 18.**

- `@erp/tax`: `determineTax`, `calculateDocument`, `normalizeVatNumber`, `TAX_CATEGORIES`.
  Purchase documents (part 17) use the same functions with the roles of seller and buyer swapped
  and codes whose `applies_to` is `purchases` or `both`; reverse charge on purchases (self-assessed
  VAT) is part 17's to add as a reason.
- `tenant.tax_codes`, `tenant.tax_rates`, `tenant.tax_registrations`; `taxCodesAt(db, day)`,
  `checkVatNumber(ctx, …)` from `packages/server/src/finance/`.
- A North American tax provider later: an adapter returning `DetermineResult` per line (with its
  own rates) behind a setting per entity; `calculateDocument` stays.

**Invoices (T15I), for parts 16 and 18.**

- Types by table: `rt_invoice` (keys `invoice`), `rt_invoice_line` (`invoice_line`),
  `rt_invoice_tax` (`invoice_tax`), and `product` (shared table); find them with `documentTypeOf`
  and the type key; fields by column with `fieldOfColumn`.
- Posted invoice data for the ledger (part 18): header `legal_entity_id`, `issue_date`,
  `customer_id`, `currency`, `exchange_rate`, `kind`, `credits_id`, the totals in document and
  base currency; tax rows `category`, `rate`, `tax_code`, `taxable`, `tax`, `taxable_base`,
  `tax_base`; lines `product_id`, `net_amount`, `net_base`, `tax_category`, `tax_rate`. The lines'
  `net_base` add up to their tax row's `taxable_base` (D14), so receivable = Σ `taxable_base` +
  Σ `tax_base` = `total_base` exactly. Credit notes are positive amounts with `kind =
  'credit_note'`; the ledger reverses their sign.
- Payments: `tenant.invoicing_payments` (amount in document currency, `paid_on`, voided rows
  kept); events `invoicing.payment.recorded`, `invoicing.payment.voided` `{ id, documentId }`.
- Event `invoicing.document.posted` `{ typeId, id, kind, legalEntityId }` after the commit; part
  18 posts the entry from it, part 16 may create a stock issue from lines with a `goods` product.
- `product`: part 16 adds its stock fields to this type (by template change), keeps `kind`,
  `unit`, `tax_code`, `unit_price`; part 18 may add a revenue account field.
- Named actions on the invoice type: `post`, `pay`; parts 16 to 18 add their own keys on their
  types.

**Issuing (T15S, T15X, T15V).** `buildEInvoice`, `toUbl`, `checkInvoice`, `einvoiceAdapter`
(part 17 may add `receive` to the adapter for incoming invoices), `tenant.invoicing_deliveries`.

**Names.** Feature keys, procedures, events and jobs start with `finance.` or `invoicing.`;
catalog namespaces `tax`, `finance`, `invoicing`; notification kind `invoicing.render_failed`;
limit key `finance.vatChecksPerDay`.

**Assumed about parts not merged.**

- T14E, T14F, T14N, T14P: `getEntity`, `entitiesIn`, `lockEntityCurrency`, `rateSourceFor`,
  `convertAmount`, `CURRENCY_CODES`, `currencyDigits`, `fiscalYearOf`, the `legalEntity` field,
  `money.numbering.setNext`, `{FY}` with `perFieldId`, as `docs/design/part-14.md` section 10.
- T07D: `nextPatternNumber(tx, field, row)`, `dropComputed`, the order inside `create` and
  `update`, `defaultValue`, `record_counter_scopes`, `writeComputed` in `@erp/records/system`.
- T03: `claimCommand`, `completeCommand`, history rows (`writeVersion` or the merged name),
  `storeFile` with a free `kind`, `tenant.file_objects`, `records.number.fill`, `signDownload`.
- T01B: `maintainIndex`; T02B: `tableOf` unchanged for `table` types.
- T12D: `TypeRule.actions`, `store.allows(typeId, action, recordId?)`, an absent key never allows
  (except `export`), the role editor lists keys found in roles.
- T02A: `defineJob`, `onEvent` with a prefix, `defineSchedule`, queue `pdf`, `runJobsUntilIdle`,
  a K1 case per job.
- T10A: `renderDocumentPdf`, `PrintStrictError`, `renderEmailTemplate`, `listTemplates`,
  `print.lines` over any type with a reference to the printed record.
- T09C: `sendEmail` with `tenant.kind: 'invoice'`, attachments, `email.status`.
- T08B, T08E: `defineStepType`, `defineStepRunner`, `StepContext.principal`, the template
  workflow format; T10D: the `quote` and `quote_line` types and the quote page.
- T11F: the posted documents, their lines and their stored files are kept after a deletion by the
  registry of the typed tables, without an entry (T15D, steps S5a and S5b; `docs/HOWTO.md`, "Add a
  document table", point 6). T15I adds `tenant.invoicing_payments` to `RETAINED_ON_DELETION`.
  **Condition for T15I:** no account gets a feature that posts before every server (the admin
  project and the staff worker) runs a release with step S5a; an older one that takes over a deletion
  removes the posted documents. T12I (if merged): the template marks the
  three invoicing types `retainOnErasure: true`. T08A (if merged): the two adapters join the
  egress allow-list. Each is rule 10 of `autobuild/CHAIN.md`, not a need.
- TS10 (very large types in own tables) registers its generated tables through `typedTable`
  (a pattern entry), not by editing this part's files.

If an assumption does not hold when a step starts, the step uses the merged name and keeps the
behaviour described here; if the behaviour is missing, it stops and reports.

## 11. Corrections

- `autobuild/tracks.json`: replace T15 (30 steps) by nine tracks:
  - `T15T`, part 15, "Tax rules library", groups "L2: package @erp/tax", `needs: []`, 8 steps.
  - `T15X`, part 15, "E-invoice library", groups "M2: package @erp/einvoice", `needs: []`, 9 steps.
  - `T15V`, part 15, "VIES and Peppol adapters", groups "L2, M2: outside services with stand-ins",
    `needs: []`, 9 steps.
  - `T15K`, part 15, "Tax setup", groups "L2: tax codes, rates, registrations, VAT checks",
    `needs: ["T14E", "T15T", "T15V"]`, 13 steps.
  - `T15D`, part 15, "Document foundations", groups "L2: typed document tables, guards, numbers at
    posting, period locks, stored files", `needs: ["T14N"]`, 19 steps.
  - `T15I`, part 15, "Invoices", groups "M2: template, posting, credit notes, payments",
    `needs: ["T15D", "T15K", "T12D"]`, 21 steps.
  - `T15S`, part 15, "Issuing and sending invoices", groups "M2: stored PDF/A-3, e-invoice, e-mail,
    Peppol", `needs: ["T15I", "T10A", "T09C", "T15X"]`, 17 steps.
  - `T15W`, part 15, "Invoices in workflows", groups "M2: post step, template workflows",
    `needs: ["T15I", "T08E"]`, 6 steps.
  - `T15Q`, part 15, "Quote to invoice", groups "M2", `needs: ["T15I", "T10D"]`, 5 steps.
  107 steps in place of 30. Branches `claude/final-build-t15t` … `-t15q`. T15T, T15X and T15V
  start today.
- `T16`: `needs` "T15" becomes "T15I" (the product type, the document machinery through T15D,
  the posted event). `T18`: "T15" becomes "T15I" (posted invoices, tax rows, payments). `T17`
  reaches part 15 through T16; if its design posts purchase invoices it needs "T15K" and "T15D"
  too, which T15I already implies.
- `docs/plan/BUILD_ORDER.md`, part 15: "Needs first" is L1 (all of part 14), F1, F2, F4 (T07D), F5
  (T08E, for T15W only), F7 (T10A), F15 (T09C), F10's named actions (T12D) and M1 (T10D, for T15Q
  only). Size about 15 thousand lines of code and 12 thousand of tests, 107 steps (table: 30),
  because the part holds two pure packages, two vendor adapters, three typed tables with database
  guards, nine track closings and a template module.
- `docs/plan/ROADMAP.md`, M2: "a sales-tax service for North America" waits for the first North
  American customer (`docs/REQUIREMENTS.md` C4); the tax interface is ready for it (section 10).
- `docs/plan/DATA_MODEL.md` 6.3 and 6.4: `fiscal_calendar`, `fiscal_period` are computed and
  `period_lock` is `tenant.period_locks` with a date (D9); `sequence_counter` is T07D's counters
  with `at: 'post'` (D8); `tax_rule` is code (D11); `document_render` is `tenant.document_renders`
  (D10); the document mixin's statuses are `draft`, `posted`, `reversed`, with `kind` for credit
  notes (D6).
- Decision 024, "When to revisit": the e-invoicing provider is chosen as Storecove behind an
  adapter that sends UBL built by the platform (D18); the owner confirms with the contract.
- The audit's M2 row ("arrives through a template upgrade"): holds; L2's row ("records §6.8-6.11,
  §1.2") is §1.5, §3.1, §3.2, §6.8 to §6.10, configuration §2.3, permissions §6.1 and tenancy §1.4
  (section 6).
- Webhook events `invoice.posted` and `invoice.paid` (T09E's registry) are not in this part; a
  small follow-up after T09E and T15I are merged adds them with one file each.

## Country packs re-cut (9 December 2026)

Owner decisions of 9 December 2026, afternoon, and its correction (`docs/DECISIONS.md`;
`docs/REQUIREMENTS.md` section 7): tax codes and rates come only from the entity's country pack
(`docs/design/part-14.md`, section "Country packs re-cut", P1 to P12) or, in the US, from the tax
provider; a tenant never types a rate; there is no generic fallback; an entity in a country without a
pack gets no invoicing (`no_country_pack`); the tax of a line is chosen by seller entity, buyer location
and item type; US sales tax goes through a tax-provider adapter (Stripe Tax first, a fake in tests, no
manual-rate fallback: an unavailable provider leaves the invoice a draft that a job retries). D11's
"the rates are tenant data" is replaced by R1. The full track table is in
`autobuild/designs/recut-country-packs.md`.

| Track | Change | Needs (new) | Steps |
| --- | --- | --- | ---: |
| T15T | merged; unchanged (its `starter.ts` is removed by T15K, R1) | | 8 |
| T15X, T15V | running; unchanged; they serve the Sweden pack (Peppol format, VIES, access point) | | 9, 9 |
| T15K | re-scoped: "tax setup from the country pack" (R1) | T14E, T15T, T15V, T14K, T14S | 11 → 12 |
| T15D | unchanged (period locks by date: fiscal years from any month already work) | | 17 |
| T15I | the tax-engine seam and the `pack` engine; `requirePack` (R5) | + T15J | 19 → 20 |
| T15S | legal mentions, locale and e-invoice format from the pack (R9) | | 15 → 16 |
| T15W, T15Q | unchanged (T15U adds the `waiting_tax_provider` outcome to T15W's step if merged) | | 4, 3 |
| T15J (new) | `determineSaleTax` and nexus arithmetic in `@erp/tax` (R2, R3) | none | 8 |
| T15P (new) | the tax-provider adapter: Stripe Tax driver and fake (R4) | none | 8 |
| T15U (new) | US sales tax on invoices: provider engine, waiting drafts, retry job, transactions (R5) | T15I, T15J, T15P, T14U | 14 |
| T15N (new) | economic nexus per US state (R6) | T15U, T15K | 9 |
| T15R (new) | sales tax due per jurisdiction (R6) | T15U | 6 |

**R1. Tax setup from the pack (T15K).** Section 3.1 is replaced:

- `1500_tax_entity_settings.sql`: `tenant.tax_entity_settings`: `tenant_id`, `legal_entity_id uuid not
  null`, `pack_id text not null` (check `^[a-z]{2}$`), `offered_codes text[]` (null = every code of the
  pack; else codes of the pack, checked in code), `default_sales_code text`, `default_purchase_code
  text`, `exemption_options text[] not null default '{}'`, `version integer not null default 1`,
  `updated_at timestamptz not null default now()`, `updated_by uuid`. Primary key `(tenant_id,
  legal_entity_id)`. Default grants. No rate column anywhere.
- `1501_tax_registrations.sql`: as 3.1 plus `region text` (check `region is null or region ~
  '^[A-Z]{2}$'`), scheme check `in ('vat','oss','us_sales_tax')`, check `(scheme = 'us_sales_tax') =
  (region is not null)`; unique `(tenant_id, legal_entity_id, country, coalesce(region, ''), scheme)`.
- `1502_tax_vat_checks.sql`: as 3.1.
- `tenant.tax_codes` and `tenant.tax_rates` are not built.

`packages/server/src/finance/tax.ts`: `taxCodesAt(db, legalEntityId, day)` (the pack's codes through
`taxCodesOn`, filtered by `offered_codes`; P4's shape), `taxFind(db, legalEntityId, day)` (P4's
`findTaxCode`), `settingsOf`, `setSettings`, registration changes; the `tax` applier. Procedures
(feature `finance.tax`):

| Procedure | Who, effect | Input | Output |
| --- | --- | --- | --- |
| `finance.tax.codes.list` | member, read | `{ legalEntityId, day? }` | `{ packId, packVersion, codes: (TaxCodeInfo & { offered, providerRated, purchaseKind? })[] }` |
| `finance.tax.settings.get` | member, read | `{ legalEntityId }` | the settings, or the pack defaults with `version: 0` |
| `finance.tax.settings.set` | admin, change | `{ legalEntityId, expectedVersion, offeredCodes?, defaultSalesCode?, defaultPurchaseCode?, exemptionOptions? }` | the settings |
| `finance.tax.registrations.list`, `.create`, `.update`, `.remove` | admin | the columns of `1501` | registrations |
| `finance.vat.check`, `finance.vat.history` | as 4.5 | as 4.5 | as 4.5 |

Refusals: `no_country_pack`, `entity_country_missing`, `pack_not_applied` (T14K), `unknown_code`,
`unknown_exemption`, `scheme_not_in_pack`, `region_required`, `unknown_region`, `CONFLICT`
`stale_version`. The `starter`, `installStarter`, `codes.create`, `codes.update`, `codes.setArchived` and
`rates.*` procedures of 4.5 are not built. T15KS06 removes `packages/tax/src/starter.ts` (the data now
lives in the Sweden pack and the EU layer) with a `docs/DECISIONS.md` line. K1 cases 1 to 3 of section 5
become: settings and registrations of tenant A unseen by B; a VAT check of A unseen by B; the applier
writes only in the caller's transaction. Frozen clause: tenancy.md §1.4 for `tax_vat_checks` only.

**R2. One determination for every regime (T15J).** In `@erp/tax` (`src/sale.ts`):

```ts
interface SaleTaxInput {
  seller: { country: string; regime: 'eu_vat' | 'us_sales_tax';
            registrations: { country: string; region?: string | null; scheme: 'vat' | 'oss' | 'us_sales_tax' }[] };
  buyer: { country: string | null; region: string | null; postalCode: string | null;
           vatNumber: string | null; vatValid: boolean | null };
  item: { supply: 'goods' | 'services'; servicePlace?: 'supplier' | 'customer';   // as in determineTax
          taxClass: string | null; regionHasSalesTax?: boolean };
  chosen: TaxCodeInfo;                       // the line's or the product's code, else the pack default
  find: DetermineInput['find'];
}
type SaleTaxResult =
  | { ok: true; engine: 'pack'; code: TaxCodeInfo; reason: DetermineReason; warnings?: TaxWarning[] }
  | { ok: true; engine: 'provider'; jurisdiction: { country: 'US'; region: string; postalCode: string | null }; taxClass: string | null; reason: 'us_destination' }
  | { ok: true; engine: 'none'; code: TaxCodeInfo | null; reason: 'us_export' | 'us_no_sales_tax' | 'us_not_registered' }
  | { ok: false; issue: DetermineIssue | 'buyer_region_required' | 'regime_not_supported' };
```

`eu_vat` delegates to `determineTax` unchanged, warnings included; the tax class says nothing about the
place of a service there, the caller sets `servicePlace`. `us_sales_tax`: buyer outside `US` → `us_export`
(`find('US', { category: 'O' })`); no region → `buyer_region_required`; `regionHasSalesTax === false` →
`us_no_sales_tax`; no `us_sales_tax` registration for the region valid now → `us_not_registered`; else
`provider`. Item type: `supply` plus the pack's `taxClass` (whose provider tax code the engine sends).
Rejected: putting the US branches into `determineTax` (T15T's tested contract would change).

**R3. Nexus arithmetic (T15J).** `nexusPeriod(rule, day)` → ranges: `current_or_previous_calendar_year`
→ the current year up to `day` and the whole previous year; `previous_calendar_year` → the previous
year; `rolling_12_months` → the twelve months ending on `day`; `previous_four_quarters` → the four
calendar quarters before the quarter of `day`. `nexusStatus(rule, totals[])` → `{ reached, range }`:
reached when, in any range, sales ≥ `salesThreshold` (when set) `combine` transactions ≥
`transactionThreshold` (when set).

**R4. The tax-provider adapter (T15P).** `packages/server/src/adapters/tax-provider.ts`:

```ts
interface TaxProvider {
  provider: 'stripe_tax' | 'fake';
  calculate(account: string, req: TaxCalcRequest): Promise<TaxCalcAnswer>;
  recordTransaction(account: string, r: { calculationId: string; reference: string }): Promise<{ ok: true; transactionId: string } | TaxProviderFailure>;
  reverseTransaction(account: string, r: { transactionId: string; reference: string; lines?: { reference: string; amount: number }[] }): Promise<{ ok: true; transactionId: string } | TaxProviderFailure>;
}
interface TaxCalcRequest { currency: string; taxDate: string;
  customer: { line1: string; city: string; region: string; postalCode: string; country: string; exempt: boolean };
  lines: { reference: string; amount: number; quantity: string; taxCode: string }[] }
type TaxCalcAnswer = { ok: true; calculationId: string; expiresAt: string; totalTax: number;
    lines: { reference: string; tax: number; breakdown: { level: 'country' | 'state' | 'county' | 'city' | 'district';
      country: string; region: string | null; name: string; code: string | null; rate: string; taxable: number; tax: number; reason: string | null }[] }[] }
  | TaxProviderFailure;
type TaxProviderFailure = { ok: false; kind: 'unavailable' | 'invalid_address' | 'not_registered' | 'rejected'; detail: string };
```

The account is the tenant's connected Stripe account (`acct_…`, `Stripe-Account` header), because Stripe
Tax computes only where that account is registered. Choice: `TAX_PROVIDER` (`stripe` | `fake`), fail-safe
fake only in development and test; `STRIPE_TAX_API_KEY` (the platform's key, used with the header).
Rejected: the platform's own account without the header (wrong registrations); the `stripe` npm package
(three form posts do not need it; the gate and the fake stay simple).

**R5. The tax-engine seam, the provider engine and waiting drafts (T15I, T15U).**
`packages/server/src/invoicing/tax-engine.ts` (T15I): `interface TaxEngine { name: 'pack' | 'provider';
compute(ctx, doc, opts: { quote: boolean }): Promise<EngineResult> }` where `EngineResult` is `{ ok: true;
lines: { lineId; taxCode; category; rate; reason }[]; rows: TaxRow[] }` or `{ ok: false; issues }` or
`{ ok: false; waiting: true; detail }`; `defineTaxEngine`, `taxEngineFor(pack)` (`tax_engine_missing`).
T15I builds `pack` (EU). T15U builds `provider`, its tables and jobs:

- `1540_invoicing_us_tax.sql`: `rt_invoice` + `buyer_line1`, `buyer_city`, `buyer_region`,
  `buyer_postal_code` (text, user columns copied at posting as D16), `tax_state text not null default
  'none'` (operational; check in `('none','waiting','failed')`), `tax_calculation_ref text`,
  `tax_transaction_ref text` (system); `rt_invoice_tax` + `jurisdiction_level` (check in
  `('country','state','county','city','district')`), `jurisdiction_region`, `jurisdiction_name`,
  `jurisdiction_code`, `taxability_reason` (system text). The two guard triggers are dropped and created
  again with the new column lists in the same migration (additive in effect: no data changes).
- `1541_invoicing_tax_waits.sql`: `tenant.invoicing_tax_waits`: `tenant_id`, `id`, `document_id uuid not
  null`, `legal_entity_id uuid not null`, `requested_by uuid not null`, `command_id uuid not null`,
  `state text not null` (check in `('waiting','done','failed')`), `attempts integer not null default 0`,
  `next_attempt_at timestamptz not null`, `last_issue text not null default ''`, `created_at`,
  `updated_at`. Primary key `(tenant_id, id)`; unique `(tenant_id, document_id) where state =
  'waiting'`; index `(tenant_id, state, next_attempt_at)`. Grants `SELECT, INSERT, UPDATE`.
- `1542_tax_provider_accounts.sql`: `tenant.tax_provider_accounts`: `tenant_id`, `legal_entity_id`,
  `provider text not null` (check `'stripe_tax'`), `account_ref text not null` (check
  `^acct_[A-Za-z0-9]{8,64}$`), `version`, `updated_at`, `updated_by`. Primary key `(tenant_id,
  legal_entity_id)`. Default grants.

Posting a provider invoice: checks of T15I, then `determineSaleTax` per line, then one `calculate` call
outside the transaction (lines `provider` only), then the posting transaction with the answer (refusing
a calculation past `expiresAt`). `unavailable` → the draft stays, `tax_state = 'waiting'`, a wait row,
answer `{ status: 'waiting_tax_provider' }`. Job `invoicing.taxRetry` (schedule 300 s) posts due waits as
`requested_by` (permissions.md §6.1 and §6.2: the job uses the requester's store; the action `post`
rechecked), backoff 5 min × 2ⁿ up to 6 h, 48 attempts, then `failed` and event `invoicing.tax.failed`.
Job `invoicing.taxRecord` records the transaction after posting and reverses it for a credit note.
Rejected: posting with the last known rate (owner: never a guessed rate); a manual rate (owner).

**R6. Nexus tracking and the sales-tax-due report (T15N, T15R).** `1545_tax_nexus_alerts.sql`:
`tenant.tax_nexus_alerts` (`tenant_id`, `id`, `legal_entity_id`, `region`, `reached_on date`,
`period_from date`, `period_to date`, `pack_version text`, `notified_at`, `acknowledged_at`,
`acknowledged_by`, `created_at`; unique `(tenant_id, legal_entity_id, region, period_from)`; grants
`SELECT, INSERT, UPDATE`). No amount is stored: figures are computed through the caller's store each
time (`CLAUDE.md`, copies of record data). `finance.nexus.list`, `finance.nexus.acknowledge`; schedule
`finance.nexus.check` daily. `finance.salesTax.due` sums `rt_invoice_tax` rows by jurisdiction
(posted invoices plus, posted credit notes minus, by issue date) through the caller's store; the ledger
keeps one sales-tax account per pack code, so jurisdictions come from the tax rows.

**R7. Isolation and permissions.** New tenant tables (`tax_entity_settings`, `invoicing_tax_waits`,
`tax_provider_accounts`, `tax_nexus_alerts`) protected and covered by K1; jobs `invoicing.taxRetry`,
`invoicing.taxRecord`, `finance.nexus.check` each get a K1 case (they read and write one tenant per
delivery, through `getTenantDb`); the retry posts as the stored requester only after checking the
requester is still a member with the action `post` (Fable review); K2: `finance.taxProvider.*`,
`finance.tax.settings.set`, `finance.tax.registrations.*`, `finance.nexus.acknowledge` need
`customize`. The adapter receives the account id and figures, never a tenant id, and logs neither.

**R8. Stand-ins and `docs/HUMAN_TODO.md` lines.** The build uses the fake provider only. Lines: (T15P)
the Stripe Tax key `STRIPE_TAX_API_KEY`, Stripe Tax enabled on the platform account, Stripe Connect for
tenants' accounts (onboarding is a later track with mockups), and the live check `TAX_PROVIDER=stripe
pnpm test:live tax-provider` (the script the step adds, skipped without the key); the request and answer
shapes of R4 checked against Stripe's API reference; (T15U) each US tenant registers in Stripe for the
states where it holds a `us_sales_tax` registration. The T15T starter-rate line is replaced by T14S's
pack-source line.

**R9. Issuing from the pack (T15S).** The render reads `legalMentions(pack, facts)`, formats with the
pack's locale, embeds the e-invoice only when `einvoice.default` is set, and refuses Peppol otherwise
(`no_einvoice_format`); a required seller field of the pack that is empty is a strict refusal.

**R10. Interfaces and corrections.** Section 10 "Tax" now reads: `taxCodesAt(db, legalEntityId, day)`,
`taxFind`, `tenant.tax_entity_settings`, `tenant.tax_registrations` (with `region`), `checkVatNumber`;
`determineSaleTax`, `nexusPeriod`, `nexusStatus` from `@erp/tax`; `taxProviderAdapter()`;
`defineTaxEngine`. Purchase documents (part 17) read pack codes with `purchaseKind`. The note "a North
American tax provider later" is done by T15P and T15U. `autobuild/tracks.json` (chain session): T15K
needs T14K; T15I needs T15J; new tracks T15J, T15P, T15U, T15N, T15R (part 15, priority 2, prepared).
