STATUS: DONE

# TNAVS02 · The shell stays while a page loads

## What was built

- `apps/client/src/router.tsx`, the lazy pages only. A small holder, `pageChunk(importer)`, wraps
  each page that is its own chunk: `/settings/members`, `/settings/groups`, `/settings/domain`,
  `/settings/email` and `/settings/connections`. Each of those routes now has
  `loader: () => X.load()`. The holder calls the page's own `import()` once, keeps the loaded
  component and draws it synchronously. That means the router keeps the current page, and the
  shell, on screen until the chunk has arrived (no pending component is set, so the router shows
  nothing new in the meantime).
  - A failed import emits `refresh-required` when `isChunkLoadError` matches, then rethrows. The
    route's load fails and its error view shows in the content area. The holder forgets the
    failed promise, so the next visit tries again. There is no document reload.
  - The page is still drawn before its chunk arrives only if something renders the component
    outside the loader. In that case it suspends (`use`) inside AppShell's content area.
  - `React.lazy`, `lazyRouteComponent` and every `<Suspense fallback={null}>` are gone from the
    router. Each route still picks `isAppHost() ? <NotFound /> : <Page />` (18 calls, as at HEAD).
    The header comment is unchanged.
- `packages/ui/src/layout/app-shell.tsx`: `<main>` (the content area) now wraps its children in
  `<Suspense fallback={null}>`. This is the safety net for both apps: anything that still suspends
  blanks only the content area, never the shell.
- `apps/client/src/views/search.tsx`: the click handler of a result link. It now calls
  `inAppHref(event)`. A null result leaves the click to the browser (ctrl, meta, shift, alt or
  middle click, `target`, `download`, another origin). Otherwise it calls `preventDefault()` and
  opens the path through the router as before.

## Done when

1. **`pnpm verify` exits 0.** Ran it after `pg_ctlcluster 16 main start` and `pnpm db:setup`:
   `Test Files 706 passed | 14 skipped (720)`, `Tests 25767 passed | 23 skipped (25790)`,
   `verify: ok`, `EXIT 0`.
2. **The new tests pass with the exact titles, none skipped.** Ran
   `pnpm vitest run apps/client/test/navigation.test.tsx apps/client/test/search-links.test.tsx packages/ui/test/app-shell.test.tsx --reporter=verbose`:
   `Test Files 3 passed (3)`, `Tests 13 passed (13)`. These passed:
   - navigation: `keeps the previous page visible while the next lazy page loads`,
     `keeps the same shell instance across a navigation to a lazy page`,
     `keeps the shell and the page when going to a lazy page, away and back`,
     `raises refresh-required when a page chunk cannot be loaded`,
     `shows NotFound for a settings page on the app host`. The setup:
     - It uses the real `router` and the real `TenantShell`, set up as `device.test.ts` does: fake
       `@orpc/client`, `isAppHost` behind a flag, modules loaded afresh for each test.
     - Every case loops over all five paths, which are written out in `PAGES`.
     - Each page chunk is held back by a gate that the test opens or fails.
     - Visibility is checked through every ancestor (`hidden`, inline `display: none`, computed
       `display: none`).
     - The refresh case also checks that `window.location.reload` is never called and that the
       refresh prompt is visible.
   - search-links: `opens a search result in the app on a plain click and leaves a ctrl-click to the browser`.
     A `document` listener records `defaultPrevented`. A ctrl-click and a meta-click give `false`
     and the router is not asked. A plain click gives `true` and calls
     `history.push('/p/p-deal?item=rec-1')`.
   - app-shell: `keeps the shell drawn while its content suspends`. The shell, nav, brand and user
     menu are drawn while `main` is empty. Once the content arrives it appears in the same shell
     node.
   - Checked that the tests fail against the old code. With HEAD's `router.tsx`, 3 of the 5
     navigation cases fail. With HEAD's `app-shell.tsx`, the new app-shell case fails. With HEAD's
     `search.tsx`, the search case fails (`expected [ true ] to deeply equal [ false, false ]`).
     The new code was then restored.
3. **`router.tsx` has no `fallback={null}`, the same `isAppHost()` count, and no pending options.**
   - `grep -c 'fallback={null}' apps/client/src/router.tsx` gives `0`.
   - `isAppHost()` calls: `18` now and `18` at HEAD.
   - `grep -rnE "pendingComponent|defaultPendingComponent|pendingMs|defaultPendingMs" apps/client/src apps/admin/src`
     gives no output (exit 1).
4. **`pnpm bundle:report`:** `Client shell (entry and static imports), gzip: 296.34 kB`, within
   the 297.14 limit. Each page is still its own lazy chunk: `connections-*.js` 5.63 kB,
   `email-*.js` 5.58 kB, `members-*.js` 3.03 kB, `groups-*.js` 2.31 kB, `domain-*.js` 2.2 kB.
5. **`pnpm test:perf`:** `K6_NAV_RESULT {"pages":7,"visited":{"count":60,"p95Ms":63.3,...},"hovered":{"count":20,"p95Ms":39.7,...}}`.
   The slower p95 is 63.3 ms, within the 150 ms limit. `2 passed`, exit 0.
6. **`pnpm test:pwa`:** `9 passed (23.0s)`, exit 0.
7. **The listed `pnpm test:e2e` suites:** ran all 17 spec files from the brief in the background
   and waited: `49 passed (12.0m)`, exit 0. No server was left running (`ss -ltnp` shows none on
   the stack's ports).
8. **QNAV.4 check.** Ran `git diff -U0 -- 'apps/*/src' packages/runtime/src packages/ui/src packages/blocks/src`,
   kept the changed lines that are not comments, and grepped them for
   `beforeLoad|redirect\(|hasSession|permissions\.includes|grants|features\.includes|isAppHost|locked|unauthenticated`.
   No match (exit 1). No line about sign-in, hosts or permissions changed. `api.ts`, `host.ts`,
   `builder*`, `org-pages.tsx`, login, signup, picker and billing are untouched.
9. **The QNAV.3 list and the known gap:** both are below.

## QNAV.3: every other in-app link (survey grep of the brief, re-run after the change)

- **Shell sidebar (`AppShell` nav, both apps):** in-app through `onNavigate`, unchanged since
  TNAVS01.
- **`RuntimeShell`'s `/p/` links in the content area** (records, blocks, `packages/runtime/src/nav/RuntimeShell.tsx`):
  in-app under the shared `inAppHref` rule. An absolute same-origin `/p/` link is in-app too.
  Unchanged since TNAVS01.
- **`RuntimeShell` sidebar fallback `window.location.assign(path)`** for a non-`/p/` sidebar path
  (none exist today): a deliberate document load, as the plain link would do. Unchanged.
- **`apps/client/src/views/search.tsx` result links:** fixed in this step. Before, every click was
  prevented. Now a plain click opens the record in the app (`router.history.push`) and a ctrl,
  meta, shift, alt or middle click is left to the browser.
- **Text block Markdown links** (`packages/blocks/src/blocks/text/Component.tsx`): `isSafeHref`
  allows only absolute `http(s)`/`mailto` links. A link to another origin stays external. A
  same-origin `/p/` link is in-app through `RuntimeShell`'s content-area handler. Unchanged.
- **`FieldValue` mailto, tel and url links** (`packages/blocks/src/fields/FieldValue.tsx`): mailto
  and tel go to other apps, url uses `target="_blank"`. Unchanged.
- **Admin tenant overview host links** (`apps/admin/src/views/tenants/overview.tsx`): `target="_blank"`
  to the tenant's own host. Unchanged.
- **`window.location.assign` calls:** in `billing.tsx` (checkout), `signup/signup.tsx` (checkout),
  `signup/done.tsx` and `picker.tsx` (sign-in hand-off to another host). These are QNAV.4 territory
  and unchanged.
- **PWA reloads:** `pwa/register.ts` (new service worker) and `pwa/refresh-prompt.tsx` (the
  refresh button) reload on purpose. Unchanged.
- **Tabs block `history.replaceState`** (`packages/blocks/src/blocks/tabs/Component.tsx`): no
  document load. Unchanged.
- **`AppRuntime` `history.pushState`** (`useBrowserLocation`): used only when the app passes no
  router `location`. No document load. Unchanged.
- **TanStack `Link`, `router.navigate` and `router.history.push` elsewhere** (user menu entries,
  redirects, `TenantShell`): already in-app.
- **`window.location.origin` in `api.ts`** (both apps), and `host.ts`: these build the RPC URL or
  check the host. They are not links.

No other in-app link loads the document.

## Known gap (out of scope, as the brief says)

These pages keep the old screen only while their chunk or route resolves. After that they render
nothing, or a loading text, until their own data arrives. Fixing that needs data loaders next to
`beforeLoad`, which is a QNAV.4 risk.
- **Admin, render nothing until their data arrives:** `staff/roles.tsx:59`, `staff/users.tsx:66`,
  `tenants/detail.tsx:38`, `tenants/plan.tsx:89`, `tenants/billing.tsx:66`,
  `routes/templates/detail.tsx:45`.
- **Client, behind feature and grant checks:** `views/builder.tsx` and
  `views/settings/org-pages.tsx` show a loading text. Client pages that show a loading text while
  their data loads have the same gap.
- **Lazy parts inside a page:** `members.tsx` (`MemberOrg`) and admin `tenants/configuration.tsx`
  are inside a page, so they now suspend within the content area at most.

## Existing code (rule 14)

The step implements nothing generic, so no registry search was needed. It uses installed code
only:
- TanStack Router's route `loader`, which holds the current match while it runs. I checked
  `router-core/src/load-client.ts` `offerPending`: with no pending component, nothing is presented
  early.
- React 19's `Suspense` and `use`.
- `inAppHref` from `@erp/ui` (TNAVS01).
- `isChunkLoadError` and `emitAppEvent` from the app.

I read `lazyRouteComponent.tsx` and chose not to use it: it reloads the document once on a missing
module. Nothing was copied, no package was added, and `THIRD_PARTY.md` needs no row.

Deviations:
- **Holder instead of a lazy component.** This is the brief's second allowed option: the loader
  awaits the page's own `import()` into a holder that the route renders synchronously. The holder
  is a 25-line function in `router.tsx`, not a loader framework. Recorded in `docs/DECISIONS.md`.
- **`vi.doMock` instead of a hoisted `vi.mock`.** `navigation.test.tsx` registers the page-module
  mocks with `vi.doMock` in `beforeEach`. A mocked module survives `vi.resetModules` in vitest 5.1,
  so a hoisted `vi.mock` would hold back each chunk only in the first test. The factory still
  awaits a promise the test resolves.
- **How the failing chunk is simulated.** It is a mocked module whose export getter throws the
  browser's `Failed to fetch dynamically imported module` error. An error thrown by the factory
  itself reaches the app wrapped by vitest ("There was an error when mocking a module"), which a
  browser never does. Recorded in `docs/DECISIONS.md`.
- **Refresh prompt may be raised twice in a production build.** There, a failed page import raises
  `refresh-required` both through `vite:preloadError` (`api.ts`) and through the holder. The prompt
  is a flag, so the second event changes nothing.
- **Where the app-shell test looks.** It reads the content area as
  `[data-slot="sidebar-inset"] main`, because the sidebar inset is itself a `<main>`.

Skipped: none.

UI deferred: none (no screen built or needed).
