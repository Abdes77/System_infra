# 026. Working method: how one non-developer builds and verifies this with Claude Code

**Status (7 December 2026): Superseded in part.** The aim holds: correctness shown by commands and by things the owner can see, never by reading code. Two things changed. First, **there is no human reviewer of any kind**: the owner decided that all work and all review are done by Claude (`docs/REQUIREMENTS.md` sections 1 and 12; `docs/DECISIONS.md`, `OWNER:` lines), so the paid human reviews, the standing part-time reviewer and the penetration test below are replaced by independent Claude reviews, the automated isolation and permission tests and the threat model, with the residual risk stated under "Review". Second, **the MVP was built another way** (`docs/SPEC.md` section 6; `docs/BUILD_REPORT.md`): one unattended run of 108 steps over about 36 hours, from a plan checked by critic agents; four design steps wrote the contracts and frozen tests first (`docs/contracts/`); every step ended with `pnpm verify` (types, lint, 21 registered checks, the fast tests, about three minutes); 26 independent reviews were held on the steps the plan named; a threat model and hardening pass closed the security findings with tests or recorded them as accepted; and the acceptance steps took the KPI readings. It used Drizzle only to describe tables with SQL sent through `getTenantDb` and `commitChange`, not Kysely; the versions fixed in `docs/SPEC.md` (TypeScript 7.0, pnpm 10, Node 22, Biome rather than ESLint), not the six-month rule; adapters in `packages/server/src/adapters`; recipes in `docs/HOWTO.md` instead of generators; and no nightly tier, mutation testing or preview deployments (nothing is deployed yet). The `CLAUDE.md` in the repository is that build's version (see below). The rule that the coding agent never holds production credentials has one owner-decided exception at launch (see "Who and what can touch production").

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy to adjust, but the habits must exist from the first day.
- **Covers:** repository conventions and `CLAUDE.md`; test strategy; dividing work into provable chunks; how the owner checks work without reading code; who may touch production.

## In plain language

Nobody will read the code to check it. So the project is organised so that **correctness is shown by machines and by things the owner can see**: tests that run on every change, a preview copy of the app to click through, a short proof report in plain language, and a second, independent AI review. Work is cut into small chunks, each of which ends with a command that either passes or fails.

Three things were added after the independent review:

- **Checks come in three tiers**, so the everyday check stays fast (about ten minutes) and the heavy ones still run every night.
- **No human expert reviews the work** (owner decision, 7 December 2026). An independent Claude review, by a session that has not seen the work, checks every change to tenant isolation, sign-in and permissions before it ships. An AI reviewing an AI's work shares its blind spots; this is said openly instead of being hoped away, and the owner accepts that risk.
- **The coding agent never holds the keys to production.** Changes reach production only through the delivery pipeline.

## Context

The owner is not a developer and builds with Claude Code. No code review by reading is available day to day. The cost of the three worst defects (one tenant seeing another's data, a user seeing more than their role allows, wrong money) is very high, and those are exactly the defects that look fine in a demonstration.

## Options considered

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **AI only:** Claude Code builds, a separate AI session reviews, automated tests decide | Cheapest; no dependence on anyone's calendar | The builder and the reviewer are the same kind of mind and tend to miss the same things. Tests written by the builder prove what the builder thought of. Nobody independent has looked at the foundations before customers' data rests on them. | Rejected on 5 December 2026; **chosen by the owner on 7 December 2026** (`docs/REQUIREMENTS.md` section 12), accepting the risk in the "Against" column |
| **A part-time senior engineer reviews every change from day one** | The conventional answer; a real second pair of eyes; also the "second person" that auditors expect | Costly before there is revenue; reviewing every change of a fast AI builder is a near full-time job; the project would move at the reviewer's pace; most changes (a new block, a new page) do not need an expert | Rejected; no human reviewer is planned |
| **A mix: machine-enforced rules and tiered automated proof on every change, an independent AI review on every change, and paid human expert review at fixed points on the parts that matter most** | Human attention is spent where a defect is most expensive (tenancy, sign-in, permissions) and at the moments when fixing is still cheap (after the first working slice, and before launch) | Between those points, no human expert sees the code; this residual risk is accepted and written in `docs/plan/RISKS.md` | Chosen on 5 December 2026; superseded by the owner's decision that no person reviews |

**What would change this:** only the owner. If certification (SOC 2 / ISO 27001) is pursued, the external auditor decides whether the independent Claude review counts as the second approver of changes (decision 025).

## Decision

### Repository conventions

- One monorepo, TypeScript in strict mode everywhere, one package manager (pnpm), and one command for the everyday check: **`pnpm verify`** (the fast gate, below).
- **Proven versions only** (proposed here; the MVP was built on the versions fixed in `docs/SPEC.md`, among them TypeScript 7.0, pnpm 10 and Node 22, and upgraded no major version during the build). No major version younger than six months goes into production dependencies. New releases are adopted on a schedule, not on the day they appear.
- **Database access.** This record chose Kysely (a query builder: a library that assembles SQL in a type-checked way) with its types generated from the real database. The MVP instead sends parameterized SQL through `getTenantDb` and `commitChange`, with Drizzle files describing the tables only (`docs/ARCHITECTURE.md` §4).
- **Ports and adapters for every vendor.** Code outside the adapters (`packages/integrations` in this design; `packages/server/src/adapters` in the MVP) never imports a vendor's library. Each vendor (email, payments, storage, PDF, AI, sign-in) sits behind a small interface with a fake implementation for tests. This is what makes the exit paths in `docs/plan/STACK.md` real.
- **Generators over hand-writing:** `pnpm new:block`, `new:record-type`, `new:workflow-step`, `new:migration` create the files, tests and documentation stubs in the approved shape. (Proposed; the MVP has short recipes in `docs/HOWTO.md` instead.)
- **Decision records** in `docs/plan/decisions/` are updated in the same change as any deviation from them. Choices made while building are recorded one line each in `docs/DECISIONS.md`.

### Who and what can touch production

- **The coding agent never receives production credentials**: no production database address or password, no production vendor keys, no production secrets. It works in the repository and in preview environments filled with seeded demo data.
- **Production changes go only through the delivery pipeline**, after the checks pass. There is no "quick fix directly on production". The build merges a part into `main` only when every check is green and the independent reviews are done (`docs/DECISIONS.md`, last `OWNER:` line); the owner gets a release note for each part and can hold a release back by writing "pause" to the session that drives the build, but does not approve each change. (`.github/workflows/ci.yml` runs its `migrate` job after every green push to `main` once the secret of item 10.2 is set. Deploys and rollback are Vercel's own, not pipeline steps, and there are no automatic smoke tests or rollback; `docs/RUNBOOK.md`.)
- **One exception, decided by the owner on 7 December 2026** because there is no human developer: the one-off launch steps of `docs/HUMAN_TODO.md` (first migration, platform seed and the first staff owner, items 6.1, 6.2 and 7.1), and the backup account and nightly copy job of items 2.7 and 1.12, are run by Claude Code with the hosted database's addresses and the backup account's access. After launch, migrations run from the CI pipeline (item 10.2).
- Looking into a production problem uses the monitoring tools, which carry identifiers and never customer data (decision 025). If production data must be inspected, a named maintenance job is run from the admin console with a recorded approval (the `platform_ops` role, decision 006; not built, the MVP has three roles), never an ad-hoc connection.

### Database changes (migrations)

- Written as **plain SQL files**, one per change (in the MVP added by hand, `docs/HOWTO.md`, and checked by `pnpm check`).
- Checked by a **migration linter**: an automated check that rejects statements known to lock or rewrite a large table, or to break the running version of the app.
- Every statement runs with a **lock timeout and a statement timeout**, so a change that cannot get its lock gives up instead of freezing the app.
- Three steps in separate releases: **expand** (add the new column or table), **backfill** (copy data in small batches), **contract** (remove the old shape once nothing reads it). The running app must work with the database both before and after each step.
- **Dry run on a production-size branch** (a full-size copy), performed by the pipeline only, before the change is applied for real. (Not built: the CI `migrate` job applies migrations directly.)

### What `CLAUDE.md` contains

The `CLAUDE.md` in the repository is the MVP's version: short commands for the rules of `docs/SPEC.md` (tenant data only through `getTenantDb`, writes only through `commitChange`, the copy rule, feature keys, licences, logical directions, and frozen contract tests changed only with the owner's consent; since 7 December 2026 that consent is standing: a frozen contract test is changed whenever the work needs it, without asking and without pausing the build, and each change is recorded in `docs/DECISIONS.md` (which clause, why, in which commit) and passes an independent Claude review before it ships, `docs/REQUIREMENTS.md` section 14, D11), with the recipes in `docs/HOWTO.md`. The list below is the fuller version this record proposed.

1. **The invariants, as short imperative rules.**
   - The database is reached only through `withTenant`. No network call (email, HTTP, AI, file storage) is made inside it.
   - Business data is read and written only through the record engine.
   - Every tenant table has `tenant_id` first in its key and forced row-level security. The four database roles are used as defined in decision 006 and never widened.
   - Job payloads carry identifiers only, never field values.
   - Every signed-in response is marked `private, no-store`.
   - No vendor library outside `integrations`. The client app never imports admin packages.
   - Money is decimal, never floating-point; in JSON it is a decimal written as text.
   - Migrations follow expand → backfill → contract.
   - Nothing is deleted without an audit entry.
   - Never ask for, store or use production credentials.
2. **The commands** and what "done" means: `pnpm verify` passes, a proof report is produced, documentation is updated.
3. **The map:** what each app and package is for and what it may import.
4. **The recipes:** how to add a block type, a field type, a workflow step, an API endpoint, a migration.
5. **The stop list** (superseded on 7 December 2026: the build runs unattended and never stops to ask, `docs/DECISIONS.md`, last `OWNER:` line. Changes to isolation, permissions, database roles or the sign-in boundary get an independent Claude review instead (`docs/REQUIREMENTS.md` section 12); a new vendor is the planned choice of `docs/plan/STACK.md`, built against a stand-in until the owner opens the account; destructive migrations are not made, a replaced table stays until the owner decides otherwise (`docs/plan/BUILD_ORDER.md`); lowering a test threshold is forbidden by `CLAUDE.md`. The list as first proposed, of changes that needed the owner's explicit approval:) adding a vendor or a paid plan; adopting a major version younger than six months; any change to isolation, permissions, database roles or the sign-in boundary; a contract-step (destructive) migration; lowering a test threshold or moving a check to a slower tier; changing a published API in a breaking way.
6. **Style:** small files, no cleverness, clear names, comments that explain why.

### Test strategy: three tiers

Running everything on every change would take hours and would soon be skipped. So checks are sorted by how often they must run.

| Tier | When | How long | Purpose |
| --- | --- | --- | --- |
| **Fast gate** (`pnpm verify`) | Every change, before it can be merged | About 10 minutes (about 3 in the MVP) | Stops the common and the catastrophic: wrong types, broken rules, failing unit tests, a table without isolation |
| **Nightly suites** (`pnpm verify:nightly`) | Every night on the main line, and on demand before a release | One to a few hours | The exhaustive and the slow: every route against every role and tenant, tests of the tests, real browsers |
| **Milestone load tests** | Before launch (the MVP's KPI readings) and before each scale step (roadmap S groups) | Hours, with prepared data | Behaviour under size and load |

A failing nightly suite blocks the next release and is the first job of the next day. Moving a check from the fast gate to the nightly tier is on the stop list.

| Layer | What it proves | Tooling | Tier |
| --- | --- | --- | --- |
| Types, lint, import-boundary and database-access rules, migration linter | The structural rules in `CLAUDE.md` hold | TypeScript, ESLint, custom rules | Fast gate |
| Unit tests, including generated (property-based) cases | Formula language, configuration merge and compare, permission compilation, numbering, money arithmetic | Vitest, fast-check | Fast gate |
| Integration tests on a real PostgreSQL | The record engine's SQL, row-level security, migrations, the job queue, the four database roles (three in the MVP: `erp_migrator`, `erp_client`, `erp_admin`) | Vitest, a disposable database per run | Fast gate (core), nightly (full) |
| **Isolation catalogue test** | Every tenant table has forced row-level security and the standard rule; no privileges on table parts (decision 006) | Query against the schema | Fast gate; also hourly in production |
| **Tenant-isolation suite** | No route, job, maintenance tool, export, email, log line or cached response carries another tenant's data (decision 006) | Generated from the API contract; canary strings | Nightly (a sample of changed routes in the fast gate) |
| **Permission matrix** | Role × record × field outcomes on every route, including search, history, totals, export, PDF and AI (decision 012) | Table-driven tests | Fast gate: a sample covering each rule type; nightly: the full matrix |
| Mutation testing on isolation, permissions, formula and merge packages | The tests would actually catch a break | Stryker | Nightly |
| Contract tests | The public API did not change incompatibly | OpenAPI comparison in CI | Fast gate |
| Config-compatibility tests | Saved settings of every past block version still load | Stored samples | Fast gate |
| End-to-end tests | The golden paths work in a real browser, in English and the generated right-to-left test language `ar-XB` (decision 028), on desktop and phone sizes | Playwright | Nightly (a smoke path in the fast gate) |
| Accessibility checks | WCAG 2.2 AA rules that can be automated | axe in Playwright | Nightly |
| Performance budgets | Bundle size, first-load time, response-time budgets | Lighthouse CI, timed API tests | Bundle size in the fast gate; the rest nightly |
| Load tests | In the MVP: the speed harness (K3, 2,000,000 records among 1,000 tenants) and the upgrade rehearsal under load (K4). Later: the change-feed load and data written per save when S3 and F1 arrive, and 5,000 tenants before the S groups that serve that scale | k6 | Milestone |
| Restore drill | A backup can actually be restored and passes checks (decision 025) | Automated monthly job | Scheduled |

### Review

- **No human reviewer.** There is no human security engineer, no standing reviewer and no paid penetration test (owner decision, 7 December 2026; `docs/REQUIREMENTS.md` sections 1 and 12). Review that this record first gave to a person is done by Claude.
- **The independent Claude review.** A fresh Claude session that has not seen the building conversation reviews every change to tenant isolation, sign-in and permissions before it ships, against the invariants, the contracts and the threat model (`docs/THREAT_MODEL.md`). In the MVP build, 26 such reviews were held on the steps the build plan named (`docs/BUILD_REPORT.md`, "Steps").
- **What it is and is not.** It is cheap, tireless and catches a great deal. It shares training and habits of thought with the AI that wrote the code, so a mistake that seems reasonable to one often seems reasonable to the other. The automated isolation and permission suites, which prove behaviour by running it, and the threat model stand against that; the risk that remains is accepted by the owner.
- **An external auditor** is needed only if and when certification (SOC 2 / ISO 27001) is pursued (decision 025).

### Chunks that can be proven done

Each roadmap group is split into chunks of roughly one to three days. A chunk has: a one-paragraph goal in plain language; acceptance scenarios written as "given / when / then"; the commands that prove it; and what the owner will see. A chunk is not started until its acceptance scenarios exist, and not finished until its end-to-end test for those scenarios passes.

### How the owner checks a finished chunk without reading code

1. **A preview deployment**: every change gets its own temporary copy of the app with seeded demo tenants and a link.
2. **A click-through checklist** in plain language ("log in as Sara the sales rep; you should see three deals and no cost column").
3. **A recording**: the end-to-end test of the acceptance scenario saved as a short video and screenshots.
4. **A proof report** generated by CI, one page: what was built, which tier of tests ran and passed, isolation suite result, permission matrix coverage, client bundle free of admin code (yes/no), performance budgets (pass/fail), new vendors or costs (none / list), result of last night's heavy suites, anything skipped and why.
5. **An independent AI review**, as described above. Disagreements between builder and reviewer go to the owner.
6. **Seeded demo tenants** on a permanent staging environment for free exploration.

## Consequences

- Building the test harness, checks and proof report comes before features. The MVP did this first: `pnpm verify`, the registered checks and the build report.
- Later Claude sessions, and a developer if one is ever hired, inherit conventional tools, enforced boundaries and a decision log.
- There is no paid human review (owner decision). Its cost is risk, not money: see "Review" above.
- The fast gate does not run everything. A defect can pass it and be caught only that night; releases therefore wait for a green nightly run.
- Staying six months behind the newest major versions means occasionally waiting for a useful feature. It also means other people find the worst bugs first.
- The approach cannot prove the absence of every defect. It concentrates proof where a defect is most costly: isolation, permissions, money, configuration upgrades.

## When to revisit

- The fast gate takes more than about ten minutes: run only the tests of the packages a change touches, or move a suite to the nightly tier (with the owner's approval).
- The nightly suites no longer finish overnight: split them across parallel runners before dropping anything.
- A serious defect in isolation, sign-in or permissions is found that every automated check and every Claude review missed: the owner's decision against human review (`docs/REQUIREMENTS.md` section 1) is the thing to revisit.
- A second builder or developer joins: human review of every change touching isolation, permissions or money becomes possible; whether to start it is the owner's decision.
