# 021. File storage, and PDF and print output

**Status (7 December 2026): Superseded in part.** Built in the MVP: small images only (logos; PNG, JPEG or WebP up to 512 kB) kept in the tenant's database through the `storeFile` adapter and served by the API on the tenant's own address (`docs/ARCHITECTURE.md` §4 and §5); and the PDF of one record (extra `records.pdf`, part of the paid plan, R62), drawn **in the browser with `@react-pdf/renderer`**, the library this record rejected, from the detail block's print layout, with the standard Helvetica font only, so Arabic and other non-Latin text are not drawn (`docs/DECISIONS.md`, S098). That is enough for English only at launch. Still the plan: file storage, scanning and one-minute download links from a separate domain (roadmap group F2: object storage behind the existing `storeFile` adapter; Amazon S3, chosen here, is not part of the kept stack yet, so it would add AWS as a vendor), and the browser-engine renderer for print templates, reports and legal documents (F7, which adds a PDF rendering container beside the MVP's hosting, `docs/plan/ROADMAP.md`, "Where the MVP's hosting runs out"). Stored, unalterable PDFs of posted documents belong to the financial foundations (roadmap section B2, group E2) and e-invoice files to the invoicing module (M2).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy to medium. Both sit behind adapters. Moving stored files to another provider is a copy job; print templates do not change if the PDF renderer is swapped.
- **Covers:** file storage; PDF generation and print templates; document rendering for reports and legal documents.

## In plain language

**Files** (attachments, images, imports, exports, generated PDFs) are to be kept in Amazon S3, a storage service (roadmap group F2; the MVP keeps only logos, in its database), in the same region as the tenant's database. Every file is checked for viruses before anyone can download it, belongs to exactly one tenant, and can only be fetched through a short-lived link that the platform issues after checking the user's permissions.

**PDFs** (invoices, quotes, reports) are to be produced (roadmap group F7; the MVP's PDF of one record is simpler, see the status) by laying the document out as a web page and letting a real browser engine "print" it to PDF on the server. This gives the same output as the screen preview and handles every language, including Arabic, correctly, because browsers are the best text-layout engines available.

Three points were tightened after the independent review. **The PDF engine is cut off from the network:** it is handed a complete document with every image already inside it and is set to refuse any attempt to fetch anything, so a cleverly crafted document cannot make it reach into the platform or out to the internet. **No file, preview or thumbnail is ever kept in a shared cache** between the platform and the user; each is fetched through its own one-minute link. And **file storage is organised per region, not per database,** so moving a tenant to a different database in the same region does not move its files.

## Part 1: file storage

### Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Amazon S3** | $0.0245 per GB-month in Frankfurt, $0.023 in the US; downloads about $0.09 per GB after the first 100 GB a month. Regions for every cell, including Canada if needed. Has object versioning, write-once retention ("Object Lock"), encryption with managed keys, and a built-in malware scan (GuardDuty Malware Protection for S3: $0.09 per GB scanned plus $0.215 per 1,000 files). https://aws.amazon.com/s3/pricing/ , https://aws.amazon.com/guardduty/pricing/ | **Chosen** |
| Cloudflare R2 | $0.015 per GB-month and no download charges; EU and US jurisdictions. Lacks versioning, write-once retention, managed-key encryption and any malware scan. https://developers.cloudflare.com/r2/pricing/ , https://developers.cloudflare.com/r2/api/s3/api/ | Runner-up. Reconsider if download charges become a large line. |
| Storage bundled with a database vendor | Ties files to the database host and its exit. | Rejected |

Write-once retention is what makes "the PDF of a posted invoice can never be altered" a guarantee from the storage layer itself (decision 024). The malware scan avoids building and running a scanner.

### Decision

- **One bucket per region** (a *bucket* is a storage container), not one per database. Every object's name starts with the tenant's identifier (a per-tenant *prefix*), and the credentials the API uses for a request are narrowed to that prefix. A tenant with a dedicated database uses the same regional bucket; a bucket of its own is an enterprise option.
- **Files stay put when a tenant moves within a region.** Moving a tenant to a dedicated database or to another shared database in the same region (decision 006) copies its `file` rows and leaves the stored objects where they are. Only a move to another region copies the objects: prefix by prefix, verified against the content hash in each `file` row, with the old copies deleted after the move has been confirmed.
- **A `file` row in the tenant's database** for every object: size, content hash, detected type, scan status, and the record and field it is attached to. The storage bucket is never listed or read without going through this table, so row-level security covers files too.
- **Upload:** the API issues a one-time upload permission with a size limit and allowed types, into a quarantine area. The scan runs. Clean files become available; infected files are blocked and the uploader is told.
- **Download:** the API checks the user's right to the record or field the file belongs to, then issues a link valid for one minute. **Uploaded files are only ever served from the separate download domain,** never from the app's own address, with headers that force download for risky types, so uploaded content can never run inside the app.
- **Previews and thumbnails are files like any other.** A small preview image is produced once, after the scan, and stored under the same tenant prefix. It is fetched through the same permission check and one-minute link as the original. Nothing is cached at the edge.
- **No shared caching, anywhere.** Every API response that carries file details or a link is sent with `Cache-Control: private, no-store` (an instruction that no cache between the server and the user may keep it), as is every other authenticated response. The download domain is not placed behind a shared cache. The canary test of decision 006 checks these headers on every run.
- **No public buckets.** Public links in v2 will be signed, expiring links issued by the API.
- **Encryption** with a managed key per region; a key per tenant is available as an enterprise option.
- **Protection and recovery:** versioning on; deleted versions kept 30 days; copies replicated to a second region in the same jurisdiction.
- **Metering:** stored bytes per tenant feed the usage dashboard and plan limits (decision 019).
- **Deletion:** removing a tenant removes everything under its prefix; write-once legal documents are kept until their retention period ends, as the law requires, and the tenant is told so.

## Part 2: PDF and print

### Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **A browser engine (Chromium) printing HTML to PDF, run as Gotenberg in each region** | Gotenberg 9 is an open-source (MIT) packaged service around Chromium. It also produces the archival format PDF/A-3 with an embedded data file, which is what the Franco-German e-invoice format (Factur-X / ZUGFeRD) requires. It runs as one small container per region next to the API and worker, so documents never leave the tenant's region, and the identical container runs on the developer machine and in automated tests. https://gotenberg.dev/docs/cookbook/e-invoice | **Chosen** |
| The same engine as a hosted service (Cloudflare Browser Run) | Nothing to deploy; $0.09 per browser-hour after 10 free hours; 60-second limit per document. Documents are processed outside the tenant's region, no archival PDF format, and tests would depend on a network service. https://developers.cloudflare.com/browser-rendering/pricing/ , https://developers.cloudflare.com/browser-rendering/limits/ | Runner-up; usable as overflow |
| A PDF library with its own layout engine (`@react-pdf/renderer`) | Fast, no browser. Long-standing open problems with Arabic and right-to-left text; layout differs from the screen. https://github.com/diegomura/react-pdf/issues | Rejected for documents; **used by the MVP** for the PDF of one record, in the browser, with Latin text only (R62) |
| Typst (a modern typesetting system) | Fast, good right-to-left support, archival output. Templates would be written in its own language, not shared with screen blocks. https://typst.app/docs/changelog/ | Rejected for v1; an option for very high-volume batch runs |
| Commercial print engines (Prince, DocRaptor) | Best print-specific layout; priced per document or per server. | Rejected: cost, extra vendor |

Gotenberg is a container the platform deploys, which is a small exception to "managed services only". It is accepted because the service holds no data, needs no administration beyond updating its version, and the managed alternative cannot keep documents in-region or produce the legally required format.

### Decision

- **Print templates are configuration objects**: page size and margins, header and footer, and a body built from print blocks (text with formulas, fields, a line-item table, totals, images, barcode or QR code, page break). They are versioned, translatable and layered like all configuration (decision 009).
- **Rendering path:**
  1. The render job carries identifiers only (tenant, template, document, who asked), like every background job (decision 016).
  2. The worker enters the tenant's context and loads the data through the record engine **with the permission set of the user who asked**. For a render nobody asked for by hand (a document being posted, a scheduled report), it is the user who posted it or the role declared on the workflow or schedule. A field that permission set may not see is blank in the PDF. The exception is a legal document: posting is refused, with a plain message, if the person posting may not see every field on its template, because an issued invoice must never have a gap in it.
  3. The worker builds one **self-contained HTML document** from the template, using the same components as the on-screen preview. Every image the template uses (the tenant's logo, a product picture, a signature) is read from file storage by the worker, after the same permission check and only if its virus scan is clean, and placed inside the document itself. Barcodes and QR codes are drawn by the worker. Templates cannot refer to images or fonts by web address.
  4. The worker closes its database transaction, then sends the document to the renderer and stores the PDF that comes back.
- **The renderer is locked down.** A browser engine that is fed documents built from customers' data is a classic way into a system: a crafted document can try to make it fetch internal addresses. So:
  - the renderer is set to **refuse every outbound network request**; a document that tries to load anything from anywhere gets nothing;
  - scripts inside documents are switched off, since templates do not need them;
  - the renderer **holds no credentials of any kind** and is not connected to the private link that leads to the database, so even a request that did get out could reach nothing as anything but an anonymous stranger;
  - it accepts requests only from the worker, over the private network;
  - text that comes from records is escaped (shown as text, never interpreted as page code) and rich text is cleaned by the same sanitiser the app uses.

  An automated test renders a hostile document containing links to an outside address, to the hosting provider's internal addresses and to the platform's own internal service names, and passes only if no request leaves the renderer. The exact renderer and network settings that achieve this are to be confirmed when the renderer is first deployed (roadmap group F7), and the test is what decides.
- **Fonts** for Latin, Arabic and other scripts are built into the renderer, so output is identical everywhere.
- **Right-to-left** documents use the same direction-neutral layout rules as the app.
- **Reports to PDF:** each report block has a print form (decision 010); a report page is rendered through the same path. Large reports run as background jobs and arrive as a notification with the file.
- **Legal documents:** when a document is posted, its PDF is rendered once, stored write-once with its content hash, and never regenerated. A later template change cannot alter an issued invoice.
- **Who may download a stored PDF:**

  | Kind of PDF | Who may download it |
  | --- | --- |
  | The stored render of a posted document (invoice, credit note) | Anyone who may read that document **under their permissions at the moment of download**. Losing access to the document means losing access to its PDF. |
  | A PDF or report export made on request | Only the user who asked for it. It is deleted after 7 days unless that user attaches it to a record, at which point it is an ordinary attachment and follows the record's rules; the user is told so before attaching. |

  A stored legal PDF is the same file for everyone who can open the document, so it must not contain anything that some of those readers are not allowed to see. Two checks at publish enforce this. A template for a legal document **may not include a field classified `secret`**; the publish is refused. And if the template includes a field that any role able to read that record type is denied, the builder lists those roles and the author must confirm that everyone who can open the document may see it as issued.
- **E-invoices:** when the invoicing module needs them, the structured invoice data is embedded in the same PDF as PDF/A-3. No change to templates.
- **Volume:** a typical document takes one to three seconds. Bulk runs (a month-end batch of thousands of invoices) are queued with per-tenant fairness so one tenant's batch cannot delay others.
- **Testing:** sample documents for every template in every supported language are rendered in the automated checks and compared with approved reference images, so a change that breaks a layout is caught before release. The owner approves a new reference by looking at it.

## Consequences

- One more small service per region (cost in `docs/plan/COSTS.md`).
- Browser-based rendering is slower than a pure PDF library. Acceptable for documents; very large batch runs are background jobs by design.
- Download charges from S3 are the cost to watch, and nothing is cached at the edge to soften them: that was given up deliberately, because a shared cache holding one tenant's files is a way for them to reach another. The levers are small preview images, made once, and Cloudflare R2 for files that do not need write-once retention (below).
- Print templates cannot pull images from the web. Everything a document shows must first be uploaded, and therefore scanned and owned by the tenant.
- A legal document's PDF shows the same content to every reader of that document. Tenants that want some figures hidden from some staff must keep those figures off the legal template, or restrict who can read the document.

## When each part is built

| When | What |
| --- | --- |
| MVP (built) | Logos in the database; the PDF of one record, drawn in the browser |
| F2 | File storage, upload scanning, download links |
| F7 | The renderer and its lock-down test; print templates; reports to PDF |
| M1 | PDF for quotes |
| E2 (roadmap section B2) | Stored, unalterable PDFs of posted documents (with the financial foundations) |
| M2 onward | E-invoice files embedded in the PDF, with the invoicing module |

## When to revisit

- File download charges exceed a few hundred dollars a month: move new files to Cloudflare R2 for record types that do not need write-once retention, keeping S3 for legal documents.
- Month-end batches regularly take longer than tenants accept: add renderer instances, then evaluate Typst for the highest-volume document types.
