# TNAVS01 · Sidebar links go through the router (one click rule for both apps), with tests

## Outcome

In the admin app a click on a sidebar entry no longer loads the whole document again: it goes
through the TanStack router, the shell (`StaffShell` and its `AppShell`) stays mounted and only the
content area changes. The rule that decides "this click stays in the app" lives once, in
`@erp/ui`, and is used by the shell of both apps, so middle-click, ctrl/cmd/shift/alt-click,
`target="_blank"`, `download` and links to another origin keep normal browser behaviour
everywhere. On a phone the sidebar sheet closes after an in-app click. `@erp/ui` stays
router-agnostic: the app hands the shell a function, the shell never imports a router. Spec:
`autobuild/SPEC.md`, QNAV.1 and QNAV.5 (track TNAV, owner: "Fix it now").

What the planner found in the code (verify, do not trust blindly):

- `packages/ui/src/layout/app-shell.tsx` lines 85 and 118 render the sidebar entries as plain
  `<a href>`; nothing intercepts them in the admin app (`apps/admin/src/views/shell.tsx`), so every
  admin sidebar click is a full document load.
- The client is already partly fixed: `packages/runtime/src/nav/RuntimeShell.tsx` (`followInApp`)
  catches clicks on `/p/…` links anywhere inside the shell and calls the runtime's `navigate`
  (`router.history.push`, defined in `apps/client/src/views/shell.tsx` about line 64 and passed to
  `AppRuntime` about line 113). Its rule misses `download` links and treats any `target` as "leave
  it", and it compares the raw `href` attribute, so an absolute same-origin link to `/p/…` loads
  the document.
- Other admin links already use TanStack `Link` (staff layout, tenant detail, templates, credits).

## The contract (later steps and tests rely on these names)

- `packages/ui/src/layout/in-app-link.ts`, exported from `packages/ui/src/index.ts`:
  `inAppHref(event, origin?)` returns the path with its query and hash that the app's router should
  open, or `null` when the browser must handle the click. Non-null only when: the event is not
  `defaultPrevented`; `button === 0`; no `metaKey`, `ctrlKey`, `shiftKey`, `altKey`; the click is
  on (or inside) an `a[href]`; that anchor has no `download` attribute; its `target` is empty or
  `_self`; the resolved URL has the page's origin (`origin` defaults to `window.location.origin`);
  and the `href` attribute does not start with `#`. The argument type is structural (a React
  `MouseEvent` and a DOM `MouseEvent` both fit). It knows nothing of routes: callers decide which
  paths they route, and never route `/api/…` or any other server path.
- `AppShell` gets one optional prop `onNavigate?: (href: string) => void`. When it is given, a
  click on a sidebar entry (leaf, sub-entry, nested sub-entry) for which `inAppHref` gives a path
  calls `event.preventDefault()`, `onNavigate(path)`, then `useSidebar().setOpenMobile(false)` so
  the phone sheet closes. The `<a href>` stays exactly as it is (accessibility, open in a new tab,
  the K6 browser test selects `[data-slot="sidebar"] a[href^="/p/"]`). Without `onNavigate` the
  shell behaves as today.
- `StaffShell` passes `onNavigate` that navigates with the admin router: `router.history.push(href)`
  (what the client does), or `router.navigate({ href })`: in
  `node_modules/.pnpm/@tanstack+router-core@1.172.0/node_modules/@tanstack/router-core/src/router.ts`,
  `navigate` (about lines 2366-2400) reloads the document only for an `href` with a scheme or
  `reloadDocument`. The sidebar holds only page paths, so nothing else reaches the router.
- `RuntimeShell` decides with `inAppHref` and navigates through `rt.navigate` only when the
  resolved path starts with `/p/` (the runtime knows only its own addresses). It passes that same
  function as `onNavigate` to `AppShell` (so the client's sheet closes too) and keeps its wrapper
  for `/p/` links in the content area; hover/focus prefetch unchanged.

## Read

- `autobuild/SPEC.md` (whole, short)
- `packages/ui/src/layout/app-shell.tsx`, `packages/ui/src/index.ts`, `packages/ui/test/app-shell.test.tsx`,
  `useSidebar` in `packages/ui/src/components/ui/sidebar.tsx`
- `packages/runtime/src/nav/RuntimeShell.tsx`, `packages/runtime/test/render/nav.test.tsx` (and
  `packages/runtime/test/render/helpers.tsx` for `mountApp` and `click`)
- `apps/admin/src/views/shell.tsx`, `apps/admin/src/views/shell.test.tsx`, `apps/admin/src/router.tsx`
- `apps/client/node_modules/@tanstack/react-router/src/link.tsx` (its modifier and target cases)

## Owns

- `packages/ui/src/layout/**`, `packages/ui/src/index.ts`, `packages/ui/test/**`
- `packages/runtime/src/nav/RuntimeShell.tsx`, `packages/runtime/test/render/nav.test.tsx`
- `apps/admin/src/views/shell.tsx`, `apps/admin/src/views/shell.test.tsx` (only its router mock
  may grow, e.g. `history.push`; its permission cases stay as they are),
  `apps/admin/test/shell-navigation.test.tsx` (new)
- One line at the end of `docs/DECISIONS.md` per choice you make (`- TNAVS01: …`)

## Do not change

- QNAV.4: sign-in redirects, host rules and permissions: `beforeLoad`, `redirect`, `hasSession`,
  the permission conditions of `StaffShell` (`jobs.read`, `credits.read`, `staff.manage`), the
  client user menu and its grant checks, `apps/*/src/api.ts`, `apps/client/src/host.ts`, login
  views. A plan check reads every changed non-comment line under `apps/*/src`,
  `packages/{runtime,ui,blocks}/src` (tests excluded) and fails on `beforeLoad`, `redirect(`,
  `hasSession`, `permissions.includes`, `grants`, `features.includes`, `isAppHost`, `locked` or
  `unauthenticated`. If the fix needs such a change, stop: `STATUS: BLOCKED`, what and why (it
  would need an independent review).
- No new screen, no restyling: no class name, text, element or `data-slot` changes in the shell.
- No browser test, nothing under `e2e/` (the browser suite is at 96 % of its cap,
  `autobuild/CHAIN.md`); no dependency (`package.json` files and the lockfile are protected);
  frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`); `tools/**`.
- `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`: TNAVS03 writes them.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

The click rule is a generic piece. The existing code is installed: TanStack Router 1.171, whose
`Link` applies the same modifier and target rules (read `link.tsx` for the cases; write the small
function yourself: `@erp/ui` must not depend on the router). One short look at installed packages
is enough; add no package. Copy nothing under a licence rule 14 does not allow, nothing from n8n
or the projects of `docs/SPEC.md` section 4; a copied file gets its `THIRD_PARTY.md` row. Say in
the report what you looked at.

## Tests (QNAV.5; vitest with happy-dom, as the neighbouring tests)

happy-dom 21 follows an unprevented anchor click (it changes `location` and may call
`window.open`). So in each file: a bubbling `click` listener on `document` records
`event.defaultPrevented` and then calls `preventDefault()` (so the test document never leaves);
`afterEach` resets the address with `history.replaceState(null, '', '/')`; assertions use the
`onNavigate`/router calls and the recorded flag. No `.skip`, `.todo`, `.only`, `.fails`, `xit`.

- `packages/ui/test/in-app-link.test.tsx`, cases with these exact titles:
  `follows a plain click on a sidebar link through onNavigate without a document load`,
  `leaves ctrl, meta, shift, alt and middle clicks to the browser`,
  `leaves target=_blank, download, external and hash-only links to the browser`,
  `keeps the plain links when the shell is given no onNavigate`,
  `closes the mobile sidebar after an in-app click`.
- `apps/admin/test/shell-navigation.test.tsx`: a real TanStack router (`createRouter`,
  `createMemoryHistory`) whose layout route renders the real `StaffShell` and two small child
  routes (`/tenants`, `/templates`), with `../src/api` mocked as `shell.test.tsx` does. Cases:
  `a sidebar click goes through the router without a document load` (router location and child
  content change, the recorded flag is true), `keeps the same shell instance across a sidebar
  navigation` (the `[data-slot="app-shell"]` and `[data-slot="sidebar"]` nodes are the same
  objects before and after), `leaves a ctrl-click on a sidebar link to the browser`.
- `packages/runtime/test/render/nav.test.tsx`: keep every case; add
  `leaves a modified click and a download link to the browser` and
  `opens an absolute same-origin page link in the app`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/ui/test/in-app-link.test.tsx apps/admin/test/shell-navigation.test.tsx packages/runtime/test/render/nav.test.tsx`
  passes with the case titles above (the plan checks them by name, and that none is skipped).
- `grep -rn "@tanstack/react-router" packages/ui/src` finds nothing.
- `pnpm bundle:report` gives `shellKb` at most 297.14 (296.14 at the plan commit; K6 allows 1 kB).
- `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts e2e/skeleton.spec.ts e2e/crm.spec.ts e2e/rtl.spec.ts e2e/home.spec.ts`
  exits 0 (after `pg_ctlcluster 16 main start` and `pnpm db:setup`; in the background, then wait).
- The QNAV.4 check finds no changed line about sign-in, hosts or permissions.
- Your report lists every link of the shells and how each now behaves.

## Out of scope

- The `Suspense` placement, lazy routes and other in-app links (TNAVS02); the K6 reading and the
  documents (TNAVS03).
