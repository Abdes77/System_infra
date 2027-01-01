# Design of part 10: reports, print templates and PDF (F7) and CRM depth (M1)

Part 10 of `docs/plan/BUILD_ORDER.md`. Work groups F7 and M1 of `docs/plan/ROADMAP.md`.
Decision records: 021 (files and PDF), 022 (search and reports), 016 (jobs), 009 (configuration),
010 (blocks). Requirement ids are `Q10.<n>`, listed in the five specs. Migration block: `1000`
to `1099`. Written 8 December 2026 against `main` at the MVP plus track T00, and the designs of
parts 2, 3, 4 and 7.

| Track | Holds | Needs | Steps | Migrations | Spec |
| --- | --- | --- | ---: | --- | --- |
| T10P | The print engine: package `@erp/print` (document model, HTML and e-mail builders, charts, barcodes, value formatting, spreadsheet writer, the print walk), the PDF renderer adapter, the renderer stand-in and its lock-down test | none | 11 | none | `autobuild/archive/T10P/SPEC.md` |
| T10A | Print templates and PDFs made on the server: print blocks, preview, render job, stored outputs, e-mail templates, builder starters | T10P, T02A, T03, T04, T07A, T07B | 19 | tenant `1000` | `autobuild/archive/T10A/SPEC.md` |
| T10B | Report pages: parameters, tables, pivot tables, charts, period comparison, lists; exports to PDF and spreadsheet as jobs; two-level totals in the store | T10A, T02B | 15 | none | `autobuild/archive/T10B/SPEC.md` |
| T10C | Block `calendar` and default values in block `form` | none | 8 | none | `autobuild/archive/T10C/SPEC.md` |
| T10D | CRM depth in `templates/crm`: quotes with lines and a print template, logged calls, meetings and e-mails, a calendar page, related records in the timeline | T10A, T10C, T07C, T07D | 12 | none | `autobuild/archive/T10D/SPEC.md` |

No platform migration, no online step. Numbers `1001` to `1099` stay free for repairs.

Words used below. A *document* is one PDF page set made from a template and one record. A
*print template* is a page whose root block is `print.document`. A *print block* is a block
type whose name starts with `print.` and that can be printed on the server. The *renderer* is
the service that turns HTML into PDF (Gotenberg, a packaged Chromium). An *output* is a file
made on request (a PDF or a spreadsheet) and kept for the person who asked. A *report page* is
a page holding report blocks (`report.*`); its *parameters* are page variables. *Two-level
totals* are totals grouped by one field and then by a second one (a pivot table).

## 1. What this part delivers, and what stays out

Delivered. Tenant administrators design print templates and e-mail templates in the builder,
block by block, with a live preview built from a real record. A person who may read a record
prints it with any template they can open: the server builds one self-contained HTML document
with that person's permissions (hidden fields stay blank), and the renderer turns it into a PDF
in a background job; the person downloads it within seconds from a one-minute link. Report
pages show tables, pivot tables, charts, lists and figures compared with an earlier period,
driven by parameters (period, a record, a choice, a person); a report exports to PDF or to a
spreadsheet as a job, recorded in the audit log, and the person is notified when it is ready.
The CRM template gains quotes with lines, totals and a printable quote, logged calls, meetings
and e-mails shown in the timeline of companies, contacts and deals, and a calendar of tasks and
meetings. Everything sits behind feature keys that start off; CRM content reaches a tenant when
staff apply the template upgrade.

Out of this part:

- Stored, unalterable PDFs of posted documents, gap-free numbers, PDF/A-3 with an embedded
  e-invoice: parts 15 (L2, M2). This part gives them the rendering function and the `strict`
  mode (section 10.1).
- Sending a document by e-mail, and sending any e-mail from a template: parts 8 (workflow step)
  and 15 (invoices) call `renderEmailTemplate` and send themselves.
- Scheduled reports (a report e-mailed every Monday): a workflow of part 8 can call the export.
- Reading incoming e-mail into the CRM (BCC address, mailbox sync): v2 (`docs/plan/ROADMAP.md`,
  "What waits for v2"). E-mail logging here is a person writing down an e-mail on a record.
- Pre-computed totals and the reporting copy (S9, track TS9) and the 60-second shared totals
  memory (S3, track T06A). Report blocks read totals only through `store.totals`, so both can be
  added inside the store later (section 10.2).
- The publish check that refuses a field classified `secret` on a legal template: it needs the
  classification tags of F10 (part 12).
- Bulk printing (one template over many records in one file): part 15's month-end batch.
- Replacing the MVP's PDF of one record (`records.pdf`, drawn in the browser by
  `packages/runtime/src/print/`): it stays as it is.

## 2. Design decisions

Each entry: the fork, the choice, the reason, the option rejected.

### Tracks

**2.1 Five tracks, two of which start today.** The pure print engine (document model, HTML,
charts, barcodes, formatting, spreadsheet writer, the renderer adapter and its stand-in) touches
no tenant data, no procedure and no file another running track edits, so it is track T10P with
no needs. The calendar block and form defaults are block work inside `packages/blocks` on
today's hooks, so T10C has no needs either. Print templates (T10A) need the job worker (T02A),
file storage (T03), the builder of part 4 (T04, which rewrites `packages/builder/src/**` and
asks other designers to stay out until it is merged), the job-side user access of T07A and the
formula language of T07B. Reports (T10B) need T10A's print path and T02B's rewritten
`totals.ts`. CRM depth (T10D) needs the print template blocks, the calendar, the timeline (T07C)
and computed fields (T07D). Rejected: one track of 17 steps (it would wait for everything and
then run 60 steps in a row); reports and print templates in one track (they share
`@erp/print` but not their files after T10P, and part 15 needs only print templates).

**2.2 T10D stays one track.** Quotes and interaction logging both edit the same objects of
`templates/crm/objects/` (the role bodies in `roles.json`, the deal, company and contact pages in
`pages.json`, the navigation). Two tracks would conflict on the same JSON objects.

### Where templates and reports live

**2.3 A print template is a page whose root block is `print.document`; no new object kind.**
`docs/plan/DATA_MODEL.md` names working kinds `print_template` and `report`. A page already has
everything a template needs: a permanent id, draft, preview, publish, rollback, layers and
template upgrades (decision 009), part 4's merge per block node, `roles` (who may use it), a
`feature` member and `params` (the record printed is the page parameter `id`). Block types are
not checked by `@erp/config` (configuration.md §2.6), so new block types need no format change.
Paper size, margins and the header and footer are settings of the root block. Rejected: new
kinds `print_template` and `report`. They would change configuration.md §1.2 and §11 (a
format 3 after part 4's format 2), the builder, `resolveConfig`, upgrades and fixtures, for
nothing a page does not already do.

**2.4 An e-mail template is a page whose root block is `email.document`.** The same reasons.
Its settings hold the subject; its body holds the print blocks that make sense in an e-mail.

**2.5 A report is a page with report blocks; its parameters are page variables.** Decision
022 defines a report as "a page of report blocks with parameters". Page variables (`vars`,
configuration.md §2.5) already carry typed state, expressions already read `vars.<name>`, and
the block `report.params` sets them. No report root block is needed: any page can hold report
blocks, and the export button exports the page it is on.

**2.6 How the server recognises them.** The server looks pages up in the caller's resolved
configuration (`access.config`, so pages and block nodes the caller's roles do not reach are
absent) and checks the root type: `print.document` for `print.*` procedures, `email.document`
for e-mail previews; a report export needs at least one `report.*` block. Any other page is
`NOT_FOUND`.

### The engine

**2.7 A new package `@erp/print` that the server and the browser share.** The server may not
import `@erp/blocks` (`docs/ARCHITECTURE.md` §2, and it would pull React). The pure part of a
print block (settings schema, data needs, the function that turns settings and data into a
document tree) therefore lives in `@erp/print`; `@erp/blocks` wraps it with a screen component.
New dependency lines: `print -> records (/expr, /model), config` (T10P), `print -> formula`
(T10B), and `print` added to the allowed imports of `blocks`, `runtime`, `builder` and `server`.
Rejected: building HTML from React components on the server (`renderToStaticMarkup` of the
block components: the server would import the browser packages, and every block component would
need a server data path).

**2.8 One document model, a superset of the MVP's `PrintNode`.** `DocNode` (section 4.1) keeps
the six kinds of `PrintNode` with the same members and adds tables with alignment, widths and a
foot, columns, images, SVG drawings (charts, barcodes), key-value lists, spacers and page
breaks. A `PrintNode` is therefore a valid `DocNode`. Rejected: changing `PrintNode` in
`@erp/blocks` (the MVP's PDF path would have to draw kinds it cannot).

**2.9 One HTML builder for preview and PDF.** `buildDocument` (section 4.1) turns a `DocNode` tree
into one self-contained HTML document: every text escaped, logical CSS only, `@page` size and
margins, `dir` from the language, images as `data:` addresses, a Content-Security-Policy in a
`<meta>` element that allows only inline styles and `data:` images. The preview in the browser
shows exactly this HTML in an `<iframe sandbox="" srcdoc>` (no script, no same origin). Decision
021: "the same components as the on-screen preview". Rejected: a React preview beside an HTML
PDF (two layouts that drift apart).

**2.10 The renderer is Gotenberg behind one HTTP adapter; the stand-in speaks the same API.**
`packages/server/src/adapters/pdf.ts` has one real path: a `POST` to Gotenberg's
`/forms/chromium/convert/html` with `index.html` and the optional `header.html` and
`footer.html`. Locally and in the browser suites the renderer is `tools/print/renderer.mjs`, a
small HTTP server that answers the same route by printing the HTML with the pre-installed
Chromium through Playwright (`tools/e2e/browser.mjs` chooses the browser, as for the browser
suites), with scripts off and every request aborted. `pnpm verify` starts no browser, so the
fast tests use the adapter's `fake` mode (a minimal valid PDF holding the document's text, and
the HTML kept in `FAKE_PDF_DIR`, like the fake inbox). Rejected: a Playwright code path inside
the server (a second renderer to keep right, and a development dependency in the worker); a
hosted renderer (decision 021: documents leave the region).

**2.11 Lock-down in three layers, and the test decides.** (1) The document carries its own
Content-Security-Policy and never names an outside address: images are `data:`, fonts come with
the renderer, templates cannot name a web address. (2) The renderer runs with scripts off and an
allow-list that admits only its own temporary files (Gotenberg flags in
`tools/print/Dockerfile`; the stand-in aborts every request). (3) The renderer container has no
outbound network and no credential (owner task, section 8). The browser suite renders a hostile
document through the stand-in and passes only if a canary server receives nothing; the live
check runs the same document against the real renderer. The flag names are written from memory;
the step checks Gotenberg's documentation (section 8).

**2.12 Values are formatted once, in `@erp/print/format`.** Numbers, money (minor units and
the currency's digits), dates, date-times (in the reader's time zone), choices, references (the
label), people (the name), booleans and lists, with `Intl` in the document's language. A test
compares its output with `packages/blocks/src/fields/format.ts` for the same inputs, so the
screen and the paper agree. Rejected: importing the blocks' formatter (dependency rule).

### Printing

**2.13 The preview is built in the request; the PDF is built in a job.** `print.preview` builds
the HTML inside the request with the request's own store, so it honours the draft preview
header (an author sees the draft template). The PDF needs the renderer, which only the worker
reaches over the private network (decision 021), so `print.render` writes an output row and
queues job `print.render` on queue `pdf` (part 2: two at once per worker, one per tenant, three
attempts). The job builds the same HTML as the person who asked, closes its transactions, calls
the renderer and stores the file. A typical document is ready in one to three seconds after the
job starts. Rejected: rendering inside the request (the API function cannot reach the private
renderer; a slow render would hold a request).

**2.14 The job acts as the person who asked, through T07A's `recipientAccess`.** It is the one
function that builds a person's store outside a request (the same `loadAccess` path), reviewed
for isolation in T07A, and it returns null for someone who is no longer a member. T10A adds the
member `access` (the `Access` it already computes) to its result, because printing needs the
resolved configuration as well as the store. Rejected: a second "act as user" helper.

**2.15 Hidden means blank; strict mode for legal documents.** A field the person may not see
prints empty, and a formula that reads it prints empty (decision 021, step 2). With `strict`
(used by part 15 when it posts a legal document) the render is refused with
`PrintStrictError` and the list of hidden field ids instead, so an issued invoice never has a
gap. The template's `legal: true` setting makes `print.preview` list the fields that would make
a strict render fail for the author.

**2.16 Formulas in print use T07B's language with purpose `value`.** A text block may hold
segments `{= <formula> }` (for example `Valid until {= TEXT(valid_until) }`), and `print.value`
shows one formula. They are planned with `planFormula(schema, typeId, src, 'value', { hidden })`
and evaluated with `evalOnRecords(store, …)` of the person's store; a formula that names a hidden
field does not plan and prints empty. Rejected: a placeholder syntax of our own (a second
language beside T07B's).

**2.17 Images come only from the tenant's own clean files.** `print.image` shows the tenant's
logo or an image held in an attachment field of the printed record. The server reads the bytes
after the same checks a download makes (the record read through the store, the file id in the
field value the person sees, scan status `clean`), accepts PNG, JPEG, WebP and GIF by their first
bytes (`detectType` of T03), at most 5 MB each and 10 MB per document, and inlines them. SVG is
refused (it can carry scripts and outside references). Decision 021: "templates cannot refer to
images or fonts by web address".

**2.18 Header and footer are the renderer's header and footer templates.** Chromium prints a
separate small HTML on every page and fills the classes `pageNumber` and `totalPages`; Gotenberg
takes them as `header.html` and `footer.html`, Playwright's `page.pdf` as `headerTemplate` and
`footerTemplate`. `print.pageNumber` writes "Page {page} of {pages}" with those classes. Images
in a header are `data:` addresses too. Rejected: running headers in CSS paged media (Chromium
does not support the margin boxes).

**2.19 Outputs are kept for the person who asked, seven days, under the copy rule.** A made
file is a copy of record data. Decision 021 decided who may download it (only the person who
asked; seven days unless attached to a record). The `CLAUDE.md` copy rule asks that a copy is
returned only after the store re-checked it. A PDF cannot be recomputed from rows, so this part
appends to permissions.md §5.2 (section 6) the rule it can keep: a download is given only to
the person who asked, only while their `permissionsVersion` (the hash of their role ids and the
configuration version, `packages/server/src/context.ts`) equals the one recorded when the file
was made, and, for a file about one record, only while `store.get` of that person still returns
the record. Otherwise the answer is `print_stale` and the person makes the file again. Any
publish of the configuration therefore makes older files stale; they were made to be downloaded
at once. Rejected: no rule (a person who lost the right to a field could still fetch last
week's PDF with it).

**2.20 Outputs share one table and the file store of part 3.** `tenant.print_outputs` (section 3)
holds the request, its state and the file id; the bytes are an object of T03's object store
with a `tenant.file_objects` row of kind `print_output` (PDF) or `report_export` (spreadsheet,
report PDF), status `clean` (the file was made by the platform from scanned images and record
values; there is nothing to scan). Download goes through `signDownload` (one minute), never
through the app's address. Without an object store in production, or without a renderer,
`print.render` and `reports.export` refuse with `print_unavailable`; the preview keeps working.

**2.21 Attaching an output to a record makes it an ordinary attachment.** `print.outputAttach`
turns the output's file into kind `attachment` and adds its id to an attachment field through
`store.update` (T03's claim checks apply: the file was "uploaded" by the same person and is not
attached), after the person confirmed the notice that it then follows the record's rules
(decision 021). The output row keeps `attached_at`, and the cleanup leaves the file alone.

### Reports

**2.22 Two-level totals: `thenBy` on `store.totals`.** A pivot table and a chart with series
need totals grouped by two fields. `totals` gains the optional `thenBy: { field, period? }` with
the rules of `groupBy`; each group gains `key2`; the 1,000-group limit counts pairs; order is
`key`, then `key2`, nulls last. The policy and the guard of T02B apply exactly as for `groupBy`
(a hidden or unknown field is `unknown_field`; an unindexed group field on a large type is
refused by the guard). Rejected: one totals query per column (up to 51 queries per pivot); a new
store method (a second aggregate path for TS9 to cover).

**2.23 Report blocks build their own date range as literal values.** A variable that does not
fit a field counts as null (records.md §4.3), so `vars.from` (a date) compared with a date-time
field is always false. A block with a `range` therefore resolves the two variables itself and
adds `{ op: 'gte', left: { field }, right: { value: <from> } }` and
`{ op: 'lt', left: { field }, right: { value: <the day after to> } }`, with dates as
`YYYY-MM-DD` for a date field and as stored instants (midnight in the person's time zone, in UTC)
for a date-time field (`rangeFilter` in `@erp/print/report`). An unset variable adds no
condition. This exact shape is what TS9 recognises (section 10.2).

**2.24 Calculated columns are formulas over the measures of a row.** A report table may add up to
five columns such as `won / count`. Each measure has a key; the formula is checked with
`checkFormula` against a type environment whose variables are the measures (`number` or
`money`), and evaluated with `evaluatePlan` on each row, on screen and in print. No record is
read, so no permission question arises. Rejected: record formulas in report rows (that is a
computed field of T07D).

**2.25 Exports are always jobs, within the 20-second run of part 2.** `reports.export` writes an
output row and queues `reports.export.pdf` (queue `pdf`) or `reports.export.xlsx` (queue `bulk`).
Limits keep one run inside 20 seconds: totals at most 1,000 groups, pivots at most 50 columns, a
list at most 1,000 rows in a PDF and 10,000 in a spreadsheet; beyond that the file says "first n
rows". A run that passes 15 seconds stops with `report_too_large`. The person gets the inbox
notification `report.ready` (T07A) with a link to "My files". Rejected: cursor-based exports over
many runs (the spreadsheet would need its partial state stored between runs; the limits are
enough for a report, and the CSV export stays for raw data).

**2.26 The spreadsheet writer is our own, over `fflate`.** An `.xlsx` file is a zip of a few XML
files. `buildXlsx` writes inline strings (never formulas, so a cell cannot run), numbers, dates as
serial numbers with a date style, money as numbers with a currency format, a frozen header row
and column widths. `fflate` (MIT) makes the zip. Rejected: a spreadsheet library (large, and the
widely used ones are under a licence outside `CLAUDE.md`'s list or not on the registry).

**2.27 Exports are audited, the CSV export too.** A report export writes audit action
`report.export_requested` when asked and `report.exported` when made. The roadmap asks that a
spreadsheet export is recorded; the MVP's `records.exportCsv` writes nothing today, so T10B adds
audit action `records.exported` (`{ typeId, rows, truncated }`) to it.

### Calendar and CRM

**2.28 The calendar is a generic block over up to three record types.** `calendar` shows records
by a date or date-time field in a month, week or agenda view, reads through `useRecords` with a
range filter, and moves an entry with `updateRecord` (drag, or a keyboard menu "Move to…"). A
click and an empty day fire events (`open`, `create`) that the page binds to actions. Rejected:
a CRM calendar (`CLAUDE.md`: no CRM code outside `templates/crm`).

**2.29 Forms take default values from the page.** A drawer opened from a deal ("Log a call") or
from a calendar day must start with the deal or the date filled in. Block `form` gains
`defaults: { <field id>: Operand }`, applied on `create` to empty fields. T07D's `defaultValue`
is a field's own formula; this is the page's context. Both apply; the page's wins.

**2.30 Logged calls, meetings and e-mails are records of a CRM type `interaction`.** Their
subject and notes are user text about other records; as records they get permissions, history,
search and lists for free. They appear in the timeline of a company, contact or deal through a
generic `related` source of block `timeline` (T07C's block, version 2): records of another type
that point at this record, by their date field. Rejected: `logActivity` entries (they hold
identifiers only, and a server hook that writes them on a CRM type would be CRM code outside the
template).

**2.31 Quotes use computed fields.** A line's amount is `ROUND(quantity * unit_price * (1 -
IFBLANK(discount_pct, 0) / 100))` (computed at save); the quote's total is
`SUM(quote_line.amount)` (stored, kept by T07D's job); the number is `Q-{YYYY}-{seq:4}` (T07D's
pattern on T03's `autoNumber`). That is why T10D needs T07D. Rejected: totals drawn only in the
PDF (lists and the deal page could not show a quote's value).

**2.32 CRM content arrives by template upgrade.** `pnpm seed:templates` publishes a new version
of `crm`; existing tenants get it when staff apply the upgrade, with the change list
(`docs/plan/BUILD_ORDER.md`). New tenants get it at once.

## 3. Data

All in schema `tenant`, primary key starting with `tenant_id`, `select
tenant_fn.protect('<table>')`, a Drizzle description under `packages/db/src/schema/`, a row
factory in `packages/db/test/tenant-rows.ts`, a line in `packages/db/test/client-role.extras.json`
(`docs/HOWTO.md`, "Add a migration"). Ids from `newId()`; times `timestamptz` in UTC.

**`packages/db/migrations/tenant/1000_print_outputs.sql`** (T10A): `tenant.print_outputs`.

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `id` | `uuid not null` | |
| `user_id` | `uuid not null` | who asked; the only person who may download |
| `source` | `text not null` | check in `('print','report')` |
| `format` | `text not null` | check in `('pdf','xlsx')` |
| `page_id` | `uuid not null` | the template or report page |
| `type_id` | `uuid` | the printed record's type (print only) |
| `record_id` | `uuid` | the printed record (print only) |
| `lang` | `text not null` | at most 35 characters |
| `time_zone` | `text not null default 'UTC'` | an IANA name, at most 64 characters |
| `vars` | `jsonb not null default '{}'` | the report's parameter values; check `octet_length(vars::text) <= 2000` |
| `perm_version` | `integer not null` | `permissionsVersion` of the person when asked (2.19) |
| `state` | `text not null default 'queued'` | check in `('queued','running','done','failed','expired')` |
| `error` | `text` | a code, at most 60 characters |
| `file_id` | `uuid` | chosen when the job claims the row; the `file_objects` id |
| `size` | `bigint` | bytes |
| `notices` | `jsonb not null default '[]'` | catalog keys and counts only ("first 1,000 rows", "2 blocks not printable") |
| `created_at` | `timestamptz not null default now()` | |
| `started_at`, `finished_at` | `timestamptz` | |
| `expires_at` | `timestamptz not null` | `created_at + 7 days` |
| `attached_at` | `timestamptz` | set by `print.outputAttach` |

Primary key `(tenant_id, id)`. Indexes `print_outputs_user_idx on (tenant_id, user_id, created_at
desc, id)` and `print_outputs_expiry_idx on (tenant_id, expires_at) where state = 'done' and
attached_at is null`. `revoke delete on tenant.print_outputs from erp_client, erp_admin;` (rows
are kept; the cleanup changes the state). No record data in the row: the title and file name
are built at download from the page title and the record's label read through the store.

**File kinds** (no migration: `tenant.file_objects.kind` has no check, part 3 section 3.1):
`print_output` (T10A) and `report_export` (T10B).

**Existing tenants.** Nothing is converted. Every feature key starts off. The MVP's PDF of one
record keeps working. A tenant on the CRM template keeps its version until staff apply the
upgrade; T10D adds only new objects and changes to pages, navigation and roles, which the
upgrade merges per block node (part 4).

## 4. Server, API and client

Every procedure is added to `packages/api-contract/src/contract/<group>.ts` (new files
`print.ts`, `reports.ts`, one line each in `contract/index.ts`), has its handler in
`packages/server/src/procedures/<group>.ts` (one line each in `procedures/index.ts`) and its
inputs in `packages/server/test/isolation-inputs/<group>.ts`. Scope `tenant`. Each sets `effect`
(read or change) if `ProcedureMeta` has that member when the step starts (T01A); otherwise the
hardening step sets it.

Feature keys, added to `FEATURES` in `packages/config/src/features.ts`, all off:

| Key | Track | Covers |
| --- | --- | --- |
| `print.templates` | T10A | the `print.*` blocks, `print.button`, `print.templates`, `print.preview`, `print.render`, the job `print.render` |
| `print.emails` | T10A | `email.document`, `print.emailPreview` |
| `reports.pages` | T10B | the `report.*` blocks other than `report.export` |
| `reports.export` | T10B | `report.export`, `reports.export`, the export jobs |
| `calendar.view` | T10C | the block `calendar` |

The output procedures `print.outputGet`, `print.outputList`, `print.outputDownload` name `core`:
they give a person only their own files, which another key gated when they were asked for.

### 4.1 T10P: `@erp/print` and the renderer

Package `packages/print`, name `@erp/print`, added to `tools/checks/layout.mjs`,
`.dependency-cruiser.cjs` and the table of `docs/ARCHITECTURE.md` §2. Dependencies: `zod` (as
the other packages), `fflate` (MIT, pinned in the catalog and `tools/checks/pins.mjs`), and for
QR codes either the MIT library `qrcode-generator` if its licence and version check out at the
step, or an own encoder (byte mode, error correction M, versions 1 to 10). Code 128 is own code.

| Entry | Exports |
| --- | --- |
| `@erp/print` | types `DocNode`, `ImageData`, `SvgNode`, `PaperSpec`, `BuiltDocument`, `ChartSpec`, `XlsxSheet`, `XlsxCell`; `PAPER_SIZES`; `PRINT_LIMITS` |
| `@erp/print/html` | `buildDocument(input: BuildInput): BuiltDocument`; `escapeHtml(text)` |
| `@erp/print/email` | `buildEmail(input: { body: DocNode; lang: string; preheader?: string }): { html: string; text: string }` |
| `@erp/print/svg` | `chartSvg(spec: ChartSpec): SvgNode`; `barcodeSvg(input: { format: 'code128' \| 'qr'; value: string; heightMm?: number }): SvgNode \| null`; `svgToString(node): string` |
| `@erp/print/format` | `formatValue(field: { type: string; options?: { id: string; label: Record<string, string> }[] }, value: unknown, opts: FormatOptions): string`; `formatMoney`, `formatNumber`, `formatDate`, `formatDateTime` |
| `@erp/print/xlsx` | `buildXlsx(sheets: XlsxSheet[]): Uint8Array` |
| `@erp/print/walk` | `definePrint`, `PrintRegistry`, `PrintDef`, `PrintNeed`, `PrintCtx`, `collectNeeds`, `buildTree` |

`DocNode` (the six `PrintNode` kinds keep their exact members; new members are optional):

```ts
type Align = 'start' | 'center' | 'end';
type DocNode =
  | { kind: 'text'; text: string; style?: 'title' | 'heading' | 'body' | 'muted' | 'small'; align?: Align; bold?: boolean }
  | { kind: 'field'; label: string; value: string }
  | { kind: 'table'; columns: string[]; rows: string[][]; align?: Align[]; widths?: number[]; foot?: string[][]; header?: boolean }
  | { kind: 'stack'; children: DocNode[] }
  | { kind: 'row'; children: DocNode[]; gapMm?: number }
  | { kind: 'divider' }
  | { kind: 'columns'; widths: number[]; children: DocNode[] }      // one child per column, 2 or 3
  | { kind: 'keyValues'; rows: { label: string; value: string; strong?: boolean }[]; align?: Align }
  | { kind: 'image'; data: ImageData | null; alt: string; widthMm?: number; heightMm?: number; align?: Align }
  | { kind: 'svg'; node: SvgNode; widthMm: number; heightMm: number; alt: string }
  | { kind: 'spacer'; mm: number }
  | { kind: 'pageBreak' }
  | { kind: 'pageNumber'; text: string };                              // "{page}" and "{pages}" are filled by the renderer
type ImageData = { mime: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; base64: string };
type SvgNode = { tag: 'svg' | 'g' | 'rect' | 'line' | 'polyline' | 'path' | 'circle' | 'text' | 'title'; attrs: Record<string, string | number>; children?: SvgNode[]; text?: string };
```

`SvgNode.attrs` names are checked against a fixed allow-list (no `href`, no `on*`, no `style`
with `url(`). `PAPER_SIZES`: `A4` 210 × 297 mm, `A5` 148 × 210, `Letter` 215.9 × 279.4,
`Legal` 215.9 × 355.6. `PRINT_LIMITS`: 20,000 nodes and depth 30 per document, 10 MB of images,
2 MB of text per table cell set, 1,000 table rows per print block.

`buildDocument(input)`: input `{ body: DocNode; header?: DocNode; footer?: DocNode; paper: { size: keyof typeof PAPER_SIZES; orientation: 'portrait' | 'landscape'; marginsMm: { top; end; bottom; start } }; lang: string; title: string; accent?: string /* #rrggbb */ }`.
Output `BuiltDocument = { html: string; headerHtml: string | null; footerHtml: string | null; paper: { widthMm; heightMm; marginsMm: { top; end; bottom; start }; landscape: boolean }; dir: 'ltr' | 'rtl' }`.
`dir` is `rtl` for `ar`, `he`, `fa`, `ur` (with any region). The HTML starts with `<!doctype
html>`, sets `lang` and `dir`, holds `<meta http-equiv="Content-Security-Policy"
content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">`, one
`<style>` built from constants (fonts: `"Noto Sans", "Noto Sans Arabic", "DejaVu Sans",
sans-serif`), and the body. Every text goes through `escapeHtml`; a colour that is not
`#rrggbb` is dropped. The same function serves the screen preview: a `@media screen` rule draws
the page width and dashed page breaks.

`ChartSpec = { kind: 'bar' | 'stackedBar' | 'line' | 'pie'; categories: string[]; series: { name: string; values: (number | null)[] }[]; widthPx: number; heightPx: number; dir: 'ltr' | 'rtl'; valueLabel: (n: number) => string }`
(at most 50 categories and 8 series; a pie takes the first series). Colours come from CSS
variables with fixed fallbacks, the same five as block `chart`. Each chart carries a `<title>`.

`XlsxSheet = { name: string; columns: { title: string; width?: number }[]; rows: XlsxCell[][] }`,
`XlsxCell = string | number | boolean | null | { date: string } | { money: number; currency: string; digits: number }`.
Sheet names are cut to 31 characters with `[]:*?/\` replaced; at most 20 sheets and 100,000
rows per sheet.

The walk (`@erp/print/walk`). A *print definition* is the pure half of a block:

```ts
interface PrintDef<S> {
  type: string; version: number; feature: string;
  settings: z.ZodType<S>; migrate(settings: unknown, fromVersion: number): S;
  slots?: 'children' | readonly string[];
  needs?(settings: S, scope: Scope): PrintNeed[];
  print(settings: S, ctx: PrintCtx, children: Readonly<Record<string, DocNode[]>>): DocNode | null;
}
type PrintNeed =
  | { source: 'records'; kind: 'record'; typeId: string; id: string }
  | ({ source: 'records'; kind: 'list'; max: number } & RecordsQuery)
  | ({ source: 'records'; kind: 'totals' } & TotalsQuery)
  | { source: 'formula'; typeId: string; id: string; formula: string }
  | { source: 'image'; ref: { kind: 'logo' } | { kind: 'field'; typeId: string; id: string; fieldId: string; index: number } };
interface PrintCtx {
  lang: string; timeZone: string; dir: 'ltr' | 'rtl'; scope: Scope;
  recordTypes: readonly ResolvedRecordType[];
  record(typeId: string, id: string): RecordRow | null;
  list(need): RecordRow[] | null; totals(need): TotalsResult | null;
  label(typeId: string, id: string): string | undefined; person(userId: string): string | undefined;
  formula(typeId: string, id: string, formula: string): { text: string; value: unknown } | null;
  image(ref): ImageData | null;
  t(key: string, vars?: Record<string, string | number>): string;
  format(field, value): string;
}
```

`collectNeeds(root, walk)` and `buildTree(root, walk, ctx)` follow the MVP's
`packages/runtime/src/print/tree.ts` (skip a node whose `visibleWhen` is false, whose type has no
definition or whose feature is off; migrate settings; walk children and slots) and add: a block
that throws or returns null is left out and counted in `notices`; children are printed first
and handed to the parent's `print` by slot. `RecordsQuery` and `TotalsQuery` are the shapes of
`packages/blocks/src/contract.ts`, redeclared here (blocks imports print, not the reverse).

The renderer adapter, `packages/server/src/adapters/pdf.ts`, exported from
`packages/server/src/adapters/index.ts`:

```ts
interface RenderPdfInput {
  document: BuiltDocument;
  pdfa?: 'PDF/A-3b';
  embeds?: { name: string; contentType: string; bytes: Uint8Array }[];
  signal?: AbortSignal; timeoutMs?: number;            // default 15,000
}
interface RenderPdfResult { pdf: Uint8Array; pdfa: boolean; ms: number }
type PdfRendererMode = 'gotenberg' | 'fake' | null;
pdfRendererMode(): PdfRendererMode;                     // null: production without PDF_RENDERER_URL
renderPdf(input: RenderPdfInput): Promise<RenderPdfResult>;
class PdfRendererError extends Error { code: 'renderer_missing' | 'renderer_timeout' | 'renderer_refused' | 'renderer_failed' }
readFakePdfs(): { html: string; headerHtml: string | null; footerHtml: string | null; at: string }[];
```

`PDF_RENDERER_URL`: an `http(s)` address means Gotenberg; `fake` means the fake; unset means
`fake` outside production and `null` in production (`NODE_ENV=production`). `PDF_RENDERER_AUTH`
(`user:password`) adds basic authentication. Gotenberg form fields (from memory, checked at the
step): files `index.html`, `header.html`, `footer.html`; `paperWidth`, `paperHeight`,
`marginTop`, `marginBottom`, `marginLeft`, `marginRight` in millimetres with unit (`"210mm"`),
start and end mapped to the physical sides by `document.dir`; `landscape`; `printBackground`
`true`; `preferCssPageSize` `false`; `pdfa` and `embeds` only when asked. A 2xx answer with
`application/pdf` is the PDF; 4xx is `renderer_refused`; 5xx, a network error or the timeout is
`renderer_failed` or `renderer_timeout` (the job retries those). `pdfa` in the result is true only
when the renderer confirmed it (the stand-in answers header `X-Standin-Pdfa: no`).
Part 8 adds the check `egress-only` (`docs/design/part-08.md` 4.1), which refuses outgoing calls
in server code outside its allow-list. `pdf.ts` calls the platform's own renderer at the fixed
address of `PDF_RENDERER_URL`, never an address from tenant configuration, so it belongs on
`tools/checks/egress-allow.json` with that reason: whichever of T10P and T08 merges later adds
the line (`autobuild/CHAIN.md`, rule 10).

The stand-in, `tools/print/renderer.mjs` (`pnpm print:renderer`): an HTTP server on
`PORTS.pdfRenderer` (3120, new entry in `tools/dev/lib.mjs`), routes `GET /health` and `POST
/forms/chromium/convert/html` (multipart read with the built-in `Request.formData()`), one
Chromium launched with `browserUse()` of `tools/e2e/browser.mjs`, a new context per request with
`javaScriptEnabled: false`, `context.route('**/*')` aborting and recording every request,
`page.setContent`, `page.pdf` with the header and footer templates. `GET /__blocked` returns the
recorded addresses (tests only). `tools/dev/stack.mjs` starts it and sets `PDF_RENDERER_URL` for
the API and the worker in targets `dev` and `e2e`. `tools/print/Dockerfile` is the production
image: `FROM gotenberg/gotenberg:<pinned 8.x or 9.x>`, the Noto Sans and Noto Sans Arabic fonts,
and the command flags `--chromium-disable-javascript=true`,
`--chromium-allow-list=^file:///tmp/.*`, `--api-timeout=30s`, basic authentication on (flag
names checked at the step).

### 4.2 T10A: print templates, the render job, outputs, e-mail templates

**Print definitions** in `packages/print/src/blocks/` (entry `@erp/print/blocks`, exporting
`printBlockDefs` and `registerPrintBlocks(registry)`), all `feature: 'print.templates'` except
`email.document` (`print.emails`). Settings (Zod; `LocalizedText` is a language map; `uuid` a
lower-case UUID):

| Type | Slots | Settings | Prints |
| --- | --- | --- | --- |
| `print.document` | `header`, `body`, `footer` | `{ typeId: uuid; paper: 'A4' \| 'A5' \| 'Letter' \| 'Legal' (default 'A4'); orientation: 'portrait' \| 'landscape'; marginsMm: { top, end, bottom, start } (0 to 50, default 20, 15, 20, 15); legal?: boolean; fileName?: LocalizedText; accent?: '#rrggbb' }` | the root; the record is `page.id` |
| `print.text` | none | `{ text: LocalizedText (at most 4,000 characters); style?: 'title' \| 'heading' \| 'body' \| 'muted' \| 'small'; align?; bold? }`; segments `{= formula }` (at most 20) | `text` |
| `print.field` | none | `{ fieldId: string; via?: string[] (reference field ids, at most 2); label?: LocalizedText; showLabel?: boolean (default true) }` | `field` |
| `print.value` | none | `{ formula: string (at most 4,000); label?: LocalizedText }` | `field` |
| `print.fields` | none | `{ fields: { fieldId, via? }[] (1 to 30); columns: 1 \| 2 \| 3 }` | `columns` of `field` |
| `print.lines` | none | `{ typeId: uuid (the line type); refFieldId: string (its reference to the printed type); columns: { key: string; label: LocalizedText; fieldId?: string; formula?: string; align?; width?: number }[] (1 to 12); sort?: RecordSort[]; totals?: { columnKey: string; label: LocalizedText }[]; maxRows: 1 to 1,000 (default 500) }` | `table` with `foot` |
| `print.totals` | none | `{ rows: { label: LocalizedText; fieldId?: string; formula?: string; strong?: boolean }[] (1 to 12); align?: 'start' \| 'end' (default 'end') }` | `keyValues` |
| `print.image` | none | `{ source: { kind: 'logo' } \| { kind: 'field'; fieldId: string; index: 0 to 9 }; widthMm?: 5 to 200; heightMm?; align? }` | `image` |
| `print.barcode` | none | `{ format: 'code128' \| 'qr'; source: { fieldId } \| { formula } \| { text: string }; heightMm?: 5 to 60; showText?: boolean }` | `svg` |
| `print.columns` | `c1`, `c2`, `c3` | `{ widths: number[] (2 or 3, each 1 to 10) }` | `columns` |
| `print.divider`, `print.spacer` (`{ mm: 1 to 100 }`), `print.pageBreak` | none | as named | as named |
| `print.pageNumber` | none | `{ text?: LocalizedText }` (default catalog `print:pageNumber`, "Page {page} of {pages}") | `pageNumber`; only in `header` or `footer` |
| `email.document` | `body` | `{ typeId?: uuid; subject: LocalizedText (segments `{= }` allowed); preheader?: LocalizedText }` | the root of an e-mail |

`print.lines` reads `{ kind: 'list', typeId, filter: { op: 'eq', left: { field: refFieldId },
right: { var: 'page.id' } }, sort, max: maxRows }` (pages of 200 until `max`). A column with
`fieldId` prints the formatted value; one with `formula` (purpose `value` on the line type)
prints the formula; a totals entry sums a number or money column over the rows loaded (money
per currency). Every label falls back to the field's name in the document's language.

**Screen definitions** in `packages/blocks/src/blocks/print/` (one `definition.ts` per type that
spreads the print definition and adds `component`; registered in `standard.ts`; described in
`docs/BLOCKS.md`). `print.document` renders the preview (below); the other print blocks render a
small labelled placeholder ("Field: Amount") so the page editor's canvas shows the structure.
Screen-only: `print.button` (`feature: 'print.templates'`), settings `{ typeId: uuid; recordId:
RecordOperand; templatePageId?: uuid; label?: LocalizedText }`: without `templatePageId` it
offers the templates of `useTemplates(typeId)`; a click renders, shows a progress dialog
(`role="status"`) and downloads.

**Server**, folder `packages/server/src/print/` (index file `index.ts` exports what section 10
lists):

- `access.ts`: `printAccess(db, tenantId, userId): Promise<{ access: Access; store: RecordStore; locale: string } | null>` over `recipientAccess` (2.14).
- `template.ts`: `findTemplate(config, pageId, root: 'print.document' | 'email.document'): { page; settings } | null`; `listTemplates(config, typeId): { pageId, title }[]`; `hasReportBlocks(page): boolean`.
- `load.ts`: `loadPrintCtx({ store, schema, policy, needs, scope, lang, timeZone, tenantId, strict }): Promise<{ ctx: PrintCtx; hiddenFieldIds: string[]; usedFieldIds: string[] }>`. Records by `store.get`/`getMany`, lists by `store.list` pages, totals by `store.totals`, labels by `store.labels`, people by `listPeople` (T07A), formulas by `planFormula` and `evalOnRecords` (T07B) with `hidden` from the policy, images by `images.ts`.
- `images.ts`: `loadImage(db, store, tenantId, ref): Promise<ImageData | null>` (2.17): the logo through the helper the sign-in page uses (T04's published theme when merged, else `platform.tenants.branding`) and `readFile`; a field image through `store.get`, the id in the visible field value, `file_objects.status = 'clean'`, `objectStore().read`, `detectType`.
- `build.ts`: `buildPrint(input: { access; store; tenantId; pageId; recordId?; vars?; lang; timeZone; strict?; root: 'print.document' | 'email.document' | 'report' }): Promise<{ document: BuiltDocument; title: string; notices: Notice[]; usedFieldIds: string[]; hiddenFieldIds: string[] }>`; `strict` throws `PrintStrictError`.
- `render.ts`: `renderDocumentPdf(db, input)` (section 10.1) = `printAccess`, `buildPrint`, then `renderPdf` outside any transaction.
- `email.ts`: `renderEmailTemplate(db, input)` (section 10.1) with `buildEmail`.
- `outputs.ts`: `createOutput(tx, …)`, `claimOutput`, `finishOutput`, `failOutput`, `outputForDownload(ctx, outputId)` (owner, state `done`, not expired, `perm_version` equal, the record re-read; 2.19), `storeOutputFile(tenantId, fileId, bytes, contentType, name)`.

Jobs (one file each under `packages/server/src/jobs/`, listed in `registerServerJobs()`):

| Job | Queue | Feature | Started by | Does |
| --- | --- | --- | --- | --- |
| `print.render` | `pdf` | `print.templates` | `print.render` (`enqueueJob` in its change) | payload `{ outputId }`. A row not `queued`/`running` ends quietly. Claims (`running`, `file_id` = `newId()` if absent, in `ctx.commit`); `renderDocumentPdf` as `user_id`; writes the object under `file_id` (an overwrite is harmless); one `commitChange`: `file_objects` row (kind `print_output`, status `clean`, `uploaded_by` = the user; `on conflict do nothing`), the output `done` with `size`, audit `print.rendered` `{ outputId, bytes }`, event `print.rendered` `{ outputId }`. `PdfRendererError` `renderer_failed`/`renderer_timeout` throws (retried; on the last attempt `failed`); a missing template, record or member fails at once with `print_template_missing`, `print_record_missing`, `print_member_missing` |
| `print.outputs.cleanup` | `bulk` | `core` | `defineSchedule({ name: 'print.outputs.cleanup', everySeconds: 86400 })` | outputs `done` past `expires_at` and not attached: `objectStore().remove`, `file_objects.deleted_at`, state `expired`; `queued`/`running` rows older than one hour: `failed` `print_timeout`. 1,000 rows per run, then `again` |

Procedures:

| Procedure | Feature, effect | Input | Output |
| --- | --- | --- | --- |
| `print.templates` | `print.templates`, read | `{ typeId }` | `{ templates: { pageId, title }[] }` |
| `print.preview` | `print.templates`, read | `{ pageId, recordId, lang?, timeZone? }` | `{ html, headerHtml, footerHtml, paper, dir, title, notices: { key, count }[], strictProblems: string[] }` (`strictProblems`: field ids, only for a `legal` template) |
| `print.render` | `print.templates`, change | `{ pageId, recordId, lang?, timeZone?, commandId? }` | `{ outputId }` |
| `print.emailPreview` | `print.emails`, read | `{ pageId, recordId? }` | `{ subject, html, text }` |
| `print.outputGet` | `core`, read | `{ outputId }` | `PrintOutput` |
| `print.outputList` | `core`, read | `{ cursor?, limit? (1 to 50, default 20) }` | `{ items: PrintOutput[], nextCursor }` |
| `print.outputDownload` | `core`, read | `{ outputId }` | `{ url, expiresAt }` |
| `print.outputAttach` | `files.attachments`, change | `{ outputId, typeId, recordId, fieldId, expectedVersion }` | `{ row }` |

`PrintOutput = { id, source, format, state, title, createdAt, finishedAt, expiresAt, size, error, notices, attached }`;
`title` is the page title in the person's language. A page that is not a template, or that the
caller's configuration does not hold, is `NOT_FOUND` (2.6). Other refusals (`VALIDATION`
issues): `{ path: 'pageId', code: 'print_unavailable' }` (no renderer or no object store
in production); `{ path: 'outputId', code: 'print_stale' }`; `{ path: 'outputId', code:
'print_not_ready' }`; `lang` not a catalog language falls back to `en`; `timeZone` not a valid
IANA name is `{ path: 'timeZone', code: 'invalid' }`. `print.render` first runs
`store.get(typeId, recordId)` as the caller (null: `NOT_FOUND`), then in one `commitChange`
creates the row (audit `print.requested` `{ outputId, pageId, typeId, recordId }`, object kind
`print_output`, event `print.requested` with the same identifiers) and queues the job. A
repeated `commandId` returns the first `outputId` (T03's `claimCommand`). At most 10 outputs of
one person may be `queued` or `running`; more is `{ path: 'pageId', code: 'too_many' }`.

**Client.** `packages/blocks/src/hooks.ts`: optional member

```ts
print?: {
  useTemplates(typeId: string): { status: LoadStatus; templates: { pageId: string; title: string }[] };
  usePreview(input: { pageId: string; recordId: string | null }): { status: LoadStatus; doc: PreviewDoc | null; error: BlockDataError | null };
  render(input: { pageId: string; recordId: string }): Promise<{ outputId: string }>;
  useOutput(outputId: string | null): { status: LoadStatus; output: PrintOutputInfo | null };   // polls each second while queued or running, at most 2 minutes
  download(outputId: string): Promise<void>;
  useEmailPreview?(input: { pageId: string; recordId: string | null }): { status: LoadStatus; email: { subject: string; html: string; text: string } | null };
}
```

and the wrapper `usePrint()` (null without the member). The frozen
`packages/blocks/test/contract/hooks.test.tsx` is not edited. The runtime
(`packages/runtime/src/data/`) provides it from `print.*`, sending `lang` from i18n and
`timeZone` from `Intl.DateTimeFormat().resolvedOptions().timeZone`, and the preview header when
the page is shown in the builder's preview. `print.document`'s component: without `page.id` a
record picker (`useRecords` of `typeId`, search by label), then the preview in `<iframe
sandbox="" srcdoc={html} title=…>`, the header and footer shown above and below it, the notices,
and "Download PDF". `email.document`'s component shows subject, HTML (same iframe) and text.

`apps/client/src/views/outputs.tsx`, route `/outputs` ("My files": `print.outputList`, state,
download, "Attach to record" with the notice of 2.21), and one link in the user menu of
`shell.tsx`.

**Builder** (after T04, in `packages/builder/src/print/`): "New print template" (asks the record
type; creates a page with `params: [{ name: 'id', type: 'id', required: true }]`, `feature:
'print.templates'`, root `print.document` with a title text, a `print.fields` of the first five
fields and a footer `print.pageNumber`) and "New e-mail template" among the ways to add a page;
a "Document preview" panel beside the page editor when the open page's root is `print.document`
or `email.document` (record picker, `print.preview` or `print.emailPreview` on the draft).

### 4.3 T10B: reports

**Store.** `packages/records/src/store/totals.ts`: `TotalsQuery.thenBy?: { field, period? }`,
`TotalsGroup.key2?` (present exactly when `thenBy` was given), rules of 2.22. Refusals: `{ path:
'thenBy', code }` with `unknown_field` or `not_groupable` as for `groupBy`, and `needs_groupBy`
when `groupBy` is absent. The guard of T02B applies to `thenBy` as to `groupBy`.
`packages/api-contract/src/schemas/records.ts`: `totalsQuerySchema` and `totalsResultSchema` gain
the optional members; `packages/blocks/src/contract.ts` `TotalsQuery.thenBy?` and
`packages/blocks/src/hooks.ts` `TotalsGroupState.key2?`; the runtime passes `thenBy` through.

**Print definitions** in `packages/print/src/report/` (entry `@erp/print/report`, exporting
`reportDefs`, `rangeFilter`, `comparisonRange`, `planCalculated`), `feature: 'reports.pages'`
unless named. Shared setting `range?: { fieldId: string; fromVar: string; toVar: string }`
(2.23). `measure` is `{ fn: 'count' | 'sum' | 'avg'; field?: string }` as block `figure`.

| Type | Settings | Screen | Print and spreadsheet |
| --- | --- | --- | --- |
| `report.params` | `{ items: ({ kind: 'period'; fromVar; toVar; label?; initial: 'thisMonth' \| 'lastMonth' \| 'thisQuarter' \| 'lastQuarter' \| 'thisYear' \| 'lastYear' \| 'last12Months' \| 'none' } \| { kind: 'record'; var; typeId; label? } \| { kind: 'choice'; var; typeId; fieldId; label? } \| { kind: 'user'; var; label? } \| { kind: 'text' \| 'number'; var; label? })[] (1 to 8) }` | a parameter bar that sets the page variables (`setVariable`); a period sets both dates; the initial period is set when both are null | `keyValues` of the values; sheet "Parameters" |
| `report.table` | `{ typeId; filter?; range?; groupBy: { field; period? }; thenBy?; measures: { key; fn; field?; label? }[] (1 to 10); calculated?: { key; label: LocalizedText; formula; format: 'number' \| 'money' \| 'percent' }[] (0 to 5); totalRow?: boolean; sort?: { by: string; dir: 'asc' \| 'desc' }; limit?: 1 to 1,000 (default 100); title?: LocalizedText }` | an HTML table with caption and header cells | `table` with foot; one sheet |
| `report.pivot` | `{ typeId; filter?; range?; rows: { field; period? }; columns: { field; period? }; measure; rowTotals?: boolean; columnTotals?: boolean; maxColumns?: 1 to 50 (default 20); title? }` | a cross table; columns past `maxColumns` add up in "Other" | `table`; one sheet |
| `report.chart` | `{ typeId; filter?; range?; groupBy; seriesBy?: { field; period? }; measure; kind: 'bar' \| 'stackedBar' \| 'line' \| 'pie'; title?; heightPx?: 160 to 600 }` | `chartSvg` drawn as React elements, with a visually hidden table of the numbers | `svg`; a sheet of the numbers |
| `report.compare` | `{ typeId; filter?; dateFieldId; fromVar; toVar; measure; compareWith: 'previousPeriod' \| 'previousYear'; label?; format?: 'standard' \| 'compact' }` | value, earlier value, change and change in per cent, with a text sign, not colour only | `keyValues`; a row in sheet "Figures" |
| `report.list` | `{ typeId; filter?; range?; sort?; columns: string[] (1 to 20); limit?: 1 to 1,000 (default 100); title? }` | a table through `useRecords` | `table` (at most 1,000 rows); a sheet of at most 10,000 rows |
| `report.export` (`reports.export`) | `{ formats: ('pdf' \| 'xlsx')[] (1 or 2); paper?: 'A4' \| 'Letter'; orientation?: 'portrait' \| 'landscape' }` | buttons; the output's state inline; the result in "My files" | nothing |

`rangeFilter(field, from, to, timeZone)` builds the conditions of 2.23 and `and`s them with the
block's `filter`; `comparisonRange('previousPeriod' | 'previousYear', from, to)` gives the
earlier range (the same number of days just before, or the same dates a year earlier, 29
February becoming 28). `report.compare` reads two totals with those ranges. Each block shows
`computedAt` from the totals result when present (S9 may add it; section 10.2).
`planCalculated(calculated, measures)` uses `@erp/formula/parse` and `/check` with variables
named by the measure keys (`number`, or `money` for a sum or average of a money field); the
screen component loads `/parse` lazily, as the formula editor does (T07B 2.12).

**Server**, folder `packages/server/src/reports/`:

- `export.ts`: `exportReport(db, { outputId }): Promise<{ bytes: Uint8Array; contentType; notices }>`: `printAccess` as the output's user, the page from `access.config` (`hasReportBlocks`), `scope.vars` from the stored `vars`, `collectNeeds` and `loadPrintCtx` over `reportDefs`; for `pdf` `buildTree` then `buildDocument` (paper of the `report.export` block) and `renderPdf`; for `xlsx` one sheet per block (`report.params` first) and `buildXlsx`. Blocks with no print definition are left out and counted in `notices`. A 15-second deadline gives `report_too_large`.
- Jobs: `reports.export.pdf` (queue `pdf`) and `reports.export.xlsx` (queue `bulk`), feature
  `reports.export`, payload `{ outputId }`, the claim, store and finish of `print.render`
  (kind `report_export`), audit `report.exported` `{ outputId, format, bytes }`, then
  `notify(tx, { kind: 'report.ready', userIds: [user], subject: { outputId }, dedupeKey:
  'output:<id>' })` in the same change. Kind `report.ready` in
  `packages/server/src/notifications/kinds.ts`: defaults inbox on, e-mail off, push off;
  `link: (n) => '/outputs'`; texts `notifications:report.ready.title` ("Your report is ready")
  and `.failed`.

| Procedure | Feature, effect | Input | Output |
| --- | --- | --- | --- |
| `reports.export` | `reports.export`, change | `{ pageId, vars: Record<string, string \| number \| boolean \| null>, format: 'pdf' \| 'xlsx', lang?, timeZone?, commandId? }` | `{ outputId }` |

`vars`: only names the page declares, each value of the declared type (else `{ path:
'vars.<name>', code: 'invalid' }`), at most 2,000 bytes. The row is created with audit
`report.export_requested` `{ outputId, pageId, format }`. `records.exportCsv` gains its audit
change (2.27).

**Client.** `BlockRuntime.reports?: { exportPage(input: { format }): Promise<{ outputId }> }`
(the runtime sends the open page's id and its variables) and wrapper `useReports()`; the output
state through `usePrint().useOutput`. Builder starter "New report page" (a page with `vars`
`from`, `to` of type `date`, a `report.params` with one period, a `report.table`, a
`report.export`).

### 4.4 T10C: calendar and form defaults

`packages/blocks/src/blocks/calendar/` (`definition.ts`, `settings.ts`, `model.ts`,
`Component.tsx`, `MoveDialog.tsx`), feature `calendar.view`, version 1:
`{ sources: { typeId: uuid; startFieldId: string; endFieldId?: string; titleFieldId?: string; colorFieldId?: string /* a choice field */; filter?: Expr }[] (1 to 3); view: 'month' | 'week' | 'agenda' (default 'month'); weekStart: 'locale' | 'monday' | 'sunday' (default 'locale'); allowMove: boolean (default true); label?: textMap }`.
Events `open` (`{ id, typeId }`) and `create` (`{ date: 'YYYY-MM-DD', start: <date-time> }`).
`data()` declares, per source, a `list` need over the current month of `scope.today`. The
component reads the visible range with `useRecords({ typeId, filter: and(filter, start >= a,
start < b), sort: [{ field: start, dir: 'asc' }], limit: 200 })`, up to five pages per source;
more shows "+n more". An entry without an end lasts one hour (date-time) or one day (date).
Date-times show in the browser's time zone; dates never shift. `model.ts` (pure): ranges per
view, the first day of the week (`Intl.Locale.prototype.getWeekInfo` where present, else Monday),
the placement of entries spanning days, the move of start and end by the same amount. Move:
pointer drag on a day or slot, or Enter on an entry then "Move to…" (a dialog with a date or
date-time input); `useAction().updateRecord(typeId, id, version, { start, end })`; a `CONFLICT`
shows the message and refetches; a refusal shows the store's message. Grid with `role="grid"`,
arrow keys between days, Home and End, Page Up and Down for months; logical directions only.
`print()` prints an agenda table of the loaded entries (the MVP path).

Block `form`: `defaults?: Record<fieldId, { value: string | number | boolean } | { var: string } | { field: string }>`
in `packages/blocks/src/blocks/form/settings.ts` (optional member, no version change), applied
when the form opens in mode `create` to fields that have no value; `{ var }` reads the page
scope (`page.<name>`, `vars.<name>`); a value that does not fit the field's type is ignored.

### 4.5 T10D: CRM depth (`templates/crm` only)

New files `templates/crm/objects/quote.json`, `interaction.json`; changes in `roles.json`,
`navigation.json`, `pages.json`; new ids in the `0190f200-0000-7000-8000-…` space, unused ones.

- Record type `quote` (label `number`): `number` text with `autoNumber: { pattern: 'Q-{YYYY}-{seq:4}' }`; `deal`, `company`, `contact` references (indexed); `status` choice (`draft`, `sent`, `accepted`, `declined`, `expired`; the "New quote" form sets `draft` through `defaults`); `issued_on` date (`defaultValue` `TODAY()`); `valid_until` date (`defaultValue` `ADDMONTHS(TODAY(), 1)`); `notes` long text; `total` money `computed: { formula: 'SUM(quote_line.amount)', stored: true }`.
- Record type `quote_line` (label `product`): `quote` reference (required, indexed, `onDelete: 'cascade'` if T03 offers it, else `block`); `position` number; `product` text (required); `description` long text; `quantity` number (required); `unit_price` money (required); `discount_pct` number; `amount` money computed at save (2.31).
- Record type `interaction` (label `subject`): `kind` choice (`call`, `meeting`, `email`); `subject` text (required); `happened_at` date-time (required); `ends_at` date-time; `direction` choice (`inbound`, `outbound`); `body` long text; `company`, `contact`, `deal` references (indexed).
- Roles: each existing role gets on the three types the rules it has on `deal`.
- Pages: Quotes (list), Quote (detail, lines list, a line form drawer, `print.button`, `timeline`), the quote print template (`print.document`: logo, the company's name and address fields through `via`, quote fields, `print.lines` over `quote_line`, `print.totals`, `print.pageNumber`), Calendar (`calendar` with tasks by `due` and meetings, `interaction` with `kind = meeting`, by `happened_at` and `ends_at`; `create` opens the interaction drawer with the date), the interaction drawer page (params `company`, `contact`, `deal`, `date`, `kind`; a form with `defaults`), and on the company, contact and deal pages a `timeline` with `related: [{ typeId: interaction, fieldId: <its reference>, dateFieldId: happened_at }]` and buttons "Log a call", "Log a meeting", "Log an e-mail" (the drawer with `kind` set). The deal page also lists its quotes and has "New quote".
- Navigation: "Quotes" and "Calendar" under "Sales".

Block `timeline` (T07C's) version 2: settings gain `related?: { typeId: uuid; fieldId: string; dateFieldId: string; titleFieldId?: string; limit?: 5 to 50 }[]` (at most 5), and the event `openRelated` (`{ id, typeId }`); `migrate` from 1 adds nothing. Each related source reads `useRecords({ typeId, filter: { op: 'eq', left: { field: fieldId }, right: { var: 'page.<the record operand>' } }, sort: [{ field: dateFieldId, dir: 'desc' }], limit })` and joins the time-ordered merge of T07C's rule (an entry is shown only down to the newest "oldest loaded" time of a feed that has more). A related entry shows the record's label, its type's name and its date.

### 4.6 Staff code

None. The staff app shows the new audit actions through its audit screen and the new jobs
through `jobs.*` of part 2.

## 5. Isolation, sign-in and permissions

Sign-in does not change. K1 cases go to `packages/server/test/isolation/` (inputs in
`isolation-inputs/`); every new table is covered by the table tests through its row factory;
every job has its case `tenant job <name>: …`. K2 cases go to
`packages/permissions/test/matrix/part-10a.test.ts` and `part-10b.test.ts`, in both storage
settings.

**T10P.** No tenant data. One security property: no request leaves the renderer. Attack cases
(browser suite `e2e/print/lockdown.spec.ts`, through the stand-in): a document with an `<img>`,
a CSS `url()` and `@import`, a `<link>`, an `<iframe>` to `file:///etc/passwd`, a `<script>`
calling `fetch`, an `<object>`, a meta refresh, addresses of `127.0.0.1`, `169.254.169.254`,
`localhost:3100` and a canary server: the canary receives nothing and the PDF arrives. Unit
tests: `buildDocument` escapes every text (a generated corpus of hostile strings, including
`</style>`, `<!--`, `]]>`, and right-to-left marks), drops attributes outside the SVG allow-list,
never writes an address other than `data:`. The reviewer examines the HTML builder's escaping,
the SVG allow-list, the CSP and the stand-in's request blocking.

**T10A.** New: a table of per-person rows; documents built as a person in a job; files kept for
seven days; images read from storage.

K1 attack cases:
1. Every `print.*` procedure with page, record and output ids of tenant B: `NOT_FOUND` or empty.
2. `print.outputGet`, `outputDownload`, `outputAttach` with another person's output of the same tenant: `NOT_FOUND`.
3. `print.preview` and `print.render` with a page the caller's roles do not reach, with a page that is not a template, with a page whose `feature` the tenant lacks: `NOT_FOUND`.
4. A record of another type than the template's `typeId`, and an unreadable record: `NOT_FOUND` (the record is read as `store.get(<template typeId>, recordId)`).
5. A template with `print.image` of a field: a file of tenant B's id, an id not in the visible field value, an `infected` file, an SVG: no image.
6. Record text holding HTML, a `{= }` segment holding a formula text: printed as text; `<script>` never reaches the HTML unescaped.
7. `print.outputDownload` after the person's roles changed, after a publish, after the record became unreadable: `print_stale`.
8. `tenant job print.render` and `tenant job print.outputs.cleanup`: a run for A reads and writes nothing of B; a payload with B's output id run in A's context finds nothing.
9. A removed member's queued output fails with `print_member_missing`; nothing is rendered.
10. `print.outputAttach` to a field the caller may not write, or a record they may not update: refused, the file stays an output.
11. Preview with the draft header by someone without the right to preview: the published template (T04's rule).

K2 cases (`part-10a.test.ts`, at least 60): read rule {allowed, condition true, condition false,
denied} by field mode {visible, hidden, read-only} by path {preview HTML, PDF text (fake
renderer), `print.value` over the field, a `print.lines` column, an image of an attachment
field, `strict` render}: a hidden field is blank everywhere and fails `strict`; a read-only field
prints; an unreadable record gives `NOT_FOUND`.

The reviewer examines: the job uses `recipientAccess` only and never `systemPolicy`; every read
of the build goes through the person's store; images pass the download checks; outputs are
filtered by `user_id` in every statement; the stale rule of 2.19; the iframe's empty `sandbox`;
the new permissions.md §5.2 sentences.

**T10B.** New: a second grouping in the store's totals; documents built as a person from a
report page; spreadsheet files.

K1 attack cases: 1. `reports.export` with a page of tenant B, a page without report blocks, a
page the caller's roles do not reach: `NOT_FOUND`. 2. `vars` with names the page does not
declare, with values of the wrong type, with record ids of tenant B (they filter to nothing).
3. `tenant job reports.export.pdf` and `tenant job reports.export.xlsx`. 4. The notification
`report.ready` goes only to the person who asked. 5. `records.totals` with `thenBy` on a hidden
field, on a field of another type, without `groupBy`: refused as the design says.

K2 cases (`part-10b.test.ts`, at least 80): read rule {allowed, condition true, condition false,
denied} by the field in {measure, `groupBy`, `thenBy`, a list column} {visible, hidden} by
{`report.table`, `report.pivot`, `report.chart`, `report.compare`, `report.list`} by {screen
through `records.totals`/`records.list`, spreadsheet export}: totals count only readable rows; a
hidden field gives `unknown_field` on screen and an empty column with a notice in the file.

The reviewer examines: `thenBy` goes through the same policy and `fieldSql` path as `groupBy`;
the export job builds through the person's store; `vars` cannot inject a condition (they are
values compared by the block's own filter); audit rows hold identifiers and counts only.

**T10C.** No change to isolation or permissions: the calendar reads through `useRecords` and
moves through `updateRecord`, which the server checks. Opus reviews.

**T10D.** Template content only. The role rules of the three new types copy those of `deal`; a
server test proves for each CRM role that the rules give the same answers on `interaction` and
`quote` as on `deal` (`packages/server/test/crm-template.test.ts` reads the template folder).
No code path changes; Opus reviews.

## 6. Frozen contract clauses changed

Standing consent applies. Each changed file gets a `- CONTRACT` line at the end of
`docs/DECISIONS.md` (form in `docs/design/part-00.md`), `pnpm contract:record` updates the
manifest, the step is independently reviewed, and `node tools/checks/frozen.mjs --reviewed`
passes at acceptance. Sentences are appended; numbers do not move. No frozen test file is
edited.

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T10A | `docs/contracts/permissions.md` | §5.2 | "A file made on request (`tenant.print_outputs`: a PDF or a spreadsheet) is a copy kept for the person who asked, at most seven days unless attached to a record. It is given only to that person, only while their `permissionsVersion` equals the one recorded when it was made, and, for a file about one record, only while that person's `store.get` returns the record; otherwise the request is refused with `print_stale`. A file attached to a record is an attachment and follows the record." | 2.19 |
| T10B | `docs/contracts/records.md` | §6.7 | "`totals` also takes `thenBy: { field, period? }` with the rules of `groupBy`; refused with `{ path: 'thenBy', code }` (`unknown_field`, `not_groupable`, `needs_groupBy` without `groupBy`). Each group then has `key2`, the key of the second grouping, in the same forms. Groups are pairs; they are ordered by `key`, then by `key2`, each as §6.3 orders its field with null last; `TOTALS_GROUPS_MAX` counts pairs." | 2.22 |

Not changed: configuration.md (no new kind, 2.3), tenancy.md, records.md §4 (report blocks use
existing operators and literal values), `store-totals.test.ts` and `store-cases.json` (new
cases go to non-frozen tests). T10P, T10C and T10D change no frozen file. If a step finds a
frozen test failing, it stops and reports.

## 7. What people using the app notice

- With `print.templates`: a "Print" button on record pages where the template author put one;
  a preview, then a PDF within a few seconds; a "My files" page with the last seven days of
  files. Administrators get "New print template" and a live document preview in the builder.
  Fields a person may not see are empty on their PDF.
- With `print.emails`: administrators design e-mail templates; they are used when parts 8 and 15
  send e-mail.
- With `reports.pages` and `reports.export`: report pages with a parameter bar, tables, pivot
  tables, charts, lists and figures compared with the previous period or year; "Export PDF" and
  "Export spreadsheet" put the file in "My files" and send an inbox notification.
- With `calendar.view`: a calendar block; entries can be dragged to another day.
- After staff apply the CRM upgrade: quotes with lines, totals and a printable quote; calls,
  meetings and e-mails logged on companies, contacts and deals and shown in their timeline; a
  calendar of tasks and meetings.
- A CSV export now writes an audit entry; nobody sees a difference.
- Nothing changes for a tenant until a feature key is switched on, and no release of this part
  interrupts anyone: one additive migration, no online step, no refresh prompt.

## 8. Stand-ins and lines for `docs/HUMAN_TODO.md`

| Stand-in | Used when | Line for `docs/HUMAN_TODO.md` |
| --- | --- | --- |
| Renderer stand-in `tools/print/renderer.mjs` (Chromium through Playwright) | locally and in the browser suites | Section 2 (accounts): "Create the PDF renderer as a private service on the container host, in the worker's region, from `tools/print/Dockerfile`; no public address and no outbound network. Set `PDF_RENDERER_URL` (its private address) and `PDF_RENDERER_AUTH` in the worker's environment. Then run `pnpm test:live pdf`." |
| Fake renderer (`PDF_RENDERER_URL=fake`) | `pnpm verify` | none |
| Gotenberg flags and form fields from memory | until checked | Section 9, only if the step could not reach gotenberg.dev: "Check the Gotenberg flags in `tools/print/Dockerfile` and the form fields in `packages/server/src/adapters/pdf.ts` against the Gotenberg documentation of the pinned version." |
| Lock-down proven on the stand-in only | until the live check | Section 9: "Live check: `pnpm test:live pdf` renders the hostile document against the real renderer; set `LIVE_PDF_CANARY_URL` to an address you watch (a second private service) and confirm it received nothing." |
| Reference look of documents | always | Section 9: "Look at the sample PDFs of `pnpm print:samples` (written to `.tmp/print-samples/`, English and Arabic) and say if a layout is wrong." |
| Fonts | until the image is built | Section 9: "Check that Arabic text in `.tmp/print-samples/` is joined and right to left when made by the real renderer." |
| PDF/A-3 | part 15 | none here: part 15 adds its own line. |

Environment variables (`.env.example`, worker and client API projects): `PDF_RENDERER_URL`,
`PDF_RENDERER_AUTH` (secret), `FAKE_PDF_DIR` (tests), `LIVE_PDF_CANARY_URL` (live check only).

## 9. Tests and measurements

Suites are new unless marked. Acceptance commands are in each spec.

- T10P: `packages/print/test/{html,escape,svg,barcode,format,email,xlsx,walk}.test.ts`
  (`format.test.ts` compares with `packages/blocks/src/fields/format.ts`;
  `xlsx.test.ts` unzips with `fflate` and reads the XML); `packages/server/test/adapters/pdf.test.ts`
  against a local HTTP server that imitates Gotenberg (no browser); browser suites
  `e2e/print/lockdown.spec.ts` and `e2e/print/render.spec.ts` (text, page count and an Arabic
  line read back with `pdfjs-dist`, Apache-2.0, a development dependency). KPI KP1: a two-page
  sample renders through the stand-in in at most 3 seconds at p95 of 10 runs (in
  `render.spec.ts`).
- T10A: `packages/db/test/print-outputs-table.test.ts`;
  `packages/print/test/blocks/*.test.ts`; `packages/server/test/print/{build,load,images,strict,render,outputs,email,cleanup}.test.ts`;
  `packages/server/test/procedures/print.test.ts`; K1 cases; `part-10a.test.ts`; browser
  `e2e/print-templates.spec.ts` (builder starter, preview, download, text of the PDF, a hidden
  field blank for a second person), `e2e/outputs.spec.ts`, `e2e/a11y/print.spec.ts`. KPI KA1:
  from `print.render` to `done` for the sample at most 5 seconds at p95 of 10 runs, worker and
  stand-in local (`packages/server/test/print/kpi.test.ts` with the fake; the browser suite
  measures the stand-in).
- T10B: `packages/records/test/totals-then-by.test.ts` (both storage settings);
  `packages/print/test/report/*.test.ts`; `packages/server/test/reports/{export,xlsx,notify}.test.ts`;
  `packages/server/test/procedures/reports.test.ts`; `packages/server/test/procedures/csv-audit.test.ts`;
  K1 cases; `part-10b.test.ts`; browser `e2e/reports.spec.ts`, `e2e/a11y/reports.spec.ts`. KPI
  KB1: a pivot of 12 months by 20 owners over 100,000 records of one type at most 1,000 ms at
  p95 (K3's budget for a grouped total); KB2: an export of a 10,000-row list to a spreadsheet
  within one job run (under 15 s).
- T10C: `packages/blocks/test/calendar/{model,component,move}.test.tsx`,
  `packages/blocks/test/form-defaults.test.tsx`; browser `e2e/blocks-calendar.spec.ts`,
  `e2e/a11y/calendar.spec.ts`.
- T10D: `packages/server/test/crm-template.test.ts` (the template opens, roles as 5, computed
  fields plan); `tools/seed` demo data for quotes and interactions; an upgrade test (a tenant on
  the previous CRM version gets a change list with the additions and no conflict, and the apply
  works); browser `e2e/crm-depth.spec.ts` (a quote with lines and its total, its PDF holding the
  number and the total, a meeting moved in the calendar, a logged call in the deal's timeline),
  `e2e/a11y/crm-depth.spec.ts`; the `timeline` block's related source in
  `packages/blocks/test/timeline-related.test.tsx`.
- KPIs touched: K1 and K2 (T10A, T10B); K3 not worse (T10B, totals); K4 (T10A, migration
  `1000`); K6 not worse (every track: the print definitions in the shell are settings schemas
  only; the HTML, chart, barcode, spreadsheet and formula parser code is never imported by a
  block definition); K7 not worse (T10D).

## 10. Interfaces other parts rely on, and assumptions

### 10.1 For part 15 (invoicing: print templates and PDFs of invoices): needs T10A only

- An invoice template is a page with root `print.document` whose `typeId` is the invoice type,
  `legal: true`, the record as page parameter `id`. `listTemplates(config, typeId)` and
  `findTemplate(config, pageId, 'print.document')` find them.
- The PDF of a posted document, from a job on queue `pdf`, outside any transaction:

  ```ts
  // packages/server/src/print/index.ts
  renderDocumentPdf(db: TenantDb, input: {
    tenantId: string; userId: string;          // whose permissions apply (the person posting)
    pageId: string; recordId: string;
    lang?: string; timeZone?: string;
    strict?: boolean;                          // true for legal documents
    pdfa?: 'PDF/A-3b';
    embeds?: { name: string; contentType: string; bytes: Uint8Array }[];
    signal?: AbortSignal;
  }): Promise<{ pdf: Uint8Array; sha256: string; bytes: number; pdfa: boolean; usedFieldIds: string[]; html: string }>;
  class PrintStrictError extends Error {
    code: 'print_hidden_field' | 'print_image_missing' | 'print_record_missing'; fieldIds: string[];
  }
  ```

  It stores nothing: part 15 keeps the bytes in its own write-once store and table
  (`document_render`). `pdfa: false` in the result means the renderer did not confirm PDF/A
  (the stand-in never does); part 15 decides what to do with that.
- Before a template is used for posting, `print.preview` of a `legal` template lists in
  `strictProblems` the fields the author may not see; part 15 may call `buildPrint` with
  `strict` at its own publish check, and adds the `secret` check once part 12's tags exist.
- New print blocks (a tax summary, payment details with a QR code): `definePrint` in
  `packages/print/src/blocks/` and a screen definition in `packages/blocks/src/blocks/print/`;
  `print.barcode` with `format: 'qr'` already prints any text (for example an EPC payment
  string built by a `{ formula }` source).
- The invoice e-mail: `renderEmailTemplate(db, { tenantId, userId, pageId, recordId?, lang? }):
  Promise<{ subject: string; html: string; text: string }>` (same rules: the person's
  permissions, hidden fields blank); part 15 sends it with the PDF through its own path.
- Files: kinds `print_output` and `report_export` are taken; part 15 adds its own kind.
- Jobs: `pdf` queue fairness is part 2's (two per worker, one per tenant); a month-end batch is
  part 15's to slice.

### 10.2 For TS9 (pre-computed totals for dashboards)

- Every aggregate a report block, block `figure` or block `chart` shows goes through
  `RecordStore.totals(query)` of the reader's store: in the browser through `records.totals`
  (hook `useTotals`), in export and print jobs through the person's store on the server. No
  other code sums record values, except `print.lines` totals over the rows it loaded and the
  calculated columns over measures already returned.
- The query shape is `{ typeId, filter?: Expr v1, groupBy?: { field, period? }, thenBy?: { field,
  period? }, measures: ({ fn: 'count' } | { fn: 'sum' | 'avg'; field })[] }` with 1 to 10
  measures. The result is `{ groups: { key, key2?, values }[], truncated }`.
- A date range always appears as the last two members of a top-level `and`:
  `{ op: 'gte', left: { field: F }, right: { value: A } }` then
  `{ op: 'lt', left: { field: F }, right: { value: B } }`, with `A` and `B` dates
  (`YYYY-MM-DD`, `B` exclusive) for a date field, or stored instants for a date-time field; the
  block's own filter, if any, is the first member. `report.compare` sends two such queries that
  differ only in `A` and `B`.
- Report blocks show `computedAt` (an ISO instant) when a totals result carries it; TS9 may add
  that optional member to the result so readers see how old a pre-computed figure is. Nothing
  else in the result may change shape.
- TS9 changes permissions.md §5.2 for its own copies; T10A's sentences about made files are
  separate and stay.

### 10.3 For other parts

- Part 8 (workflows): an e-mail step may name an e-mail template page and call
  `renderEmailTemplate` as the workflow's run-as person; a step may start a report export by
  inserting an output row through `createOutput` and queuing `reports.export.*` (assumed, not
  required).
- TF14 (languages): new catalog namespaces `print`, `reports`, `calendar`; block settings labels
  under `records:<block type>.settings.<key>`; notification texts under `notifications:report.*`.
  Document texts are configuration language maps.
- T13B (AI that helps build pages): the new block types are listed in the registry like any
  other; the starters of 4.2 and 4.3 are builder functions it may call.
- Part 12 (F10): the classification tag `secret` and the legal-template publish check (2.15).

### 10.4 Assumptions about parts not built yet

- T02A: `defineJob`, `defineSchedule`, `enqueueJob`, `JobContext.commit`, queues `pdf` and
  `bulk`, the 20-second run, `again`, `runJobsUntilIdle`, the K1 rule for jobs
  (`docs/design/part-02.md` section 10); the worker reaches a private address.
- T02B: `totals.ts` with the guard and `tableOf`; `QueryLimitError` reaches the hook as a
  `BlockDataError`.
- T03: `objectStore()` with `write`, `read`, `remove`, `signDownload`; `tenant.file_objects`
  with free `kind`; `detectType`; `claimCommand`; the attachment claim rules (D14); `autoNumber`;
  `onDelete`.
- T04: the builder's page list and editor accept a starter and a side panel; the published-theme
  helper for the logo; `config.edit.pages` covers editing templates; block-node `roles` trimmed
  by `resolveConfig`.
- T07A: `recipientAccess` (T10A adds `access` to its result), `listPeople`, `notify`,
  `defineNotificationKind`.
- T07B: `planFormula(…, 'value', { hidden })`, `evalOnRecords`, `checkFormula`, `evaluatePlan`,
  `@erp/formula/parse` loaded lazily in the browser.
- T07C: block `timeline` version 1 with the settings of `docs/design/part-07.md` 4.5 and its
  merge rule.
- T07D: `computed`, `defaultValue`, `autoNumber.pattern`; a stored rollup needs its reference
  field `indexed`.

If an assumption does not hold when a step starts, the step stops and reports; it does not
rebuild the other part's interface.

### 10.5 Shared files

| File | Who adds | What |
| --- | --- | --- |
| `packages/config/src/features.ts` | T10A, T10B, T10C | five keys |
| `packages/blocks/src/standard.ts`, `docs/BLOCKS.md` | T10A, T10B, T10C | block registrations and descriptions |
| `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/RuntimeDataProvider.tsx` | T10A (`print`), T10B (`reports`, `key2`) | optional members |
| `packages/blocks/src/contract.ts` | T10B | `TotalsQuery.thenBy` |
| `packages/print/**` | T10P creates; T10A adds `src/blocks/`; T10B adds `src/report/` | |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T10A, T10B | groups `print`, `reports` |
| `registerServerJobs()` (`packages/server/src/jobs/index.ts`) | T10A, T10B | four jobs |
| `packages/records/src/store/totals.ts`, `packages/api-contract/src/schemas/records.ts` | T10B (also T02B, T07D) | `thenBy` |
| `packages/server/src/notifications/kinds.ts`, `recipient.ts` | T10B (kind), T10A (`access`) | one line each |
| `tools/dev/stack.mjs`, `tools/dev/lib.mjs`, `.env.example` | T10P (also T02A) | the stand-in, a port, variables |
| `tools/checks/egress-allow.json` (part 8) | T10P or T08, whichever merges later | `packages/server/src/adapters/pdf.ts` |
| `.dependency-cruiser.cjs`, `tools/checks/layout.mjs`, `docs/ARCHITECTURE.md` §2 | T10P, T10B (also T07B) | package `print`, its imports |
| `pnpm-workspace.yaml` catalog, `tools/checks/pins.mjs` | T10P | `fflate`, `pdfjs-dist`, the QR library if used |
| `apps/client/src/router.tsx`, `views/shell.tsx` | T10A (also T07A, T04) | `/outputs` and a menu link |
| `packages/builder/src/**` | T10A, T10B (after T04) | starters, document preview |
| `packages/blocks/src/blocks/form/settings.ts`, `Component.tsx` | T10C | `defaults` |
| `packages/blocks/src/blocks/timeline/**` | T10D | version 2 |
| `templates/crm/**`, `tools/seed/**` (demo data) | T10D | content |
| `packages/i18n/locales/*.json` | all | namespaces `print`, `reports`, `calendar`, keys in `records`, `notifications` |
| `docs/ARCHITECTURE.md`, `RUNBOOK.md`, `HOWTO.md`, `HUMAN_TODO.md`, `BUILD_REPORT.md`, `DECISIONS.md` | all | added lines only |

## 11. Corrections

- `autobuild/tracks.json`: replace `T10` by five tracks:
  - `T10P`, part 10, "Print engine and PDF renderer", groups "F7: package @erp/print, renderer adapter, stand-in, lock-down", `needs: []`, 11 steps.
  - `T10A`, part 10, "Print templates and PDFs on the server", groups "F7: print and e-mail templates, render job, outputs", `needs: ["T10P", "T02A", "T03", "T04", "T07A", "T07B"]`, 19 steps.
  - `T10B`, part 10, "Report pages and exports", groups "F7: reports, exports, two-level totals", `needs: ["T10A", "T02B"]`, 15 steps.
  - `T10C`, part 10, "Calendar block and form defaults", groups "M1: calendar block; form defaults", `needs: []`, 8 steps.
  - `T10D`, part 10, "CRM depth: quotes, logged interactions, calendar", groups "M1", `needs: ["T10A", "T10C", "T07C", "T07D"]`, 12 steps.
  - 65 steps in place of 17.
- `T15`: `needs` "T10" becomes "T10A" (invoices need print templates and the render function,
  not reports or the CRM).
- `TS9`: add "T10B" to its `needs`, so that it covers `thenBy` and the date-range shape of
  section 10.2 from its first step.
- `TF14`: may add "T10A", "T10B", "T10C" if it is to translate their catalogs in its own run;
  the catalogs exist either way.
- `docs/plan/BUILD_ORDER.md`, part 10: "Needs first" is S2, S1, F1 and F2 (part 3), F3, F4 and F9
  (part 4), not only S2 and F3: files hold the images and the made files, the formula language
  writes text in templates, computed fields give quote totals, the builder of part 4 holds the
  template editor, and the two-level totals change S1's `totals`. Size about 10 / 8 thousand
  lines and 65 steps in place of 8.0 / 5.0 and 17.
- `docs/plan/ROADMAP.md`, M1: "calendar and timeline blocks" — the timeline block is built by F3
  (part 7, T07C); M1 adds related records to it. M1 needs F4 (quote totals) as well as F3 and F7.
  F7: "a print template editor" is the builder's page editor with a document preview, not a
  separate editor (2.3).
- `docs/plan/DATA_MODEL.md` 5.1: `print_template` and `report` are not object kinds; a print
  template is a page with root `print.document`, a report a page with report blocks (2.3, 2.5);
  "On-demand exports and report PDFs" are `tenant.print_outputs` rows with `file_objects` of
  kinds `print_output` and `report_export`.
- `docs/plan/decisions/021-files-and-pdf.md`: "compared with approved reference images" is built
  as HTML snapshot tests plus sample PDFs the owner looks at (`pnpm print:samples`), because
  pixel comparisons differ between machines' fonts; the renderer is reached over HTTP from the
  worker; the made-file download rule gains the permissions-version condition (2.19). The
  documents step of T10A records these as lines in `docs/DECISIONS.md`.
- `docs/plan/decisions/022-search-and-reports.md`: a report's parameters are page variables; the
  KPI block of the decision is the existing `figure` block plus `report.compare`.
- The MVP's `records.exportCsv` writes no audit row today; T10B adds it (2.27).
- Section 5 (T10B, "K2 cases"), 2.25 and 4.3 (step TUI10S04): a report file is the page the person
  sees, not the page as stored. What names a hidden field is left out of it, heading included,
  instead of left empty with a notice: a hidden measure beside others, a hidden list column, a
  calculated column over a hidden measure, a sort by one and a parameter go alone; a hidden
  grouping, second grouping, range field, field of a filter or only measure takes the block, and
  so does a record type the person may not read. The notice `reports:notice.hidden` is no longer
  given. With nothing left the PDF holds the page's title and the workbook one empty sheet of that
  name; a page dropped for the person, or without a `report.*` block for them, is `NOT_FOUND`.
  Print and e-mail templates keep 2.15: a hidden field prints blank.
- 2.23 (step TUI10S04): the initial period of `report.params` fills its two variables in a file only
  when the request sent neither; empty values that were sent mean all time.
- 4.3 (step TUI10S04): a group key, column value or parameter whose record or person has no name the
  person may read prints "Not available" (`reports:notAvailable`), on paper and in sheets, never the
  id.
