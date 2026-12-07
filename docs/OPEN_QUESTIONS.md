# Open questions for the owner

First written 5 December 2026; rewritten 7 December 2026 after the owner answered the brief's assumptions, the launch-checklist decisions and questions A1 to A4.

## Summary in plain language

This file lists only what the owner has **not** decided yet. Each question has a default. Until the owner answers, the default applies, and every other document follows it. Answered questions have moved out of this file: product answers into `docs/REQUIREMENTS.md`, launch-checklist answers into the `OWNER:` lines of `docs/DECISIONS.md`. Question numbers are kept from the first version, so other documents can still refer to them; the gaps in the numbering are the answered questions.

"Decide by" names the point where an answer becomes expensive to change. Three kinds of numbers appear: question numbers here are a letter from B to E and a number (B1, D6); work groups of `docs/plan/ROADMAP.md` are S, F, L, M or V and a number (S7, F18, L1); items of the launch checklist `docs/HUMAN_TODO.md` are two numbers (item 4.1).

**The three that matter most now:**

1. **D6. Should tenant addresses live on a separate domain name?** Only cheap to change before the first tenant goes live.
2. **C1. What does each plan include, and at what price?** Needed to set up Stripe for launch.
3. **D5. Which real domain names?** Needed for the first deployment.

Also before launch: C7, D3 and D9. Before the first paying customer: B1, B4 and B5. The launch checklist asks them in this order (`docs/HUMAN_TODO.md`, section 0).

---

## B. Data location and compliance

| # | Question | Why it matters | Default until answered | Decide by |
| --- | --- | --- | --- | --- |
| B1 | How strict is "EU data"? Tenant business data and sign-in data stay in Frankfurt. Is it acceptable that (a) encrypted traffic is opened at the hosting provider's nearest edge location, which may be outside the EU, and (b) some services (email sending, payments, and the AI provider for AI chat until AI calls are routed inside the EU, roadmap F13; error reports stay in Sentry's EU region) process limited personal data outside the EU under their data-processing agreements? | Some large EU buyers require everything inside the EU. | Accept both and say so plainly in the privacy notice and data-processing agreement. Revisit when a signed customer requires otherwise. | Before the first paying customer |
| B2 | Is Canadian data residency needed? | The database host has no Canadian region. | No. North American tenants are hosted in the US. A tenant that requires Canada gets a dedicated database at a provider with a Canadian region. | When first asked (S6, S7) |
| B3 | What uptime is promised in contracts? | The design target is 99.9 % (`docs/REQUIREMENTS.md` section 8). A contractual promise creates liability. | No contractual figure at launch. Publish the measured uptime, and offer a written commitment once a year of measurements shows the target holds. | Before the first enterprise contract |
| B4 | Retention defaults for tenants that **close their account** (non-payment never deletes data, see `docs/REQUIREMENTS.md` section 9). | Storage cost and legal duties. | Audit log 7 years; record history for the life of the record (financial documents at least 7 years); a closed account is deleted 30 days after closing; deleted data leaves the last backup after about four months. Tenants can lengthen these, not shorten them below legal minimums. | Before the first paying customer (privacy notice); built in S5 |
| B5 | Must tenants approve each staff access to their data? | Trust and support speed pull in opposite directions. | Tenant admins are always notified and can see the log. Prior approval is an option on enterprise plans. | Before the first paying customer |
| B6 | May staff scripts run for tenants with strict data-location requirements? | Scripts run in a separate sandbox that may execute near the caller, not in a fixed region. | Yes by default; a per-tenant switch disables scripts where a contract requires. | When scripts are built (F18) |

## C. Product and plans

| # | Question | Why it matters | Default until answered | Decide by |
| --- | --- | --- | --- | --- |
| C1 | Which plans exist, what does each include, and at what price? | Stripe needs a price before launch. AI, single sign-on, custom domains and dedicated databases have real monthly costs (`docs/plan/COSTS.md`). Already decided: the public API and webhooks, and single sign-on with automatic user provisioning, belong to higher plans; the launch plan includes all six extras built for tenants. | **At launch:** one paid plan, priced per seat, with the builder and all six tenant extras (`docs/DECISIONS.md`, `OWNER:` lines). **Later, matching the tiers:** tier 1 standard app; tier 2 adds the builder, workflows and custom domain; tier 3 / enterprise adds the public API and webhooks, single sign-on and provisioning, audit export, the best AI model and an optional dedicated database priced at three times its cost or more. Price points are the owner's call. | Before launch (launch price); before F6, F12 or F16 (more plans) |
| C2 | Which AI model for which plan? | The best model costs about twice the mid model per answer. | Claude Sonnet 5.5 for the AI chat on the launch plan; Claude Opus 5.5 reserved for upper plans once they exist; Claude Haiku 5.5 for background tasks. A monthly allowance per plan, then metered or stopped. | Before AI chat is switched on (`AI_MODEL`, `docs/HUMAN_TODO.md` item 5.5) |
| C4 | Which countries first for invoicing? | Decides which e-invoicing formats and tax rules are built first; several mandates start in 2026 to 2028 (`docs/plan/decisions/024-erp-core-primitives.md`). | Sweden and the EU's common e-invoicing format first; re-check the mandate dates then. | Before the financial foundations (roadmap groups L1 and L2) |
| C6 | May tenants on tier 2 call outside systems from workflows? | Useful, but each call leaves the platform. | Yes, through allow-listed connectors on tier 2 and above. Scripts stay staff-only. | F5, F8 |
| C7 | How far does white-labelling go? | Custom-domain tenants may expect no platform name anywhere. | The app, the sign-in page on the tenant's own address (logo and colours, as built, SPEC R5), emails (once the tenant's own sending domain is verified) and the welcome page carry the tenant's brand. A small platform name stays on screens where people type credentials, so users can tell a real sign-in page from a fake one, and on the fallback email sender. Passkey prompts always show the platform's domain; that cannot be avoided (`docs/plan/decisions/014-sign-in-sessions-and-identity.md`). | Before launch |
| C9 | What happens to the workspace and data of a free trial that ends without payment? Non-payment by a paying customer never deletes data (`docs/REQUIREMENTS.md` section 9), but a trial never paid. | Abandoned trials would otherwise be kept forever. | Read-only for 30 days after the trial ends, then closed, then deleted under the retention rule for closed accounts (B4). Staff can extend. | Before the first trial is offered (F16) |

## D. Technical choices that need the owner's agreement

| # | Question | Why it matters | Default until answered | Decide by |
| --- | --- | --- | --- | --- |
| D2 | Accept that one very large record type (about 1 to 5 million records in one tenant) is moved by staff to its own table, and that until then filters on such a type must use indexed fields? | These are the visible edges of the record storage (`docs/contracts/records.md`, roadmap S1 and S10). | Yes. The shared index table for filtered fields is being added before launch (`docs/DECISIONS.md`, `OWNER:` lines). | S1 |
| D3 | Accept that changes by colleagues appear within about 30 seconds at launch (the app checks every 30 seconds and when its window comes back into focus, SPEC R24), and within about 15 seconds once the change feed (S3) is built, rather than instantly? | The requirements allow periodic checking (`docs/REQUIREMENTS.md` section 8). Instant updates need more than the change feed. | Yes. | Before launch |
| D4 | Does the "back online within 4 hours" target also cover the loss of a whole hosting region? | Recovering a whole region within 4 hours needs a standby copy in a second region, which roughly doubles the cost of the databases it covers. | No, for launch: 4 hours for ordinary failures; up to a day for the loss of a whole region, rehearsed before the first enterprise contract. A standby region becomes a priced enterprise option. | Before the first enterprise contract |
| D5 | Which real domain names? | Three are needed: the main one, a separate one for fallback email, a separate one for file downloads (plus one more if D6 is yes). | Buy them before the first deployment (`docs/HUMAN_TODO.md` item 4.1). The main name appears in every tenant's DNS records, so it should never change. | Before launch |
| D6 | **Should tenant addresses live on a separate domain name** (for example `acme.<domain>-apps.com`) instead of under the main one (`acme.<domain>`)? | Browsers treat all addresses under one registered name as related, so every tenant's address is a sibling of the sign-in and staff addresses. The design reduces the risks but cannot remove them (`docs/plan/decisions/015-hostnames-custom-domains-tls.md`). The build uses one domain for everything; a separate tenant domain is a small change now, and changing it after launch changes every tenant's address. | Recommended: a separate name for tenant subdomains. Until answered, the build keeps one domain. | **Before launch** |
| D8 | Accept that the staff console's own screens (tenants, billing, operations) are hand-built, not configurable? | The requirements ask for the admin app itself to be configurable. The owner's company workspace and all client apps are configurable; the console is not. | Yes, until the staff-only workspace is built (F18). | F18 |
| D9 | Accept the departures from the requirements listed in `docs/plan/RISKS.md` ("Requirements that cannot be met exactly as written"), and that the North American region (`docs/REQUIREMENTS.md` section 3) is built when the first customer who needs it signs (roadmap S7), not before launch? | Each row of that table is a place where the requirements, read literally, cannot be met or are not met at launch, with what is offered instead. | Yes to every row as written; launch with the EU region only. | Before launch |

## E. Things to confirm with vendors before relying on them

The platform keeps the stack the MVP was built on (`docs/plan/STACK.md`). These checks come before the work that depends on them.

| # | Item | Default if not confirmed | Before |
| --- | --- | --- | --- |
| E1 | The sign-in library (Better Auth): passkeys, Google and Microsoft sign-in, company single sign-on (SAML and OIDC) and SCIM provisioning at the quality enterprise buyers expect. | A hosted sign-in vendor (WorkOS) behind the existing sign-in adapter for single sign-on and provisioning only. | F11, F12 |
| E2 | The email provider (Resend): sending from thousands of tenant domains with each tenant's reputation kept apart. Checked 7 December 2026: the Scale plan holds 1,000 domains, plus $20 a month per 100 more (`docs/plan/COSTS.md`); still to confirm: reputation isolation per domain. | Amazon SES behind the existing `sendEmail` adapter. | F15 |
| E3 | The database host (Neon): more than 1,000 projects when dedicated databases approach that number. Checked 7 December 2026: the Scale plan commits to 99.95 % uptime, and US regions exist (`docs/plan/STACK.md`). | Place further dedicated databases at another PostgreSQL host. | S6, S7 |
| E4 | The hosting provider (Vercel): whether traffic can be kept inside the EU (B1). Checked 7 December 2026: the Pro plan runs the every-minute cron, and a project takes up to 100,000 custom domains (a soft limit) (`docs/plan/STACK.md`). | Put a front door (for example Cloudflare) in front of the hosting provider. | When a customer requires EU-only traffic (B1) |
| E5 | The AI provider: can prompts and answers be excluded from retention entirely ("zero data retention") on the plan used? Checked 7 December 2026: it is arranged through Anthropic's sales team, content flagged by its safety systems may be kept up to 2 years, and requests are not processed inside the EU (`docs/plan/STACK.md`). | Assume the standard retention period and say so in the data-processing agreement. | Before AI chat is switched on |
