# 001. Language, monorepo layout and package boundaries

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** hard for the language; medium for the layout (packages can be split or merged, but boundaries are much cheaper to keep than to retrofit).
- **Covers:** language, frameworks, monorepo layout, package boundaries, what each app may import.

## In plain language

Everything is written in **one programming language, TypeScript**, in **one repository** split into apps (things that are deployed) and packages (shared parts). TypeScript is JavaScript with *types*: the computer checks, before anything runs, that each piece of code is used the way it was declared. With no human reviewer, that automatic check is one of the main safety nets. Rules that say which part may use which other part are checked on every change, so the separation between client app, admin app and core cannot erode quietly.

## Options considered

| Option | Why not |
| --- | --- |
| TypeScript front end with a different back-end language (Go, C#, Java, Python) | Two languages, two toolchains, and no shared code for the things that must be identical on both sides: formula evaluation, validation, configuration schemas, permission checks for instant feedback. |
| Several repositories | The owner already decided on a monorepo. It also lets one change update contract, server and client together, which is how a coding agent works best. |
| **One TypeScript monorepo** | **Chosen.** The largest ecosystem, the language coding agents handle most reliably, and the easiest for which to hire later. |

## Decision

### The six-month stability rule

**No major version younger than six months is used in anything that runs in production or that the build depends on.** A "major version" is a release in which the makers allow themselves to break things. The first months after one are when its regressions (things that used to work and no longer do) are found. A team of developers can investigate a compiler or package-manager regression; a solo non-developer cannot, and the coding agent would be guessing at a fault that is not in the platform's own code. So the platform waits and lets others find those faults first. The rule is checked automatically: the dependency check in `pnpm verify` fails if a pinned major version is younger than six months, unless the owner has approved a written exception.

### Toolchain (versions checked 5 December 2026)

| Tool | Choice | Note |
| --- | --- | --- |
| Runtime | Node.js 26 (active long-term-support line since 28 October 2026; first released in spring 2026, so inside the rule) | https://raw.githubusercontent.com/nodejs/Release/main/schedule.json |
| Language | TypeScript 6.x, strict mode, **moving to 7.x once it has been stable for six months** | TypeScript 7.0 is a rewrite of the compiler: much faster, but new, and without a programmatic interface until 7.1 (release candidate dated 4 December 2026), which lint tooling needs. Under the six-month rule the platform starts on the 6.x line and upgrades as a single, deliberate change with the full verify run. The code itself does not change between the two. https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ |
| Package manager | pnpm 11, exact version pinned | pnpm 12.0 (August 2026) was a rewrite and is younger than six months. Adopted later under the same rule. https://pnpm.io/blog/releases/12.0 |
| Task runner / build cache | Turborepo 2 | Runs only what a change affects |
| Validation and schemas | Zod 4 | One schema definition gives the type, the run-time check and the API documentation |
| Unit and integration tests | Vitest (the newest major line that is at least six months old on the day phase 0 starts) | Vitest 5 is current; its age is re-checked in phase 0 |
| Browser tests | Playwright 1.65 | |

Every other tool named in these records (Vite, React, Hono, the database query builder in decision 005) is held to the same rule; phase 0 re-checks each release date before versions are pinned.

### Layout

```
apps/
  client        the tenant-facing web app (static files)
  admin         the staff web app (static files)
  api           the tenant data API, one deployment per region
  admin-api     the control-plane API (platform database only; no access to tenant business data)
  auth          the central sign-in service at auth.mydomain.com (decision 014)
  worker        background jobs, one deployment per region: a dispatcher that decides
                which work to start, and handlers that each work for one tenant (decision 006)
  edge          the router at the network edge (hostname or API key → tenant → region)
  sandbox       the dispatcher and outbound gate for staff scripts
packages/
  contract        API contract: request/response schemas, error codes
  config-schema   schemas for every kind of configuration object
  config-engine   merge layers, compare versions, validate, compile        (pure)
  formula         parse, type-check, evaluate                               (pure)
  permissions     grant model, compile to conditions and field masks        (pure)
  db              tables, plain-SQL migrations, withTenant, row-level-security rules,
                  database types generated from the schema                  (server)
  record-engine   queries and writes for all business data                  (server)
  workflows       workflow definitions and the interpreter                  (server)
  erp-core        legal entities, currencies, numbering, periods, tax interface (server)
  integrations    adapters for every outside vendor, with fakes for tests   (server)
  data-client     the browser's data layer: cache, refresh, commands        (browser)
  runtime         turns configuration into screens: pages, navigation, block host (browser)
  ui              design system: components, tokens, themes, right-to-left  (browser)
  i18n            texts and locale handling
  blocks-core     block types available to everyone
  blocks-crm      block types of the CRM module (and later modules likewise)
  blocks-staff    staff-only block types                                    (admin only)
  builder         the shared builder                                        (browser)
  admin-features  control-plane screens and logic                           (admin only)
  testing         isolation suite, permission matrix, fixtures, fakes
tooling/          lint rules, TypeScript settings, generators
docs/
```

"Pure" means the package does no input or output: it is given data and returns data. Pure packages are the easiest to prove correct and can run on both server and browser.

### Import rules (enforced automatically)

| App or package | May import | May never import |
| --- | --- | --- |
| `apps/client` | browser packages, pure packages, `contract`, `blocks-core`, module blocks, `builder` | `admin-features`, `blocks-staff`, `db`, `record-engine`, `integrations`, any server package |
| `apps/admin` | everything `client` may, plus `admin-features`, `blocks-staff` | server packages |
| `apps/api`, `apps/worker` | server packages, pure packages, `contract` | browser packages, `admin-features` |
| `apps/admin-api` | pure packages, `contract`, `integrations`, the control-plane (platform database) parts of `db` | `record-engine`, `withTenant` and the cell-database parts of `db`, browser packages. Staff reach tenant data through the tenant API with an access-grant token, never from here (decision 006). |
| `apps/auth` | `contract`, `integrations` (sign-in provider only), the identity tables of `db` | `record-engine`, `admin-features`, browser packages |
| Pure packages | other pure packages | anything doing input or output |
| Everything except `integrations` | — | a vendor's library |
| Everything except `db` | — | the database driver |
| Code running inside `withTenant` | — | anything that calls the network (email, HTTP, AI, file storage), so a database transaction is never held open while waiting for an outside service (decision 006) |

Two mechanisms enforce this: a dependency checker in `pnpm verify`, and a scan of the built client files for markers carried by admin and staff modules (decision 011).

### Shape of the back end

A **modular monolith**: four deployable services (`api`, `worker`, `admin-api`, `auth`) built from the same packages, plus one ready-made PDF renderer container per region that the platform runs but does not write (decision 021). No microservices. Modules talk to each other through function calls and the transactional outbox, not over the network. The two places where one service does call another (the control plane telling a region about a suspension or a removed user, and a region reporting usage to the control plane) are authenticated internal calls described in decision 004.

## Consequences

- One mental model, one test command, shared logic on both sides of the wire.
- The server is limited to what Node.js does well, which covers everything in the brief. Heavy numeric or data-science work, if it ever appears, would be an outside service.
- Several tools had major new versions in 2026 (TypeScript 7, Vite 8, pnpm 12, Vitest 5). The six-month rule means the platform starts one step behind the newest on some of them. The cost is slower builds for a while (the TypeScript 6 compiler is several times slower than 7); the gain is that nothing in the toolchain is being debugged by its first users.
- Versions are pinned and upgraded deliberately, one at a time, with the full verify run.

## When to revisit

- TypeScript 7.x and pnpm 12 pass six months of general availability (TypeScript 7.1 must also be final, because the lint tooling needs its programmatic interface): upgrade, one at a time.
- A package grows past what one focused session of work can hold in view: split it along its public interface.
- A second team joins and wants independent deployment of a module: the package boundaries are where a service split would happen.
