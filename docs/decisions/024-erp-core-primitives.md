# 024. ERP primitives that belong in the core

- **Status:** accepted, 5 December 2026
- **Reversibility:** hard. These are the foundations every later module stands on; retrofitting them under live financial data is the expensive path.
- **Covers:** Part 4 point 8 of the brief; the tax layer; numbering; period locking; the audit trail for financial documents.

## In plain language

Business modules (CRM, invoicing, inventory, accounting) come later, but a few things cut across all of them and are very hard to add afterwards. Those are built into the core. The rule used to decide: **something is core if more than one future module needs it, and if getting it wrong would corrupt money, legal documents or history.** Everything else waits for the module that needs it.

One requirement cannot be met literally and is stated here plainly: **"tax modules that handle everything for the tenant" is not achievable by any ERP on its own.** The platform will calculate tax, produce legally valid invoices, transmit e-invoices and prepare the figures for returns. Registering with tax authorities and filing returns remain the tenant's (or their accountant's or a connected service's) responsibility.

## Decision

### In the core

| Primitive | What it is | Why core |
| --- | --- | --- |
| **Legal entities** | Several companies inside one tenant, each with its own base currency, tax registrations, fiscal calendar and numbering | Every financial record belongs to exactly one. Adding the column later means rewriting every table and report. |
| **Org units** | Tree of branches, departments, teams and warehouses | Drives permissions (decision 012) and reporting scope in every module. |
| **Currencies and exchange rates** | A money type (exact decimal + currency), rate tables by date and rate type, conversion functions for formulas and reports; rates fed from the European Central Bank's reference rates with manual override | Multi-currency cannot be bolted onto amounts stored as plain numbers. |
| **Numbering sequences** | Configurable patterns (prefix, year, entity, branch, padding, reset rule) in two modes: *fast* (gaps possible) and *gap-free* (the next number is taken inside the posting transaction under a lock on the counter) | EU law requires invoices to carry "a sequential number, based on one or more series" (VAT Directive Art. 226(2)); France and Spain require continuity within a series. Germany requires uniqueness only. Gap-free is the default for fiscal documents. |
| **Document lifecycle** | Draft → posted → cancelled or reversed. A posted document is immutable: corrections are made by a reversing document, never by editing or deleting. Drafts have no legal number. | The basis of trustworthy accounts and of the audit trail. Enforced by the database, not only by the application. |
| **Period locking** | Fiscal periods per legal entity; a locked period rejects any posting dated inside it, per ledger area | Closing the books must be a guarantee. |
| **Immutable audit trail** | Append-only history of every change to every record, plus a tamper-evident log of security events (each entry carries a hash of the previous one) | Required for financial integrity and for SOC 2 / ISO 27001 evidence. |
| **Tax layer (interface + built-in basics)** | One interface: given a document's lines, parties and places, return tax codes, rates, amounts and legal mentions. Built-in provider: tenant-maintained tax codes and rates with country starter sets, EU VAT rules (domestic, intra-EU reverse charge, exports), VAT-number validation against the EU's VIES service with caching | Every commercial document needs it; the interface is what lets outside tax services plug in later. |
| **Document rendering** | Print templates rendered to PDF; the rendered file of a posted document is stored with its hash and never regenerated | Legal documents must be reproducible exactly as issued. |
| **Attachments, comments, activity** | Files, discussion and a timeline on any record | Needed by every module. |
| **Import and export** | CSV and spreadsheet import with validation and dry-run; audited export | Needed for onboarding in every module. |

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
| E-invoice creation and delivery (Peppol, national platforms) | **Buy** network access through one provider API (Invopop: from €500/month plus usage, 30+ countries, https://www.invopop.com/pricing ; Storecove: quote, 31 countries, https://www.storecove.com/); **build** the invoice data model on the European standard EN 16931 so any provider can be fed | Mandates are arriving and shifting: Belgium since 1 January 2026; Poland during 2026; France receive-all and large issuers from 1 September 2026, smaller issuers from 1 September 2027; Germany issuing from 1 January 2027 above €800,000 turnover and from 2028 for all; Spain from October 2027; EU-wide digital reporting from 1 July 2030. Sources in `STACK.md`. |
| Filing returns | **Out of scope**; export the figures; partner referral | Liability and local expertise |

E-invoicing is not needed for the CRM module. It becomes mandatory work the moment the invoicing module is sold in Germany, France, Belgium, Poland, Italy or Spain.

## Consequences

- The core phases include unglamorous work (legal entities, money type, numbering, period locks) before any module needs them. Skipping it would force a rewrite at the first finance module.
- Posted documents cannot be "fixed" in place, which occasionally surprises users of informal tools. This is the correct behaviour for an ERP and must be explained in the product.
- Gap-free numbering serialises postings within one series (one at a time). At ERP volumes this is not noticeable; very high-volume series can use the fast mode where the law allows.
- The platform depends on outside services for sales-tax content and e-invoice networks, behind interfaces.

## When to revisit

- Before building the invoicing module: re-check every mandate date above, because several moved during 2026, and choose the e-invoicing provider then.
- If many tenants ask for filing: evaluate partner integrations for returns.
