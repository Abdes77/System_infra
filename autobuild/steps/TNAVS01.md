# TNAVS01 · Sidebar links go through the router (one click rule for both apps), with tests

## Outcome

In the admin app a click on a sidebar entry no longer loads the whole document again: it goes
through the TanStack router, the shell (`StaffShell` and its `AppShell`) stays mounted and only the
content area changes. The rule that decides "this click stays in the app" lives once, in
`@erp/ui`, and is used by the shell of both apps, so middle-click, ctrl/cmd/shift/alt-click,
`target="_blank"`, `download` and links to another origin keep normal browser behaviour
everywhere. `@erp/ui` stays router-agnostic: the app hands the shell a function, the shell never
imports a router. Spec: `autobuild/SPEC.md`, QNAV.1 and QNAV.5 (track TNAV, owner: "Fix it now").

What the planner found in the code (verify, do not trust blindly):

- `packages/ui/src/layout/app-shell.tsx` lines 85 and 118 render the sidebar entries as plain
  `<a href>`; nothing intercepts them in the admin app (`apps/admin/src/views/shell.tsx`), so every
  admin sidebar click is a full document load.
- The client app is already partly fixed: `packages/runtime/src/nav/RuntimeShell.tsx`
  (`followInApp`) catches clicks on `/p/…` links anywhere inside the shell and calls the runtime's
  `navigate` (the client passes `router.history.push`, `apps/client/src/views/shell.tsx` line 172).
  Its rule misses `download` links and treats any `target` as "leave it". Keep its behaviour for
  the sidebar and for `/p/` links in the content area; make it use the shared rule.
- Other admin links already use TanStack `Link` (staff layout, tenant detail, templates, credits).

## The contract (later steps and tests rely on these names)

- `packages/ui/src/layout/in-app-link.ts`, exported from `packages/ui/src/index.ts`:
  `inAppHref(event, origin?)` returns the path with its query and hash that the app's router should
  open, or `null` when the browser must handle the click. Non-null only when: the event is not
  `defaultPrevented`; `button === 0`; no `metaKey`, `ctrlKey`, `shiftKey`, `altKey`; the click is
  on (or inside) an `a[href]`; that anchor has no `download` attribute; its `target` is empty or
  `_self`; the resolved URL has the page's origin (`origin` defaults to `window.location.origin`);
  and the `href` attribute does not start with `#`. The argument type is structural (a React
  `MouseEvent` and a DOM `MouseEvent` both fit).
- `AppShell` gets one optional prop `onNavigate?: (href: string) => void`. When it is given, a
  click on a sidebar entry (leaf, sub-entry, nested sub-entry) for which `inAppHref` gives a path
  calls `event.preventDefault()` and `onNavigate(path)`. The `<a href>` stays exactly as it is
  (accessibility, open in a new tab, the K6 browser test selects `[data-slot="sidebar"]
  a[href^="/p/"]`). Without `onNavigate` the shell behaves as today.
- `StaffShell` passes `onNavigate` that navigates with the admin router: `router.history.push(href)`
  (what the client does) or `router.navigate({ href })` if you confirm in
  `node_modules/@tanstack/router-core/src/router.ts` that it does not reload the document.
- `RuntimeShell` decides with `inAppHref` and still navigates only `/p/` paths through
  `rt.navigate` (the runtime knows only its own addresses); hover/focus prefetch unchanged.

## Read

- `autobuild/SPEC.md` (whole, short)
- `packages/ui/src/layout/app-shell.tsx`, `packages/ui/src/index.ts`, `packages/ui/test/app-shell.test.tsx`
- `packages/runtime/src/nav/RuntimeShell.tsx`, `packages/runtime/test/render/nav.test.tsx` (and
  `packages/runtime/test/render/helpers.tsx` for `mountApp` and `click`)
- `apps/admin/src/views/shell.tsx`, `apps/admin/src/views/shell.test.tsx`, `apps/admin/src/router.tsx`

## Owns

- `packages/ui/src/layout/**`, `packages/ui/src/index.ts`, `packages/ui/test/**`
- `packages/runtime/src/nav/RuntimeShell.tsx`, `packages/runtime/test/render/nav.test.tsx`
- `apps/admin/src/views/shell.tsx`, `apps/admin/src/views/shell.test.tsx` (only its router mock
  may grow, e.g. `history.push`; its permission cases stay as they are),
  `apps/admin/test/shell-navigation.test.tsx` (new)
- One line at the end of `docs/DECISIONS.md` per choice you make (`- TNAVS01: …`)

## Do not change

- QNAV.4: sign-in redirects, host rules and permissions. `beforeLoad`, `redirect`, `hasSession`
  in both routers, the permission conditions of `StaffShell` (`jobs.read`, `credits.read`,
  `staff.manage`), the user menu entries and their grant checks in the client shell,
  `apps/*/src/api.ts`, `apps/client/src/host.ts`, the login views. A plan check fails the step when
  a changed line names `beforeLoad`, `redirect(`, `hasSession`, `permissions.includes`, `grants`,
  `features.includes`, `isAppHost`, `locked` or `unauthenticated`. If the fix turns out to need such
  a change, stop: report `STATUS: BLOCKED` with what and why (it would need an independent review).
- No new screen, no restyling: no class name, text, element or `data-slot` changes in the shell.
- No new browser test and no change under `e2e/` (the browser suite is at 96 % of its cap,
  `autobuild/CHAIN.md`); no new dependency (`package.json` files and the lockfile are protected);
  the frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`) and `tools/**`.
- `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`: TNAVS03 writes them.

## Existing code first (builder rule 14 of `autobuild/RULES.md`)

The click rule is a generic piece. The existing code for it is what is installed: TanStack
Router 1.171 (its `Link` applies the same modifier and target rules; read
`node_modules/@tanstack/react-router/src/link.tsx` for the cases, write the small function
yourself: `@erp/ui` must not depend on the router). One short look at installed packages is
enough; add no package. Copy nothing under a licence rule 14 does not allow, nothing from n8n or
the projects of `docs/SPEC.md` section 4; a copied file gets its `THIRD_PARTY.md` row. Say in the
report what you looked at.

## Tests (QNAV.5; vitest with happy-dom, as the neighbouring tests)

- `packages/ui/test/in-app-link.test.tsx` with these exact case titles:
  `follows a plain click on a sidebar link through onNavigate without a document load`,
  `leaves ctrl, meta, shift, alt and middle clicks to the browser`,
  `leaves target=_blank, download, external and hash-only links to the browser`,
  `keeps the plain links when the shell is given no onNavigate`.
  "Without a document load": the click's `defaultPrevented` is true, `onNavigate` got the path,
  and `window.location.href` did not change.
- `apps/admin/test/shell-navigation.test.tsx`: a real TanStack router (`createRouter`,
  `createMemoryHistory`) whose layout route renders the real `StaffShell` and two small child
  routes (`/tenants`, `/templates`), with `../src/api` mocked as `shell.test.tsx` does. Cases:
  `a sidebar click goes through the router without a document load` (router location changes,
  the child content changes, no document load), `keeps the same shell instance across a sidebar
  navigation` (the `[data-slot="app-shell"]` and `[data-slot="sidebar"]` nodes are the same
  objects before and after), `leaves a ctrl-click on a sidebar link to the browser`.
- `packages/runtime/test/render/nav.test.tsx`: keep every case; add
  `leaves a modified click and a download link to the browser`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/ui/test apps/admin packages/runtime/test/render/nav.test.tsx` passes, with the
  case titles above (the plan checks them by name).
- `grep -rn "@tanstack/react-router" packages/ui/src` finds nothing.
- `pnpm bundle:report` gives `shellKb` at most 297.14 (296.14 at the plan commit; K6 allows 1 kB).
- `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts` exits 0 (after `pg_ctlcluster 16 main start`
  and `pnpm db:setup`; run it in the background and wait; it stops its own servers).
- `git diff HEAD` shows no changed line about sign-in, hosts or permissions (the QNAV.4 check).
- Your report lists every link found in the shells and how each now behaves.

## Out of scope

- The `Suspense` placement, lazy routes and other in-app links (TNAVS02); the K6 reading and the
  documents (TNAVS03).
