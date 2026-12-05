# 001. Language, monorepo layout and package boundaries

- **Status:** accepted, 5 December 2026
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

### Toolchain (versions checked 5 December 2026)

| Tool | Choice | Note |
| --- | --- | --- |
| Runtime | Node.js 26 (active long-term-support line since 28 October 2026) | https://raw.githubusercontent.com/nodejs/Release/main/schedule.json |
| Language | TypeScript 7, strict mode | 7.0 is the new, much faster compiler. It has no programmatic interface until 7.1 (release candidate dated 4 December 2026), so lint tooling that needs it stays on 6.0 until 7.1 is final. https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ |
| Package manager | pnpm 12, exact version pinned | 12.0 (August 2026) was a rewrite; pinning protects against surprises. https://pnpm.io/blog/releases/12.0 |
| Task runner / build cache | Turborepo 2 | Runs only what a change affects |
| Validation and schemas | Zod 4 | One schema definition gives the type, the run-time check and the API documentation |
| Unit and integration tests | Vitest 5 | |
| Browser tests | Playwright 1.65 | |

### Layout

```
apps/
  client        the tenant-facing web app (static files)
  admin         the staff web app (static files)
  api           the tenant data API, one deployment per cell
  admin-api     the control-plane API
  auth          the central sign-in service at auth.mydomain.com (decision 014)
  worker        background jobs, one deployment per cell
  edge          the router at the network edge (hostname → tenant → cell)
  sandbox       the dispatcher and outbound gate for staff scripts
packages/
  contract        API contract: request/response schemas, error codes
  config-schema   schemas for every kind of configuration object
  config-engine   merge layers, compare versions, validate, compile        (pure)
  formula         parse, type-check, evaluate                               (pure)
  permissions     grant model, compile to conditions and field masks        (pure)
  db              tables, migrations, withTenant, row-level-security rules  (server)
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
| `apps/admin-api` | as `api`, plus control-plane parts of `db` | browser packages |
| `apps/auth` | `contract`, `integrations` (sign-in provider only), the identity tables of `db` | `record-engine`, `admin-features`, browser packages |
| Pure packages | other pure packages | anything doing input or output |
| Everything except `integrations` | — | a vendor's library |
| Everything except `db` | — | the database driver |

Two mechanisms enforce this: a dependency checker in `pnpm verify`, and a scan of the built client files for markers carried by admin and staff modules (decision 011).

### Shape of the back end

A **modular monolith**: four deployable services (`api`, `worker`, `admin-api`, `auth`) built from the same packages. No microservices. Modules talk to each other through function calls and the transactional outbox, not over the network.

## Consequences

- One mental model, one test command, shared logic on both sides of the wire.
- The server is limited to what Node.js does well, which covers everything in the brief. Heavy numeric or data-science work, if it ever appears, would be an outside service.
- Several tools had major new versions in 2026 (TypeScript 7, Vite 8, pnpm 12, Vitest 5). Versions are pinned and upgraded deliberately, one at a time, with the full verify run.

## When to revisit

- A package grows past what one focused session of work can hold in view: split it along its public interface.
- A second team joins and wants independent deployment of a module: the package boundaries are where a service split would happen.
