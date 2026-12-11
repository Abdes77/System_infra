# TNAVS01 review

## Problems found

1. **`inAppHref` accepted same-origin `blob:` URLs** (minor, correctness of the contract function).
   `new URL('blob:https://app/…').origin` is the creator's origin, so the origin check passed and
   `inAppHref` returned `https://app/…` (the blob URL's pathname) as an "in-app path" for a plain
   blob link without `download`. Today no shell routes such a value (admin sidebar holds only page
   paths; `RuntimeShell` routes only `/p/…`), but the shared rule promised a path and gave a non-path.
   Fixed in `packages/ui/src/layout/in-app-link.ts`: only `http:`/`https:` URLs of the page's origin
   stay in the app. Test: a `blob:${origin}/…` case added to
   `inAppHref resolves the path of a same-origin link and refuses the rest` in
   `packages/ui/test/in-app-link.test.tsx` (fails without the fix, passes with it). Line added at the
   end of `docs/DECISIONS.md` (`- TNAVS01 (review): …`).

2. **No test proved the sidebar click in the client navigates once** (minor, test gap). With
   `AppShell`'s link handler and `RuntimeShell`'s content-area wrapper both on the bubbling path, a
   double `navigate` would have passed every assertion (`toHaveBeenLastCalledWith`). Added
   `expect(app.navigate).toHaveBeenCalledTimes(1)` to the existing case
   `opens a subpage from the sidebar inside the app` in `packages/runtime/test/render/nav.test.tsx`
   (a stronger assertion; the case is otherwise unchanged). It passes: the wrapper sees a prevented
   click and leaves it.

## Checked, no change needed

- `inAppHref` against the brief's contract (defaultPrevented, button 0, modifiers, `a[href]` via
  `closest`, `download`, `target` empty/`_self`, origin with default `window.location.origin`,
  `#`-prefixed href, structural argument type); `@erp/ui` imports no router (grep finds nothing).
- `AppShell`: `useFollow` calls `useSidebar()` unconditionally (hook order stable), attaches the
  handler only with `onNavigate`, on leaf, sub-entry and nested sub-entry; preventDefault, then
  `onNavigate(path)`, then `setOpenMobile(false)`; no element, class, text or `data-slot` change.
  Mutation check: removing `setOpenMobile(false)` makes `closes the mobile sidebar after an in-app click` fail.
- `StaffShell`: `router.history.push(href)`; the admin router has no basepath, so sidebar hrefs are
  router paths. Permission conditions untouched; the QNAV.4 words appear on no changed non-comment line.
- `RuntimeShell`: wrapper routes only `/p/…` via `inAppHref`; `onNavigate` omitted from
  `RuntimeShellProps` (no caller passes it); the `window.location.assign` fallback keeps plain-link
  behaviour for a non-page path. Prefetch unchanged.
- Tests: the exact case titles exist, none skipped; each file records `defaultPrevented` on a
  `document` listener and resets the address in `afterEach`; the admin test uses a real
  `createRouter` + `createMemoryHistory` with the real `StaffShell`; `shell.test.tsx` untouched.
- No copied code, no dependency, no frozen contract file changed, nothing under `e2e/` or `tools/`.

## Commands run

- `pnpm test packages/ui/test/in-app-link.test.tsx apps/admin/test/shell-navigation.test.tsx packages/runtime/test/render/nav.test.tsx`: 3 files, 14 tests passed.
- `grep -rn "@tanstack/react-router" packages/ui/src`: no output.
- `pnpm bundle:report`: client shell 296.47 kB gzip (limit 297.14).
- `pnpm verify`: 704 files passed, 25760 tests passed, `verify: ok`, exit 0.
- The e2e command was not re-run: the review changes touch only a blob-URL branch and a unit
  assertion; the builder's run (53 passed) stands.
