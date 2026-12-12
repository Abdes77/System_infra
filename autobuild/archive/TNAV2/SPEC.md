# Spec of track TNAV2: no empty page while a page's data loads

A repair track of priority 1, part 0 (11 December 2026, approved by the owner's conversation: the
owner's smooth-navigation ask is not complete while pages flash empty). It follows TNAV (merged
8952e69). It needs no other track. Step ids `TNAV2S01`…; requirement ids `QNAV2.<n>`. A behaviour
fix allowed under the no-new-UI rule (no new screens, no restyling).

## The gap (autobuild/archive/TNAV/reports/TNAVS02.md, "Known gap")

After TNAV, these pages keep the previous screen only while their code loads; then they render
nothing, or a loading text, until their own data arrives:
- Admin: `staff/roles.tsx:59`, `staff/users.tsx:66`, `tenants/detail.tsx:38`, `tenants/plan.tsx:89`,
  `tenants/billing.tsx:66`, `routes/templates/detail.tsx:45`.
- Client: `views/builder.tsx` and `views/settings/org-pages.tsx` (behind feature and grant checks),
  and the client pages that show a loading text while their data loads (list them in the report).

## Requirements

- **QNAV2.1 Data before the page switches.** Each listed page gets a route loader (TanStack router
  `loader`, using the app's query client: `ensureQueryData` / prefetch) placed after the existing
  sign-in and permission checks (`beforeLoad`), so the previous page stays visible until the next
  page's data is ready; the page then renders with data, never empty. A pending component appears
  only after the router's pending delay (no flash on fast loads).
- **QNAV2.2 Sign-in and permission checks unchanged.** Loaders run only after `beforeLoad` passed;
  no data is fetched for a user who is redirected or refused; no change to sign-in redirects, host
  rules, permissions, feature-key checks or frozen contracts. If a page cannot be fixed without such
  a change, leave it, record it and report it.
- **QNAV2.3 Errors.** A loader error shows the page's existing error state, not a blank page; a
  refused request (403/404) behaves as today.
- **QNAV2.4 Tests.** Same style as TNAV (unit/component): the previous page stays until the loader
  resolves; the new page renders with data on first paint; a redirected user triggers no data
  fetch; error state on loader failure. NO new browser tests; existing `pnpm test:e2e` green.

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| Listed pages never render empty after navigation | proven by test | the new tests |
| K6 | not worse than main | the K6 suite |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TNAV2S01` (opus, high): admin pages (six) with loaders after `beforeLoad`; tests.
2. `TNAV2S02` (opus, high): client pages (builder, org-pages, the loading-text pages); tests.
3. `TNAV2S03` (sonnet, medium): acceptance and documents.
