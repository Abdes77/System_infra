# 021. File storage, and PDF and print output

- **Status:** accepted, 5 December 2026
- **Reversibility:** easy to medium. Both sit behind adapters. Moving stored files to another provider is a copy job; print templates do not change if the PDF renderer is swapped.
- **Covers:** file storage; PDF generation and print templates; document rendering for reports and legal documents.

## In plain language

**Files** (attachments, images, imports, exports, generated PDFs) are kept in Amazon S3, a storage service, in the same region as the tenant's database. Every file is checked for viruses before anyone can download it, belongs to exactly one tenant, and can only be fetched through a short-lived link that the platform issues after checking the user's permissions.

**PDFs** (invoices, quotes, reports) are produced by laying the document out as a web page and letting a real browser engine "print" it to PDF on the server. This gives the same output as the screen preview and handles every language, including Arabic, correctly, because browsers are the best text-layout engines available.

## Part 1: file storage

### Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Amazon S3** | $0.0245 per GB-month in Frankfurt, $0.023 in the US; downloads about $0.09 per GB after the first 100 GB a month. Regions for every cell, including Canada if needed. Has object versioning, write-once retention ("Object Lock"), encryption with managed keys, and a built-in malware scan (GuardDuty Malware Protection for S3: $0.09 per GB scanned plus $0.215 per 1,000 files). https://aws.amazon.com/s3/pricing/ , https://aws.amazon.com/guardduty/pricing/ | **Chosen** |
| Cloudflare R2 | $0.015 per GB-month and no download charges; EU and US jurisdictions. Lacks versioning, write-once retention, managed-key encryption and any malware scan. https://developers.cloudflare.com/r2/pricing/ , https://developers.cloudflare.com/r2/api/s3/api/ | Runner-up. Reconsider if download charges become a large line. |
| Storage bundled with a database vendor | Ties files to the database host and its exit. | Rejected |

Write-once retention is what makes "the PDF of a posted invoice can never be altered" a guarantee from the storage layer itself (decision 024). The malware scan avoids building and running a scanner.

### Decision

- **One bucket per cell**, in the cell's region. Dedicated-database tenants can have their own bucket. Object names start with the tenant identifier.
- **A `file` row in the tenant's database** for every object: size, content hash, detected type, scan status, and the record and field it is attached to. The storage bucket is never listed or read without going through this table, so row-level security covers files too.
- **Upload:** the API issues a one-time upload permission with a size limit and allowed types, into a quarantine area. The scan runs. Clean files become available; infected files are blocked and the uploader is told.
- **Download:** the API checks the user's right to the record or field the file belongs to, then issues a link valid for one minute. Files are served from a separate domain with headers that force download for risky types, so uploaded content can never run inside the app.
- **No public buckets.** Public links in v2 will be signed, expiring links issued by the API.
- **Encryption** with a managed key per cell; a key per tenant is available as an enterprise option.
- **Protection and recovery:** versioning on; deleted versions kept 30 days; copies replicated to a second region in the same jurisdiction.
- **Metering:** stored bytes per tenant feed the usage dashboard and plan limits (decision 019).
- **Deletion:** removing a tenant removes everything under its prefix; write-once legal documents are kept until their retention period ends, as the law requires, and the tenant is told so.

## Part 2: PDF and print

### Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **A browser engine (Chromium) printing HTML to PDF, run as Gotenberg in each cell** | Gotenberg 9 is an open-source (MIT) packaged service around Chromium. It also produces the archival format PDF/A-3 with an embedded data file, which is what the Franco-German e-invoice format (Factur-X / ZUGFeRD) requires. It runs as one small container next to the API, so documents never leave the tenant's region, and the identical container runs on the developer machine and in automated tests. https://gotenberg.dev/docs/cookbook/e-invoice | **Chosen** |
| The same engine as a hosted service (Cloudflare Browser Run) | Nothing to deploy; $0.09 per browser-hour after 10 free hours; 60-second limit per document. Documents are processed outside the tenant's region, no archival PDF format, and tests would depend on a network service. https://developers.cloudflare.com/browser-rendering/pricing/ , https://developers.cloudflare.com/browser-rendering/limits/ | Runner-up; usable as overflow |
| A PDF library with its own layout engine (`@react-pdf/renderer`) | Fast, no browser. Long-standing open problems with Arabic and right-to-left text; layout differs from the screen. https://github.com/diegomura/react-pdf/issues | Rejected |
| Typst (a modern typesetting system) | Fast, good right-to-left support, archival output. Templates would be written in its own language, not shared with screen blocks. https://typst.app/docs/changelog/ | Rejected for v1; an option for very high-volume batch runs |
| Commercial print engines (Prince, DocRaptor) | Best print-specific layout; priced per document or per server. | Rejected: cost, extra vendor |

Gotenberg is a container the platform deploys, which is a small exception to "managed services only". It is accepted because the service holds no data, needs no administration beyond updating its version, and the managed alternative cannot keep documents in-region or produce the legally required format.

### Decision

- **Print templates are configuration objects**: page size and margins, header and footer, and a body built from print blocks (text with formulas, fields, a line-item table, totals, images, barcode or QR code, page break). They are versioned, translatable and layered like all configuration (decision 009).
- **Rendering path:** the worker loads the data through the record engine *as the requesting user*, builds a self-contained HTML document from the template (the same components used for the on-screen preview), and sends it to the renderer. The renderer has no access to the app, the database or the network.
- **Fonts** for Latin, Arabic and other scripts are built into the renderer, so output is identical everywhere.
- **Right-to-left** documents use the same direction-neutral layout rules as the app.
- **Reports to PDF:** each report block has a print form (decision 010); a report page is rendered through the same path. Large reports run as background jobs and arrive as a notification with the file.
- **Legal documents:** when a document is posted, its PDF is rendered once, stored write-once with its content hash, and never regenerated. A later template change cannot alter an issued invoice.
- **E-invoices:** when the invoicing module needs them, the structured invoice data is embedded in the same PDF as PDF/A-3. No change to templates.
- **Volume:** a typical document takes one to three seconds. Bulk runs (a month-end batch of thousands of invoices) are queued with per-tenant fairness so one tenant's batch cannot delay others.
- **Testing:** sample documents for every template in every supported language are rendered in the automated checks and compared with approved reference images, so a change that breaks a layout is caught before release. The owner approves a new reference by looking at it.

## Consequences

- One more small service per cell (about $25–85 a month).
- Browser-based rendering is slower than a pure PDF library. Acceptable for documents; very large batch runs are background jobs by design.
- Download charges from S3 are the cost to watch; previews and thumbnails are cached at the edge to limit them.

## When to revisit

- File download charges exceed a few hundred dollars a month: move new files to Cloudflare R2 for record types that do not need write-once retention, keeping S3 for legal documents.
- Month-end batches regularly take longer than tenants accept: add renderer instances, then evaluate Typst for the highest-volume document types.
