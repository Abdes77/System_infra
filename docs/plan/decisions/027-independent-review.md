# 027. Independent review: what it found, what was changed, what was left

**Status (7 December 2026): Superseded in part; kept unchanged below as the record of the review of 5 December 2026.** The review looked at the first plan documents before anything was built; the MVP was then built from `docs/SPEC.md`. Recommendations overtaken by the owner's decisions of 7 December 2026 (`docs/REQUIREMENTS.md`; `docs/DECISIONS.md`, `OWNER:` lines):

1. **Human review.** The reviewer's first demand and the answer recorded here (two paid reviews by a human security engineer, at the end of phase 1 and before launch; a penetration test; a standing part-time reviewer; and the advice under "What this review does not cover" that a human engineer re-read decisions 006, 012, 013 and 014) are replaced: there is no human developer, security engineer, standing reviewer or paid penetration test. Review is done by independent Claude review agents that have not seen the work, the automated isolation and permission tests and the threat model (`docs/REQUIREMENTS.md` sections 1 and 12). The first limit this record names, that author and reviewer are both AI, therefore remains, and the owner accepts it. An external auditor is needed only if certification is pursued.
2. **Availability** (finding 39): the target is 99.9 %, at most 5 minutes of data lost, back within 4 hours, not 99.5 %; the loss of a whole region is open question D4.
3. **Trials** (finding 21): normal signup takes a card; free trials are offered sometimes, by staff.
4. **API keys and webhooks on every plan** (finding 22): on higher plans only.
5. **The owner's company in the admin app** (finding 45, whose first point cites open question C8; C8 was answered and removed, `docs/REQUIREMENTS.md` sections 1 and 4.1): it is tenant number one in the client app, with a `staff` entitlement, so its employees do not load the admin app, and each of its roles can have its own app.

Also overtaken by events: the phased roadmap and its estimates (findings 5, 23 and 30, the phase-1 exit conditions, "9 to 15 months"), because the MVP was built in about 36 hours of unattended building and what is left is the groups of `docs/plan/ROADMAP.md`; and the vendors the findings were answered with (Cloudflare at the edge, Render, WorkOS behind a central sign-in service, AWS for email, files and EU-hosted AI), because the platform keeps the MVP's stack (Vercel, Neon, Better Auth, Resend, Stripe with Stripe Tax, Sentry). Open question E1 now asks whether Better Auth covers passkeys, Google and Microsoft sign-in, company single sign-on and provisioning well enough (WorkOS being the fallback for the last two), not about WorkOS's return addresses (finding 2). The cost figures under "Consequences" are those of the first plan; current ones are in `docs/plan/COSTS.md`. Still current: finding 40, a separate domain name for tenant addresses, is open question D6. Some fixes recorded below describe the first plan, not what was built: the admin server with no tenant credential and staff access by signed grants (finding 14) are roadmap group F12, with S7, because today `erp_admin` reaches tenant tables one tenant at a time (`docs/ARCHITECTURE.md` section 3); search keeps hidden fields in its index and tests every match again on the fields the reader may see (finding 4; decision 012); the six-month rule (finding 34) gave way to the pins check, `pnpm check`; and the login that bypasses the tenant wall and the hourly production check (finding 36) are not built (decision 006; S8).

**Reading this record today.** Phase numbers refer to the retired roadmap: phases 0 to 4 were built in the MVP, with leftovers in roadmap groups F9, F10 and F16; phase 5 in part, the rest in F9, F10 and F14; phase 6 is F13, F8 and F6; phase 7 is the financial foundations, L1 and L2; phase 8 is F11, F12, F18 and the S groups; phase 9 is the business modules, M1 to M5. Documents named without a folder are now in `docs/plan/` (its `ROADMAP.md` is the new roadmap, not the phased one cited here), except `OPEN_QUESTIONS.md`, which is `docs/OPEN_QUESTIONS.md`. "The brief" is now `docs/REQUIREMENTS.md`.

- **Status:** completed, 5 December 2026. The review was run on the first complete draft of the documents (decisions 001–026 and the seven top-level documents). Every document was then revised; this record describes the result.
- **Reversibility:** not applicable. This is a record of a review, not a choice of technology.
- **Covers:** Part 1, rule 6 of the brief: "have a separate subagent that has not seen your reasoning review the documents as a sceptical senior engineer … Fix what it finds, and list what you chose not to fix and why."

## In plain language

A second AI reviewer, which had seen none of the reasoning behind the first draft, was given the brief and the finished documents and asked to attack them. It returned **46 findings: 5 critical, 14 high, 22 medium and 5 low.** Its verdict on the first draft was blunt: **"No. I would not let this be built as specified."**

It also said the core ideas were sound: every row labelled with its tenant, the database itself enforcing the wall between tenants, one engine for all record types, templates pinned to versions, and sign-in, payments and email bought instead of built. What it rejected were the claims built on top: the first draft said things were safe "by construction", "instant" or "always safe" where its own details showed gaps.

The documents were revised the same day. In summary:

- **32 findings were fixed** as the reviewer proposed, or in an equivalent way.
- **11 were fixed in part.** The dangerous part of each was removed; something the reviewer wanted is still missing, was done differently or is still unproven. Each is explained below.
- **3 were deliberately not changed.** The reasons are in the section "What was chosen not to fix, and why".

Three limits apply to this whole exercise and the owner should keep them in mind:

1. **The reviewer was an AI, not a person.** It shares blind spots with the AI that wrote the documents. It is a useful second pair of eyes; it is not a substitute for the paid human security reviews now scheduled at the end of roadmap phases 1 and 4.
2. **The fixes were made by the author, and have not themselves been reviewed** by a second independent reviewer. The sign-in design (decision 014), which was rewritten from scratch, is the part that most needs fresh eyes.
3. **A review of documents proves nothing about speed or scale.** Several findings could only be answered by "this will be measured in phase 1". Those measurements are now listed as conditions for leaving phase 1 (`ROADMAP.md`).

## How the review was run

- **Who:** a separate AI session started with a blank memory. It received the brief and every document in `docs/`, read all of them in full, and was told to act as a sceptical senior engineer. It was not given the research notes, the discarded options or any explanation from the author. It changed no files and did no research of its own.
- **What it was asked.** The four questions the brief requires, plus two the author added:
  - **A.** Where does this break at 5,000 tenants?
  - **B.** Where could one tenant see another tenant's data?
  - **C.** Which requirement in Part 2 of the brief is not actually met?
  - **D.** What is over-engineered for a solo builder?
  - **E.** (added) Where do the documents contradict each other?
  - **F.** (added) Are the cost figures and the schedule believable?
- **What it returned:** for each finding a title, a severity, the question it answers, the place in the documents, what is wrong and a proposed change; then a ten-line verdict.

### The reviewer's three demands

1. A **human security engineer** reviews the database logins, the sign-in flow, identity linking and the permission "side doors" before the product depends on them.
2. **Cut version 1**: fewer configuration layers, no staff scripts, no configurable admin console, simpler deployment, and an honest plan.
3. **Measure before promising**: test the real workload of the shared record table, what one save writes, the change feed, and moving and restoring a tenant at 50 GB, and rewrite the affected decisions from the measurements.

All three were accepted. The first became two paid human reviews (end of phase 1, and before the first paying tenant in phase 4). The second was accepted for everything except scripts, which were postponed instead of removed (see finding 31). The third became the phase-1 exit conditions in `ROADMAP.md`.

---

## The findings and what was done

"Where" names the decision records that now carry the fix. Technical terms are explained in the glossary at the top of `ARCHITECTURE.md`.

### Critical (5)

| # | What the reviewer found | Outcome | What changed | Where |
| --- | --- | --- | --- | --- |
| 1 | **Background work could not run under the stated isolation rules.** The first draft gave the background worker a login that can only see one tenant at a time, yet the worker has to find pending work across all tenants. In practice it would have been given a login that bypasses the wall. The job queue's own tables held every tenant's data unprotected, and no test covered background work. | **Fixed** | A fourth database login, `app_dispatch`, can see only *that* work is pending (identifiers and times), never business data. Jobs carry identifiers only, and each job then runs as the tenant-locked login. Usage figures are pushed to the control plane through an authenticated call, not a database credential. Isolation tests now run every job handler and maintenance tool against trap tenants. | 006, 016, 019, 026 |
| 2 | **The sign-in design was a home-made security protocol.** The hand-back from the central sign-in page to a tenant's address was the platform's own invention, with gaps: no stated protection against a stolen hand-back code, no rule for which return addresses are allowed, silent sign-in on shared computers, and contradictions about cookies and tokens. | **Fixed in part** | Rewritten. The hand-back now uses the standard industry protocol (OAuth 2.0 authorization code with PKCE) through an OpenID-certified open-source library, with an exact allow-list of return addresses. Central sessions are short; there is no silent sign-in into a tenant the person has not accepted; apps hold only cookies that scripts cannot read. An eight-item proving exercise moved to phase 0 and a human review was added. *Still open:* see "not fixed" below. | 014, 003, 015 |
| 3 | **One company's corporate sign-in could take over a person's account at another company.** People were one global identity keyed by email. A tenant controlling its own corporate directory could have asserted "this is bob@other.com" and been attached to Bob's existing identity. | **Fixed** | Identities that arrive through a tenant's corporate sign-in or directory belong to that tenant only and can create or change only that tenant's membership. They are linked to a person's global identity only if the email domain is verified for that tenant **and** the person confirms. Global profile details can be changed only by the person. Takeover tests are part of the phase-0 proof. | 014, `DATA_MODEL.md` (`person_identity`) |
| 4 | **A hidden field could leak through five side doors:** search, change history, calculated fields, the description of the app sent to the browser, and pre-computed totals. | **Fixed** | Six explicit rules. Classified fields are left out of the search index. History is masked by the same rule as the live record. A calculated field inherits the strictest classification of its inputs. Formulas that read other records are computed when read, unless the author declares them stored and confirms the consequence. The app description is trimmed per set of roles at request time. Pre-computed totals are used only when they match the user's scope exactly. Each rule is a row in the automated permission tests. | 012, 017, 022, 003 |
| 5 | **The schedule and the way of checking the work were not believable.** Roughly nine to thirteen months for a platform of this size, checked only by a non-developer clicking through and by more AI sessions. The reviewer's estimate was three to five times longer. | **Fixed in part** | The roadmap was re-ordered so that a standard CRM built from configuration files is sold *before* the visual builder exists. Every phase estimate was widened and phase 1 ends with a re-estimate from measured pace. Two paid human security reviews were added. Checking was split into a fast gate and a nightly run. *Still open:* see "not fixed" below. | `ROADMAP.md`, 026, `COSTS.md`, `RISKS.md` (risks 1 and 2) |

### High (14)

| # | What the reviewer found | Outcome | What changed | Where |
| --- | --- | --- | --- | --- |
| 6 | The cost of "what changed?" is not the question itself but every screen re-running its lists and totals after each answer. | **Fixed** | The server merges changes ("this type changed; refresh"), caps a reply at 200 identifiers per type and then says "many changes". Lists refresh at most every 15 seconds and totals every 60, with a shared short server cache. The re-read load is part of the phase-1 load test. | 013 |
| 7 | One long-running write would freeze "what changed?" for every tenant in the same database. | **Fixed** | Hard time limits on every transaction (5 seconds for requests, 30 for jobs). Bulk work runs in batches of at most 1,000 rows. No call to an outside service may happen inside a transaction. The position marker now names its database and is refused after a move or restore, forcing a clean re-check. | 013, 016 |
| 8 | Moving, exporting, restoring and deleting a tenant would not work at the sizes that trigger them. | **Fixed** (design; speed unproven until measured) | Large moves copy while the tenant keeps working and need only a short final pause. Waiting work lives in tenant tables and the job queue is disposable. API keys no longer encode a location. Restores are always side by side, never over live data, with written rules for legal document numbers, posted documents and pending events. Deletion runs in small batches. | 006, 016, 025, `DATA_MODEL.md` §9 |
| 9 | The shared table for custom records had too many indexes, an untested claim of "tens of milliseconds" at 30 million rows, and a test that avoided the hard case. | **Fixed in part** | The table is split into 32 parts by tenant from the first day. Every index covers live rows only and pages exactly. The limit is stated honestly: 26 indexed fields per type (10 text or reference, 10 number, 6 date) and roughly one to five million rows per type per tenant. The phase-1 test now simulates 2,000 tenants sharing one database. *Different from the proposal:* instead of extra purpose-built indexes per type on the shared table, a type that outgrows it is promoted to its own table. | 007, 008, `DATA_MODEL.md` §6 |
| 10 | Nobody had counted how much one save writes, or what that does to database upkeep and cost. | **Fixed** (figures pending measurement) | One mechanism instead of two: a save writes one "outbox" row and a dispatcher creates the jobs. The tamper-evidence chain on the audit log is computed afterwards in batches. Ordinary data changes are no longer copied into the audit log (history already holds them). Decision 007 lists what one save writes; the volume is measured in phase 1 and the database cost line is marked as the least certain. | 007, 016, 025, `COSTS.md` |
| 11 | Publishing or rolling back configuration is not "instant and always safe". Some changes need existing data reworked; rolling back roles can quietly re-open access. | **Fixed** | Every publish is classified as "instant" or "needs a data job", with progress shown. Rolling back to looser security needs explicit confirmation. The running app accepts block settings of the current and the previous version, so software and configuration can be rolled back independently. Releases are stored once by content fingerprint and the last 20 per tenant are kept. | 009, 010 |
| 12 | Data saved on a device stayed readable after access was withdrawn, and was stored unprotected. | **Fixed** | The on-device copy is encrypted with a key the server issues per session and that is never written to disk, so an ended session leaves unreadable data. Classified fields are never saved on the device. The copy is wiped when a publish changes permissions. Items are re-checked before display and removed if the server answers "not found". | 013 |
| 13 | The builder, workflows and staff scripts were ways to gain more access than one holds. | **Fixed** | "Use the builder" became five separate rights (pages, data, workflows, roles, publish). Nobody can hand a role, workflow or data source rights they do not hold themselves. Preview uses the editor's own live permissions and is read-only by default. Publishing a script or changing its allowed destinations needs a second approver (while the company has one person: a fresh passkey check and a flagged audit entry), and the tenant's admins can see every script and every run. | 011, 012, 016, 018, 009 |
| 14 | The admin server was one internet-facing service holding the keys to everything. | **Fixed** | The admin server holds no credential for any tenant database. Staff reach a tenant's data only through that tenant's own API, with a signed grant for one tenant, one role and at most one hour, which the tenant can see. The owner's own company is an ordinary tenant whose people are ordinary members; the admin server has no special path to its data. The key that signs grants is kept in the key-management service. | 011, 006, 014, 025 |
| 15 | Copies kept at the network edge could bypass permission checks. | **Fixed** | Nothing that needed a sign-in is ever stored at the edge or in any shared cache: every such response is marked private and not storable, and a test asserts it on every route. Any short-lived server cache is keyed by tenant first. File previews go through the same one-minute signed links as files. | 003, 021, 026 |
| 16 | Database changes on large tables, with nobody reading the SQL. | **Fixed** | An automated checker rejects statements known to lock or rewrite a large table. Every change runs with time limits. Changes are split into three separate steps (add the new shape, copy data in batches, remove the old shape). Risky changes are first timed on a copy. The indexed-field columns are created empty in phase 1 so they never have to be added to a large live table. | 005, 025, 026, 007 |
| 17 | "Dedicated database" meant three different things in three documents, with three different prices. | **Fixed** | One definition everywhere: a separate database with the same structure, for one tenant, served by the region's shared servers. The term "dedicated cell" was removed. Re-priced at $60–700 a month each, and the claim that an idle one costs only storage now applies only to tenants allowed to sleep outside working hours. | `ARCHITECTURE.md`, 004, 008, 016, `COSTS.md` |
| 18 | Backup, restore and disaster-recovery figures would not hold at 1 TB. | **Fixed** (targets downgraded) | The nightly export is taken from a copy, by a job inside AWS over the private path, and is costed. Above roughly 500 GB per database a continuously updated standby replaces it. Recovery from the loss of a region within 24 hours is now labelled a target that is unproven until rehearsed at production size, and is not to be promised to customers before then. | 005, 025, `COSTS.md`, `RISKS.md` |
| 19 | "GDPR from day one" had no way to erase one person and no date for tenant export and deletion. | **Fixed** | The history of personal fields is stored encrypted with a key per record; erasing a person destroys those keys. Tenant export, tenant deletion and erasing one person are built in phase 3, before the first paying tenant. Logs and error reports carry identifiers only, never names or email addresses. Which personal data reaches US vendors is open question B1, to be answered in phase 0. | 025, `DATA_MODEL.md` (`record_key`, §9), `ROADMAP.md` |

### Medium (22)

| # | What the reviewer found | Outcome | What changed | Where |
| --- | --- | --- | --- | --- |
| 20 | How fast a removal (of a member, a session, a suspended tenant) reaches the regional databases was unspecified, yet words like "at once" were used. | **Fixed** | A stated limit of 60 seconds everywhere, with retries. Each database itself refuses tenants it does not host. A brand-new address is never cached as "unknown". | 004, 014, 015 |
| 21 | The free trial contradicted how tenants are created; billing stages and retention periods disagreed between documents. | **Fixed** | One sequence used everywhere: `trialing → active → past_due → suspended → closed`. Tenants are created at signup, without a card. One retention table (`DATA_MODEL.md` §8) that every other document refers to. | 019, `DATA_MODEL.md`, `OPEN_QUESTIONS.md` |
| 22 | "Every tenant gets an API" was not true for the first plan. | **Fixed** | API keys on every plan from the first sellable product (phase 4); webhooks on every plan one phase later; both within plan limits. | 003, 019, `ROADMAP.md` |
| 23 | Paying tenants on the standard app could not receive fixes for months. | **Fixed** | Clean upgrades for tenants with no changes of their own moved to phase 3. | 009, `ROADMAP.md` |
| 24 | "Offline later is not a rewrite" was optimistic. | **Fixed** (claim withdrawn) | The documents now call offline use "a substantial project of its own". What version 1 guarantees is narrower: nothing built now has to be undone for it. | 013, `ARCHITECTURE.md` |
| 25 | Custom records were less trustworthy than "financial-grade": links, decimal numbers, uniqueness, retries and dates were under-specified. | **Fixed in part** | Money inside flexible records is stored as exact decimal text with its currency. A calendar-date type exists for accounting dates. A `command_log` makes retried requests safe. Uniqueness has its own table with defined behaviour for deleted records. *Not adopted:* a separate link table per kind of target; see "not fixed". | 007, 024, `DATA_MODEL.md` |
| 26 | The 50,000-row rule was a cliff: things that worked yesterday would be refused today. | **Fixed** | A warning and a suggestion of what to index from 25,000 rows, with slow queries stopped after 2 seconds; refusal only from 50,000. | 007, 008 |
| 27 | Pre-computed totals would mostly not apply to users with restricted views. | **Fixed** | A pre-computed total is used only when it matches the user's scope exactly, with at most four dimensions each. On large record types the builder says which kinds of restriction are allowed. | 022, 012, 008 |
| 28 | Tenant email could be used for phishing and damage the platform's reputation. | **Fixed** | Trial tenants cannot email anyone outside their own team. The sender name on the platform's fallback address has a fixed form ("Acme Ltd via Platform"). The DNS arrangement is proven in phase 0. | 020 |
| 29 | The PDF generator's isolation from the network was claimed, not designed. | **Fixed** | Everything a document needs is embedded before it is rendered; the renderer refuses all outbound requests; a test renders a hostile document and passes only if nothing leaves. One renderer per region. Rules state who may download a stored PDF. | 021 |
| 30 | Configuration layering was deeper than needed. | **Fixed in part** | Three layers instead of five (platform, package, tenant). A profile is a selection, not a layer; user preferences are a plain table. *Kept, later:* see "not fixed". | 009, `DATA_MODEL.md` §5 |
| 31 | The staff script sandbox was too much for a company with one staff member. | **Not removed; postponed** | See "not fixed". | 018 |
| 32 | Building the staff console out of the same configurable engine added risk for little gain. | **Fixed** | The console's own screens (tenants, billing, operations) are hand-built in version 1. This is a departure from the brief, listed in `RISKS.md` and as open question D8. | 011, `RISKS.md` |
| 33 | Too many moving parts from day one. | **Fixed in part** | Day one is one database project holding two databases. *Kept:* see "not fixed". | 004, 005, `COSTS.md` |
| 34 | The toolchain was too new for "mainstream and reliable for coding agents". | **Fixed** | A rule: no major version younger than six months in production. TypeScript 6 instead of 7, pnpm 11 instead of 12. The data-access library was changed from Drizzle to Kysely, a plain typed SQL builder. Remaining versions are settled by the same rule in phase 0. | 001, 005, `STACK.md` |
| 35 | The checking harness was a product in itself and would be slow and unreliable. | **Fixed in part** | Split into a fast gate on every change (about 10 minutes), a nightly run, and load tests at the end of phases 1, 4 and 8. The most expensive technique is limited to isolation, permissions and configuration merging. *Kept:* see "not fixed". | 026 |
| 36 | Who and what can reach production data was under-designed. | **Fixed in part** | The coding agent never holds production credentials. The login that bypasses the tenant wall can be used only by the release pipeline and by named maintenance jobs, each audited. The isolation check runs hourly in production. *Not adopted:* masked copies for rehearsals; see "not fixed". | 006, 025, 026 |
| 37 | Gaps in the cost model. | **Fixed in part** | Every total now has a range. AI is $0.06–0.25 per question instead of one optimistic figure, with a busier usage scenario. A second sign-in address for staff is counted. Monitoring sampling rates are stated. A "People and compliance" section was added. *Still weak:* see "not fixed". | `COSTS.md` |
| 38 | Many facts that eliminated an option had been read once and not cross-checked. | **Not fixed in this session** | See "not fixed". | `STACK.md`, `ROADMAP.md` phase 0 |
| 39 | 99.9 % uptime cannot be promised across a chain of vendors. | **Fixed** | The design target at launch is 99.5 %. A per-tenant cap on simultaneous database work was added. A table states what keeps working when each part fails. | 025, 004 |
| 40 | Tenant addresses share one registered domain name with the admin and sign-in addresses. | **Not changed** (two smaller points fixed) | The reserved-name list was lengthened to several hundred entries and an address name is never given to a second tenant. The main point stands; see "not fixed". | 015, `OPEN_QUESTIONS.md` D6 |
| 41 | Leftover risks of custom domains were not listed. | **Fixed** | Ownership must be proven by a DNS record before a name is reserved. A domain that stops pointing at the platform is switched off after 48 hours and its sessions ended. The edge signs every request it forwards, so servers accept traffic only from it. | 015, 025 |

### Low (5)

| # | What the reviewer found | Outcome | What changed | Where |
| --- | --- | --- | --- | --- |
| 42 | Twelve numbers and names that disagreed between documents. | **Fixed** | Table names are singular everywhere; one set of figures for partitions, backups, retention, services and vendors; the path and the address must name the same tenant. | all |
| 43 | This review record did not exist. | **Fixed** | This document. | 027 |
| 44 | Some records did not follow the brief's form rules: options not compared, blank "rejected" cells, no translation decision, terms used before being explained. | **Fixed in part** | Options were added to decisions 010 and 011; every blank cell in `STACK.md` was filled; decision 028 on languages was written; a glossary was added to `ARCHITECTURE.md`. *Not done:* a separate "Context" heading in every record; see "not fixed". | 010, 011, 028, `STACK.md`, `ARCHITECTURE.md` |
| 45 | Several Part 2 requirements were met only in name. | **Fixed in part** | A rule now decides which app profile a user with several roles gets. The visual query builder has a design (phase 5). Exchange rates: the first source is stated not to cover Gulf currencies and a paid source can be plugged in. Portal users exist inside one tenant only, never as global identities. *Not changed:* see "not fixed". | 012, 022, 024, 014, `RISKS.md` |
| 46 | Details of the AI layer: answers could smuggle data out through images or links; conversations kept data the user later lost access to; provider retention. | **Fixed** | Answers are shown as plain text and the platform's own components only: no remote images, no fetched links. A conversation ends when the user's permissions change, so an old chat cannot keep showing what the user may no longer see. Zero data retention is to be requested from each model provider before the AI phase (open question E5). | 023 |

---

## What was chosen not to fix, and why

The brief asks for this list explicitly. Each entry says what the reviewer wanted, what was done instead, and what the owner should watch.

### Not changed

**Finding 31: remove the staff script sandbox from version 1.**
The brief requires it for tier 3: "scripts written by our staff, run in a sandbox". Removing it would drop a stated requirement. Instead it was **postponed**: the design stays in decision 018, but nothing is built until the first tier-3 customer needs it (roadmap phase 8), and no earlier phase depends on it. Until then tier-3 requests are met with formulas, workflows and allow-listed connectors. Cost of this choice: none until it is built.

**Finding 38: re-verify every fact that eliminated an option.**
Not done in this session. A second, adversarial check of the facts was started but a usage limit stopped it after the first topic, so most vendor facts in `STACK.md` rest on one careful reading of the vendor's own page on 5 December 2026. `STACK.md` says so. Re-checking the facts that eliminated an alternative is a named task in roadmap phase 0, before any money is committed, together with a measurement of the database's row-level security through the connection pooler. *Watch:* prices and product status change; nothing in `STACK.md` should be treated as current after phase 0 without a re-read.

**Finding 40: put tenant addresses on a separate registered domain name.**
The brief fixes the address scheme as `client.mydomain.com`. Browsers treat every address under one registered name as related, which makes some attacks between a tenant's address and the admin or sign-in address easier. The design keeps the brief's scheme and mitigates: cookies bound to one exact hostname, no tenant-authored code in the app, uploaded files served from a separate domain, a long reserved-name list. **This is the one place where the recommendation differs from what the documents build.** The recommendation is a separate domain (for example `acme.mydomain-apps.com`); it is the owner's decision because it changes what customers see (open question D6). *Watch:* it is cheap to change before the first tenant and expensive after.

### Fixed in part: what remains

**Finding 2: the platform still runs a sign-in service of its own.**
The reviewer wanted each tenant address to be a direct client of the sign-in vendor. That is not possible for custom domains: the vendor accepts wildcard return addresses one subdomain level deep only and documents no API for registering return addresses (https://workos.com/docs/sso/redirect-uris, read 5 December 2026). So a central service still stands between the vendor and the tenant addresses. What changed is that it no longer contains an invented protocol: it speaks the standard one through an OpenID-certified library (https://github.com/panva/node-oidc-provider). *Watch:* this is still the most security-sensitive code the platform owns. It must pass the phase-0 proving exercise and the human review at the end of phase 1 before anything is built on it. If the vendor documents a way to register return addresses by API (open question E1), every tenant address could become a direct customer of the vendor and the service in the middle could be retired.

**Finding 5: the scope was re-ordered, not cut; the plan is still long and still uncertain.**
The reviewer proposed stating the plan as two to three years. The roadmap now says the first sellable product comes after roughly 9 to 15 months and the full platform considerably later, and that these figures are replaced by a re-estimate from measured pace at the end of phase 1. No requirement of the brief was dropped to shorten the plan, because dropping requirements is the owner's decision, not the architect's; rule 5 of the roadmap lists what to cut first if the pace is slower than hoped. *Watch:* the phase-1 re-estimate. If phase 1 takes twice its upper estimate, everything after it should be assumed to do the same.

**Finding 9: no purpose-built indexes per record type on the shared table.**
The reviewer suggested allowing a few combined indexes per type. On a table shared by thousands of tenants every extra index costs every tenant on every save. Instead a type that needs them is promoted to its own table, where it can have any index. The price is an earlier ceiling for flexible storage (about one to five million rows per type per tenant), stated in `RISKS.md` and open question D2.

**Finding 25: links from custom records to strictly typed documents are not enforced by the database.**
The reviewer suggested one link table per kind of target. That multiplies tables for every promoted or typed document. Instead: links between custom records are real database constraints; links to typed documents are checked by the record engine on every save and by a nightly consistency job that reports any broken link. Financial documents themselves live in strictly typed tables with full constraints (decision 024), so the weaker rule applies only to a custom record pointing at one.

**Finding 30: change sets and staged roll-out waves were postponed, not removed.**
Section 2.5 of the brief requires pushing a change "to many templates or many tenants and users at once". Until phase 8 that is done the simple way: a new package version applied to a chosen list of tenants, the owner's company first, with rollback per tenant. Waves and portable change sets arrive in phase 8, or earlier if more than a few hundred tenants manage their own updates.

**Finding 33: the control plane is still separate from the tenant side on day one.**
The reviewer proposed one API, one worker and one database until a second region is sold. Adopted in part: day one is one database project with two databases and the smallest instance of each service (about $300 a month in total). Not adopted: merging the admin server and sign-in service into the tenant API. Keeping them apart from the first day is what lets the admin server hold no tenant-database credential (finding 14), and separating them after tenants exist would be a risky change to make with nobody reading the code. Extra running cost of this choice: roughly $50–75 a month at the start.

**Finding 35: the full checking harness is kept.**
It is tiered now, so the owner waits about ten minutes per change instead of an hour. It was not reduced further because automated checks are the only reviewer present on every change. *Watch:* if nightly failures become frequent and unexplained, the first things to drop from the nightly run are the visual comparisons of PDFs and the automated accessibility scan, never the isolation or permission tests.

**Finding 36: migration rehearsals use an unmasked copy of production.**
The reviewer proposed masked copies. A rehearsal has to time the real data volumes, and masking a terabyte before each rehearsal is itself a long job. Instead the copy is made inside the database host by the release pipeline and by nothing else, and is deleted when the run ends; no person, no developer machine and no coding agent receives a credential to it (decision 004). *Watch:* this should be one of the points put to the human security reviewer.

**Finding 37: some cost lines are still assumptions.**
Not verified in this session: how often the edge can answer a hostname lookup from its own memory; whether per-plan rate limiting needs a higher edge plan; the price steps for single sign-on connections (open question E1); and every figure in "People and compliance", which is marked as an unsourced planning estimate. The ranges in `COSTS.md` are wide for this reason, and each phase ends by replacing assumptions with measurements.

**Finding 44: not every decision record has a heading called "Context".**
Each record opens with a plain-language section that states the situation and the requirement it answers, which serves the same purpose. Adding a second heading to twenty records would repeat text without changing any decision.

**Finding 45: three requirements are still met only in part.**
- *All employees of the owner's company load the admin app.* Kept, because the brief's section 2.2 says the owner's company uses the admin app. Decision 011 describes a third, "internal" build that keeps ordinary employees away from the admin address if the owner prefers (open question C8).
- *The sign-in screens carry the platform's brand, even on a premium custom domain.* Kept. Credentials are typed only on the sign-in vendor's page at one platform address; that is what makes the sign-in design safe. The tenant's welcome page, app and emails carry the tenant's brand. Listed in `RISKS.md` as a requirement not met exactly, and tenant-branded sign-in is on the version 2 list (open question C7).
- *Tax arrives late; US sales tax needs the tenant's own paid service.* Kept. Tax rules belong to the invoicing module (phase 9 onward), not the core.

**Findings 8, 10 and 18: designed, not yet proven.**
Moving a 50 GB tenant, the volume one save writes and a production-size restore now have designs and cost lines, but a document cannot prove speed. Each is a measurement in phase 1 (or, for the regional recovery rehearsal, before any recovery time is promised to a customer). Until then the related figures are labelled targets.

---

## What this review does not cover

- **The revised documents have not been reviewed again.** A second independent pass, ideally by a human engineer, should read at least decisions 006, 012, 013 and 014 before phase 1 starts. This costs a few hours and is the cheapest insurance in the whole plan.
- **No code exists**, so nothing here was tested. Every "fixed" above means "the design now says the right thing".
- **The reviewer did no research.** It could not judge whether vendor facts were correct, only whether the documents used them consistently. That gap is finding 38.

## Consequences

- The plan is longer and more honest than the first draft: first sellable product after roughly 9 to 15 months instead of 6 to 9, and an availability target of 99.5 % instead of 99.9 %.
- Running costs rose (about $1,150, $3,850 and $13,750 a month at 100, 1,000 and 5,000 tenants) because independent backups, a second sign-in address and realistic database sizes are now counted, and a "People and compliance" budget appeared that the first draft left out.
- More requirements of the brief are now openly listed as "cannot be met exactly as written" in `RISKS.md` instead of being claimed. The review added five: a configurable staff console, building pages block by block from the first release, publish and rollback that always take effect at once, staged roll-out to many tenants from the start, and unlimited size for custom record types.
- Two paid human reviews are part of the plan. They are the main protection against the limit named at the top of this record: that both the author and the reviewer of these documents were AI.
