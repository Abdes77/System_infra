STATUS: DONE

# TNAVS01 · Sidebar links go through the router (one click rule for both apps)

## What was built

- `packages/ui/src/layout/in-app-link.ts` (exported from `packages/ui/src/index.ts`): `inAppHref(event, origin?)`
  with a structural event type `InAppClick`. It returns `pathname + search + hash` only when the click is not
  `defaultPrevented`, `button === 0`, has no meta/ctrl/shift/alt, is on or inside an `a[href]` without
  `download`, whose `target` is empty or `_self`, whose `href` does not start with `#`, and whose resolved
  URL has the page's origin (default `window.location.origin`). Otherwise `null`. It knows no routes.
- `packages/ui/src/layout/app-shell.tsx`: new optional prop `onNavigate?: (href: string) => void`. When given,
  every sidebar `<a>` (leaf, sub-entry, nested sub-entry) gets an `onClick` that, for a non-null `inAppHref`,
  calls `event.preventDefault()`, `onNavigate(path)`, then `useSidebar().setOpenMobile(false)`. The `<a href>`,
  classes, text, elements and `data-slot`s are unchanged. Without `onNavigate` no handler is attached.
- `apps/admin/src/views/shell.tsx`: `StaffShell` passes `onNavigate={(href) => router.history.push(href)}`
  (two added lines; permission conditions untouched).
- `packages/runtime/src/nav/RuntimeShell.tsx`: the content-area wrapper now decides with `inAppHref` and
  navigates through `rt.navigate` only for paths starting with `/p/` (so `download` links, any `target` other
  than `_self`, and absolute same-origin `/p/…` links are now handled correctly). It passes `onNavigate` to
  `AppShell` (opens `/p/…` through `rt.navigate`, so the client's phone sheet closes too). Hover/focus
  prefetch unchanged.

## Done when

1. `pnpm verify` exits 0 — ran it (after `pg_ctlcluster 16 main start`, `pnpm db:setup`):
   `Test Files  704 passed | 14 skipped (718)`, `Tests  25760 passed | 23 skipped (25783)`, `verify: ok`, exit 0.
2. `pnpm test packages/ui/test/in-app-link.test.tsx apps/admin/test/shell-navigation.test.tsx packages/runtime/test/render/nav.test.tsx --reporter=verbose`:
   `Test Files 3 passed (3)`, `Tests 14 passed (14)`, none skipped. Titles that passed:
   - ui: `follows a plain click on a sidebar link through onNavigate without a document load`,
     `leaves ctrl, meta, shift, alt and middle clicks to the browser`,
     `leaves target=_blank, download, external and hash-only links to the browser`,
     `keeps the plain links when the shell is given no onNavigate`,
     `closes the mobile sidebar after an in-app click`, plus the extra unit case
     `inAppHref resolves the path of a same-origin link and refuses the rest`.
   - admin: `a sidebar click goes through the router without a document load`,
     `keeps the same shell instance across a sidebar navigation`,
     `leaves a ctrl-click on a sidebar link to the browser` (real `createRouter` + `createMemoryHistory`,
     layout route renders the real `StaffShell`, `../src/api` mocked). Checked that the first two fail with the
     `onNavigate` line removed from `StaffShell` (2 failed), then restored it.
   - runtime: the three existing cases plus `leaves a modified click and a download link to the browser` and
     `opens an absolute same-origin page link in the app`.
   Each file has a bubbling `click` listener on `document` that records `defaultPrevented` then prevents,
   and `afterEach` runs `history.replaceState(null, '', '/')`.
3. `grep -rn "@tanstack/react-router" packages/ui/src` — no output (exit 1).
4. `pnpm bundle:report` — `Client shell (entry and static imports), gzip: 296.45 kB` (≤ 297.14).
5. `pnpm test:e2e e2e/admin e2e/a11y/admin.spec.ts e2e/skeleton.spec.ts e2e/crm.spec.ts e2e/rtl.spec.ts e2e/home.spec.ts`
   (in the background, waited): `53 passed (4.0m)`, exit 0. No server left running.
6. QNAV.4 check: `git diff -U0 -- apps/*/src packages/runtime/src packages/ui/src packages/blocks/src`, changed
   non-comment lines grepped for `beforeLoad|redirect\(|hasSession|permissions\.includes|grants|features\.includes|isAppHost|locked|unauthenticated`
   — no match (exit 1). No line about sign-in, hosts or permissions changed.
7. Every link of the shells and how it behaves now:
   - Admin sidebar (`StaffShell`): `/tenants`, `/templates`, `/upgrades`, `/email`, `/connectors`,
     `/operations` (with `jobs.read`), `/credits` (with `credits.read`), `/staff` (with `staff.manage`):
     plain left click → `router.history.push(href)`, shell stays mounted, only the outlet changes, phone sheet
     closes; ctrl/meta/shift/alt/middle click, `target` other than `_self`, `download` → browser (new tab etc.).
   - Admin user menu "Sign out": a menu item (not a link), unchanged (`signOut()` then `router.navigate({ to: '/login' })`).
   - Admin header language switch: not a link, unchanged.
   - Client sidebar (`RuntimeShell` → `AppShell`): every `/p/<page>` leaf, sub-entry and nested sub-entry (incl. a
     group's own page entry) → `rt.navigate(path)` (`router.history.push`), phone sheet closes; modified clicks,
     `download`, `target=_blank`, other origins → browser. Group headers are collapsible buttons (no link),
     unchanged. An entry without `href` renders `href="#"`: hash-only, left to the browser as before.
   - Client content area `/p/…` links (inside `RuntimeShell`): plain click → `rt.navigate`, now also for an
     absolute same-origin URL; `download` links and `target` other than `_self` now go to the browser (before,
     `download` links were intercepted). Non-`/p/` paths (e.g. `/api/…`) are never routed. Prefetch on
     hover/focus unchanged.
   - Client user menu entries: menu items (not links), unchanged.

## Existing code (rule 14)

Looked at the installed TanStack Router `Link` (`apps/client/node_modules/@tanstack/react-router/src/link.tsx`,
`handleClick`: modifier keys, `defaultPrevented`, `target` empty or `_self`, `button === 0`). Wrote the small
function in `@erp/ui` myself following those cases (plus `download`, origin and hash-only), as the brief asks,
since `@erp/ui` must not depend on the router. Nothing copied, no package added, no `THIRD_PARTY.md` row needed.

Deviations:
- `RuntimeShell` hands `AppShell` not the exact content-area function but its counterpart for an already-resolved
  path: `/p/…` → `rt.navigate`, any other path → `window.location.assign(path)` (so a non-page sidebar path,
  none today, still loads as the plain link would after `AppShell` prevented the click). `onNavigate` is
  omitted from `RuntimeShellProps` since the runtime owns it. Recorded in `docs/DECISIONS.md`.
- The shell tests click the `<a>` itself: happy-dom 21's `HTMLAnchorElement.dispatchEvent` follows the link while
  a click on a child bubbles through the anchor, before listeners above it (React root, `document`) run — a
  browser does it after dispatch. The label-inside-link case is proven on `inAppHref` directly. Recorded in
  `docs/DECISIONS.md`.
- `apps/admin/src/views/shell.test.tsx` did not need its router mock extended (`onNavigate` is only called on a
  click), so it is unchanged.

Skipped: none.

UI deferred: none (no screen built or needed).
