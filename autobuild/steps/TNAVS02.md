# TNAVS02 · The shell stays while a page loads: Suspense in the content area, lazy pages loaded by the router, other in-app links

## Outcome

Going from one page to another in either app never blanks the page: the shell (sidebar, header)
stays mounted, and the previous content stays visible until the next page is ready. Any
suspension that still happens blanks at most the content area, never the shell. Every other
in-app link that could cause a full document load, or that takes a ctrl/middle-click away from
the browser, follows the click rule of TNAVS01. Spec: `autobuild/SPEC.md`, QNAV.2, QNAV.3, QNAV.5.

What the planner found in the code (verify, do not trust blindly):

- `apps/client/src/router.tsx`: `/settings/members`, `/settings/groups`, `/settings/domain` and
  `/settings/connections` are `React.lazy` pages wrapped in `<Suspense fallback={null}>` inside the
  route component: the content area is empty while the chunk loads.
- `/settings/email` is worse: `lazyRouteComponent` wrapped in an arrow component, so the router
  never sees its `preload`; the page throws its promise at render, nothing catches it below the
  root, and TanStack's root `Outlet` boundary (`node_modules/@tanstack/react-router/src/Match.tsx`,
  the `routeId === rootRouteId` branch, fallback `renderPending(router)`, which is nothing because
  no `defaultPendingComponent` is set) blanks everything below `Root`, shell included.
- The router's state reaches React through a store, so `startTransition` alone does not keep the
  old screen. The dependable route: the router loads the chunk before it shows the match (a route
  `loader` that awaits the page's `preload()`, or the route's `component` being the
  `lazyRouteComponent` itself); while it loads, the router keeps rendering the current page. Keep
  each page in its own chunk (K6) and keep `isAppHost() ? <NotFound /> : …` as it is (on the app
  host nothing needs to be preloaded).
- `AppShell`'s `<main>` (`packages/ui/src/layout/app-shell.tsx`) has no boundary of its own. A
  `<Suspense fallback={null}>` around its children is the safety net for both apps (the admin app
  has no lazy route today).
- `apps/client/src/views/builder.tsx` and `views/settings/org-pages.tsx` show a loading text
  inside the page, behind feature and grant checks: they are not blank and stay unchanged.
  `members.tsx` (`MemberOrg`) and the admin `tenants/configuration.tsx` lazy parts are inside a
  page, not a navigation: unchanged.

## QNAV.3: other in-app links

Survey with:
`grep -rnE --include=*.tsx --include=*.ts "<a[ >]|<a$|href=|window\.location|location\.(assign|replace)|pushState|replaceState" packages/*/src apps/*/src templates | grep -v '\.test\.' | grep -v 'apps/[a-z]*/server' | grep -v '^packages/server'`.
The planner's list, to confirm and report one line each (file, what, behaviour after the step):
the shell sidebar (TNAVS01); `RuntimeShell`'s `/p/` links in the content area (records, blocks;
in-app already, shared rule since TNAVS01); `apps/client/src/views/search.tsx` result links
(in-app, but `preventDefault` on every click, so ctrl/middle-click cannot open a new tab: make
them use `inAppHref` from `@erp/ui`, a plain click still opens the record in the app); the text
block's Markdown links (`isSafeHref` allows only absolute `http(s)`/`mailto`: external, unchanged);
`FieldValue` mailto/tel/url links and the admin tenant overview host links (`target="_blank"` or
another origin: unchanged); `window.location.assign` in `billing.tsx`, `signup/signup.tsx`,
`signup/done.tsx`, `picker.tsx` (checkout and the sign-in hand-off to another host: QNAV.4,
unchanged); the PWA reloads (deliberate refresh: unchanged); the tabs block's `replaceState` (no
document load: unchanged); TanStack `Link` and `router.navigate` elsewhere (already in-app).
Fix any other in-app link that loads the document the same way, and name it in the report.

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TNAVS01.md` (what TNAVS01 built: `inAppHref`, `onNavigate`)
- `apps/client/src/router.tsx`, `apps/client/src/views/shell.tsx`, `apps/client/src/views/search.tsx`
- `packages/ui/src/layout/app-shell.tsx`, `packages/ui/test/app-shell.test.tsx`
- `apps/client/test/device.test.ts` lines 1-60 and 170-235: how a test renders the real client
  router with a fake `@orpc/client` and a mocked `isAppHost`
- `node_modules/@tanstack/react-router/src/lazyRouteComponent.tsx` and `Match.tsx` lines 80-160, 300-330

## Owns

- `apps/client/src/router.tsx` (the lazy pages only), `apps/client/src/views/search.tsx` (the
  result link's click only), `packages/ui/src/layout/app-shell.tsx`, `packages/ui/test/**`
- `apps/client/test/navigation.test.tsx`, `apps/client/test/search-links.test.tsx` (new)
- Any other file the QNAV.3 survey shows must change, inside `packages/` or `apps/*/src`, if not
  listed below; one line at the end of `docs/DECISIONS.md` per choice (`- TNAVS02: …`)

## Do not change

- QNAV.4, as in TNAVS01: `beforeLoad`, `redirect`, `hasSession`, the locked-workspace and app-host
  rules, grant and feature checks, `apps/*/src/api.ts`, `apps/client/src/host.ts`,
  `views/builder.tsx`, `views/builder-access.ts`, `views/settings/org-pages.tsx`, the login, signup,
  picker and billing views. A plan check fails the step when a changed line in the routers or
  shells names `beforeLoad`, `redirect(`, `hasSession`, `permissions.includes`, `grants`,
  `features.includes`, `locked` or `unauthenticated`. If the fix needs such a change: stop,
  `STATUS: BLOCKED`, say what and why (it would need an independent review).
- No new screen, no restyling, no new catalog text: the fallbacks are `null` or the previous page.
- No browser test, nothing under `e2e/`; no dependency; frozen contract files; `tools/**`;
  `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md` (TNAVS03 writes them).
- TNAVS01's tests: keep every case passing (`packages/ui/test/in-app-link.test.tsx`,
  `apps/admin/test/shell-navigation.test.tsx`, `packages/runtime/test/render/nav.test.tsx`).

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

The pieces are generic, and the existing code is installed: TanStack Router's
`lazyRouteComponent`, route `loader` and pending options, React's `Suspense`, and `inAppHref`
of TNAVS01. Use them; add no package and write no loader framework of your own. Copy nothing under
a licence rule 14 does not allow, nothing from n8n or the projects of `docs/SPEC.md` section 4.
Say in the report what you used.

## Tests (QNAV.5; vitest with happy-dom)

- `apps/client/test/navigation.test.tsx`, on the real `router` of `apps/client/src/router.tsx`
  (set up as `device.test.ts` does), with the chunk of a lazy page held back by the test (for
  example a `vi.mock` of `../src/views/settings/members` whose factory awaits a promise the test
  resolves). Cases with these exact titles (a case may loop over the lazy pages inside):
  `keeps the previous page visible while the next lazy page loads` (before the chunk resolves the
  previous page's content is still in the DOM; after, the new page is there), and
  `keeps the same shell instance across a navigation to a lazy page` (the
  `[data-slot="app-shell"]` node is the same object before, during and after).
- `apps/client/test/search-links.test.tsx`: `opens a search result in the app on a plain click and leaves a ctrl-click to the browser`.
- `packages/ui/test/app-shell.test.tsx`: add `keeps the shell drawn while its content suspends`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test apps/client packages/ui packages/runtime apps/admin` passes, with the case titles
  above (the plan checks them by name).
- `apps/client/src/router.tsx` holds no `fallback={null}`.
- `pnpm bundle:report` gives `shellKb` at most 297.14 (296.14 at the plan commit; K6 allows 1 kB):
  every lazy page is still a chunk of its own.
- `pnpm test:e2e e2e/members.spec.ts e2e/connections.spec.ts e2e/email-settings.spec.ts e2e/org-units.spec.ts e2e/extras/domains.spec.ts e2e/crm.spec.ts e2e/skeleton.spec.ts e2e/a11y/client.spec.ts e2e/a11y/search.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- `git diff HEAD` shows no changed line about sign-in, hosts or permissions (the QNAV.4 check).
- Your report has the QNAV.3 list: one line per link or address change found, and its behaviour.

## Out of scope

- The click rule and the sidebar (TNAVS01, done); the full browser suite, K6 and the documents
  (TNAVS03); the speed of the router's `beforeLoad` round trips.
