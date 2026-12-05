# Open questions for the owner

Prepared 5 December 2026.

## Summary in plain language

The design went ahead without stopping to ask. This file lists what was **assumed** and what only the owner can **decide**. Every question has a recommended default, and the design already follows that default, so nothing is blocked. Changing an answer before the phase shown in the "decide by" column costs little; changing it later costs more.

**The three that matter most:**

1. **Where is the company legally based, and will it be the legal seller of the subscriptions?** (Question A1)
2. **How strict must "data in the EU" be for the customers you are aiming at?** (Question B1)
3. **What goes into each plan, and at what price?** In particular AI, corporate single sign-on, custom domains and dedicated databases, which each have a real monthly cost. (Question C1)

---

## Assumptions the design rests on (from Part 3 of the brief, not yet confirmed)

Please correct any that are wrong.

| # | Assumption | If it is wrong |
| --- | --- | --- |
| 1 | **Tenant size.** A typical tenant has 5 to 200 users; the largest have a few thousand. The biggest tables reach hundreds of millions of rows across the platform. | Much larger tenants would move to dedicated databases sooner; costs in `COSTS.md` scale with users. |
| 2 | **Regions.** Data is hosted in the EU by default, with a North American region available. A tenant's region is chosen at creation. Dedicated-database tenants choose their region. | Other regions (UK, Middle East, Asia) are further cells; the design allows them. |
| 3 | **Compliance targets.** GDPR from day one. Controls designed for SOC 2 Type II and ISO 27001: audit logs, access control, encryption, backups with tested restore, export and deletion per tenant. Certification itself comes later. | Industry regimes (health, payments, government) would add requirements not designed for here. |
| 4 | **Enterprise sign-in.** SSO (SAML and OIDC) and SCIM user provisioning, limited by plan. Passkeys, authenticator-app 2FA and email magic links for everyone. Each tenant sets its own policy for session length and required methods. | — Note: the design uses emailed 6-digit codes instead of emailed links, because links open outside an installed app (decision 014). |
| 5 | **AI.** The AI reads and acts only through the same permission and action layer as the user it serves. No tenant's data reaches another tenant. Usage is metered per tenant and limited by plan. The model provider is replaceable. Scope, in order: chat over the tenant's own data; actions with confirmation; help for staff when building pages and templates. | — |
| 6 | **API.** Every tenant gets an API and webhooks, since API calls are metered. The apps use the same API. | — |
| 7 | **Languages.** English first. Any language can be added from the admin app. Right-to-left is in the design system from the start. Translations cover configured labels as well as built-in text. | — |
| 8 | **Mobile.** PWA only. No native apps. | Native apps would be a separate project; the API would serve them unchanged. |
| 9 | **Accessibility.** WCAG 2.2 AA. | — |
| 10 | **Reliability and speed targets.** None were given. Proposed in decision 025: 99.9 % availability as a design target; at most 5 minutes of data loss and 1 hour to recover from ordinary failures; at most 24 hours for the loss of a region; navigation under 0.1 s for visited screens; server calls under 0.3–0.5 s. | Stricter targets cost more (a standby region roughly doubles a cell's cost). |
| 11 | **Budget and deadline.** None were given. Costs at three scales are in `COSTS.md`; phases are in `ROADMAP.md`. | — |

**Six items in the owner's original answers were blank** (numbers 4, 8, 24, 33, 34 and 35 of an earlier question list that was not available). Nothing has been inferred from them. If those questions can be found, please supply the answers (question F1).

---

## A. Company and money

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| A1 | In which country is the company established, and is it the legal seller of the subscriptions? | Decides the Stripe account's country and fees, where sales tax or VAT registrations are needed, who files returns, and whether an EU representative is required under GDPR. As legal seller the company registers and files itself; Stripe calculates the tax. Handing that to a "merchant of record" service roughly doubles the payment fees. | An EU-established company, legal seller, using Stripe Tax and an accountant for filings. | Phase 3 |
| A2 | Free trial: with or without a card? | Affects signup conversion and abuse. | 14-day trial without a card; the app becomes read-only at the end until a payment method is added. | Phase 3 |
| A3 | Non-payment rules: are the defaults right? | The brief gives "for example two weeks". | Banner for the billing contact and first email on day 0; reminders on days 3, 7 and 12; access suspended on day 14 (billing contact can still sign in to pay); data kept 30 more days; staff can override per tenant (decision 019). | Phase 3 |
| A4 | Budget for an independent human reviewer and for the compliance track (penetration test, audit tooling, legal documents). | Needed to sell to large companies; not covered by software (decision 025). | A part-time experienced engineer for periodic review from phase 4; penetration test before the first paying tenant; start the SOC 2 process in phase 8. | Phase 4 |

## B. Data location and compliance

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| B1 | How strict is "EU data"? Is it acceptable that (a) names, emails and sign-in logs are processed by the sign-in vendor in the United States, and (b) encrypted traffic is opened at the nearest edge location, which may be outside the EU? | Tenant business data stays in the EU either way. Some large EU buyers require everything in the EU. Fixing (a) means running sign-in inside the platform (more responsibility for security); fixing (b) means an Enterprise contract at the front-door vendor. | Accept both at launch and state them plainly in the data-processing agreement. Revisit when a signed customer requires otherwise. | Phase 3 (sign-in is built then) |
| B2 | Is Canadian data residency needed? | The chosen database host has no Canadian region. | No. North American tenants are hosted in the US. A tenant that requires Canada gets a dedicated database on AWS. | When first asked |
| B3 | What uptime will be promised to customers in contracts? | A promise above what the vendor chain supports creates liability. | No contractual figure at launch; publish measured uptime; offer 99.5 % after a year of data. | Phase 4 |
| B4 | Retention defaults. | Storage cost and legal duties. | Audit log 7 years; record history for the life of the record (financial documents +7 years); deleted tenant purged after 30 days; backups age out within about 90 days. Tenants can lengthen, not shorten below legal minimums. | Phase 3 |
| B5 | Must tenants approve each staff access to their data? | Trust and support speed pull in opposite directions. | Tenant admins are always notified and can see the log. Prior approval is an option on enterprise plans. | Phase 3 |
| B6 | May staff scripts be used for tenants with strict data-location requirements? | Scripts run in a vendor sandbox that executes near the caller, not in a fixed region. | Yes by default; a per-tenant switch disables scripts where a contract requires. | Phase 6 |

## C. Product and plans

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| C1 | What does each plan include, and at what price? | AI, single sign-on, custom domains and dedicated databases have real monthly costs (`COSTS.md`). | **Tier 1:** standard app, subdomain, small AI allowance on the mid-priced model. **Tier 2:** builder, workflows, API, custom domain, larger AI allowance. **Tier 3 / enterprise:** staff customization, single sign-on (one connection included; provisioning as an add-on), audit export, best AI model, optional dedicated database priced at three times its cost or more. Price points are the owner's call; any price above about $30 per tenant per month covers basic infrastructure many times over. | Phase 3 |
| C2 | Which AI model for which plan? | The best model costs about twice the mid model per answer. | Assistant: Claude Sonnet 5.5 on standard plans, Claude Opus 5.5 on upper plans; background tasks on Claude Haiku 5.5. A monthly allowance per plan, then metered or stopped. | Phase 6 |
| C3 | Is CRM confirmed as the first module? Which comes second? | Sets phases 4 and 9. | CRM first; invoicing second. | Phase 4 |
| C4 | Which countries first for invoicing? | Decides which e-invoicing formats and tax rules are built first; several mandates start in 2026–2028 (decision 024). | Decide before phase 9 and re-check the mandate dates then. | Phase 9 |
| C5 | Which languages at launch? | Translation effort. | English, plus Arabic as the right-to-left proof; others added through the translation screen with AI drafts reviewed by a native speaker. | Phase 4 |
| C6 | May tenants on tier 2 call outside systems from workflows? | Useful, but each call leaves the platform. | Yes, through allow-listed HTTP connectors on tier 2 and above. Scripts stay staff-only, as the brief says. | Phase 5 |
| C7 | How far does white-labelling go? | Custom-domain tenants may expect no platform name anywhere. | The app, emails (once their own sending domain is verified) and the welcome page carry the tenant's brand. The passkey step and the fallback email sender show the platform's name; this cannot be avoided for passkeys (decision 014). | Phase 3 |
| C8 | Do all employees of the owner's company use the admin address, or only platform staff? | Decision 011 puts the owner's company workspace inside the admin app. | All use the admin address. If ordinary employees should be kept away from it, a third "internal" build is added (described in decision 011). | Phase 3 |

## D. Technical choices that need the owner's agreement

| # | Question | Why it matters | Recommended default | Decide by |
| --- | --- | --- | --- | --- |
| D1 | Accept WorkOS as the sign-in vendor, subject to the two-day proving exercise? | Hardest vendor to leave later (decision 014). | Yes. If the exercise fails on passkeys or the hand-back to custom domains, switch to the self-run alternative before building further. | Start of phase 3 |
| D2 | Accept the named limits on custom data: 26 indexed fields per record type, indexed filters required on large types, long text not filterable? | These are the visible edges of the storage design (decision 007). | Yes. Very large tenants get a dedicated database where limits can be lifted per record type. | Phase 2 |
| D3 | Accept that changes by colleagues appear within about 15 seconds rather than instantly? | The brief says periodic checking is acceptable; instant updates are a later upgrade. | Yes. | Phase 1 |
| D4 | Accept that recovery from the loss of an entire region may take up to a day in v1? | A standby region roughly doubles infrastructure cost. | Yes for launch; offer a standby as a priced enterprise option later. | Phase 3 |
| D5 | Which real domain names? | Three are needed: the main one, a separate one for fallback email, a separate one for file downloads. | Buy all three before phase 0 ends. The main name appears in every tenant's DNS records, so it should never change. | Phase 0 |

## E. Things to confirm with vendors before relying on them

| # | Item | Default if not confirmed |
| --- | --- | --- |
| E1 | WorkOS: are the per-connection price steps applied band by band, and separately for single sign-on and provisioning? Is there an EU data region on request? Can users remove their own passkeys? | Budget at the higher interpretation; treat sign-in data as US-processed. |
| E2 | Amazon SES: approval for production sending; an increase of the 10,000-identities limit before it is needed; that the "platform-owned DNS names" arrangement for tenant domains passes its checks. | Use SES's standard DNS records. |
| E3 | Neon: more than 1,000 projects when dedicated databases approach that number; current status of its uptime commitment and private networking on the Scale plan. | Place further dedicated databases on the exit-path host. |
| E4 | Cloudflare: price of an Enterprise contract if a customer needs root domains or EU-only traffic handling. | Do not promise either. |

## F. Missing input

| # | Item |
| --- | --- |
| F1 | The six blank answers (numbers 4, 8, 24, 33, 34, 35 of the earlier question list). Please supply the questions and answers if they can be found; nothing in this design depends on a guess about them. |
