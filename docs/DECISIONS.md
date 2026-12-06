# Decisions

Decisions made without the owner, one line each, newest last. The owner's own decisions are in `docs/SPEC.md` sections 4 to 7.

- Delivery: one pull request at the end of the run, not merged by the run (SPEC 7.9).
- Model policy: `fable` is used only where SPEC section 6 permits it; `autobuild/ab.mjs validate` enforces this through `plan.fable_policy` (SPEC 9).
- The planner and the plan critics read only `docs/SPEC.md` from the owner's documents; the two `ERP-*.md` files in the repository root are not read by anyone in the run.
- PostgreSQL is started with `pg_ctlcluster 16 main start` in every session that needs it, because the container starts with it stopped (SPEC 9).

## Architecture and plan (planning agent, 5 December 2026)

- PLAN: The sign-in library's tables live in their own schema `auth`, where the client database role holds direct table privileges pinned by a frozen test; every other platform table is reached only through the `platform_api` functions. Why: the library reads its tables directly, and wrapping each in functions would not be a short list. The remaining risk goes to the threat model (S088).
- PLAN: Staff sign-in is a second sign-in instance on its own tables (schema `staff`), secret and cookie. Why: a client session can then never be an admin session.
- PLAN: Support sign-in is a one-time hand-off row redeemed on the tenant hostname, not the library's impersonation. Why: staff and tenant users are different tables, and the one-hour limit and audit of both identities stay in our code.
- PLAN: The same hand-off mechanism carries a session from `app.<domain>` to a tenant hostname (after signup and from the tenant picker). Why: sessions are per hostname.
- PLAN: The record store requires an `AccessPolicy` on every call and enforces it; `@erp/permissions` only computes the policy. `systemPolicy()` has an allow-list of importers. Why: one enforcement point without a package cycle.
- PLAN: `commitChange` in `@erp/db` is the only writable tenant transaction; reads run in read-only transactions. Why: the one write path is then enforced by the database, not by convention.
- PLAN: The four design steps write contract documents, stubs and frozen tests; frozen tests are skipped by `pnpm test` while listed in `tools/contract-pending.json` and always run by `pnpm test:contract`. Why: verify stays green between a design step and its build steps.
- PLAN: From S037 on, every frozen contract folder is protected for every step.
- PLAN: The outbox processor visits tenants one at a time from the platform's tenant list. Why: no role bypasses row-level security; a "dirty tenant" hint is a later optimization.
- PLAN: Typed-table storage is proven with one neutral table, `tenant.rt_sample`; typed tables are created by migrations only, tenant-created record types always use JSON storage.
- PLAN: One working draft per tenant; rollback and template upgrade each write a new immutable version; preview is a request header honoured only for users with the customize grant.
- PLAN: The builder edits exactly one configuration document at a time: a tenant's draft, or in the admin app a template draft.
- PLAN: Feature keys are defined in `@erp/config` and re-exported by the API contract. Why: blocks must name a feature key but may not import the API contract.
- PLAN: The data hooks are a React context defined in `@erp/blocks` and implemented by `@erp/runtime`. Why: blocks never import the runtime or the API client.
- PLAN: `locked` is computed on every read from `past_due_since` and the grace period. Why: no scheduled job can forget to lock or unlock.
- PLAN: Fake inbox = JSON files under `FAKE_INBOX_DIR`; payment mock = a local stand-in server in `tools/stripe-mock` with recorded webhook events.
- PLAN: Extras add feature keys that are off by default; which extras the paid plan includes is an owner decision listed in `docs/HUMAN_TODO.md`. The AI model id comes from `AI_MODEL`, with no default in code.
- PLAN: `tools/`, `e2e/`, `templates/` and `contracts/` are plain folders beside the fixed packages (scripts, browser tests, template data, API exports).
- PLAN: K3 is measured at the record store on database `erp_perf`; the shared index table is added only by S026 and only if the JSON table misses the target.
- PLAN: Test language code `ar-XB` (generated, right-to-left).
- PLAN: Model policy: design steps S006, S014, S020 at high and S028 at xhigh; threat model S088 at high; strongest-tier reviews on S008, S010, S022, S023, S069, S070; everything else on lower tiers.
- PLAN: The core acceptance S092 depends only on S086 and S087, and the final acceptance S100 only on S092. Why: a failed fix step or a failed extra must not suppress the report.
- PLAN: Every extra depends only on S092 and the extras milestone has no integrate step. Why: the extras are independent and the allowance may end between them.
- PLAN: M0 has no integrate step. Why: its five steps are tooling, each proven by its own self-test, and S002 is reviewed.
- PLAN: `plan.json` sets no `commit_trailer`; the build session adds its own attribution lines.

## Plan review changes (planning agent, 5 December 2026)

- PLAN: New steps keep the reviewed ids stable: S101 to S110 are placed by plan order, not by number; letter suffixes stay reserved for rescue replacements.
- PLAN: S101 (sonnet) writes `docs/research/sign-in-library.md` from the installed library before the tenancy design S006. Why: grants and the endpoint allow-list are pinned from facts, not memory.
- PLAN: The four fable design steps keep only the contract and the smallest frozen core; the remaining frozen tests are written by opus test steps S102 (platform functions), S103 (record store read, totals, write) and S104 (configuration format, fixtures, lifecycle, templates, apply-upgrade). Supersedes the 900 and 1,100 line test budgets of the design steps.
- PLAN: Id tests and outbox tests are ordinary tests of S007 and S012, not frozen tests of S006.
- PLAN: The row-level-security policy is `tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid`. Why: a pooled connection that just served a tenant has an empty setting, which must give no rows and no error.
- PLAN: The session row carries the tenant it was issued for (set at sign-in and at hand-off redeem); a session on another tenant's host is rejected before membership is checked.
- PLAN: R30 is met with one exception: the sign-in library uses its tables in schema `auth` directly as the client role. Controls: exact verbs per table in a frozen test, a registered check that only `packages/server/src/auth/**`, `src/billing/**` and `packages/server-admin/src/auth/**` name those tables, isolation cases for member, invitation and subscription ids. The owner confirms this in `docs/HUMAN_TODO.md`.
- PLAN: Database drivers and `*_DATABASE_URL` names appear only in `packages/db` and `tools/` (check `check:db-access`); test files are exempt from the import table but not from the client/staff rule.
- PLAN: Both API entries refuse to start, and `/api/health` answers 503, when the database role is a superuser, has BYPASSRLS, owns a tenant table or (client) holds platform privileges; `pnpm db:migrate` uses the direct URL and refuses a pooler host.
- PLAN: The template store and `applyUpgrade(tenantIds, …)` live in `packages/server-admin/src/config/`; the pure `planUpgrade` stays in `@erp/config`. Why: code that takes tenant ids of other tenants is staff-only. Supersedes "template store in config".
- PLAN: Draft rules: upgrade and rollback rebase an open draft's pins and base version; publish never changes pins; publish from a stale base is refused with CONFLICT.
- PLAN: The K3 steps S025 and S026 run before the enforcement steps S022 and S023, which do not depend on them. Why: any index table exists when the two fable-reviewed steps are built. S027 measures K3 again with enforcement in place.
- PLAN: Both frozen permission suites run a second time with every sample field marked `indexed` (`pnpm test:contract:indexed`) in S023 and S027; S022 runs the read suite that way (write enforcement does not exist yet), and S026 runs the record suites and the policy test that way (the enforcement suites are still pending at its position).
- PLAN: The K3 volume seed uses INSERT … SELECT per tenant. Why: COPY FROM is refused under forced row-level security.
- PLAN: From S007 on every step protects every frozen test folder that exists at that point; `client-role.extras.json` is writable only by S026, S064, S097 and S099, each for the exact privileges its brief names; the sign-in allow-list only by S006 and S064. Supersedes "From S037 on".
- PLAN: Integrate steps S013, S027 and S036 may only append a "Deviations" section to a contract; a clause change goes to "Plan changes needed".
- PLAN: S039 is split: the request path (sonnet, opus review, every negative case a required test) and S107 (cron route, usage counting, files route). Usage is written once at the end of each request, never on a timer or at shutdown; S108 adds the daily sweep of seats and record counts.
- PLAN: S069 is split: S106 (staff tables and seed, staff contract, admin app skeleton, permission gate; sonnet with opus review) and S069 (staff sign-in with second factor, staff audit, boundary and route-listing tests; opus with the fable review). The six fable reviews stay six.
- PLAN: S062 is split: S109 is the members screen; S062 keeps roles, rules and version history.
- PLAN: Browser tests run on their own database `erp_e2e`, dropped, migrated and seeded at the start of every run, with servers never reused; Node-side requests go to 127.0.0.1 with a Host header; tests that change data use run-unique names; role changes are made on `sales2@acme.test`.
- PLAN: A build id is `<UTC timestamp>-<short hash>` and ids are compared as strings; a request without the header passes.
- PLAN: A payment event is processed once through `platform_api.billing_event_once`; the live Stripe check creates its own test-mode product and price, so no `STRIPE_PRICE_ID` is needed.
- PLAN: The K1 self-test plants its three leaks only in the test harness (a scratch database, module mocks); no product file has a switch that disables a check.
- PLAN: The threat model S088 reads only the inventory S087 writes, the Safeguards of the spec and two contracts, and writes three files; `findings.lock.json` fixes ids, steps, severities and fixes, and the fix steps may only add `closedBy`.
- PLAN: "Core acceptance passed" means hardening (S089, S090) passed and the build report was written. A missed KPI or a red suite is reported, not a gate. Supersedes the two lines on S092 and the extras above.
- PLAN: Acceptance is split into a run step (S105, S110: every suite through a wrapper that records pass, fail or "not built" and exits 0) and a report step (S092, S100: documents written from those readings, checked by `report.mjs` and `validate.mjs --reported`). S087, S088, S105 and S092 depend only on S046 (S088 also on S087, S092 also on S105) so the report is always written.
- PLAN: S088, S105, S092, S110 and S100 set `skip_verify`. Why: they record or document the state of the tree; a red `pnpm verify` is then one recorded reading instead of a reason not to report.
- PLAN: Every extra and the final acceptance depend on S089, S090, S091 and S092.
- PLAN: S093's review is replaced by a test that validates every page the visual editor stores against the strict page schema and rejects the library's keys.
- PLAN: `CLAUDE.md` stays within 60 lines (check `claude-md.mjs`); S091 puts the how-to items into `docs/HOWTO.md`.
- PLAN: Email texts live in `packages/server/src/emails/locales/en.json`; the text-coverage check of S079 scans them.
- PLAN: The admin builder preview gets no tenant records, and a sentinel test proves no staff procedure except export returns record data.

## Plan review changes, round 2

- PLAN: Whether a step is built is read from `autobuild/state.json` (`status` `done`, a done rescue replacement included), never from a report's first line; a KPI reading still null after its command gets `notBuilt`; the acceptance wrapper's per-suite limits add up to less than its check's timeout (S105: 12,600 s of 14,400 s; S110: 16,200 s of 18,000 s).
- PLAN: `pnpm kpi:k3` always migrates and runs the online steps on `erp_perf` first (new `perf` target) and refuses to record a reading unless every timed page is full and the count is 2,000,000.
- PLAN: S089 runs its browser tests through `tools/e2e/run-existing.mjs`, which runs only the specs that exist; its K1 and K2 checks stay.
- PLAN: Per-table row factories and per-procedure inputs live in unprotected registries (`packages/db/test/tenant-rows.ts`, `packages/server/test/isolation-inputs/`); the frozen and protected suites fail on a table, procedure or platform function without an entry, and every step that adds one owns its entry.
- PLAN: Each frozen server test uses only what exists when its implementer runs (auth tests: `createAuth`, `authRouter()`, `@erp/db/testing`; session-tenant: `me.get`; session-handoff: `tenants.handoff` and the redeem route); S038 owns `signInAs` and `seedTenant`, S039 adds `testApp`; the system-importer scan covers source, apps and tools, not tests.
- PLAN: S045, S085, S096 and S097 depend on S107 (files and cron routes); the seed gives `acme` a logo and colours.
- PLAN: Start-up tests take an unsafe connection from `unsafeDbEnv(kind)` in `@erp/db/testing`, so no `*_DATABASE_URL` name appears outside `packages/db`; the client/staff import fixture is "a file under apps/client (tests included) reaching a staff package".
- PLAN: A finding whose fix needs a frozen path is recorded as `accepted` at any severity with the reason "needs owner-approved contract change" and an entry in `docs/HUMAN_TODO.md`; both fix steps make the closest possible change when a fix proves impossible.
- PLAN: After the machine is replaced, `pnpm verify` and `pnpm accept:run` reinstall packages when `node_modules` is absent, and `tools/db/ensure.mjs` runs `pnpm db:setup` when the roles or databases are missing.
- PLAN: S027 depends on S023 and S024 only, records K3 as not built when S025 is not done, and may spend at most two logged rounds on query shape or indexes when the reading misses. Why: a blocked K3 step must not skip the only review of S015 to S024.
- PLAN: S091 depends on S084, S051 and S005; each extra depends on S089, S090, S092 and only the core steps it uses (S093: S063; S094: S076; S095, S096, S098, S099: S057; S096 and S097: S107; S097: S045); S110 and S100 depend on S089, S090 and S092, and S100 marks the extras' suites "not run" if S110 did not finish. Supersedes the earlier line on the extras' dependencies.

## S001: pinned versions (registry check, 5 December 2026)

Newest release inside the major version named in SPEC 4 (for 0.x packages, inside the minor). Pins live once in the `catalog:` of `pnpm-workspace.yaml`.

| Package | Pinned | Licence | Last release |
| --- | --- | --- | --- |
| @better-auth/stripe | 1.7.29 | MIT | 2026-11-28 |
| @biomejs/biome | 2.6.10 | MIT OR Apache-2.0 | 2026-12-03 |
| @hono/node-server | 2.1.11 | MIT | 2026-11-20 |
| @orpc/client | 1.17.3 | MIT | 2026-12-01 |
| @orpc/contract | 1.17.3 | MIT | 2026-12-01 |
| @orpc/server | 1.17.3 | MIT | 2026-12-01 |
| @playwright/test | 1.65.2 | Apache-2.0 | 2026-12-01 |
| @puckeditor/core | 0.24.2 | MIT | 2026-11-23 |
| @react-pdf/renderer | 4.9.2 | MIT | 2026-11-26 |
| @sentry/node | 11.23.0 | MIT | 2026-12-02 |
| @tanstack/react-query | 5.108.5 | MIT | 2026-12-05 |
| @tanstack/react-router | 1.171.0 | MIT | 2026-12-05 |
| @tanstack/react-table | 9.3.1 | MIT | 2026-10-12 |
| @types/node | 22.20.7 | MIT | 2026-11-25 |
| @types/react | 19.3.3 | MIT | 2026-11-25 |
| @types/react-dom | 19.3.0 | MIT | 2026-09-09 |
| @vitejs/plugin-react | 6.3.1 | MIT | 2026-12-02 |
| ai | 7.1.1 | Apache-2.0 | 2026-12-04 |
| better-auth | 1.7.29 | MIT | 2026-11-28 |
| create-better-t-stack | 3.49.3 | MIT | 2026-11-30 |
| dependency-cruiser | 18.9.0 | MIT | 2026-11-22 |
| drizzle-kit | 0.31.11 | MIT | 2026-09-21 |
| drizzle-orm | 0.45.4 | Apache-2.0 | 2026-10-08 |
| hono | 4.13.23 | MIT | 2026-11-26 |
| i18next | 27.2.11 | MIT | 2026-12-04 |
| license-checker-rseidelsohn | 5.0.1 | BSD-3-Clause | 2026-05-27 |
| react | 19.3.1 | MIT | 2026-10-14 |
| react-dom | 19.3.1 | MIT | 2026-10-14 |
| react-email | 6.11.19 | MIT | 2026-12-04 |
| react-i18next | 18.0.3 | MIT | 2026-11-19 |
| react-querybuilder | 8.29.0 | MIT | 2026-11-26 |
| recharts | 3.11.3 | MIT | 2026-11-29 |
| shadcn | 4.24.1 | MIT | 2026-12-04 |
| squawk-cli | 2.74.0 | (Apache-2.0 OR MIT) | 2026-11-23 |
| stripe | 23.2.0 | MIT | 2026-11-19 |
| tailwindcss | 4.3.5 | MIT | 2026-11-06 |
| tsx | 4.23.15 | MIT | 2026-09-20 |
| turbo | 2.11.13 | MIT | 2026-11-18 |
| typescript | 7.0.2 | Apache-2.0 | 2026-07-08 |
| vite | 8.4.1 | MIT | 2026-12-02 |
| vite-plugin-pwa | 2.0.0 | MIT | 2026-10-03 |
| vitest | 5.1.2 | MIT | 2026-11-25 |
| zod | 4.6.7 | MIT | 2026-10-12 |

- S001: Licence outside the plain list: `@biomejs/biome` (MIT OR Apache-2.0) and `squawk-cli` (Apache-2.0 OR MIT) are dual licences whose both options are allowed, so they stay.
- S001: Name differs from the spec: "React Email 6.11" is the package `react-email` (6.11.19); `@react-email/components` has no 6.x line (latest 1.0.12) and is not used. "Sentry SDK" is `@sentry/node`, "Puck" is `@puckeditor/core`, "Playwright" is `@playwright/test`, "Biome" is `@biomejs/biome`.
- S001: Companions not named in SPEC 4 but needed by the skeleton, pinned on the major their host needs: `@vitejs/plugin-react` 6, `@hono/node-server` 2, `tsx` 4, `@types/node` 22 (Node 22 runtime), `@types/react` and `@types/react-dom` 19. `@orpc/server`, `@orpc/contract`, `@orpc/client` are the oRPC packages for "oRPC 1.17"; `shadcn` is the shadcn CLI 4.24.
- S001: The SPEC 4 minor numbers (for example Turborepo 2.11, TanStack Router 1.170) are treated as the version seen on 5 December; the pin is the newest release in the same major (for example router 1.171.0, turbo 2.11.13), as the step brief says. The pins check enforces the major (0.minor for 0.x packages).
- S001: `create-better-t-stack@3.49` ran (3.49.3) and the flags of SPEC 4 were confirmed (it also needs `--runtime node --db-setup none --payments none --examples none --web-deploy none --server-deploy none` to run without prompts, and refuses `--yes` together with stack flags). Its output pulls in Tailwind, varlock, sample sign-in, database and API code and caret ranges, so the layout of SPEC 5 was built by hand with the same core stack (Vite, TanStack Router and Query, Hono, Biome, Turborepo, pnpm catalog). The PWA add-on (`vite-plugin-pwa`, in the catalog) is installed by a later step. Placeholder route uses code-based TanStack Router routes, so no router plugin is needed.
- S001: Packages have no build step; `exports` point at `src/index.ts`. Typecheck is `tsc --noEmit` per package (TypeScript 7), run through Turborepo. App `build` is `vite build`; the Hono server runs from source with `tsx` (`pnpm --filter @erp/client dev:server`).
- S001: Dev ports: client app 3000, its API 3001; admin app 3100, its API 3101 (`PORT` overrides the API port).
- S002: The `browser` Vitest project uses the `happy-dom` environment (21.0.4, the catalog entry added in `pnpm-workspace.yaml`; root devDependency). SPEC 4 names no DOM library; happy-dom is the lighter one. `tools/checks/pins.mjs` (frozen) rejects catalog entries it does not list, so it needs the line `'happy-dom': '21',` (reported as BLOCKED).
- S002: `.env.test` and `.env.example` use the role-prefixed names of ARCHITECTURE 18 (`CLIENT_`, `ADMIN_`, `MIGRATOR_` + `PLATFORM_DATABASE_URL` / `TENANT_DATABASE_URL`), all pointing at one database (`erp_test` / `erp_dev`); the three split-test databases are created by `pnpm db:setup` and their URLs belong to the `test:split` step.
- S002: `pnpm test:collect` is `tools/test-collect.mjs` (wraps `vitest list` with nothing excluded), because `vitest list` alone exits 0 for a path that matches no file; the wrapper fails then too.
- S002: `db:setup` reaches the superuser as the `postgres` system user over the socket when run as root, else as role `postgres` over TCP, or through `DB_SUPERUSER_URL` when set. Local passwords are fixed: `erp_<role>_local`.

- S002 replanned as S002a (rescue): the `browser` Vitest project needs a DOM library, which SPEC section 4 does not name, and `tools/checks/pins.mjs` rejected any catalog entry outside its list. The check's companion table was incomplete, not too strict: S002a may add `'happy-dom': '21'` to it. No other pin rule changes.
- S002a: `pnpm test:collect` is `tools/test/collect.mjs` (not in the brief's Owns list): `vitest list` only parses files and misses unresolved imports, so it runs `vitest run -t <name nothing matches>` with `ERP_CONTRACT=1`, which imports and collects every file and fails on load errors or empty files.
- S002a: env names follow ARCHITECTURE §18 as `<ROLE>_PLATFORM_DATABASE_URL` / `<ROLE>_TENANT_DATABASE_URL` for ROLE in MIGRATOR, CLIENT, ADMIN; local passwords are `erp_<role>_local`. `tools/db/ensure.mjs` runs `pnpm db:setup` when any of the three roles or five databases is missing (superset of the brief's check).
- S002a: `happy-dom` 21.0.4 added to the catalog and root devDependencies, with `vitest`; the lockfile was regenerated.
- S002a review: the `browser` Vitest project includes `packages/*` minus the `node` packages (`db`, `records`, `permissions`, `config`, `api-contract*`, `server*`) instead of a fixed list, so a package added later is never left out of `pnpm test`; `tools/test/vitest-projects.test.ts` guards it.
- S003: `.npmrc` engine-strict set to false because `license-checker-rseidelsohn@5.0.1` declares node >=24 although it runs on Node 22 (its programmatic API is used; the `.bin` shim is not).
- S003: added `@swc/core` (Apache-2.0, catalog, pins allow-list major 1) as the parser of dependency-cruiser, because dependency-cruiser 18.9 does not support TypeScript 7.0.x and silently scans no .ts files without it.
- S003: licences also allowed beyond the SPEC list: BlueOak-1.0.0, CC0-1.0, CC-BY-3.0, 0BSD (all permissive, all arrive only as development dependencies of the checking tools). "OR" expressions pass when one side is allowed, "AND" when all are; MPL-2.0 passes only for packages not reachable from production dependencies.
- S003: marker string uses the folder name as `<package>` (`STAFF_ONLY::blocks-staff::7f3a`, `...::admin::7f3a`); subpaths `/id`, `/expr`, `/model`, `/server` are recognised as `src/<name>.ts` or `src/<name>/` and as `@erp/<pkg>/<name>`.
- S003: `layout.mjs` and `pins.mjs` take an optional root as first argument (needed for their fixtures); `logical-css` flags a bare `left:`/`right:` in code only on lines mentioning `style` or `css`.
- S003 review: BlueOak-1.0.0, CC0-1.0 and CC-BY-3.0 are allowed only for development dependencies (like MPL-2.0), matching the reason given above; a production dependency under them fails `pnpm check:licences`.
- S004: `writeReading`, `readKpi`, `isBuilt`, `ifBuilt`, `runSuite` and `validate` take the repository root (or a `run` seam) as an optional argument instead of an environment variable, so the tests use temporary folders without adding variables to `.env.example`.
- S004: `tools/checks/kpi-log.mjs` takes a KPI id and an optional root, so it is not in `tools/checks/index.json` (that list runs every check without arguments); `docs/KPI_LOG.md` has the header only, no rows, because nothing is measured yet.
- S004: `pnpm kpi` chains `pnpm kpi:k1` to `pnpm kpi:k7` with `&&`, so it stops at the first failing command; `runSuite` writes the Vitest JSON report to a temporary folder, and its test runs one real contract file (`tools/test/sample.test.ts`).
- S005: `claude-md` and `ci-workflow` are registered in `tools/checks/index.json` too (the brief names registration only for `claude-md`), so `pnpm check` enforces the CI commands; `selftest` needs a fixture per registered check, so `tools/checks/fixtures/claude-md/` and `ci-workflow/` were added outside the owned paths.
- S005: the workflow is at `.github/workflows/ci.yml` (the folder was writable, so `docs/ci/ci.yml` is unused); CI runs `pnpm db:migrate`, which `package.json` does not define yet, so CI fails at that step until the migration step adds it.
- S005: `PORT` added to `.env.example` because `apps/client` and `apps/admin` already read it; `env-example` treats only uncommented `KEY=` lines as declared and has no exemptions.
- S101: added `better-auth`, `@better-auth/stripe` and `stripe` (catalog versions) as root devDependencies so `tools/research/sign-in-library.mjs` can import the installed library; later steps move them to the server packages.
- S006: `erp_client` verbs on `auth` are the adapter verbs of the research file plus the updates it could not record: `invitation` gets `UPDATE` (accept and cancel change its status) and `verification` gets `UPDATE`; `account` is `SELECT` only and `invitation` has no `DELETE`, because only organization deletion needs them and the client role never deletes an organization.
- S006: privileges are compared from the catalog ACLs (`aclexplode`, defaults and `PUBLIC` included), so the first migration must revoke the default `EXECUTE` on functions from `PUBLIC`; entries of `client-role.allow.json` and `client-role.extras.json` are strings `"VERB, VERB on schema.object"`, the form later briefs already use for extras.
- S006: `provision_tenant` takes a fourth argument `hostname`, because the database does not know `APP_DOMAIN` and must write the `tenant_domains` row; `signup_create` takes the id from the application (`newId()`), which also makes it idempotent.
- S006: `getTenantDb(tenantId, role?)` and `platformApi(role?)` take an optional role and `setDbRole(role)` sets the process default (`client`), so shared handler code reaches the admin role inside the admin app; `registerPreCommitCheck` returns a function that removes the check, for tests.
- S006: an unset `APP_ENV` counts as `production` for the preview-tenant parameter (fail closed); when the parameter is honoured it replaces the hostname with no fall-back.
- S006: tests reach the database only through `withConn(role, target, fn)` of `@erp/db/testing` (plain SQL, SQLSTATE in `error.code`), so the frozen tests do not depend on the driver a later step picks; `poolProbe` is the one test seam into the pool of `getTenantDb`. `APP_DOMAIN=erp.test` was added to `.env.test`.
- S006: the session's tenant is its own column `auth.session.tenant_id` (not the library's `activeOrganizationId`, which a library route could change); `auth` columns are the library's field names in snake case, as ARCHITECTURE §3 already names `support_staff_id` and `handoff_id`.
- S006: sign-in hooks use the same string for the audit `action` and the outbox `topic` (`member.add`, `invitation.accept`, …); an accepted invitation writes `invitation.accept` and `member.add`.
- S006: `auth-hooks.test.ts` also calls `provisionOrganization` (built by S038 in the same module as `createAuth`), because an organization whose id is the tenant id cannot be created through `createAuth` alone; `session-handoff.test.ts` calls `tenants.handoff` with `{ tenantId }` and finds the redeem URL anywhere in the output, since the API contract (S037) fixes the exact shapes later.
- S006: the frozen tests come to about 1,030 lines with their two helper files, above the brief's "about 700": ten files with the catalog SQL each was tried with; cases are data-driven and no pinned behaviour was dropped to shorten them.
- S102: `platform-api.test.ts` inserts its fixtures (features, a plan, templates, overrides, billing rows, raw signups and hand-offs) as `erp_migrator` with the columns of ARCHITECTURE §3 only; user, owner and staff ids are fresh UUIDs from `newTenantId()` with no `auth`/`staff` rows behind them (the functions trust the ids they get), and `template_versions.published_by` is left null.
- S102: names are made unique per run (a random suffix for plan, feature and template keys and subdomains) and nothing is deleted afterwards, because published template versions cannot be changed or deleted and the frozen tests already leave test tenants behind.
- S102: "erp_client with another tenant's ids returns nothing of that tenant" is pinned as: a call with tenant A's ids answers none of tenant B's ids and leaves every platform row of B unchanged, since tenancy.md §3 says the functions trust the ids they are given (a call with B's ids returns B by design).
- S007: the PostgreSQL driver of `packages/db` is `postgres` (porsager, Unlicense, exact version in the catalog and a major in `tools/checks/pins.mjs`); `tsx` runs the TypeScript commands (`pnpm db:migrate`, `pnpm db:online`) and loads online step files through `tsx/esm/api` (`tsImport`), because `pnpm check:no-eval` rejects `import()` with a computed argument.
- S007: a failed migration file is retried (five times, pause 500 ms, 1 s, 1.5 s, ...) only for transient errors (lock timeout, deadlock, serialization failure, cancelled statement, connection errors); a syntax error or a missing table fails at once, because a retry cannot change it.
- S007: `CREATE INDEX CONCURRENTLY` cannot run in a transaction, so a file whose first lines contain `-- erp:no-transaction` holding exactly one statement runs outside the per-file transaction (and should be written to be repeatable, for example `if not exists`); `pnpm check:migrations` then runs squawk without assuming a transaction. Every other file is checked with `--assume-in-transaction`, so an index on a table created in the same file is allowed.
- S007: `meta.schema_migrations` is keyed by (kind, name) because the default setup puts platform and tenant files in one database; it also stores the file's SHA-256, and a changed applied file stops the run. The bookkeeping tables are created by the runner itself under the advisory lock, not by a migration file. Tests give the runner a scratch `schema` name instead of `meta`.
- S007: with no `--target`, the commands use the process environment when `MIGRATOR_PLATFORM_DATABASE_URL` or `PLATFORM_DATABASE_URL` is set, else the `dev` target; a named target uses the local roles and databases (`erp_dev`, `erp_test`, `erp_test_platform`/`erp_test_tenant`/`erp_test_tenant_b`, `erp_e2e`, `erp_perf`) on localhost:5432. `erp_e2e` and `erp_perf` are not created by `pnpm db:setup`; the steps that use them create them.
- S007: `newId()` keeps ids strictly increasing inside one process: within a millisecond a 12-bit counter in the `rand_a` field counts up, and a clock that steps back keeps the last time, so sorting ids sorts by creation.
- S007: until S010 adds it, `ctx.forEachTenant` of an online step rejects with an error naming S010.
- S008: added `drizzle-orm` (catalog version) to `@erp/db` for `src/schema/tenant.ts`; the brief asks for Drizzle table definitions and the catalog already pins it.
- S008: tenant tables get `SELECT, INSERT, UPDATE, DELETE` for both app roles through default privileges of `erp_migrator` in schema `tenant`; a narrower table (`audit_log`, later `config_versions`) revokes and grants by name in its own migration. Platform `auth` tables get no default for `erp_client` (granted by name by the creating step); `erp_admin` gets table defaults on `auth`, `staff`, `platform` and `EXECUTE` default on `platform_api`.
- S008: `withConn` sends a string parameter for a json/jsonb column as the JSON text itself (the frozen tests pass JSON documents as strings with `$1::jsonb`; the driver would otherwise encode them a second time).
- S008: `tenant_fn.purge_tenant` is `SECURITY DEFINER` (owner `erp_migrator`, bound by forced RLS), sets `app.tenant_id` for the transaction and restores it, and deletes tables in repeated passes so foreign keys between later tenant tables do not matter.
- S008 (review): added `packages/db/test/tenant/base-tables.test.ts` for what the frozen tests leave open: the grants of `erp_admin` in `tenant` (§1.7), who may run the `tenant_fn` functions, what `purge_tenant` deletes, the `files` size limit, and that every table in `src/schema/tenant.ts` matches the catalog (a later table added there must match its migration).
- S009: arguments of the `platform_api` functions are named `p_<name>` so a column of the same name never shadows them; callers pass them by position. `signup_create` and `signup_create_staff` share the helper `platform.signup_insert` (schema `platform`, not executable by an app role), so `platform_api` holds exactly the listed functions.
- S009: the `platform` migrations are `0002_platform_tables.sql` and `0003_platform_api.sql`. Hand-off and funnel-event ids are made inside the function with `gen_random_uuid()` (the function has no id argument and SQL has no `newId()`); a hand-off token is two random UUIDs without hyphens (64 hex characters).
- S009: `tenants.plan_key`, `signups.plan_key`, `tenants.database_id` and the tenant-owned platform tables are foreign keys; `createTestTenant` therefore creates the plan `testing` when no `planKey` is given, and registers a further `database` id (with the region of `main`) in `platform.databases`. `main` has region `eu`.
- S009: `platformApi(role?)` defaults to `client` until S010's `setDbRole` is wired in. `funnel_track` for a `signup_id` that does not exist returns `false` and records nothing. A hostname or subdomain that collides at insert time in `provision_tenant` raises `SUBDOMAIN_TAKEN`.
- S010: `pnpm db:setup` also creates a login superuser `local_superuser` (not named `erp_*`, so queries over the app roles skip it), because the sandbox superuser `postgres` has no TCP password and `unsafeDbEnv('superuser')` and the role-safety tests need one to connect as. Only tests use it.
- S010: `assertSafeDbRole` opens short-lived connections from the environment at call time (not the shared pools), checks the platform URL and every tenant URL, and throws the most serious reason found (superuser, bypassrls, owns-tenant-table, platform-privilege) so the answer does not depend on which database is checked first.
- S010: `ctx.forEachTenant` keeps its resume point as the platform job cursor `online:<schema>:<step id>` (empty when a pass is complete), apart from the step's own saved state; `platformApi(role, env)` got an optional env argument and now defaults to the process role of `setDbRole`.
- S010: `pnpm test:split` is `ERP_TEST_ENV=split vitest run`; `vitest.config.ts` and `tools/db/global-setup.mjs` pick `.env.test.split` and `db:migrate --target split` from that variable. The stale test "says that forEachTenant is not built yet" in packages/db/test/migrate/online.test.ts was removed; packages/db/test/tenant/for-each-tenant.test.ts replaces it.
- S010 (review): inside `TenantDb.read`, `tx.query` always uses the extended protocol, so one text holds one statement (`commit; ...` is refused with `42601`). `platformApi()` and `poolProbe` without a role read the process role at each call. `resolveTenant` compares `APP_ENV` trimmed and in lower case; a blank value counts as unset. `assertSafeDbRole` shares a check that is already running for the same kind and URLs and remembers nothing afterwards.
- S013: the tenancy milestone keeps `processOutbox` as the second (internal, outbox-only) writable tenant transaction and adds no Drizzle handle to `tx`; both are recorded in the "Deviations" section of docs/contracts/tenancy.md and as clause changes in the S013 report. `packages/db/test/tenant/seams.test.ts` checks the parts together in every tenant database and that every tenant table is protected in the migration file that creates it.
- Milestone refresh after S013: docs/contracts/tenancy.md was amended to match the code: §5.1 names the internal outbox-only transaction of `processOutbox` (§5.4) as the one exception to "`commitChange` is the only code that opens a writable tenant transaction", and §4.1 says there is no Drizzle handle beside `tx.query` and Drizzle files describe tables only; the two matching "Deviations" items are marked resolved, and the briefs S044, S107 (authorize before `storeFile`) and S064 (`p_<name>` arguments, grant by name) were corrected.
- S014: expression logic is two-valued (records.md §4.5): a comparison with a missing value is false, `ne` is exactly `not eq`, `not` simply negates. SQL three-valued logic would hide rows without a value from "status is not won", and the browser would need the same hidden third value; a permission condition still fails closed because two missing values are never equal.
- S014: `evaluate(expr, record, scope)` gets the record type inside `record` (`{ type, row }`), and `compileExpr` gets it through `resolve`, so both check operators and operand types the same way and reject the same expressions. Expression errors are `ExprError` in `packages/records/src/contract.ts`, not `ValidationError`: browser code cannot load the classes of `@erp/db`; the store converts them (§4.6, §6.2).
- S014: text sorts and groups by `collate "und-x-icu"` and `contains`/`startsWith` lower-case with it, so results do not depend on the locale a database was created with (local databases are `C.UTF-8`). Ordering operators (`lt` …) do not exist for text, because the browser cannot reproduce a collation.
- S014: `tenant.rt_sample` has one column per column kind (eight kinds, nine columns: money is amount plus `_currency`) and `extra`; the sample table type binds eight fields to columns and keeps six in `extra`, so both paths of a typed table are tested. `multiChoice` is `jsonb` on both storage settings, so `fieldSql` gives one SQL type per field type.
- S014: `indexed` is a hint without visible effect (§2.4); what it switches on is left to S026. `sampleSchema()` ids are fixed constants, so rows written by one process can be read by another.
- S014: `insertRawRecord` takes a fourth, optional argument (system values and the schema) and writes through one `commitChange` (`record.raw_insert`), so "writes only through `commitChange`" has no exception for tests and tools.
- S014: list `limit` above 200 is refused, not clamped; a duplicate client id on create is a `ValidationError` (`id_taken`), not a `ConflictError`, which is reserved for version conflicts and always carries a row; `ownerId` cannot be set by callers yet (S020 or later may add it).
- S014: besides the entries named in the brief, stubs exist at `packages/records/src/sql/field-sql.ts` and `sql/compile.ts` (the frozen SQL test imports the paths ARCHITECTURE §6 names) and `src/pending.ts` (the one error the stubs throw). The case tables were checked against a throwaway evaluator and SQL compiler on temporary tables; nothing of that is in the repository.
- S015: a reference field without targetTypeId is not an invalid_target (only a target that names no type is); records.md §3.2 is silent on a missing one.
- S103: the store tests call `systemPolicy()` as the brief says, although `@erp/records/system` is still the S020 stub; S017, the first step that runs them, needs the one-line policy of records.md §3.5 (or S020 first).
- S103: a cursor "that does not decode" is pinned only with text that is not base64url JSON at all; a cursor that decodes to JSON of another shape is left to the store, as records.md §6.4 does not say how strictly the members are read.
- S103: the frozen store tests run about 1100 lines instead of about 700; every clause of records.md §6.1 to §6.12 that a store test can see got a case, and the length is mostly the formatter splitting the data tables.
- S017: the store applies a policy in one place, `readAccess` in `packages/records/src/store/get.ts`; until S022 it applies a policy that reads a type without condition or hidden fields and refuses any restricting one with an error (fail closed) instead of reading more than it allows. `systemPolicy()` was built here (one-liner of records.md §3.5) because the store tests need it.
- S019: Write policy checks (`checkPolicy` in `store/write.ts`) refuse with `ForbiddenError` when the type has no allowing rule; a rule with `when`, `hidden` or `readonly` throws a plain Error until S023, as the read side does for S022, so nothing is written beyond what the policy allows.
- S019: `update` and `remove` lock the row (`select ... for update`) in `authorize` (so NotFound precedes Forbidden, then Validation, then Conflict) and the writing statement also carries `version = expectedVersion`; old values for the audit come from the locked row. Removed `src/pending.ts` since nothing uses it any more.
- S020: a submitted value for a hidden or read-only field is ignored, not refused (permissions.md §4.1): the key is dropped before validation, so nothing about a hidden field shows in an error, a form that sends back a whole row still saves, and the stored value stays. A `required` field that is hidden or read-only makes `create` forbidden, because the record could never be valid.
- S020: `buildAccessPolicy(roles, user)` takes `user: { id: string | null }`; null (nobody signed in) allows nothing. Conditions keep the variable `user.id` and the store resolves it from `actor.userId`, as records.md §6.2 already does for filters; rewriting conditions per user would add a second place that binds the user. `grantsOf(roles)` is the companion for the two grants.
- S020: fields are combined per type, as ARCHITECTURE §7 says: hidden only if every reading role hides it, read-only only if every creating or updating role locks it (permissions.md §2.3, §2.4). The known consequence is written down as §2.7. Conditions of several roles are or-ed in the order of role ids so the policy does not depend on argument order; a condition `parseExpr` refuses, alone or combined, never allows (§2.6).
- S020: a type the caller may not read gives `ForbiddenError` from `list`, `get` and `totals` but empty results from `labels` and `getMany`, the two bulk re-check channels, so a page with relation labels or a search over several types does not fail on one type. A record outside the read condition does not exist: `get` is null, and `update` and `remove` answer `NotFoundError` like for a missing id, which also guarantees that a conflict reply never shows a row the caller cannot read.
- S020: an update condition is checked on the stored row before validation and on the new row after the write and the version check (permissions.md §4.3); the new-row check comes last because it needs the validated row, and a stale version is the more useful answer when both apply. A rule condition never sees the query's `scope`.
- S020: the role cache is not invalidated by `setUserRoles` (other processes hold their own cache, so the 30 s age of an entry is the guarantee); it has a size limit (10 000 entries) and a user holds at most 20 roles. Server-side types live in `packages/permissions/src/server/contract.ts`, because only files under `src/server` may import `@erp/db` (type imports count for the import check).
- S020: the importer scan also skips folders named `fixtures`, `tests`, `__tests__` and build output, and files named `*.test.*` or `*.spec.*`, besides `test` folders; a relative import of `packages/records/src/system.ts` counts like the package name.
- S020: the frozen permission tests are about 1370 lines, not about 900: one case per channel on both storage settings, the matrix with its reference model (about 300 lines for 736 cases) and the role cache; every case was kept because the implementing steps cannot add to these files.
- S025: The seed and harness are TypeScript run with `tsx` from `tools/perf` and import `packages/db`, `packages/records` and `packages/permissions` by relative path (the root has no workspace links); the marker row is `perf_seed.marker` in `erp_perf`, which holds the generated ids (type, fields, tenants, users) so the harness rebuilds the schema. `pnpm perf:seed` creates `erp_perf` itself (owner `erp_migrator`) rather than extending `tools/db`, and skips when the marker row exists and the big tenant still counts 2,000,000 rows; otherwise it truncates `tenant.records`, removes its `perf-*` tenants and seeds afresh.
- S025: The big tenant is written in batches of 100,000 rows; a small tenant is one transaction of 200 rows, because the row-level policy allows one tenant per transaction. Record ids in the seed are `gen_random_uuid()` in SQL, tenant, type, field and user ids are `newId()`.
- S025: The permission condition of the K3 role is `category ne <an option no row uses>`, so every row passes, the total count stays 2,000,000 (which the harness checks) and the condition is still compiled into every query. Until S022 the store refuses a policy with a condition; the harness probes this once and then times the same role without the condition, saying so in `kpi.json` and `docs/KPI_LOG.md`. When the store accepts conditions the probe passes and S027's reading includes it with no change to the harness.
- S025: K3 `value` is the worst list p95 in ms (numeric); the grouped total time and the per-query figures are in `detail`. Page size 50, 5 warm-up runs then 100 timed runs per page; each total is run once to warm up and 5 times timed, the worst is the reading. `pass` is both targets met.
