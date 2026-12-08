# Spec: ERP platform MVP

Confirmed by the owner on 5 December 2026. This file is the complete input for an unattended autobuild run: the interview is finished and this is its confirmed recap. Nothing else in the repository needs to be read to plan or build. The two briefs then in the repository root were background for the owner; for the build, this file replaced them.

> Note added 7 December 2026: this file is the input the MVP was built from and is kept as that record. What the finished product must do is `docs/REQUIREMENTS.md`; where this file is narrower or different (for example sign-in methods, free trials or the stages of non-payment), `docs/REQUIREMENTS.md` is the target and `docs/plan/ROADMAP.md` lists the work that closes the difference. Where the build departed from section 4 in detail (for example its own error reporter in place of the Sentry SDK), `docs/ARCHITECTURE.md` and `docs/plan/STACK.md` describe what was built.

## 1. What is being built

A multi-tenant business platform whose first product is a small CRM. A *tenant* is one customer company with its own users and data.

- A company signs up, pays by card, and gets its own workspace on a subdomain within a minute, with nobody on the owner's side involved.
- The workspace is a CRM: companies, contacts, deals on a board, tasks, notes, a dashboard.
- The CRM is not hand-coded. It is a template made of record types, pages and blocks. The next business module is added as configuration and new block types, not as a new program.
- A tenant's admin can add fields and record types, rearrange pages block by block, change navigation and define roles. Changes are drafted, previewed, published and can be rolled back.
- The owner's staff use a separate admin app to manage tenants, templates, rollouts, plans and non-payment.
- The owner builds alone with coding agents and never reads code. Proof of correctness must come from commands.

The platform will later grow into a full ERP (workflows, formulas, finance, tax, offline use, portals). None of that is built now, but the requirements under "Safeguards" exist so that it can be added later without taking the app offline and without rewriting what exists. Treat them as equal in rank to the product requirements.

## 2. Requirements

Every requirement is proven by a command. Where a requirement names an outside service, it is built against a mock or recorded fixtures that always run, plus a live check that runs only when the named environment variable is set.

### Product

- **R1** A visitor signs up, pays through Stripe Checkout (card at signup, monthly price per seat, no trial) and lands in a working workspace created from the CRM template, with no staff action. Live check with `STRIPE_SECRET_KEY`.
- **R2** A user signs in with a six-digit code sent by email and stays signed in for 30 days per device.
- **R3** A member invites a colleague by email. Invitations respect the plan's seat limit.
- **R4** A user who belongs to several tenants sees a tenant picker at the shared address `app.<domain>`.
- **R5** A tenant subdomain `<name>.<domain>` resolves the tenant from the hostname before login and shows its logo and colours on the login page. Sessions are per hostname. The API is always served under `/api` on the same hostname as the app.
- **R6** The CRM template provides companies, contacts, deals with six stages, tasks and notes, with lists, forms, a deals board and a dashboard with key figures and a chart. It is configuration data only: no CRM-specific code exists outside the template.
- **R7** Record types and fields are data. At run time a tenant admin can add a field to a record type and create a new record type. Field types: text, long text, number, money, date, date-time, yes/no, single choice, multiple choice, reference to a record, user, email, phone, URL.
- **R8** Lists support server-side filtering, sorting, keyset paging, and totals (count, sum, average, grouped by a field or a period) over any field.
- **R9** Roles and permission rules are data per tenant: per role and record type, read, create, update and delete; an optional condition (for example "own records only"); per field, hidden or read-only.
- **R10** A hidden field is absent from server responses, cannot be used to filter, sort or total, is not revealed through relation labels or conflict replies, and is left unchanged when that user saves the record.
- **R11** A role change applies to a signed-in user within 60 seconds, without logging in again.
- **R12** Navigation is data and nests: a sidebar with groups, tabs inside a page, subpages, and a page opened in a drawer from a button. Navigation items and pages can be limited to roles, so two roles in one tenant see different navigation and pages.
- **R13** Pages are trees of blocks. Block types: list, record form, record detail, board, key figure, chart, text, container with tabs, button.
- **R14** A user with the customize permission, on a plan that includes it, can edit pages (add, remove, reorder and nest blocks; edit each block's settings in a form generated from its settings schema), navigation, record types and fields, and roles and rules.
- **R15** Configuration changes are drafted, previewed (the app drawn from the draft, for the editor only), published as an immutable version, and can be rolled back to any earlier published version.
- **R16** Staff edit templates and publish immutable template versions. A tenant pins one version. Publishing a new template version changes no tenant.
- **R17** Staff upgrade one tenant, or several at once, to a newer template version after seeing a change list (what will change, what is kept because the tenant changed it). A field the tenant added and a page the tenant edited survive, even when the new template version adds a field to the same record type and changes the same page. The upgrade can be rolled back per tenant.
- **R18** Plans, features and limits are data. A feature a tenant's plan lacks is invisible and absent from server responses. Staff can override per tenant.
- **R19** Non-payment: after a failed payment only the billing contact sees an alert. After a grace period (default 14 days, changeable per tenant) the workspace is locked except for the payment page. Paying restores access. Staff can extend the period.
- **R20** A staff admin app at `admin.<domain>`: list and create tenants; template library and versions; upgrades with the change list; editing one tenant's configuration with the same builder; plan and feature overrides; non-payment overrides; export of one tenant as an archive; deletion of one tenant.
- **R21** Admin sign-in requires an authenticator-app second factor, uses its own signing secret, lasts 12 hours, and the admin API refuses a session issued by the client app. Two staff roles (owner, support) exist as data and are enforced by the staff API.
- **R22** Support sign-in: staff sign in as a tenant's user through a one-time hand-off link into the client app. It lasts at most one hour, shows a banner, and every change is audited with both identities.
- **R23** When two people edit the same record, the second save is rejected with a conflict message. Nothing is silently overwritten.
- **R24** Live data: visible lists and records refresh by polling (default every 30 seconds and on window focus). Creates and updates appear at once and are corrected if the server refuses them.
- **R25** Installable web app: manifest, service worker, and the app shell opens without a network connection. An automated installability check passes.
- **R26** Languages: English ships. Every built-in text comes from catalogs that can be loaded at run time. Every configured label is a map from language to text. Layout uses start and end, never left and right, enforced by a lint rule. A built-in test language mirrors the layout right-to-left and replaces every built-in text.
- **R27** The main screens pass an automated accessibility scan with no serious or critical findings.

### Safeguards

- **R28** Every tenant table has `tenant_id` as the first part of its primary key, with row-level security enabled and forced. A test fails if any tenant table lacks it.
- **R29** Isolation: a user of tenant A cannot read or change tenant B's data through the app, through the API with guessed IDs, or through SQL run as the client app's database role.
- **R30** Platform data (tenants, domains, users, sessions, billing, template library) and tenant data live in separate schemas with no SQL joins between them. Tenant queries go only through `getTenantDb(tenantId)`. `tenants.region` and `tenants.database_id` exist. The client app's database role reaches platform data only through a short list of narrow functions, and a test lists its permissions. The tenant is set with `SET LOCAL` inside a transaction. The test suite also passes with platform data, tenant data and one tenant placed in three separate databases.
- **R31** One function turns a hostname into a tenant through a `tenant_domains` table. The names `admin`, `app`, `api`, `www` and `staging` are reserved. A tenant-selecting parameter exists for preview environments and is ignored in production.
- **R32** IDs are UUID version 7, generated by the application and creatable in the browser.
- **R33** One write path: every change to records or configuration checks permission, runs a list of pre-commit checks (empty for now), validates, and writes an audit entry and an outbox event in the same transaction. The audit table is append-only for the app's database roles. Audit entries are readable by staff roles only.
- **R34** The sign-in library is contained: only an allow-list of its endpoints is reachable, and a test lists every route it registers and fails on an unlisted one. Users cannot create organizations. Member, invitation and organization changes write audit and outbox entries through its hooks. Its own roles are not used for access decisions.
- **R35** Records: system values (type, owner, created, updated, version, deleted) are real columns. Custom values sit in a JSON column keyed by permanent field IDs, never by names. Every record type and field also has an unchangeable short key. Deletion is soft.
- **R36** Every record type has a storage setting, `json` or `table`. Filters, totals and permission rules reach a field through one "field to SQL" resolver. The same filter, total and permission tests pass against the shared JSON table and against one typed table.
- **R37** Filters, display conditions and permission conditions are stored as versioned JSON, never as code or SQL. One module compiles them to parameterized SQL, one evaluates them in the browser, and both pass the same shared test cases.
- **R38** Configuration model: record types, fields, navigation items, pages and roles are separate objects with permanent IDs. A tenant runs an ordered list of pinned layers (one template today) plus its own layer. A field added by a tenant is its own object, never a copy of the record type. An override records the ID and version of the template object it replaces. One pure function, `resolveConfig(tenant, roles, user)`, produces what a user sees.
- **R39** Every configuration document carries a schema version, with migrations applied when it is read. Every published format version is kept as a fixture, and all fixtures open in tests. Pages are stored in the platform's own format, never in an editor library's format.
- **R40** Block contract: type, version, settings schema, a `migrate` function, declared data needs that each name a source (only `records` today), a required feature key, declared events, an optional print renderer, a lazily loaded component. A page has parameters and variables. Saved settings bind a block's event to one of a fixed list of actions: open page, open in drawer, create record, update record, set variable. An unknown or failing block shows a placeholder. A test adds a block type without changing the runtime, configuration or record packages.
- **R41** Blocks get data only through runtime hooks (`useRecords`, `useRecord`, `useTotals`). An automated rule forbids blocks from importing the API client. The data cache lives in memory only and is cleared on sign-out, tenant switch and permission change.
- **R42** Every block type and API procedure names a feature key. A test fails when one is missing. New keys start switched off.
- **R43** Money is stored as whole minor units with a currency code. Times are stored in UTC. Dates without a time are stored as dates.
- **R44** Adapters with one implementation each: `sendEmail` (provider adapter, plus a fake inbox for tests), `enqueueJob`, `storeFile` (small images such as logos, kept in the database). An outbox processor, triggered by a scheduled HTTP call, works in batches and can safely repeat a step.
- **R45** API compatibility: the typed API contract is exported into the repository at each release. Verify fails if, compared with any stored export from the last 30 days, a field or procedure was removed or renamed or a required input was added. The client sends its build ID, the server can answer "refresh required", and the client obeys. The service worker keeps every file of its own build and never caches `/api` or the start page. A file that fails to load shows a refresh prompt.
- **R46** Admin boundary in code: `apps/client` cannot import `blocks-staff`, `api-contract-admin`, `server-admin` or `apps/admin` (import check), and the built client files contain none of the marker strings placed in every staff-only package (build check).
- **R47** Usage counters per tenant and day (API calls, seats, record counts), written in batches by the API layer.
- **R48** No code supplied by users or staff is executed anywhere: no `eval`, no dynamic import from data. A lint rule enforces it.
- **R49** Licence rule (section 4) enforced by an automated check in verify. Copied code is recorded in `THIRD_PARTY.md` with source, commit, licence and changes.
- **R50** Database changes are additive first. A migration checker in verify rejects changes that rewrite or lock a large table. Migrations run through one command that takes an advisory lock, sets a lock timeout and retries. Index builds on existing tables and data backfills are resumable "online steps" outside the migration tool.
- **R51** Upgrade rehearsal: a script runs one build under simulated load, applies a migration, switches to the next build, and counts failed requests. A browser session opened before the switch keeps working after it, including loading a block it had not yet loaded.
- **R52** Restore rehearsal: a script dumps the database, restores it as a copy and compares row counts, then exports one tenant and deletes it. `docs/RUNBOOK.md` gives the same steps for the hosted database in plain language.
- **R53** One command, `pnpm verify`, runs typecheck, lint, the licence, import, migration and contract checks, and the fast tests. It needs no secret and uses the local PostgreSQL. Slower suites (end-to-end, volume measurement, rehearsals) are separate commands.
- **R54** Deployment is prepared, not performed: configuration for two hosting projects (client, admin) with functions in Frankfurt, a CI workflow that runs verify and the migration command, the scheduled call for the outbox processor, error reporting behind an environment variable, and a complete `.env.example`.
- **R55** Owner documents: `CLAUDE.md` with the rules of this spec as short commands; `docs/RUNBOOK.md`; `docs/HUMAN_TODO.md` as one ordered launch checklist a non-developer can follow (accounts, domain and nameservers, keys, each skipped live check, and what must exist before the first paying customer: live payment verification, tax settings, terms, privacy notice, data-processing agreement, a lawyer's look at the licences).
- **R56** Signup funnel events (signup started, payment completed, workspace first opened) are recorded per tenant.

### Extras

Built only after the core has passed its own hardening and acceptance (section 6), in this order. Each is independent of the others.

- **R57** Drag-and-drop page editor using Puck, behind a two-way converter to the platform's page format, reusing the generated settings forms.
- **R58** Admin app screens for the audit trail and per-tenant usage.
- **R59** CSV import and export for any record type, through the record store with the user's permissions.
- **R60** AI chat block answering read-only questions about the tenant's own records, through the record store with the user's permissions. The provider sits behind an `askModel` adapter with a mock for tests; usage is counted per tenant. Live check with `ANTHROPIC_API_KEY`.
- **R61** Custom domain: a tenant enters a domain, sees the DNS record to create, and a `tenant_domains` row is activated after verification. The hosting API sits behind an adapter with a mock.
- **R62** PDF of one record from a simple print layout, through the block contract's print renderer.
- **R63** Search across record types with PostgreSQL full-text. Results pass through the record store, so permissions and hidden fields apply.

## 3. KPIs

| ID | KPI | Target | How it is measured |
| --- | --- | --- | --- |
| K1 | Tenant isolation leaks | 0, over at least 40 attack cases covering every tenant table and every API procedure | Isolation suite, in the build |
| K2 | Permission correctness | 100% of a generated matrix of at least 500 cases (role × action × record × field) | Permission suite, in the build |
| K3 | Speed at volume | With one tenant holding 2,000,000 records of one type among 1,000 small tenants on local PostgreSQL: a filtered, sorted list page at p95 ≤ 300 ms; a grouped total ≤ 1,000 ms | Timing harness, in the build. If the JSON table misses the target, an optimize step adds a shared index table for filtered fields (tenant, type, field, value, record) |
| K4 | Failed requests during an upgrade | 0 of at least 5,000 | Upgrade rehearsal (R51), in the build |
| K5 | Signup to usable workspace | ≤ 60 s end to end with mocked payment; provisioning alone ≤ 5 s | End-to-end test, in the build |
| K6 | Feel after first load | Navigation between visited or prefetched pages at p95 ≤ 150 ms; client shell first load ≤ 350 kB gzipped, excluding lazily loaded blocks and the builder | Browser test and bundle report, in the build |
| K7 | Saved configuration still opens | 100% of stored fixtures | Fixture suite, in the build |
| K8 | Signup completion (live only) | ≥ 60% of started signups reach a first opened workspace | Funnel events (R56) after launch; the build proves the events fire |

## 4. Stack and licences (fixed)

Versions are from the npm registry on 5 December 2026. The first build step re-checks name, latest version, licence and last release date for each, pins exact versions, and records the result in `docs/DECISIONS.md`. No major version is upgraded during the build.

| Layer | Choice |
| --- | --- |
| Language and tooling | TypeScript 7.0 strict, pnpm, Turborepo 2.11, Biome 2.6, Vite 8.4 |
| Skeleton | `create-better-t-stack` 3.49 (`--frontend tanstack-router --backend hono --api orpc --database postgres --orm drizzle --auth better-auth`, add-ons `turborepo`, `pwa`, `biome`; confirm flags with `--help`), then reshaped to the layout in section 5 |
| Client | Single-page apps: React 19.3, TanStack Router 1.170, TanStack Query 5.108. No server-rendered framework |
| Design system | shadcn/ui (CLI 4.24) with `rtl: true`, Tailwind CSS 4.3, Radix. App shell adapted from `satnaing/shadcn-admin` |
| API | Hono 4.13 with an oRPC 1.17 contract, Zod 4.6 |
| Database | PostgreSQL (16 locally), Drizzle ORM 0.45 and drizzle-kit 0.31, row-level security |
| Sign-in | Better Auth 1.7: organization, admin, email-code and two-factor plugins |
| Billing | `stripe` 23.2 and `@better-auth/stripe` 1.7, subscriptions owned by the organization |
| Lists, filters, board, charts | TanStack Table 9.3 with patterns from `sadmann7/tablecn`; `react-querybuilder` 8.29; a board component from Dice UI or Kibo UI; Recharts 3.11 |
| CRM template model | `marmelab/atomic-crm` as the reference for entities and screens |
| Email, languages, installable app | React Email 6.11; i18next 27 and react-i18next 18; `vite-plugin-pwa` 2.0 |
| Tests and gates | Vitest 5.1, Playwright 1.65, `squawk-cli` 2.74, `dependency-cruiser` 18.9, `license-checker-rseidelsohn` 5.0 |
| Error reporting | Sentry SDK (`@sentry/node` 11.23), inactive without its environment variable |
| Extras only | Puck (`@puckeditor/core` 0.24) for R57; Vercel AI SDK `ai` 7.1 for R60; `@react-pdf/renderer` 4.9 for R62 |
| Hosting targets (prepared, not deployed) | Vercel (two projects, functions in Frankfurt) and Neon PostgreSQL (Frankfurt, pooled connections). The server stays a standard Node program and the client stays static files |

Known caveats to design around:

- Better Auth by default lets any signed-in user create an organization, does not enforce the second factor after email sign-in, does not audit support sign-in, and limits an organization to 100 members. R21, R22 and R34 close these; the member limit becomes the plan's seat limit.
- Puck is below version 1.0 and its older `zones` format is being replaced by `slots`. It is used only inside the builder, behind the converter. Its cloud and AI add-ons are not used.
- TanStack DB is a release candidate and is not used.

**Licence rule.** Allowed to install or copy: MIT, MIT-0 (added by the owner on 8 December 2026), Apache-2.0, BSD, ISC, Unlicense, the PostgreSQL licence; MPL-2.0 for development-only tools. Not allowed anywhere: AGPL, GPL, LGPL, SSPL, "business source", "fair code", "sustainable use" and other custom licences, anything without a licence, and files from mixed repositories unless those exact files are under an allowed licence. No code, schema or text is copied from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub or Medusa. `expr-eval` and the Puck AI plugin are not used.

## 5. Structure (fixed)

```
apps/client        the app every tenant uses, with its API entry
apps/admin         the staff app, with its own API entry and database role
packages/ui        design system, theming, right-to-left
packages/i18n      text catalogs, test language
packages/db        tables, migrations, tenant context, isolation rules
packages/records   record types, fields, storage, filters, totals
packages/permissions  roles, rules, enforcement
packages/config    versions, layers, resolve, publish, rollback
packages/blocks    block contract, registry, standard block types
packages/blocks-staff  staff-only block types (empty for now, with its marker)
packages/runtime   draws navigation and pages from configuration
packages/builder   editors for pages, navigation, record types, roles
packages/api-contract        typed API definitions for tenants
packages/api-contract-admin  typed API definitions for staff
packages/server    tenant-side API handlers
packages/server-admin  staff-only API handlers
```

- Admin-only means: access across tenants, creating and closing tenants, billing operations, support sign-in, the template library and rollouts, staff-only blocks. It exists only in `apps/admin`, `api-contract-admin`, `server-admin` and `blocks-staff`.
- The builder is a shared package that always works on exactly one tenant's configuration. In the client app it loads lazily, only for users with the customize permission. In the admin app staff open it for one chosen tenant.
- The owner's company is tenant number one, an ordinary tenant with a `staff` entitlement, using the client app.
- Permissions are enforced in one place, the record store on the server. Every reader of data passes through it. Any future copy of record data outside record storage (search index, totals, sync feed) must be keyed by tenant, type and record ID and returned only after the record store has re-checked the IDs and removed hidden fields. `CLAUDE.md` carries this rule.
- Two database roles (client, admin) plus a migration role. Neither app role owns the tables.

## 6. Constraints on the plan

These bind the planner, the plan critics and the build session. Where they differ from the planning guide's defaults, they win.

**Model policy.** The owner's subscription meters the strongest model tier with its own weekly limit, so that tier is used only where a wrong decision would be copied into everything after it and no command would catch it. That means exactly:

1. The agent that writes the architecture and the plan, at `high`. The architecture is largely decided in sections 4 and 5, so no separate architecture agent at `xhigh` is used.
2. The completeness-and-architecture critic of the plan, at `high`. The other two critics run one tier lower.
3. Four short `design` steps. Each produces a contract document and, wherever behaviour can be pinned down, frozen tests. None of them implements anything:
   - tenancy and isolation (R28–R31, R33, R34);
   - record storage and the expression format (R35–R37);
   - permissions (R9–R11, R33, and the copy rule in section 5);
   - configuration (R15–R17, R38, R39).
   They run at `high`. At most two of them may run at `xhigh`, each with a written reason.
4. The threat-model part of the hardening pass: one short step.
5. Reviews, at `high`, only of the steps that implement row-level security and tenant context, permission enforcement inside the record store, and the admin boundary with support sign-in. At most six such reviews in the whole plan.
6. What the run's script does by itself after failures (the last rung of its retry ladder, a third review attempt, a rescue replan).

Everything else, including every implementation, test, integration, optimize, docs and acceptance step and the build session's coordinator, runs on a lower tier chosen by the planning guide's rules. Where a step seems to need the strongest tier, split it into one of the design steps above plus cheaper build steps against frozen tests. The cost critic checks every use of the strongest tier against this list and reports any outside it as MUST.

**Order.** Core first: R1–R56. The core ends with its own hardening pass and an acceptance step that takes all KPI readings and writes `docs/BUILD_REPORT.md` and `docs/HUMAN_TODO.md`. The extras R57–R63 follow as a last milestone, in their listed order, each depending only on core steps, and a final short acceptance step refreshes the report. If the owner's allowance ends during the extras, the core is already finished and reported. Within the core, the design steps and R28–R39 come before the screens.

**Budget.** The owner has two plan weeks and does not buy extra usage. A reached limit pauses the run until the weekly reset; the scheduled check-in resumes it. Keep steps small, briefs exact and reading lists short.

**Environment.** Claude Code cloud machine: Node 22, pnpm 10, PostgreSQL 16, Redis 7, Docker and a Chromium for Playwright are installed. Package registries are reachable; other hosts may not be. No hosting, database, payment or email account exists in the environment. Nothing is deployed and no account is created. If pushing a file under `.github/workflows/` is refused, keep the workflow under `docs/ci/` and add the move to `docs/HUMAN_TODO.md`.

## 7. Decided by default

1. Data will be hosted in the EU (Frankfurt).
2. One paid plan, priced per seat, card at signup, no free trial. The builder for tenant admins is a feature of that plan.
3. Grace period after a failed payment: 14 days, then locked except for the payment page; data is kept.
4. Tenant sessions last 30 days per device; staff sessions 12 hours with a second factor.
5. CRM template: companies, contacts, deals with six stages, tasks, notes.
6. English only at launch.
7. Stripe's own retry and reminder emails are used for failed payments; the product sends only sign-in codes and invitations.
8. Email provider behind `sendEmail`: Resend. Its limits were not checked; the adapter keeps it replaceable.
9. Delivery: one pull request at the end. It is not merged by the run.

## 8. Out of scope

Workflows, approvals and automations. Formulas and computed fields. Numbering schemes. Staff scripts. Data sources other than records. Reports beyond dashboard blocks. Tax, currencies conversion, legal entities, warehouses, period locking, invoices. File attachments beyond logos. Passkeys, SSO, SCIM, a second factor for tenant users. A public API and webhooks. Email from tenant domains. Dedicated databases and a second region (only the routing in R30). Offline use and any sync engine. Push notifications. Portals and public links. A translation editor and any language beyond English and the test language. Staff-only blocks (only the empty package and its checks). Any deployment.

## 9. Preflight findings (appended 5 December 2026)

Recorded by the planning session after the confirmed recap; nothing above was changed.

- **Session.** Permission mode is Auto. The build branch is `claude/intelligent-turing-4gggt3`; this spec arrived by merging `claude/awesome-thompson-nuqsb7` into it.
- **Model tiers.** `haiku`, `sonnet`, `opus` and `fable` all answered. In section 6, "the strongest model tier" is `fable`.
- **Model policy is checked by the script.** `node autobuild/ab.mjs validate` reads `plan.fable_policy` (`design`: at most four step ids, `threat_model`: at most one, `reviews`: at most six) and refuses any step or review on `fable` outside it, a `fable` design step below `high`, more than two `fable` design steps at `xhigh`, and a `fable` review above `high`. Its output lists every `fable` step and review under `fable_use`. The retry ladder's top rung, a third review attempt and a rescue are the script's own behaviour (section 6, item 6).
- **PostgreSQL 16.15 is installed but stopped when a container starts.** `pg_ctlcluster 16 main start` (the shell runs as root) starts it; it is safe to repeat. Every step that needs the database starts it first, and `pnpm verify` and the test commands must either start it or fail with that instruction.
- **Browser.** Chromium (Chrome for Testing 158) is at `/opt/pw-browsers/chromium`, with a globally installed Playwright 1.63.0. Do not run `playwright install`. The project's own Playwright (1.65, section 4) launches Chromium with `executablePath: '/opt/pw-browsers/chromium'`, and test runs pass `--trace off`.
- **Other tools.** Node 22.23.5, pnpm 10.28.0, Docker 29.9 and Redis 7.0.15 are installed; Redis is not running and nothing in this spec needs it. The npm registry is reachable.
- **Machine.** 4 CPUs, 15 GB memory, about 60 GB free disk. The K3 data set (2,000,000 records plus 1,000 small tenants) fits; seeding it should use `COPY` or batched inserts, not the API.
- **Check-in.** An hourly scheduled check-in restarts planning after a limit or an interruption, and is handed to the build session at handoff.
