# Spec of track TNAV: navigation without page reloads

A repair track of priority 1, part 0 (11 December 2026, owner: "Fix it now", relayed by the owner's
conversation). It needs no other track. Step ids `TNAVS01`…; requirement ids `QNAV.<n>`. A behaviour
fix, allowed under the no-new-UI rule: no new screens, no restyling.

## What the owner wants

In both apps (client and admin) clicking another page must not reload the page: the navigation and
the shell stay, only the content area changes, and the previous content stays visible until the next
page is ready (no blank flash).

## Cause found (owner's conversation)

- `packages/ui/src/layout/app-shell.tsx` (around lines 85 and 118) renders nav items as plain
  `<a href>`, so a click is a full document load instead of the TanStack router's navigation.
- `apps/client/src/router.tsx` and the admin router: `Suspense` with `fallback={null}` at the route
  root blanks the whole page while a lazy route loads.

## Requirements

- **QNAV.1 Nav clicks use the router.** Keep `@erp/ui` router-agnostic if needed: an injected Link
  component, or a click interceptor that calls `router.navigate` for same-origin clicks with the
  primary button and no modifier keys. Middle-click, ctrl/cmd/shift/alt-click, `target=_blank`,
  download links and external links keep normal browser behaviour. `href` stays on the element
  (accessibility, open in new tab).
- **QNAV.2 The shell stays mounted.** Move `Suspense` inside the shell's content area; keep the
  previous content while the next route loads (router pending component with a delay, `pendingMs`,
  or `startTransition`), so there is no blank page between pages.
- **QNAV.3 Other in-app links** (records, blocks, tabs, breadcrumbs) that cause full loads get the
  same fix. List each one found in the step report.
- **QNAV.4 Nothing else changes.** Sign-in redirects, host rules and permissions are untouched (if a
  change there turns out necessary, stop and report it: it would need an independent review).
- **QNAV.5 Tests.** Unit/component tests: a nav click calls router navigation and causes no document
  load; the shell component stays mounted across a navigation (same instance); modified clicks and
  external links are not intercepted; previous content stays visible while the next lazy route is
  pending. NO new browser tests (the browser suite is at 96 % of its cap, CHAIN.md); the existing
  `pnpm test:e2e` stays green.

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| Nav click without document load | proven by test | the new tests |
| K6 (navigation p95, shell size) | not worse than main | the K6 suite |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TNAVS01` (opus, high): app shell nav links through the router (injected Link or interceptor), tests (QNAV.1, QNAV.5).
2. `TNAVS02` (opus, high): Suspense inside the content area, keep previous content while pending, both apps; other in-app links (QNAV.2, QNAV.3, QNAV.5).
3. `TNAVS03` (sonnet, medium): acceptance (K6, verify, e2e) and documents.

## Note from the plan review (11 December 2026)

Out of scope for this track, recorded as a known gap by TNAVS03: pages that render nothing or a
loading text until their own data arrives (admin `staff/roles.tsx`, `staff/users.tsx`,
`tenants/detail.tsx`, `tenants/plan.tsx`, `tenants/billing.tsx`, `routes/templates/detail.tsx`;
client settings pages with a loading text). Moving their data into route loaders would sit
beside `beforeLoad` (QNAV.4). This track keeps the shell and the previous page while a page's
code loads; a page's data loading is unchanged.
