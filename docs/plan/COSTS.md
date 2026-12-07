# Running costs

Prepared 5 December 2026. Rewritten on 7 December 2026 for the stack that is built and kept (`docs/plan/STACK.md`), and for the owner's reliability targets (`docs/REQUIREMENTS.md` section 8). Vendors that come later with their groups (Render, Better Stack, AWS) are the planned choices of `docs/plan/STACK.md`, confirmed when their groups start. Prices are the vendors' published list prices, read on their own pages on **7 December 2026** unless marked otherwise (sources at the end). All figures are US dollars per month unless stated.

## Summary in plain language

| Scale | Infrastructure | AI (middle case) | **Running cost** | Per tenant | Likely range of the running cost |
| --- | ---: | ---: | ---: | ---: | --- |
| Before launch (no tenants) | about $100 | about $5 | **about $100** | — | $60–150 |
| **100 tenants** | about $800 | about $550 | **about $1,350** | about $13.30 | $750–4,300 |
| **1,000 tenants** | about $4,550 | about $5,400 | **about $10,000** | about $10 | $4,800–38,000 |
| **5,000 tenants** | about $19,500 | about $27,000 | **about $46,500** | about $9.30 | $21,500–184,000 |

Infrastructure alone is likely to fall between $600 and $1,200, $3,400 and $6,900, and $14,500 and $29,000 a month at the three scales. Most of the spread in the running cost comes from AI (see "AI" below).

**Plus payment fees**: about 3.5 % of what is collected from European customers, and about 4–6 % from customers paying with cards from outside Europe. At an illustrative price of $20 per seat a month, that is about $1,400, $15,000 and $75,000 a month at the three scales. The price itself is still open (open question C1); the fees scale with it.

What this means:

- **Infrastructure is small next to any realistic seat price.** At $20 a seat it would be 2 % of revenue at 100 tenants and about 1 % at 5,000.
- **AI is now the largest cost**, because AI chat is on for every seat in the paid plan. The middle case assumes 5 questions per person a month on Claude Sonnet 5.5, at about 5 cents a question. Real use could be a quarter of that or five times as much, which is why the range is so wide. A monthly AI allowance per plan (open question C2) keeps it under control. The daily cap that is already built (200 questions per tenant) limits any one tenant to about $300 a month.
- **At scale, the biggest infrastructure item is the number of requests through Vercel.** Most of them are the app's "has anything changed?" checks. At 5,000 tenants they cost about $5,400 of the $8,700 Vercel bill. There is a known way to cut this (see "What moves the numbers most").
- **No people are on this bill.** Claude does all the work and all the review (`docs/REQUIREMENTS.md` sections 1 and 12). An accountant, an optional lawyer's look and a certification audit appear only as separate lines ("Outside people and certification").

The range is wide on purpose. Several assumptions below are guesses about how customers will behave; the first real bills will replace them.

### What changed against the version of 5 December

| | 100 tenants | 1,000 tenants | 5,000 tenants |
| --- | ---: | ---: | ---: |
| Infrastructure, 5 Dec (planned stack: Render, Cloudflare, WorkOS, SES) | ≈ $1,150 | ≈ $3,850 | ≈ $13,750 |
| Infrastructure, 7 Dec (kept stack: Vercel, Neon, Resend) | ≈ $800 | ≈ $4,550 | ≈ $19,500 |
| AI, 5 Dec (kept outside the totals; Opus 5.5) | $240–1,000 | $2,400–10,000 | $12,000–50,000 |
| AI, 7 Dec (in the total; Sonnet 5.5, middle case) | ≈ $550 | ≈ $5,400 | ≈ $27,000 |
| Human security reviews, penetration test, standing reviewer | Listed as a fifth cost | Removed (owner decision) | Removed |

**Why infrastructure fell at 100 tenants:**

- No WorkOS: its two branded sign-in addresses cost $198 a month. Sign-in now runs inside the platform (Better Auth).
- No always-on Render services for the API, admin API, sign-in and PDF. Vercel runs the API as functions that cost almost nothing when idle.
- No Cloudflare zone.
- Vercel's $100 flat-rate tier covers all 44 million requests.

**Why it rose at 1,000 and 5,000 tenants:**

- **Requests:** every request through Vercel costs $2.60 per million in Frankfurt. The plan used Cloudflare at $0.30 per million.
- **Functions:** CPU and memory on Vercel cost more than the same work on Render's fixed-price machines.
- **Data transfer:** Vercel reaches Neon over the public internet, at $0.09 per GB beyond 500 GB per project. The plan used Neon's private path at $0.01 per GB.
- **Email:** Resend costs about $1,200 a month at 5,000 tenants, against about $250 for Amazon SES.

**Why AI is now in the total:**

- It is switched on in the paid plan for every seat. The 5 December version assumed one user in ten.
- The default model is Sonnet 5.5, at about half the cost of Opus 5.5 per answer.

---

## Assumptions

| Assumption | 100 tenants | 1,000 tenants | 5,000 tenants |
| --- | --- | --- | --- |
| Seats (people with a login), 20 per tenant on average | 2,000 | 20,000 | 100,000 |
| Regions | EU (Frankfurt) | EU, plus North America for 25 % of tenants | EU, plus North America for 25 % of tenants |
| Databases | 1 tenant database + the platform database | 1 EU + 1 NA tenant database, the platform database, 1 read-only copy | 2 EU + 1 NA tenant databases, the platform database, 2 read-only copies |
| Database compute, averaged around the clock over all databases | 1.75 units | 7.5 units | 30 units |
| Database size in total | 40 GB | 300 GB | 1.5 TB |
| Stored files (2 GB per tenant; needs F2) | 200 GB | 2 TB | 10 TB |
| Requests, 1,000 per seat per working day, 22 working days | 44 million | 440 million | 2.2 billion |
| – of which "has anything changed?" checks (80 %), answered by the container host from memory (S3) | 35 million | 352 million | 1.76 billion |
| – of which API calls to Vercel functions (20 %): 50 ms of CPU, 0.2 s at 2 GB of memory, 10 KB to the browser and 20 KB from the database each | 8.8 million | 88 million | 440 million |
| Emails, 20 per seat a month | 40,000 | 400,000 | 2 million |
| Tenants with their own sending domain and custom domain (1 in 5) | 20 | 200 | 1,000 |
| AI questions per seat a month (middle case) | 5 | 5 | 5 |
| Error reports a month | under 50,000 | about 150,000 | about 500,000 |

Notes on the assumptions:

- **Seats.** Typical tenants have 5 to 200 users, a few thousand at most (`docs/REQUIREMENTS.md`). An average of 20 is a guess. If the real average is 50, multiply the request, email and AI lines by 2.5; the database and container lines grow less.
- **Requests.** The figure assumes the change feed (S3) is built, as the ROADMAP plans before about 100 active tenants. It has one checker per device, every 15 s while active and 60 s while idle. Today's MVP re-reads every visible list every 30 s through the functions and the database, which would cost several times more at scale.
- **Database growth** per tenant depends on how much one save writes. This is the least certain infrastructure figure until there are real tenants.

---

## Breakdown

| Line | What it is | 100 | 1,000 | 5,000 |
| --- | --- | ---: | ---: | ---: |
| **Vercel** | Pro plan; the two apps on the CDN; the API as functions in Frankfurt (and Washington, D.C. for North America); the every-minute cron | $150 | $1,620 | $8,670 |
| **Neon** | Databases on the Scale plan: compute $0.222 per unit-hour, storage $0.35/GB, restore history $0.20/GB, public data transfer $0.09/GB beyond 500 GB per project | $330 | $1,460 | $6,290 |
| **Container host (Render)** | The job worker (S2), the change feed's "nothing changed" answers with a small shared memory store (S3), the PDF renderer from 1,000 tenants (F7) | $110 | $590 | $1,550 |
| **Resend** | Email from the platform, and from tenants' own domains (F15) | $40 | $380 | $1,200 |
| **Sentry** | Error reports, EU region | $29 | $80 | $200 |
| **Better Stack** | Uptime checks, status page, phone alerts for one person (S8) | $34 | $60 | $75 |
| **AWS** | Files in S3 and their copy in a second region, virus scanning, key management (F2, F12) | $25 | $175 | $900 |
| **Independent backups** | Nightly copies outside Frankfurt, write-once, 30 daily and 3 monthly (S7) | $40 | $150 | $550 |
| **GitHub** | Code hosting and CI minutes | $25 | $40 | $60 |
| **Domain names** | Four names: main, fallback email, file downloads, tenant addresses (open questions D5, D6), at $10–15 a year each | $5 | $5 | $5 |
| **Infrastructure total** | | **≈ $790** | **≈ $4,560** | **≈ $19,500** |
| **AI** (middle case, below) | Anthropic API | $540 | $5,400 | $27,000 |
| **Running cost** | | **≈ $1,330** | **≈ $9,960** | **≈ $46,500** |
| Payment fees (illustrative, at $20 per seat) | Stripe cards, Billing and Tax | ≈ $1,400 | ≈ $15,000 | ≈ $75,000 |

### Before launch

Before launch (no tenants), the bill is about $100 a month ($60–150):

- Vercel Pro: $20.
- Neon on the cheaper Launch plan with small compute: about $25.
- Resend: $0–20.
- Sentry: $0–29.
- GitHub: $5–25.
- Domain names: $5.
- A few AI test calls.

Move Neon to Scale with the first paying customer.

### How the larger lines were worked out

**Vercel** (rates for Frankfurt; North America is cheaper per request):

| Item | 100 tenants | 1,000 tenants | 5,000 tenants |
| --- | --- | --- | --- |
| Pro plan | $20, with $20 of usage included | $20, with $20 of usage included | $20, with $20 of usage included |
| CDN requests | $100 flat-rate tier: 50 million requests and 50 TB of transfer | 330 million × $2.60 plus 110 million × $2.00 = $1,078 | 1.65 billion × $2.60 plus 550 million × $2.00 = $5,390 |
| Function calls | $5 | $53 | $264 |
| Active CPU | $22 | $208 | $1,039 |
| Memory | $15 | $137 | $687 |
| Data transfer beyond the 1 TB included | — | $65 | $924 |
| Origin transfer | $7 | $74 | $370 |

Above 150 million requests a month the flat-rate tiers stop and everything is billed on demand.

**Neon** (Scale plan):

- **100 tenants:**
  - the tenant database averaging 1.25 compute units: $203;
  - the platform database at 0.5 units: $81 (it is read on every request for sessions and billing state);
  - staging and preview branches: $20;
  - storage and restore history: $24;
  - public transfer: within the 500 GB included.
- **1,000 tenants:**
  - compute of 7.5 units on average: $1,249;
  - storage and history: $139;
  - public transfer to Vercel beyond 500 GB in the EU project: $74.
- **5,000 tenants:**
  - 30 units: $4,928;
  - storage of 1.5 TB and history: $658;
  - public transfer: $702.
- **The cheaper Launch plan** ($0.106 per unit-hour) would cut the compute part by about half. It has no uptime commitment and only 7 days of restore history, so it is used only before launch (see "What the reliability targets cost").

**Container host (Render):**

- **100 tenants:** Pro workspace $25, one small worker $25, two small change-feed instances $50, and a 256 MB shared memory store $10.
- **5,000 tenants:**
  - Europe: 3 workers, 4 change-feed instances and 2 PDF renderers at $85 each, plus a larger memory store: about $795.
  - North America: about $350.
  - Bandwidth: about 2 TB at $0.15/GB, $290.
  - Workspace: $25.
  - Staging: $85.

**Resend:**

- **100 tenants:** Pro ($20 for 50,000 emails) plus one block of 100 extra domains ($20).
- **1,000 tenants:** Scale for 500,000 emails ($350), plus a dedicated IP address ($30).
- **5,000 tenants:** Scale for 2.5 million emails ($1,150), one block of extra domains, because Scale includes 1,000 ($20), and a dedicated IP address ($30).
- **Amazon SES** would cost about $250 at 5,000 tenants ($0.10 per 1,000 emails; read on 5 December, not re-read). That is open question E2.

**AWS:**

- **At 5,000 tenants:**
  - 10 TB of files at about $0.0245/GB and a copy in a second region: $490;
  - scanning about 1 TB of new files: $90;
  - about 2.5 TB of downloads at $0.09/GB: $225;
  - copying to the second region and key management: $50;
  - margin.
- **Unconfirmed:** the S3 price for Frankfurt could not be read on 7 December, so this line could be up to about 8 % higher or lower.

**Independent backups:**

- A nightly export moves roughly 60 % of the database's size (indexes are not exported). It goes from Neon over the private path ($0.01/GB, Scale plan only) to a job inside AWS, which stores compressed, write-once copies in another EU region.
- **At 5,000 tenants:** about 27 TB of transfer a month ($270), storage of the copies (about $200) and the job and its network endpoints (about $80).
- **Above about 500 GB per database:** a continuously updated copy replaces the nightly export.

---

## AI

The AI chat block is built and switched on in the paid plan (`docs/DECISIONS.md`, `OWNER:` lines). The figures below use the default of open question C2, which the owner has not answered yet: Claude Sonnet 5.5 for chat on the launch plan, Opus 5.5 for upper plans later, Haiku 5.5 for background work.

| | Price per million tokens, in / out (7 Dec 2026) |
| --- | --- |
| Claude Opus 5.5 | $4 / $20 |
| Claude Sonnet 5.5 | $2 / $10 |
| Claude Haiku 5.5 | $0.10 / $0.50 (prompts up to 100,000 tokens); $0.50 / $2.50 above |
| Cached input (prompt caching) | 0.1× the input price |
| Batch work | 50 % off |
| Processing only in the US | 1.1× (Anthropic's own API has no EU option) |
| Claude on Amazon Bedrock or Google Cloud regional endpoints (for example the EU) | +10 % |

**Cost of one question.** Most answers take about three model turns. Each turn re-sends the instructions, the tool descriptions, the conversation and the records the tools fetched. The built limit is 6 turns with up to 4 tool calls each. That is about 15,000 tokens in and 2,000 out, including the model's reasoning:

- input: 15,000 × $2 per million = $0.03;
- output: 2,000 × $10 per million = $0.02;
- total: **about $0.05 on Sonnet 5.5**, or about $0.10 on Opus 5.5.

Long conversations or large records can cost two to three times that. The build does not use prompt caching yet; with it, the repeated part of each turn costs a tenth.

| Case | Per seat a month | 100 tenants | 1,000 tenants | 5,000 tenants |
| --- | --- | ---: | ---: | ---: |
| Low: 1 question, plus a little background work | $0.07 | $140 | $1,400 | $7,000 |
| **Middle: 5 questions at $0.05, plus $0.02 of background work on Haiku** | **$0.27** | **$540** | **$5,400** | **$27,000** |
| High: 20 questions at $0.075, plus $0.05 of background work | $1.55 | $3,100 | $31,000 | $155,000 |

Controls that already exist or are planned:

- **A daily cap of 200 questions per tenant** (`limits.aiRequests`, built), which staff can change per tenant. At $0.05 a question, one tenant can spend at most about $10 a day.
- **A monthly allowance per plan**, then metered billing or a stop (C2, F13).
- **Prompt caching** (a change inside `askModel`) and **batch prices** for background work.
- **Opus 5.5 only on upper plans**, priced to cover about twice the cost per answer.

**EU processing.** Anthropic's own API processes data globally or in the US only, and keeps workspace data in the US. Tenant records sent to the AI chat therefore leave the EU. Routing EU tenants through Claude on Amazon Bedrock's EU endpoints adds about 10 % to this line (F13; open questions B1 and E5).

---

## Payment fees

The company is in Sweden, is the legal seller and uses Stripe Tax. Stripe's prices for Sweden (7 Dec 2026):

| Fee | Rate |
| --- | --- |
| Standard cards from the EEA | 1.5 % + 1.80 kr |
| Premium and business cards from the EEA | 2.8 % + 1.80 kr |
| UK cards | 2.5 % + 1.80 kr |
| Cards from outside the EEA | 3.15 % + 1.80 kr |
| Currency conversion | + 2 % |
| Stripe Billing (subscriptions) | 0.7 % of billed volume; annual plans from $620/month, custom above $1 million a month |
| Stripe Tax | 0.5 % per transaction where the company is registered to collect tax |

Blended rates:

- **European customers:** about 2.7 % with standard cards, about 4 % with business cards; **about 3.5 % as a blend**.
- **Customers paying with cards from outside Europe:** about 4.4 %, or about 6.4 % when the currency is converted. Holding US dollars without conversion avoids the extra 2 %.
- **The fixed 1.80 kr per charge** is negligible on a monthly invoice of a whole tenant.

**Example only (the price is open question C1).** At $20 per seat a month, revenue would be $40,000, $400,000 and $2 million a month, and fees about $1,400, $15,000 and $75,000. At the largest scale, ask Stripe for custom Billing pricing.

---

## What the reliability targets cost

The targets are design targets, measured and published, not a contract (open question B3).

| Target | How the kept stack meets it | What it adds to the bill |
| --- | --- | --- |
| **99.9 % availability** (about 45 minutes of downtime a month at most) | <br>– The database on Neon's Scale plan, which commits to 99.95 % for compute. <br>– Production databases never sleep. <br>– The apps on Vercel's CDN. <br>– The change feed on two instances. <br>– One-click rollback of code. <br>– Uptime checks every minute with phone alerts. <br>Vercel Pro and Render below Enterprise make no uptime commitment, which is why the figure is a target | Scale instead of Launch: about +$160, +$650 and +$2,580 a month at the three scales. A second change-feed instance: about $25–85 per region. Better Stack: $34–75 |
| **At most 5 minutes of data lost** | Neon keeps the history needed to restore the database to any moment in its window: 30 days on Scale, 7 on Launch. A failure or a bad change loses at most minutes. This is timed once on the hosted database before the first paying customer (`docs/HUMAN_TODO.md` item 12.9) | Included in the Neon line (restore history at $0.20/GB) |
| **Back online within 4 hours** | A restore runs side by side as a database branch (`docs/RUNBOOK.md`), then the apps are pointed at it. Bad code is rolled back on Vercel in one click | Nothing extra |
| **Losing the whole Frankfurt region** | Up to a day by default (open question D4): nightly copies outside Frankfurt and a rehearsed redeploy in another EU region (S7) | The independent backups line: $40, $150, $550 |
| A standby region, to recover a whole region within hours | A priced enterprise option (D4), not in the totals | Roughly doubles the database cost it covers |

---

## Costs that depend on use, outside the totals

| Item | Unit cost | Who should pay |
| --- | --- | --- |
| **Dedicated databases** (S6) | About $40–700 a month each on Neon Scale. A small one awake only in working hours costs about $40. A large, always-busy one with 200 GB costs $400–700 | Enterprise add-on, priced at three times cost or more (C1) |
| **Company single sign-on and user provisioning** (F12) | Through Better Auth: no fee per connection. Through WorkOS, only if Better Auth falls short (E1): $125 per connection for the first 15, $100 for 16–30, $80 for 31–50, $65 for 51–100, custom above. For example, 15 connections cost about $1,900 a month; 90 cost about $7,600 | Higher plans (C1) |
| **More tenant sending domains** (F15) | Resend: $20 a month per 100 domains above the 1,000 included in Scale | The plan with custom domains |
| **A standby region** (D4) | Roughly doubles the database line it covers | Enterprise option |
| **Vercel Enterprise** (an uptime commitment, EU-only handling of traffic) | Price not published; quote needed | Only if a customer requires it |
| **An e-invoicing provider** (M2) | From about €500 a month plus usage (read 5 December, not re-read) | The invoicing module's price |

---

## Outside people and certification

**Not on this bill:** a human security engineer, a standing reviewer and a penetration test. Claude does all work and all review (`docs/REQUIREMENTS.md` sections 1 and 12).

**Outside the totals** (the accountant from the first sale; the rest optional or later):

| Item | When | Rough size |
| --- | --- | --- |
| SOC 2 Type II: a compliance-automation tool and an external auditor; ISO 27001 later if buyers ask | Only if and when the owner pursues certification | **Unconfirmed estimate:** roughly $15,000–50,000 for the first year, then somewhat less each year. Get quotes first, and before an audit period ask the auditor whether Claude's way of working counts as the separation of duties auditors expect (`docs/plan/RISKS.md`, risk 9) |
| Optional: a lawyer's look at the legal texts and licences, if the owner wants it. The licence review itself (checklist item 12.6) is done by Claude | Before the first paying customer | A few hundred to a few thousand dollars, once (unconfirmed) |
| Accountant for tax registrations and filings | From the first sale | Ongoing; quote needed |
| Cyber insurance (checklist item 12.11) | Considered before the first paying customer | Quote needed |

## Not included anywhere above

- **The owner's own tools,** including the Claude Code subscription used to build.
- **Taxes** on the vendors' invoices.
- **Lines that grow with use** and are listed above: dedicated databases, WorkOS, a standby region, Vercel Enterprise.

---

## What moves the numbers most

| Lever | Effect | Control |
| --- | --- | --- |
| How many requests go through Vercel | About $5,400 of the $8,700 Vercel line at 5,000 tenants: each million requests costs $2.60 in Frankfurt, plus function costs | <br>– The change feed (S3) cuts the number of checks and answers most of them without the database; it is assumed above. <br>– Serve the checks from the container host on its own address, or put Cloudflare in front (the fallback already named for open question E4; $0.30 per million requests on Workers, read 5 December). That could save about $3,000–4,500 a month at 5,000 tenants. <br>– Ask Vercel for Enterprise pricing at that size |
| AI use | The largest line, with a twenty-fold spread between the low and high cases | Plan allowances (C2); prompt caching (not built yet); Haiku and batch prices for background work; the daily cap per tenant |
| Neon plan | Scale costs about twice Launch per compute hour | Launch until the first paying customer; Scale from then on, for the uptime commitment and 30-day restore |
| Database compute and data transfer | The second-largest infrastructure line | Measure the write cost per save; S3 and S9 move repeated reads off the database; open a new shared database only at its trigger (about 2,000 tenants or 1 TB, S6) |
| Email provider | Resend about $1,200 against Amazon SES about $250 at 5,000 tenants | Switch behind `sendEmail` if open question E2 or the bill calls for it |
| Opening North America | About $400–500 a month at 1,000 tenants (a second set of container services and a second database) | Open it with the first customer who requires North American hosting (S7), not before |

## Checking these figures later

After each roadmap group, replace the assumptions with measurements and the estimates with real bills (`docs/plan/ROADMAP.md`, "Rules for staying on course"). The figures to measure: requests per seat per day, database size and compute per tenant, emails per seat, AI questions per seat and cost per question. The usage counters that are already built (R47), and the usage screens in the staff app, record these per tenant. So the cost of serving any one tenant can be compared with what it pays.

---

## Sources (read 7 December 2026 unless marked)

| Vendor | Page | What was read |
| --- | --- | --- |
| Vercel | https://vercel.com/pricing · https://vercel.com/docs/plans/pro-plan | Pro $20 per deploying seat with $20 of usage included; viewer seats free |
| Vercel | https://vercel.com/docs/pricing/regional-pricing/fra1 · https://vercel.com/docs/pricing/regional-pricing/iad1 | <br>– Frankfurt: CDN requests $2.60 per million, Fast Data Transfer $0.15/GB, Fast Origin Transfer $0.06/GB, active CPU $0.184 per hour, memory $0.0152 per GB-hour, Blob $0.025/GB-month, Queues $0.78 per million operations. <br>– Washington, D.C.: CDN requests $2.00 per million, CPU $0.128 per hour, memory $0.0106 per GB-hour |
| Vercel | https://vercel.com/docs/functions/usage-and-pricing | Function calls $0.60 per million; no CPU or memory allowance on Pro |
| Vercel | https://vercel.com/docs/pricing/flat-rate-cdn · https://vercel.com/docs/manage-cdn-usage | <br>– Included with Pro: 1 million requests and 1 TB. <br>– $20 for 10 million, $100 for 50 million, $300 for 150 million, with 50 TB each; on demand above. <br>– Function requests also count as CDN requests |
| Vercel | https://vercel.com/docs/cron-jobs/usage-and-pricing · https://vercel.com/docs/limits | Cron as often as once a minute on Pro (once a day on Hobby); domains per project unlimited (soft limit 100,000); Enterprise price not published |
| Neon | https://neon.com/pricing · https://neon.com/docs/legal/sla | <br>– Compute: Launch $0.106 and Scale $0.222 per unit-hour. <br>– Storage $0.35/GB-month; restore history $0.20/GB-month, 7 days (Launch) or 30 days (Scale). <br>– Data transfer: 500 GB per project included, then $0.09/GB; private networking $0.01/GB (Scale). <br>– 99.95 % commitment for compute on Scale |
| Resend | https://resend.com/pricing | <br>– Pro: $20 for 50,000 or $35 for 100,000 emails, 10 domains, $0.90 per 1,000 extra. <br>– Scale: $90 (100,000) to $1,150 (2.5 million), 1,000 domains. <br>– Extra domains: $20 per 100. <br>– Dedicated IP: $30 |
| Sentry | https://sentry.io/pricing/ | Team $29/month ($26 yearly) with 50,000 errors, 5 million spans, 5 GB of logs; Business $89/month |
| Stripe | https://stripe.com/en-se/pricing · https://stripe.com/billing/pricing · https://stripe.com/tax/pricing | Card fees for Sweden; Billing 0.7 %; Tax 0.5 % |
| Anthropic | https://platform.claude.com/docs/en/about-claude/pricing · https://platform.claude.com/docs/en/manage-claude/data-residency | Model prices; cached input 0.1×; batch 50 % off; US-only processing 1.1×; Bedrock and Google Cloud regional endpoints +10 % |
| Render | https://render.com/pricing | <br>– Pro workspace $25; Scale $499. <br>– 1 CPU / 2 GB $25; 2 CPU / 4 GB $85; 4 CPU / 8 GB $175. <br>– 25 GB bandwidth included, then $0.15/GB. <br>– Key Value 256 MB $10 |
| Better Stack | https://betterstack.com/pricing | Free: 10 monitors and a status page; responder $29 (yearly) or $34 (monthly); 50 more monitors $21–25; another status page $12–15 |
| WorkOS | https://workos.com/pricing | SSO and directory sync per connection: $125 (1–15), $100 (16–30), $80 (31–50), $65 (51–100), custom above |

### Prices that could not be confirmed

| Price | Status | Range used |
| --- | --- | --- |
| Amazon S3 storage in Frankfurt | The price page did not show regional figures on 7 Dec | $0.023–0.0265 per GB-month ($0.0245 read on 5 Dec) |
| AWS malware scanning | Read on 5 Dec, not re-read | $0.09 per GB |
| Amazon SES | Read on 5 Dec, not re-read | $0.10 per 1,000 emails |
| Sentry's price per extra error above the Team plan | Seen only in search results, not on Sentry's own page | About $0.0002–0.0004 per error; the Sentry line uses $80 and $200 |
| Render memory store larger than 256 MB | Not read | About $30 a month assumed at 5,000 tenants |
| Whether a Vercel rewrite to the container host is billed as a CDN request plus origin transfer | Not stated on the pages read | Assumed, as above |
| GitHub Actions | Not re-read | $25–60 a month |
| Domain names | Only seen on resellers' pages, not a registrar's own price list | $10–15 a year each |
| Vercel Enterprise | Not published | Quote needed |
| SOC 2 and ISO 27001 audit and software | Planning estimate | $15,000–50,000 for the first year |
| Cloudflare Workers ($0.30 per million requests) and the e-invoicing provider | Read on 5 Dec, not re-read | As stated |
