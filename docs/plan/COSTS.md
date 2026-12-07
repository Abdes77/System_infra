# Running costs

Prepared 5 December 2026; revised the same day after the independent review (`decisions/027-independent-review.md`). Prices are the vendors' published list prices read on that date (sources in `STACK.md`). All figures are US dollars per month unless stated.

## Summary in plain language

| Scale | Infrastructure per month | Likely range | Per tenant |
| --- | --- | --- | --- |
| While building (no tenants) | about $300 | $250–400 | — |
| **100 tenants** | **about $1,150** | $850–1,600 | about $11.50 |
| **1,000 tenants** | **about $3,850** | $2,900–5,400 | about $3.85 |
| **5,000 tenants** | **about $13,750** | $10,300–19,300 | about $2.75 |

These totals cover everything needed to run the platform: servers, databases, the front door, file storage, email, sign-in, monitoring, independent backups. The range is wide on purpose. The middle figure rests on the assumptions below, several of which are guesses about how customers will behave; the first real bills will replace them.

**Four costs sit outside those totals because they rise with use or with revenue, not with the number of tenants. They must be covered by how plans are priced:**

1. **AI**: about $0.06 to $0.25 per question to the assistant, depending on the model, how much context the question needs and how many steps the answer takes. If one user in ten asks 20 questions a month, that is about $240–1,000, $2,400–10,000 and $12,000–50,000 a month at the three scales.
2. **Corporate single sign-on and user provisioning**: $65–125 a month for each connection a tenant sets up.
3. **Dedicated databases**: roughly $60–700 a month each, typically $100–250.
4. **Payment fees**: roughly 3–4 % of everything collected.

**A fifth cost is not infrastructure at all: people and compliance.** Human security reviews, a penetration test, legal documents and, later, audits. See "People and compliance" below; in the first two years these may exceed the infrastructure bill.

The conclusion for pricing: basic infrastructure is small next to any realistic subscription price. AI allowances, single sign-on and dedicated databases should be features of higher plans or paid add-ons, never included without limit.

---

## Assumptions

| Assumption | 100 tenants | 1,000 tenants | 5,000 tenants |
| --- | --- | --- | --- |
| Active users (20 per tenant on average) | 2,000 | 20,000 | 100,000 |
| Regions | 1 (EU) | 2 (EU, NA) | 2 (EU, NA) |
| Shared databases | 1 | 2 | 3 (2 EU, 1 NA) |
| Database size in total | 40 GB | 300 GB | 1.5 TB |
| Stored files (2 GB per tenant) | 200 GB | 2 TB | 10 TB |
| Requests through the front door (about 1,000 per user per working day, most of them "what changed?" checks) | 44 million | 440 million | 2.2 billion |
| Emails (20 per user) | 40,000 | 400,000 | 2 million |
| Custom domains (1 tenant in 5) | 20 | 200 | 1,000 |
| Monitoring: all errors kept; performance traces sampled (1 request in 20 at first, 1 in 100 at 5,000 tenants); logs kept 7 days | | | |

Brief, Part 3: typical tenants have 5 to 200 users. An average of 20 is a guess. If the real average is 50, multiply the request, email and AI lines by 2.5; the database and server lines grow less than that.

How much the database grows per tenant depends on how much one save writes (decision 007). That is measured in roadmap phase 1; until then the database line is the least certain infrastructure figure.

---

## Breakdown

| Line | What it is | 100 | 1,000 | 5,000 |
| --- | --- | --- | --- | --- |
| **Neon** | Databases. Compute at $0.222 per unit-hour (Scale plan), storage $0.35 per GB, restore history $0.20 per GB, private data transfer to the servers at $0.01 per GB | $260 | $1,450 | $5,900 |
| **Render** | API, worker, sign-in, admin and PDF services at $85 (or $25 for small ones); plan fee; private link to the database; outbound data at $0.15 per GB | $460 | $1,300 | $3,950 |
| **Cloudflare** | Front door: $0.30 per million requests, edge lookups, custom hostnames at $0.10, zone plan | $70 | $250 | $1,250 |
| **AWS** | Files and their second-region copy, virus scanning, email, downloads, keys | $40 | $250 | $1,275 |
| **Independent backups** | Nightly copies taken out of Neon by a job inside AWS: data transfer, storage of 30 daily and 3 monthly copies, the job itself | $40 | $120 | $500 |
| **WorkOS** | Sign-in for all users is free below 1 million users; $99 each for two branded sign-in addresses (clients and staff) | $198 | $198 | $198 |
| **Sentry** | Errors, performance, logs (estimate above the $29 entry plan) | $29 | $200 | $500 |
| **Better Stack** | Uptime checks, status page, phone alerts | $29 | $29 | $100 |
| **GitHub and small items** | Code hosting, build minutes, domain names | $30 | $40 | $70 |
| **Total** | | **≈ $1,150** | **≈ $3,850** | **≈ $13,750** |

### What runs on day one

One small instance each of the API, the worker, the admin API, the sign-in service and the PDF renderer; one Neon project on the cheaper Launch plan holding two databases (platform and the first EU tenant database); Cloudflare's Pro plan; one branded sign-in address; the entry plans for monitoring. About $300 a month. A second API instance is added with the first paying tenant.

### How the larger lines were worked out

**Neon.** At 100 tenants: one tenant database averaging 1 compute unit around the clock ($162), the platform database ($41), staging and previews ($20), storage and history ($16), transfer ($20). On the cheaper Launch plan the same setup is about $140, which is appropriate until customers ask for an uptime commitment. At 5,000 tenants: three shared databases, read-only copies for reports and the platform database averaging 31 compute units in total ($5,020), 1.5 TB of storage ($525), history and staging ($120), private transfer to the servers ($180). Public data transfer out of Neon costs $0.09 per GB beyond 500 GB per project per month (https://neon.com/pricing, read 5 December 2026), which is why the servers and the backup job use the private path.

**Render.** At 5,000 tenants: across two regions about 12 API instances, 6 workers and 2 PDF renderers (20 × $85 = $1,700); control plane ($255); staging ($150); Scale plan ($499); private links ($90); about 8.8 TB of outbound data, of which 7.8 TB is charged ($1,170); headroom ($85).

**Cloudflare.** At 5,000 tenants: 2.2 billion requests ($660), processing time ($90), hostname lookups ($105), Business plan for the uptime commitment ($250), 900 chargeable custom hostnames ($90), headroom ($55). The script sandbox (about $45) is added only when staff scripts are built (roadmap phase 8).

**AWS.** At 5,000 tenants: 10 TB of files ($245) and their copy in a second region ($245), scanning of about 1 TB and a million new files a month ($305), 2 million emails with attachments and per-tenant reputation tracking ($250), downloads ($200), keys ($30).

**Independent backups.** A nightly export moves roughly 60 % of the database's size (indexes are not exported). At 5,000 tenants that is about 27 TB a month over the private path ($270), plus storage of the copies ($150) and the job's own servers ($80). Above roughly 500 GB per database, a continuously updated standby copy replaces the nightly export; it moves only the changes and costs about the same as one more small database.

---

## Costs that depend on use

| Item | Unit cost | 100 | 1,000 | 5,000 | Who should pay |
| --- | --- | --- | --- | --- | --- |
| **AI assistant** (an answer takes about three to eight model calls; repeated context is cached) | ≈ $0.06 per question in the best case on Claude Opus 5.5 with caching working well, up to ≈ $0.25 for long conversations, large records or many steps. About half on Sonnet 5.5; a fraction of a cent on Haiku 5.5 for background tasks. EU processing adds about 10 %. | $240–1,000 | $2,400–10,000 | $12,000–50,000 | A monthly allowance per plan, then metered billing or a stop |
| **Single sign-on and provisioning connections** | $125 each, falling in steps to $65 beyond 50 | $0 | ≈ $1,900 (10 SSO + 5 provisioning) | ≈ $9,000 (60 SSO + 30 provisioning) | Enterprise plan or add-on priced above cost |
| **Dedicated databases** | ≈ $60–700 each. A small tenant's database is awake only during its working hours (about $60–90); a large, always-busy one with 200 GB costs $400–700 | $0 | ≈ $750 (5 tenants) | ≈ $4,500 (30 tenants) | Add-on billed to those tenants at three times cost or more |
| **Payment fees** | Card processing plus Stripe Billing (0.7 %) and Stripe Tax (0.5 %): roughly 3–4 % in total, lower for EU cards | — | — | — | Built into prices |
| **E-invoicing provider** (only once the invoicing module exists) | From about €500 a month plus usage | — | — | — | Invoicing module price |

The AI scenario assumes one user in ten asks 20 questions a month. The single sign-on line assumes the price steps apply separately to each product and to each band of connections; the vendor's page does not say which, so confirm before pricing (`OPEN_QUESTIONS.md`, E1).

---

## People and compliance

**These figures are planning estimates. They were not checked against quotes or published prices in this session; obtain quotes before relying on them.**

| Item | When | Rough size |
| --- | --- | --- |
| Human security review of tenancy, sign-in and permissions | End of roadmap phase 1 | A few days of a senior security engineer: several thousand dollars, once |
| Penetration test and second review | Before the first paying tenant (phase 4), then yearly | Typically five figures per test for an application of this size |
| Terms, privacy notice, data-processing agreement | Before the first paying tenant | A few thousand dollars, once, with a lawyer |
| A standing independent reviewer for changes to isolation, sign-in and permissions | From the first paying tenants | A few hours a month |
| Accountant for tax registrations and filings | From the first sale | Ongoing |
| SOC 2: compliance-automation software and the audit | Phase 8 onward | Low tens of thousands of dollars a year |
| Cyber insurance | Before the first paying tenant | Quote needed |

## Not included anywhere above

- **The owner's own tools,** including the Claude Code subscription.
- **Taxes** on the vendors' invoices.
- **A Cloudflare Enterprise contract,** if a customer requires root-level custom domains or guaranteed EU-only traffic handling. Price on request.
- **A standby region** for fast disaster recovery: would roughly double the Neon and Render lines for the databases covered.

---

## What moves the numbers most

| Lever | Effect | Control |
| --- | --- | --- |
| How often the app asks "what changed?" | Drives the Cloudflare request line and Render outbound data: about $1,800 a month at 5,000 tenants | Check less often when idle (already designed); switch to one held-open connection per device when this line passes about $1,500 (decision 013) |
| AI usage | The largest variable cost, with a four-fold uncertainty per question | Plan allowances, metering, cheaper model tiers per feature, a cap on steps per answer |
| How much one save writes, and data per tenant | Neon storage, compute and backup transfer | Measured in phase 1; retention settings for history and logs; old months moved to file storage |
| Number of shared databases | Each has a floor of roughly $400–600 | Open a new one only at its trigger (about 1 TB or 2,000 tenants) |
| Number of regions | Each region's servers have a floor of roughly $350–450 | Open North America with the first NA customer, not before |
| File downloads | $0.09 per GB from S3 | Cloudflare R2 for non-legal files if this line grows. Files are never cached at the edge (decision 021), so this line cannot be reduced that way |
| Database plan | Scale costs about twice Launch per compute hour | Stay on Launch until a customer needs the uptime commitment, 30-day restore or the private path |

## Checking these figures later

After each roadmap phase, replace assumptions with measurements: requests per user per day, database size per tenant, emails per user, AI questions per user and cost per question. The admin app's usage dashboards (decision 025) record exactly these, per tenant, so the cost of serving any one tenant can be compared with what it pays.
