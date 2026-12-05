# Running costs

Prepared 5 December 2026. Prices are the vendors' published list prices read on that date (sources in `STACK.md`). All figures are US dollars per month.

## Summary in plain language

| Scale | Infrastructure per month | Per tenant |
| --- | --- | --- |
| While building (no tenants) | about $150–250 | — |
| **100 tenants** | **about $1,000** | about $10 |
| **1,000 tenants** | **about $3,600** | about $3.60 |
| **5,000 tenants** | **about $13,100** | about $2.60 |

These totals cover everything needed to run the platform: servers, databases, the front door, file storage, email, sign-in, monitoring. Treat them as right to within about a third either way; they rest on the assumptions below, and the first real bills will replace them.

**Four costs sit outside those totals because they rise with use or with revenue, not with the number of tenants. They must be covered by how plans are priced:**

1. **AI**: about $0.06 per question to the assistant on the best model. If one user in ten asks 20 questions a month, that is about $240, $2,400 and $12,000 a month at the three scales.
2. **Corporate single sign-on and user provisioning**: $65–125 a month for each connection a tenant sets up.
3. **Dedicated databases**: roughly $40–250 a month each.
4. **Payment fees**: roughly 3–4 % of everything collected.

The conclusion for pricing: basic infrastructure is small next to any realistic subscription price. AI allowances, single sign-on and dedicated databases should be features of higher plans or paid add-ons, never included without limit.

---

## Assumptions

| Assumption | 100 tenants | 1,000 tenants | 5,000 tenants |
| --- | --- | --- | --- |
| Active users (20 per tenant on average) | 2,000 | 20,000 | 100,000 |
| Cells | 1 (EU) | 2 (EU, NA) | 3 (2 EU, 1 NA) |
| Database size | 40 GB | 300 GB | 1.5 TB |
| Stored files (2 GB per tenant) | 200 GB | 2 TB | 10 TB |
| Requests through the front door (about 1,000 per user per working day, most of them "what changed?" checks) | 44 million | 440 million | 2.2 billion |
| Emails (20 per user) | 40,000 | 400,000 | 2 million |
| Custom domains (1 tenant in 5) | 20 | 200 | 1,000 |

Brief, Part 3: typical tenants have 5 to 200 users. An average of 20 is a guess. If the real average is 50, multiply the request, email and AI lines by 2.5; the database and server lines grow less than that.

---

## Breakdown

| Line | What it is | 100 | 1,000 | 5,000 |
| --- | --- | --- | --- | --- |
| **Neon** | Databases. Compute at $0.222 per unit-hour (Scale plan), storage $0.35 per GB, restore history $0.20 per GB | $260 | $1,400 | $5,700 |
| **Render** | API, worker, sign-in, admin and PDF services at $85 (or $25 for small ones); plan fee; private link to the database; outbound data at $0.15 per GB | $460 | $1,300 | $3,950 |
| **Cloudflare** | Front door: $0.30 per million requests, edge lookups, custom hostnames at $0.10, zone plan, script sandbox | $70 | $250 | $1,250 |
| **AWS** | Files and their second-region copy, virus scanning, email, backup copies, downloads, keys | $45 | $275 | $1,400 |
| **WorkOS** | Sign-in for all users is free below 1 million users; $99 for the branded sign-in address | $99 | $99 | $99 |
| **Sentry** | Errors, performance, logs (estimate above the $29 entry plan) | $29 | $200 | $500 |
| **Better Stack** | Uptime checks, status page, phone alerts | $29 | $29 | $100 |
| **GitHub and small items** | Code hosting, build minutes, domain names | $30 | $40 | $70 |
| **Total** | | **≈ $1,000** | **≈ $3,600** | **≈ $13,100** |

### How the larger lines were worked out

**Neon.** At 100 tenants: one cell database averaging 1 compute unit around the clock ($162), the platform database ($41), staging and previews ($20), storage and history ($16). On the cheaper Launch plan the same setup is about $140, which is appropriate until customers ask for an uptime commitment. At 5,000 tenants: three cell databases, read-only copies for reports and the platform database averaging 31 compute units in total ($5,020), 1.5 TB of storage ($525), history and staging ($120).

**Render.** At 5,000 tenants: per cell 4 API instances, 2 workers and a PDF renderer (7 × $85 × 3 cells = $1,785); control plane ($255); staging ($150); Scale plan ($499); private links ($90); about 8.8 TB of outbound data, of which 7.8 TB is charged ($1,170).

**Cloudflare.** At 5,000 tenants: 2.2 billion requests ($660), processing time ($90), hostname lookups ($105), Business plan for the uptime commitment ($250), script sandbox ($45), 900 chargeable custom hostnames ($90).

**AWS.** At 5,000 tenants: 10 TB of files ($245) and their copy in a second region ($245), scanning of about 1 TB and a million new files a month ($305), 2 million emails with attachments and per-tenant reputation tracking ($250), nightly database copies ($125), downloads ($225), keys ($30).

---

## Costs that depend on use

| Item | Unit cost | 100 | 1,000 | 5,000 | Who should pay |
| --- | --- | --- | --- | --- | --- |
| **AI assistant** (Claude Opus 5.5; an answer takes about three model calls; repeated context is cached) | ≈ $0.06 per question. About half on Sonnet 5.5; a fraction of a cent on Haiku 5.5 for background tasks. EU processing adds about 10 %. | $240 | $2,400 | $12,000 | A monthly allowance per plan, then metered billing or a stop |
| **Single sign-on and provisioning connections** | $125 each, falling in steps to $65 beyond 50 | $0 | ≈ $1,900 (10 SSO + 5 provisioning) | ≈ $9,000 (60 SSO + 30 provisioning) | Enterprise plan or add-on priced above cost |
| **Dedicated databases** | ≈ $40–250 each depending on size and activity | $0 | ≈ $500 (5 tenants) | ≈ $3,750 (30 tenants) | Add-on billed to those tenants |
| **Payment fees** | Card processing plus Stripe Billing (0.7 %) and Stripe Tax (0.5 %): roughly 3–4 % in total, lower for EU cards | — | — | — | Built into prices |
| **E-invoicing provider** (only once the invoicing module exists) | From about €500 a month plus usage | — | — | — | Invoicing module price |

The AI scenario assumes one user in ten asks 20 questions a month. The single sign-on line assumes the price steps apply separately to each product and to each band of connections; the vendor's page does not say which, so confirm before pricing.

---

## Not included

- **Organisational compliance:** compliance-automation software, the SOC 2 audit, an annual penetration test, legal documents, insurance. Not priced from sources in this session; budget in the low tens of thousands of dollars a year once pursued, and obtain quotes.
- **An independent reviewer** for changes (decision 025).
- **The owner's own tools,** including the Claude Code subscription.
- **Taxes** on the vendors' invoices.
- **A Cloudflare Enterprise contract,** if a customer requires root-level custom domains or guaranteed EU-only traffic handling. Price on request.
- **A standby region** for fast disaster recovery: would roughly double the Neon and Render lines for the cells covered.

---

## What moves the numbers most

| Lever | Effect | Control |
| --- | --- | --- |
| How often the app asks "what changed?" | Drives the Cloudflare request line and Render outbound data: about $1,800 a month at 5,000 tenants | Check less often when idle (already designed); switch to one held-open connection per device when this line passes about $1,500 (decision 013) |
| AI usage | The largest variable cost | Plan allowances, metering, cheaper model tiers per feature |
| Data per tenant | Neon storage and compute | Retention settings for history and logs; archive old log partitions to file storage |
| Number of cells | Each cell has a floor of roughly $700–900 | Open a new cell only at its trigger (about 1 TB or 2,000 tenants) |
| File downloads | $0.09 per GB from S3 | Edge caching of previews; Cloudflare R2 for non-legal files if this line grows |
| Database plan | Scale costs about twice Launch per compute hour | Stay on Launch until a customer needs the uptime commitment or 30-day restore |

## Checking these figures later

After each roadmap phase, replace assumptions with measurements: requests per user per day, database size per tenant, emails per user, AI questions per user. The admin app's usage dashboards (decision 025) record exactly these, per tenant, so the cost of serving any one tenant can be compared with what it pays.
