# 004. Hosting and runtime topology

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium. The services are standard containers and static files; moving them is days of work, not a redesign. The split into edge, cells and control plane is the lasting part.
- **Covers:** hosting, CDN, environments, preview deployments, CI/CD, release and rollback; where each part of the system runs.

## In plain language

The system runs in three layers, each on a managed service chosen for that job:

1. **The edge** (Cloudflare): the front door. It answers on every hostname (the shared address, every tenant subdomain and every custom domain), serves the app's files from locations near the user, blocks attacks, and forwards data requests to the right region.
2. **The cells** (Render + Neon): where the work happens. A cell is the API, the background worker and the database for a group of tenants, all in one region. One cell in the EU to start; a North American cell when the first NA tenant needs it; more as the platform grows.
3. **The control plane** (Render + Neon, EU): the staff console's API, the central sign-in service, and the platform database that knows about tenants, people, plans and templates.

A small number of single-purpose services sit beside these: AWS for email, file storage and EU-hosted AI; WorkOS for sign-in; Stripe for payments; Sentry and Better Stack for monitoring.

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

### The edge

Cloudflare is chosen in decision 015 because of custom domains. It also serves the static app files at no charge per request (https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), which removes the need for a separate front-end host.

## Decision

```
                      users' browsers / installed app / tenant integrations
                                          │
        ┌─────────────────────────────────▼──────────────────────────────────┐
        │  EDGE — Cloudflare                                                  │
        │  TLS for app.mydomain.com, *.mydomain.com, custom domains           │
        │  firewall, rate limits · static app files · hostname → tenant → cell│
        └───────┬───────────────────────┬────────────────────────┬───────────┘
                │ /api (tenant data)     │ /api (tenant data)      │ admin.mydomain.com
        ┌───────▼────────┐       ┌───────▼────────┐        ┌──────▼──────────┐
        │ CELL eu-1      │       │ CELL na-1      │        │ CONTROL PLANE   │
        │ Render Frankfurt│      │ Render Virginia │        │ Render Frankfurt│
        │  api ×2+       │       │  api ×2+       │        │  admin-api      │
        │  worker ×1+    │       │  worker ×1+    │        │  auth           │
        │ Neon Frankfurt │       │ Neon US East   │        │ Neon Frankfurt  │
        │  cell database │       │  cell database │        │ platform database│
        └────────────────┘       └────────────────┘        └─────────────────┘
          Beside every cell: AWS S3 (files) · AWS SES (email) · AI provider
          Global: WorkOS (sign-in) · Stripe (payments) · Sentry, Better Stack (monitoring)
          Separate trust zone: Cloudflare Workers for Platforms (staff scripts)
```

Each cell also runs one small PDF renderer container (decision 021). The sign-in service is needed only when someone signs in; requests from people already signed in are checked inside their cell (decision 014).

### How a request is routed

1. The edge reads the hostname and looks it up in a small edge key-value store: hostname → tenant → cell. (On the shared address the tenant comes from the request path instead.)
2. Requests for app files are answered at the edge. Requests under `/api` are forwarded to that tenant's cell over an authenticated connection; a cell accepts traffic only from the edge.
3. The API verifies the caller, checks membership of the tenant, and does its work inside `withTenant` (decision 006).

Because the API lives under the same hostname as the app, cookies are first-party on every hostname and no cross-site configuration is needed.

### Environments

| Environment | Purpose | Made of |
| --- | --- | --- |
| Local | Development and the fast test loop | PostgreSQL in a container, fakes for every vendor |
| Preview | One per pull request; what the owner clicks through | Render preview environment, a Neon database branch with seeded demo tenants, a Cloudflare preview deployment |
| Staging | Permanent rehearsal copy with demo tenants; migrations and rollouts are tried here first | Small instances of everything |
| Production | EU cell and control plane first; NA cell later | As in the diagram |

### Delivery

- **CI/CD on GitHub Actions:** every change runs `pnpm verify`; merging to the main branch builds, applies database migrations, deploys, runs smoke tests and rolls back automatically if they fail.
- **Migrations are additive** (add the new shape first, remove the old one in a later release), so the previous version of the code keeps working and a code rollback is always safe.
- **A migration runner** applies each migration to staging, then one production cell, then the rest, recording each cell's schema version in the platform database. Migrations are rehearsed on a Neon branch (an instant copy of production data) before they touch production.
- **Three independent kinds of rollback:** code (Render, one click), configuration (a tenant's previous release, decision 009), and data (point-in-time restore, decision 025).
- **Infrastructure is described in files** in the repository (a Render blueprint; Terraform-style definitions for Cloudflare and AWS), so nothing depends on someone remembering what was clicked.

## Consequences

- Nine outside services in total: Cloudflare, Render, Neon, AWS, WorkOS, Stripe, Anthropic (AI for North American tenants; EU tenants are served through AWS), and two small monitoring tools (Sentry, Better Stack); plus GitHub for the code. Each does one job the platform should not build. See `STACK.md` for the exit path of each.
- Every data request crosses the edge and then the public internet to Render (encrypted and authenticated). The added latency is a few milliseconds within a region.
- Requests are processed at the Cloudflare location nearest the user. Guaranteeing that *processing in transit* stays inside the EU needs Cloudflare's Enterprise data-localisation add-on (https://developers.cloudflare.com/data-localization/). Data *at rest* is in the tenant's region regardless. Logged in `OPEN_QUESTIONS.md`.

## When to revisit

- A large customer requires everything on one hyperscale cloud: move API and worker containers to AWS ECS in the same regions. Nothing else changes.
- Render shows repeated incidents or changes its terms: same exit.
- Monthly edge request charges become material (see `COSTS.md`): replace change-feed polling with a held-open stream.
