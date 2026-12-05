# 026. Working method: how one non-developer builds and verifies this with Claude Code

- **Status:** accepted, 5 December 2026
- **Reversibility:** easy to adjust, but the habits must exist from the first day.
- **Covers:** repository conventions and `CLAUDE.md`; test strategy; dividing work into provable chunks; how the owner checks work without reading code.

## In plain language

Nobody will read the code to check it. So the project is organised so that **correctness is shown by machines and by things the owner can see**: tests that run on every change, a preview copy of the app to click through, a short proof report in plain language, and a second, independent AI review. Work is cut into small chunks, each of which ends with a command that either passes or fails.

## Decision

### Repository conventions

- One monorepo, TypeScript in strict mode everywhere, one package manager, one command to verify everything: **`pnpm verify`** (type check, lint and import rules, unit tests, integration tests against a real PostgreSQL, isolation suite, permission matrix, end-to-end tests, bundle checks, contract check).
- **Ports and adapters for every vendor.** Code outside `packages/integrations` never imports a vendor's library. Each vendor (email, payments, storage, PDF, AI, sign-in) sits behind a small interface with a fake implementation for tests. This is what makes the exit paths in `STACK.md` real.
- **Generators over hand-writing:** `pnpm new:block`, `new:record-type`, `new:workflow-step`, `new:migration` create the files, tests and documentation stubs in the approved shape.
- **Decision records** in `docs/decisions/` are updated in the same change as any deviation from them.

### What `CLAUDE.md` contains

1. **The invariants, as short imperative rules.** The database is reached only through `withTenant`. Business data is read and written only through the record engine. No vendor library outside `integrations`. The client app never imports admin packages. Every tenant table has `tenant_id` first in its key and row-level security. Money is decimal, never floating-point. Migrations are additive (add first, remove in a later release). Nothing is deleted without an audit entry.
2. **The commands** and what "done" means: `pnpm verify` passes, a proof report is produced, documentation is updated.
3. **The map:** what each app and package is for and what it may import.
4. **The recipes:** how to add a block type, a field type, a workflow step, an API endpoint, a migration.
5. **The stop list** (changes that need the owner's explicit approval): adding a vendor or a paid plan; any change to isolation, permissions or the sign-in boundary; a destructive migration; lowering a test threshold; changing a published API in a breaking way; touching production data.
6. **Style:** small files, no cleverness, clear names, comments that explain why.

### Test strategy

| Layer | What it proves | Tooling |
| --- | --- | --- |
| Unit tests, including generated (property-based) cases | Formula language, configuration merge and compare, permission compilation, numbering, money arithmetic | Vitest, fast-check |
| Integration tests on a real PostgreSQL | The record engine's SQL, row-level security, migrations, the job queue | Vitest, a disposable database per run |
| **Tenant-isolation suite** | No route returns another tenant's data (decision 006) | Generated from the API contract; canary strings |
| **Permission matrix** | Role × record × field outcomes on every route (decision 012) | Table-driven tests |
| Mutation testing on isolation, permissions, formula and merge packages | The tests would actually catch a break | Stryker |
| Contract tests | The public API did not change incompatibly | OpenAPI comparison in CI |
| Config-compatibility tests | Saved settings of every past block version still load | Stored samples |
| End-to-end tests | The golden paths work in a real browser, in English and Arabic (right-to-left), on desktop and phone sizes | Playwright |
| Accessibility checks | WCAG 2.2 AA rules that can be automated | axe in Playwright |
| Performance budgets | Bundle size, first-load time, response-time budgets | Lighthouse CI, timed API tests |
| Load tests before each scale milestone | Behaviour with a synthetic 5,000-tenant data set | k6 |
| Restore drill (scheduled) | A backup can actually be restored and passes checks | Automated job on a database branch |

### Chunks that can be proven done

Each roadmap phase is split into chunks of roughly one to three days. A chunk has: a one-paragraph goal in plain language; acceptance scenarios written as "given / when / then"; the commands that prove it; and what the owner will see. A chunk is not started until its acceptance scenarios exist, and not finished until its end-to-end test for those scenarios passes.

### How the owner checks a finished chunk without reading code

1. **A preview deployment**: every change gets its own temporary copy of the app with seeded demo tenants and a link.
2. **A click-through checklist** in plain language ("log in as Sara the sales rep; you should see three deals and no cost column").
3. **A recording**: the end-to-end test of the acceptance scenario saved as a short video and screenshots.
4. **A proof report** generated by CI, one page: what was built, tests run and passed, isolation suite result, permission matrix coverage, client bundle free of admin code (yes/no), performance budgets (pass/fail), new vendors or costs (none / list), anything skipped and why.
5. **An independent review**: a fresh AI session that has not seen the building conversation reviews the change against the invariants and the acceptance scenarios and reports in plain language. Disagreements between builder and reviewer go to the owner.
6. **Seeded demo tenants** on a permanent staging environment for free exploration.

## Consequences

- Building the test harness, generators and proof report comes before features (roadmap phase 0). It feels slow for two weeks and pays back for years.
- A developer hired later inherits conventional tools, enforced boundaries and a decision log.
- The approach cannot prove the absence of every defect. It concentrates proof where a defect is most costly: isolation, permissions, money, configuration upgrades.

## When to revisit

- The verify command takes more than about fifteen minutes: split it so each change runs only the affected tests, with the full run nightly.
- Before selling to the first enterprise customer: commission a human security review and penetration test. Automated proof does not replace it.
