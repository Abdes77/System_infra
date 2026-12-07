# 026. Working method: how one non-developer builds and verifies this with Claude Code

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy to adjust, but the habits must exist from the first day.
- **Covers:** repository conventions and `CLAUDE.md`; test strategy; dividing work into provable chunks; how the owner checks work without reading code; who may touch production.

## In plain language

Nobody will read the code to check it. So the project is organised so that **correctness is shown by machines and by things the owner can see**: tests that run on every change, a preview copy of the app to click through, a short proof report in plain language, and a second, independent AI review. Work is cut into small chunks, each of which ends with a command that either passes or fails.

Three things were added after the independent review:

- **Checks come in three tiers**, so the everyday check stays fast (about ten minutes) and the heavy ones still run every night.
- **A human security expert reviews the foundations twice**: at the end of phase 1 and before launch. An AI reviewing an AI's work shares its blind spots; this is said openly instead of being hoped away.
- **The coding agent never holds the keys to production.** Changes reach production only through the delivery pipeline.

## Context

The owner is not a developer and builds with Claude Code. No code review by reading is available day to day. The cost of the three worst defects (one tenant seeing another's data, a user seeing more than their role allows, wrong money) is very high, and those are exactly the defects that look fine in a demonstration.

## Options considered

| Option | For | Against | Verdict |
| --- | --- | --- | --- |
| **AI only:** Claude Code builds, a separate AI session reviews, automated tests decide | Cheapest; no dependence on anyone's calendar | The builder and the reviewer are the same kind of mind and tend to miss the same things. Tests written by the builder prove what the builder thought of. Nobody independent has looked at the foundations before customers' data rests on them. | Rejected as the whole method |
| **A part-time senior engineer reviews every change from day one** | The conventional answer; a real second pair of eyes; also the "second person" that auditors expect | Costly before there is revenue; reviewing every change of a fast AI builder is a near full-time job; the project would move at the reviewer's pace; most changes (a new block, a new page) do not need an expert | Rejected for every change; adopted later as a standing arrangement |
| **A mix: machine-enforced rules and tiered automated proof on every change, an independent AI review on every change, and paid human expert review at fixed points on the parts that matter most** | Human attention is spent where a defect is most expensive (tenancy, sign-in, permissions) and at the moments when fixing is still cheap (end of phase 1, before launch) | Between those points, no human expert sees the code; this residual risk is accepted and written in `RISKS.md` | **Chosen** |

**What would change this:** revenue that supports a standing part-time reviewer (recommended as soon as there are paying tenants, and required before a SOC 2 Type II period, decision 025); or a human review at the end of phase 1 that finds serious problems the automated proof missed, in which case human review becomes more frequent immediately.

## Decision

### Repository conventions

- One monorepo, TypeScript in strict mode everywhere, one package manager (pnpm), and one command for the everyday check: **`pnpm verify`** (the fast gate, below).
- **Proven versions only.** No major version younger than six months goes into production dependencies. Today that means TypeScript 6.x (7.x once it has been stable for six months), pnpm 11 and Node.js 26 LTS. New releases are adopted on a schedule, not on the day they appear.
- **Database access through Kysely** (a query builder: a library that assembles SQL in a type-checked way) with its types **generated from the real database**, so the code cannot disagree with the tables. It replaces the earlier choice of Drizzle (decision 005).
- **Ports and adapters for every vendor.** Code outside `packages/integrations` never imports a vendor's library. Each vendor (email, payments, storage, PDF, AI, sign-in) sits behind a small interface with a fake implementation for tests. This is what makes the exit paths in `STACK.md` real.
- **Generators over hand-writing:** `pnpm new:block`, `new:record-type`, `new:workflow-step`, `new:migration` create the files, tests and documentation stubs in the approved shape.
- **Decision records** in `docs/decisions/` are updated in the same change as any deviation from them.

### Who and what can touch production

- **The coding agent never receives production credentials**: no production database address or password, no production vendor keys, no production secrets. It works in the repository and in preview environments filled with seeded demo data.
- **Production changes go only through the delivery pipeline**, after the checks pass and the owner approves. There is no "quick fix directly on production".
- Looking into a production problem uses the monitoring tools, which carry identifiers and never customer data (decision 025). If production data must be inspected, a named maintenance job is run from the admin console with a recorded approval (the `platform_ops` role, decision 006), never an ad-hoc connection.

### Database changes (migrations)

- Written as **plain SQL files**, one per change, created by the generator.
- Checked by a **migration linter**: an automated check that rejects statements known to lock or rewrite a large table, or to break the running version of the app.
- Every statement runs with a **lock timeout and a statement timeout**, so a change that cannot get its lock gives up instead of freezing the app.
- Three steps in separate releases: **expand** (add the new column or table), **backfill** (copy data in small batches), **contract** (remove the old shape once nothing reads it). The running app must work with the database both before and after each step.
- **Dry run on a production-size branch** (a full-size copy), performed by the pipeline only, before the change is applied for real.

### What `CLAUDE.md` contains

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
5. **The stop list** (changes that need the owner's explicit approval): adding a vendor or a paid plan; adopting a major version younger than six months; any change to isolation, permissions, database roles or the sign-in boundary; a contract-step (destructive) migration; lowering a test threshold or moving a check to a slower tier; changing a published API in a breaking way.
6. **Style:** small files, no cleverness, clear names, comments that explain why.

### Test strategy: three tiers

Running everything on every change would take hours and would soon be skipped. So checks are sorted by how often they must run.

| Tier | When | How long | Purpose |
| --- | --- | --- | --- |
| **Fast gate** (`pnpm verify`) | Every change, before it can be merged | About 10 minutes | Stops the common and the catastrophic: wrong types, broken rules, failing unit tests, a table without isolation |
| **Nightly suites** (`pnpm verify:nightly`) | Every night on the main line, and on demand before a release | One to a few hours | The exhaustive and the slow: every route against every role and tenant, tests of the tests, real browsers |
| **Milestone load tests** | End of phases 1, 4 and 8, and before each scale step | Hours, with prepared data | Behaviour under size and load |

A failing nightly suite blocks the next release and is the first job of the next day. Moving a check from the fast gate to the nightly tier is on the stop list.

| Layer | What it proves | Tooling | Tier |
| --- | --- | --- | --- |
| Types, lint, import-boundary and database-access rules, migration linter | The structural rules in `CLAUDE.md` hold | TypeScript, ESLint, custom rules | Fast gate |
| Unit tests, including generated (property-based) cases | Formula language, configuration merge and compare, permission compilation, numbering, money arithmetic | Vitest, fast-check | Fast gate |
| Integration tests on a real PostgreSQL | The record engine's SQL, row-level security, migrations, the job queue, the four database roles | Vitest, a disposable database per run | Fast gate (core), nightly (full) |
| **Isolation catalogue test** | Every tenant table has forced row-level security and the standard rule; no privileges on table parts (decision 006) | Query against the schema | Fast gate; also hourly in production |
| **Tenant-isolation suite** | No route, job, maintenance tool, export, email, log line or cached response carries another tenant's data (decision 006) | Generated from the API contract; canary strings | Nightly (a sample of changed routes in the fast gate) |
| **Permission matrix** | Role × record × field outcomes on every route, including search, history, totals, export, PDF and AI (decision 012) | Table-driven tests | Fast gate: a sample covering each rule type; nightly: the full matrix |
| Mutation testing on isolation, permissions, formula and merge packages | The tests would actually catch a break | Stryker | Nightly |
| Contract tests | The public API did not change incompatibly | OpenAPI comparison in CI | Fast gate |
| Config-compatibility tests | Saved settings of every past block version still load | Stored samples | Fast gate |
| End-to-end tests | The golden paths work in a real browser, in English and Arabic (right-to-left), on desktop and phone sizes | Playwright | Nightly (a smoke path in the fast gate) |
| Accessibility checks | WCAG 2.2 AA rules that can be automated | axe in Playwright | Nightly |
| Performance budgets | Bundle size, first-load time, response-time budgets | Lighthouse CI, timed API tests | Bundle size in the fast gate; the rest nightly |
| Load tests | End of phase 1: the worst case on a shared database (row-level security through the connection pooler, change-feed load, data written per save). End of phase 4: a synthetic 1,000-tenant data set. End of phase 8: 5,000 tenants | k6 | Milestone |
| Restore drill | A backup can actually be restored and passes checks (decision 025) | Automated monthly job | Scheduled |

### Human review

- **End of phase 1: a paid review by an experienced human security engineer** of tenancy and isolation, sign-in and sessions, and permission enforcement: the three foundations everything else stands on. Phase 2 does not start until the findings are dealt with or consciously accepted in writing.
- **Before launch (phase 4): a second paid human review, together with the external penetration test.**
- **From the first paying tenants: a standing part-time reviewer** is recommended, and is required before a SOC 2 Type II audit period (decision 025).
- **What the independent AI review is and is not.** A fresh AI session that has not seen the building conversation reviews every change against the invariants and the acceptance scenarios. It is cheap, tireless and catches a great deal. It does **not** replace a human expert: it shares training and habits of thought with the AI that wrote the code, so a mistake that seems reasonable to one often seems reasonable to the other. The human reviews exist for that reason.

### Chunks that can be proven done

Each roadmap phase is split into chunks of roughly one to three days. A chunk has: a one-paragraph goal in plain language; acceptance scenarios written as "given / when / then"; the commands that prove it; and what the owner will see. A chunk is not started until its acceptance scenarios exist, and not finished until its end-to-end test for those scenarios passes.

### How the owner checks a finished chunk without reading code

1. **A preview deployment**: every change gets its own temporary copy of the app with seeded demo tenants and a link.
2. **A click-through checklist** in plain language ("log in as Sara the sales rep; you should see three deals and no cost column").
3. **A recording**: the end-to-end test of the acceptance scenario saved as a short video and screenshots.
4. **A proof report** generated by CI, one page: what was built, which tier of tests ran and passed, isolation suite result, permission matrix coverage, client bundle free of admin code (yes/no), performance budgets (pass/fail), new vendors or costs (none / list), result of last night's heavy suites, anything skipped and why.
5. **An independent AI review**, as described above. Disagreements between builder and reviewer go to the owner.
6. **Seeded demo tenants** on a permanent staging environment for free exploration.

## Consequences

- Building the test harness, generators and proof report comes before features (roadmap phase 0). It feels slow for two weeks and pays back for years.
- A developer hired later inherits conventional tools, enforced boundaries and a decision log.
- Two paid human reviews are a real cost before any revenue. They are scheduled where they are cheapest to act on.
- The fast gate does not run everything. A defect can pass it and be caught only that night; releases therefore wait for a green nightly run.
- Staying six months behind the newest major versions means occasionally waiting for a useful feature. It also means other people find the worst bugs first.
- The approach cannot prove the absence of every defect. It concentrates proof where a defect is most costly: isolation, permissions, money, configuration upgrades.

## When to revisit

- The fast gate takes more than about ten minutes: run only the tests of the packages a change touches, or move a suite to the nightly tier (with the owner's approval).
- The nightly suites no longer finish overnight: split them across parallel runners before dropping anything.
- The phase-1 human review finds serious defects that every automated check missed: add human review at the end of each phase.
- A second builder or developer joins: human review of every change touching isolation, permissions or money becomes practical and should start.
