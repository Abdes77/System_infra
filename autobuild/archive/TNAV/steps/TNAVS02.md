# TNAVS02 · The shell stays while a page loads: Suspense in the content area, lazy pages loaded by the router, other in-app links

## Outcome

Going from one page to another in either app never blanks the page: the shell stays mounted and
the previous content stays visible until the next page is ready. Any suspension that still
happens blanks at most the content area, never the shell. Every other in-app link that loads the
document, or takes a ctrl/middle-click from the browser, follows the click rule of TNAVS01. Spec:
`autobuild/SPEC.md`, QNAV.2, QNAV.3, QNAV.5 (and its "Note from the plan review").

What the planner found in the code (verify, do not trust blindly):

- `apps/client/src/router.tsx`: `/settings/members`, `/settings/groups`, `/settings/domain`,
  `/settings/connections` are `React.lazy` pages in `<Suspense fallback={null}>` inside the route
  component: the content area is empty while the chunk loads.
- `/settings/email` is worse: `lazyRouteComponent` wrapped in an arrow component, so the router
  never sees its `preload`; the page throws its promise at render, nothing catches it below the
  root, and TanStack's root `Outlet` boundary (`apps/client/node_modules/@tanstack/react-router/src/Match.tsx`
  lines 319-325, fallback `renderPending(router)`, nothing because no `defaultPendingComponent` is
  set) blanks everything below `Root`, shell included.
- The router's state reaches React through a store, so `startTransition` alone does not keep the
  old screen. The route: the router loads each chunk in a route `loader` before it shows the match;
  while it loads, the router keeps rendering the current page.
- `lazyRouteComponent` (`…/react-router/src/lazyRouteComponent.tsx`): `preload` becomes
  `undefined` once loaded (call `preload?.()`), it swallows a failed import (records it), and at
  render a missing module reloads the whole document once. So either a loader that awaits
  `X.preload?.()` on a component exposed as `Object.assign(arrowComponent, { preload })`, or a loader
  that awaits the page's own `import()` into a small holder the route component renders
  synchronously. Not: the route's `component` being the lazy component itself (it would drop the
  `isAppHost() ? <NotFound /> : …` choice). Whatever you pick, a page chunk that cannot be loaded
  still raises the app event `refresh-required` (`apps/client/src/pwa/chunk-errors.ts`,
  `isChunkLoadError`; `vite:preloadError` in `api.ts` covers production builds) and adds no silent
  document reload. Each page stays its own chunk (K6).
- Do not add or remove any `isAppHost()` call in `router.tsx` (a check compares the count with
  HEAD, 18): a loader preloads whatever the host; the route component still renders `NotFound`
  on the app host. Leave the header comment of `router.tsx` as it is.
- No `pendingComponent`, `defaultPendingComponent`, `pendingMs` or `defaultPendingMs` on either
  router: they would replace the content with something new (checked).
- `AppShell`'s `<main>` (`packages/ui/src/layout/app-shell.tsx`) gets `<Suspense fallback={null}>`
  around its children: the safety net for both apps (the admin app has no lazy route).
- `views/builder.tsx`, `views/settings/org-pages.tsx` show a loading text behind feature and grant
  checks; `members.tsx` (`MemberOrg`) and admin `tenants/configuration.tsx` lazy parts are inside
  a page. Admin pages that render nothing until their data arrives (`staff/roles.tsx:59`,
  `staff/users.tsx:66`, `tenants/detail.tsx:38`, `tenants/plan.tsx:89`, `tenants/billing.tsx:66`,
  `routes/templates/detail.tsx:45`) and client pages that show a loading text: out of scope (data
  loaders there would sit beside `beforeLoad`, a QNAV.4 risk); name them in the report as a known gap.

## QNAV.3: other in-app links

Survey: `grep -rnE --include=*.tsx --include=*.ts "<a[ >]|<a$|href=|window\.location|location\.(assign|replace)|pushState|replaceState" packages/*/src apps/*/src templates | grep -v '\.test\.' | grep -v 'apps/[a-z]*/server' | grep -v '^packages/server'`.
The planner's list, to confirm and report one line each (file, what, behaviour after the step;
the report must name `search.tsx`, `RuntimeShell`, `isSafeHref` and `window.location.assign`):
the shell sidebar (TNAVS01); `RuntimeShell`'s `/p/` links in the content area (records, blocks;
in-app, shared rule since TNAVS01, an absolute same-origin `/p/` link now in-app too);
`apps/client/src/views/search.tsx` result links (in-app, but `preventDefault` on every click: make
them use `inAppHref`; a plain click still opens the record in the app); the text block's Markdown
links (`isSafeHref` allows only absolute `http(s)`/`mailto`: another origin stays external, a
same-origin `/p/` one is in-app through `RuntimeShell`); `FieldValue` mailto/tel/url links and the
admin tenant overview host links (`target="_blank"` or another origin: unchanged);
`window.location.assign` in `billing.tsx`, `signup/signup.tsx`, `signup/done.tsx`, `picker.tsx`
(checkout, sign-in hand-off to another host: QNAV.4, unchanged); the PWA reloads (deliberate);
the tabs block's `replaceState` (no document load); TanStack `Link` and `router.navigate`
elsewhere (already in-app). Fix any other in-app link that loads the document, and name it.

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TNAVS01.md` (`inAppHref`, `onNavigate`)
- `apps/client/src/router.tsx`, `apps/client/src/views/search.tsx`, `apps/client/src/pwa/chunk-errors.ts`
- `packages/ui/src/layout/app-shell.tsx`, `packages/ui/test/app-shell.test.tsx`
- `apps/client/test/device.test.ts` lines 1-60 and 170-235 (the real client router in a test)
- `apps/client/node_modules/@tanstack/react-router/src/lazyRouteComponent.tsx`

## Owns

- `apps/client/src/router.tsx` (the lazy pages only), `apps/client/src/views/search.tsx` (the
  result link's click only), `packages/ui/src/layout/app-shell.tsx`, `packages/ui/test/app-shell.test.tsx`
- `apps/client/test/navigation.test.tsx`, `apps/client/test/search-links.test.tsx` (new)
- Another file the survey shows must change, in `packages/` or `apps/*/src`, if not listed below;
  one line at the end of `docs/DECISIONS.md` per choice (`- TNAVS02: …`)

## Do not change

- QNAV.4, as in TNAVS01 (same check over `apps/*/src` and `packages/{runtime,ui,blocks}/src`; here
  `isAppHost` is counted instead): `beforeLoad`, `redirect`, `hasSession`, locked-workspace and
  app-host rules, grant and feature checks, `api.ts`, `host.ts`, `builder.tsx`, `builder-access.ts`,
  `org-pages.tsx`, login, signup, picker, billing. If the fix needs such a change: stop,
  `STATUS: BLOCKED`, what and why (it would need an independent review).
- No new screen, no restyling, no new catalog text. No browser test, nothing under `e2e/`; no
  dependency; frozen contract files; `tools/**`; `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`,
  `docs/KPI_LOG.md`; TNAVS01's test files (protected; keep them passing).

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

Generic pieces, existing code installed: TanStack Router's route `loader` and
`lazyRouteComponent`, React's `Suspense`, `inAppHref` of TNAVS01. Add no package, write no loader
framework. Copy nothing under a licence rule 14 does not allow, nothing from n8n or the projects
of `docs/SPEC.md` section 4. Say in the report what you used.

## Tests (QNAV.5; vitest with happy-dom; the document-listener technique of TNAVS01's brief)

- `apps/client/test/navigation.test.tsx`, on the real `router` of `apps/client/src/router.tsx`
  (set up as `device.test.ts` does), each page chunk held back by the test (a `vi.mock` of the page
  module whose factory awaits a promise the test resolves). Every case covers all five pages
  (`/settings/members`, `/settings/groups`, `/settings/domain`, `/settings/email`,
  `/settings/connections`, each path written out in the file) and asserts visibility: no ancestor
  with `hidden` or a `display: none` style, not only DOM presence. Exact titles:
  `keeps the previous page visible while the next lazy page loads`;
  `keeps the same shell instance across a navigation to a lazy page` (the
  `[data-slot="app-shell"]` node is the same object before, during and after);
  `keeps the shell and the page when going to a lazy page, away and back`;
  `raises refresh-required when a page chunk cannot be loaded`;
  `shows NotFound for a settings page on the app host`.
- `apps/client/test/search-links.test.tsx`: `opens a search result in the app on a plain click and leaves a ctrl-click to the browser`.
- `packages/ui/test/app-shell.test.tsx`: add `keeps the shell drawn while its content suspends`.

## Done when

- `pnpm verify` exits 0; the new test files pass with the titles above, none skipped.
- `router.tsx` holds no `fallback={null}` and the same number of `isAppHost()` calls as HEAD;
  neither router names a pending component or `pendingMs`.
- `pnpm bundle:report` gives `shellKb` at most 297.14 (296.14 at the plan commit).
- `pnpm test:perf` gives a navigation p95 (the slower of visited and hovered) at most 150 ms.
- `pnpm test:pwa` exits 0 (it passed at the plan commit, 9 tests).
- `pnpm test:e2e e2e/members.spec.ts e2e/connections.spec.ts e2e/email-settings.spec.ts e2e/org-units.spec.ts e2e/extras/domains.spec.ts e2e/crm.spec.ts e2e/skeleton.spec.ts e2e/signin.spec.ts e2e/nonpayment.spec.ts e2e/seats.spec.ts e2e/builder-roles.spec.ts e2e/a11y/client.spec.ts e2e/a11y/search.spec.ts e2e/a11y/email-settings.spec.ts e2e/a11y/connections.spec.ts e2e/a11y/org-units.spec.ts e2e/a11y/admin.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- The QNAV.4 check finds no changed line about sign-in, hosts or permissions.
- Your report has the QNAV.3 list (one line per link) and the known gap of out-of-scope pages.

## Out of scope

- The click rule and the sidebar (TNAVS01, done); the full browser suite, K6 in `kpi.json` and
  the documents (TNAVS03); data loading of pages (the known gap above); `beforeLoad` round trips.
