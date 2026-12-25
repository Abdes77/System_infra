# Spec of track TBLK11: the staff app made of blocks

Part 60, order 935. Design: `docs/design/part-60.md` (2 D4, D10, D13; 4.1, 4.2 staff makers, 4.7; 5; 9 KB7; 11, row TUI22). Steps `TBLK11S01` to `TBLK11S16`. No migration, no online step. Branch `claude/final-build-tblk11`. Needs: `TBLK4`, `TBLK5`, `TBLK6`. Part 19's console layout is not built here.

Words: a *staff view* and a *staff operation* are registered in `packages/api-contract-admin/src/modules/` and served from `packages/server-admin`. A *standard page* of the staff app is `apps/admin/src/pages/<name>.json`. Its *twin* is the hand-coded view.

## Where the track starts

- Staff-only code lives in four packages: `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. `apps/admin/src/blocks.ts` has a registry with the standard blocks; no page uses it yet. `apps/admin` has no resolved configuration of a tenant to draw from.
- `TBLK2` brought the staff makers, the staff catalogue, `tenants.all` and `plans.all`; `TBLK1` the walker of the staff client.
- The twins on 25 December 2026, in `apps/admin/src/{routes,views}`: tenants (`list`, `detail` and its tabs `overview`, `configuration`, `members`, `plan`, `billing`, `usage`, `audit`, `create`), templates (`library`, `detail`, `create`, `edit`), upgrades (`page`, `review`, `change-list`, `rollback`), connectors, design, email, plans, operations (`page`, `overview`, `failures`), credits (`page`, `month`, `schedule`), staff (`users`, `roles`). TUI08, TUI19, TUI20, TBUY6 and others add pages with `apps/admin/src/views/page-parts.tsx`.
- If `TUI22` is in `main`, screens stand in `CONSOLE_SCREENS` under a name, and only what stands behind the name changes.
- Suites: `e2e/admin/*.spec.ts`, `e2e/extras/admin-audit-usage.spec.ts`, `e2e/a11y/admin.spec.ts`, `apps/admin/test`.

## Requirements

- **Q60.200 The same, proven first**, and **Q60.201 Conversion.** Before a page changes its suite covers all its twin does; the suite passes before and after with the same assertions; address, staff permission and menu place stay; the twin and its allow lines go in the same step.
- **Q60.202 The staff app draws standard pages.** `StandardPage` in `apps/admin` with the staff registry, staff catalogue and staff client; no tenant configuration, no builder, no replacement by key. The blocks get data only through their hooks.
- **Q60.203 Staff only.** No staff name, text or page is in the client's or the portal's bundle; no tenant page can name a staff view (attack case).
- **Q60.204 Every staff write keeps its reason, its second question and its audit row.** `confirm`, `typed` and an arg `reason` stand where the twin has them.
- **Q60.205 Converted.** Staff users; plans (list and one plan); credits (list and month); customers (list, detail with its tabs, create); templates (library, detail, create); upgrades (list, rollback); operations; connectors; e-mail; design; and of the pages other tracks brought: those in `main` when S01 runs, at most eight.
- **Q60.206 Staying, with the reason in the allow file.** Sign-in; the template's builder (`/templates/$templateId/edit`); the review of an upgrade with its differences; the editor of staff roles.
- **Q60.207 One set of page parts.** `apps/admin/src/views/page-parts.tsx` is folded into `@erp/ui/page-parts`.
- **Q60.208 Attack cases.** For each staff view: each staff role of the matrix, a staff member without the permission, a customer named in `params` that this person may not open, a support session.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB1 | in the staff app only what Q60.206 names and what S01 leaves to `TBLK12` | `node tools/checks/blocks-first.mjs --count` |
| KB7 same as before | the staff suites pass before and after | `pnpm test:e2e e2e/admin`, `pnpm test:e2e e2e/extras/admin-audit-usage.spec.ts` |
| Staff markers | 0 in the client and portal bundles | `node tools/checks/markers.mjs`, `pnpm bundle:report` |
| The list of customers | p95 at most 300 ms with 5,000 customers | `node tools/perf/module-views.mjs --only tenants.all --gate` |
| KB3 | 0 leaks, 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Customers: nothing. Staff: the same pages at the same addresses with one way to search, sort, tick and act, also on a phone.

## Frozen clauses changed

None.

## Out of scope

Layout per staff role, start page, console editor (`TUI22`); pages not yet in `main`; advertising (`TADU2`, `TADU4`, `TADU5` build theirs on what this track brings).

## Decisions taken by default

- A page of one customer is one standard page with `tabs` and the param `tenantId`; each tab reads when it is opened.
- Where a page shows differences between two versions, the block `compare` is built when a second user is there; until then the twin stays with its line.
- A missing function of a block becomes a general setting (rung 2) in the same step.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK11S01 | What the staff pages do today | test | the list per twin, missing browser cases, which pages of other tracks are taken. The staff suites | opus, high | opus, high | Q60.200, Q60.205 |
| TBLK11S02 | The staff app draws standard pages | build | host, `apps/admin/src/pages/index.ts`, the test over all files, attack case. `pnpm test apps/admin`, `pnpm check` | opus, high | opus, high (staff only) | Q60.202, Q60.203 |
| TBLK11S03 | Staff users, and page parts | build | views, operations, page; parts folded. `pnpm test:e2e e2e/admin/staff-roles.spec.ts` | opus, high | opus, high (rights) | Q60.205, Q60.207 |
| TBLK11S04 | Plans | build | views, operations, two pages. `pnpm test:e2e e2e/admin/plans.spec.ts e2e/admin/overrides.spec.ts` | opus, high | opus, high (money) | Q60.205 |
| TBLK11S05 | Credits | build | the same. `pnpm test:e2e e2e/admin/credits.spec.ts` | opus, high | opus, high (money) | Q60.205 |
| TBLK11S06 | Customers: list, create | build | the same. `pnpm test:e2e e2e/admin/tenants-list.spec.ts` | opus, high | opus, high (rights) | Q60.205 |
| TBLK11S07 | One customer: overview, members, configuration | build | the page with its first tabs. `pnpm test:e2e e2e/admin/tenants.spec.ts` | opus, high | opus, high (rights) | Q60.204, Q60.205 |
| TBLK11S08 | One customer: plan, billing, usage, audit | build | the other tabs, twins gone. The same suite, `e2e/extras/admin-audit-usage.spec.ts` | opus, high | opus, high (money) | Q60.204, Q60.205 |
| TBLK11S09 | Templates and upgrades | build | library, detail, create, list, rollback. `pnpm test:e2e e2e/admin/templates.spec.ts e2e/admin/upgrades.spec.ts` | opus, high | opus, high | Q60.205, Q60.206 |
| TBLK11S10 | Operations and connectors | build | `pnpm test:e2e e2e/admin/operations.spec.ts e2e/admin/connectors.spec.ts` | sonnet, medium | opus, high | Q60.205 |
| TBLK11S11 | E-mail and design | build | `pnpm test:e2e e2e/admin/email.spec.ts`, `pnpm test apps/admin` | sonnet, medium | opus, high | Q60.205 |
| TBLK11S12 | Pages other tracks brought | build | at most eight, as S01 lists; the rest gets a line for `TBLK12`. Their suites | opus, high | opus, high | Q60.205 |
| TBLK11S13 | Break it | harden | an agent that did not see the work, with the list of S01: each role one right short, another customer in the address, two staff at once, 5,000 customers, phone, keyboard alone. The suites, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q60.208, all |
| TBLK11S14 | Integration | integrate | `pnpm verify`, `pnpm test:e2e e2e/admin`, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK11S15 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,staff-roles,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK11S16 | Documents | docs | `docs/HOWTO.md` "A staff page without code", `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01, S02; then S03 to S11, two at a time where they own different folders (S07 before S08); S12; S13 to S16.
