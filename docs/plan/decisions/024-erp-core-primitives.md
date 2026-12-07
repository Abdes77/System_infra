# 024. ERP primitives that belong in the core

**Status (7 December 2026): Holds, with changes.** The rule and the list hold. In the MVP so far: the money and date types (money as whole minor units with a currency code, not decimal text; see the table), CSV import and export with a dry run (R59), and an append-only audit log that records every change, data changes included (R33). The rest is in the roadmap (`docs/plan/ROADMAP.md`): record history, repeat-safe saves and simple numbering in group F1; org units in F10; attachments in F2; comments and activity in F3; the tamper-evident chain and erasure of one person in F12; legal entities, exchange rates and numbering schemes in group L1, and the document lifecycle, gap-free numbering, period locks, stored PDFs and the tax interface in group L2 (the financial foundations); country packs with the business modules (M1 to M5). The owner decided which country comes first for invoicing: Sweden and the EU's common e-invoicing format (EN 16931), with the mandate dates re-checked when that work starts (`docs/REQUIREMENTS.md` section 14, C4).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** hard. These are the foundations every later module stands on; retrofitting them under live financial data is the expensive path.
- **Covers:** the ERP foundations of `docs/REQUIREMENTS.md` section 7; the tax layer; numbering; period locking; the audit trail for financial documents.

## In plain language

Business modules (CRM, invoicing, inventory, accounting) come later, but a few things cut across all of them and are very hard to add afterwards. Those are built into the core. The rule used to decide: **something is core if more than one future module needs it, and if getting it wrong would corrupt money, legal documents or history.** Everything else waits for the module that needs it.

One requirement cannot be met literally and is stated here plainly: **"tax modules that handle everything for the tenant" is not achievable by any ERP on its own.** The platform will calculate tax, produce legally valid invoices, transmit e-invoices and prepare the figures for returns. Registering with tax authorities and filing returns remain the tenant's (or their accountant's or a connected service's) responsibility.

## Context

The owner has decided the order: platform core first, then one module at a time, CRM first. The question here is narrower: which ERP foundations must exist *before* the first module, because adding them under live data later would mean rewriting tables, reports and history. The requirements (`docs/REQUIREMENTS.md`) also ask for everything to be configurable, for one codebase with no forks, and for one person to be able to verify the result.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Adopt an open-source ERP as the base** (Odoo Community, ERPNext) and build the platform around it | Both are mature and broad. Odoo Community is published under LGPLv3 and is a Python application on PostgreSQL (https://raw.githubusercontent.com/odoo/odoo/master/LICENSE , https://raw.githubusercontent.com/odoo/odoo/master/requirements.txt). ERPNext is GPLv3 and built on the Frappe framework, "Python and MariaDB on the server side" (https://raw.githubusercontent.com/frappe/erpnext/develop/license.txt , https://raw.githubusercontent.com/frappe/frappe/develop/README.md). Each brings its own tenancy model, permission model, customisation system and user interface. The platform's defining parts (shared-database tenancy with row-level security, configuration in layers with upgrades, the block system, the instant-feeling client) would have to be either abandoned in favour of theirs or built against the grain of a second language and framework. GPLv3 also places conditions on distributing derived work that would need legal advice. | Rejected. The owner's requirements describe a platform, not a deployment of an existing ERP; adopting one would decide tenancy, configuration and front end by inheritance. |
| **Buy the financial core as a service** (a hosted ledger API, a tax engine, an e-invoicing network) and keep only screens in the platform | Hosted double-entry ledgers exist (for example Modern Treasury Ledgers, https://www.moderntreasury.com/products/ledgers ; Formance Ledger, open source under the MIT licence, https://github.com/formancehq/ledger). They are built for moving and tracking money in payment products, not for the documents, periods, numbering and tax rules of company accounting, and they would place every tenant's books with one more vendor, outside the tenant's database, its region guarantee, its export and its permission model. Tax content and e-invoice networks, by contrast, are genuinely specialised and are bought (see the table further down). | Rejected for the ledger and document core. Accepted for sales-tax content and e-invoice delivery. |
| **Build a thin set of primitives in the core; let modules add the rest; buy specialised content** | A short list of foundations that every later module needs and that cannot be retrofitted, each small enough to test exhaustively (numbering, money arithmetic and period locks are well suited to generated test cases compared against a simple reference). Everything else waits for the module that needs it. | **Chosen** |

**What would change this:** if the owner decided to sell a standard accounting product quickly rather than a configurable platform, starting from an existing ERP would be faster. If a hosted service appeared that offered company accounting (not payment ledgers) with per-tenant regional storage and export, the general ledger module could sit on it behind an interface.

## Decision

### In the core

| Primitive | What it is | Why core |
| --- | --- | --- |
| **Legal entities** | Several companies inside one tenant, each with its own base currency, tax registrations, fiscal calendar and numbering | Every financial record belongs to exactly one. Adding the column later means rewriting every table and report. |
| **Org units** | Tree of branches, departments, teams and warehouses | Drives permissions (decision 012) and reporting scope in every module. |
| **Money and exchange rates** | A money type: an exact amount plus a currency code. **The MVP stores it as whole minor units** (cents) with the currency code: a `bigint` column in typed tables, a JSON integer in flexible (JSONB) records (`docs/contracts/records.md` §2, R43). Whole numbers are read back exactly, so no cents are lost; this record had proposed a decimal written as text, because JSON numbers with decimals are read as floating-point by most software. Rate tables by date and rate type; conversion functions for formulas and reports. Rates come through a **provider interface** (see "Exchange rates" below) | Multi-currency cannot be bolted onto amounts stored as plain numbers. |
| **Business dates** | A `date` field type: a calendar day with no time and no time zone (invoice date, due date, birthday), beside the date-time type | An invoice dated 31 March must be 31 March for everyone. Stored as a moment in time, it would shift to 30 March or 1 April for users in other time zones and land in the wrong fiscal period. |
| **Numbering sequences** | Configurable patterns (prefix, year, entity, branch, padding, reset rule) in two modes: *fast* (gaps possible) and *gap-free* (the next number is taken inside the posting transaction under a lock on the counter) | EU law requires invoices to carry "a sequential number, based on one or more series" (VAT Directive Art. 226(2)); France and Spain require continuity within a series. Germany requires uniqueness only. Gap-free is the default for fiscal documents. |
| **Document lifecycle** | Draft → posted → cancelled or reversed. A posted document is immutable: corrections are made by a reversing document, never by editing or deleting. Drafts have no legal number. | The basis of trustworthy accounts and of the audit trail. Enforced by the database, not only by the application. |
| **Repeat-safe commands** | Posting, approving and every other named business action carries an *idempotency key* (a unique label chosen by the caller). The result is remembered in `command_log` under that key, in the same transaction as the action; a repeat of the same request returns the remembered result instead of acting twice | A retry after a dropped connection must never post an invoice twice or take two numbers. |
| **Period locking** | Fiscal periods per legal entity; a locked period rejects any posting dated inside it, per ledger area | Closing the books must be a guarantee. |
| **Immutable audit trail** | Two separate things. **Data history** (`record_version`): an append-only record of every change to every record. **Security events** (`audit_log`): sign-ins, permission changes, exports, staff access, publishes and script runs; it does not repeat data changes. The security log is made tamper-evident by a hash chain (each entry is linked to the one before by a fingerprint). **The chain is computed by the worker in batches shortly after the events are written, not inside the business transaction,** so saving a record never waits on it; once a day the latest fingerprint is copied to write-once storage, so that even someone with full database access could not rewrite the log unnoticed | Required for financial integrity and for SOC 2 / ISO 27001 evidence. |
| **Tax layer (interface + built-in basics)** | One interface: given a document's lines, parties and places, return tax codes, rates, amounts and legal mentions. Built-in provider: tenant-maintained tax codes and rates with country starter sets, EU VAT rules (domestic, intra-EU reverse charge, exports), VAT-number validation against the EU's VIES service with caching | Every commercial document needs it; the interface is what lets outside tax services plug in later. |
| **Document rendering** | Print templates rendered to PDF; the rendered file of a posted document is stored with its hash and never regenerated | Legal documents must be reproducible exactly as issued. |
| **Attachments, comments, activity** | Files, discussion and a timeline on any record | Needed by every module. |
| **Import and export** | CSV and spreadsheet import with validation and dry-run; audited export | Needed for onboarding in every module. |

### Exchange rates

- Rates are obtained through one small **provider interface**: "give me the rates for this date".
- **First provider: the European Central Bank's euro reference rates.** Free, published once each working day, and quoted against the euro only. On 4 December 2026 the feed listed 29 currencies (https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml, read 5 December 2026). It contains no Gulf currencies (for example the UAE dirham or the Saudi riyal) and no Egyptian pound, among others. Rates between two non-euro currencies are derived through the euro.
- **Manual entry is always possible,** per tenant, per date and per rate type, and overrides any provider. Tenants with contractual or bank rates use this.
- **A paid rate provider can be plugged in** behind the same interface for currencies the ECB does not publish or for more than one rate a day. None is chosen now; it is selected when the first tenant needs it.
- A document always stores the rate it was posted with. Later rate changes never alter posted documents.

### What history may be erased, and what a restore never rewinds

- **Personal data inside immutable history can still be erased.** History of fields tagged `personal` is stored encrypted with a key per record (`record_key`). Erasing a person destroys those keys, which makes the personal history unreadable without rewriting the append-only tables (decision 025). Posted legal documents that the law requires a company to keep are kept for their legal period.
- **A restore never rewinds the things whose value lies in only moving forward.** When data is recovered from a backup, the recovered copy is opened beside the live data and chosen items are copied back (decision 025). Never rewound: **gap-free number counters** (a reused number would break the series), **posted documents**, **the audit chain**, and **the outbox** (emails and webhooks already sent are not sent again).

### Deliberately not in the core

| Item | Where it goes |
| --- | --- |
| Parties (customers, suppliers, contacts) | First module (CRM), as shared record types other modules reuse |
| Products, price lists, units of measure | Sales / inventory module |
| The general ledger and chart of accounts | Finance module, as system record types on top of the document lifecycle |
| Warehouse stock and movements | Inventory module (warehouses themselves are org units, which are core) |
| Country-specific tax returns and e-invoice formats | Country packs: module code plus bought services |

### Tax and e-invoicing: build versus buy

| Capability | Decision | Basis (checked 5 December 2026) |
| --- | --- | --- |
| EU VAT determination on tenants' invoices | **Build** the rules; tenants keep their rates | Standard ERP practice; rules are stable and few |
| VAT-number validation | **Build** against VIES, with caching and retries | Official service has no availability guarantee: https://ec.europa.eu/taxation_customs/vies/ |
| US and Canadian sales tax | **Connect**: the tenant links its own account with a tax service (Avalara covers 12,000+ US jurisdictions and Canada, https://www.avalara.com/us/en/products/pricing.html); manual rates remain possible for simple cases | Rates and rules across thousands of jurisdictions change constantly. Stripe Tax for this purpose would require each tenant to be a Stripe Connect account (https://docs.stripe.com/tax/tax-for-platforms). |
| E-invoice creation and delivery (Peppol, national platforms) | **Buy** network access through one provider API (Invopop: from €500/month plus usage, 30+ countries, https://www.invopop.com/pricing ; Storecove: quote, 31 countries, https://www.storecove.com/); **build** the invoice data model on the European standard EN 16931 so any provider can be fed | Mandates are arriving and shifting: Belgium since 1 January 2026; Poland during 2026; France receive-all and large issuers from 1 September 2026, smaller issuers from 1 September 2027; Germany issuing from 1 January 2027 above €800,000 turnover and from 2028 for all; Spain from October 2027; EU-wide digital reporting from 1 July 2030. These dates were read on 5 December 2026 and are to be re-checked before the financial foundations (roadmap groups L1 and L2), as the owner decided (C4). |
| Filing returns | **Out of scope**; export the figures; partner referral | Liability and local expertise |

E-invoicing is not needed for the CRM module. It becomes mandatory work the moment the invoicing module is sold in Germany, France, Belgium, Poland, Italy or Spain. The owner decided that Sweden and the EU's common e-invoicing format come first (`docs/REQUIREMENTS.md` section 14, C4).

## Consequences

- The plan includes unglamorous work before any module needs it: the money and date types (in the MVP); legal entities, exchange rates and numbering schemes (roadmap group L1) and org units (F10); the document lifecycle, gap-free numbering, period locks and the tax interface (group L2) and the audit chain (F12), immediately before the first financial module. Skipping it would force a rewrite at the first finance module.
- Tenants trading in currencies outside the ECB list enter rates by hand until a paid provider is connected.
- Posted documents cannot be "fixed" in place, which occasionally surprises users of informal tools. This is the correct behaviour for an ERP and must be explained in the product.
- Gap-free numbering serialises postings within one series (one at a time). At ERP volumes this is not noticeable; very high-volume series can use the fast mode where the law allows.
- The platform depends on outside services for sales-tax content and e-invoice networks, behind interfaces.

## When to revisit

- Before building the invoicing module: re-check every mandate date above, because several moved during 2026, and choose the e-invoicing provider then. Sweden and the EU's common format come first (C4); other countries follow as customers need them.
- If many tenants ask for filing: evaluate partner integrations for returns.
