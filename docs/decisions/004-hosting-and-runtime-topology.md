# 004. Hosting and runtime topology

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. The services are standard containers and static files; moving them is days of work, not a redesign. The split into edge, regions and control plane is the lasting part.
- **Covers:** hosting, CDN, environments, preview deployments, CI/CD, release and rollback; where each part of the system runs; how the parts talk to each other; what keeps working when one part is down.

## In plain language

The system runs in three layers, each on a managed service chosen for that job:

1. **The edge** (Cloudflare): the front door. It answers on every hostname (the shared address, every tenant subdomain and every custom domain), serves the app's files from locations near the user, blocks attacks, and forwards data requests to the right region.
2. **The regions** (Render + Neon): where the work happens. Each region has a set of identical API and background-worker processes that hold no data themselves, and one or more databases. A region's processes together with one shared database are called a **cell**. One cell in the EU to start; a North American cell when the first NA tenant needs it. A tenant that buys a database of its own gets a separate database served by the same regional processes.
3. **The control plane** (Render + Neon, EU): the staff console's API, the central sign-in service, and the platform database that knows about tenants, people, plans and templates. **It cannot read tenant business data**: it has no login for the tenant databases.

A small number of single-purpose services sit beside these: AWS for email, file storage and EU-hosted AI; WorkOS for sign-in; Stripe for payments; Sentry and Better Stack for monitoring.

On day one this is small: five small server processes and one database project in Frankfurt (see "What actually runs on day one").

## Options considered (facts checked 5 December 2026)

### Where the API and worker run

| Option | Finding | Verdict |
| --- | --- | --- |
| **Render** | Regions include Frankfurt, Virginia and Ohio. Web services, background workers and scheduled jobs are native. 2 vCPU / 4 GB: $85/month per service; Pro workspace $25/month flat. Zero-downtime deploys, rollback from the dashboard, a full preview environment per pull request, autoscaling, private link to AWS-hosted services ($30/month). SOC 2 Type II and ISO 27001. https://render.com/pricing , https://render.com/docs/regions , https://render.com/docs/preview-environments | **Chosen** |
| AWS ECS Fargate (Express Mode) | About $83/month for the same size in Frankfurt plus a load balancer. Most enterprise-credible; but networks, load balancers, permissions and task definitions are the owner's to operate, and there are no built-in preview environments. AWS App Runner, the simple option, is closed to new customers. https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-overview.html , https://docs.aws.amazon.com/apprunner/latest/dg/apprunner-availability-change.html | Runner-up and exit path |
| Fly.io | Cheaper compute, but no one-click rollback, no native scheduled jobs, and in 2026 a change of chief executive and a shift of focus to another product. https://fly.io/blog/kurt-scott-money-sprites/ | Rejected |
| Railway | No Frankfurt region; platform-wide outage in May 2026 when its cloud provider suspended its account; 20 custom domains per service. https://docs.railway.com/reference/regions | Rejected |
| Google Cloud Run | Solid, about $116–139/month for the same size; would add Google Cloud as a vendor used for nothing else. https://cloud.google.com/run/pricing | Rejected |
| Vercel Functions | Cannot run a long-lived worker (maximum 800 seconds). https://vercel.com/docs/functions/limitations | Rejected for the API |
| Cloudflare Workers for the API itself | 128 MB of memory per isolate is a hard ceiling. Imports, exports, report generation and document handling would hit it in ways that pass tests and fail in production. https://developers.cloudflare.com/workers/platform/limits/ | Rejected for the API; used at the edge |
| Cloudflare Containers | Generally available since April 2026, but designed to sleep when idle, not for always-on services. https://developers.cloudflare.com/containers/platform-details/architecture/ | Rejected |

The facts that eliminated an option here were each read once on the date shown. They are re-checked in phase 0 before any account is opened (see `STACK.md`, "How the facts were checked").

### The edge

Cloudflare is chosen in decision 015 because of custom domains. It also serves the static app files at no charge per request (https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), which removes the need for a separate front-end host.

### One control plane or none

| Option | Verdict |
| --- | --- |
| No separate control plane: tenant list, plans and staff tools live in the first tenant database, served by the tenant API | Rejected. It is less to run on day one, but it puts the staff console and every tenant's business data behind the same database login, and the second region would then force a painful split of live data. |
| A fully separate control plane from day one, with its own database project and private network | Deferred. Correct at scale; more than a platform with no tenants needs. |
| **Logically separate from day one, physically shared until it matters** | **Chosen.** Separate services, separate database, separate logins that cannot connect to each other's database, inside one database project. Splitting later is a configuration change, not a data migration. |

## Decision

```
                      users' browsers / installed app / tenant integrations
                                          │
        ┌─────────────────────────────────▼──────────────────────────────────┐
        │  EDGE — Cloudflare                                                  │
        │  TLS for app.mydomain.com, *.mydomain.com, custom domains           │
        │  firewall, rate limits · static app files                           │
        │  hostname or API key → tenant → region · signs what it forwards     │
        └───────┬───────────────────────┬────────────────────────┬───────────┘
                │ /api (tenant data)     │ /api (tenant data)      │ admin. / auth.mydomain.com
        ┌───────▼────────┐       ┌───────▼────────┐        ┌──────▼──────────┐
        │ REGION eu      │       │ REGION na      │        │ CONTROL PLANE   │
        │ Render Frankfurt│      │ Render Virginia │        │ Render Frankfurt│
        │  api ×2+       │       │  api ×2+       │        │  admin-api      │
        │  worker ×1+    │       │  worker ×1+    │        │  auth           │
        │  PDF renderer  │       │  PDF renderer  │        │                 │
        │ Neon Frankfurt │       │ Neon US East   │        │ Neon Frankfurt  │
        │  shared db eu-1│       │  shared db na-1│        │ platform database│
        │  dedicated dbs │       │  dedicated dbs │        │                 │
        └───────▲────────┘       └───────▲────────┘        └──────┬──────────┘
                └── signed internal calls (suspend, revoke, entitlements) ──┘
                    usage figures travel the other way; no shared database login

          Beside every region: AWS S3 (one file bucket per region) · AWS SES (email) · AI provider
          Global: WorkOS (sign-in) · Stripe (payments) · Sentry, Better Stack (monitoring)
          Separate trust zone, added when first needed: Cloudflare Workers for Platforms (staff scripts)
```

There are **four deployable services** written by the platform (`api`, `worker`, `admin-api`, `auth`) **plus one ready-made PDF renderer container per region** (decision 021). The API and worker processes of a region serve every database in that region, shared and dedicated, and choose the database per request. The sign-in service is needed only when someone signs in; requests from people already signed in are checked inside their region (decision 014).

### What actually runs on day one

| Piece | Day one | Added when |
| --- | --- | --- |
| Render (Frankfurt) | `api`, `worker`, `admin-api`, `auth`, PDF renderer: one small instance each while building; a second `api` instance from the first paying tenant | More `api` instances automatically under load; a North American set with the first NA tenant |
| Neon | **One project holding two databases**: the platform database and the first EU cell database, on the Launch plan | Separate projects with the second cell or the move to the Scale plan, whichever comes first; one project per dedicated database when one is sold |
| Cloudflare | One zone, the edge router, the hostname directory, custom hostnames | Business plan when an uptime commitment is needed; the script sandbox when the first customer needs staff scripts (phase 8) |
| AWS | One file bucket in the EU region, email sending, encryption keys, a backup bucket in a separate account | A bucket per further region |
| WorkOS, Stripe, Sentry, Better Stack, GitHub | One account each | AI provider from phase 6 |

The two databases are kept **logically separate** from the first day: different logins, each denied the right to connect to the other database by PostgreSQL itself, and no query that joins across them. That discipline is cheap now and very expensive to retrofit.

### How a request is routed

1. The edge finds the tenant and its region in a small edge key-value store. The key is the hostname (subdomains and custom domains), the API key's prefix (integrations), or the tenant in the request path (shared address). Known hostnames are cached for at most a minute. **An "unknown hostname" answer is never cached**, so a newly connected domain works at once. A removed hostname stops resolving within that minute.
2. Requests for app files are answered at the edge. Requests under `/api` are forwarded to that region's API with a **signed header** carrying the tenant the edge resolved and a timestamp. The API verifies the signature on every request and refuses anything that did not come through the edge, so the firewall and rate limits cannot be bypassed by calling a server directly.
3. The API verifies the caller, checks that the tenant in the path, the tenant from the hostname and the tenant of the session or key all agree (decision 003), picks that tenant's database from the tenant directory, and does its work inside `withTenant` (decision 006). Each database refuses tenants it does not host.

Because the API lives under the same hostname as the app, cookies are first-party on every hostname and no cross-site configuration is needed.

### Who can reach which database

| Service | Database login | Reaches |
| --- | --- | --- |
| `api`, and `worker` job handlers | `app_client` | Tenant tables in its own region, always through row-level security |
| `worker` dispatcher | `app_dispatch` | Identifiers and timestamps across tenants; no business table |
| `admin-api`, `auth` | `app_control` | The platform database only |
| The delivery pipeline and named maintenance jobs | `platform_ops` | Bypasses row-level security; never a request handler |

- **The admin API holds no credential for any cell database.** Its configuration contains only the platform database's connection details. Staff who need to look inside a tenant are given a signed access-grant token (one tenant, one role, at most one hour) and go through that region's tenant API like any other caller (decisions 006, 012). A break-in at the staff console therefore does not open tenant business data.
- **Network level.** While both databases share one Neon project (day one), the barrier is the login: `app_control` is not permitted to connect to the cell database, and the cell logins are not permitted to connect to the platform database. From the moment the databases are in separate projects, each cell database additionally accepts connections only from its own region's API and worker over private networking (a Scale-plan feature; availability and price to be confirmed in phase 0), so the admin API has no network route to tenant data at all.

### How the control plane and the regions talk

Some decisions are made in the control plane and must take effect inside a region: a tenant is suspended, a plan's entitlements change, a person is removed from a tenant, a session is revoked, a hostname is connected or removed.

- **Mechanism:** the control plane records the change in the platform database together with a delivery entry in the same transaction, then calls an internal endpoint on the region's API. The call is authenticated with a signature and a timestamp (so it cannot be forged or replayed) and is retried until the region acknowledges it. Inside a region, calls use Render's private network; between regions they cross the public internet, encrypted.
- **Stated maximum delay: 60 seconds** in normal operation, counting both the delivery and the short caches inside the API processes (session and entitlement checks are cached for at most 60 seconds).
- **If a region cannot be reached,** the entry stays queued and an alert fires after five minutes. An hourly reconciliation compares each region's copy of tenant status, entitlements and memberships with the platform database and repairs any difference, so a lost message cannot leave a suspended tenant active indefinitely.
- **The other direction:** each region pushes its usage figures (API calls, storage, seats, AI tokens) to the control plane at least hourly through the same kind of authenticated call. The control plane never logs in to a cell database to collect them.

### Availability target and what happens when a part is down

The design target at launch is **99.5 % availability** (about 3.6 hours of downtime a month at worst). 99.9 % is a later goal, to be claimed only once a year of measurements exists. The reason for the modest figure is honesty about the chain: a request depends on Cloudflare, Render and Neon at once, on self-serve plans, and the platform cannot be more available than those three together.

| If this is down | What users notice |
| --- | --- |
| The sign-in service or WorkOS | People already signed in keep working. New sign-ins wait. |
| The control plane (`admin-api`, platform database) | Tenant apps keep working. Signup, plan changes and the staff console wait; changes for the regions queue up. |
| A region's worker | Screens and saving work. Emails, workflows, webhooks and PDFs wait in the outbox and are done when it returns; nothing is lost. |
| The PDF renderer | PDFs wait; everything else works. |
| The AI provider | The assistant says it is unavailable; everything else works. |
| File storage | Files cannot be opened or uploaded; records work. |
| A region's database | That region's tenants are down until it recovers or is restored (decision 025). |
| The edge (Cloudflare) | Everything is unreachable. This is the one dependency with no degraded mode. |

One tenant cannot take a region down for the others: the API caps how much simultaneous database work any single tenant may hold (decision 006), on top of rate limits, statement time limits and fair queues.

### Environments

| Environment | Purpose | Made of |
| --- | --- | --- |
| Local | Development and the fast test loop | PostgreSQL in a container, fakes for every vendor |
| Preview | One per pull request; what the owner clicks through | Render preview environment, a Neon database branch of the **seeded demo database** (never of production), a Cloudflare preview deployment |
| Staging | Permanent rehearsal copy with demo tenants; migrations and rollouts are tried here first | Small instances of everything |
| Production | EU region and control plane first; NA region later | As in the diagram |

### Delivery

- **CI/CD on GitHub Actions:** every change runs `pnpm verify`; merging to the main branch builds, applies database migrations, deploys, runs smoke tests and rolls back automatically if they fail. (*CI/CD* means the automated pipeline that checks and ships every change.)
- **The coding agent never receives production credentials.** Claude Code works on the local and preview environments only. Production deployments, migrations and maintenance jobs run in the pipeline, using secrets held in a protected pipeline environment that requires the owner's approval for each production run. The `platform_ops` login exists only there and in the maintenance-job runner, and every use is written to the platform audit log (decision 006).
- **Migrations are plain SQL files**, written out in full and kept in the repository, so that what will run against the database is exactly what was checked. Four guards apply to every one:
  1. **A migration linter**: an automated check that rejects dangerous statements before they can be merged, for example anything that would lock a large table for a long time, rewrite a whole table, or drop something still in use.
  2. **Lock and statement timeouts**: a migration that cannot get its lock within a few seconds gives up and is retried later instead of making every user wait behind it.
  3. **Expand → backfill → contract**: add the new shape first; copy existing data into it in small batches as a background job; remove the old shape only in a later release. The previous version of the code keeps working throughout, so a code rollback is always safe.
  4. **A dry run on a production-size copy**: the pipeline (and only the pipeline) makes a Neon branch of the production database, runs the migration there, and records how long it took and which locks it held. A migration that would be slow or blocking on real data is found there, not in production. The branch is deleted when the run ends. No person, no developer machine and no coding agent is ever given a credential to it.
- **Partitioned tables** (decision 006) have their indexes built part by part, each without blocking writes; the migration tooling generates those steps.
- **A migration runner** applies each migration to staging, then one production database, then the rest (shared and dedicated alike), recording each database's schema version in the platform database. Code is not deployed to a region whose databases are on a schema too old or too new for it.
- **Three independent kinds of rollback:** code (Render, one click), configuration (a tenant's previous release, decision 009), and data (point-in-time restore, decision 025).
- **Infrastructure is described in files** in the repository (a Render blueprint; Terraform-style definitions for Cloudflare and AWS), so nothing depends on someone remembering what was clicked.

## Consequences

- **Nine outside services in total:** Cloudflare, Render, Neon, AWS, WorkOS, Stripe, Anthropic (AI for North American tenants; EU tenants are served through AWS), and two small monitoring tools (Sentry, Better Stack); **plus GitHub** for the code. Each does one job the platform should not build. See `STACK.md` for the exit path of each.
- Four services and a renderer are more to deploy than one, even on day one. The alternative (one process doing everything) was rejected because it would put the staff console, the sign-in service and tenant data behind the same credentials.
- A dedicated database is not a separate set of servers. It adds a database and a small connection pool to the regional processes, and has its own running cost (`COSTS.md`); the regional processes are shared.
- Changes made in the control plane take up to a minute to bite inside a region. A suspended tenant or a removed user can therefore keep working for up to 60 seconds. This is stated in the security documentation rather than hidden.
- Every data request crosses the edge and then the public internet to Render (encrypted, signed and verified). The added latency is a few milliseconds within a region.
- Requests are processed at the Cloudflare location nearest the user. Guaranteeing that *processing in transit* stays inside the EU needs Cloudflare's Enterprise data-localisation add-on (https://developers.cloudflare.com/data-localization/). Data *at rest* is in the tenant's region regardless. Logged in `OPEN_QUESTIONS.md`.

## When to revisit

- A large customer requires everything on one hyperscale cloud: move API and worker containers to AWS ECS in the same regions. Nothing else changes.
- Render shows repeated incidents or changes its terms: same exit.
- More than a few hundred dedicated databases in one region: give them their own API and worker processes (decision 006).
- Measured availability over a year supports it: raise the target to 99.9 % and consider a standby region (decision 025).
- Monthly edge request charges become material (see `COSTS.md`): replace change-feed polling with a held-open stream.
