# Stack

Prepared 5 December 2026.

## Summary in plain language

This is the list of technologies and outside services the platform will be built on: one row per layer, with what was chosen, what was rejected and why, the limits that were checked, where the facts came from, and how to leave if a vendor fails.

The pattern behind the choices:

- **One language everywhere** (TypeScript), and tools that are common enough for any developer hired later to know.
- **PostgreSQL does as much as possible**: business data, configuration, search, background jobs, reports. Fewer moving parts, and tenant isolation only has to be right in one place.
- **Buy what is not the product**: the front door and certificates (Cloudflare), servers (Render), the database service (Neon), files, email delivery and EU-hosted AI (AWS), sign-in (WorkOS), payments (Stripe), monitoring (Sentry, Better Stack).
- **Build what is the product**: the configuration engine, the record engine, permissions, blocks, formulas, workflows.
- **Every vendor sits behind an adapter** (a small piece of code that is the only place the vendor is mentioned), so the exit paths below are real.

### How the facts were checked

All facts were read from the vendors' own documentation and price pages on **5 December 2026** and recorded with a quotation. A second, adversarial check (three independent verifiers per fact) was run as well, but a usage limit stopped it after the custom-domain facts; it confirmed six facts and refuted one (a rate limit on another vendor's domain interface), which is not used anywhere in these documents. **Everything else was read once from the primary source and not cross-checked.** Prices and limits change: re-check a row before signing a contract that depends on it.

Terms used: an *adapter* is described above; an *exit path* is how to replace the choice; *GA* means generally available (no longer a preview).

---

## 1. Structure

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Language and runtime | **TypeScript 7 (strict) on Node.js 26 LTS**, front and back | Python or Go back end with a TypeScript front end: two languages, no shared types, twice the tooling for one builder | TypeScript 7.0 has no programmatic interface until 7.1 (release candidate 4 Dec 2026), so lint tooling stays on 6.0 for now | https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ · https://raw.githubusercontent.com/nodejs/Release/main/schedule.json | None needed; the language is the most widely used on the web |
| Repository | **One monorepo: pnpm 12 workspaces + Turborepo 2** | Nx: more machinery than needed. Separate repositories: forks and version drift | pnpm 12 was a rewrite (Aug 2026); exact version pinned | https://pnpm.io/blog/releases/12.0 | Standard workspace layout; any tool can read it |
| Package boundaries | **Import rules checked on every change; scan of built client files for admin markers** | Convention only: nobody reads the code, so rules must be mechanical | — | Decisions 001, 011 | — |
| Validation and schemas | **Zod 4**: one definition gives the type, the run-time check and the API description | Hand-written checks; JSON Schema written by hand | — | https://zod.dev | Schemas export to standard JSON Schema |
| API style | **REST described by OpenAPI 3.1, built with Hono 4** | tRPC and oRPC: excellent inside one codebase but not a public API for tenants. GraphQL: flexible queries make permission and cost control harder | Tenants' API and the apps use the same endpoints, since calls are metered | Decision 003 · https://hono.dev | The contract is a standard document; the server library can change behind it |
| API versioning, webhooks, rate limits | **Version in the path; additive changes only within a version; contract comparison in CI. Signed webhooks from the outbox with retries. Rate limits at the edge per tenant and per key** | A webhook vendor (Svix and similar): another party holding tenant data for something the outbox already does | — | Decision 003 | — |

## 2. Front end

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Rendering and routing | **Single-page app: React 19, Vite 8, TanStack Router** (typed routes, nested layouts, drawers and modals as addresses) | Next.js: server rendering adds little behind a login, binds hosting, and needed critical security fixes in October 2026. React Router 8 framework mode and TanStack Start 1.0 (October 2026): both add a server layer this design does not need | First-load budget 200 kB for the shell | https://nextjs.org/blog/nextjs-security-update-october-14-2026 · https://tanstack.com/blog/tanstack-start-1-0 · https://reactrouter.com/changelog | React is the common denominator; routes are data, so the router can be swapped |
| Local data, prefetch, optimistic saves, refresh | **TanStack Query inside the platform's own `data-client` package; change feed polled every 15 s (active) / 60 s (idle); commands with field-level merge** | Sync engines Zero, Electric, PowerSync: each needs permissions written a second time in its own format, database replication and an extra service per database. TanStack DB: release candidate only | Zero needs logical replication and its own hosted cache; Electric Cloud allows 200 databases below Enterprise; PowerSync prevents Neon scale-to-zero | https://zero.rocicorp.dev/docs/status · https://electric.ax/pricing · https://www.powersync.com/pricing · https://tanstack.com/db/latest/docs/overview | Blocks never fetch, so the mechanism inside `data-client` can be replaced |
| Block code on demand | **One file per block type, fetched on first use, kept by the service worker** | One big bundle: grows with every block type | — | Decision 010 | — |
| Design system, theming, right-to-left | **Tailwind CSS 4 + shadcn/ui components (on Base UI); themes as design tokens; direction-neutral layout rules; TanStack Table for lists** | Material UI, Ant Design: harder to restyle per tenant. AG Grid Enterprise: commercial licence per developer | shadcn/ui gained right-to-left support in January 2026 | https://ui.shadcn.com/docs/changelog · https://www.ag-grid.com/license-pricing/ | Components are copied into the repository and owned by it |
| Builder interface | **Own outline-and-canvas builder using dnd-kit; workflow editor using React Flow (`@xyflow/react`, MIT)** | Puck (page-builder library): still before version 1.0 | — | Decision 002, 010 | Internal to the `builder` package |
| Translation in the app | **i18next 27 with the browser's own formatting for dates, numbers and plurals** | A hosted translation service (Lokalise, Crowdin): another vendor before there are translators to use it | — | https://www.i18next.com | Standard file formats |
| Installable app and push | **vite-plugin-pwa 2 (service worker), standard Web Push** | Native apps: excluded by the brief. A push vendor: not needed | Firefox on desktop does not install web apps; iPhone/iPad push needs iOS 16.4+ and "Add to Home Screen" | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable | Web standards only |

## 3. Data and tenancy

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Database engine | **PostgreSQL 18** | MySQL: weaker row-level security and document support. A document database: no financial-grade integrity | PostgreSQL 19 was released 19 Nov 2026; adopt after its first maintenance releases | https://www.postgresql.org/docs/18/release-18.html | Not expected to change |
| Database host | **Neon** (Launch plan, then Scale) | Supabase: every dedicated database is an always-on instance from about $10/month. PlanetScale Postgres: every database a billed cluster. Aurora: more to operate; kept as exit | 10,000 pooled client connections per endpoint; real connections up to 4,000 by compute size; projects: 100 (Launch), 1,000 (Scale), more on request; compute to 56 CU; **no Canadian region**; default version PostgreSQL 18 | https://neon.com/pricing · https://neon.com/docs/connect/connection-pooling · https://neon.com/docs/introduction/regions · https://neon.com/docs/postgresql/postgres-version-policy | AWS Aurora PostgreSQL. Only standard PostgreSQL features are used. Note for that move: its connection proxy needs a literal `SET LOCAL` (https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/rds-proxy-pinning.html) |
| Shared and dedicated topologies; routing | **Cells**: a tenant directory maps tenant → cell; a dedicated database is a cell with one tenant | Database or schema per tenant by default: hundreds of thousands of tables, connections that grow with tenant count | Idle dedicated database on Neon costs storage only | Decisions 004, 006 | Same design on any PostgreSQL host |
| Tenant isolation | **`tenant_id` first in every key; forced row-level security; one access function; four automated test kinds** | Filtering in application code only: one forgotten filter leaks data | Tenant setting per transaction works through the connection pooler | https://www.postgresql.org/docs/current/ddl-rowsecurity.html · https://supabase.com/docs/guides/troubleshooting/rls-performance-and-best-practices-Z5Jjwv | — |
| Data access library | **Drizzle ORM**, migrations as plain reviewed SQL | Prisma: current default install is a release candidate of a new major version. Kysely: good, runner-up | Drizzle is before 1.0 (0.45 stable, 1.0 release candidate); cannot describe partitions | https://orm.drizzle.team/docs/rls · https://www.prisma.io/docs/orm/release-status | Kysely or plain SQL; migrations do not depend on the library |
| Migrations across many databases | **Own runner: staging → one cell → the rest; schema version per cell recorded; additive changes only** | Migrating per tenant: avoided by the shared schema | — | Decisions 004, 005 | — |
| Backups; restore, export, deletion per tenant | **Continuous history at the host (7 or 30 days) + nightly independent copy to write-once storage in a second region + monthly automated restore test; per-tenant export, restore and deletion by `tenant_id`** | Relying on the host's backups alone: no protection against losing the host or the account | — | Decision 025 | Copies are standard PostgreSQL dumps |
| Regions | **EU (Frankfurt) first; North America (US East) second; chosen per tenant at creation** | — | Neon: Frankfurt, London, three US regions. Render: Frankfurt, Virginia, Ohio, Oregon. AWS: all | https://neon.com/docs/introduction/regions · https://render.com/docs/regions | — |
| Custom record types and fields | **JSONB document + typed "slot" columns for indexed fields + strictly typed tables for financial documents + promotion to a real table** | Table per type per tenant; entity-attribute-value; JSONB only; flex columns only (decision 007 compares all five) | 26 indexed custom fields per record type; unindexed filters refused above about 50,000 rows; long text kept in a separate column because large documents scan several times slower | https://architect.salesforce.com/fundamentals/platform-multitenant-architecture · https://www.evanjones.ca/postgres-large-json-performance.html · https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.HighObjectCount.html | The record engine hides the physical form, which can change per record type |
| Reporting and KPIs on large data | **PostgreSQL: tenant-first indexes, rollup tables, read replica, background jobs** | Column-store extensions inside PostgreSQL: deprecated on Neon on 1 Dec 2026. A separate analytics database now: a second copy of the data to secure | — | https://neon.com/blog/pg-mooncake-is-gone-long-live-mooncake · https://clickhouse.com/docs/integrations/clickpipes/postgres | ClickHouse Cloud is the named later addition |
| Search | **PostgreSQL full-text search + trigram matching** | Neon's own search extension: retired September 2026. Algolia: about $20,000/month at 50 million records. Typesense/Meilisearch: deferred | Arabic stemming included since PostgreSQL 12 | https://www.postgresql.org/docs/current/textsearch.html · https://neon.com/docs/extensions/migrate-pg-search-to-lakebase-text · https://www.algolia.com/pricing | Typesense Cloud fed from the outbox |
| File storage | **Amazon S3 per cell, with built-in malware scanning and write-once retention for legal documents** | Cloudflare R2: cheaper, free downloads, but no versioning, write-once retention or scanning | S3 Frankfurt $0.0245/GB-month; downloads about $0.09/GB; scan $0.09/GB | https://aws.amazon.com/s3/pricing/ · https://aws.amazon.com/guardduty/pricing/ · https://developers.cloudflare.com/r2/pricing/ | Cloudflare R2 (same interface) |

## 4. Configuration engine and blocks

Built in-house; this is the product. No vendor.

| Layer | Choice | Rejected, and why | Record |
| --- | --- | --- | --- |
| Configuration as versioned data | Configuration objects with permanent identifiers and keyed entries, stored as immutable revisions | Free-form documents edited in place: cannot be merged or compared | 009, `DATA_MODEL.md` §5 |
| Inheritance layers | Platform base → package versions → tenant → app profile (by role) → user | Copy-on-deploy templates (every tenant a fork); always-follow templates (no local changes) | 009 |
| Draft, preview, publish, rollback, bulk rollout | Drafts; compiled immutable releases; a live pointer; rollouts in waves with three-way preview; change sets | — | 009 |
| Saved configuration when a block type changes | Versioned settings with upgrade steps; stored samples tested on every change | — | 009, 010 |
| Block contract | Manifest: settings schema, data needs, inputs/outputs, permissions, translatable text, print renderer, responsive rules, accessibility checklist | Free-form components: could not be printed, prefetched or permission-checked centrally | 010 |
| Blocks talking to each other | Page variables, events and named actions; never direct references | — | 010 |
| Translation management | Translation catalogues as configuration objects; builder screen; AI-drafted, human-reviewed | Hosted translation service: deferred | `ARCHITECTURE.md` §5 |

## 5. Logic

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Formula language | **Own spreadsheet-style language, parser built with Chevrotain 13; compiles to both JavaScript evaluation and SQL** | HyperFormula: licence became proprietary in 4.0 (2 Dec 2026). expr-eval: abandoned, with known vulnerabilities. JSONata: critical vulnerability in 2026, unfamiliar syntax. CEL libraries: beta or single-maintainer; cannot compile to SQL | — | https://raw.githubusercontent.com/handsontable/hyperformula/master/CHANGELOG.md · https://kb.cert.org/vuls/id/263614 · https://osv.dev/vulnerability/CVE-2026-77413 · https://registry.npmjs.org/chevrotain | Owned code |
| Background jobs and queues | **pg-boss 12 (queue inside PostgreSQL) + transactional outbox** | Temporal Cloud: about $2,100/month at 50 million actions, heavy to learn. Inngest: data stored in the US only. Trigger.dev, Cloudflare Workflows, Vercel Workflows: another vendor holding tenant payloads; costs grow with steps. DBOS: runner-up | One queue per cell database; fairness per tenant by policy | https://github.com/timgit/pg-boss/releases · https://temporal.io/pricing · https://www.inngest.com/security · https://www.dbos.dev/dbos-pricing | DBOS, or Graphile Worker; job definitions are owned code |
| Workflow and automation engine | **Own interpreter over the job queue**: triggers, schedules, approvals, waits, retries, run history per tenant | A workflow vendor's engine as the tenant-facing product: tenants' workflow definitions would be tied to it | Steps must be safe to repeat; bounded loops and fan-out | Decision 016 | Owned code |
| Script sandbox for staff | **Cloudflare Workers for Platforms**: one isolated script per version, outbound gate, limits per run | In-process sandboxes (isolated-vm, QuickJS): share a machine and memory with the core, against the brief. Deno Deploy's equivalent: being shut down in April 2027. Vercel Sandbox: about $740 per million short runs. AWS Lambda tenant isolation: slower starts, more to operate | $25/month including 20 million requests and 1,000 scripts; per-script processor and call limits | https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/reference/pricing/ · https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/configuration/custom-limits/ · https://deno.com/blog/cloudflare · https://vercel.com/docs/sandbox/pricing | AWS Lambda with tenant isolation; scripts only use the public API, so they are portable |

## 6. Access

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Permission engine and enforcement points | **Own engine: grants compiled into the record engine's queries and field masks; one enforcement point for screens, API, reports, exports, search, PDF, AI, workflows, scripts** | Everything as database row-level security: thousands of changing rules, no field-level control inside documents. External authorization service (OpenFGA, Oso): weak at filtering large lists by record fields, adds a network hop | Row scopes limited to what compiles to SQL | Decision 012 | Owned code |
| Sign-in methods, sessions per host, tenant policies, SSO, SCIM | **WorkOS for credentials, SSO and SCIM; the platform's own sessions, memberships and policies; central sign-in host with one-time hand-back** | Clerk: about $4,500/month in per-organisation fees at 5,000 tenants; $10 per extra domain. Auth0: $2,100/month at 10,000 users, at most 30 enterprise connections on published plans. Self-run Better Auth: the platform would own credential security; 14 advisories in June 2026 | First 1,000,000 monthly users free; SSO and SCIM $125 per connection falling to $65; custom domain $99/month; passkeys only on the hosted page; branding per environment; **US-hosted**; passkeys cannot span more than five related domains by web standard | https://workos.com/pricing · https://workos.com/docs/authkit/passkeys · https://workos.com/docs/authkit/branding · https://workos.com/docs/authkit/organization-policies · https://clerk.com/pricing · https://auth0.com/pricing · https://better-auth.com/blog/security-update-june-2026 · https://passkeys.dev/docs/advanced/related-origins/ | Better Auth inside the platform's API; users re-confirm by email code, passkeys are re-registered, SSO connections recreated |
| Admin auth boundary | **Separate staff user pool and keys, separate API service and database role, passkey required, short sessions, optional network gate** | Staff as privileged users of the tenant pool: one compromised path reaches everything | — | Decisions 011, 014 | — |
| Staff access to tenant data | **Time-limited access grants with reason and role; banner; double audit; tenant approval optional by plan** | Standing access for all staff | — | Decision 012 | — |
| Subdomains, custom domains, certificates, tenant from hostname | **Cloudflare for SaaS + an edge lookup table** | Render domains ($0.25 each); Railway (20 per service); self-run certificate proxy; Vercel (presumes hosting there) | 100 hostnames included, $0.10 each after, 50,000 maximum; root domains, wildcard custom hostnames and per-hostname metadata are Enterprise-only | https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/ · https://vercel.com/docs/platforms/multi-tenant-platforms/limits · https://render.com/pricing | AWS CloudFront SaaS Manager behind the same DNS name, so tenants change nothing |

## 7. Product services

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Subscription billing; tax on the owner's own subscriptions | **Stripe Payments + Billing + Tax**. The named default fits. | Paddle (5 % + $0.50) and Stripe Managed Payments (+3.5 %): they become the legal seller and handle tax filing, at roughly double the fee. Lemon Squeezy: closing 31 March 2027 | Billing 0.7 % of billed volume; Tax 0.5 % per transaction; the owner remains the legal seller and must register and file where required | https://stripe.com/pricing · https://stripe.com/billing/pricing · https://stripe.com/tax/pricing · https://docs.stripe.com/payments/managed-payments · https://www.paddle.com/pricing | Subscription state is mirrored in the platform's own tables; another processor can be put behind the adapter |
| Plans, entitlements, feature flags, metering | **Own tables: plan → features and limits, per-tenant overrides, usage events summed daily; Stripe meters for usage-priced items** | A feature-flag vendor: another dependency in every request. Stripe as the only record of entitlements: Stripe itself advises keeping a copy | — | https://docs.stripe.com/billing/entitlements · Decision 019 | Owned data |
| Non-payment rules; automatic tier-1 provisioning | **Own policy engine driven by Stripe events: private banner for the billing contact, emails, grace period, suspension, staff overrides per tenant; signup → payment → tenant created from template with no staff** | — | — | Decision 019 | — |
| Email from the platform and tenant domains | **Amazon SES, one verified domain per tenant, per-tenant reputation isolation, fallback sender on a separate domain** | Resend: about $1,450/month at 5,000 domains; kept as exit. Postmark: unlimited domains only on its top plan, no EU region listed | 10,000 identities per region (adjustable); setup calls 1 per second; sandbox until approved; $0.10 per 1,000 emails | https://docs.aws.amazon.com/ses/latest/dg/quotas.html · https://aws.amazon.com/ses/pricing/ · https://resend.com/pricing · https://postmarkapp.com/pricing | Resend. Tenants' DNS points at platform-owned names where possible, so tenants need not act |
| In-app and push notifications | **Own notification table + change feed; email; standard Web Push** | Notification vendors: another holder of user data | iOS needs the installed app | Decision 020 | Web standards |
| PDF and print | **HTML print templates rendered by Chromium (Gotenberg 9 container in each cell)** | Hosted browser rendering: documents leave the region, no archival format. `@react-pdf/renderer`: open Arabic and right-to-left problems. Typst: separate template language | One small container per cell; 1–3 s per document | https://gotenberg.dev/docs/cookbook/e-invoice · https://developers.cloudflare.com/browser-rendering/pricing/ · https://developers.cloudflare.com/browser-rendering/limits/ | Any Chromium-based renderer accepts the same HTML |
| AI | **Claude through the official Anthropic SDK behind the platform's adapter: Opus 5.5 for the assistant, Haiku 5.5 for background tasks; EU tenants through Amazon Bedrock's EU profile** | Model gateways: another party sees prompts. A multi-provider library: adopt only if a second provider is needed | Anthropic's own API offers "us" or "global" processing only, no EU; Bedrock EU about 10 % dearer. Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50 per million tokens in / out | https://platform.claude.com/docs/en/about-claude/pricing · https://platform.claude.com/docs/en/manage-claude/data-residency · https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock | Another provider behind the same adapter |
| Tax content and e-invoicing (for tenants' own documents) | **Built-in EU VAT rules and VAT-number checks; US/Canada sales tax by connecting the tenant's own tax-service account; e-invoice networks through one provider when the invoicing module is built** | Building US sales-tax content or e-invoice network access: thousands of changing rules, certification | Mandate dates moved during 2026 and must be re-checked before the invoicing module | https://ec.europa.eu/taxation_customs/vies/ · https://www.avalara.com/us/en/products/pricing.html · https://www.invopop.com/pricing · https://docs.stripe.com/tax/tax-for-platforms | Providers sit behind the tax and e-invoice interfaces |

## 8. Operations

| Layer | Choice | Rejected, and why | Limits checked | Sources (5 Dec 2026) | Exit path |
| --- | --- | --- | --- | --- | --- |
| Hosting of API, worker and small services | **Render** (Frankfurt, Virginia) | AWS ECS: more to operate, no built-in previews; kept as exit. Fly.io: no one-click rollback, leadership change and product shift in 2026. Railway: no Frankfurt, outage in May 2026. Cloud Run: an extra cloud. Serverless functions: no long-running worker; 128 MB limit on Cloudflare Workers | 2 vCPU / 4 GB $85/month; Pro $25, Scale $499; outbound data 25 GB or 1 TB included, then $0.15/GB | https://render.com/pricing · https://render.com/docs/regions · https://render.com/docs/preview-environments · https://developers.cloudflare.com/workers/platform/limits/ | AWS ECS Fargate in the same regions; the services are standard containers |
| Edge, CDN, firewall, app files | **Cloudflare** (Workers Paid; Pro or Business plan on the zone) | Separate front-end host: unnecessary; app files are served free from the edge | Workers $5/month including 10 million requests, then $0.30 per million; Pro $25/month, Business $250/month (with uptime commitment); EU-only traffic handling is an Enterprise add-on | https://developers.cloudflare.com/workers/platform/pricing/ · https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ · https://www.cloudflare.com/plans/ · https://developers.cloudflare.com/data-localization/ | AWS CloudFront |
| Environments, previews, CI/CD, release and rollback | **Local, preview per change, staging, production; GitHub Actions; Render preview environments; Neon database branches; one-click code rollback; infrastructure described in files** | Hand-configured environments: cannot be reproduced | Previews and autoscaling need Render's Pro plan | https://render.com/docs/preview-environments · Decision 004 | Standard containers and pipelines |
| Logs, metrics, tracing, errors | **Sentry (EU region) + OpenTelemetry instrumentation** | Datadog: cost. Grafana Cloud: more to configure; kept as exit | Team plan $29/month; region fixed at account creation | https://sentry.io/pricing/ · https://docs.sentry.io/organization/data-storage-location/ | Grafana Cloud; instrumentation is vendor-neutral |
| Uptime checks, status page, phone alerts | **Better Stack** | Building it | 10 monitors and a status page free; $29/month per responder | https://betterstack.com/pricing | Any uptime service |
| Audit log; per-tenant usage dashboards; plain-language alerts | **Own tables and admin-app pages** | — | — | Decision 025 | — |
| Secrets and keys | **Providers' secret stores per service; short-lived build credentials; AWS key management with a data key per tenant for tenant secrets and secret fields** | Secrets in the repository; one shared key | — | https://aws.amazon.com/kms/pricing/ · Decision 025 | Keys can be re-wrapped under another key service |
| Threat model, disaster recovery | See decision 025 | — | Regional recovery is manual: up to 24 hours | Decision 025 | — |
| Cost model | See `COSTS.md` | — | — | — | — |

## 9. Working method

| Layer | Choice | Record |
| --- | --- | --- |
| Repository conventions, `CLAUDE.md` | Invariants as short rules, one `pnpm verify` command, recipes and generators, a stop list needing the owner's approval | 026 |
| Test strategy | Unit and generated tests (Vitest, fast-check); integration on real PostgreSQL; tenant-isolation suite; permission matrix; mutation testing (Stryker); contract and configuration-compatibility tests; end-to-end in English and Arabic (Playwright); accessibility (axe); performance budgets; load tests (k6); scheduled restore drill | 026 |
| Chunks proven by commands | One-to-three-day chunks, each with acceptance scenarios and a passing end-to-end test | 026 |
| Owner verification without reading code | Preview link, click-through checklist, recorded walk-through, one-page proof report, independent AI review, permanent demo tenants | 026 |

---

## Versions checked on 5 December 2026

Node.js 26 LTS · TypeScript 7.0 · React 19.3 · Vite 8.4 · TanStack Router 1.170, Query 5.108, Table 9.3 · Tailwind CSS 4.3 · Zod 4.6 · Hono 4.13 · Drizzle ORM 0.45 (1.0 release candidate) · PostgreSQL 18 · pg-boss 12.41 · Chevrotain 13.2 · i18next 27.2 · vite-plugin-pwa 2.0 · Vitest 5.1 · Playwright 1.65 · pnpm 12.26 · Turborepo 2.11 · Gotenberg 9.

Versions are pinned in the repository and upgraded one at a time through the full verification run.

---

## Checklist coverage (brief, Part 5)

| Checklist item | Covered in |
| --- | --- |
| Language, frameworks, monorepo layout, package boundaries, imports | §1; decisions 001, 011 |
| API style, validation, versioning, public API, webhooks, rate limits | §1; decision 003 |
| Rendering model and routing (nested navigation, subpages, modals, drawers) | §2; decision 002 |
| Local cache, prefetching, optimistic updates, refresh | §2; decision 013 |
| Loading block code on demand | §2; decision 010 |
| Design system, theming, right-to-left | §2; decision 002 |
| PWA installability and notifications | §2, §7; decisions 002, 020 |
| Database engine and host; shared and dedicated topologies; routing | §3; decisions 004, 005, 006 |
| Tenant isolation and its automatic testing | §3; decision 006 |
| Migrations across databases; backups; restore, export, deletion per tenant; regions | §3; decisions 004, 005, 025 |
| Storage of custom record types and fields | §3; decision 007 |
| Reporting and KPI aggregation | §3; decisions 008, 022 |
| Search | §3; decision 022 |
| File storage | §3; decision 021 |
| Configuration as versioned data; layers; draft/preview/publish/rollback/rollout; block type changes; block contract; block communication | §4; decisions 009, 010; `DATA_MODEL.md` |
| Formula language | §5; decision 017 |
| Workflow and automation engine; background jobs | §5; decision 016 |
| Script sandbox | §5; decision 018 |
| Permission engine and enforcement points | §6; decision 012 |
| Sign-in, sessions per host, tenant policies, SSO, SCIM | §6; decision 014 |
| Admin auth boundary | §6; decisions 011, 014 |
| Staff access: roles, impersonation, time limits | §6; decision 012 |
| Subdomains, custom domains, TLS, tenant from hostname | §6; decision 015 |
| Billing, plans, entitlements, flags, metering, non-payment, tier-1 provisioning, tax on own subscriptions | §7; decision 019 |
| Email (platform and tenant domains); in-app and push notifications | §7; decision 020 |
| PDF generation and print templates | §7; decision 021 |
| AI layer | §7; decision 023 |
| Translation management | §4; `ARCHITECTURE.md` §5 |
| Hosting, CDN, environments, previews, CI/CD, release and rollback | §8; decision 004 |
| Logs, metrics, tracing, errors, audit log, usage dashboards, alerts | §8; decision 025 |
| Threat model, secrets, encryption and keys, disaster recovery | §8; decision 025 |
| Cost model | `COSTS.md` |
| Repository conventions and `CLAUDE.md`; test strategy; provable chunks; owner verification | §9; decision 026 |
