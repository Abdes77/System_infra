# Open questions for the owner

Prepared 5 December 2026; revised the same day after the independent review (`decisions/027-independent-review.md`).

## Summary in plain language

The design went ahead without stopping to ask. This file lists what was **assumed** and what only the owner can **decide**. Every question has a recommended default, and the design already follows that default (with one exception, question D6, which is marked), so nothing is blocked. Changing an answer before the phase shown in the "decide by" column costs little; changing it later costs more.

**The three that matter most:**

1. **Where is the company legally based, and will it be the legal seller of the subscriptions?** (Question A1)
2. **How strict must "data in the EU" be for the customers you are aiming at?** This now has to be answered in phase 0, because it decides the sign-in vendor before anything is built on it. (Question B1)
3. **What goes into each plan, and at what price?** In particular AI, corporate single sign-on, custom domains and dedicated databases, which each have a real monthly cost. (Question C1)

Two further questions were raised by the independent review and are worth an early look: the order of work, with the visual builder after the first revenue (D7), and whether tenant addresses should live on a separate domain name (D6).

---

## Assumptions the design rests on (from Part 3 of the brief, not yet confirmed)

Please correct any that are wrong.

| # | Assumption | If it is wrong, or how the design departs from it |
| --- | --- | --- |
| 1 | **Tenant size.** A typical tenant has 5 to 200 users; the largest have a few thousand. The biggest tables reach hundreds of millions of rows across the platform. | Much larger tenants would move to dedicated databases sooner; costs in `COSTS.md` scale with users. |
| 2 | **Regions.** Data is hosted in the EU by default, with a North American region available. A tenant's region is chosen at creation. Dedicated-database tenants choose their region. | Other regions (UK, Middle East, Asia) are further regions of the same kind; the design allows them. Not everything is in the EU: see question B1. |
| 3 | **Compliance targets.** GDPR from day one. Controls designed for SOC 2 Type II and ISO 27001: audit logs, access control, encryption, backups with tested restore, export and deletion per tenant. Certification itself comes later. | Industry regimes (health, payments, government) would add requirements not designed for here. |
| 4 | **Enterprise sign-in.** SSO (SAML and OIDC) and SCIM user provisioning, limited by plan. Passkeys, authenticator-app 2FA and email magic links for everyone. Each tenant sets its own policy for session length and required methods. | Two departures. The design uses emailed 6-digit codes instead of emailed links, because links open outside an installed app. And password strength is one platform-wide rule (decision 014). |
| 5 | **AI.** The AI reads and acts only through the same permission and action layer as the user it serves. No tenant's data reaches another tenant. Usage is metered per tenant and limited by plan. The model provider is replaceable. Scope, in order: chat over the tenant's own data; actions with confirmation; help for staff when building pages and templates. | — |
| 6 | **API.** Every tenant gets an API and webhooks, since API calls are metered. The apps use the same API. | Held on every plan, within plan limits. API keys arrive with the first sellable product (roadmap phase 4), webhooks one phase later. |
| 7 | **Languages.** English first. Any language can be added from the admin app. Right-to-left is in the design system from the start. Translations cover configured labels as well as built-in text. | Until the builder exists (phase 5), a language is added as a translation file written by Claude Code, not from a screen (decision 028). |
| 8 | **Mobile.** PWA only. No native apps. | Native apps would be a separate project; the API would serve them unchanged. |
| 9 | **Accessibility.** WCAG 2.2 AA. | — |
| 10 | **Reliability and speed targets.** None were given. Proposed in decision 025: 99.5 % availability as the design target at launch (99.9 % as a later goal); at most 5 minutes of data loss and 1 hour to recover from ordinary failures; 24 hours for the loss of a region, as a target still to be proven; navigation under 0.1 s for visited screens; server calls under 0.3–0.5 s. | Stricter targets cost more (a standby region roughly doubles the cost of the databases covered). |
| 11 | **Budget and deadline.** None were given. Costs at three scales are in `COSTS.md`; phases are in `ROADMAP.md`, with the first sellable product expected after roughly 9 to 15 months. | If there is a deadline or a budget ceiling, the cut list at the end of `ROADMAP.md` applies. |

**Six items in the owner's original answers were blank** (numbers 4, 8, 24, 33, 34 and 35 of an earlier question list that was not available). Nothing has been inferred from them. If those questions can be found, please supply the answers (question F1).

---

## A. Company and money

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| A1 | In which country is the company established, and is it the legal seller of the subscriptions? | Decides the Stripe account's country and fees, where sales tax or VAT registrations are needed, who files returns, and whether an EU representative is required under GDPR. As legal seller the company registers and files itself; Stripe calculates the tax. Handing that to a "merchant of record" service roughly doubles the payment fees. | An EU-established company, legal seller, using Stripe Tax and an accountant for filings. | Phase 3 |
| A2 | Free trial: with or without a card? | Affects signup conversion and abuse. | 14-day trial without a card. During the trial: no email to outside recipients, no custom domain, reduced allowances. At the end the app becomes read-only for 30 days until a payment method is added. The alternative, a card at signup, reduces abuse further and reduces signups. | Phase 3 |
| A3 | Non-payment rules: are the defaults right? | The brief gives "for example two weeks". | Banner for the billing contact and first email on day 0; reminders on days 3, 7 and 12; access suspended on day 14 (billing contact can still sign in to pay); data kept 30 more days, then closed and deleted; staff can override per tenant (decision 019). | Phase 3 |
| A4 | Budget for human security review and for the compliance track (penetration test, audit tooling, legal documents). | Nobody reads the code. An experienced human looking at the three most dangerous areas is the main protection that software checks cannot give (decision 026, `COSTS.md`). | A few days of a security engineer at the end of phase 1; a penetration test and second review before the first paying tenant; a standing reviewer for changes to isolation, sign-in and permissions from then on; the SOC 2 process in phase 8. | Phase 0 (to book the first review) |

## B. Data location and compliance

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| B1 | How strict is "EU data"? Is it acceptable that (a) names, emails and sign-in logs are processed by the sign-in vendor in the United States, and (b) encrypted traffic is opened at the nearest edge location, which may be outside the EU? | Tenant business data stays in the EU either way. Some large EU buyers require everything in the EU. Fixing (a) means running sign-in inside the platform (more responsibility for security); fixing (b) means an Enterprise contract at the front-door vendor. | Accept both at launch and state them plainly in the data-processing agreement. Revisit when a signed customer requires otherwise. | **Phase 0** (the sign-in vendor is proven and built on from phase 1) |
| B2 | Is Canadian data residency needed? | The chosen database host has no Canadian region. | No. North American tenants are hosted in the US. A tenant that requires Canada gets a dedicated database on AWS. | When first asked |
| B3 | What uptime will be promised to customers in contracts? | A promise above what the vendor chain supports creates liability. | No contractual figure at launch; publish measured uptime; offer 99.5 % after a year of data. | Phase 4 |
| B4 | Retention defaults. | Storage cost and legal duties. | As listed in `DATA_MODEL.md` section 8: audit log 7 years; record history for the life of the record (financial documents at least 7 years); closed tenant deleted after 30 days; deleted data leaves the last backup after about four months. Tenants can lengthen, not shorten below legal minimums. | Phase 3 |
| B5 | Must tenants approve each staff access to their data? | Trust and support speed pull in opposite directions. | Tenant admins are always notified and can see the log. Prior approval is an option on enterprise plans. | Phase 3 |
| B6 | May staff scripts be used for tenants with strict data-location requirements? | Scripts run in a vendor sandbox that executes near the caller, not in a fixed region. | Yes by default; a per-tenant switch disables scripts where a contract requires. | When scripts are built (phase 8) |

## C. Product and plans

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| C1 | What does each plan include, and at what price? | AI, single sign-on, custom domains and dedicated databases have real monthly costs (`COSTS.md`). | **Tier 1:** standard app, subdomain, API within limits, small AI allowance on the mid-priced model. **Tier 2:** builder, workflows, higher API and webhook limits, custom domain, larger AI allowance. **Tier 3 / enterprise:** staff customization, single sign-on (one connection included; provisioning as an add-on), audit export, best AI model, optional dedicated database priced at three times its cost or more. Price points are the owner's call; any price above about $30 per tenant per month covers basic infrastructure many times over, but not the people-and-compliance costs on its own. | Phase 3 |
| C2 | Which AI model for which plan? | The best model costs about twice the mid model per answer, and the cost per answer is uncertain by a factor of four. | Assistant: Claude Sonnet 5.5 on standard plans, Claude Opus 5.5 on upper plans; background tasks on Claude Haiku 5.5. A monthly allowance per plan, then metered or stopped. | Phase 6 |
| C3 | Is CRM confirmed as the first module? Which comes second? | Sets phases 4 and 9. | CRM first; invoicing second. | Phase 4 |
| C4 | Which countries first for invoicing? | Decides which e-invoicing formats and tax rules are built first; several mandates start in 2026–2028 (decision 024). | Decide before phase 9 and re-check the mandate dates then. | Phase 9 |
| C5 | Which languages at launch? | Translation effort. | English, plus Arabic as the right-to-left proof. Until the translation screen exists (phase 5), further languages are added as files; AI-drafted translations are marked as such until a native speaker has reviewed them. | Phase 4 |
| C6 | May tenants on tier 2 call outside systems from workflows? | Useful, but each call leaves the platform. | Yes, through allow-listed HTTP connectors on tier 2 and above. Scripts stay staff-only, as the brief says. | Phase 6 |
| C7 | How far does white-labelling go? | Custom-domain tenants may expect no platform name anywhere. | The app, emails (once their own sending domain is verified) and the welcome page carry the tenant's brand. **The screens where people type credentials show the platform's name, for every sign-in method,** and so does the fallback email sender. For passkeys this cannot be avoided. For the other methods it is a choice for safety (decision 014); tenant-branded screens for those can be built later if customers ask and after a security review. | Phase 3 |
| C8 | Do all employees of the owner's company use the admin address, or only platform staff? | Decision 011 puts the owner's company workspace inside the admin app. | All use the admin address. If ordinary employees should be kept away from it, a third "internal" build is added (described in decision 011). | Phase 3 |

## D. Technical choices that need the owner's agreement

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| D1 | Accept WorkOS as the sign-in vendor, subject to the proving exercise? | Hardest vendor to leave later (decision 014). | Yes. If the exercise fails on passkeys, the hand-back to custom domains or the takeover tests, switch to the self-run alternative before building further. | Phase 0 |
| D2 | Accept the named limits on custom data: 26 indexed fields per record type; indexed filters required on large types; long text not filterable; about one to five million rows of one type per tenant before staff move it to its own table? | These are the visible edges of the storage design (decision 007). | Yes. The figures are replaced by measurements at the end of phase 1. | Phase 1 |
| D3 | Accept that changes by colleagues appear within about 15 seconds rather than instantly, and that a returning user waits for one short server call before saved data appears? | The first is allowed by the brief. The second is the price of encrypting what is saved on the device. | Yes to both. | Phase 1 |
| D4 | Accept that recovery from the loss of an entire region may take a day in v1, and that even this is unproven until rehearsed? | A standby region roughly doubles the cost of the databases covered. | Yes for launch; rehearse before the first enterprise contract; offer a standby as a priced enterprise option later. | Phase 3 |
| D5 | Which real domain names? | Three are needed: the main one, a separate one for fallback email, a separate one for file downloads. | Buy all three before phase 0 ends. The main name appears in every tenant's DNS records, so it should never change. | Phase 0 |
| D6 | **Should tenant addresses live on a separate domain name** (for example `acme.mydomain-apps.com`) instead of under the main one (`acme.mydomain.com`)? | Browsers treat all addresses under one registered name as related. With the brief's scheme, every tenant's address is a sibling of the sign-in and staff addresses. The design reduces the resulting risks (decision 015) but cannot remove them. Many platforms use a separate name for this reason. | **This is the one place where the recommendation differs from what the design does.** Recommended: a separate name for tenant subdomains. The design follows the brief (`acme.mydomain.com`) because the brief fixed the address scheme. Changing it later means every tenant's address changes. | Phase 0 |
| D7 | Accept the order of work: a standard, sellable CRM first, built from configuration files written by Claude Code, and the visual builder afterwards? | The brief describes staff building pages block by block in the admin app. Building that screen first would push the first revenue out by several months. | Yes. Tier 1 customers never see a builder. Staff (through Claude Code) can still change any tenant's app at any time; it is only the point-and-click screen that waits. | Phase 2 |
| D8 | Accept that the staff console's own screens (tenants, billing, operations) are hand-built, not configurable, in v1? | The brief asks for the admin app itself to be configurable. | Yes. The owner's company workspace and all client apps are configurable; the console is not (decision 011). | Phase 3 |

## E. Things to confirm with vendors before relying on them (roadmap phase 0)

| # | Item | Default if not confirmed |
| --- | --- | --- |
| E1 | WorkOS: are the per-connection price steps applied band by band, and separately for single sign-on and provisioning? Is there an EU data region on request? Can users remove their own passkeys? Can return addresses be registered by API (which would allow a simpler design, decision 014)? Is the branded sign-in address priced per address? | Budget at the higher interpretation; treat sign-in data as US-processed; keep the sign-in service in the middle. |
| E2 | Amazon SES: approval for production sending; an increase of the 10,000-identities limit before it is needed; that the "platform-owned DNS names" arrangement for tenant domains passes its checks. | Use SES's standard DNS records. |
| E3 | Neon: more than 1,000 projects when dedicated databases approach that number; current status of its uptime commitment; private networking between its Scale plan and the servers. | Place further dedicated databases on the exit-path host; budget public data-transfer prices. |
| E4 | Cloudflare: price of an Enterprise contract if a customer needs root domains or EU-only traffic handling. | Do not promise either. |
| E5 | AI providers (Anthropic directly and through AWS for the EU): can prompts and answers be excluded from retention entirely ("zero data retention") on the plan used? | Assume the standard retention period and say so in the data-processing agreement. |

## F. Missing input

| # | Item |
| --- | --- |
| F1 | The six blank answers (numbers 4, 8, 24, 33, 34, 35 of the earlier question list). Please supply the questions and answers if they can be found; nothing in this design depends on a guess about them. |
